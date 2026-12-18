import { TtlCache } from './cache.mjs';
import { fetchJsonWithTimeout } from './httpClient.mjs';

const FINANZAS_ARGY_URL = 'https://www.finanzasargy.com/';
const CRIPTOYA_USDC_URL = 'https://criptoya.com/api/usdc/ars';
const DOLAR_API_URL = 'https://dolarapi.com/v1/dolares';
const dolarCache = new TtlCache({ defaultTtlMs: 5 * 60 * 1000, maxSize: 4 });
let lastKnownDolar = null;

export function parseArNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\$/g, '').trim();
  if (!trimmed) return null;

  // Format with comma decimal (e.g. "1643,94" or "1.643,94")
  if (trimmed.includes(',')) {
    const normalized = trimmed.replace(/\./g, '').replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }

  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function unwrapAstroValue(val) {
  if (Array.isArray(val)) {
    // Astro serialized format: [0, scalarOrObject] or [1, array]
    if (val.length === 2 && val[0] === 0) {
      return unwrapAstroValue(val[1]);
    }
    if (val.length === 2 && val[0] === 1 && Array.isArray(val[1])) {
      return val[1].map((item) => unwrapAstroValue(item));
    }
    return val.map((item) => unwrapAstroValue(item));
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = unwrapAstroValue(v);
    }
    return out;
  }
  return val;
}

function normalizeTitleKey(title) {
  return String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFinanzasArgyHtml(html) {
  if (!html || typeof html !== 'string') {
    throw new Error('Respuesta vacía de Finanzas Argy');
  }

  const match = html.match(/props="([^"]*initialPanelData[^"]*)"/);
  if (!match) {
    throw new Error('No se encontró el panel de cotizaciones en Finanzas Argy');
  }

  const decodedJson = decodeHtmlEntities(match[1]);
  const parsed = JSON.parse(decodedJson);
  const unwrapped = unwrapAstroValue(parsed);

  const panelList = unwrapped?.initialPanelData?.panel;
  if (!Array.isArray(panelList) || panelList.length === 0) {
    throw new Error('Panel vacío en Finanzas Argy');
  }

  const byTitle = new Map();
  for (const item of panelList) {
    if (!item?.titulo) continue;
    byTitle.set(normalizeTitleKey(item.titulo), item);
  }

  const getVenta = (keys) => {
    for (const k of keys) {
      const item = byTitle.get(k);
      const val = parseArNumber(item?.venta);
      if (val && val > 0) return { val, item };
    }
    return { val: null, item: null };
  };

  const oficial = getVenta(['dolar oficial']);
  const mep = getVenta(['dolar mep']);
  const cripto = getVenta(['dolar cripto', 'dolar nexo']);
  const tarjeta = getVenta(['dolar tarjeta']);
  const blue = getVenta(['dolar blue']);
  const mayorista = getVenta(['dolar mayorista']);
  const ccl = getVenta(['dolar ccl']);

  if (!oficial.val || !mep.val) {
    throw new Error('Faltan cotizaciones clave (Oficial/MEP) en Finanzas Argy');
  }

  const updatedAt =
    blue.item?.lastUpdate ||
    new Date().toISOString();
  const fechaLabel =
    mep.item?.fecha ||
    oficial.item?.fecha ||
    null;

  return {
    source: 'finanzasargy',
    sourceLabel: 'Finanzas Argy',
    updatedAt,
    fechaLabel,
    cached: false,
    fallback: false,
    rates: {
      oficial: oficial.val,
      mep: mep.val,
      cripto: cripto.val || mep.val * 1.06,
      arq: cripto.val || mep.val * 1.06,
      tarjeta: tarjeta.val || oficial.val * 1.3,
      blue: blue.val || mep.val,
      mayorista: mayorista.val || oficial.val * 0.985,
      ccl: ccl.val || mep.val
    },
    raw: panelList
  };
}

export function normalizeDolares(rawList, { cached = false, fallback = false } = {}) {
  const map = {};
  for (const item of Array.isArray(rawList) ? rawList : []) {
    if (item?.casa) map[item.casa] = item;
  }

  const oficial = Number(map.oficial?.venta) || 1645;
  const mep = Number(map.bolsa?.venta) || 1659.4;
  const cripto = Number(map.cripto?.venta) || 1744.69;
  const tarjeta = Number(map.tarjeta?.venta) || oficial * 1.3;
  const blue = Number(map.blue?.venta) || 1660;
  const mayorista = Number(map.mayorista?.venta) || oficial * 0.985;
  const ccl = Number(map.contadoconliqui?.venta) || mep;

  const updatedAt =
    map.oficial?.fechaActualizacion ||
    map.bolsa?.fechaActualizacion ||
    new Date().toISOString();

  return {
    source: fallback ? 'fallback' : 'dolarapi',
    sourceLabel: fallback ? 'Respaldo' : 'DolarApi (respaldo)',
    updatedAt,
    fechaLabel: null,
    cached,
    fallback,
    rates: { oficial, mep, cripto, arq: cripto, tarjeta, blue, mayorista, ccl },
    raw: rawList
  };
}

async function fetchFinanzasArgyHtml(timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(FINANZAS_ARGY_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PrecioPlayAR/2.0',
        'Accept-Language': 'es-AR,es;q=0.9'
      },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Finanzas Argy HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDolarArqRate() {
  try {
    const res = await fetchJsonWithTimeout(CRIPTOYA_USDC_URL, {}, 6000);
    const val = Number(res.json?.dolarapp?.totalAsk || res.json?.dolarapp?.ask);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

export async function getDolares({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = dolarCache.get('dolares');
    if (cached) {
      return { ...cached, cached: true };
    }
  }

  const arqPromise = fetchDolarArqRate();

  // 1. Primary live source: Finanzas Argy
  try {
    const [html, arqRate] = await Promise.all([
      fetchFinanzasArgyHtml(8000),
      arqPromise
    ]);
    const normalized = parseFinanzasArgyHtml(html);
    if (arqRate) {
      normalized.rates.arq = arqRate;
    }
    dolarCache.set('dolares', normalized);
    lastKnownDolar = normalized;
    return normalized;
  } catch (faErr) {
    // 2. Fallback: DolarApi
    try {
      const [result, arqRate] = await Promise.all([
        fetchJsonWithTimeout(DOLAR_API_URL, {}, 8000),
        arqPromise
      ]);
      if (!result.ok || !Array.isArray(result.json)) {
        throw new Error(`DolarApi HTTP ${result.status}`);
      }
      const normalized = normalizeDolares(result.json, { cached: false, fallback: false });
      if (arqRate) {
        normalized.rates.arq = arqRate;
      }
      normalized.warning = `Finanzas Argy no disponible (${faErr.message}); usando DolarApi.`;
      dolarCache.set('dolares', normalized);
      lastKnownDolar = normalized;
      return normalized;
    } catch (daErr) {
      if (lastKnownDolar) {
        return {
          ...lastKnownDolar,
          cached: true,
          fallback: true,
          warning: `${faErr.message} / ${daErr.message}`
        };
      }
      const fallbackData = normalizeDolares([], { cached: false, fallback: true });
      return {
        ...fallbackData,
        warning: `No se pudo conectar (${faErr.message}); usando valores de respaldo.`
      };
    }
  }
}

export function getLastKnownRates() {
  return lastKnownDolar?.rates || null;
}

export function getDolarCacheStats() {
  return dolarCache.stats();
}
