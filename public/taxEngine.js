export const STORE_META = {
  steam: { key: 'steam', id: 61, label: 'Steam', shortLabel: 'Steam' },
  epic: { key: 'epic', id: 16, label: 'Epic Games', shortLabel: 'Epic' },
  xbox: { key: 'xbox', id: 48, label: 'Xbox', shortLabel: 'Xbox' }
};

export const STORE_ORDER = ['steam', 'epic', 'xbox'];

export const PROVINCES = [
  { id: 'caba', name: 'CABA (2%)', iibbPct: 2 },
  { id: 'pba', name: 'Buenos Aires (2%)', iibbPct: 2 },
  { id: 'cba', name: 'Córdoba (3%)', iibbPct: 3 },
  { id: 'sf', name: 'Santa Fe (4.5%)', iibbPct: 4.5 },
  { id: 'mza', name: 'Mendoza (4%)', iibbPct: 4 },
  { id: 'nqn', name: 'Neuquén (4%)', iibbPct: 4 },
  { id: 'salta', name: 'Salta (3.6%)', iibbPct: 3.6 },
  { id: 'tuc', name: 'Tucumán (5%)', iibbPct: 5 },
  { id: 'er', name: 'Entre Ríos (3%)', iibbPct: 3 },
  { id: 'sl', name: 'San Luis (3%)', iibbPct: 3 },
  { id: 'chubut', name: 'Chubut (0%)', iibbPct: 0 },
  { id: 'tdf', name: 'Tierra del Fuego (0%)', iibbPct: 0 },
  { id: 'none', name: 'Sin IIBB (0%)', iibbPct: 0 }
];

export const PAYMENT_PRESETS = {
  dolar_tarjeta: {
    id: 'dolar_tarjeta',
    label: 'Dólar Tarjeta',
    subtitle: 'Oficial + 21% IVA + IIBB',
    baseRateKey: 'oficial',
    ivaPct: 21,
    gananciasPct: 0,
    usesProvinceIibb: true,
    taxesApplyToUsd: true,
    taxesApplyToArs: true
  },
  cripto: {
    id: 'cripto',
    label: 'Dólar Cripto',
    subtitle: 'Cripto + 21% IVA + IIBB',
    baseRateKey: 'cripto',
    ivaPct: 21,
    gananciasPct: 0,
    usesProvinceIibb: true,
    taxesApplyToUsd: true,
    taxesApplyToArs: true
  },
  dolar_arq: {
    id: 'dolar_arq',
    label: 'Dólar ARQ',
    subtitle: 'Sin IVA ni IIBB (0% impuestos)',
    baseRateKey: 'arq',
    ivaPct: 0,
    gananciasPct: 0,
    usesProvinceIibb: false,
    taxesApplyToUsd: false,
    taxesApplyToArs: false
  }
};

function toNum(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function getProvinceById(provinceId) {
  return PROVINCES.find((p) => p.id === provinceId) || PROVINCES[0];
}

/**
 * Computes effective USD/ARS rate and tax percentages for a payment preset,
 * live DolarApi rates, and optional user overrides.
 */
export function getEffectiveSettings(presetId, rates = {}, overrides = {}) {
  const preset = PAYMENT_PRESETS[presetId] || PAYMENT_PRESETS.dolar_tarjeta;
  const province = getProvinceById(overrides.provinceId || 'caba');

  const defaultUsdRate = toNum(
    rates[preset.baseRateKey] ?? rates.oficial ?? rates.cripto ?? rates.arq,
    1645
  );
  const usdRate =
    overrides.customUsdRate !== null &&
    overrides.customUsdRate !== undefined &&
    overrides.customUsdRate !== ''
      ? toNum(overrides.customUsdRate, defaultUsdRate)
      : defaultUsdRate;

  const hasCustomTaxes = Boolean(overrides.useCustomTaxes);

  // USD tax percentages
  let usdIvaPct = preset.ivaPct;
  let usdGananciasPct = preset.gananciasPct;
  let usdIibbPct = preset.usesProvinceIibb ? province.iibbPct : 0;

  if (hasCustomTaxes) {
    usdIvaPct = toNum(overrides.customIvaPct, usdIvaPct);
    usdGananciasPct = toNum(overrides.customGananciasPct, usdGananciasPct);
    usdIibbPct = toNum(overrides.customIibbPct, usdIibbPct);
  }

  // ARS-native purchases (e.g. Microsoft Store / Xbox PC billed in ARS from abroad)
  // still incur IVA (21%) + Ganancias (if preset applies it) + province IIBB unless overridden.
  let arsIvaPct = hasCustomTaxes ? toNum(overrides.customIvaPct, 21) : 21;
  let arsGananciasPct = hasCustomTaxes
    ? toNum(overrides.customGananciasPct, preset.gananciasPct)
    : preset.gananciasPct;
  let arsIibbPct = hasCustomTaxes
    ? toNum(overrides.customIibbPct, province.iibbPct)
    : province.iibbPct;

  if (!preset.taxesApplyToArs && !hasCustomTaxes) {
    arsIvaPct = 0;
    arsGananciasPct = 0;
    arsIibbPct = 0;
  }

  const usdTaxRate = (usdIvaPct + usdGananciasPct + usdIibbPct) / 100;
  const arsTaxRate = (arsIvaPct + arsGananciasPct + arsIibbPct) / 100;

  return {
    presetId: preset.id,
    presetLabel: preset.label,
    presetSubtitle: preset.subtitle,
    provinceId: province.id,
    provinceName: province.name,
    usdRate,
    effectiveUsdToArs: usdRate * (1 + usdTaxRate),
    arsTaxMultiplier: 1 + arsTaxRate,
    usdTaxRate,
    arsTaxRate,
    ivaPct: usdIvaPct,
    gananciasPct: usdGananciasPct,
    iibbPct: usdIibbPct,
    arsIvaPct,
    arsGananciasPct,
    arsIibbPct
  };
}

/**
 * Converts a price object { amount, currency } to final ARS with detailed Impuestito breakdown.
 */
export function calculateFinalPriceArs(priceObj, settings) {
  if (!priceObj || typeof priceObj.amount !== 'number' || !Number.isFinite(priceObj.amount)) {
    return null;
  }

  const amount = priceObj.amount;
  const currency = (priceObj.currency || 'USD').toUpperCase();

  if (currency === 'USD') {
    const baseArs = amount * settings.usdRate;
    const ivaArs = baseArs * (settings.ivaPct / 100);
    const gananciasArs = baseArs * (settings.gananciasPct / 100);
    const iibbArs = baseArs * (settings.iibbPct / 100);
    const totalTaxesArs = ivaArs + gananciasArs + iibbArs;
    const totalArs = baseArs + totalTaxesArs;

    const breakdownLines = [
      {
        label: `Base (USD ${amount.toFixed(2)} × $${formatNumber(settings.usdRate)})`,
        amountArs: baseArs,
        pct: null
      }
    ];
    if (settings.ivaPct > 0) {
      breakdownLines.push({ label: `IVA Servicios Digitales`, amountArs: ivaArs, pct: settings.ivaPct });
    }
    if (settings.gananciasPct > 0) {
      breakdownLines.push({ label: `Percepción Ganancias`, amountArs: gananciasArs, pct: settings.gananciasPct });
    }
    if (settings.iibbPct > 0) {
      breakdownLines.push({ label: `IIBB (${settings.provinceName.split(' (')[0]})`, amountArs: iibbArs, pct: settings.iibbPct });
    }

    return {
      originalAmount: amount,
      originalCurrency: 'USD',
      baseArs,
      ivaArs,
      gananciasArs,
      iibbArs,
      totalTaxesArs,
      totalArs,
      effectiveRatePerUsd: settings.effectiveUsdToArs,
      unsupportedCurrency: false,
      breakdownLines
    };
  }

  if (currency === 'ARS') {
    const baseArs = amount;
    const ivaArs = baseArs * (settings.arsIvaPct / 100);
    const gananciasArs = baseArs * (settings.arsGananciasPct / 100);
    const iibbArs = baseArs * (settings.arsIibbPct / 100);
    const totalTaxesArs = ivaArs + gananciasArs + iibbArs;
    const totalArs = baseArs + totalTaxesArs;

    const breakdownLines = [
      {
        label: `Precio base tienda (ARS nativo)`,
        amountArs: baseArs,
        pct: null
      }
    ];
    if (settings.arsIvaPct > 0) {
      breakdownLines.push({ label: `IVA Servicios Digitales`, amountArs: ivaArs, pct: settings.arsIvaPct });
    }
    if (settings.arsGananciasPct > 0) {
      breakdownLines.push({ label: `Percepción Ganancias`, amountArs: gananciasArs, pct: settings.arsGananciasPct });
    }
    if (settings.arsIibbPct > 0) {
      breakdownLines.push({ label: `IIBB (${settings.provinceName.split(' (')[0]})`, amountArs: iibbArs, pct: settings.arsIibbPct });
    }

    return {
      originalAmount: amount,
      originalCurrency: 'ARS',
      baseArs,
      ivaArs,
      gananciasArs,
      iibbArs,
      totalTaxesArs,
      totalArs,
      effectiveRatePerUsd: null,
      unsupportedCurrency: false,
      breakdownLines
    };
  }

  return {
    originalAmount: amount,
    originalCurrency: currency,
    baseArs: amount,
    ivaArs: 0,
    gananciasArs: 0,
    iibbArs: 0,
    totalTaxesArs: 0,
    totalArs: null,
    effectiveRatePerUsd: null,
    unsupportedCurrency: true,
    breakdownLines: [{ label: `Moneda no soportada (${currency})`, amountArs: amount, pct: null }]
  };
}

/**
 * Evaluates all 3 stores (steam, epic, xbox) for a game and computes cheapest store and savings.
 */
export function compareGameStores(game, settings) {
  const evaluatedStores = {};
  const availableList = [];

  for (const storeKey of STORE_ORDER) {
    const deal = game.stores?.[storeKey] || null;
    if (!deal || !deal.price) {
      evaluatedStores[storeKey] = null;
      continue;
    }

    const finalCalc = calculateFinalPriceArs(deal.price, settings);
    const regularCalc = deal.regular ? calculateFinalPriceArs(deal.regular, settings) : null;
    const storeLowCalc = deal.storeLow ? calculateFinalPriceArs(deal.storeLow, settings) : null;

    const item = {
      storeKey,
      ...STORE_META[storeKey],
      deal,
      finalCalc,
      regularCalc,
      storeLowCalc,
      totalArs: finalCalc?.totalArs ?? null,
      diffFromCheapestArs: 0,
      diffPct: 0,
      isCheapest: false
    };

    evaluatedStores[storeKey] = item;
    if (item.totalArs !== null) {
      availableList.push(item);
    }
  }

  availableList.sort((a, b) => a.totalArs - b.totalArs);

  const cheapest = availableList[0] || null;
  const second = availableList[1] || null;
  const mostExpensive = availableList.length > 1 ? availableList[availableList.length - 1] : null;

  if (cheapest) {
    cheapest.isCheapest = true;
    for (const item of availableList) {
      item.diffFromCheapestArs = Math.max(0, item.totalArs - cheapest.totalArs);
      item.diffPct =
        cheapest.totalArs > 0
          ? ((item.totalArs - cheapest.totalArs) / cheapest.totalArs) * 100
          : 0;
    }
  }

  const historyLowCalc = game.historyLow?.all
    ? calculateFinalPriceArs(game.historyLow.all, settings)
    : null;

  return {
    game,
    stores: evaluatedStores,
    availableCount: availableList.length,
    cheapestStoreKey: cheapest?.storeKey || null,
    cheapestTotalArs: cheapest?.totalArs ?? null,
    secondStoreKey: second?.storeKey || null,
    savingsVsSecondArs: cheapest && second ? Math.max(0, second.totalArs - cheapest.totalArs) : 0,
    savingsVsMostExpensiveArs:
      cheapest && mostExpensive ? Math.max(0, mostExpensive.totalArs - cheapest.totalArs) : 0,
    historyLowCalc
  };
}

/**
 * Compares all payment presets on the winning store of a compared game.
 * Returns a tip object if another preset saves at least $200 ARS and >= 3%.
 */
export function getBestPaymentTip(comp, rates, currentSettings) {
  if (!comp?.cheapestStoreKey || !currentSettings) return null;
  const winner = comp.stores?.[comp.cheapestStoreKey];
  if (!winner?.deal?.price || !Number.isFinite(winner.totalArs) || winner.totalArs <= 0) {
    return null;
  }

  let best = null;
  for (const presetId of Object.keys(PAYMENT_PRESETS)) {
    if (presetId === currentSettings.presetId) continue;
    const altSettings = getEffectiveSettings(presetId, rates, {
      provinceId: currentSettings.provinceId
    });
    const calc = calculateFinalPriceArs(winner.deal.price, altSettings);
    if (!calc || !Number.isFinite(calc.totalArs) || calc.totalArs < 0) continue;

    const savingsArs = winner.totalArs - calc.totalArs;
    const savingsPct = (savingsArs / winner.totalArs) * 100;
    if (savingsArs >= 200 && savingsPct >= 3) {
      if (!best || calc.totalArs < best.totalArs) {
        best = {
          presetId,
          presetLabel: PAYMENT_PRESETS[presetId].label,
          totalArs: calc.totalArs,
          savingsArs,
          savingsPct
        };
      }
    }
  }

  return best;
}

function formatNumber(n) {
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(n);
}

export function formatARS(amount) {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return (
    '$' +
    new Intl.NumberFormat('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(Math.round(amount))
  );
}

export function formatARSPrecise(amount) {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return (
    '$' +
    new Intl.NumberFormat('es-AR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount)
  );
}

export function formatOriginalPrice(priceObj) {
  if (!priceObj || typeof priceObj.amount !== 'number') return '—';
  const cur = (priceObj.currency || 'USD').toUpperCase();
  if (cur === 'ARS') {
    return `ARS $${new Intl.NumberFormat('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(Math.round(priceObj.amount))}`;
  }
  return `${cur} ${priceObj.amount.toFixed(2)}`;
}
