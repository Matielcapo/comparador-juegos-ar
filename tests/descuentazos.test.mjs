import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DESCUENTAZO_CANDIDATES,
  computeXboxSavingsVsSteamPct,
  computeSteamRatingRank,
  filterAndSortDescuentazos,
  evaluateXboxVsUsdStores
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
    assert.ok(
      (Number.isInteger(c.steamAppId) && c.steamAppId > 0) || c.epicOnly === true,
      `Missing steamAppId/epicOnly for ${c.title} (${c.xboxBigId})`
    );
    assert.match(c.xboxBigId, /^[9BC][A-Z0-9]{11}$/);
    bigIds.add(c.xboxBigId);
  }
  assert.equal(bigIds.has('9NH2G951XVDP'), false, 'Narrative Adventure package collision must be excluded');
  assert.equal(bigIds.has('9MW3PSWZMPK1'), false, 'Tactical Force unrelated studio collision must be excluded');
});

test('filterAndSortDescuentazos defaults to unified 80%+ pool and supports Steam top_rated ordering keeping all games', () => {
  const games = [
    {
      id: 'g-1rev',
      title: 'Tiny 1-Review Game',
      steamReview: { score: 100, count: 1 },
      stores: {
        steam: { price: { amount: 10, currency: 'USD' } },
        xbox: { price: { amount: 165, currency: 'ARS' } } // 99% cheaper
      }
    },
    {
      id: 'g-stardew',
      title: 'Stardew Valley',
      steamReview: { score: 98, count: 900000 },
      stores: {
        steam: { price: { amount: 10, currency: 'USD' } },
        xbox: { price: { amount: 2475, currency: 'ARS' } } // 85% cheaper (in coupled 80%+ pool)
      }
    },
    {
      id: 'g-norev',
      title: 'Unreviewed Bargain',
      steamReview: null,
      stores: {
        steam: { price: { amount: 10, currency: 'USD' } },
        xbox: { price: { amount: 1000, currency: 'ARS' } } // 93.9% cheaper
      }
    },
    {
      id: 'g-low',
      title: 'Only 50% Cheaper',
      steamReview: { score: 99, count: 50000 },
      stores: {
        steam: { price: { amount: 10, currency: 'USD' } },
        xbox: { price: { amount: 8250, currency: 'ARS' } } // 50% cheaper -> excluded
      }
    }
  ];

  // Unified default couples 80%+ and 90%+ deals (3 games) sorted by discount %
  const byDiscount = filterAndSortDescuentazos(games, { baseUsdToArsRate: 1650 });
  assert.equal(byDiscount.length, 3);
  assert.equal(byDiscount[0].title, 'Tiny 1-Review Game');
  assert.equal(byDiscount[1].title, 'Unreviewed Bargain');
  assert.equal(byDiscount[2].title, 'Stardew Valley');

  // top_rated keeps ALL 3 games, putting high-confidence Stardew Valley #1 and unreviewed last
  const byRated = filterAndSortDescuentazos(games, { baseUsdToArsRate: 1650, sortBy: 'top_rated' });
  assert.equal(byRated.length, 3);
  assert.equal(byRated[0].title, 'Stardew Valley');
  assert.equal(byRated[1].title, 'Tiny 1-Review Game');
  assert.equal(byRated[2].title, 'Unreviewed Bargain');
  assert.ok(computeSteamRatingRank({ score: 98, count: 900000 }) > computeSteamRatingRank({ score: 100, count: 1 }));
  assert.equal(computeSteamRatingRank(null), -1);
});

test('Descuentazos supports Epic Games as reference store and avoids false positives', () => {
  const games = [
    {
      id: 'epic-only',
      title: 'Epic Exclusive',
      stores: {
        steam: null,
        epic: { price: { amount: 14.99, currency: 'USD' } },
        xbox: { price: { amount: 200, currency: 'ARS' } }
      }
    },
    {
      id: 'steam-near-xbox',
      title: 'Steam Close',
      stores: {
        steam: { price: { amount: 1.5, currency: 'USD' } },
        epic: { price: { amount: 30, currency: 'USD' } },
        xbox: { price: { amount: 2100, currency: 'ARS' } }
      }
    },
    {
      id: 'free-epic',
      title: 'Free On Epic',
      stores: {
        steam: { price: { amount: 10, currency: 'USD' } },
        epic: { price: { amount: 0, currency: 'USD' } },
        xbox: { price: { amount: 100, currency: 'ARS' } }
      }
    }
  ];

  const res = filterAndSortDescuentazos(games, { baseUsdToArsRate: 1650 });
  assert.equal(res.length, 1);
  assert.equal(res[0].title, 'Epic Exclusive');
  assert.equal(res[0].xboxRefStore, 'epic');
  assert.equal(evaluateXboxVsUsdStores(games[1].stores, 1650, 80), null);
});
