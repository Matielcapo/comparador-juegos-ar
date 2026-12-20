import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchJsonWithTimeout } from '../src/httpClient.mjs';
import { getDolares, getLastKnownRates } from '../src/dolarClient.mjs';
import {
  SHOP_ID_TO_KEY,
  getItadUsdToArsRate,
  lookupItadIdsBySteamAppIds,
  lookupItadIdsByTitles,
  fetchBatchPrices,
  fetchGamesInfoBatch,
  normalizeDealEntry
} from '../src/itadClient.mjs';
import {
  fetchProductsByBigIds,
  cleanTitleForCrossSearch,
  normalizeGameTitle,
  matchXboxProductToGame,
  areStoreOrgsCompatible,
  isSoundtrackTitle,
  verifyXboxStoreUrl
} from '../src/microsoftStore.mjs';
import {
  DESCUENTAZO_CANDIDATES,
  computeXboxSavingsVsSteamPct
} from '../src/descuentazos.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data', 'descuentazos-candidates-ar.json');
const BUNDLES_PATH = path.join(ROOT_DIR, 'data', 'xbox-bundles-ar.json');

const STOREEDGE_BASE = 'https://storeedgefd.dsx.mp.microsoft.com';
const BIG_ID_REGEX = /^(9[A-Z0-9]{11}|[BC][A-Z0-9]{11})$/;

const GAMEPASS_SIGLS = [
  '609d944c-d395-4c0a-9ea4-e9f39b52c1ad', // All PC Game Pass
  'fdd9e2a7-0fee-49f6-ad69-4354098401ff', // PC Game Pass catalog
  '29a81209-df6f-41fd-a528-2ae6b91f719c'  // Console/Play Anywhere catalog (filtered to PC later)
];

const STOREEDGE_COLLECTIONS = [
  'TopPaid',
  'BestRated',
  'Deals',
  'NewAndRising',
  'MostPlayed',
  'ComingSoon'
];

const SEARCH_QUERIES = [
  // Genres & themes
  'indie', 'roguelike', 'roguelite', 'metroidvania', 'rpg', 'strategy', 'simulation',
  'survival', 'horror', 'puzzle', 'platformer', 'adventure', 'action', 'shooter',
  'racing', 'fighting', 'tactical', 'city', 'stealth', 'dungeon', 'pixel', 'souls',
  'deckbuilder', 'sandbox', 'farm', 'tycoon', 'detective', 'mystery', 'cyberpunk',
  'medieval', 'space', 'zombie', 'retro', 'arcade', 'narrative', 'story', 'co-op',
  'turn based', 'isometric', 'tower defense', 'rhythm', 'visual novel', 'point and click',
  // Indie & mid-tier publishers with frequent ARS regional gaps
  'Devolver', 'Annapurna', 'Raw Fury', 'Team17', 'Humble Games', 'Focus', 'Paradox',
  'SEGA', 'Capcom', 'Square Enix', 'Warner Bros', '505 Games', 'THQ Nordic', 'Klei',
  'Playism', 'Curve', 'tinyBuild', '11 bit', 'Hooded Horse', 'Microids', 'Daedalic',
  'Nacon', 'Chucklefish', 'Fellow Traveller', 'Finji', 'Headup', 'Whitethorn',
  'Plug In Digital', 'Digerati', 'Spike Chunsoft', 'Nis America', 'Bandai', 'Konami',
  'alan wake', 'remedy', 'sifu', 'tetris', 'subnautica', 'metro',
  // Broad high-yield title tokens
  'edition', 'definitive', 'complete', 'windows', 'remastered', 'trilogy', 'collection',
  'chronicles', 'legends', 'quest', 'tales', 'shadow', 'dark', 'star', 'world', 'dead',
  'war', 'kingdom', 'dragon', 'night', 'blood', 'soul', 'fire', 'iron', 'stone', 'last',
  'lost', 'fall', 'rise', 'knight', 'king', 'monster', 'hero', 'island', 'forest',
  'craft', 'simulator', 'manager', 'zero', 'echo', 'void', 'sun', 'moon', 'time', 'life',
  'cat', 'dog', 'ghost', 'witch', 'sword', 'gun', 'neon', 'cyber', 'super', 'mega',
  'mini', 'tiny', 'little', 'big', 'house', 'town', 'train', 'ship', 'planet', 'escape'
];

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

function addValidBigId(set, rawId) {
  if (!rawId || typeof rawId !== 'string') return;
  const id = rawId.trim().toUpperCase();
  if (BIG_ID_REGEX.test(id)) {
    set.add(id);
  }
}

function collectProductIdsDeep(node, set) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectProductIdsDeep(item, set);
    return;
  }
  if (typeof node.ProductId === 'string') {
    addValidBigId(set, node.ProductId);
  }
  if (typeof node.id === 'string') {
    addValidBigId(set, node.id);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectProductIdsDeep(val, set);
    }
  }
}

async function fetchSiglBigIds(siglId) {
  const url = `https://catalog.gamepass.com/sigls/v2?id=${encodeURIComponent(siglId)}&language=es-ar&market=AR`;
  const res = await fetchJsonWithTimeout(url, {}, 12000);
  const ids = new Set();
  if (res.ok && Array.isArray(res.json)) {
    for (const entry of res.json) {
      addValidBigId(ids, entry?.id);
    }
  }
  return ids;
}

async function fetchCollectionBigIds(collectionName) {
  const url =
    `${STOREEDGE_BASE}/v9.0/recommendations/collections/${encodeURIComponent(collectionName)}` +
    `?market=AR&locale=es-AR&deviceFamily=Windows.Desktop&mediaType=games&count=200`;
  const res = await fetchJsonWithTimeout(url, {}, 12000);
  const ids = new Set();
  if (res.ok && res.json) {
    collectProductIdsDeep(res.json, ids);
  }
  return ids;
}

async function fetchSearchBigIds(query, maxPages = 2) {
  const ids = new Set();
  let nextUrl =
    `${STOREEDGE_BASE}/v9.0/search?market=AR&locale=es-AR&deviceFamily=Windows.Desktop` +
    `&query=${encodeURIComponent(query)}&mediaType=games&productFamilies=games`;

  for (let page = 0; page < maxPages && nextUrl; page++) {
    const res = await fetchJsonWithTimeout(nextUrl, {}, 10000);
    if (!res.ok || !res.json?.Payload) break;

    const results = res.json.Payload.SearchResults || [];
    for (const item of results) {
      if (!item?.ProductId) continue;
      const devices = item.AvailableDevicesNarratorText || '';
      if (devices && !/PC/i.test(devices)) continue;
      addValidBigId(ids, item.ProductId);
    }

    const rawNext = res.json.Payload.NextUri;
    if (typeof rawNext === 'string' && rawNext.trim()) {
      nextUrl = rawNext.startsWith('http')
        ? rawNext
        : `${STOREEDGE_BASE}${rawNext.startsWith('/') ? '' : '/'}${rawNext}`;
    } else {
      nextUrl = null;
    }
  }

  return ids;
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try {
        results[i] = await fn(items[i], i);
      } catch {
        results[i] = null;
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function harvestAllBigIds() {
  const allBigIds = new Set();

  // 1. Verified seed list
  for (const seed of DESCUENTAZO_CANDIDATES) {
    addValidBigId(allBigIds, seed.xboxBigId);
  }
  const afterSeeds = allBigIds.size;

  // 2. Local xbox-bundles-ar.json non-addon items
  if (fs.existsSync(BUNDLES_PATH)) {
    try {
      const bundleJson = JSON.parse(fs.readFileSync(BUNDLES_PATH, 'utf8'));
      for (const item of bundleJson?.items || []) {
        if (item?.isAddon || item?.isCosmeticOrAddon) continue;
        addValidBigId(allBigIds, item?.productId);
        if (Array.isArray(item?.bundledIds)) {
          for (const bid of item.bundledIds) addValidBigId(allBigIds, bid);
        }
      }
    } catch {
      // ignore local bundle snapshot read errors
    }
  }
  const afterBundles = allBigIds.size;

  // 3. Game Pass SIGLs + StoreEdge Collections in parallel
  const [siglSets, colSets] = await Promise.all([
    Promise.all(GAMEPASS_SIGLS.map((id) => fetchSiglBigIds(id))),
    Promise.all(STOREEDGE_COLLECTIONS.map((col) => fetchCollectionBigIds(col)))
  ]);

  for (const s of [...siglSets, ...colSets]) {
    for (const id of s) allBigIds.add(id);
  }
  const afterCatalogs = allBigIds.size;

  // 4. Broad StoreEdge PC AR searches (2 pages each, bounded concurrency 8)
  const searchSets = await runPool(SEARCH_QUERIES, 8, (q) => fetchSearchBigIds(q, 2));
  for (const s of searchSets) {
    if (!s) continue;
    for (const id of s) allBigIds.add(id);
  }

  console.log(
    `📦 BigIDs recolectados: ${allBigIds.size} únicos ` +
      `(seeds: ${afterSeeds}, +bundles: ${afterBundles}, +SIGLs/collections: ${afterCatalogs}, +${SEARCH_QUERIES.length} búsquedas: ${allBigIds.size})`
  );

  return [...allBigIds];
}

async function main() {
  const startedAt = Date.now();
  loadDotEnv();

  const apiKey = process.env.ITAD_API_KEY;
  if (!apiKey) {
    console.error('❌ Falta ITAD_API_KEY en el entorno o en .env');
    process.exit(1);
  }

  console.log('🚀 Iniciando cosecha completa de catálogo Xbox PC Argentina...');
  const seedBigIdSet = new Set(DESCUENTAZO_CANDIDATES.map((c) => c.xboxBigId.toUpperCase()));
  const seedByBigId = new Map(DESCUENTAZO_CANDIDATES.map((c) => [c.xboxBigId.toUpperCase(), c]));

  const allBigIds = await harvestAllBigIds();

  console.log(`🔍 Consultando precios DisplayCatalog AR para ${allBigIds.length} BigIDs...`);
  const msProducts = await fetchProductsByBigIds(allBigIds, 8);
  console.log(`✅ DisplayCatalog devolvió ${msProducts.length} productos PC válidos en AR.`);

  // Keep valid PC games with ARS price <= 8000 (plus all verified seeds)
  const eligibleByNormTitle = new Map();
  const guaranteedSeedProducts = [];

  for (const prod of msProducts) {
    const pid = prod.productId.toUpperCase();
    const isSeed = seedBigIdSet.has(pid);

    if (!prod.price || prod.price.currency !== 'ARS' || !(prod.price.amount > 0)) continue;

    if (isSeed) {
      guaranteedSeedProducts.push(prod);
      continue;
    }

    if (prod.isAddon || prod.isCosmeticOrAddon || isSoundtrackTitle(prod.title)) continue;
    if (prod.price.amount > 8000) continue;

    const norm = normalizeGameTitle(prod.title);
    if (!norm || norm.length < 2) continue;

    const existing = eligibleByNormTitle.get(norm);
    if (!existing) {
      eligibleByNormTitle.set(norm, prod);
    } else {
      // Prefer non-bundle base edition, then cheaper ARS price
      const existingPenalty = existing.isBundle ? 1 : 0;
      const candPenalty = prod.isBundle ? 1 : 0;
      if (
        candPenalty < existingPenalty ||
        (candPenalty === existingPenalty && prod.price.amount < existing.price.amount)
      ) {
        eligibleByNormTitle.set(norm, prod);
      }
    }
  }

  // Merge guaranteed seeds + deduplicated harvested games
  const candidateMsByBigId = new Map();
  for (const prod of guaranteedSeedProducts) {
    candidateMsByBigId.set(prod.productId.toUpperCase(), prod);
  }
  for (const prod of eligibleByNormTitle.values()) {
    const pid = prod.productId.toUpperCase();
    if (!candidateMsByBigId.has(pid)) {
      candidateMsByBigId.set(pid, prod);
    }
  }

  const candidateMsList = [...candidateMsByBigId.values()];
  console.log(`🎯 Juegos PC AR elegibles (<= $8.000 ARS + seeds): ${candidateMsList.length}`);

  // Resolve ITAD UUIDs via Steam AppIDs for seeds + batch title lookup for everything else
  const seedAppIds = DESCUENTAZO_CANDIDATES.map((c) => c.steamAppId);
  const titleQueryToProducts = new Map();
  const titlesToLookup = [];

  for (const prod of candidateMsList) {
    if (seedBigIdSet.has(prod.productId.toUpperCase())) continue;
    const cleaned = cleanTitleForCrossSearch(prod.title);
    const variants = [...new Set([cleaned, prod.title].map((s) => s.trim()).filter(Boolean))];
    for (const v of variants) {
      if (!titleQueryToProducts.has(v)) {
        titleQueryToProducts.set(v, []);
        titlesToLookup.push(v);
      }
      titleQueryToProducts.get(v).push(prod);
    }
  }

  console.log(`🔗 Buscando IDs de ITAD por título (${titlesToLookup.length} variantes) + seeds...`);
  const [seedLookupMap, titleLookupMap, itadFxRate, dolaresRes] = await Promise.all([
    lookupItadIdsBySteamAppIds(apiKey, seedAppIds),
    lookupItadIdsByTitles(titlesToLookup, 6),
    getItadUsdToArsRate(apiKey, getLastKnownRates()).catch(() => 1621),
    getDolares().catch(() => ({ rates: getLastKnownRates() }))
  ]);

  const oficialRate = Number(dolaresRes?.rates?.oficial) || 1650;

  // Build pairs of { itadId, msProd, isSeed, seed }
  const pairsByKey = new Map();

  for (const seed of DESCUENTAZO_CANDIDATES) {
    const itadId = seedLookupMap[`app/${seed.steamAppId}`];
    const msProd = candidateMsByBigId.get(seed.xboxBigId.toUpperCase());
    if (itadId && msProd) {
      pairsByKey.set(`${itadId}::${msProd.productId}`, { itadId, msProd, isSeed: true, seed });
    }
  }

  for (const [queryTitle, itadId] of Object.entries(titleLookupMap)) {
    if (!itadId || typeof itadId !== 'string') continue;
    const prods = titleQueryToProducts.get(queryTitle) || [];
    for (const msProd of prods) {
      const key = `${itadId}::${msProd.productId}`;
      if (!pairsByKey.has(key)) {
        pairsByKey.set(key, { itadId, msProd, isSeed: false, seed: null });
      }
    }
  }

  const matchedPairs = [...pairsByKey.values()];
  const uniqueItadIds = [...new Set(matchedPairs.map((p) => p.itadId))];
  console.log(`🧩 Matches potenciales con ITAD: ${uniqueItadIds.length} juegos únicos`);

  console.log(`💸 Consultando precios Steam/Epic (ITAD) + metadata/reseñas para ${uniqueItadIds.length} juegos...`);
  const [pricesList, infoMap] = await Promise.all([
    fetchBatchPrices(apiKey, uniqueItadIds),
    fetchGamesInfoBatch(apiKey, uniqueItadIds, 10)
  ]);

  const priceMap = new Map();
  for (const entry of pricesList) {
    if (entry?.id) priceMap.set(entry.id, entry);
  }

  // Strictly verify matches and filter to >= 65% savings (current or regular)
  const bestByItadId = new Map();

  for (const pair of matchedPairs) {
    const { itadId, msProd, isSeed, seed } = pair;
    const priceData = priceMap.get(itadId);
    const info = infoMap.get(itadId);

    if (!priceData?.deals?.length) continue;

    // Extract best Steam and Epic USD deals
    let steamDeal = null;
    let epicDeal = null;
    let hasFreeStoreDeal = false;
    for (const rawDeal of priceData.deals) {
      const storeKey = SHOP_ID_TO_KEY[rawDeal?.shop?.id];
      if (storeKey !== 'steam' && storeKey !== 'epic') continue;
      const normalized = normalizeDealEntry(rawDeal, storeKey, itadFxRate);
      if (!normalized?.price) continue;
      if (!(normalized.price.amount > 0)) {
        hasFreeStoreDeal = true;
        continue;
      }
      if (normalized.price.currency !== 'USD') continue;
      if (storeKey === 'steam') {
        if (!steamDeal || normalized.price.amount < steamDeal.price.amount) steamDeal = normalized;
      } else if (!epicDeal || normalized.price.amount < epicDeal.price.amount) {
        epicDeal = normalized;
      }
    }

    if (hasFreeStoreDeal) continue;
    if (!steamDeal && !epicDeal) continue;

    const canonicalTitle = info?.title || seed?.title || msProd.title;

    // Enforce strict single-game + identity + title + Developer/Publisher matching for ALL candidates
    if (info?.type !== 'game') continue;
    const rawAppId = Number(info?.appid);
    const steamAppId = Number.isInteger(rawAppId) && rawAppId > 0 ? rawAppId : null;
    const expectedOrgs = [...(info?.developers || []), ...(info?.publishers || [])];

    if (!steamAppId) {
      // Epic-backed game without Steam AppID: require verified org metadata on both sides
      if (!epicDeal) continue;
      if (!([msProd.developerName, msProd.publisherName].some(Boolean) && expectedOrgs.length > 0)) {
        continue;
      }
    }

    if (
      msProd.isAddon ||
      msProd.isCosmeticOrAddon ||
      isSoundtrackTitle(canonicalTitle) ||
      isSoundtrackTitle(msProd.title)
    ) {
      continue;
    }

    if (!areStoreOrgsCompatible([msProd.developerName, msProd.publisherName], expectedOrgs)) {
      continue;
    }

    const strictMatched = matchXboxProductToGame(canonicalTitle, [msProd], {
      paidElsewhere: true,
      expectedOrgs
    });
    if (!strictMatched) continue;

    const regularXboxArs = msProd.regular?.amount || msProd.price.amount;
    let currentPct = 0;
    let regularPct = 0;
    let refUsd = 0;
    for (const deal of [steamDeal, epicDeal]) {
      if (!deal) continue;
      const cur = computeXboxSavingsVsSteamPct(deal.price.amount, msProd.price.amount, oficialRate);
      const reg = computeXboxSavingsVsSteamPct(
        deal.regular?.amount || deal.price.amount,
        regularXboxArs,
        oficialRate
      );
      if (cur > currentPct) {
        currentPct = cur;
        refUsd = deal.price.amount;
      }
      if (reg > regularPct) regularPct = reg;
    }

    const bestPotentialPct = Math.max(currentPct, regularPct);
    if (!isSeed && bestPotentialPct < 65) continue;

    const image =
      info?.assets?.banner400 ||
      info?.assets?.banner300 ||
      info?.assets?.boxart ||
      info?.assets?.banner145 ||
      msProd.image ||
      null;

    const candidateObj = {
      itadId,
      xboxBigId: msProd.productId.toUpperCase(),
      title: canonicalTitle,
      slug: info?.slug || '',
      image,
      steamAppId,
      ...(steamAppId ? {} : { epicOnly: true }),
      steamReview: info?.steamReview || null,
      _xboxUrl: msProd.url,
      _isSeed: isSeed,
      _xboxArs: msProd.price.amount,
      _steamUsd: refUsd,
      _currentPct: currentPct,
      _regularPct: regularPct
    };

    const existing = bestByItadId.get(itadId);
    if (!existing) {
      bestByItadId.set(itadId, candidateObj);
    } else if (isSeed && !existing._isSeed) {
      bestByItadId.set(itadId, candidateObj);
    } else if (isSeed === existing._isSeed && candidateObj._xboxArs < existing._xboxArs) {
      bestByItadId.set(itadId, candidateObj);
    }
  }

  const preUrlCandidates = [...bestByItadId.values()];
  console.log(`🔎 Verificando links reales de Xbox Store para ${preUrlCandidates.length} candidatos (>= 65% ahorro)...`);

  const urlChecks = await runPool(preUrlCandidates, 12, (cand) => verifyXboxStoreUrl(cand._xboxUrl));
  const verifiedCandidates = [];
  let brokenUrlCount = 0;

  for (let i = 0; i < preUrlCandidates.length; i++) {
    const cand = preUrlCandidates[i];
    if (urlChecks[i]) {
      verifiedCandidates.push(cand);
    } else {
      brokenUrlCount++;
    }
  }

  verifiedCandidates.sort((a, b) => {
    if (b._currentPct !== a._currentPct) return b._currentPct - a._currentPct;
    return a._xboxArs - b._xboxArs;
  });

  const ge90Now = verifiedCandidates.filter((c) => c._currentPct >= 90).length;
  const ge80Now = verifiedCandidates.filter((c) => c._currentPct >= 80).length;

  const cleanCandidates = verifiedCandidates.map(
    ({ itadId, xboxBigId, title, slug, image, steamAppId, epicOnly, steamReview }) => ({
      itadId,
      xboxBigId,
      title,
      slug,
      image,
      steamAppId,
      ...(epicOnly ? { epicOnly: true } : {}),
      steamReview
    })
  );

  const output = {
    generatedAt: new Date().toISOString(),
    baseUsdRate: oficialRate,
    totalScannedBigIds: allBigIds.length,
    totalPcCatalogAr: msProducts.length,
    totalCandidates: cleanCandidates.length,
    stats: {
      ge90Now,
      ge80Now,
      brokenUrlsFiltered: brokenUrlCount
    },
    candidates: cleanCandidates
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf8');

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `\n✅ Cosecha terminada en ${elapsedSec}s!\n` +
      `   • BigIDs escaneados: ${allBigIds.length}\n` +
      `   • Candidatos verificados guardados (>= 65% ahorro): ${cleanCandidates.length}\n` +
      `   • Activos ahora >= 90% más barato: ${ge90Now}\n` +
      `   • Activos ahora >= 80% más barato: ${ge80Now}\n` +
      `   • Links 404 filtrados: ${brokenUrlCount}\n` +
      `   • Archivo guardado: ${OUTPUT_PATH}\n`
  );

  console.log('🔥 Top 20 Descuentazos ahora:');
  console.table(
    verifiedCandidates.slice(0, 20).map((c) => ({
      Juego: c.title.slice(0, 42),
      'Xbox ARS': `$${Math.round(c._xboxArs)}`,
      'Steam USD': `US$${c._steamUsd.toFixed(2)}`,
      'Ahorro': `-${c._currentPct}%`,
      BigID: c.xboxBigId
    }))
  );
}

main().catch((err) => {
  console.error('❌ Error en harvestDescuentazos:', err);
  process.exit(1);
});
