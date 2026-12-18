import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDisplayCatalogProduct } from '../src/microsoftStore.mjs';
import { classifyDealTier } from '../src/xboxBundleBot.mjs';

test('parseDisplayCatalogProduct extracts BundledSkus, isBundle, and pricePerItem', () => {
  const sampleBundle = {
    ProductId: '9PLCPC32SWLZ',
    ProductKind: 'Game',
    ProductBSchema: 'ProductGame;1',
    LocalizedProperties: [{ ProductTitle: 'METRO Saga Bundle' }],
    DisplaySkuAvailabilities: [
      {
        Sku: {
          Properties: {
            BundledSkus: [
              { BigId: '9P60KL3MHCNH' },
              { BigId: '9NQFNM4489Q0' },
              { BigId: '9NLGV4SHZVZK' },
              { BigId: '9NQ387M27TMV' }
            ]
          }
        },
        Availabilities: [
          {
            Actions: ['Purchase'],
            RemediationRequired: false,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
            OrderManagementData: { Price: { ListPrice: 859, MSRP: 859, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };

  const parsed = parseDisplayCatalogProduct(sampleBundle);
  assert.equal(parsed.isBundle, true);
  assert.equal(parsed.bundledCount, 4);
  assert.equal(parsed.pricePerItem, 214.75);
  assert.equal(parsed.isCosmeticOrAddon, false);
});

test('parseDisplayCatalogProduct flags cosmetic/soundtrack packs as isCosmeticOrAddon', () => {
  const samplePack = {
    ProductId: '9NJNXKX7DZBF',
    ProductKind: 'Durable',
    ProductBSchema: 'ProductAddOn;3',
    LocalizedProperties: [{ ProductTitle: 'Collection - Europa Universalis IV: Ultimate Music Pack' }],
    DisplaySkuAvailabilities: [
      {
        Availabilities: [
          {
            Actions: ['Purchase'],
            RemediationRequired: false,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
            OrderManagementData: { Price: { ListPrice: 284, MSRP: 284, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };

  const parsed = parseDisplayCatalogProduct(samplePack);
  assert.equal(parsed.isCosmeticOrAddon, true);
  assert.equal(parsed.isBundle, false);
});

test('classifyDealTier classifies precio_bug, ganga, and normal bundles accurately', () => {
  assert.equal(
    classifyDealTier({
      isBundle: true,
      isAddon: false,
      price: { amount: 859, currency: 'ARS' },
      pricePerItem: 107.38,
      cut: 0
    }),
    'precio_bug'
  );

  assert.equal(
    classifyDealTier({
      isBundle: false,
      isAddon: false,
      price: { amount: 284, currency: 'ARS' },
      pricePerItem: 284,
      cut: 0
    }),
    'precio_bug'
  );

  assert.equal(
    classifyDealTier({
      isBundle: true,
      isAddon: false,
      price: { amount: 4000, currency: 'ARS' },
      pricePerItem: 1333,
      cut: 0
    }),
    'ganga'
  );

  assert.equal(
    classifyDealTier({
      isBundle: true,
      isAddon: false,
      price: { amount: 45000, currency: 'ARS' },
      pricePerItem: 15000,
      cut: 0
    }),
    'normal'
  );
});
