import fs from 'node:fs';
import { TtlCache } from './cache.mjs';
import { getDolares, getLastKnownRates } from './dolarClient.mjs';
import {
  SHOP_ID_TO_KEY,
  getItadUsdToArsRate,
  lookupItadIdsBySteamAppIds,
  fetchBatchPrices,
  fetchGamesInfoBatch,
  normalizeDealEntry,
  normalizeHistoryLow
} from './itadClient.mjs';
import { fetchProductsByBigIds, toXboxDealObject } from './microsoftStore.mjs';
import { redisGetJson, redisSetJson } from './redisStore.mjs';

const descuentazosPoolCache = new TtlCache({ defaultTtlMs: 30 * 60 * 1000, maxSize: 4 });
const REDIS_POOL_KEY = 'descuentazos:pool:v4';
const CANDIDATES_FILE_URL = new URL('../data/descuentazos-candidates-ar.json', import.meta.url);

let cachedCandidateIndex = null;

function loadCandidateIndex() {
  if (cachedCandidateIndex) return cachedCandidateIndex;
  try {
    const raw = fs.readFileSync(CANDIDATES_FILE_URL, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.candidates) && parsed.candidates.length > 0) {
      cachedCandidateIndex = parsed.candidates;
      return cachedCandidateIndex;
    }
  } catch {
    // fallback to built-in seed list
  }
  return [];
}

export const DESCUENTAZO_CANDIDATES = [
  { title: 'Cuphead', steamAppId: 268910, xboxBigId: '9NJRX71M5X9P' },
  { title: 'Deep Rock Galactic', steamAppId: 548430, xboxBigId: '9NHFVWX1V7QJ' },
  { title: 'Children of Morta', steamAppId: 330020, xboxBigId: '9P675WH90SB4' },
  { title: 'Unpacking', steamAppId: 1135690, xboxBigId: '9NH5HN11FG4M' },
  { title: 'Brotato', steamAppId: 1942280, xboxBigId: '9P9VNSQK1W3K' },
  { title: 'Moonlighter', steamAppId: 606150, xboxBigId: '9P8XJRLCLH2P' },
  { title: 'Guacamelee! 2', steamAppId: 534550, xboxBigId: '9NVK1W7L093S' },
  { title: 'Stardew Valley', steamAppId: 413150, xboxBigId: '9MWR1NC6VQ6L' },
  { title: 'Katana ZERO', steamAppId: 460950, xboxBigId: '9P6CVNVMK56R' },
  { title: 'Enter the Gungeon', steamAppId: 311690, xboxBigId: '9NB65S6LFZRT' },
  { title: 'Broforce', steamAppId: 274190, xboxBigId: '9P03ZQMBMV65' },
  { title: 'Batman: Arkham Knight', steamAppId: 208650, xboxBigId: 'BSLX1RNXR6H7' },
  { title: 'Wizard of Legend', steamAppId: 445980, xboxBigId: '9MZH0GG41HL9' },
  { title: 'GRIS', steamAppId: 683320, xboxBigId: '9NHHP2H0ZP98' },
  { title: 'Forager', steamAppId: 751780, xboxBigId: '9P5SFDNW6V13' },
  { title: "Death's Door", steamAppId: 894020, xboxBigId: '9MXKWW4K9LP2' },
  { title: 'CARRION', steamAppId: 953490, xboxBigId: '9MSMJH3C6TKR' },
  { title: 'Vampire Survivors', steamAppId: 1794680, xboxBigId: '9PD5BM2Z8C4L' },
  { title: 'Dead Cells', steamAppId: 588650, xboxBigId: '9NKVX66J0ZSK' },
  { title: 'Slay the Spire', steamAppId: 646570, xboxBigId: '9MZQR8317S3B' },
  { title: 'Chained Echoes', steamAppId: 1229240, xboxBigId: '9N1WWRPJ12FK' },
  { title: 'Hades', steamAppId: 1145360, xboxBigId: '9P8DL6W0JBB8' },
  { title: 'SOMA', steamAppId: 282140, xboxBigId: 'C23M2TC1ZFPJ' },
  { title: 'Frostpunk', steamAppId: 323190, xboxBigId: '9NS0KH25D76X' },
  { title: 'Superliminal', steamAppId: 1049410, xboxBigId: '9NVR4ZQKNBSB' },
  { title: 'Darkest Dungeon', steamAppId: 262060, xboxBigId: '9PKXZHKXNH8C' },
  { title: 'Ori and the Blind Forest: Definitive Edition', steamAppId: 387290, xboxBigId: '9NBLGGH1Z6FB' },
  { title: 'SIGNALIS', steamAppId: 1262350, xboxBigId: '9PLF2RS7JRZL' },
  { title: 'Neon Abyss', steamAppId: 788100, xboxBigId: '9PLWSGHFQ4PS' },
  { title: 'Hollow Knight', steamAppId: 367520, xboxBigId: '9MW9469V91LM' },
  { title: 'Blair Witch', steamAppId: 1092660, xboxBigId: '9NG7LG421V0Q' },
  { title: 'Injustice 2', steamAppId: 627270, xboxBigId: '9PHT4W7WBBDQ' },
  { title: 'Inscryption', steamAppId: 1092790, xboxBigId: '9P8NSTDMZ11P' },
  { title: 'My Time at Portia', steamAppId: 666140, xboxBigId: '9NBLSN1JP7TH' },
  { title: 'TUNIC', steamAppId: 553420, xboxBigId: '9NLRT31Z4RWM' }
];

export function computeXboxSavingsVsSteamPct(steamUsd, xboxArs, baseUsdToArsRate) {
  const s = Number(steamUsd);
  const x = Number(xboxArs);
  const rate = Number(baseUsdToArsRate);
  if (!Number.isFinite(s) || !Number.isFinite(x) || !Number.isFinite(rate) || s <= 0 || x <= 0 || rate <= 0) {
    return 0;
  }
  const steamBaseArs = s * rate;
  const pct = ((steamBaseArs - x) / steamBaseArs) * 100;
  return Number(pct.toFixed(1));
}

export function computeSteamRatingRank(steamReview) {
  const score = Number(steamReview?.score);
  const count = Number(steamReview?.count);
  if (!Number.isFinite(score) || !Number.isFinite(count) || count <= 0 || score < 0) {
    return -1;
  }
  const p = Math.min(Math.max(score / 100, 0), 1);
  return Number((p - (p - 0.5) * Math.pow(2, -Math.log10(count + 1))).toFixed(6));
}

export function evaluateXboxVsUsdStores(stores, baseUsdToArsRate, minDiscountPct = 80) {
  const xboxPrice = stores?.xbox?.price;
  if (!xboxPrice || xboxPrice.currency !== 'ARS' || !(xboxPrice.amount > 0)) return null;
  if (stores?.steam?.price?.amount === 0 || stores?.epic?.price?.amount === 0) return null;

  const steamP = stores?.steam?.price;
  const epicP = stores?.epic?.price;
  const steamPct =
    steamP?.currency === 'USD' && steamP.amount > 0
      ? computeXboxSavingsVsSteamPct(steamP.amount, xboxPrice.amount, baseUsdToArsRate)
      : null;
  const epicPct =
    epicP?.currency === 'USD' && epicP.amount > 0
      ? computeXboxSavingsVsSteamPct(epicP.amount, xboxPrice.amount, baseUsdToArsRate)
      : null;

  if (steamPct === null && epicPct === null) return null;

  if (steamPct !== null && epicPct !== null) {
    if (Math.min(steamPct, epicPct) < 60) return null;
    if (Math.min(steamPct, epicPct) >= minDiscountPct) {
      return steamP.amount <= epicP.amount
        ? { pct: steamPct, refStore: 'steam' }
        : { pct: epicPct, refStore: 'epic' };
    }
    if (Math.max(steamPct, epicPct) >= minDiscountPct) {
      return steamPct >= epicPct
        ? { pct: steamPct, refStore: 'steam' }
        : { pct: epicPct, refStore: 'epic' };
    }
    return null;
  }

  if (steamPct !== null) {
    return steamPct >= minDiscountPct ? { pct: steamPct, refStore: 'steam' } : null;
  }
  return epicPct >= minDiscountPct ? { pct: epicPct, refStore: 'epic' } : null;
}

export function filterAndSortDescuentazos(
  games,
  { minDiscountPct = 80, baseUsdToArsRate = 1650, sortBy = 'discount' } = {}
) {
  const parsedMin = Number(minDiscountPct);
  const threshold = Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : 80;
  const rate = Number(baseUsdToArsRate) || 1650;
  const filtered = [];

  for (const g of games || []) {
    const evalRes = evaluateXboxVsUsdStores(g?.stores, rate, threshold);
    if (!evalRes) continue;
    const pct = evalRes.pct;

    filtered.push({
      ...g,
      xboxSavingsVsSteamPct: pct,
      xboxSavingsPct: pct,
      xboxRefStore: evalRes.refStore,
      steamRatingRank: computeSteamRatingRank(g?.steamReview)
    });
  }

  if (sortBy === 'top_rated') {
    filtered.sort((a, b) => {
      if (b.steamRatingRank !== a.steamRatingRank) {
        return b.steamRatingRank - a.steamRatingRank;
      }
      const countDiff = (Number(b.steamReview?.count) || 0) - (Number(a.steamReview?.count) || 0);
      if (countDiff !== 0) return countDiff;
      return b.xboxSavingsVsSteamPct - a.xboxSavingsVsSteamPct;
    });
  } else {
    filtered.sort((a, b) => {
      if (b.xboxSavingsVsSteamPct !== a.xboxSavingsVsSteamPct) {
        return b.xboxSavingsVsSteamPct - a.xboxSavingsVsSteamPct;
      }
      return a.stores.xbox.price.amount - b.stores.xbox.price.amount;
    });
  }

  return filtered;
}

async function buildLiveDescuentazosPool(apiKey) {
  const harvested = loadCandidateIndex();
  const candidates = [];
  const seenBigIds = new Set();

  for (const item of harvested) {
    if (!item?.itadId || !item?.xboxBigId) continue;
    if (!(Number(item.steamAppId) > 0) && item.epicOnly !== true) continue;
    const bid = String(item.xboxBigId).toUpperCase();
    if (seenBigIds.has(bid)) continue;
    seenBigIds.add(bid);
    candidates.push({ ...item, xboxBigId: bid });
  }

  // Fallback safety: include any built-in seed not already present in harvested index
  const missingSeeds = [];
  for (const seed of DESCUENTAZO_CANDIDATES) {
    const bid = String(seed.xboxBigId).toUpperCase();
    if (!seenBigIds.has(bid)) {
      seenBigIds.add(bid);
      missingSeeds.push({ ...seed, xboxBigId: bid });
    }
  }

  const allBigIds = [
    ...candidates.map((c) => c.xboxBigId),
    ...missingSeeds.map((c) => c.xboxBigId)
  ];
  const knownItadIds = candidates.map((c) => c.itadId);

  const [msProducts, knownPricesList, missingSeedLookup, itadFxRes, dolaresRes] = await Promise.all([
    fetchProductsByBigIds(allBigIds, 8),
    knownItadIds.length > 0 ? fetchBatchPrices(apiKey, knownItadIds) : Promise.resolve([]),
    missingSeeds.length > 0
      ? lookupItadIdsBySteamAppIds(
          apiKey,
          missingSeeds.map((c) => c.steamAppId)
        )
      : Promise.resolve({}),
    getItadUsdToArsRate(apiKey, getLastKnownRates()).catch(() => 1621),
    getDolares().catch(() => ({ rates: getLastKnownRates() }))
  ]);

  const msByBigId = new Map(msProducts.map((p) => [p.productId.toUpperCase(), p]));
  const priceMap = new Map();
  for (const entry of knownPricesList) {
    if (entry?.id) priceMap.set(entry.id, entry);
  }

  // Resolve any fallback seeds that weren't in the harvested index
  const extraInfoMap = new Map();
  if (missingSeeds.length > 0) {
    const extraItadIds = [];
    for (const seed of missingSeeds) {
      const itadId = missingSeedLookup[`app/${seed.steamAppId}`];
      if (itadId) {
        seed.itadId = itadId;
        extraItadIds.push(itadId);
        candidates.push(seed);
      }
    }
    if (extraItadIds.length > 0) {
      const [extraPrices, fetchedInfoMap] = await Promise.all([
        fetchBatchPrices(apiKey, extraItadIds),
        fetchGamesInfoBatch(apiKey, extraItadIds, 8)
      ]);
      for (const entry of extraPrices) {
        if (entry?.id) priceMap.set(entry.id, entry);
      }
      for (const [k, v] of fetchedInfoMap.entries()) {
        extraInfoMap.set(k, v);
      }
    }
  }

  const pool = [];
  const seenItadIds = new Set();

  for (const cand of candidates) {
    const itadId = cand.itadId;
    if (!itadId || seenItadIds.has(itadId)) continue;

    const msProd = msByBigId.get(cand.xboxBigId);
    if (!msProd || msProd.price?.currency !== 'ARS' || !(msProd.price.amount > 0)) continue;

    const priceData = priceMap.get(itadId);
    const info = extraInfoMap.get(itadId);
    const stores = { steam: null, epic: null, xbox: toXboxDealObject(msProd) };

    for (const rawDeal of priceData?.deals || []) {
      const storeKey = SHOP_ID_TO_KEY[rawDeal?.shop?.id];
      if (!storeKey || storeKey === 'xbox') continue;
      const normalized = normalizeDealEntry(rawDeal, storeKey, itadFxRes);
      if (!normalized?.price) continue;
      const existing = stores[storeKey];
      if (!existing || normalized.price.amount < existing.price.amount) {
        stores[storeKey] = normalized;
      }
    }

    const hasSteamUsd =
      stores.steam?.price?.currency === 'USD' && stores.steam.price.amount > 0;
    const hasEpicUsd =
      stores.epic?.price?.currency === 'USD' && stores.epic.price.amount > 0;
    if (!hasSteamUsd && !hasEpicUsd) {
      continue;
    }

    seenItadIds.add(itadId);

    const image =
      cand.image ||
      info?.assets?.banner400 ||
      info?.assets?.banner300 ||
      info?.assets?.boxart ||
      info?.assets?.banner145 ||
      msProd.image ||
      null;

    pool.push({
      id: itadId,
      slug: cand.slug || info?.slug || '',
      title: cand.title || info?.title || msProd.title,
      type: 'game',
      image,
      steamAppId: cand.steamAppId ?? info?.appid ?? null,
      epicOnly: cand.epicOnly === true,
      steamReview: cand.steamReview ?? info?.steamReview ?? null,
      historyLow: normalizeHistoryLow(priceData?.historyLow, itadFxRes),
      xboxBundles: [],
      stores
    });
  }

  const oficialRate = Number(dolaresRes?.rates?.oficial) || 1650;
  return {
    baseUsdRate: oficialRate,
    updatedAt: new Date().toISOString(),
    pool
  };
}

export async function getDescuentazos({ apiKey, minDiscountPct = 80, sortBy = 'discount' } = {}) {
  const { value, cached } = await descuentazosPoolCache.getOrLoad('pool', async () => {
    const fromRedis = await redisGetJson(REDIS_POOL_KEY);
    if (fromRedis?.pool) return fromRedis;
    const fresh = await buildLiveDescuentazosPool(apiKey);
    redisSetJson(REDIS_POOL_KEY, fresh, 1800).catch(() => {});
    return fresh;
  });

  const games = filterAndSortDescuentazos(value.pool, {
    minDiscountPct,
    baseUsdToArsRate: value.baseUsdRate,
    sortBy
  });

  return {
    count: games.length,
    minDiscountPct,
    sortBy,
    totalEvaluated: value.pool.length,
    baseUsdRate: value.baseUsdRate,
    updatedAt: value.updatedAt,
    cached,
    games
  };
}

export function getDescuentazosCacheStats() {
  return descuentazosPoolCache.stats();
}
