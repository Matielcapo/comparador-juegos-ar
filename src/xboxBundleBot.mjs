import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchJsonWithTimeout } from './httpClient.mjs';
import { cleanTitleForCrossSearch, parseDisplayCatalogProduct } from './microsoftStore.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '..', 'data');
const SNAPSHOT_PATH = path.join(DATA_DIR, 'xbox-bundles-ar.json');

const STOREEDGE_BASE = 'https://storeedgefd.dsx.mp.microsoft.com';
const DISPLAY_CATALOG_URL = 'https://displaycatalog.mp.microsoft.com/v7.0/products';

export const DEFAULT_BUNDLE_SEEDS = [
  'bundle',
  'paquete',
  'lote',
  'trilogy',
  'trilogia',
  'collection',
  'coleccion',
  'saga',
  'anthology',
  'complete edition',
  'edicion definitiva',
  'ultimate edition',
  'deluxe edition',
  'co-op bundle',
  'pack'
];

let activeScanPromise = null;
let cachedSnapshot = null;

export function classifyDealTier(item) {
  const amount = Number(item?.price?.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 'normal';

  const isBundle = Boolean(item.isBundle);
  const pricePerItem = Number(item.pricePerItem) || amount;
  const cut = Number(item.cut) || 0;

  if (
    (isBundle && amount <= 1500) ||
    (isBundle && pricePerItem <= 450) ||
    (!item.isAddon && amount <= 450)
  ) {
    return 'precio_bug';
  }

  if ((isBundle && amount <= 5000) || cut >= 70) {
    return 'ganga';
  }

  return 'normal';
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

async function fetchSeedPages(seed, pagesPerSeed) {
  const found = [];
  let url =
    `${STOREEDGE_BASE}/v9.0/search?market=AR&locale=es-AR&deviceFamily=Windows.Desktop` +
    `&query=${encodeURIComponent(seed)}&mediaType=games&productFamilies=games`;

  for (let page = 0; page < pagesPerSeed && url; page += 1) {
    try {
      const res = await fetchJsonWithTimeout(url, {}, 10000);
      if (!res.ok) break;
      const results = res.json?.Payload?.SearchResults;
      if (Array.isArray(results)) {
        for (const item of results) {
          if (!item?.ProductId) continue;
          const devices = item.AvailableDevicesNarratorText || '';
          if (devices && !/PC/i.test(devices)) continue;
          found.push(item);
        }
      }
      const nextUri = res.json?.Payload?.NextUri;
      url = nextUri
        ? nextUri.startsWith('http')
          ? nextUri
          : `${STOREEDGE_BASE}${nextUri}`
        : null;
    } catch {
      break;
    }
  }

  return found;
}

export async function scanXboxBundlesAr({
  seeds = DEFAULT_BUNDLE_SEEDS,
  pagesPerSeed = 2,
  maxCandidates = 320
} = {}) {
  const startedAt = Date.now();
  const cleanSeeds = [...new Set(seeds.map((s) => String(s).trim()).filter(Boolean))];
  const clampedPages = Math.min(Math.max(Number(pagesPerSeed) || 1, 1), 4);

  // 1. Collect candidate ProductIds across all seeds (bounded concurrency 4)
  const seedLists = await mapWithConcurrency(cleanSeeds, 4, (seed) =>
    fetchSeedPages(seed, clampedPages)
  );

  const candidateMap = new Map();
  for (const list of seedLists) {
    for (const item of list) {
      const id = String(item.ProductId).toUpperCase();
      if (!candidateMap.has(id)) {
        candidateMap.set(id, item);
      }
      if (candidateMap.size >= maxCandidates) break;
    }
    if (candidateMap.size >= maxCandidates) break;
  }

  const allIds = [...candidateMap.keys()];
  const chunks = [];
  for (let i = 0; i < allIds.length; i += 20) {
    chunks.push(allIds.slice(i, i + 20));
  }

  // 2. Batch inspect full DisplayCatalog metadata + BundledSkus (concurrency 4)
  const catalogChunks = await mapWithConcurrency(chunks, 4, async (chunk) => {
    const url = `${DISPLAY_CATALOG_URL}?bigIds=${encodeURIComponent(chunk.join(','))}&market=AR&languages=es-ar`;
    try {
      const res = await fetchJsonWithTimeout(url, {}, 12000);
      return res.ok && Array.isArray(res.json?.Products) ? res.json.Products : [];
    } catch {
      return [];
    }
  });

  const parsedItems = [];
  for (const products of catalogChunks) {
    for (const rawProd of products) {
      const id = rawProd?.ProductId?.toUpperCase();
      const hint = id ? candidateMap.get(id) : null;
      const parsed = parseDisplayCatalogProduct(rawProd, hint);
      if (!parsed) continue;
      if (parsed.price.currency !== 'ARS' || !(parsed.price.amount > 0)) continue;

      parsedItems.push({
        ...parsed,
        dealTier: classifyDealTier(parsed),
        cleanBaseTitle: cleanTitleForCrossSearch(parsed.title)
      });
    }
  }

  // Sort cheapest ARS first
  parsedItems.sort((a, b) => a.price.amount - b.price.amount);

  const trueBundlesCount = parsedItems.filter((i) => i.isBundle).length;
  const precioBugCount = parsedItems.filter((i) => i.dealTier === 'precio_bug').length;

  const snapshot = {
    lastScanAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    seedsCount: cleanSeeds.length,
    totalScanned: allIds.length,
    totalFound: parsedItems.length,
    trueBundlesCount,
    precioBugCount,
    items: parsedItems
  };

  try {
    const targetPath = process.env.VERCEL ? '/tmp/xbox-bundles-ar.json' : SNAPSHOT_PATH;
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    await fs.rename(tmpPath, targetPath);
  } catch {
    // Ignore write failures on read-only serverless filesystems
  }

  cachedSnapshot = snapshot;
  return snapshot;
}

export function loadSavedBundleSnapshot() {
  if (cachedSnapshot) return cachedSnapshot;
  const candidatePaths = process.env.VERCEL
    ? ['/tmp/xbox-bundles-ar.json', SNAPSHOT_PATH]
    : [SNAPSHOT_PATH];
  for (const filePath of candidatePaths) {
    try {
      if (!fsSync.existsSync(filePath)) continue;
      const raw = fsSync.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) {
        cachedSnapshot = parsed;
        return parsed;
      }
    } catch {
      // try next path
    }
  }
  return null;
}

export function getBundleBotState() {
  return {
    scanning: Boolean(activeScanPromise),
    snapshot: loadSavedBundleSnapshot()
  };
}

export async function triggerBundleScan(options = {}) {
  if (activeScanPromise) {
    return activeScanPromise;
  }

  activeScanPromise = (async () => {
    try {
      return await scanXboxBundlesAr(options);
    } finally {
      activeScanPromise = null;
    }
  })();

  return activeScanPromise;
}
