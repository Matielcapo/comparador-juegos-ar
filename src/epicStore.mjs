import { TtlCache } from './cache.mjs';
import { fetchJsonWithTimeout } from './httpClient.mjs';

const EPIC_FREE_URL =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=es-ES&country=AR&allowCountries=AR';

const epicCache = new TtlCache({ defaultTtlMs: 30 * 60 * 1000, maxSize: 4 });
const epicProductCache = new TtlCache({ defaultTtlMs: 12 * 60 * 60 * 1000, maxSize: 200 });

/**
 * Extracts a product slug from an Epic Games Store URL.
 * Supports store.epicgames.com/es-ES/p/<slug>, store.epicgames.com/p/<slug>,
 * and epicgames.com/store/en-US/p/<slug>.
 */
export function extractEpicSlug(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  const match = trimmed.match(
    /(?:store\.epicgames\.com|epicgames\.com\/store)\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(?:p|bundles)\/([a-z0-9][a-z0-9-]{1,120})/i
  );
  if (!match) return null;
  // Strip optional Epic offer hash suffix like "--a1b2c3"
  return match[1].replace(/--[a-f0-9]{4,}$/i, '').toLowerCase();
}

function slugToFallbackTitle(slug) {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Resolves an Epic Games Store product slug to its official title via Epic's public content API.
 */
export async function lookupEpicProductBySlug(slug) {
  if (!slug) return null;
  const cleanSlug = String(slug).trim().toLowerCase();
  const { value } = await epicProductCache.getOrLoad(cleanSlug, async () => {
    try {
      const res = await fetchJsonWithTimeout(
        `https://store-content-ipv4.ak.epicgames.com/api/es-ES/content/products/${encodeURIComponent(cleanSlug)}`,
        {},
        7000
      );
      if (res.ok && res.json?.productName) {
        return {
          slug: cleanSlug,
          title: String(res.json.productName).trim(),
          url: `https://store.epicgames.com/es-ES/p/${cleanSlug}`
        };
      }
    } catch {
      // fall through to slug title fallback
    }
    const fallbackTitle = slugToFallbackTitle(cleanSlug);
    return fallbackTitle
      ? {
          slug: cleanSlug,
          title: fallbackTitle,
          url: `https://store.epicgames.com/es-ES/p/${cleanSlug}`
        }
      : null;
  });
  return value;
}

function pickEpicImage(keyImages = []) {
  const preferred = ['OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail', 'OfferImageTall'];
  for (const type of preferred) {
    const found = keyImages.find((img) => img?.type === type && img?.url);
    if (found) return found.url;
  }
  return keyImages.find((img) => img?.url)?.url || null;
}

function resolveEpicSlug(el) {
  return (
    el?.catalogNs?.mappings?.[0]?.pageSlug ||
    el?.offerMappings?.[0]?.pageSlug ||
    el?.productSlug ||
    el?.urlSlug ||
    ''
  );
}

export function parseEpicFreeGames(payload, nowMs = Date.now()) {
  const elements = payload?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(elements)) {
    return { current: [], upcoming: [] };
  }

  const current = [];
  const upcoming = [];

  for (const el of elements) {
    if (!el?.title) continue;
    const totalPrice = el.price?.totalPrice || {};
    const discountPrice = Number(totalPrice.discountPrice);
    const originalPrice = Number(totalPrice.originalPrice) || 0;
    const slug = resolveEpicSlug(el);
    const url = slug
      ? `https://store.epicgames.com/es-ES/p/${slug.replace(/\/home$/, '')}`
      : 'https://store.epicgames.com/es-ES/free-games';
    const image = pickEpicImage(el.keyImages);

    const activePromos = el.promotions?.promotionalOffers || [];
    let activeFreeOffer = null;
    for (const group of activePromos) {
      for (const offer of group?.promotionalOffers || []) {
        const pct = offer?.discountSetting?.discountPercentage;
        const start = offer?.startDate ? Date.parse(offer.startDate) : 0;
        const end = offer?.endDate ? Date.parse(offer.endDate) : Infinity;
        if (pct === 0 && start <= nowMs && nowMs <= end) {
          activeFreeOffer = offer;
          break;
        }
      }
      if (activeFreeOffer) break;
    }

    if (activeFreeOffer && discountPrice === 0) {
      current.push({
        id: el.id || slug || el.title,
        title: el.title,
        slug,
        url,
        image,
        originalPriceUsd: originalPrice > 0 ? Number((originalPrice / 100).toFixed(2)) : null,
        startDate: activeFreeOffer.startDate || null,
        endDate: activeFreeOffer.endDate || null
      });
      continue;
    }

    const upcomingPromos = el.promotions?.upcomingPromotionalOffers || [];
    let nextFreeOffer = null;
    for (const group of upcomingPromos) {
      for (const offer of group?.promotionalOffers || []) {
        const pct = offer?.discountSetting?.discountPercentage;
        if (pct === 0) {
          nextFreeOffer = offer;
          break;
        }
      }
      if (nextFreeOffer) break;
    }

    if (nextFreeOffer) {
      upcoming.push({
        id: el.id || slug || el.title,
        title: el.title,
        slug,
        url,
        image,
        originalPriceUsd: originalPrice > 0 ? Number((originalPrice / 100).toFixed(2)) : null,
        startDate: nextFreeOffer.startDate || null,
        endDate: nextFreeOffer.endDate || null
      });
    }
  }

  return { current, upcoming };
}

export async function getEpicFreeGames() {
  const { value, cached } = await epicCache.getOrLoad('free-ar', async () => {
    const res = await fetchJsonWithTimeout(EPIC_FREE_URL, {}, 8000);
    if (!res.ok || !res.json) {
      throw new Error(`Epic Free Games HTTP ${res.status}`);
    }
    const parsed = parseEpicFreeGames(res.json);
    return {
      ...parsed,
      fetchedAt: new Date().toISOString()
    };
  });

  return { ...value, cached };
}

export function getEpicCacheStats() {
  return epicCache.stats();
}
