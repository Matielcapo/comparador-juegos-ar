import { TtlCache } from './cache.mjs';
import { fetchJsonWithTimeout } from './httpClient.mjs';
import { formatSteamReviewTier } from './steamStore.mjs';

const ITAD_BASE = 'https://api.isthereanydeal.com';

export const TARGET_SHOPS = {
  steam: 61,
  epic: 16,
  xbox: 48
};

export const SHOP_ID_TO_KEY = {
  61: 'steam',
  16: 'epic',
  48: 'xbox'
};

export const USD_BILLED_STORES = new Set(['steam', 'epic']);

const BENCHMARK_STEAM_APPID = '367520'; // Hollow Knight
const BENCHMARK_ITAD_ID = '018d937f-1ae9-734c-ba47-bd357cf07edd';

const fxCache = new TtlCache({ defaultTtlMs: 6 * 60 * 60 * 1000, maxSize: 4 });
const shopsCache = new TtlCache({ defaultTtlMs: 30 * 60 * 1000, maxSize: 4 });
const gameInfoCache = new TtlCache({ defaultTtlMs: 12 * 60 * 60 * 1000, maxSize: 600 });

export async function getShopsAr() {
  const { value } = await shopsCache.getOrLoad('ar', async () => {
    const result = await fetchJsonWithTimeout(`${ITAD_BASE}/service/shops/v1?country=AR`, {}, 8000);
    if (!result.ok || !Array.isArray(result.json)) {
      throw new Error(`ITAD shops HTTP ${result.status}`);
    }
    const targetIds = new Set(Object.values(TARGET_SHOPS));
    return result.json.filter((s) => targetIds.has(s.id));
  });
  return value;
}

export async function testApiKey(apiKey) {
  const url = `${ITAD_BASE}/games/search/v1?key=${encodeURIComponent(apiKey)}&title=Portal&results=1`;
  const result = await fetchJsonWithTimeout(url, {}, 8000);
  if (result.ok) {
    return { valid: true };
  }
  return {
    valid: false,
    status: result.status,
    error: result.json?.message || `ITAD devolvió HTTP ${result.status}. Verificá que la API Key sea correcta.`
  };
}

export async function getItadUsdToArsRate(apiKey, fallbackRates = null) {
  const cached = fxCache.get('itad-fx');
  if (cached) return cached;

  try {
    const steamUrl = `https://store.steampowered.com/api/appdetails?appids=${BENCHMARK_STEAM_APPID}&cc=AR&filters=price_overview`;
    const itadUrl = `${ITAD_BASE}/games/prices/v3?key=${encodeURIComponent(apiKey)}&country=AR&shops=${TARGET_SHOPS.steam}&deals=false`;

    const [steamRes, itadRes] = await Promise.all([
      fetchJsonWithTimeout(steamUrl, {}, 8000),
      fetchJsonWithTimeout(
        itadUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify([BENCHMARK_ITAD_ID])
        },
        8000
      )
    ]);

    const priceOverview = steamRes.json?.[BENCHMARK_STEAM_APPID]?.data?.price_overview;
    const steamUsd =
      priceOverview?.currency === 'USD' && Number(priceOverview?.final) > 0
        ? Number(priceOverview.final) / 100
        : null;

    const itadDeal = Array.isArray(itadRes.json) ? itadRes.json[0]?.deals?.[0] : null;
    const itadArs =
      itadDeal?.price?.currency === 'ARS' && Number(itadDeal?.price?.amount) > 0
        ? Number(itadDeal.price.amount)
        : null;

    if (steamUsd && itadArs) {
      const ratio = itadArs / steamUsd;
      if (ratio > 100 && ratio < 50000) {
        fxCache.set('itad-fx', ratio);
        return ratio;
      }
    }
  } catch {
    // fallback below
  }

  return (
    Number(fallbackRates?.mayorista) ||
    Number(fallbackRates?.oficial) ||
    1621
  );
}

export function recoverUsdIfNeeded(priceObj, storeKey, itadUsdToArsRate) {
  if (!priceObj || typeof priceObj.amount !== 'number') return null;
  const currency = (priceObj.currency || 'USD').toUpperCase();
  if (USD_BILLED_STORES.has(storeKey) && currency === 'ARS' && itadUsdToArsRate > 0) {
    return {
      amount: Math.round((priceObj.amount / itadUsdToArsRate) * 100) / 100,
      currency: 'USD'
    };
  }
  return {
    amount: Number(priceObj.amount),
    currency
  };
}

export function normalizeDealEntry(entry, storeKey, itadUsdToArsRate) {
  if (!entry) return null;
  return {
    shopId: entry.shop?.id ?? null,
    shopName: entry.shop?.name ?? '',
    source: 'itad',
    price: recoverUsdIfNeeded(entry.price, storeKey, itadUsdToArsRate),
    regular: recoverUsdIfNeeded(entry.regular, storeKey, itadUsdToArsRate),
    cut: Number(entry.cut) || 0,
    voucher: entry.voucher || null,
    expiry: entry.expiry || null,
    url: entry.url || entry.deal || null,
    storeLow: recoverUsdIfNeeded(entry.storeLow, storeKey, itadUsdToArsRate)
  };
}

export function normalizeHistoryLow(historyLow, itadUsdToArsRate) {
  if (!historyLow || typeof historyLow !== 'object') return null;
  const out = {};
  for (const key of ['all', 'y1', 'm3']) {
    if (historyLow[key]) {
      out[key] = recoverUsdIfNeeded(historyLow[key], 'steam', itadUsdToArsRate);
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export async function searchGames(apiKey, query, limit = 12) {
  const searchUrl = `${ITAD_BASE}/games/search/v1?key=${encodeURIComponent(apiKey)}&title=${encodeURIComponent(query)}&results=${limit}`;
  const res = await fetchJsonWithTimeout(searchUrl, {}, 10000);

  if (res.status === 401 || res.status === 403) {
    const err = new Error('La API Key de IsThereAnyDeal fue rechazada (401/403). Revisá que sea válida.');
    err.code = 'INVALID_API_KEY';
    err.status = 403;
    throw err;
  }

  if (!res.ok || !Array.isArray(res.json)) {
    const err = new Error(res.json?.message || `Error en búsqueda ITAD (HTTP ${res.status})`);
    err.code = 'ITAD_SEARCH_ERROR';
    err.status = res.status || 502;
    throw err;
  }

  return res.json;
}

export async function fetchBatchPrices(apiKey, ids) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const shopsParam = `${TARGET_SHOPS.steam},${TARGET_SHOPS.epic},${TARGET_SHOPS.xbox}`;
  const pricesUrl = `${ITAD_BASE}/games/prices/v3?key=${encodeURIComponent(apiKey)}&country=AR&shops=${shopsParam}&deals=false&vouchers=true`;

  const chunks = [];
  for (let i = 0; i < uniqueIds.length; i += 180) {
    chunks.push(uniqueIds.slice(i, i + 180));
  }

  const chunkResults = await Promise.all(
    chunks.map(async (chunk) => {
      const res = await fetchJsonWithTimeout(
        pricesUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk)
        },
        15000
      );

      if (!res.ok || !Array.isArray(res.json)) {
        const err = new Error(res.json?.message || `Error al consultar precios ITAD (HTTP ${res.status})`);
        err.code = 'ITAD_PRICES_ERROR';
        err.status = res.status || 502;
        throw err;
      }

      return res.json;
    })
  );

  return chunkResults.flat();
}

export async function lookupItadIdsByTitles(titles, concurrency = 6) {
  const uniqueTitles = [...new Set((titles || []).map((t) => String(t || '').trim()).filter(Boolean))];
  if (uniqueTitles.length === 0) return {};

  const chunks = [];
  for (let i = 0; i < uniqueTitles.length; i += 150) {
    chunks.push(uniqueTitles.slice(i, i + 150));
  }

  const merged = {};
  const url = `${ITAD_BASE}/lookup/id/title/v1`;
  let idx = 0;

  async function worker() {
    while (idx < chunks.length) {
      const chunk = chunks[idx++];
      try {
        const res = await fetchJsonWithTimeout(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(chunk)
          },
          12000
        );
        if (res.ok && res.json && typeof res.json === 'object') {
          Object.assign(merged, res.json);
        }
      } catch {
        // skip failed chunk
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker());
  await Promise.all(workers);
  return merged;
}

export async function lookupGameBySteamAppId(apiKey, appId) {
  const url = `${ITAD_BASE}/games/lookup/v1?key=${encodeURIComponent(apiKey)}&appid=${encodeURIComponent(appId)}`;
  const res = await fetchJsonWithTimeout(url, {}, 8000);
  if (!res.ok || !res.json?.found || !res.json?.game) {
    return null;
  }
  return res.json.game;
}

export async function lookupItadIdsBySteamAppIds(apiKey, appIds) {
  const keys = (appIds || []).map((id) => `app/${id}`);
  if (keys.length === 0) return {};
  const url = `${ITAD_BASE}/lookup/id/shop/61/v1?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(keys)
    },
    10000
  );
  if (!res.ok || !res.json || typeof res.json !== 'object') {
    return {};
  }
  return res.json;
}

export async function fetchGameInfo(apiKey, gameId) {
  if (!gameId) return null;
  const { value } = await gameInfoCache.getOrLoad(gameId, async () => {
    const url = `${ITAD_BASE}/games/info/v2?key=${encodeURIComponent(apiKey)}&id=${encodeURIComponent(gameId)}`;
    try {
      const res = await fetchJsonWithTimeout(url, {}, 6000);
      if (!res.ok || !res.json) return null;
      const reviews = Array.isArray(res.json.reviews) ? res.json.reviews : [];
      const steamRevRaw = reviews.find((r) => r?.source === 'Steam');
      const steamReview = steamRevRaw
        ? {
            ...formatSteamReviewTier(steamRevRaw.score, steamRevRaw.count),
            url: steamRevRaw.url || null
          }
        : null;
      const developers = Array.isArray(res.json.developers)
        ? res.json.developers.map((d) => d?.name).filter(Boolean)
        : [];
      const publishers = Array.isArray(res.json.publishers)
        ? res.json.publishers.map((p) => p?.name).filter(Boolean)
        : [];
      return {
        id: res.json.id || gameId,
        title: res.json.title || null,
        slug: res.json.slug || '',
        type: res.json.type || 'game',
        assets: res.json.assets || null,
        appid: res.json.appid || null,
        developers,
        publishers,
        steamReview: steamReview?.score !== undefined ? steamReview : null
      };
    } catch {
      return null;
    }
  });
  return value;
}

export async function fetchGamesInfoBatch(apiKey, gameIds, concurrency = 6) {
  const uniqueIds = [...new Set((gameIds || []).filter(Boolean))];
  const resultMap = new Map();
  if (uniqueIds.length === 0) return resultMap;

  let idx = 0;
  async function worker() {
    while (idx < uniqueIds.length) {
      const id = uniqueIds[idx++];
      const info = await fetchGameInfo(apiKey, id);
      if (info) resultMap.set(id, info);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, uniqueIds.length) }, () => worker());
  await Promise.all(workers);
  return resultMap;
}
