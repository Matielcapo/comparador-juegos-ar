import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeGameTitle,
  matchXboxProductToGame
} from '../src/microsoftStore.mjs';
import { extractEpicSlug } from '../src/epicStore.mjs';
import {
  isRedisConfigured,
  redisGetJson,
  redisRateLimitCheck
} from '../src/redisStore.mjs';

test('normalizeGameTitle normalizes Roman numerals and PC/Standard wrappers', () => {
  assert.equal(normalizeGameTitle('Hades II'), normalizeGameTitle('Hades 2'));
  assert.equal(
    normalizeGameTitle('Forza Horizon 5 Edición Estándar para PC'),
    normalizeGameTitle('Forza Horizon 5')
  );
  assert.equal(
    normalizeGameTitle('Minecraft: Base Game (Windows 11 Edition)'),
    normalizeGameTitle('Minecraft')
  );
});

test('matchXboxProductToGame matches Roman numerals, PC wrappers, and leading article without sequel leaks', () => {
  const catalog = [
    {
      productId: '9WITCHER3001',
      title: 'Witcher 3 para PC',
      price: { amount: 2500, currency: 'ARS' },
      isAddon: false
    },
    {
      productId: '9HADES000002',
      title: 'Hades 2 (PC Version)',
      price: { amount: 4500, currency: 'ARS' },
      isAddon: false
    }
  ];

  const m1 = matchXboxProductToGame('The Witcher III', catalog);
  assert.equal(m1?.productId, '9WITCHER3001');

  const m2 = matchXboxProductToGame('Hades II', catalog);
  assert.equal(m2?.productId, '9HADES000002');

  // Sequel guard must prevent matching Hades 1 to Hades 2
  const m3 = matchXboxProductToGame('Hades', catalog);
  assert.equal(m3, null);
});

test('extractEpicSlug parses Epic Games Store product URLs and strips offer hashes', () => {
  assert.equal(
    extractEpicSlug('https://store.epicgames.com/es-ES/p/cyberpunk-2077'),
    'cyberpunk-2077'
  );
  assert.equal(
    extractEpicSlug('https://store.epicgames.com/p/alan-wake-2--a1b2c3d4'),
    'alan-wake-2'
  );
  assert.equal(
    extractEpicSlug('https://www.epicgames.com/store/en-US/p/hades'),
    'hades'
  );
  assert.equal(
    extractEpicSlug('https://store.steampowered.com/app/367520/Hollow_Knight/'),
    null
  );
});

test('redisStore falls back gracefully when Upstash Redis env vars are not configured', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevKvUrl = process.env.KV_REST_API_URL;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.KV_REST_API_URL;

  try {
    assert.equal(isRedisConfigured(), false);
    assert.equal(await redisGetJson('test-key'), undefined);
    assert.equal(await redisRateLimitCheck('test-ip', 20, 60), null);
  } finally {
    if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevKvUrl !== undefined) process.env.KV_REST_API_URL = prevKvUrl;
  }
});
