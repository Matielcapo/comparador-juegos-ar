import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DESCUENTAZO_CANDIDATES,
  computeXboxSavingsVsSteamPct,
  filterAndSortDescuentazos
} from '../src/descuentazos.mjs';

test('computeXboxSavingsVsSteamPct calculates exact percentage discount of Xbox ARS vs Steam USD', () => {
  // Steam USD 10 * 1650 = ARS 16500; Xbox ARS 165 -> 99.0% cheaper
  assert.equal(computeXboxSavingsVsSteamPct(10, 165, 1650), 99);
  // Steam USD 10 * 1650 = ARS 16500; Xbox ARS 1650 -> 90.0% cheaper
  assert.equal(computeXboxSavingsVsSteamPct(10, 1650, 1650), 90);
  // Invalid/zero inputs return 0
  assert.equal(computeXboxSavingsVsSteamPct(0, 100, 1650), 0);
  assert.equal(computeXboxSavingsVsSteamPct(10, 0, 1650), 0);
});

test('filterAndSortDescuentazos keeps only games with both Steam USD and Xbox ARS >= minDiscountPct sorted descending', () => {
  const games = [
    {
      id: 'g-95',
      title: 'Stardew Valley',
      stores: {
        steam: { price: { amount: 2.99, currency: 'USD' } },
        xbox: { price: { amount: 214, currency: 'ARS' } }
      }
    },
    {
      id: 'g-99',
      title: 'Cuphead',
      stores: {
        steam: { price: { amount: 13.99, currency: 'USD' } },
        xbox: { price: { amount: 198.8, currency: 'ARS' } }
      }
    },
    {
      id: 'g-74',
      title: 'Hollow Knight',
      stores: {
        steam: { price: { amount: 2.49, currency: 'USD' } },
        xbox: { price: { amount: 1064, currency: 'ARS' } }
      }
    },
    {
      id: 'g-no-steam',
      title: 'Xbox Only Game',
      stores: {
        steam: null,
        xbox: { price: { amount: 100, currency: 'ARS' } }
      }
    }
  ];

  const top90 = filterAndSortDescuentazos(games, { minDiscountPct: 90, baseUsdToArsRate: 1650 });
  assert.equal(top90.length, 2);
  assert.equal(top90[0].title, 'Cuphead');
  assert.equal(top90[1].title, 'Stardew Valley');
  assert.ok(top90[0].xboxSavingsVsSteamPct >= 99);
  assert.ok(top90[1].xboxSavingsVsSteamPct >= 95);
});

test('DESCUENTAZO_CANDIDATES contains valid Steam AppIDs and 12-char Xbox BigIDs', () => {
  assert.ok(DESCUENTAZO_CANDIDATES.length >= 30);
  for (const c of DESCUENTAZO_CANDIDATES) {
    assert.ok(Number.isInteger(c.steamAppId) && c.steamAppId > 0);
    assert.match(c.xboxBigId, /^[9BC][A-Z0-9]{11}$/);
  }
});

test('descuentazos-candidates-ar.json contains only verified single-game Steam AppID matches without known collisions', () => {
  const fileUrl = new URL('../data/descuentazos-candidates-ar.json', import.meta.url);
  const raw = JSON.parse(fs.readFileSync(fileUrl, 'utf8'));
  assert.ok(Array.isArray(raw.candidates) && raw.candidates.length >= 100);
  const bigIds = new Set();
  for (const c of raw.candidates) {
    assert.ok(Number.isInteger(c.steamAppId) && c.steamAppId > 0, `Missing steamAppId for ${c.title} (${c.xboxBigId})`);
    assert.match(c.xboxBigId, /^[9BC][A-Z0-9]{11}$/);
    bigIds.add(c.xboxBigId);
  }
  assert.equal(bigIds.has('9NH2G951XVDP'), false, 'Narrative Adventure package collision must be excluded');
  assert.equal(bigIds.has('9MW3PSWZMPK1'), false, 'Tactical Force unrelated studio collision must be excluded');
});
