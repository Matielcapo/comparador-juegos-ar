import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { TtlCache } from './src/cache.mjs';
import { getHttpStats } from './src/httpClient.mjs';
import { getDolares, getLastKnownRates, getDolarCacheStats } from './src/dolarClient.mjs';
import {
  TARGET_SHOPS,
  SHOP_ID_TO_KEY,
  getShopsAr,
  testApiKey,
  getItadUsdToArsRate,
  searchGames,
  fetchBatchPrices,
  normalizeDealEntry,
  normalizeHistoryLow,
  lookupGameBySteamAppId,
  lookupItadIdsBySteamAppIds,
  fetchGamesInfoBatch
} from './src/itadClient.mjs';
import {
  getEpicFreeGames,
  getEpicCacheStats,
  extractEpicSlug,
  lookupEpicProductBySlug
} from './src/epicStore.mjs';
import { extractSteamAppId, fetchSteamWishlistAppIds } from './src/steamStore.mjs';
import { createRateLimiter, getClientIp } from './src/rateLimit.mjs';
import {
  isRedisConfigured,
  redisGetJson,
  redisSetJson,
  redisRateLimitCheck,
  getRedisStats
} from './src/redisStore.mjs';
import { getDescuentazos, getDescuentazosCacheStats } from './src/descuentazos.mjs';
import {
  extractXboxBigId,
  cleanTitleForCrossSearch,
  normalizeGameTitle,
  isSoundtrackTitle,
  fetchProductsByBigIds,
  fetchBundleItemSummaries,
  fetchRelatedBundlesForProducts,
  verifyXboxStoreUrl,
  searchXboxPcArgentina,
  matchXboxProductToGame,
  findRelatedXboxBundles,
  toXboxDealObject,
  getMicrosoftCacheStats
} from './src/microsoftStore.mjs';
import {
  DEFAULT_BUNDLE_SEEDS,
  getBundleBotState,
  loadSavedBundleSnapshot,
  triggerBundleScan
} from './src/xboxBundleBot.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fsSync.existsSync(envPath)) return;
  const content = fsSync.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT) || 3456;
const compareCache = new TtlCache({ defaultTtlMs: 3 * 60 * 1000, maxSize: 120 });
const suggestCache = new TtlCache({ defaultTtlMs: 10 * 60 * 1000, maxSize: 300 });
const searchRateLimiter = createRateLimiter({ maxRequests: 20, windowMs: 60 * 1000 });
const suggestRateLimiter = createRateLimiter({ maxRequests: 60, windowMs: 60 * 1000 });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendCompressed(req, res, statusCode, contentType, bodyBuffer, extraHeaders = {}) {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  const headers = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...extraHeaders
  };

  if (bodyBuffer.length > 1024 && /\bgzip\b/i.test(acceptEnc)) {
    return new Promise((resolve) => {
      zlib.gzip(bodyBuffer, (err, compressed) => {
        if (err) {
          res.writeHead(statusCode, headers);
          res.end(bodyBuffer);
          resolve();
          return;
        }
        res.writeHead(statusCode, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
        res.end(compressed);
        resolve();
      });
    });
  }

  res.writeHead(statusCode, headers);
  res.end(bodyBuffer);
  return Promise.resolve();
}

function sendJson(req, res, statusCode, payload, startedAt = null, cacheControl = 'no-store', extraHeaders = {}) {
  const extra = { 'Cache-Control': cacheControl, ...extraHeaders };
  if (startedAt !== null) {
    extra['X-Response-Time-Ms'] = String(Date.now() - startedAt);
  }
  const buffer = Buffer.from(JSON.stringify(payload), 'utf8');
  return sendCompressed(req, res, statusCode, 'application/json; charset=utf-8', buffer, extra);
}

async function checkSearchRateLimit(req, res, startedAt = null) {
  const ip = getClientIp(req);
  const redisVerdict = await redisRateLimitCheck(`search:${ip}`, 20, 60);
  const verdict = redisVerdict || searchRateLimiter.check(ip);
  if (!verdict.allowed) {
    sendJson(
      req,
      res,
      429,
      {
        error: 'RATE_LIMITED',
        message: `Demasiadas búsquedas seguidas (máximo ${verdict.limit} por minuto). Esperá ${verdict.retryAfterSec}s y volvé a intentar.`,
        retryAfterSec: verdict.retryAfterSec
      },
      startedAt,
      'no-store',
      {
        'Retry-After': String(verdict.retryAfterSec),
        'X-RateLimit-Limit': String(verdict.limit),
        'X-RateLimit-Remaining': '0'
      }
    );
    return false;
  }
  return true;
}

function resolveApiKey(req) {
  const headerKey = req.headers['x-itad-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  return process.env.ITAD_API_KEY?.trim() || '';
}

function hashKey(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 12);
}

function buildCompareCacheKey(apiKey, query, limit, includeDlc) {
  return `${hashKey(apiKey)}::${query.toLowerCase()}::${limit}::${includeDlc}`;
}

async function runComparePipeline({ apiKey, query, limit, includeDlc }) {
  // Check if user pasted an Xbox/Microsoft Store URL, BigID, Steam Store URL, or Epic Store URL
  const explicitBigId = extractXboxBigId(query);
  const explicitSteamAppId = explicitBigId ? null : extractSteamAppId(query);
  const explicitEpicSlug = explicitBigId || explicitSteamAppId ? null : extractEpicSlug(query);
  let explicitMsProduct = null;
  let explicitSteamGame = null;
  let effectiveQuery = query;

  if (explicitBigId) {
    const prods = await fetchProductsByBigIds([explicitBigId]);
    if (prods.length > 0) {
      explicitMsProduct = prods[0];
      effectiveQuery = cleanTitleForCrossSearch(explicitMsProduct.title);
    }
  } else if (explicitSteamAppId) {
    const steamGame = await lookupGameBySteamAppId(apiKey, explicitSteamAppId);
    if (steamGame) {
      explicitSteamGame = steamGame;
      effectiveQuery = steamGame.title || query;
    }
  } else if (explicitEpicSlug) {
    const epicProduct = await lookupEpicProductBySlug(explicitEpicSlug);
    if (epicProduct?.title) {
      effectiveQuery = epicProduct.title;
    }
  }

  // Run ITAD search, ITAD FX calibration, and Microsoft Store AR direct search in parallel
  const [itadSearchRes, itadFxRes, msSearchRes] = await Promise.allSettled([
    explicitSteamGame
      ? Promise.resolve([explicitSteamGame])
      : searchGames(apiKey, effectiveQuery, limit),
    getItadUsdToArsRate(apiKey, getLastKnownRates()),
    searchXboxPcArgentina(effectiveQuery, 15)
  ]);

  if (itadSearchRes.status === 'rejected') {
    throw itadSearchRes.reason;
  }

  const rawSearch = itadSearchRes.value;
  const itadUsdToArsRate = itadFxRes.status === 'fulfilled' ? itadFxRes.value : 1621;
  const msProducts = msSearchRes.status === 'fulfilled' ? msSearchRes.value : [];

  if (explicitMsProduct && !msProducts.some((p) => p.productId === explicitMsProduct.productId)) {
    msProducts.unshift(explicitMsProduct);
  }

  const candidates = (includeDlc || explicitSteamGame
    ? rawSearch
    : rawSearch.filter((g) => !g.type || g.type === 'game')
  ).filter((g) => !isSoundtrackTitle(g.title));

  const ids = candidates.map((g) => g.id).filter(Boolean);
  const pricesList = ids.length > 0 ? await fetchBatchPrices(apiKey, ids) : [];

  const priceMap = new Map();
  for (const entry of pricesList) {
    if (entry?.id) priceMap.set(entry.id, entry);
  }

  const usedMsIds = new Set();
  const savedSnapshotItems = loadSavedBundleSnapshot()?.items || [];
  const graphBundles = await fetchRelatedBundlesForProducts(msProducts);
  const combinedBundlePool = [...graphBundles, ...msProducts, ...savedSnapshotItems];

  const games = candidates.map((game) => {
    const priceData = priceMap.get(game.id);
    const stores = { steam: null, epic: null, xbox: null };

    for (const rawDeal of priceData?.deals || []) {
      const shopId = rawDeal?.shop?.id;
      const storeKey = SHOP_ID_TO_KEY[shopId];
      if (!storeKey) continue;

      const normalized = normalizeDealEntry(rawDeal, storeKey, itadUsdToArsRate);
      if (!normalized?.price) continue;

      const existing = stores[storeKey];
      if (!existing || normalized.price.amount < existing.price.amount) {
        stores[storeKey] = normalized;
      }
    }

    // Enrich or fallback Xbox PC / Microsoft Store directly from MS Store AR
    const paidElsewhere = Boolean(
      (stores.steam?.price?.amount > 0) || (stores.epic?.price?.amount > 0)
    );
    const msMatch = matchXboxProductToGame(game.title, msProducts, {
      includeDlc,
      paidElsewhere
    });
    if (msMatch) {
      usedMsIds.add(msMatch.productId);
      if (!stores.xbox) {
        stores.xbox = toXboxDealObject(msMatch);
      } else {
        // Attach Game Pass & bundle info onto ITAD's Xbox deal
        stores.xbox.inGamePass = Boolean(msMatch.inGamePass);
        stores.xbox.gamePassDiscountPrice = msMatch.gamePassDiscountPrice || null;
        stores.xbox.review = msMatch.review || null;
        stores.xbox.productId = msMatch.productId;
        stores.xbox.isBundle = Boolean(msMatch.isBundle);
        stores.xbox.bundledCount = Number(msMatch.bundledCount) || 0;
        stores.xbox.bundledIds = Array.isArray(msMatch.bundledIds) ? msMatch.bundledIds : [];
      }
    }

    const xboxProductId = stores.xbox?.productId || msMatch?.productId || null;
    const basePriceArs =
      stores.xbox?.price?.currency === 'ARS' ? Number(stores.xbox.price.amount) : null;
    const baseIsPlayAnywhere = Boolean(msMatch?.isPlayAnywhere || stores.xbox?.isPlayAnywhere);

    let relatedBundles = findRelatedXboxBundles(
      game.title,
      xboxProductId,
      combinedBundlePool,
      { basePriceArs, baseIsPlayAnywhere, maxBundles: 4 }
    );

    // If base game has no standalone Xbox price, promote a matching edition bundle
    // when its normalized title starts with all base game tokens (e.g. Metro Exodus Enhanced Edition)
    if (!stores.xbox && relatedBundles.length > 0) {
      const gameNorm = normalizeGameTitle(game.title);
      const firstBundleNorm = normalizeGameTitle(relatedBundles[0].title);
      if (gameNorm && firstBundleNorm.startsWith(gameNorm)) {
        const promoted = relatedBundles[0];
        stores.xbox = toXboxDealObject(promoted);
        relatedBundles = relatedBundles.slice(1);
      }
    }

    if (stores.xbox) {
      stores.xbox.relatedBundles = relatedBundles;
    }

    const image =
      game.assets?.banner400 ||
      game.assets?.banner300 ||
      game.assets?.boxart ||
      game.assets?.banner145 ||
      msMatch?.image ||
      null;

    return {
      id: game.id,
      slug: game.slug || '',
      title: game.title || 'Sin título',
      type: game.type || 'game',
      image,
      historyLow: normalizeHistoryLow(priceData?.historyLow, itadUsdToArsRate),
      xboxBundles: relatedBundles,
      stores
    };
  });

  // If user pasted an explicit Xbox BigID that didn't match an ITAD card (or ITAD returned none),
  // attach it or prepend it as its own card so it ALWAYS shows up.
  if (explicitMsProduct && !usedMsIds.has(explicitMsProduct.productId)) {
    const firstMatch = games.find((g) => !g.stores.xbox);
    if (firstMatch && games.length === 1) {
      firstMatch.stores.xbox = toXboxDealObject(explicitMsProduct);
      usedMsIds.add(explicitMsProduct.productId);
    } else {
      games.unshift({
        id: `ms-${explicitMsProduct.productId}`,
        slug: explicitMsProduct.productId.toLowerCase(),
        title: explicitMsProduct.title,
        type: explicitMsProduct.isAddon ? 'dlc' : 'game',
        image: explicitMsProduct.image,
        historyLow: null,
        stores: {
          steam: null,
          epic: null,
          xbox: toXboxDealObject(explicitMsProduct)
        }
      });
      usedMsIds.add(explicitMsProduct.productId);
    }
  }

  // If ITAD returned nothing at all, surface up to 4 direct Microsoft Store AR PC results
  if (games.length === 0 && msProducts.length > 0) {
    const filteredMs = (includeDlc ? msProducts : msProducts.filter((p) => !p.isAddon)).filter(
      (p) => !isSoundtrackTitle(p.title)
    );
    for (const prod of filteredMs.slice(0, 4)) {
      if (usedMsIds.has(prod.productId)) continue;
      games.push({
        id: `ms-${prod.productId}`,
        slug: prod.productId.toLowerCase(),
        title: prod.title,
        type: prod.isAddon ? 'dlc' : 'game',
        image: prod.image,
        historyLow: null,
        stores: {
          steam: null,
          epic: null,
          xbox: toXboxDealObject(prod)
        }
      });
    }
  }

  // Verify all direct Microsoft Store / Xbox URLs live so broken 404 links never render
  const urlsToVerify = new Set();
  for (const g of games) {
    if (g.stores.xbox?.source === 'microsoft_direct' && g.stores.xbox.url) {
      urlsToVerify.add(g.stores.xbox.url);
    }
    for (const b of g.xboxBundles || []) {
      if (b?.url) urlsToVerify.add(b.url);
    }
    for (const b of g.stores.xbox?.relatedBundles || []) {
      if (b?.url) urlsToVerify.add(b.url);
    }
  }

  if (urlsToVerify.size > 0) {
    const urlValidityMap = new Map();
    await Promise.all(
      [...urlsToVerify].map(async (u) => {
        urlValidityMap.set(u, await verifyXboxStoreUrl(u));
      })
    );

    for (const g of games) {
      if (
        g.stores.xbox?.source === 'microsoft_direct' &&
        g.stores.xbox.url &&
        urlValidityMap.get(g.stores.xbox.url) === false
      ) {
        g.stores.xbox = null;
      }

      if (Array.isArray(g.xboxBundles)) {
        g.xboxBundles = g.xboxBundles.filter((b) => urlValidityMap.get(b.url) !== false);
      }
      if (g.stores.xbox && Array.isArray(g.stores.xbox.relatedBundles)) {
        g.stores.xbox.relatedBundles = g.stores.xbox.relatedBundles.filter(
          (b) => urlValidityMap.get(b.url) !== false
        );
      }
    }
  }

  const pricedGames = games.filter(
    (g) =>
      Boolean(g.stores.steam?.price || g.stores.epic?.price || g.stores.xbox?.price) ||
      (g.xboxBundles?.length || 0) > 0
  );

  // Attach Steam reviews + AppID from ITAD game info (cached 12h per game)
  const itadPricedIds = pricedGames
    .map((g) => g.id)
    .filter((id) => id && !String(id).startsWith('ms-'));
  if (itadPricedIds.length > 0) {
    const infoMap = await fetchGamesInfoBatch(apiKey, itadPricedIds, 6);
    for (const g of pricedGames) {
      const info = infoMap.get(g.id);
      if (info) {
        g.steamReview = info.steamReview || null;
        g.steamAppId = info.appid || null;
        if (!g.image && info.assets) {
          g.image =
            info.assets.banner400 ||
            info.assets.banner300 ||
            info.assets.boxart ||
            info.assets.banner145 ||
            null;
        }
      } else {
        g.steamReview = null;
        g.steamAppId = null;
      }
    }
  }

  return {
    query,
    effectiveQuery,
    count: pricedGames.length,
    itadFxRate: Number(itadUsdToArsRate.toFixed(4)),
    sources: {
      itad: true,
      microsoftDirect: msProducts.length > 0
    },
    games: pricedGames
  };
}

async function enrichGamesByItadIds(apiKey, ids, { includeXboxLookup = true } = {}) {
  const uniqueIds = [...new Set((ids || []).filter((id) => id && !String(id).startsWith('ms-')))].slice(0, 30);
  if (uniqueIds.length === 0) return [];

  const [pricesList, infoMap, itadUsdToArsRate] = await Promise.all([
    fetchBatchPrices(apiKey, uniqueIds),
    fetchGamesInfoBatch(apiKey, uniqueIds, 6),
    getItadUsdToArsRate(apiKey, getLastKnownRates()).catch(() => 1621)
  ]);

  const priceMap = new Map();
  for (const entry of pricesList) {
    if (entry?.id) priceMap.set(entry.id, entry);
  }

  const baseGames = uniqueIds
    .map((id) => {
      const info = infoMap.get(id);
      if (!info?.title) return null;
      const priceData = priceMap.get(id);
      const stores = { steam: null, epic: null, xbox: null };

      for (const rawDeal of priceData?.deals || []) {
        const shopId = rawDeal?.shop?.id;
        const storeKey = SHOP_ID_TO_KEY[shopId];
        if (!storeKey) continue;
        const normalized = normalizeDealEntry(rawDeal, storeKey, itadUsdToArsRate);
        if (!normalized?.price) continue;
        const existing = stores[storeKey];
        if (!existing || normalized.price.amount < existing.price.amount) {
          stores[storeKey] = normalized;
        }
      }

      const image =
        info.assets?.banner400 ||
        info.assets?.banner300 ||
        info.assets?.boxart ||
        info.assets?.banner145 ||
        null;

      return {
        id,
        slug: info.slug || '',
        title: info.title,
        type: info.type || 'game',
        image,
        steamAppId: info.appid || null,
        steamReview: info.steamReview || null,
        historyLow: normalizeHistoryLow(priceData?.historyLow, itadUsdToArsRate),
        xboxBundles: [],
        stores
      };
    })
    .filter(Boolean);

  // Enrich Xbox AR prices in parallel (capped concurrency to stay fast on serverless)
  if (includeXboxLookup && baseGames.length > 0) {
    const targets = baseGames.slice(0, 12);
    let idx = 0;
    async function worker() {
      while (idx < targets.length) {
        const game = targets[idx++];
        try {
          const msProducts = await searchXboxPcArgentina(game.title, 6);
          const paidElsewhere = Boolean(
            (game.stores.steam?.price?.amount > 0) || (game.stores.epic?.price?.amount > 0)
          );
          const msMatch = matchXboxProductToGame(game.title, msProducts, {
            includeDlc: false,
            paidElsewhere
          });
          if (msMatch) {
            const deal = toXboxDealObject(msMatch);
            if (!game.stores.xbox) {
              const valid = deal.url ? await verifyXboxStoreUrl(deal.url) : true;
              if (valid) game.stores.xbox = deal;
            } else {
              game.stores.xbox.inGamePass = Boolean(msMatch.inGamePass);
              game.stores.xbox.review = msMatch.review || null;
              game.stores.xbox.productId = msMatch.productId;
            }
          }
        } catch {
          // Ignore individual Xbox fallback failures
        }
      }
    }
    const workers = Array.from({ length: Math.min(4, targets.length) }, () => worker());
    await Promise.all(workers);
  }

  return baseGames;
}

async function handleSuggest(req, res, searchParams) {
  const startedAt = Date.now();
  const verdict = suggestRateLimiter.check(getClientIp(req));
  if (!verdict.allowed) {
    return sendJson(req, res, 429, { suggestions: [] }, startedAt);
  }

  const apiKey = resolveApiKey(req);
  const query = (searchParams.get('q') || '').trim();
  if (!apiKey || query.length < 2 || /^https?:\/\//i.test(query)) {
    return sendJson(req, res, 200, { suggestions: [] }, startedAt);
  }

  const cacheKey = `${hashKey(apiKey)}::${query.toLowerCase()}`;
  try {
    const { value } = await suggestCache.getOrLoad(cacheKey, async () => {
      const raw = await searchGames(apiKey, query, 8);
      return raw
        .filter((g) => (!g.type || g.type === 'game') && !isSoundtrackTitle(g.title))
        .slice(0, 6)
        .map((g) => ({
          id: g.id,
          title: g.title || '',
          image: g.assets?.banner145 || g.assets?.banner300 || g.assets?.boxart || null
        }));
    });

    const cacheControl = req.headers['x-itad-key']
      ? 'no-store'
      : 'public, s-maxage=600, stale-while-revalidate=1200';
    return sendJson(req, res, 200, { suggestions: value }, startedAt, cacheControl);
  } catch {
    return sendJson(req, res, 200, { suggestions: [] }, startedAt);
  }
}

async function handleCompare(req, res, searchParams) {
  const startedAt = Date.now();
  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    return sendJson(
      req,
      res,
      401,
      {
        error: 'MISSING_API_KEY',
        message: 'Falta la API Key de IsThereAnyDeal. Configurala desde el botón "API Key ITAD".'
      },
      startedAt
    );
  }

  const query = (searchParams.get('q') || '').trim();
  if (!query) {
    return sendJson(
      req,
      res,
      400,
      { error: 'EMPTY_QUERY', message: 'Escribí el nombre de un juego.' },
      startedAt
    );
  }

  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 12, 1), 24);
  const includeDlc = searchParams.get('includeDlc') === 'true';
  const cacheKey = buildCompareCacheKey(apiKey, query, limit, includeDlc);

  try {
    const { value, cached } = await compareCache.getOrLoad(cacheKey, async () => {
      const redisKey = `cmp:${cacheKey}`;
      const fromRedis = await redisGetJson(redisKey);
      if (fromRedis) return fromRedis;
      const fresh = await runComparePipeline({ apiKey, query, limit, includeDlc });
      redisSetJson(redisKey, fresh, 180).catch(() => {});
      return fresh;
    });

    const cacheControl = req.headers['x-itad-key']
      ? 'no-store'
      : 'public, s-maxage=300, stale-while-revalidate=600';

    return sendJson(
      req,
      res,
      200,
      {
        ...value,
        cached,
        durationMs: Date.now() - startedAt
      },
      startedAt,
      cacheControl
    );
  } catch (err) {
    const status = err.status || 502;
    return sendJson(
      req,
      res,
      status,
      {
        error: err.code || 'COMPARE_ERROR',
        message: err.message
      },
      startedAt
    );
  }
}

async function handleXboxProduct(req, res, searchParams) {
  const startedAt = Date.now();
  const raw = (searchParams.get('id') || '').trim();
  const bigId = extractXboxBigId(raw);
  if (!bigId) {
    return sendJson(
      req,
      res,
      400,
      { error: 'INVALID_XBOX_ID', message: 'Pasá un ProductId o URL válida de Xbox / Microsoft Store.' },
      startedAt
    );
  }
  const products = await fetchProductsByBigIds([bigId]);
  if (products.length === 0) {
    return sendJson(
      req,
      res,
      404,
      { error: 'XBOX_PRODUCT_NOT_FOUND', message: `No se encontró el producto ${bigId} para PC en AR.` },
      startedAt
    );
  }
  return sendJson(req, res, 200, { product: products[0] }, startedAt);
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Body demasiado grande');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text);
}

async function handleBundleItems(req, res, searchParams) {
  const startedAt = Date.now();
  const rawIds = (searchParams.get('ids') || '').trim();
  if (!rawIds) {
    return sendJson(
      req,
      res,
      400,
      { error: 'MISSING_IDS', message: 'Indicá los BigIDs separados por coma.' },
      startedAt
    );
  }
  const ids = rawIds
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[9BC][A-Z0-9]{11}$/.test(s))
    .slice(0, 25);

  if (ids.length === 0) {
    return sendJson(
      req,
      res,
      400,
      { error: 'INVALID_IDS', message: 'No se encontraron ProductIds válidos.' },
      startedAt
    );
  }

  try {
    const items = await fetchBundleItemSummaries(ids);
    return sendJson(
      req,
      res,
      200,
      { count: items.length, items },
      startedAt,
      'public, s-maxage=1800, stale-while-revalidate=3600'
    );
  } catch (err) {
    return sendJson(
      req,
      res,
      502,
      { error: 'BUNDLE_ITEMS_ERROR', message: err.message },
      startedAt
    );
  }
}

async function handleEpicFree(req, res) {
  const startedAt = Date.now();
  try {
    const data = await getEpicFreeGames();
    return sendJson(
      req,
      res,
      200,
      data,
      startedAt,
      'public, s-maxage=1800, stale-while-revalidate=3600'
    );
  } catch (err) {
    return sendJson(
      req,
      res,
      502,
      { error: 'EPIC_FREE_ERROR', message: err.message },
      startedAt
    );
  }
}

async function handleDescuentazos(req, res, searchParams) {
  const startedAt = Date.now();
  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    return sendJson(
      req,
      res,
      401,
      { error: 'MISSING_API_KEY', message: 'Falta la API Key de IsThereAnyDeal.' },
      startedAt
    );
  }

  if (req.headers['x-itad-key']) {
    if (!(await checkSearchRateLimit(req, res, startedAt))) return;
  }

  const rawMin = Number(searchParams.get('minPct'));
  const minDiscountPct = Number.isFinite(rawMin) && rawMin > 0 ? Math.min(Math.max(rawMin, 80), 99) : 90;

  try {
    const data = await getDescuentazos({ apiKey, minDiscountPct });
    const cacheControl = req.headers['x-itad-key']
      ? 'no-store'
      : 'public, s-maxage=1800, stale-while-revalidate=3600';
    return sendJson(
      req,
      res,
      200,
      { ...data, durationMs: Date.now() - startedAt },
      startedAt,
      cacheControl
    );
  } catch (err) {
    return sendJson(
      req,
      res,
      err.status || 502,
      { error: err.code || 'DESCUENTAZOS_ERROR', message: err.message },
      startedAt
    );
  }
}

async function handleWishlistPrices(req, res) {
  const startedAt = Date.now();
  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    return sendJson(
      req,
      res,
      401,
      { error: 'MISSING_API_KEY', message: 'Falta la API Key de IsThereAnyDeal.' },
      startedAt
    );
  }

  try {
    const body = await readJsonBody(req);
    const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string' && x.trim()) : [];
    if (ids.length === 0) {
      return sendJson(req, res, 200, { count: 0, games: [] }, startedAt);
    }

    const games = await enrichGamesByItadIds(apiKey, ids.slice(0, 30), { includeXboxLookup: true });
    return sendJson(
      req,
      res,
      200,
      { count: games.length, games, durationMs: Date.now() - startedAt },
      startedAt
    );
  } catch (err) {
    return sendJson(
      req,
      res,
      err.status || 502,
      { error: err.code || 'WISHLIST_PRICES_ERROR', message: err.message },
      startedAt
    );
  }
}

async function handleSteamWishlist(req, res, searchParams) {
  const startedAt = Date.now();
  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    return sendJson(
      req,
      res,
      401,
      { error: 'MISSING_API_KEY', message: 'Falta la API Key de IsThereAnyDeal.' },
      startedAt
    );
  }

  const input = (searchParams.get('input') || '').trim();
  if (!input) {
    return sendJson(
      req,
      res,
      400,
      { error: 'MISSING_STEAM_INPUT', message: 'Ingresá tu SteamID64, usuario o link de perfil público.' },
      startedAt
    );
  }

  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 16, 1), 24);

  try {
    const { steamId64, totalInWishlist, appIds } = await fetchSteamWishlistAppIds(input, limit);
    if (appIds.length === 0) {
      return sendJson(
        req,
        res,
        200,
        {
          steamId64,
          totalInWishlist,
          importedCount: 0,
          games: [],
          message: 'Tu lista de deseados de Steam está vacía o configurada como privada.'
        },
        startedAt
      );
    }

    const lookupMap = await lookupItadIdsBySteamAppIds(apiKey, appIds);
    const itadIds = appIds
      .map((appId) => lookupMap[`app/${appId}`])
      .filter(Boolean);

    const games = await enrichGamesByItadIds(apiKey, itadIds, { includeXboxLookup: true });
    return sendJson(
      req,
      res,
      200,
      {
        steamId64,
        totalInWishlist,
        importedCount: games.length,
        games,
        durationMs: Date.now() - startedAt
      },
      startedAt
    );
  } catch (err) {
    return sendJson(
      req,
      res,
      err.status || 502,
      { error: err.code || 'STEAM_WISHLIST_ERROR', message: err.message },
      startedAt
    );
  }
}

async function serveStatic(req, res, reqPath) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const normalized = path.normalize(safePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, normalized);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(fullPath);
    const cacheHeaders =
      ext === '.svg' || ext === '.png' || ext === '.ico'
        ? { 'Cache-Control': 'public, max-age=86400' }
        : {};
    sendCompressed(req, res, 200, contentType, content, cacheHeaders);
  } catch {
    res.writeHead(404);
    res.end('Not Found');
  }
}

export async function handleApiRequest(req, res) {
  const host = String(req.headers.host || '').toLowerCase().split(':')[0];
  if (host === 'precioplay-ar.vercel.app') {
    res.writeHead(301, { Location: `https://precioplay.vercel.app${req.url || '/'}` });
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let pathname = reqUrl.pathname;
  if (pathname === '/api/handler' && reqUrl.searchParams.has('__path')) {
    const sub = reqUrl.searchParams.get('__path') || '';
    pathname = `/api/${sub.replace(/^\/+/, '')}`;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    const botState = getBundleBotState();
    return sendJson(req, res, 200, {
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      integrations: {
        itad: Boolean(process.env.ITAD_API_KEY?.trim()),
        microsoftDirect: true,
        dolarApi: true,
        redis: isRedisConfigured()
      },
      bundleBot: {
        scanning: botState.scanning,
        hasSnapshot: Boolean(botState.snapshot),
        lastScanAt: botState.snapshot?.lastScanAt || null,
        itemsCount: botState.snapshot?.totalFound || 0
      },
      caches: {
        compare: compareCache.stats(),
        suggest: suggestCache.stats(),
        dolar: getDolarCacheStats(),
        microsoft: getMicrosoftCacheStats(),
        epic: getEpicCacheStats(),
        descuentazos: getDescuentazosCacheStats(),
        redis: getRedisStats()
      },
      http: getHttpStats()
    });
  }

  if (req.method === 'GET' && pathname === '/api/config') {
    return sendJson(req, res, 200, {
      hasServerKey: Boolean(process.env.ITAD_API_KEY?.trim()),
      shops: TARGET_SHOPS,
      microsoftDirect: true
    });
  }

  if (req.method === 'GET' && pathname === '/api/dolares') {
    const startedAt = Date.now();
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
    const data = await getDolares({ forceRefresh });
    const cacheControl = forceRefresh
      ? 'no-store'
      : 'public, s-maxage=300, stale-while-revalidate=600';
    return sendJson(req, res, 200, data, startedAt, cacheControl);
  }

  if (req.method === 'GET' && pathname === '/api/epic/free') {
    return handleEpicFree(req, res);
  }

  if (req.method === 'GET' && pathname === '/api/descuentazos') {
    return handleDescuentazos(req, res, reqUrl.searchParams);
  }

  if (req.method === 'GET' && pathname === '/api/itad/shops') {
    const startedAt = Date.now();
    try {
      const shops = await getShopsAr();
      return sendJson(req, res, 200, { country: 'AR', shops }, startedAt);
    } catch (err) {
      return sendJson(
        req,
        res,
        502,
        { error: 'ITAD_SHOPS_ERROR', message: err.message },
        startedAt
      );
    }
  }

  if (req.method === 'GET' && pathname === '/api/itad/test-key') {
    const startedAt = Date.now();
    const apiKey = resolveApiKey(req);
    if (!apiKey) {
      return sendJson(
        req,
        res,
        400,
        { valid: false, error: 'MISSING_API_KEY', message: 'Ingresá una API Key para validarla.' },
        startedAt
      );
    }
    try {
      const result = await testApiKey(apiKey);
      return sendJson(req, res, 200, result, startedAt);
    } catch (err) {
      return sendJson(
        req,
        res,
        502,
        { valid: false, error: `Error de red al validar la clave: ${err.message}` },
        startedAt
      );
    }
  }

  if (req.method === 'GET' && pathname === '/api/itad/suggest') {
    return handleSuggest(req, res, reqUrl.searchParams);
  }

  if (req.method === 'GET' && pathname === '/api/itad/compare') {
    if (!(await checkSearchRateLimit(req, res, Date.now()))) return;
    return handleCompare(req, res, reqUrl.searchParams);
  }

  if (req.method === 'POST' && pathname === '/api/itad/wishlist-prices') {
    if (!(await checkSearchRateLimit(req, res, Date.now()))) return;
    return handleWishlistPrices(req, res);
  }

  if (req.method === 'GET' && pathname === '/api/steam/wishlist') {
    if (!(await checkSearchRateLimit(req, res, Date.now()))) return;
    return handleSteamWishlist(req, res, reqUrl.searchParams);
  }

  if (req.method === 'GET' && pathname === '/api/xbox/product') {
    return handleXboxProduct(req, res, reqUrl.searchParams);
  }

  if (req.method === 'GET' && pathname === '/api/xbox/bundle-items') {
    return handleBundleItems(req, res, reqUrl.searchParams);
  }

  if (req.method === 'GET' && pathname === '/api/bot/bundles') {
    const startedAt = Date.now();
    return sendJson(req, res, 200, getBundleBotState(), startedAt);
  }

  if (req.method === 'POST' && pathname === '/api/bot/bundles/scan') {
    const startedAt = Date.now();
    if (!(await checkSearchRateLimit(req, res, startedAt))) return;
    try {
      const body = await readJsonBody(req);
      const customTerms = String(body.customQuery || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const seeds =
        customTerms.length > 0
          ? [...new Set([...customTerms, ...DEFAULT_BUNDLE_SEEDS])]
          : DEFAULT_BUNDLE_SEEDS;
      const pagesPerSeed = Math.min(Math.max(Number(body.pagesPerSeed) || 2, 1), 3);

      const snapshot = await triggerBundleScan({ seeds, pagesPerSeed });
      return sendJson(req, res, 200, { scanning: false, snapshot }, startedAt);
    } catch (err) {
      return sendJson(
        req,
        res,
        502,
        { error: 'BUNDLE_SCAN_ERROR', message: err.message },
        startedAt
      );
    }
  }

  if (req.method === 'GET' && !pathname.startsWith('/api/')) {
    return serveStatic(req, res, pathname);
  }

  if (pathname.startsWith('/api/')) {
    return sendJson(req, res, 404, { error: 'NOT_FOUND', path: pathname });
  }

  return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
}

export default handleApiRequest;

if (!process.env.VERCEL && process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const server = http.createServer(handleApiRequest);
  server.listen(PORT, () => {
    console.log(`PrecioPlay AR escuchando en http://localhost:${PORT}`);
  });
}
