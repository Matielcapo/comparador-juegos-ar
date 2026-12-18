import { TtlCache } from './cache.mjs';
import { fetchJsonWithTimeout } from './httpClient.mjs';

const steamProfileCache = new TtlCache({ defaultTtlMs: 30 * 60 * 1000, maxSize: 100 });

/**
 * Extracts a numeric Steam AppID from a Steam store URL or s.team shortlink.
 */
export function extractSteamAppId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  const storeMatch = trimmed.match(/store\.steampowered\.com\/app\/(\d+)/i);
  if (storeMatch) return Number(storeMatch[1]);

  const shortMatch = trimmed.match(/s\.team\/a\/(\d+)/i);
  if (shortMatch) return Number(shortMatch[1]);

  return null;
}

/**
 * Formats Steam review score (0-100) + total count into official Spanish tier label & tone.
 */
export function formatSteamReviewTier(score, count) {
  const pct = Number(score);
  const total = Number(count) || 0;
  if (!Number.isFinite(pct) || pct < 0 || total <= 0) return null;

  let label = 'Variadas';
  let tone = 'mixed';

  if (pct >= 95 && total >= 500) {
    label = 'Extremadamente positivas';
    tone = 'positive';
  } else if (pct >= 80 && total >= 50) {
    label = 'Muy positivas';
    tone = 'positive';
  } else if (pct >= 80) {
    label = 'Positivas';
    tone = 'positive';
  } else if (pct >= 70) {
    label = 'Mayormente positivas';
    tone = 'positive';
  } else if (pct >= 40) {
    label = 'Variadas';
    tone = 'mixed';
  } else if (pct >= 20) {
    label = 'Mayormente negativas';
    tone = 'negative';
  } else {
    label = 'Muy negativas';
    tone = 'negative';
  }

  return {
    score: Math.round(pct),
    count: total,
    label,
    tone
  };
}

/**
 * Resolves a SteamID64, steamcommunity.com/profiles/..., steamcommunity.com/id/...,
 * or vanity username into a 17-digit SteamID64 string.
 */
export async function resolveSteamId64(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Direct 17-digit SteamID64
  if (/^\d{17}$/.test(trimmed)) {
    return trimmed;
  }

  // Profile URL with SteamID64
  const profileMatch = trimmed.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
  if (profileMatch) {
    return profileMatch[1];
  }

  // Vanity URL or bare vanity username
  const vanityMatch = trimmed.match(/steamcommunity\.com\/id\/([^/?#]+)/i);
  const vanityName = vanityMatch ? vanityMatch[1] : trimmed.replace(/^@/, '');
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(vanityName)) {
    return null;
  }

  const { value } = await steamProfileCache.getOrLoad(vanityName.toLowerCase(), async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(
        `https://steamcommunity.com/id/${encodeURIComponent(vanityName)}/?xml=1`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 PrecioPlayAR/2.0' },
          signal: controller.signal
        }
      );
      if (!res.ok) return null;
      const xml = await res.text();
      const idMatch = xml.match(/<steamID64>(\d{17})<\/steamID64>/);
      return idMatch ? idMatch[1] : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });

  return value;
}

/**
 * Fetches public Steam wishlist AppIDs via Steam's official public IWishlistService API.
 */
export async function fetchSteamWishlistAppIds(steamInput, limit = 20) {
  const steamId64 = await resolveSteamId64(steamInput);
  if (!steamId64) {
    const err = new Error('No se pudo encontrar ese perfil de Steam. Probá con tu SteamID64 o link de perfil público.');
    err.status = 404;
    err.code = 'STEAM_PROFILE_NOT_FOUND';
    throw err;
  }

  const url = `https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=${encodeURIComponent(steamId64)}`;
  const res = await fetchJsonWithTimeout(url, {}, 10000);
  if (!res.ok || !res.json?.response) {
    const err = new Error('No se pudo leer la Wishlist de Steam (verificá que tu perfil y lista de deseados sean públicos).');
    err.status = 502;
    err.code = 'STEAM_WISHLIST_ERROR';
    throw err;
  }

  const items = Array.isArray(res.json.response.items) ? res.json.response.items : [];
  if (items.length === 0) {
    return { steamId64, totalInWishlist: 0, appIds: [] };
  }

  // Sort by priority (lower positive priority first, then most recently added)
  const sorted = [...items].sort((a, b) => {
    const pa = a.priority > 0 ? a.priority : 999999;
    const pb = b.priority > 0 ? b.priority : 999999;
    if (pa !== pb) return pa - pb;
    return (b.date_added || 0) - (a.date_added || 0);
  });

  const appIds = sorted
    .slice(0, Math.min(Math.max(Number(limit) || 20, 1), 30))
    .map((item) => Number(item.appid))
    .filter((id) => Number.isFinite(id) && id > 0);

  return {
    steamId64,
    totalInWishlist: items.length,
    appIds
  };
}
