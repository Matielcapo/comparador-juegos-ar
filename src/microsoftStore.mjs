import { TtlCache } from './cache.mjs';
import { fetchJsonWithTimeout } from './httpClient.mjs';

const STOREEDGE_SEARCH_URL = 'https://storeedgefd.dsx.mp.microsoft.com/v9.0/search';
const DISPLAY_CATALOG_URL = 'https://displaycatalog.mp.microsoft.com/v7.0/products';

const searchCache = new TtlCache({ defaultTtlMs: 10 * 60 * 1000, maxSize: 150 });
const productCache = new TtlCache({ defaultTtlMs: 10 * 60 * 1000, maxSize: 2500 });
const bundleSummaryCache = new TtlCache({ defaultTtlMs: 30 * 60 * 1000, maxSize: 500 });
const relatedBundleCache = new TtlCache({ defaultTtlMs: 15 * 60 * 1000, maxSize: 400 });
const urlVerifyCache = new TtlCache({ defaultTtlMs: 24 * 60 * 60 * 1000, maxSize: 1000 });

const COSMETIC_OR_ADDON_REGEX =
  /\b(soundtracks?|banda\s+sonora|ost|music\s+pack|cosmetic|skin\s+pack|currency|coins|monedas|pase\s+de\s+batalla|battle\s+pass|starter\s+pack|paquete\s+de\s+inicio|dlc|expansion|add-on|season\s+pass|pase\s+de\s+temporada|actualizaci[oó]n|upgrade)\b/i;

const SOUNDTRACK_TITLE_REGEX = /\b(soundtracks?|banda\s+sonora|music\s+pack|ost)\b/i;

export function isSoundtrackTitle(title) {
  return SOUNDTRACK_TITLE_REGEX.test(stripAccents(title || ''));
}

const ADDON_OR_EDITION_KEYWORDS = new Set([
  'deluxe',
  'ultimate',
  'definitiva',
  'definitive',
  'gold',
  'complete',
  'completa',
  'premium',
  'goty',
  'bundle',
  'pack',
  'paquete',
  'dlc',
  'pase',
  'pass',
  'actualizacion',
  'upgrade',
  'soundtrack',
  'addon',
  'expansion',
  'season',
  'coleccion',
  'collection'
]);

const BASE_WRAPPER_PHRASES = [
  'para windows + launcher',
  'para windows y launcher',
  'for windows + launcher',
  'edicion corazon vacio',
  'voidheart edition',
  'windows 11 edition',
  'windows 10 edition',
  'windows edition',
  'edicion para windows',
  'para windows',
  'for windows',
  'edicion estandar para pc',
  'edicion estandar',
  'standard edition',
  'edicion para pc',
  'edicion pc',
  'version para pc',
  'pc version',
  'pc edition',
  'para pc',
  'for pc',
  'xbox play anywhere',
  'juego base',
  'base game',
  'game preview',
  'launcher'
];

const ROMAN_TO_ARABIC = {
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10'
};

const SEQUEL_TOKENS = new Set([
  '2', '3', '4', '5', '6', '7', '8', '9', '10',
  'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x',
  '2077', '2042', '2033', '1999', 'zero', 'infinite', 'silksong'
]);

/**
 * Extracts a 12-character Xbox / Microsoft Store ProductId (BigID) from a URL or raw ID.
 */
export function extractXboxBigId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  // Direct 12-char ProductId (starts with 9 or B/C followed by 11 alphanumeric chars)
  if (/^(9[a-z0-9]{11}|[bc][a-z0-9]{11})$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  // URL containing xbox.com or microsoft.com with a trailing 12-char ID
  if (/https?:\/\/(www\.)?(xbox\.com|microsoft\.com)\//i.test(trimmed)) {
    const match = trimmed.match(/\/([9bc][a-z0-9]{11})(?:[/?#]|$)/i);
    if (match) {
      return match[1].toUpperCase();
    }
  }

  return null;
}

export function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function cleanTitleForCrossSearch(msTitle) {
  let text = stripAccents(msTitle)
    .replace(/[™®©]/g, ' ')
    .replace(/\s*\+\s*launcher\b/gi, ' ')
    .replace(/\bpara\s+windows(?:\s+10|\s+11)?\b/gi, ' ')
    .replace(/\bfor\s+windows(?:\s+10|\s+11)?\b/gi, ' ')
    .replace(/\bwindows\s+edition\b/gi, ' ')
    .replace(/\bedici[oó]n\s+est[aá]ndar\b/gi, ' ')
    .replace(/\bstandard\s+edition\b/gi, ' ')
    .replace(/\bedici[oó]n\s+coraz[oó]n\s+vac[ií]o\b/gi, ' ')
    .replace(/\bvoidheart\s+edition\b/gi, ' ')
    .replace(/:\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text || String(msTitle || '').trim();
}

export function normalizeGameTitle(title) {
  let s = stripAccents(title)
    .toLowerCase()
    .replace(/[™®©]/g, ' ')
    .replace(/&/g, ' and ');
  for (const phrase of BASE_WRAPPER_PHRASES) {
    s = s.replace(new RegExp(`\\b${phrase.replace(/[+]/g, '\\+')}\\b`, 'gi'), ' ');
  }
  s = s
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return s
    .split(' ')
    .map((tok) => ROMAN_TO_ARABIC[tok] || tok)
    .join(' ');
}

function getTokens(normalized) {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

function extractSequelSignature(tokens) {
  return tokens.filter((t) => SEQUEL_TOKENS.has(t));
}

function sameSequelSignature(a, b) {
  if (a.length !== b.length) return false;
  return a.every((val, idx) => val === b[idx]);
}

function isPcSupportedAvailability(av) {
  const platforms = av?.Conditions?.ClientConditions?.AllowedPlatforms || [];
  if (platforms.length === 0) return true;
  return platforms.some((p) => p?.PlatformName === 'Windows.Desktop');
}

function isXboxSupportedAvailability(av) {
  const platforms = av?.Conditions?.ClientConditions?.AllowedPlatforms || [];
  return platforms.some((p) => p?.PlatformName === 'Windows.Xbox');
}

function extractRelatedBundleIds(product) {
  const rels = product?.MarketProperties?.[0]?.RelatedProducts || [];
  const ids = new Set();
  for (const r of rels) {
    if (r?.RelationshipType === 'Bundle' && r?.RelatedProductId) {
      ids.add(String(r.RelatedProductId).toUpperCase());
    }
  }
  return [...ids];
}

function detectPlayAnywhereAttr(product) {
  const attrs = product?.Properties?.Attributes || [];
  return attrs.some((a) => /XPA|XboxPlayAnywhere/i.test(a?.Name || ''));
}

function pickBestImage(localizedProps) {
  const images = localizedProps?.Images || [];
  const preferredPurposes = ['TitledHeroArt', 'SuperHeroArt', 'Poster', 'BoxArt', 'Logo'];
  for (const purpose of preferredPurposes) {
    const img = images.find((i) => i.ImagePurpose === purpose && i.Uri);
    if (img) {
      return img.Uri.startsWith('//') ? `https:${img.Uri}` : img.Uri;
    }
  }
  const first = images.find((i) => i?.Uri);
  if (!first) return null;
  return first.Uri.startsWith('//') ? `https:${first.Uri}` : first.Uri;
}

/**
 * Parses a DisplayCatalog product entry into our normalized Xbox PC AR representation.
 */
export function parseDisplayCatalogProduct(
  product,
  searchHint = null,
  { allowXboxOnlyBundle = false } = {}
) {
  if (!product?.ProductId) return null;

  const productId = product.ProductId.toUpperCase();
  const loc = product.LocalizedProperties?.[0] || {};
  const title = loc.ProductTitle || searchHint?.Title || productId;
  const productKind = (product.ProductKind || '').toLowerCase();
  const isAddon =
    productKind === 'durable' ||
    productKind === 'consumable' ||
    /productaddon/i.test(product.ProductBSchema || '');

  const relatedBundleIds = extractRelatedBundleIds(product);

  let supportsPc = false;
  let supportsXbox = false;
  let standardPrice = null;
  let xboxOnlyPrice = null;
  let gamePassDiscountPrice = null;
  let inGamePass =
    typeof searchHint?.PlaintextPassName === 'string' &&
    /game\s*pass/i.test(searchHint.PlaintextPassName);
  const bundledIdSet = new Set();

  for (const dsa of product.DisplaySkuAvailabilities || []) {
    const skuBundled = dsa?.Sku?.Properties?.BundledSkus;
    if (Array.isArray(skuBundled)) {
      for (const b of skuBundled) {
        if (b?.BigId) bundledIdSet.add(String(b.BigId).toUpperCase());
      }
    }

    for (const av of dsa?.Availabilities || []) {
      const avPc = isPcSupportedAvailability(av);
      const avXbox = isXboxSupportedAvailability(av);
      if (avPc) supportsPc = true;
      if (avXbox) supportsXbox = true;
      if (!avPc && !(allowXboxOnlyBundle && avXbox)) continue;

      const actions = av.Actions || [];
      if (!actions.includes('Purchase')) continue;

      const priceNode = av.OrderManagementData?.Price;
      if (!priceNode) continue;

      const listPrice = Number(priceNode.ListPrice);
      const msrp = Number(priceNode.MSRP);
      const currency = (priceNode.CurrencyCode || 'ARS').toUpperCase();

      if (!Number.isFinite(listPrice)) continue;

      if (!av.RemediationRequired) {
        const candidate = {
          amount: listPrice,
          regularAmount: Number.isFinite(msrp) && msrp > listPrice ? msrp : listPrice,
          currency
        };
        if (avPc) {
          if (
            !standardPrice ||
            (candidate.currency === 'ARS' && standardPrice.currency !== 'ARS') ||
            (candidate.currency === standardPrice.currency &&
              candidate.amount > 0 &&
              (standardPrice.amount === 0 || candidate.amount < standardPrice.amount))
          ) {
            standardPrice = candidate;
          }
        } else if (allowXboxOnlyBundle && avXbox) {
          if (
            !xboxOnlyPrice ||
            (candidate.currency === 'ARS' && xboxOnlyPrice.currency !== 'ARS') ||
            (candidate.currency === xboxOnlyPrice.currency &&
              candidate.amount > 0 &&
              (xboxOnlyPrice.amount === 0 || candidate.amount < xboxOnlyPrice.amount))
          ) {
            xboxOnlyPrice = candidate;
          }
        }
      } else if (avPc) {
        if (listPrice === 0) {
          inGamePass = true;
        } else if (listPrice > 0 && currency === 'ARS') {
          if (!gamePassDiscountPrice || listPrice < gamePassDiscountPrice.amount) {
            gamePassDiscountPrice = { amount: listPrice, currency };
          }
        }
      }
    }
  }

  const bundledIds = [...bundledIdSet];
  const bundledCount = bundledIds.length;
  const isBundle = bundledCount >= 2;
  const viaPlayAnywhereBundle = Boolean(!standardPrice && allowXboxOnlyBundle && xboxOnlyPrice && isBundle);
  const chosenPrice = standardPrice || (viaPlayAnywhereBundle ? xboxOnlyPrice : null);

  if (!chosenPrice) {
    return null;
  }
  if (!supportsPc && !(viaPlayAnywhereBundle && supportsXbox)) {
    return null;
  }

  // Only keep Game Pass discount price if it is genuinely lower than standard price
  if (gamePassDiscountPrice && gamePassDiscountPrice.amount >= chosenPrice.amount) {
    gamePassDiscountPrice = null;
  }

  const cut =
    chosenPrice.regularAmount > chosenPrice.amount
      ? Math.round(
          ((chosenPrice.regularAmount - chosenPrice.amount) / chosenPrice.regularAmount) * 100
        )
      : 0;

  const isCosmeticOrAddon = isAddon || COSMETIC_OR_ADDON_REGEX.test(title);
  const pricePerItem =
    isBundle && chosenPrice.amount > 0
      ? Number((chosenPrice.amount / bundledCount).toFixed(2))
      : chosenPrice.amount;
  const isPlayAnywhere = detectPlayAnywhereAttr(product) || (supportsPc && supportsXbox);

  // Extract Xbox Store user ratings (0-5 stars) from DisplayCatalog UsageData
  const usageList = Array.isArray(product?.MarketProperties?.[0]?.UsageData)
    ? product.MarketProperties[0].UsageData
    : [];
  const allTimeUsage =
    usageList.find((u) => u?.AggregateTimeSpan === 'AllTime' && Number(u?.RatingCount) > 0) ||
    usageList.find((u) => Number(u?.RatingCount) > 0);
  let review = null;
  if (allTimeUsage) {
    const avg = Number(allTimeUsage.AverageRating);
    const count = Number(allTimeUsage.RatingCount);
    if (Number.isFinite(avg) && avg > 0 && Number.isFinite(count) && count > 0) {
      review = {
        rating: Number(avg.toFixed(1)),
        maxRating: 5,
        count: Math.round(count),
        tone: avg >= 4.0 ? 'positive' : avg >= 3.0 ? 'mixed' : 'negative'
      };
    }
  }

  return {
    productId,
    title,
    publisherName: (loc.PublisherName || '').trim() || null,
    developerName: (loc.DeveloperName || '').trim() || null,
    isAddon,
    isCosmeticOrAddon,
    isBundle,
    bundledIds,
    bundledCount,
    relatedBundleIds,
    isPlayAnywhere,
    viaPlayAnywhereBundle,
    pricePerItem,
    supportsPc,
    inGamePass,
    gamePassDiscountPrice,
    review,
    image: pickBestImage(loc),
    price: {
      amount: chosenPrice.amount,
      currency: chosenPrice.currency
    },
    regular: {
      amount: chosenPrice.regularAmount,
      currency: chosenPrice.currency
    },
    cut,
    url: `https://www.xbox.com/es-AR/games/store/-/${productId.toLowerCase()}`
  };
}

export async function fetchProductsByBigIds(bigIds, concurrency = 6) {
  const uniqueIds = [...new Set((bigIds || []).map((id) => String(id).trim().toUpperCase()).filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const missing = [];
  const resolvedMap = new Map();

  for (const id of uniqueIds) {
    const cached = productCache.get(id);
    if (cached !== undefined) {
      if (cached) resolvedMap.set(id, cached);
    } else {
      missing.push(id);
    }
  }

  if (missing.length > 0) {
    const chunks = [];
    for (let i = 0; i < missing.length; i += 20) {
      chunks.push(missing.slice(i, i + 20));
    }

    let idx = 0;
    async function worker() {
      while (idx < chunks.length) {
        const chunk = chunks[idx++];
        const url = `${DISPLAY_CATALOG_URL}?bigIds=${encodeURIComponent(chunk.join(','))}&market=AR&languages=es-ar`;
        try {
          const res = await fetchJsonWithTimeout(url, {}, 10000);
          if (res.ok && Array.isArray(res.json?.Products)) {
            const seen = new Set();
            for (const rawProd of res.json.Products) {
              const parsed = parseDisplayCatalogProduct(rawProd);
              const id = rawProd?.ProductId?.toUpperCase();
              if (id) seen.add(id);
              if (parsed) {
                productCache.set(parsed.productId, parsed);
                resolvedMap.set(parsed.productId, parsed);
              } else if (id) {
                productCache.set(id, null);
              }
            }
            for (const id of chunk) {
              if (!seen.has(id)) {
                productCache.set(id, null);
              }
            }
          }
        } catch {
          // ignore failed chunk
        }
      }
    }

    const workers = Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker());
    await Promise.all(workers);
  }

  return uniqueIds.map((id) => resolvedMap.get(id)).filter(Boolean);
}

export async function searchXboxPcArgentina(query, maxResults = 15) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const cacheKey = `${trimmed.toLowerCase()}::${maxResults}`;
  const { value } = await searchCache.getOrLoad(cacheKey, async () => {
    const searchUrl =
      `${STOREEDGE_SEARCH_URL}?market=AR&locale=es-AR&deviceFamily=Windows.Desktop` +
      `&query=${encodeURIComponent(trimmed)}&mediaType=games&productFamilies=games`;

    const res = await fetchJsonWithTimeout(searchUrl, {}, 10000);
    if (!res.ok) {
      return [];
    }

    const rawResults = res.json?.Payload?.SearchResults || [];
    const hintMap = new Map();
    const ids = [];

    for (const item of rawResults.slice(0, maxResults)) {
      if (!item?.ProductId) continue;
      const devices = item.AvailableDevicesNarratorText || '';
      // Skip items explicitly marked Xbox-only when PC is missing
      if (devices && !/PC/i.test(devices)) continue;
      const id = item.ProductId.toUpperCase();
      hintMap.set(id, item);
      ids.push(id);
    }

    if (ids.length === 0) return [];

    // Fetch rich DisplayCatalog pricing in one batch call
    const url = `${DISPLAY_CATALOG_URL}?bigIds=${encodeURIComponent(ids.join(','))}&market=AR&languages=es-ar`;
    const catalogRes = await fetchJsonWithTimeout(url, {}, 10000);
    if (!catalogRes.ok || !Array.isArray(catalogRes.json?.Products)) {
      return [];
    }

    const parsedList = [];
    for (const rawProd of catalogRes.json.Products) {
      const id = rawProd?.ProductId?.toUpperCase();
      const parsed = parseDisplayCatalogProduct(rawProd, id ? hintMap.get(id) : null);
      if (parsed) {
        productCache.set(parsed.productId, parsed);
        parsedList.push(parsed);
      }
    }
    return parsedList;
  });

  return value;
}

/**
 * Verifies that a direct Xbox Store URL actually resolves (HTTP 200-399) and does not 404.
 */
export async function verifyXboxStoreUrl(url) {
  if (!url || typeof url !== 'string' || !/^https:\/\/(www\.)?xbox\.com\//i.test(url)) {
    return false;
  }

  const { value } = await urlVerifyCache.getOrLoad(url, async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      let res = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PrecioPlayAR/2.0',
          'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8'
        },
        signal: controller.signal
      });
      if (res.status === 405) {
        res = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PrecioPlayAR/2.0',
            'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8'
          },
          signal: controller.signal
        });
      }
      if (res.status < 200 || res.status >= 400) return false;
      if (/\/error|\/404/i.test(res.url || '')) return false;
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  });

  return Boolean(value);
}

const ORG_GENERIC_WORDS_REGEX =
  /\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|sa|srl|ab|plc|bv|nv|pty|sas|aps|oy|kft|sro|studios?|games?|entertainment|interactive|digital|publishing|software|media|productions?|america|europe|japan|usa|global|holdings?|group)\b/g;

function normalizeOrgEntries(orgs) {
  const entries = [];
  for (const raw of orgs || []) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let norm = stripAccents(trimmed)
      .toLowerCase()
      .replace(/&/g, ' ')
      .replace(ORG_GENERIC_WORDS_REGEX, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!norm) {
      norm = stripAccents(trimmed)
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    if (!norm) continue;
    const collapsed = norm.replace(/\s+/g, '');
    const tokens = norm.split(' ').filter((t) => t.length >= 3);
    entries.push({ norm, collapsed, tokens });
  }
  return entries;
}

/**
 * Verifies whether developer/publisher metadata between Microsoft Store and ITAD/Steam
 * are compatible (returns true if either side lacks metadata, or if any normalized org overlaps).
 */
export function areStoreOrgsCompatible(msOrgs, targetOrgs) {
  const msEntries = normalizeOrgEntries(msOrgs);
  const targetEntries = normalizeOrgEntries(targetOrgs);
  if (msEntries.length === 0 || targetEntries.length === 0) {
    return true;
  }

  const msTokenSet = new Set();
  for (const e of msEntries) {
    for (const t of e.tokens) msTokenSet.add(t);
  }

  for (const t of targetEntries) {
    for (const m of msEntries) {
      if (t.norm === m.norm) return true;
      if (t.collapsed.length >= 2 && t.collapsed === m.collapsed) return true;
      const minColLen = Math.min(t.collapsed.length, m.collapsed.length);
      if (minColLen >= 4 && (t.collapsed.includes(m.collapsed) || m.collapsed.includes(t.collapsed))) {
        return true;
      }
    }
    for (const tok of t.tokens) {
      if (msTokenSet.has(tok)) return true;
    }
  }

  return false;
}

/**
 * Matches a game title (typically from ITAD) against Microsoft Store AR PC candidates
 * using strict exact normalized matching and guards against free UWP clones, sequels, DLCs,
 * and homonymous games from unrelated studios.
 */
export function matchXboxProductToGame(
  gameTitle,
  msProducts,
  { includeDlc = false, paidElsewhere = false, expectedOrgs = null } = {}
) {
  if (!gameTitle || !Array.isArray(msProducts) || msProducts.length === 0) {
    return null;
  }

  const targetNorm = normalizeGameTitle(gameTitle);
  const targetTokens = getTokens(targetNorm);
  if (targetTokens.length === 0) return null;
  const targetSequels = extractSequelSignature(targetTokens);

  let bestMatch = null;
  let bestScore = 0;

  for (const prod of msProducts) {
    if (!prod || !prod.price) continue;
    if (!includeDlc && prod.isAddon) continue;
    if (isSoundtrackTitle(prod.title)) continue;

    // Reject free non-Game-Pass, non-Play-Anywhere UWP knockoffs when game is paid elsewhere
    if (
      paidElsewhere &&
      prod.price.amount === 0 &&
      !prod.inGamePass &&
      !prod.isPlayAnywhere
    ) {
      continue;
    }

    if (
      Array.isArray(expectedOrgs) &&
      expectedOrgs.length > 0 &&
      !areStoreOrgsCompatible([prod.developerName, prod.publisherName], expectedOrgs)
    ) {
      continue;
    }

    const candNorm = normalizeGameTitle(prod.title);
    const candTokens = getTokens(candNorm);
    if (candTokens.length === 0) continue;

    const candSequels = extractSequelSignature(candTokens);
    if (!sameSequelSignature(targetSequels, candSequels)) {
      continue;
    }

    // Require strict normalized exact equality (or equal after stripping leading "the ")
    const stripLeadingThe = (str) => str.replace(/^the\s+/, '');
    const exactMatch = candNorm === targetNorm;
    const articleMatch = !exactMatch && stripLeadingThe(candNorm) === stripLeadingThe(targetNorm);
    if (!exactMatch && !articleMatch) {
      continue;
    }

    let score = exactMatch ? 100 : 95;
    if (prod.price.amount > 0) score += 3;
    if (prod.isPlayAnywhere) score += 2;
    if (!prod.isAddon) score += 1;

    if (score > bestScore) {
      bestScore = score;
      bestMatch = prod;
    }
  }

  return bestMatch;
}

export function toXboxDealObject(msProduct) {
  if (!msProduct) return null;
  return {
    shopId: 48,
    shopName: 'Microsoft Store',
    source: 'microsoft_direct',
    productId: msProduct.productId,
    matchedTitle: msProduct.title,
    isBundle: Boolean(msProduct.isBundle),
    bundledCount: Number(msProduct.bundledCount) || 0,
    bundledIds: Array.isArray(msProduct.bundledIds) ? msProduct.bundledIds : [],
    pricePerItem: msProduct.pricePerItem ?? null,
    isPlayAnywhere: Boolean(msProduct.isPlayAnywhere),
    viaPlayAnywhereBundle: Boolean(msProduct.viaPlayAnywhereBundle),
    inGamePass: Boolean(msProduct.inGamePass),
    gamePassDiscountPrice: msProduct.gamePassDiscountPrice || null,
    review: msProduct.review || null,
    price: msProduct.price,
    regular: msProduct.regular,
    cut: msProduct.cut || 0,
    voucher: null,
    expiry: null,
    url: msProduct.url,
    storeLow: null
  };
}

/**
 * Resolves DisplayCatalog's RelatedProducts (RelationshipType === 'Bundle')
 * including Xbox Play Anywhere bundles whose store availability is Windows.Xbox.
 */
export async function fetchRelatedBundlesForProducts(msProducts) {
  const idSet = new Set();
  for (const p of msProducts || []) {
    if (!p?.relatedBundleIds?.length) continue;
    for (const rid of p.relatedBundleIds) {
      idSet.add(String(rid).toUpperCase());
      if (idSet.size >= 40) break;
    }
    if (idSet.size >= 40) break;
  }

  const allIds = [...idSet];
  if (allIds.length === 0) return [];

  const missing = [];
  const resolvedMap = new Map();

  for (const id of allIds) {
    const cached = relatedBundleCache.get(id);
    if (cached !== undefined) {
      if (cached) resolvedMap.set(id, cached);
    } else {
      missing.push(id);
    }
  }

  for (let i = 0; i < missing.length; i += 20) {
    const chunk = missing.slice(i, i + 20);
    const url = `${DISPLAY_CATALOG_URL}?bigIds=${encodeURIComponent(chunk.join(','))}&market=AR&languages=es-ar`;
    try {
      const res = await fetchJsonWithTimeout(url, {}, 10000);
      if (res.ok && Array.isArray(res.json?.Products)) {
        const seen = new Set();
        for (const rawProd of res.json.Products) {
          const pid = rawProd?.ProductId?.toUpperCase();
          if (pid) seen.add(pid);
          const parsed = parseDisplayCatalogProduct(rawProd, null, {
            allowXboxOnlyBundle: true
          });
          if (parsed && parsed.isBundle) {
            relatedBundleCache.set(parsed.productId, parsed);
            resolvedMap.set(parsed.productId, parsed);
          } else if (pid) {
            relatedBundleCache.set(pid, null);
          }
        }
        for (const id of chunk) {
          if (!seen.has(id)) relatedBundleCache.set(id, null);
        }
      }
    } catch {
      // ignore failed chunk
    }
  }

  return allIds.map((id) => resolvedMap.get(id)).filter(Boolean);
}

const FRANCHISE_BUNDLE_REGEX = /\b(saga|trilogy|trilogia|collection|coleccion|anthology)\b/i;
const BUNDLE_EDITION_KEYWORD_REGEX =
  /\b(bundle|paquete|lote|edition|edicion|saga|trilogy|trilogia|collection|coleccion|anthology|complete|completa|gold|ultimate|deluxe|definitive|definitiva|goty|pack)\b/i;
const NAMED_DLC_BUNDLE_REGEX =
  /\b(sam'?s\s+story|two\s+colonels|dlc\s+bundle|season\s+pass|expansion\s+pass|pase\s+de\s+expansion|cosmetic|soundtrack)\b/i;

function computeBundleDealTier(prod) {
  const amount = Number(prod?.price?.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 'normal';
  const pricePerItem = Number(prod.pricePerItem) || amount;
  const cut = Number(prod.cut) || 0;
  if (amount <= 1500 || pricePerItem <= 450) return 'precio_bug';
  if (amount <= 5000 || cut >= 70) return 'ganga';
  return 'normal';
}

/**
 * Finds Xbox PC Argentina bundles related to a game via:
 * 1) Exact SKU containment (xboxProductId inside bundledIds),
 * 2) Same-game bundle/edition matching (with sequel guard),
 * 3) Franchise saga/trilogy/collection matching.
 * Supports Play Anywhere bundles (Windows.Xbox bundle containing an XPA PC game)
 * and filters out overpriced bundles when base price is known.
 */
export function findRelatedXboxBundles(
  gameTitle,
  xboxProductId,
  candidatePool,
  {
    basePriceArs = null,
    baseIsPlayAnywhere = false,
    maxBundles = 4,
    onlyWorthwhile = true
  } = {}
) {
  if (!gameTitle || !Array.isArray(candidatePool) || candidatePool.length === 0) {
    return [];
  }

  const targetNorm = normalizeGameTitle(gameTitle);
  const targetTokens = getTokens(targetNorm);
  if (targetTokens.length === 0) return [];
  const targetSequels = extractSequelSignature(targetTokens);
  const firstFranchiseWord = targetTokens.find((t) => t.length >= 4) || null;
  const excludeId = xboxProductId ? String(xboxProductId).toUpperCase() : null;

  const uniqueById = new Map();
  for (const prod of candidatePool) {
    if (!prod?.productId) continue;
    const pid = String(prod.productId).toUpperCase();
    if (!uniqueById.has(pid)) {
      uniqueById.set(pid, { ...prod, productId: pid });
    }
  }

  const matches = [];

  for (const prod of uniqueById.values()) {
    if (prod.productId === excludeId) continue;
    if (!prod.isBundle || (prod.bundledCount || 0) < 2) continue;
    if (!prod.price || prod.price.currency !== 'ARS' || !(prod.price.amount > 0)) continue;
    if (prod.isCosmeticOrAddon) continue;

    const bundledIds = Array.isArray(prod.bundledIds)
      ? prod.bundledIds.map((id) => String(id).toUpperCase())
      : [];
    const containsExactBase = Boolean(excludeId && bundledIds.includes(excludeId));

    // Play Anywhere Xbox-only bundles are only valid when they explicitly contain the XPA PC game
    // and are cheaper than buying the PC base standalone
    if (prod.viaPlayAnywhereBundle) {
      if (!containsExactBase || !baseIsPlayAnywhere) continue;
      if (basePriceArs !== null && prod.price.amount >= basePriceArs) continue;
    }

    let isMatch = containsExactBase;
    const candNorm = normalizeGameTitle(prod.title);
    const candTokens = getTokens(candNorm);
    const candTokenSet = new Set(candTokens);

    if (!isMatch) {
      const candSequels = extractSequelSignature(candTokens);
      const sequelsCompatible = sameSequelSignature(targetSequels, candSequels);
      const normTitleNoAccents = stripAccents(prod.title);
      const isPrefixMatch = candNorm === targetNorm || candNorm.startsWith(`${targetNorm} `);

      if (
        sequelsCompatible &&
        isPrefixMatch &&
        BUNDLE_EDITION_KEYWORD_REGEX.test(normTitleNoAccents) &&
        !NAMED_DLC_BUNDLE_REGEX.test(normTitleNoAccents)
      ) {
        isMatch = true;
      } else if (
        firstFranchiseWord &&
        FRANCHISE_BUNDLE_REGEX.test(normTitleNoAccents) &&
        candTokenSet.has(firstFranchiseWord) &&
        !NAMED_DLC_BUNDLE_REGEX.test(normTitleNoAccents) &&
        !prod.isAddon
      ) {
        isMatch = true;
      }
    }

    if (!isMatch) continue;

    const pricePerItem =
      prod.pricePerItem ??
      Number((prod.price.amount / Math.max(prod.bundledCount, 1)).toFixed(2));
    const isCheaperThanBase =
      basePriceArs !== null &&
      Number.isFinite(basePriceArs) &&
      prod.price.amount < basePriceArs;

    // Filter out overpriced bundles when base price is known
    if (onlyWorthwhile && basePriceArs !== null && basePriceArs > 0 && !isCheaperThanBase) {
      const isReasonableAddonPack = prod.price.amount <= basePriceArs * 1.65;
      const isMegaCheapPack = prod.price.amount <= 1500 && pricePerItem <= 450;
      if (!isReasonableAddonPack && !isMegaCheapPack) {
        continue;
      }
    }

    matches.push({
      productId: prod.productId,
      title: prod.title,
      price: prod.price,
      regular: prod.regular,
      cut: Number(prod.cut) || 0,
      bundledCount: prod.bundledCount,
      bundledIds,
      pricePerItem,
      inGamePass: Boolean(prod.inGamePass),
      viaPlayAnywhereBundle: Boolean(prod.viaPlayAnywhereBundle),
      containsExactBase,
      isCheaperThanBase,
      dealTier: computeBundleDealTier(prod),
      url: prod.url || `https://www.xbox.com/es-AR/games/store/-/${prod.productId.toLowerCase()}`
    });
  }

  matches.sort((a, b) => {
    if (a.isCheaperThanBase !== b.isCheaperThanBase) return a.isCheaperThanBase ? -1 : 1;
    return a.price.amount - b.price.amount;
  });

  return matches.slice(0, maxBundles);
}

export async function fetchBundleItemSummaries(bigIds) {
  const uniqueIds = [
    ...new Set((bigIds || []).map((id) => String(id).trim().toUpperCase()).filter(Boolean))
  ].slice(0, 25);
  if (uniqueIds.length === 0) return [];

  const missing = [];
  const summaryMap = new Map();

  for (const id of uniqueIds) {
    const cached = bundleSummaryCache.get(id);
    if (cached !== undefined) {
      if (cached) summaryMap.set(id, cached);
    } else {
      missing.push(id);
    }
  }

  for (let i = 0; i < missing.length; i += 20) {
    const chunk = missing.slice(i, i + 20);
    const url = `${DISPLAY_CATALOG_URL}?bigIds=${encodeURIComponent(chunk.join(','))}&market=AR&languages=es-ar`;
    const res = await fetchJsonWithTimeout(url, {}, 10000);
    if (res.ok && Array.isArray(res.json?.Products)) {
      for (const rawProd of res.json.Products) {
        const id = rawProd?.ProductId?.toUpperCase();
        if (!id) continue;
        const loc = rawProd.LocalizedProperties?.[0] || {};
        const parsed = parseDisplayCatalogProduct(rawProd);
        const summary = {
          productId: id,
          title: loc.ProductTitle || id,
          productKind: rawProd.ProductKind || 'Game',
          price: parsed?.price || null,
          url: `https://www.xbox.com/es-AR/games/store/-/${id.toLowerCase()}`
        };
        bundleSummaryCache.set(id, summary);
        summaryMap.set(id, summary);
      }
    }
  }

  return uniqueIds.map((id) => summaryMap.get(id)).filter(Boolean);
}

export function getMicrosoftCacheStats() {
  return {
    search: searchCache.stats(),
    products: productCache.stats(),
    bundleSummaries: bundleSummaryCache.stats(),
    urlVerify: urlVerifyCache.stats()
  };
}
