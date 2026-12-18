import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEffectiveSettings,
  calculateFinalPriceArs,
  compareGameStores
} from '../public/taxEngine.js';

const MOCK_RATES = {
  oficial: 1000,
  cripto: 1150,
  arq: 1200,
  tarjeta: 1300
};

test('Dólar Tarjeta CABA applies Oficial + 21% IVA + 2% IIBB (23%) to USD', () => {
  const settings = getEffectiveSettings('dolar_tarjeta', MOCK_RATES, { provinceId: 'caba' });
  assert.equal(settings.usdRate, 1000);
  assert.equal(settings.ivaPct, 21);
  assert.equal(settings.gananciasPct, 0);
  assert.equal(settings.iibbPct, 2);
  assert.equal(settings.effectiveUsdToArs, 1230);

  const calc = calculateFinalPriceArs({ amount: 10, currency: 'USD' }, settings);
  assert.equal(calc.baseArs, 10000);
  assert.equal(calc.ivaArs, 2100);
  assert.equal(calc.iibbArs, 200);
  assert.equal(calc.totalArs, 12300);
});

test('ARS-native prices (Xbox/MS Store) do NOT multiply by USD rate, only apply ARS taxes', () => {
  const settings = getEffectiveSettings('dolar_tarjeta', MOCK_RATES, { provinceId: 'sf' }); // Santa Fe 4.5%
  const calc = calculateFinalPriceArs({ amount: 2000, currency: 'ARS' }, settings);
  assert.equal(calc.originalCurrency, 'ARS');
  assert.equal(calc.baseArs, 2000);
  assert.equal(calc.ivaArs, 420); // 21%
  assert.equal(calc.iibbArs, 90); // 4.5%
  assert.equal(calc.totalArs, 2510);
});

test('Dólar Cripto applies 21% IVA + IIBB to USD and ARS-native purchases', () => {
  const settings = getEffectiveSettings('cripto', MOCK_RATES, { provinceId: 'caba' });
  const usdCalc = calculateFinalPriceArs({ amount: 10, currency: 'USD' }, settings);
  assert.equal(usdCalc.totalArs, 14145); // 11500 * 1.23

  const arsCalc = calculateFinalPriceArs({ amount: 1000, currency: 'ARS' }, settings);
  assert.equal(arsCalc.totalArs, 1230);
});

test('Dólar ARQ uses rates.arq with 0% IVA and 0% IIBB on both USD and ARS', () => {
  const settings = getEffectiveSettings('dolar_arq', MOCK_RATES, { provinceId: 'caba' });
  assert.equal(settings.usdRate, 1200);
  const usdCalc = calculateFinalPriceArs({ amount: 10, currency: 'USD' }, settings);
  assert.equal(usdCalc.totalArs, 12000);

  const arsCalc = calculateFinalPriceArs({ amount: 1000, currency: 'ARS' }, settings);
  assert.equal(arsCalc.totalArs, 1000);
});

test('Manual tax and USD rate overrides take precedence', () => {
  const settings = getEffectiveSettings('dolar_tarjeta', MOCK_RATES, {
    useCustomTaxes: true,
    customUsdRate: 1500,
    customIvaPct: 10,
    customGananciasPct: 5,
    customIibbPct: 0
  });
  const calc = calculateFinalPriceArs({ amount: 2, currency: 'USD' }, settings);
  assert.equal(calc.baseArs, 3000);
  assert.equal(calc.totalTaxesArs, 450);
  assert.equal(calc.totalArs, 3450);
});

test('compareGameStores picks cheapest store across mixed USD and ARS currencies', () => {
  const settings = getEffectiveSettings('dolar_tarjeta', MOCK_RATES, { provinceId: 'caba' });
  const game = {
    id: 'g1',
    title: 'Hollow Knight',
    stores: {
      steam: { price: { amount: 4.99, currency: 'USD' }, cut: 0 },
      epic: { price: { amount: 5.99, currency: 'USD' }, cut: 0 },
      xbox: { price: { amount: 2149, currency: 'ARS' }, cut: 0 }
    }
  };
  const comp = compareGameStores(game, settings);
  assert.equal(comp.cheapestStoreKey, 'xbox');
  assert.equal(comp.secondStoreKey, 'steam');
  assert.equal(comp.availableCount, 3);
  assert.equal(comp.stores.xbox.isCheapest, true);
  assert.equal(comp.stores.steam.isCheapest, false);
  assert.ok(comp.savingsVsSecondArs > 3400);
});
