import {
  PROVINCES,
  PAYMENT_PRESETS,
  STORE_META,
  STORE_ORDER,
  getEffectiveSettings,
  calculateFinalPriceArs,
  compareGameStores,
  getBestPaymentTip,
  formatARS,
  formatARSPrecise,
  formatOriginalPrice
} from '/taxEngine.js';
import { DEMO_GAMES } from '/demoData.js';

const STORAGE_KEY_ITAD = 'precioplay_itad_key';
const STORAGE_KEY_PREFS = 'precioplay_prefs_v4';
const STORAGE_KEY_WISHLIST = 'precioplay_wishlist_v1';
const SESSION_SEARCH_PREFIX = 'precioplay_q_v1:';
const SESSION_SEARCH_TTL_MS = 3 * 60 * 1000;

const state = {
  apiKey: localStorage.getItem(STORAGE_KEY_ITAD) || '',
  hasServerKey: false,
  rates: {
    oficial: 1643.94,
    cripto: 1776.38,
    arq: 1769.99,
    tarjeta: 2138.5,
    blue: 1655
  },
  dolarUpdatedAt: null,
  dolarSourceLabel: 'Finanzas Argy',
  dolarFechaLabel: null,
  dolarFallback: false,
  presetId: 'dolar_tarjeta',
  provinceId: 'caba',
  useCustomTaxes: false,
  customUsdRate: '',
  customIvaPct: '',
  customGananciasPct: '',
  customIibbPct: '',
  query: '',
  includeDlc: false,
  sortBy: 'relevance',
  mode: 'demo', // 'demo' | 'live' | 'descuentazos'
  descuentazosMinPct: 80,
  descuentazosTab: 'discount', // 'discount' | 'top_rated'
  descuentazosFilter: '',
  liveMeta: null,
  rawGames: [...DEMO_GAMES],
  epicFree: { current: [], upcoming: [] },
  wishlist: [],
  expandedBreakdowns: new Set(),
  expandedInlineBundleIds: new Map(),
  bundleContentsCache: new Map()
};

// DOM references
const els = {
  effectiveRatePill: document.getElementById('effectiveRatePill'),
  openDescuentazosBtn: document.getElementById('openDescuentazosBtn'),
  openWishlistBtn: document.getElementById('openWishlistBtn'),
  wishlistCount: document.getElementById('wishlistCount'),
  openCalcBtn: document.getElementById('openCalcBtn'),
  presetGroup: document.getElementById('presetGroup'),
  presetDesc: document.getElementById('presetDesc'),
  provinceSelect: document.getElementById('provinceSelect'),
  toggleCustomizeBtn: document.getElementById('toggleCustomizeBtn'),
  customizeDrawer: document.getElementById('customizeDrawer'),
  customUsdInput: document.getElementById('customUsdInput'),
  customIvaInput: document.getElementById('customIvaInput'),
  customGananciasInput: document.getElementById('customGananciasInput'),
  customIibbInput: document.getElementById('customIibbInput'),
  resetCustomBtn: document.getElementById('resetCustomBtn'),
  searchForm: document.getElementById('searchForm'),
  searchInput: document.getElementById('searchInput'),
  suggestDropdown: document.getElementById('suggestDropdown'),
  quickChips: document.getElementById('quickChips'),
  includeDlcToggle: document.getElementById('includeDlcToggle'),
  sortSelect: document.getElementById('sortSelect'),
  copyShareBtn: document.getElementById('copyShareBtn'),
  epicFreeBar: document.getElementById('epicFreeBar'),
  descuentazosBanner: document.getElementById('descuentazosBanner'),
  descuentazosCountBadge: document.getElementById('descuentazosCountBadge'),
  descuentazosFilterInput: document.getElementById('descuentazosFilterInput'),
  closeDescuentazosBtn: document.getElementById('closeDescuentazosBtn'),
  statusBox: document.getElementById('statusBox'),
  resultsGrid: document.getElementById('resultsGrid'),
  calcModal: document.getElementById('calcModal'),
  calcAmountInput: document.getElementById('calcAmountInput'),
  calcCurrencySelect: document.getElementById('calcCurrencySelect'),
  calcProvinceLabel: document.getElementById('calcProvinceLabel'),
  calcResults: document.getElementById('calcResults'),
  wishlistModal: document.getElementById('wishlistModal'),
  steamImportForm: document.getElementById('steamImportForm'),
  steamImportInput: document.getElementById('steamImportInput'),
  steamImportBtn: document.getElementById('steamImportBtn'),
  steamImportStatus: document.getElementById('steamImportStatus'),
  wishlistSummary: document.getElementById('wishlistSummary'),
  refreshWishlistBtn: document.getElementById('refreshWishlistBtn'),
  clearWishlistBtn: document.getElementById('clearWishlistBtn'),
  wishlistList: document.getElementById('wishlistList')
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadSavedPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (!raw) return;
    const prefs = JSON.parse(raw);
    if (prefs.presetId && PAYMENT_PRESETS[prefs.presetId]) state.presetId = prefs.presetId;
    if (prefs.provinceId) state.provinceId = prefs.provinceId;
  } catch {
    // ignore malformed local prefs
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      STORAGE_KEY_PREFS,
      JSON.stringify({
        presetId: state.presetId,
        provinceId: state.provinceId
      })
    );
  } catch {
    // ignore quota errors
  }
}

function loadWishlist() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_WISHLIST);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      state.wishlist = parsed.filter((item) => item && item.id && item.title);
    }
  } catch {
    state.wishlist = [];
  }
  updateWishlistBadge();
}

function saveWishlist() {
  try {
    localStorage.setItem(STORAGE_KEY_WISHLIST, JSON.stringify(state.wishlist));
  } catch {
    // ignore quota errors
  }
  updateWishlistBadge();
}

function updateWishlistBadge() {
  if (els.wishlistCount) {
    els.wishlistCount.textContent = String(state.wishlist.length);
  }
}

function isGameSaved(gameId) {
  return state.wishlist.some((item) => item.id === gameId);
}

function toggleSaveGame(game) {
  if (!game?.id) return;
  const idx = state.wishlist.findIndex((item) => item.id === game.id);
  if (idx >= 0) {
    state.wishlist.splice(idx, 1);
  } else {
    state.wishlist.unshift({
      id: game.id,
      slug: game.slug || '',
      title: game.title,
      type: game.type || 'game',
      image: game.image || null,
      steamAppId: game.steamAppId || null,
      steamReview: game.steamReview || null,
      stores: game.stores || { steam: null, epic: null, xbox: null },
      savedAt: Date.now()
    });
  }
  saveWishlist();
}

function mergeGamesIntoWishlist(games) {
  let added = 0;
  for (const g of games || []) {
    if (!g?.id || !g?.title) continue;
    const existingIdx = state.wishlist.findIndex((item) => item.id === g.id);
    const entry = {
      id: g.id,
      slug: g.slug || '',
      title: g.title,
      type: g.type || 'game',
      image: g.image || null,
      steamAppId: g.steamAppId || null,
      steamReview: g.steamReview || null,
      stores: g.stores || { steam: null, epic: null, xbox: null },
      savedAt: existingIdx >= 0 ? state.wishlist[existingIdx].savedAt : Date.now()
    };
    if (existingIdx >= 0) {
      state.wishlist[existingIdx] = entry;
    } else {
      state.wishlist.push(entry);
      added++;
    }
  }
  saveWishlist();
  return added;
}

function getSessionCachedSearch(key) {
  try {
    const raw = sessionStorage.getItem(SESSION_SEARCH_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() > parsed.expiresAt) {
      sessionStorage.removeItem(SESSION_SEARCH_PREFIX + key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function setSessionCachedSearch(key, data) {
  try {
    sessionStorage.setItem(
      SESSION_SEARCH_PREFIX + key,
      JSON.stringify({ expiresAt: Date.now() + SESSION_SEARCH_TTL_MS, data })
    );
  } catch {
    // ignore sessionStorage quota errors
  }
}

function syncUrlQuery(query) {
  try {
    const url = new URL(window.location.href);
    const trimmed = (query || '').trim();
    url.searchParams.delete('view');
    url.searchParams.delete('orden');
    if (trimmed) {
      url.searchParams.set('q', trimmed);
    } else {
      url.searchParams.delete('q');
    }
    window.history.replaceState({}, '', url.pathname + url.search);
  } catch {
    // ignore
  }
}

function syncUrlDescuentazos(tab = state.descuentazosTab) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('q');
    url.searchParams.set('view', 'descuentazos');
    if (tab === 'top_rated') {
      url.searchParams.set('orden', 'valorados');
    } else {
      url.searchParams.delete('orden');
    }
    window.history.replaceState({}, '', url.pathname + url.search);
  } catch {
    // ignore
  }
}

function computeSteamRatingRank(steamReview) {
  const score = Number(steamReview?.score);
  const count = Number(steamReview?.count);
  if (!Number.isFinite(score) || !Number.isFinite(count) || count <= 0 || score < 0) {
    return -1;
  }
  const p = Math.min(Math.max(score / 100, 0), 1);
  return Number((p - (p - 0.5) * Math.pow(2, -Math.log10(count + 1))).toFixed(6));
}

function formatCompactCount(count) {
  const n = Number(count) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

function formatShortDateEs(isoDate) {
  if (!isoDate) return '';
  try {
    const d = new Date(isoDate);
    return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

function renderSkeletons(count = 2) {
  hideStatus();
  const cards = Array.from({ length: count }, () => `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skeleton-top">
        <div class="skeleton-box skeleton-cover"></div>
        <div class="skeleton-lines">
          <div class="skeleton-box skeleton-line-lg"></div>
          <div class="skeleton-box skeleton-line-sm"></div>
        </div>
      </div>
      <div class="skeleton-cols">
        <div class="skeleton-box skeleton-col"></div>
        <div class="skeleton-box skeleton-col"></div>
        <div class="skeleton-box skeleton-col"></div>
      </div>
    </div>
  `).join('');
  els.resultsGrid.innerHTML = cards;
}

function renderEpicFreeBar() {
  if (!els.epicFreeBar) return;
  const current = state.epicFree?.current || [];
  const upcoming = state.epicFree?.upcoming || [];

  if (current.length === 0) {
    els.epicFreeBar.classList.add('hidden');
    return;
  }

  const pillsHtml = current
    .map((g) => {
      const until = formatShortDateEs(g.endDate);
      return `
        <a href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer" class="epic-free-pill">
          <span>${escapeHtml(g.title)}</span>
          ${until ? `<span class="epic-free-until">hasta ${escapeHtml(until)}</span>` : ''}
          <span>↗</span>
        </a>
      `;
    })
    .join('');

  const next = upcoming[0];
  const upcomingHtml = next
    ? `<span class="epic-free-upcoming">Próximo: ${escapeHtml(next.title)}</span>`
    : '';

  els.epicFreeBar.innerHTML = `
    <span class="epic-free-label">🎁 Gratis en Epic:</span>
    <div class="epic-free-items">${pillsHtml}</div>
    ${upcomingHtml}
  `;
  els.epicFreeBar.classList.remove('hidden');
}

async function fetchEpicFreeGames() {
  try {
    const res = await fetch('/api/epic/free');
    if (!res.ok) return;
    const data = await res.json();
    state.epicFree = {
      current: Array.isArray(data.current) ? data.current : [],
      upcoming: Array.isArray(data.upcoming) ? data.upcoming : []
    };
    renderEpicFreeBar();
  } catch {
    // non-blocking
  }
}

function hasUsableKey() {
  return Boolean(state.apiKey.trim() || state.hasServerKey);
}

function getCurrentSettings() {
  return getEffectiveSettings(state.presetId, state.rates, {
    provinceId: state.provinceId,
    useCustomTaxes: state.useCustomTaxes,
    customUsdRate: state.customUsdRate,
    customIvaPct: state.customIvaPct,
    customGananciasPct: state.customGananciasPct,
    customIibbPct: state.customIibbPct
  });
}

function populateProvinces() {
  els.provinceSelect.innerHTML = PROVINCES.map(
    (p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`
  ).join('');
  els.provinceSelect.value = state.provinceId;
}

function syncCustomizeInputs() {
  const settings = getCurrentSettings();
  if (!state.customUsdRate) {
    els.customUsdInput.value = settings.usdRate.toFixed(2);
  }
  if (!state.useCustomTaxes) {
    els.customIvaInput.value = settings.ivaPct;
    els.customGananciasInput.value = settings.gananciasPct;
    els.customIibbInput.value = settings.iibbPct;
  }
}

function renderHeaderStatus() {
  const settings = getCurrentSettings();
  const oficialRate = Number(state.rates?.oficial) || settings.usdRate;
  els.effectiveRatePill.textContent = `Dólar Oficial: ${formatARS(oficialRate)}`;
  const usdTaxPct = (settings.usdTaxRate * 100).toFixed(settings.usdTaxRate * 100 % 1 === 0 ? 0 : 1);
  const taxText = usdTaxPct === '0' ? '0% (sin IVA ni IIBB)' : `+${usdTaxPct}% (IVA + IIBB)`;
  els.presetDesc.innerHTML = `
    <p class="info-popover-desc">
      Elegí con qué medio pagás para ver el precio final en pesos argentinos, con cotización e impuestos incluidos.
    </p>
    <div class="info-popover-rows">
      <div class="info-popover-row">
        <span>Dólar base (${escapeHtml(settings.presetLabel)})</span>
        <span class="mono">${formatARS(settings.usdRate)}</span>
      </div>
      <div class="info-popover-row">
        <span>Impuestos</span>
        <span class="mono">${escapeHtml(taxText)}</span>
      </div>
      <div class="info-popover-row is-total">
        <span>Total 1 USD</span>
        <span class="mono">${formatARS(settings.effectiveUsdToArs)}</span>
      </div>
    </div>
  `;

  // Update live effective rate inside each preset button and active class
  els.presetGroup.querySelectorAll('.preset-btn').forEach((btn) => {
    const pid = btn.dataset.preset;
    btn.classList.toggle('active', pid === state.presetId);
    const rateEl = btn.querySelector('[data-preset-rate]');
    if (rateEl && PAYMENT_PRESETS[pid]) {
      const s = getEffectiveSettings(pid, state.rates, { provinceId: state.provinceId });
      rateEl.textContent = formatARS(s.effectiveUsdToArs);
    }
  });
}

function showStatus(msg, isError = false) {
  els.statusBox.textContent = msg;
  els.statusBox.classList.remove('hidden');
  els.statusBox.classList.toggle('error', isError);
}

function hideStatus() {
  els.statusBox.classList.add('hidden');
}

function getFilteredAndSortedComparisons() {
  const settings = getCurrentSettings();
  let list = state.rawGames.map((g) => {
    const comp = compareGameStores(g, settings);
    const xboxArs = comp.stores.xbox?.totalArs;
    const steamArs = comp.stores.steam?.totalArs;
    const epicArs = comp.stores.epic?.totalArs;
    const pctVs = (refArs) =>
      Number.isFinite(refArs) && refArs > 0 && Number.isFinite(xboxArs) && xboxArs > 0
        ? ((refArs - xboxArs) / refArs) * 100
        : null;
    const steamPct = pctVs(steamArs);
    const epicPct = pctVs(epicArs);
    const MIN = 80 - 0.4;
    let dealPct = 0;
    let refKey = null;
    const steamFree = comp.stores.steam && steamArs === 0;
    const epicFree = comp.stores.epic && epicArs === 0;
    if (!steamFree && !epicFree) {
      if (steamPct !== null && epicPct !== null) {
        if (Math.min(steamPct, epicPct) >= 60) {
          if (Math.min(steamPct, epicPct) >= MIN) {
            refKey = steamArs <= epicArs ? 'steam' : 'epic';
          } else if (Math.max(steamPct, epicPct) >= MIN) {
            refKey = steamPct >= epicPct ? 'steam' : 'epic';
          }
        }
      } else if (steamPct !== null) {
        refKey = 'steam';
      } else if (epicPct !== null) {
        refKey = 'epic';
      }
      if (refKey) dealPct = refKey === 'steam' ? steamPct : epicPct;
    }
    comp.xboxDealPct = dealPct;
    comp.xboxRefStoreKey = refKey;
    comp.xboxVsSteamPct = dealPct;
    return comp;
  });

  // In demo mode, filter by search query locally
  if (state.mode === 'demo' && state.query.trim()) {
    const q = state.query.trim().toLowerCase();
    list = list.filter((c) => c.game.title.toLowerCase().includes(q));
  }

  list = list.filter(
    (c) =>
      !/\b(soundtracks?|banda\s+sonora|music\s+pack|ost)\b/i.test(c.game.title || '') &&
      (c.availableCount > 0 || (c.game.xboxBundles?.length || 0) > 0)
  );

  if (state.mode === 'descuentazos') {
    list = list.filter((c) => c.xboxVsSteamPct >= 80 - 0.4);
    const filterQ = state.descuentazosFilter.trim().toLowerCase();
    if (filterQ) {
      list = list.filter((c) => (c.game.title || '').toLowerCase().includes(filterQ));
    }
  }

  if (state.sortBy === 'cheapest') {
    list.sort((a, b) => {
      if (a.cheapestTotalArs === null) return 1;
      if (b.cheapestTotalArs === null) return -1;
      return a.cheapestTotalArs - b.cheapestTotalArs;
    });
  } else if (state.sortBy === 'savings') {
    list.sort((a, b) => b.savingsVsMostExpensiveArs - a.savingsVsMostExpensiveArs);
  } else if (state.mode === 'descuentazos') {
    if (state.descuentazosTab === 'top_rated') {
      list.sort((a, b) => {
        const ra = computeSteamRatingRank(a.game.steamReview);
        const rb = computeSteamRatingRank(b.game.steamReview);
        if (rb !== ra) return rb - ra;
        const countDiff = (Number(b.game.steamReview?.count) || 0) - (Number(a.game.steamReview?.count) || 0);
        if (countDiff !== 0) return countDiff;
        return b.xboxVsSteamPct - a.xboxVsSteamPct;
      });
    } else {
      list.sort((a, b) => b.xboxVsSteamPct - a.xboxVsSteamPct);
    }
  }

  return list;
}

function renderInlineXboxBundles(bundles, settings, gameId) {
  if (!Array.isArray(bundles) || bundles.length === 0) return '';

  const rowsHtml = bundles
    .map((b) => {
      const calc = calculateFinalPriceArs(b.price, settings);
      const finalArs = calc?.totalArs ?? b.price.amount;
      const inlineKey = `${gameId}::${b.productId}`;
      const isExpanded = state.expandedInlineBundleIds.has(inlineKey);
      const cachedSubs = state.bundleContentsCache.get(b.productId);

      const cutHtml = b.cut > 0 ? `<span class="discount-tag">-${b.cut}%</span>` : '';
      const xpaHtml = b.viaPlayAnywhereBundle
        ? `<span class="direct-source-badge" title="Bundle de tienda Xbox que desbloquea la versión PC vía Play Anywhere">Play Anywhere → PC</span>`
        : '';

      let contentsBox = '';
      if (isExpanded) {
        if (!cachedSubs) {
          contentsBox = `<div class="bundle-contents-box">Cargando ítems incluidos...</div>`;
        } else if (cachedSubs.length === 0) {
          contentsBox = `<div class="bundle-contents-box">Sin detalle disponible.</div>`;
        } else {
          contentsBox = `
            <div class="bundle-contents-box">
              ${cachedSubs
                .map(
                  (sub) => `
                  <div class="bundle-content-row">
                    <a href="${escapeHtml(sub.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(sub.title)} ↗</a>
                  </div>
                `
                )
                .join('')}
            </div>
          `;
        }
      }

      return `
        <div class="xbox-bundle-row ${b.isCheaperThanBase ? 'is-cheaper' : ''}">
          <div class="xbox-bundle-head">
            <span class="xbox-bundle-name">${escapeHtml(b.title)}</span>
            <span class="xbox-bundle-price">${formatARS(finalArs)}</span>
          </div>
          <div class="xbox-bundle-meta">
            <div class="xbox-bundle-tags">
              <span class="items-count-badge">📦 ${b.bundledCount} ítems</span>
              <span>${escapeHtml(formatOriginalPrice(b.price))}</span>
              ${cutHtml}
              ${xpaHtml}
            </div>
            <div class="xbox-bundle-actions">
              <button
                type="button"
                class="inline-mini-btn"
                data-inline-bundle-inspect="${escapeHtml(inlineKey)}"
              >
                ${isExpanded ? '▾ Ocultar' : 'Ver ítems'}
              </button>
              <a href="${escapeHtml(b.url)}" target="_blank" rel="noopener noreferrer" class="inline-mini-link">
                Ir a la tienda ↗
              </a>
            </div>
          </div>
          ${contentsBox}
        </div>
      `;
    })
    .join('');

  return `
    <div class="xbox-bundles-box">
      <div class="xbox-bundles-title">📦 Bundles relacionados en Xbox (${bundles.length})</div>
      ${rowsHtml}
    </div>
  `;
}

function renderStoreColumn(comp, storeKey) {
  const meta = STORE_META[storeKey];
  const entry = comp.stores[storeKey];
  const settings = getCurrentSettings();
  const inlineBundles =
    storeKey === 'xbox'
      ? entry?.deal?.relatedBundles || comp.game.xboxBundles || []
      : [];

  if (!entry || !entry.finalCalc) {
    return `
      <div class="store-col-wrap">
        <div class="store-col is-empty">
          <div class="store-head">
            <span class="store-name">
              <span class="store-dot ${escapeHtml(storeKey)}"></span>
              ${escapeHtml(meta.label)}
            </span>
          </div>
          <div class="empty-store-msg">Sin precio individual listado en Argentina</div>
        </div>
        ${renderInlineXboxBundles(inlineBundles, settings, comp.game.id)}
      </div>
    `;
  }

  const { finalCalc, regularCalc, deal, isCheapest, diffFromCheapestArs, diffPct } = entry;
  const breakdownId = `${comp.game.id}::${storeKey}`;
  const isExpanded = state.expandedBreakdowns.has(breakdownId);

  const showCheapestHighlight = isCheapest && comp.availableCount >= 2;
  const badgeHtml = showCheapestHighlight
    ? `<span class="cheapest-badge">MÁS BARATO</span>`
    : comp.availableCount > 1 && diffFromCheapestArs > 0
      ? `<span class="diff-badge">+${formatARS(diffFromCheapestArs)} (+${Math.round(diffPct)}%)</span>`
      : '';

  const discountHtml =
    deal.cut > 0
      ? `<span class="discount-tag">-${deal.cut}%</span>`
      : `<span class="regular-tag">Precio regular</span>`;

  const regularHtml =
    deal.cut > 0 && regularCalc?.totalArs
      ? `<span class="regular-strike">${formatARS(regularCalc.totalArs)}</span>`
      : '';

  const voucherHtml = deal.voucher
    ? `<span class="voucher-tag">Cupón: ${escapeHtml(deal.voucher)}</span>`
    : '';

  const gamePassBadgeHtml = deal.inGamePass
    ? `<span class="gamepass-badge">🎮 Game Pass</span>`
    : '';

  const mainBundleBadgeHtml =
    deal.isBundle && deal.bundledCount >= 2
      ? `<span class="items-count-badge">📦 ${deal.bundledCount} ítems</span>`
      : '';

  const gpDiscountCalc = deal.gamePassDiscountPrice
    ? calculateFinalPriceArs(deal.gamePassDiscountPrice, getCurrentSettings())
    : null;
  const gpDiscountHtml =
    gpDiscountCalc && gpDiscountCalc.totalArs
      ? `<span class="gamepass-discount-note">· Con GP: ${formatARS(gpDiscountCalc.totalArs)}</span>`
      : '';

  const storeTooltip = deal.matchedTitle ? `SKU: ${deal.matchedTitle}` : '';

  const breakdownRows = finalCalc.breakdownLines
    .map(
      (line) => `
      <div class="breakdown-line">
        <span>${escapeHtml(line.label)}${line.pct !== null ? ` (${line.pct}%)` : ''}</span>
        <span class="mono">${formatARSPrecise(line.amountArs)}</span>
      </div>
    `
    )
    .join('');

  const storeLinkHtml = deal.url
    ? `<a href="${escapeHtml(deal.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary store-link">Ir a tienda ↗</a>`
    : '';

  let storeReviewHtml = '';
  if (storeKey === 'steam' && comp.game.steamReview) {
    const rev = comp.game.steamReview;
    const tag = rev.url
      ? `a href="${escapeHtml(rev.url)}" target="_blank" rel="noopener noreferrer"`
      : 'span';
    const closeTag = rev.url ? 'a' : 'span';
    storeReviewHtml = `<${tag} class="review-badge review-badge-inline ${escapeHtml(rev.tone || 'mixed')}" title="Reseñas de Steam: ${rev.score}% ${escapeHtml(rev.label)} (${rev.count.toLocaleString('es-AR')} reseñas)">★ ${rev.score}% (${formatCompactCount(rev.count)})</${closeTag}>`;
  } else if (storeKey === 'xbox' && deal.review) {
    const rev = deal.review;
    storeReviewHtml = `<span class="review-badge review-badge-inline ${escapeHtml(rev.tone || 'mixed')}" title="Reseñas de Xbox Store: ${rev.rating}/5 (${rev.count.toLocaleString('es-AR')} calificaciones)">★ ${rev.rating}/5 (${formatCompactCount(rev.count)})</span>`;
  }

  return `
    <div class="store-col-wrap">
      <div class="store-col ${showCheapestHighlight ? 'is-cheapest' : ''}">
        <div class="store-head">
          <div class="store-head-left">
            <span class="store-name" ${storeTooltip ? `title="${escapeHtml(storeTooltip)}"` : ''}>
              <span class="store-dot ${escapeHtml(storeKey)}"></span>
              ${escapeHtml(meta.label)}
            </span>
            ${storeReviewHtml}
          </div>
          ${badgeHtml}
        </div>

        <div class="store-price-block">
          <div class="price-ars-main">
            ${finalCalc.unsupportedCurrency ? escapeHtml(formatOriginalPrice(deal.price)) : formatARS(finalCalc.totalArs)}
          </div>
          <div class="price-sub-row">
            <span class="orig-price">${escapeHtml(formatOriginalPrice(deal.price))}</span>
            ${regularHtml}
            ${discountHtml}
            ${voucherHtml}
            ${mainBundleBadgeHtml}
            ${gamePassBadgeHtml}
            ${gpDiscountHtml}
          </div>
        </div>

        <div class="store-actions">
          <button
            type="button"
            class="breakdown-toggle"
            data-breakdown-id="${escapeHtml(breakdownId)}"
            aria-expanded="${isExpanded ? 'true' : 'false'}"
          >
            ${isExpanded ? '▾ Ocultar desglose' : '▸ Ver desglose'}
          </button>
          ${storeLinkHtml}
        </div>

        <div class="breakdown-box ${isExpanded ? '' : 'hidden'}">
          ${breakdownRows}
          <div class="breakdown-line total">
            <span>Total final en ARS</span>
            <span class="mono">${formatARSPrecise(finalCalc.totalArs)}</span>
          </div>
        </div>
      </div>
      ${renderInlineXboxBundles(inlineBundles, settings, comp.game.id)}
    </div>
  `;
}

function renderResults() {
  renderHeaderStatus();
  const isDescMode = state.mode === 'descuentazos';
  const isTopRated = isDescMode && state.descuentazosTab === 'top_rated';
  if (els.descuentazosBanner) {
    els.descuentazosBanner.classList.toggle('hidden', !isDescMode);
    els.descuentazosBanner.querySelectorAll('[data-desc-tab]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.descTab === state.descuentazosTab);
    });
  }
  if (els.openDescuentazosBtn) {
    els.openDescuentazosBtn.classList.toggle('active', isDescMode);
  }

  const comparisons = getFilteredAndSortedComparisons();
  if (isDescMode && els.descuentazosCountBadge) {
    els.descuentazosCountBadge.textContent = `${comparisons.length} juego${comparisons.length === 1 ? '' : 's'}`;
  }

  if (comparisons.length === 0) {
    els.resultsGrid.innerHTML = '';
    const filterQ = state.descuentazosFilter.trim();
    showStatus(
      isDescMode
        ? filterQ
          ? `No hay juegos en Descuentazos que coincidan con "${filterQ}".`
          : 'No hay descuentazos disponibles en este momento.'
        : 'No se encontraron juegos con precios disponibles para ese título.'
    );
    return;
  }

  hideStatus();

  els.resultsGrid.innerHTML = comparisons
    .map((comp) => {
      const { game, cheapestStoreKey, savingsVsSecondArs, secondStoreKey, availableCount, historyLowCalc } = comp;

      const coverHtml = game.image
        ? `<img src="${escapeHtml(game.image)}" alt="${escapeHtml(game.title)}" class="game-cover" loading="lazy" onerror="this.outerHTML='<div class=\\'game-cover-fallback\\'>PC</div>'" />`
        : `<div class="game-cover-fallback">PC</div>`;

      let winnerHtml = '';
      if (comp.xboxDealPct >= 80 && comp.stores.xbox && comp.xboxRefStoreKey && comp.stores[comp.xboxRefStoreKey]) {
        const refComp = comp.stores[comp.xboxRefStoreKey];
        const refLabel = STORE_META[comp.xboxRefStoreKey].shortLabel;
        const diffVsRef = refComp.totalArs - comp.stores.xbox.totalArs;
        winnerHtml = `<div class="winner-banner"><span class="descuentazo-pill">🔥 -${Math.round(comp.xboxDealPct)}%</span> En <strong>Xbox</strong> cuesta <strong>${formatARS(comp.stores.xbox.totalArs)}</strong> vs <strong>${formatARS(refComp.totalArs)}</strong> en ${escapeHtml(refLabel)} (ahorrás <strong>${formatARS(diffVsRef)}</strong>)</div>`;
      } else if (cheapestStoreKey) {
        const winnerName = STORE_META[cheapestStoreKey].shortLabel;
        if (availableCount >= 2 && secondStoreKey && savingsVsSecondArs > 1) {
          const secondName = STORE_META[secondStoreKey].shortLabel;
          winnerHtml = `<div class="winner-banner">🏆 Más barato en <strong>${escapeHtml(winnerName)}</strong> — Ahorrás <strong>${formatARS(savingsVsSecondArs)}</strong> vs ${escapeHtml(secondName)}</div>`;
        } else if (availableCount >= 2) {
          winnerHtml = `<div class="winner-banner">🏆 Empate en precio mínimo (${escapeHtml(winnerName)})</div>`;
        } else {
          winnerHtml = `<div class="winner-banner">Disponible solo en ${escapeHtml(winnerName)}</div>`;
        }
      }

      const settings = getCurrentSettings();
      const allInlineBundles =
        comp.stores.xbox?.deal?.relatedBundles || comp.game.xboxBundles || [];
      let cheaperBundleTip = '';
      if (allInlineBundles.length > 0 && comp.cheapestTotalArs !== null) {
        let bestBundle = null;
        let bestBundleArs = Infinity;
        for (const b of allInlineBundles) {
          const c = calculateFinalPriceArs(b.price, settings);
          if (c && c.totalArs < bestBundleArs) {
            bestBundleArs = c.totalArs;
            bestBundle = b;
          }
        }
        if (bestBundle && bestBundleArs < comp.cheapestTotalArs - 1) {
          cheaperBundleTip = `<div class="winner-bundle-tip">💡 Bundle en Xbox aún más barato: <strong>${escapeHtml(bestBundle.title)}</strong> (${formatARS(bestBundleArs)})</div>`;
        }
      }

      const isAtHistoryLow = Boolean(
        historyLowCalc?.totalArs &&
          comp.cheapestTotalArs !== null &&
          comp.cheapestTotalArs > 0 &&
          comp.cheapestTotalArs <= historyLowCalc.totalArs * 1.01
      );
      const historyLowHtml =
        historyLowCalc && historyLowCalc.totalArs
          ? `<div class="history-low-pill ${isAtHistoryLow ? 'is-at-low' : ''}" title="${isAtHistoryLow ? 'Está en su mínimo histórico registrado' : 'Mínimo histórico registrado por IsThereAnyDeal'}">${isAtHistoryLow ? '<span class="at-low-indicator" aria-hidden="true"></span>' : ''}Mín. histórico: <strong>${formatARS(historyLowCalc.totalArs)}</strong></div>`
          : '';

      const paymentTip = getBestPaymentTip(comp, state.rates, settings);
      const paymentTipHtml = paymentTip
        ? `<button type="button" class="payment-tip-btn" data-switch-preset="${escapeHtml(paymentTip.presetId)}" title="Tocá para cambiar a ${escapeHtml(paymentTip.presetLabel)}">💳 Con <strong>${escapeHtml(paymentTip.presetLabel)}</strong> ahorrás <strong>${formatARS(paymentTip.savingsArs)}</strong></button>`
        : '';

      const saved = isGameSaved(game.id);
      const saveBtnHtml = `
        <button type="button" class="save-game-btn ${saved ? 'is-saved' : ''}" data-save-game-id="${escapeHtml(game.id)}">
          ${saved ? '★ Guardado' : '☆ Guardar'}
        </button>
      `;

      const activeStoreKeys = STORE_ORDER.filter((key) => {
        if (comp.stores[key]?.finalCalc) return true;
        if (key === 'xbox' && (comp.game.xboxBundles?.length || 0) > 0) return true;
        return false;
      });

      const storesContentHtml =
        activeStoreKeys.length > 0
          ? `<div class="stores-grid cols-${activeStoreKeys.length}">
              ${activeStoreKeys.map((key) => renderStoreColumn(comp, key)).join('')}
            </div>`
          : `<div class="no-stores-msg">Sin precios disponibles en Steam, Epic ni Xbox PC para Argentina.</div>`;

      return `
        <article class="game-card">
          <div class="game-card-top">
            ${coverHtml}
            <div class="game-heading">
              <div class="game-title-row">
                <h3 class="game-title">${escapeHtml(game.title)}</h3>
                ${game.type && game.type !== 'game' ? `<span class="type-badge">${escapeHtml(game.type)}</span>` : ''}
              </div>
              ${winnerHtml}
              ${cheaperBundleTip}
              ${paymentTipHtml}
            </div>
            <div class="game-card-side">
              ${saveBtnHtml}
              ${historyLowHtml}
            </div>
          </div>
          ${storesContentHtml}
        </article>
      `;
    })
    .join('');
}

function renderQuickCalculator() {
  const amount = Number(els.calcAmountInput.value);
  const currency = els.calcCurrencySelect.value;
  const province = PROVINCES.find((p) => p.id === state.provinceId) || PROVINCES[0];
  els.calcProvinceLabel.textContent = province.name;

  if (!Number.isFinite(amount) || amount < 0) {
    els.calcResults.innerHTML = '<p class="modal-lead">Ingresá un monto válido.</p>';
    return;
  }

  const rows = Object.keys(PAYMENT_PRESETS)
    .map((presetId) => {
      const settings = getEffectiveSettings(presetId, state.rates, {
        provinceId: state.provinceId
      });
      const calc = calculateFinalPriceArs({ amount, currency }, settings);
      return { settings, calc };
    })
    .sort((a, b) => a.calc.totalArs - b.calc.totalArs);

  const cheapestTotal = rows[0]?.calc?.totalArs ?? 0;

  els.calcResults.innerHTML = `
    <table class="calc-table">
      <thead>
        <tr>
          <th>Medio de pago</th>
          <th class="num">Dólar base</th>
          <th class="num">Base ARS</th>
          <th class="num">Impuestos</th>
          <th class="num">Total final</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(({ settings, calc }, idx) => {
            const isBest = idx === 0;
            const diff = calc.totalArs - cheapestTotal;
            return `
              <tr>
                <td>
                  <strong>${escapeHtml(settings.presetLabel)}</strong>
                  ${isBest ? '<span class="cheapest-badge">MEJOR</span>' : `<span class="diff-badge">+${formatARS(diff)}</span>`}
                </td>
                <td class="num">${currency === 'USD' ? formatARSPrecise(settings.usdRate) : 'ARS nativo'}</td>
                <td class="num">${formatARSPrecise(calc.baseArs)}</td>
                <td class="num">${formatARSPrecise(calc.totalTaxesArs)}</td>
                <td class="num"><strong>${formatARS(calc.totalArs)}</strong></td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;
}

async function fetchConfig() {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return;
    const data = await res.json();
    state.hasServerKey = Boolean(data.hasServerKey);
  } catch {
    // ignore
  }
}

async function fetchDolares(force = false) {
  try {
    const res = await fetch(`/api/dolares${force ? '?refresh=1' : ''}`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data?.rates) {
      state.rates = data.rates;
      state.dolarUpdatedAt = data.updatedAt || null;
      state.dolarSourceLabel = data.sourceLabel || 'Finanzas Argy';
      state.dolarFechaLabel = data.fechaLabel || null;
      state.dolarFallback = Boolean(data.fallback);
    }
  } catch {
    state.dolarFallback = true;
  }
  syncCustomizeInputs();
  renderResults();
  if (!els.calcModal.classList.contains('hidden')) {
    renderQuickCalculator();
  }
}

function renderWishlistModal() {
  if (!els.wishlistList || !els.wishlistSummary) return;
  const settings = getCurrentSettings();

  if (state.wishlist.length === 0) {
    els.wishlistSummary.innerHTML = '0 juegos guardados';
    els.wishlistList.innerHTML =
      '<div class="wishlist-empty">Todavía no guardaste juegos. Tocá <strong>☆ Guardar</strong> en cualquier tarjeta o importá tu Wishlist pública de Steam arriba.</div>';
    return;
  }

  let totalArs = 0;
  let pricedCount = 0;

  const rowsHtml = state.wishlist
    .map((game) => {
      const comp = compareGameStores(game, settings);
      const cheapestKey = comp.cheapestStoreKey;
      const cheapestLabel = cheapestKey ? STORE_META[cheapestKey].shortLabel : 'Sin precio';
      const cheapestUrl = cheapestKey ? comp.stores[cheapestKey]?.deal?.url : null;
      const priceArs = comp.cheapestTotalArs;
      if (Number.isFinite(priceArs)) {
        totalArs += priceArs;
        pricedCount++;
      }

      const thumbHtml = game.image
        ? `<img src="${escapeHtml(game.image)}" alt="" class="wishlist-thumb" loading="lazy" />`
        : `<div class="wishlist-thumb"></div>`;

      const reviewText = game.steamReview ? ` · ★ ${game.steamReview.score}%` : '';

      return `
        <div class="wishlist-row">
          <div class="wishlist-row-left">
            ${thumbHtml}
            <div class="wishlist-meta">
              <div class="wishlist-title">${escapeHtml(game.title)}</div>
              <div class="wishlist-sub">${escapeHtml(cheapestLabel)}${escapeHtml(reviewText)}</div>
            </div>
          </div>
          <div class="wishlist-row-right">
            <span class="wishlist-price">${priceArs !== null ? formatARS(priceArs) : '—'}</span>
            ${cheapestUrl ? `<a href="${escapeHtml(cheapestUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary compact-btn">Tienda ↗</a>` : ''}
            <button type="button" class="btn btn-ghost compact-btn" data-wishlist-search="${escapeHtml(game.title)}">Ver</button>
            <button type="button" class="icon-btn" data-wishlist-remove="${escapeHtml(game.id)}" aria-label="Quitar">✕</button>
          </div>
        </div>
      `;
    })
    .join('');

  els.wishlistSummary.innerHTML = `<strong>${state.wishlist.length}</strong> guardados · Total estimado (${escapeHtml(settings.presetLabel)}): <strong>${pricedCount > 0 ? formatARS(totalArs) : '—'}</strong>`;
  els.wishlistList.innerHTML = rowsHtml;
}

function setSteamImportStatus(msg, tone = '') {
  if (!els.steamImportStatus) return;
  if (!msg) {
    els.steamImportStatus.classList.add('hidden');
    return;
  }
  els.steamImportStatus.textContent = msg;
  els.steamImportStatus.className = `steam-import-status ${tone}`.trim();
}

async function refreshWishlistPrices() {
  const itadIds = state.wishlist
    .map((g) => g.id)
    .filter((id) => id && !String(id).startsWith('ms-'));
  if (itadIds.length === 0) return;

  els.refreshWishlistBtn.disabled = true;
  els.refreshWishlistBtn.textContent = 'Actualizando...';
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.apiKey.trim()) headers['x-itad-key'] = state.apiKey.trim();
    const res = await fetch('/api/itad/wishlist-prices', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: itadIds })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    if (Array.isArray(data.games) && data.games.length > 0) {
      mergeGamesIntoWishlist(data.games);
    }
    renderWishlistModal();
  } catch (err) {
    setSteamImportStatus(`Error al actualizar precios: ${err.message}`, 'error');
  } finally {
    els.refreshWishlistBtn.disabled = false;
    els.refreshWishlistBtn.textContent = '↻ Actualizar precios';
  }
}

async function importSteamWishlist(input) {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    setSteamImportStatus('Pegá tu SteamID64, nombre de usuario o link de perfil público.', 'error');
    return;
  }

  els.steamImportBtn.disabled = true;
  els.steamImportBtn.textContent = 'Importando...';
  setSteamImportStatus('Leyendo tu Wishlist pública de Steam y consultando precios en Argentina...');

  try {
    const headers = {};
    if (state.apiKey.trim()) headers['x-itad-key'] = state.apiKey.trim();
    const res = await fetch(`/api/steam/wishlist?input=${encodeURIComponent(trimmed)}&limit=16`, {
      headers
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);

    if (!Array.isArray(data.games) || data.games.length === 0) {
      setSteamImportStatus(
        data.message || 'No se encontraron juegos públicos en esa Wishlist de Steam.',
        'error'
      );
      return;
    }

    const added = mergeGamesIntoWishlist(data.games);
    renderWishlistModal();
    renderResults();
    setSteamImportStatus(
      `✓ Importados ${data.games.length} juegos (${added} nuevos) de ${data.totalInWishlist} en tu Wishlist de Steam.`,
      'ok'
    );
  } catch (err) {
    setSteamImportStatus(`Error: ${err.message}`, 'error');
  } finally {
    els.steamImportBtn.disabled = false;
    els.steamImportBtn.textContent = 'Importar Steam';
  }
}

async function loadDescuentazos({ tab = 'discount', syncUrl = true } = {}) {
  state.mode = 'descuentazos';
  state.descuentazosMinPct = 80;
  state.descuentazosTab = tab === 'top_rated' ? 'top_rated' : 'discount';
  state.sortBy = 'relevance';
  if (els.sortSelect) {
    els.sortSelect.value = 'relevance';
  }
  if (syncUrl) {
    syncUrlDescuentazos(state.descuentazosTab);
  }

  if (els.descuentazosBanner) {
    els.descuentazosBanner.classList.remove('hidden');
  }

  const cacheKey = '__descuentazos_full_v5__';
  const cachedSession = getSessionCachedSearch(cacheKey);
  if (cachedSession && Array.isArray(cachedSession.games)) {
    state.rawGames = cachedSession.games;
    renderResults();
    return;
  }

  renderSkeletons(3);

  try {
    const headers = {};
    if (state.apiKey.trim()) {
      headers['x-itad-key'] = state.apiKey.trim();
    }
    const res = await fetch('/api/descuentazos', { headers });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || `Error HTTP ${res.status}`);
    }
    setSessionCachedSearch(cacheKey, data);
    state.rawGames = Array.isArray(data.games) ? data.games : [];
    renderResults();
  } catch (err) {
    els.resultsGrid.innerHTML = '';
    showStatus(`Error al cargar Descuentazos: ${err.message}`, true);
  }
}

async function runLiveSearch(query, { syncUrl = true } = {}) {
  const trimmed = query.trim();
  state.query = trimmed;
  state.descuentazosFilter = '';
  if (els.descuentazosFilterInput) {
    els.descuentazosFilterInput.value = '';
  }
  if (syncUrl) {
    syncUrlQuery(trimmed);
  }

  if (!trimmed) {
    state.mode = 'demo';
    state.rawGames = [...DEMO_GAMES];
    renderResults();
    return;
  }

  if (!hasUsableKey()) {
    state.mode = 'demo';
    state.rawGames = [...DEMO_GAMES];
    renderResults();
    const matches = getFilteredAndSortedComparisons();
    if (matches.length === 0) {
      showStatus(
        `No hay resultados en el catálogo demo para "${trimmed}".`
      );
    }
    return;
  }

  const sessionKey = `${trimmed.toLowerCase()}::${state.includeDlc}`;
  const cachedSession = getSessionCachedSearch(sessionKey);
  if (cachedSession) {
    state.mode = 'live';
    state.liveMeta = {
      cached: true,
      durationMs: 0,
      sources: cachedSession.sources || { itad: true, microsoftDirect: false }
    };
    state.rawGames = Array.isArray(cachedSession.games) ? cachedSession.games : [];
    renderResults();
    return;
  }

  renderSkeletons(2);

  try {
    const headers = {};
    if (state.apiKey.trim()) {
      headers['x-itad-key'] = state.apiKey.trim();
    }
    const url = `/api/itad/compare?q=${encodeURIComponent(trimmed)}&limit=12&includeDlc=${state.includeDlc}`;
    const res = await fetch(url, { headers });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.message || `Error HTTP ${res.status}`);
    }

    setSessionCachedSearch(sessionKey, data);

    state.mode = 'live';
    state.liveMeta = {
      cached: Boolean(data.cached),
      durationMs: Number(data.durationMs) || 0,
      sources: data.sources || { itad: true, microsoftDirect: false }
    };
    state.rawGames = Array.isArray(data.games) ? data.games : [];
    renderResults();
  } catch (err) {
    els.resultsGrid.innerHTML = '';
    showStatus(`Error al consultar precios: ${err.message}`, true);
  }
}

function openModal(modalEl) {
  modalEl.classList.remove('hidden');
}

function closeModal(modalEl) {
  modalEl.classList.add('hidden');
}

function bindEvents() {
  els.presetGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.preset-btn');
    if (!btn) return;
    state.presetId = btn.dataset.preset;
    state.customUsdRate = '';
    if (!state.useCustomTaxes) {
      state.customIvaPct = '';
      state.customGananciasPct = '';
      state.customIibbPct = '';
    }
    savePrefs();
    syncCustomizeInputs();
    renderResults();
  });

  els.provinceSelect.addEventListener('change', () => {
    state.provinceId = els.provinceSelect.value;
    savePrefs();
    syncCustomizeInputs();
    renderResults();
    if (!els.calcModal.classList.contains('hidden')) {
      renderQuickCalculator();
    }
  });

  els.toggleCustomizeBtn.addEventListener('click', () => {
    const isHidden = els.customizeDrawer.classList.toggle('hidden');
    els.toggleCustomizeBtn.setAttribute('aria-expanded', String(!isHidden));
    syncCustomizeInputs();
  });

  els.customUsdInput.addEventListener('input', () => {
    state.customUsdRate = els.customUsdInput.value;
    renderResults();
  });

  const onCustomTaxInput = () => {
    state.useCustomTaxes = true;
    state.customIvaPct = els.customIvaInput.value;
    state.customGananciasPct = els.customGananciasInput.value;
    state.customIibbPct = els.customIibbInput.value;
    renderResults();
  };
  els.customIvaInput.addEventListener('input', onCustomTaxInput);
  els.customGananciasInput.addEventListener('input', onCustomTaxInput);
  els.customIibbInput.addEventListener('input', onCustomTaxInput);

  els.resetCustomBtn.addEventListener('click', () => {
    state.useCustomTaxes = false;
    state.customUsdRate = '';
    state.customIvaPct = '';
    state.customGananciasPct = '';
    state.customIibbPct = '';
    syncCustomizeInputs();
    renderResults();
  });

  const suggestMemCache = new Map();
  let suggestItems = [];
  let suggestActiveIdx = -1;
  let suggestTimer = null;
  let suggestAbort = null;

  function closeSuggest() {
    suggestItems = [];
    suggestActiveIdx = -1;
    if (els.suggestDropdown) {
      els.suggestDropdown.classList.add('hidden');
      els.suggestDropdown.innerHTML = '';
    }
    els.searchInput.setAttribute('aria-expanded', 'false');
  }

  function renderSuggest() {
    if (!els.suggestDropdown) return;
    if (suggestItems.length === 0) {
      closeSuggest();
      return;
    }
    els.suggestDropdown.innerHTML = suggestItems
      .map((item, idx) => {
        const thumb = item.image
          ? `<img src="${escapeHtml(item.image)}" alt="" class="suggest-thumb" loading="lazy" />`
          : `<div class="suggest-thumb"></div>`;
        return `
          <button
            type="button"
            class="suggest-item ${idx === suggestActiveIdx ? 'is-active' : ''}"
            role="option"
            aria-selected="${idx === suggestActiveIdx ? 'true' : 'false'}"
            data-suggest-idx="${idx}"
          >
            ${thumb}
            <span class="suggest-title">${escapeHtml(item.title)}</span>
          </button>
        `;
      })
      .join('');
    els.suggestDropdown.classList.remove('hidden');
    els.searchInput.setAttribute('aria-expanded', 'true');
  }

  async function fetchSuggest(rawQuery) {
    const q = rawQuery.trim();
    if (q.length < 2 || /^https?:\/\//i.test(q) || !hasUsableKey()) {
      closeSuggest();
      return;
    }

    const key = q.toLowerCase();
    if (suggestMemCache.has(key)) {
      suggestItems = suggestMemCache.get(key);
      suggestActiveIdx = -1;
      renderSuggest();
      return;
    }

    if (suggestAbort) suggestAbort.abort();
    suggestAbort = new AbortController();

    try {
      const headers = {};
      if (state.apiKey.trim()) headers['x-itad-key'] = state.apiKey.trim();
      const res = await fetch(`/api/itad/suggest?q=${encodeURIComponent(q)}`, {
        headers,
        signal: suggestAbort.signal
      });
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data.suggestions) ? data.suggestions : [];
      suggestMemCache.set(key, list);
      if (els.searchInput.value.trim().toLowerCase() === key) {
        suggestItems = list;
        suggestActiveIdx = -1;
        renderSuggest();
      }
    } catch {
      // ignore aborted or failed autocomplete
    }
  }

  els.searchInput.addEventListener('input', () => {
    clearTimeout(suggestTimer);
    const val = els.searchInput.value;
    if (val.trim().length < 2 || /^https?:\/\//i.test(val.trim())) {
      closeSuggest();
      return;
    }
    suggestTimer = setTimeout(() => fetchSuggest(val), 240);
  });

  els.searchInput.addEventListener('keydown', (e) => {
    if (suggestItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      suggestActiveIdx = (suggestActiveIdx + 1) % suggestItems.length;
      renderSuggest();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      suggestActiveIdx = suggestActiveIdx <= 0 ? suggestItems.length - 1 : suggestActiveIdx - 1;
      renderSuggest();
    } else if (e.key === 'Escape') {
      closeSuggest();
    } else if (e.key === 'Enter' && suggestActiveIdx >= 0) {
      e.preventDefault();
      const chosen = suggestItems[suggestActiveIdx];
      if (chosen?.title) {
        els.searchInput.value = chosen.title;
        closeSuggest();
        runLiveSearch(chosen.title);
      }
    }
  });

  if (els.suggestDropdown) {
    els.suggestDropdown.addEventListener('mousedown', (e) => {
      const btn = e.target.closest('[data-suggest-idx]');
      if (!btn) return;
      e.preventDefault();
      const chosen = suggestItems[Number(btn.dataset.suggestIdx)];
      if (chosen?.title) {
        els.searchInput.value = chosen.title;
        closeSuggest();
        runLiveSearch(chosen.title);
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-input-wrap')) {
      closeSuggest();
    }
  });

  // Global keyboard shortcuts: "/" focuses search, "Escape" closes modals
  document.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === '/' && !isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      els.searchInput.focus();
      els.searchInput.select();
    } else if (e.key === 'Escape') {
      if (!els.calcModal.classList.contains('hidden')) closeModal(els.calcModal);
      if (!els.wishlistModal.classList.contains('hidden')) closeModal(els.wishlistModal);
    }
  });

  els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(suggestTimer);
    closeSuggest();
    runLiveSearch(els.searchInput.value);
  });

  els.quickChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const q = chip.dataset.query || '';
    els.searchInput.value = q;
    runLiveSearch(q);
  });

  els.includeDlcToggle.addEventListener('change', () => {
    state.includeDlc = els.includeDlcToggle.checked;
    if (state.mode === 'live' && state.query.trim()) {
      runLiveSearch(state.query);
    }
  });

  els.sortSelect.addEventListener('change', () => {
    state.sortBy = els.sortSelect.value;
    renderResults();
  });

  els.resultsGrid.addEventListener('click', async (e) => {
    const switchBtn = e.target.closest('[data-switch-preset]');
    if (switchBtn) {
      const targetPreset = switchBtn.dataset.switchPreset;
      if (PAYMENT_PRESETS[targetPreset]) {
        state.presetId = targetPreset;
        state.customUsdRate = '';
        if (!state.useCustomTaxes) {
          state.customIvaPct = '';
          state.customGananciasPct = '';
          state.customIibbPct = '';
        }
        savePrefs();
        syncCustomizeInputs();
        renderResults();
      }
      return;
    }

    const saveBtn = e.target.closest('[data-save-game-id]');
    if (saveBtn) {
      const gid = saveBtn.dataset.saveGameId;
      const game = state.rawGames.find((g) => g.id === gid);
      if (game) {
        toggleSaveGame(game);
        renderResults();
      }
      return;
    }

    const inlineBtn = e.target.closest('[data-inline-bundle-inspect]');
    if (inlineBtn) {
      const inlineKey = inlineBtn.dataset.inlineBundleInspect;
      const productId = inlineKey.includes('::') ? inlineKey.split('::').pop() : inlineKey;
      if (state.expandedInlineBundleIds.has(inlineKey)) {
        state.expandedInlineBundleIds.delete(inlineKey);
        renderResults();
        return;
      }

      state.expandedInlineBundleIds.set(inlineKey, true);
      renderResults();

      if (!state.bundleContentsCache.has(productId)) {
        // Locate bundledIds from any game card's inline bundles
        let bundledIds = [];
        for (const g of state.rawGames) {
          const list = g.stores?.xbox?.relatedBundles || g.xboxBundles || [];
          const found = list.find((b) => b.productId === productId);
          if (found?.bundledIds?.length) {
            bundledIds = found.bundledIds;
            break;
          }
        }
        if (bundledIds.length > 0) {
          try {
            const res = await fetch(`/api/xbox/bundle-items?ids=${encodeURIComponent(bundledIds.join(','))}`);
            const data = await res.json();
            state.bundleContentsCache.set(productId, Array.isArray(data.items) ? data.items : []);
          } catch {
            state.bundleContentsCache.set(productId, []);
          }
          renderResults();
        }
      }
      return;
    }

    const btn = e.target.closest('[data-breakdown-id]');
    if (!btn) return;
    const id = btn.dataset.breakdownId;
    if (state.expandedBreakdowns.has(id)) {
      state.expandedBreakdowns.delete(id);
    } else {
      state.expandedBreakdowns.add(id);
    }
    renderResults();
  });

  // Copy shareable link
  els.copyShareBtn.addEventListener('click', async () => {
    if (state.mode === 'descuentazos') {
      syncUrlDescuentazos();
    } else {
      const q = els.searchInput.value.trim() || state.query.trim();
      syncUrlQuery(q);
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      const prev = els.copyShareBtn.textContent;
      els.copyShareBtn.textContent = '✓ Link copiado';
      setTimeout(() => {
        els.copyShareBtn.textContent = prev;
      }, 1800);
    } catch {
      window.prompt('Copiá este link:', window.location.href);
    }
  });

  // Descuentazos section toggle & internal tabs
  if (els.openDescuentazosBtn) {
    els.openDescuentazosBtn.addEventListener('click', () => {
      if (state.mode === 'descuentazos') {
        const backQuery = els.searchInput.value.trim() || state.query.trim() || 'Cyberpunk 2077';
        els.searchInput.value = backQuery;
        runLiveSearch(backQuery);
      } else {
        loadDescuentazos({ tab: 'discount', syncUrl: true });
      }
    });
  }

  if (els.closeDescuentazosBtn) {
    els.closeDescuentazosBtn.addEventListener('click', () => {
      const backQuery = els.searchInput.value.trim() || state.query.trim() || 'Cyberpunk 2077';
      els.searchInput.value = backQuery;
      runLiveSearch(backQuery);
    });
  }

  if (els.descuentazosBanner) {
    els.descuentazosBanner.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-desc-tab]');
      if (!chip) return;
      const nextTab = chip.dataset.descTab === 'top_rated' ? 'top_rated' : 'discount';
      state.descuentazosTab = nextTab;
      state.sortBy = 'relevance';
      if (els.sortSelect) els.sortSelect.value = 'relevance';
      syncUrlDescuentazos(nextTab);
      renderResults();
    });
  }

  if (els.descuentazosFilterInput) {
    els.descuentazosFilterInput.addEventListener('input', () => {
      state.descuentazosFilter = els.descuentazosFilterInput.value;
      renderResults();
    });
  }

  // Modals
  els.openCalcBtn.addEventListener('click', () => {
    renderQuickCalculator();
    openModal(els.calcModal);
  });

  els.openWishlistBtn.addEventListener('click', () => {
    setSteamImportStatus('');
    renderWishlistModal();
    openModal(els.wishlistModal);
  });

  els.steamImportForm.addEventListener('submit', (e) => {
    e.preventDefault();
    importSteamWishlist(els.steamImportInput.value);
  });

  els.refreshWishlistBtn.addEventListener('click', () => {
    refreshWishlistPrices();
  });

  els.clearWishlistBtn.addEventListener('click', () => {
    state.wishlist = [];
    saveWishlist();
    renderWishlistModal();
    renderResults();
  });

  els.wishlistList.addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-wishlist-remove]');
    if (removeBtn) {
      const id = removeBtn.dataset.wishlistRemove;
      state.wishlist = state.wishlist.filter((item) => item.id !== id);
      saveWishlist();
      renderWishlistModal();
      renderResults();
      return;
    }

    const searchBtn = e.target.closest('[data-wishlist-search]');
    if (searchBtn) {
      const title = searchBtn.dataset.wishlistSearch;
      closeModal(els.wishlistModal);
      els.searchInput.value = title;
      runLiveSearch(title);
    }
  });

  els.calcAmountInput.addEventListener('input', renderQuickCalculator);
  els.calcCurrencySelect.addEventListener('change', renderQuickCalculator);

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeModal);
      if (target) closeModal(target);
    });
  });

  els.calcModal.addEventListener('click', (e) => {
    if (e.target === els.calcModal) closeModal(els.calcModal);
  });

  els.wishlistModal.addEventListener('click', (e) => {
    if (e.target === els.wishlistModal) closeModal(els.wishlistModal);
  });

  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const view = (params.get('view') || '').trim().toLowerCase();
    const orden = (params.get('orden') || '').trim().toLowerCase();
    if (view === 'descuentazos' || view === 'mejor-valorados') {
      loadDescuentazos({
        tab: view === 'mejor-valorados' || orden === 'valorados' ? 'top_rated' : 'discount',
        syncUrl: false
      });
      return;
    }
    const urlQ = (params.get('q') || '').trim();
    if (urlQ !== state.query || state.mode === 'descuentazos') {
      els.searchInput.value = urlQ;
      runLiveSearch(urlQ, { syncUrl: false });
    }
  });
}

async function init() {
  loadSavedPrefs();
  loadWishlist();
  populateProvinces();
  bindEvents();
  syncCustomizeInputs();
  renderResults();

  // Fetch config, dollar rates, and Epic free games in parallel
  fetchEpicFreeGames();
  await Promise.all([fetchConfig(), fetchDolares(false)]);

  const params = new URLSearchParams(window.location.search);
  const urlView = (params.get('view') || '').trim().toLowerCase();
  const urlOrden = (params.get('orden') || '').trim().toLowerCase();
  const urlQuery = (params.get('q') || '').trim();
  if ((urlView === 'descuentazos' || urlView === 'mejor-valorados') && hasUsableKey()) {
    await loadDescuentazos({
      tab: urlView === 'mejor-valorados' || urlOrden === 'valorados' ? 'top_rated' : 'discount',
      syncUrl: false
    });
  } else if (urlQuery) {
    els.searchInput.value = urlQuery;
    await runLiveSearch(urlQuery, { syncUrl: false });
  } else if (hasUsableKey()) {
    els.searchInput.value = 'Cyberpunk 2077';
    await runLiveSearch('Cyberpunk 2077', { syncUrl: false });
  }
}

init();
