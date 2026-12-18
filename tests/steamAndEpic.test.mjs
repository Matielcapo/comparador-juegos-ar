import test from 'node:test';
import assert from 'node:assert/strict';

import { extractSteamAppId, formatSteamReviewTier } from '../src/steamStore.mjs';
import { parseEpicFreeGames } from '../src/epicStore.mjs';
import {
  getEffectiveSettings,
  compareGameStores,
  getBestPaymentTip
} from '../public/taxEngine.js';

test('extractSteamAppId parses standard Steam store URLs and s.team shortlinks', () => {
  assert.equal(
    extractSteamAppId('https://store.steampowered.com/app/367520/Hollow_Knight/'),
    367520
  );
  assert.equal(extractSteamAppId('https://s.team/a/1091500'), 1091500);
  assert.equal(extractSteamAppId('Hollow Knight'), null);
  assert.equal(extractSteamAppId('https://www.xbox.com/es-AR/games/store/x/9NBLGGH4VQBR'), null);
});

test('formatSteamReviewTier maps score & count to official Spanish tiers', () => {
  const overwhelming = formatSteamReviewTier(96, 489363);
  assert.equal(overwhelming.label, 'Extremadamente positivas');
  assert.equal(overwhelming.tone, 'positive');
  assert.equal(overwhelming.score, 96);

  const veryPos = formatSteamReviewTier(88, 1200);
  assert.equal(veryPos.label, 'Muy positivas');
  assert.equal(veryPos.tone, 'positive');

  const mixed = formatSteamReviewTier(55, 300);
  assert.equal(mixed.label, 'Variadas');
  assert.equal(mixed.tone, 'mixed');

  const neg = formatSteamReviewTier(18, 400);
  assert.equal(neg.label, 'Muy negativas');
  assert.equal(neg.tone, 'negative');

  assert.equal(formatSteamReviewTier(90, 0), null);
});

test('parseEpicFreeGames separates current free games and upcoming games', () => {
  const now = new Date('2026-12-06T12:00:00Z').getTime();
  const payload = {
    data: {
      Catalog: {
        searchStore: {
          elements: [
            {
              id: 'game-now',
              title: 'Strange Antiquities',
              productSlug: 'strange-antiquities',
              price: { totalPrice: { discountPrice: 0, originalPrice: 1999 } },
              keyImages: [{ type: 'OfferImageWide', url: 'https://cdn.example/wide.jpg' }],
              promotions: {
                promotionalOffers: [
                  {
                    promotionalOffers: [
                      {
                        startDate: '2026-12-03T16:00:00Z',
                        endDate: '2026-12-10T16:00:00Z',
                        discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 }
                      }
                    ]
                  }
                ],
                upcomingPromotionalOffers: []
              }
            },
            {
              id: 'game-next',
              title: 'Mystery Game 1',
              urlSlug: 'mystery-game-1',
              price: { totalPrice: { discountPrice: 1000, originalPrice: 1000 } },
              keyImages: [],
              promotions: {
                promotionalOffers: [],
                upcomingPromotionalOffers: [
                  {
                    promotionalOffers: [
                      {
                        startDate: '2026-12-10T16:00:00Z',
                        endDate: '2026-12-17T16:00:00Z',
                        discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 }
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    }
  };

  const parsed = parseEpicFreeGames(payload, now);
  assert.equal(parsed.current.length, 1);
  assert.equal(parsed.current[0].title, 'Strange Antiquities');
  assert.equal(
    parsed.current[0].url,
    'https://store.epicgames.com/es-ES/p/strange-antiquities'
  );
  assert.equal(parsed.upcoming.length, 1);
  assert.equal(parsed.upcoming[0].title, 'Mystery Game 1');
});

test('getBestPaymentTip recommends Dólar ARQ when user is on Dólar Tarjeta and savings >= $200 & >= 3%', () => {
  const rates = { oficial: 1644, cripto: 1776, arq: 1770 };
  const game = {
    id: 'hk',
    title: 'Hollow Knight',
    stores: {
      steam: { price: { amount: 4.99, currency: 'USD' }, cut: 0 },
      epic: null,
      xbox: null
    }
  };

  const tarjetaSettings = getEffectiveSettings('dolar_tarjeta', rates, { provinceId: 'caba' });
  const compTarjeta = compareGameStores(game, tarjetaSettings);
  const tip = getBestPaymentTip(compTarjeta, rates, tarjetaSettings);

  assert.ok(tip, 'Should return a payment tip');
  assert.equal(tip.presetId, 'dolar_arq');
  assert.ok(tip.savingsArs > 1000);

  // When already on Dólar ARQ, no tip should be returned
  const arqSettings = getEffectiveSettings('dolar_arq', rates, { provinceId: 'caba' });
  const compArq = compareGameStores(game, arqSettings);
  const noTip = getBestPaymentTip(compArq, rates, arqSettings);
  assert.equal(noTip, null);
});

import { createRateLimiter } from '../src/rateLimit.mjs';
import { parseDisplayCatalogProduct } from '../src/microsoftStore.mjs';

test('createRateLimiter allows 20 requests per minute and blocks the 21st until window expires', () => {
  const limiter = createRateLimiter({ maxRequests: 20, windowMs: 60_000 });
  const start = 1_000_000;

  for (let i = 0; i < 20; i++) {
    const res = limiter.check('1.2.3.4', start + i * 100);
    assert.equal(res.allowed, true);
    assert.equal(res.remaining, 19 - i);
  }

  const blocked = limiter.check('1.2.3.4', start + 2500);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 57);

  // Different IP is unaffected
  assert.equal(limiter.check('5.6.7.8', start + 2500).allowed, true);

  // After 60 seconds, first slot frees up
  assert.equal(limiter.check('1.2.3.4', start + 60_001).allowed, true);
});

test('parseDisplayCatalogProduct extracts Xbox AllTime review rating and count', () => {
  const raw = {
    ProductId: '9NBLGGH537BL',
    ProductKind: 'Game',
    LocalizedProperties: [{ ProductTitle: 'Minecraft' }],
    MarketProperties: [
      {
        UsageData: [
          { AggregateTimeSpan: '7Days', AverageRating: 5, RatingCount: 3 },
          { AggregateTimeSpan: 'AllTime', AverageRating: 4.8, RatingCount: 4130191 }
        ]
      }
    ],
    DisplaySkuAvailabilities: [
      {
        Sku: { Properties: {} },
        Availabilities: [
          {
            Actions: ['Purchase'],
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
            OrderManagementData: { Price: { ListPrice: 5000, MSRP: 5000, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };

  const parsed = parseDisplayCatalogProduct(raw);
  assert.ok(parsed?.review);
  assert.equal(parsed.review.rating, 4.8);
  assert.equal(parsed.review.count, 4130191);
  assert.equal(parsed.review.tone, 'positive');
});
