import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractXboxBigId,
  cleanTitleForCrossSearch,
  isSoundtrackTitle,
  parseDisplayCatalogProduct,
  areStoreOrgsCompatible,
  matchXboxProductToGame,
  findRelatedXboxBundles
} from '../src/microsoftStore.mjs';

test('extractXboxBigId extracts 12-char ProductId from Xbox/MS Store URLs and raw IDs', () => {
  assert.equal(
    extractXboxBigId(
      'https://www.xbox.com/es-AR/games/store/minecraft-dungeons-para-windows-launcher/9nb6bvl3mtg4'
    ),
    '9NB6BVL3MTG4'
  );
  assert.equal(
    extractXboxBigId('https://www.microsoft.com/es-ar/p/stardew-valley/9mwr1nc6vq6l?activetab=pivot:overviewtab'),
    '9MWR1NC6VQ6L'
  );
  assert.equal(extractXboxBigId('9nb6bvl3mtg4'), '9NB6BVL3MTG4');
  assert.equal(extractXboxBigId('Minecraft Dungeons'), null);
});

test('cleanTitleForCrossSearch strips Microsoft PC wrapper suffixes', () => {
  assert.equal(
    cleanTitleForCrossSearch('Minecraft Dungeons para Windows + Launcher'),
    'Minecraft Dungeons'
  );
  assert.equal(
    cleanTitleForCrossSearch('Hollow Knight: Edición Corazón Vacío'),
    'Hollow Knight'
  );
});

test('parseDisplayCatalogProduct extracts PC ARS price, MSRP, Game Pass flag, and GP discount', () => {
  const sample = {
    ProductId: '9NZ12RV7B7R3',
    ProductKind: 'Game',
    ProductBSchema: 'ProductGame;1',
    LocalizedProperties: [
      {
        ProductTitle: 'Minecraft Dungeons: Edición definitiva para Windows',
        Images: [{ ImagePurpose: 'Poster', Uri: '//store-images.s-microsoft.com/image/test.jpg' }]
      }
    ],
    DisplaySkuAvailabilities: [
      {
        Availabilities: [
          {
            Actions: ['Details', 'Purchase'],
            RemediationRequired: false,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
            OrderManagementData: { Price: { ListPrice: 17739, MSRP: 17739, CurrencyCode: 'ARS' } }
          },
          {
            Actions: ['Details', 'Purchase'],
            RemediationRequired: true,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
            OrderManagementData: { Price: { ListPrice: 14191.2, MSRP: 17739, CurrencyCode: 'ARS' } }
          },
          {
            Actions: ['Details', 'Purchase'],
            RemediationRequired: true,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
            OrderManagementData: { Price: { ListPrice: 0, MSRP: 0, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };

  const parsed = parseDisplayCatalogProduct(sample);
  assert.equal(parsed.productId, '9NZ12RV7B7R3');
  assert.equal(parsed.price.amount, 17739);
  assert.equal(parsed.price.currency, 'ARS');
  assert.equal(parsed.inGamePass, true);
  assert.equal(parsed.gamePassDiscountPrice.amount, 14191.2);
  assert.equal(parsed.image, 'https://store-images.s-microsoft.com/image/test.jpg');
});

test('parseDisplayCatalogProduct rejects Xbox console-only products without Windows.Desktop', () => {
  const consoleOnly = {
    ProductId: '9XXXXXXXXXXX',
    ProductKind: 'Game',
    LocalizedProperties: [{ ProductTitle: 'Console Only Game' }],
    DisplaySkuAvailabilities: [
      {
        Availabilities: [
          {
            Actions: ['Purchase'],
            RemediationRequired: false,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Xbox' }] } },
            OrderManagementData: { Price: { ListPrice: 5000, MSRP: 5000, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };
  assert.equal(parseDisplayCatalogProduct(consoleOnly), null);
});

test('matchXboxProductToGame accurately matches base games without confusing sequels or DLCs', () => {
  const catalog = [
    {
      productId: '9PM3J18QM4Q3',
      title: 'Minecraft Dungeons II',
      isAddon: false,
      price: { amount: 34999, currency: 'ARS' }
    },
    {
      productId: '9NZ12RV7B7R3',
      title: 'Minecraft Dungeons: Edición definitiva para Windows',
      isAddon: false,
      price: { amount: 17739, currency: 'ARS' }
    },
    {
      productId: '9NB6BVL3MTG4',
      title: 'Minecraft Dungeons para Windows + Launcher',
      isAddon: false,
      price: { amount: 3999, currency: 'ARS' }
    },
    {
      productId: '9MW9469V91LM',
      title: 'Hollow Knight: Edición Corazón Vacío',
      isAddon: false,
      price: { amount: 1064, currency: 'ARS' }
    },
    {
      productId: '9N116V0599HB',
      title: 'Hollow Knight: Silksong',
      isAddon: false,
      price: { amount: 4499, currency: 'ARS' }
    },
    {
      productId: '9MWR1NC6VQ6L',
      title: 'Stardew Valley',
      isAddon: false,
      price: { amount: 214, currency: 'ARS' }
    }
  ];

  const md = matchXboxProductToGame('Minecraft Dungeons', catalog);
  assert.equal(md?.productId, '9NB6BVL3MTG4');

  const md2 = matchXboxProductToGame('Minecraft Dungeons II', catalog);
  assert.equal(md2?.productId, '9PM3J18QM4Q3');

  const hk = matchXboxProductToGame('Hollow Knight', catalog);
  assert.equal(hk?.productId, '9MW9469V91LM');

  const silksong = matchXboxProductToGame('Hollow Knight: Silksong', catalog);
  assert.equal(silksong?.productId, '9N116V0599HB');

  const stardew = matchXboxProductToGame('Stardew Valley', catalog);
  assert.equal(stardew?.productId, '9MWR1NC6VQ6L');
});

test('findRelatedXboxBundles attaches cheaper bundles, reverse SKU bundles, and franchise sagas without sequel leaks', () => {
  const pool = [
    {
      productId: '9NP2B6V2KPXD',
      title: 'METRO Exodus Gold Edition (Windows)',
      isBundle: true,
      bundledCount: 4,
      bundledIds: ['9PBW29W139S4', '9N790C9FZ74V'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 57.4, currency: 'ARS' },
      pricePerItem: 14.35,
      cut: 85
    },
    {
      productId: '9PLCPC32SWLZ',
      title: 'METRO Saga Bundle',
      isBundle: true,
      bundledCount: 8,
      bundledIds: ['9PBW29W139S4', '9NQ387M27TMV'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 859, currency: 'ARS' },
      pricePerItem: 107.38,
      cut: 0
    },
    {
      productId: 'C2CQP9CDBGBV',
      title: 'Flailing Limbs Bundle',
      isBundle: true,
      bundledCount: 2,
      bundledIds: ['C1N8NK80CLXV', 'BSMZH25V6V46'],
      viaPlayAnywhereBundle: true,
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 249, currency: 'ARS' },
      pricePerItem: 124.5,
      cut: 0
    },
    {
      productId: '9NB8P3NVMZQ2',
      title: 'Co-Op Bundle',
      isBundle: true,
      bundledCount: 4,
      bundledIds: ['9P9XS9D0LBPV', 'BSMZH25V6V46'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 24999, currency: 'ARS' },
      pricePerItem: 6249.75,
      cut: 0
    },
    {
      productId: '9NRS9QBKNQM5',
      title: 'Dead Cells: Return to Castlevania Bundle',
      isBundle: true,
      bundledCount: 2,
      bundledIds: ['9NKVX66J0ZSK', '9PNQ4PVWBFD5'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 449, currency: 'ARS' },
      pricePerItem: 224.5,
      cut: 0
    },
    {
      productId: '9MZV840NDMBM',
      title: 'Minecraft Dungeons II Edición Deluxe',
      isBundle: true,
      bundledCount: 2,
      bundledIds: ['9PM3J18QM4Q3'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 53999.1, currency: 'ARS' },
      pricePerItem: 26999.55,
      cut: 10
    }
  ];

  // Metro Exodus sees Gold Edition ($57.40 cheaper than $168.60) and Saga Bundle ($859)
  const metroBundles = findRelatedXboxBundles('Metro Exodus', '9NSV3QLDVKBG', pool, {
    basePriceArs: 168.6
  });
  assert.equal(metroBundles.length, 2);
  assert.equal(metroBundles[0].productId, '9NP2B6V2KPXD');
  assert.equal(metroBundles[0].isCheaperThanBase, true);
  assert.equal(metroBundles[1].productId, '9PLCPC32SWLZ');

  // Human Fall Flat (BSMZH25V6V46, Play Anywhere) finds Flailing Limbs Bundle ($249) and filters overpriced Co-Op Bundle ($24.999)
  const hffBundles = findRelatedXboxBundles('Human Fall Flat', 'BSMZH25V6V46', pool, {
    basePriceArs: 10999,
    baseIsPlayAnywhere: true
  });
  assert.equal(hffBundles.length, 1);
  assert.equal(hffBundles[0].productId, 'C2CQP9CDBGBV');
  assert.equal(hffBundles[0].isCheaperThanBase, true);
  assert.equal(hffBundles[0].viaPlayAnywhereBundle, true);

  // Dead Cells finds Dead Cells bundle
  const dcBundles = findRelatedXboxBundles('Dead Cells', '9NKVX66J0ZSK', pool, {
    basePriceArs: 359
  });
  assert.equal(dcBundles.length, 1);
  assert.equal(dcBundles[0].productId, '9NRS9QBKNQM5');

  // Minecraft Dungeons must NOT match Minecraft Dungeons II Edición Deluxe
  const mdBundles = findRelatedXboxBundles('Minecraft Dungeons', '9NB6BVL3MTG4', pool, {
    basePriceArs: 3999
  });
  assert.equal(mdBundles.length, 0);
});

test('parseDisplayCatalogProduct extracts RelatedProducts Bundle IDs and Play Anywhere XPA bundle pricing', () => {
  const baseProd = {
    ProductId: 'BSMZH25V6V46',
    ProductKind: 'Game',
    Properties: { Attributes: [{ Name: 'XPA' }] },
    MarketProperties: [
      {
        RelatedProducts: [
          { RelatedProductId: 'C2CQP9CDBGBV', RelationshipType: 'Bundle' },
          { RelatedProductId: '9NB8P3NVMZQ2', RelationshipType: 'Bundle' }
        ]
      }
    ],
    LocalizedProperties: [{ ProductTitle: 'Human Fall Flat' }],
    DisplaySkuAvailabilities: [
      {
        Availabilities: [
          {
            Actions: ['Purchase'],
            RemediationRequired: false,
            Conditions: {
              ClientConditions: {
                AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }, { PlatformName: 'Windows.Xbox' }]
              }
            },
            OrderManagementData: { Price: { ListPrice: 10999, MSRP: 10999, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };
  const parsedBase = parseDisplayCatalogProduct(baseProd);
  assert.equal(parsedBase.isPlayAnywhere, true);
  assert.deepEqual(parsedBase.relatedBundleIds, ['C2CQP9CDBGBV', '9NB8P3NVMZQ2']);

  const xpaBundle = {
    ProductId: 'C2CQP9CDBGBV',
    ProductKind: 'Game',
    LocalizedProperties: [{ ProductTitle: 'Flailing Limbs Bundle' }],
    DisplaySkuAvailabilities: [
      {
        Sku: {
          Properties: {
            BundledSkus: [{ BigId: 'C1N8NK80CLXV' }, { BigId: 'BSMZH25V6V46' }]
          }
        },
        Availabilities: [
          {
            Actions: ['Purchase'],
            RemediationRequired: false,
            Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Xbox' }] } },
            OrderManagementData: { Price: { ListPrice: 249, MSRP: 249, CurrencyCode: 'ARS' } }
          }
        ]
      }
    ]
  };
  assert.equal(parseDisplayCatalogProduct(xpaBundle), null);
  const parsedXpaBundle = parseDisplayCatalogProduct(xpaBundle, null, { allowXboxOnlyBundle: true });
  assert.equal(parsedXpaBundle.viaPlayAnywhereBundle, true);
  assert.equal(parsedXpaBundle.price.amount, 249);
});

test('matchXboxProductToGame rejects knockoff/clone titles and free UWP clones for paid games', () => {
  const clones = [
    {
      productId: '9NBLGGH4VQBR',
      title: 'Geometry Jump - Impossible Dash',
      isAddon: false,
      inGamePass: false,
      isPlayAnywhere: false,
      price: { amount: 0, currency: 'ARS' }
    },
    {
      productId: '9FAKECLONE12',
      title: 'Super Geometry Dash Clone',
      isAddon: false,
      inGamePass: false,
      isPlayAnywhere: false,
      price: { amount: 100, currency: 'ARS' }
    }
  ];

  assert.equal(matchXboxProductToGame('Geometry Dash', clones, { paidElsewhere: true }), null);
  assert.equal(matchXboxProductToGame('Geometry Dash', clones, { paidElsewhere: false }), null);
});

test('findRelatedXboxBundles excludes named DLC bundles like Sams Story / Two Colonels', () => {
  const pool = [
    {
      productId: '9PJQD1BGPGZ5',
      title: 'METRO Exodus - The Two Colonels Enhanced Edition (Windows)',
      isBundle: true,
      bundledCount: 2,
      bundledIds: ['X1', 'X2'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 53.4, currency: 'ARS' },
      pricePerItem: 26.7,
      cut: 0
    },
    {
      productId: '9NP2B6V2KPXD',
      title: 'METRO Exodus Gold Edition (Windows)',
      isBundle: true,
      bundledCount: 4,
      bundledIds: ['X3', 'X4'],
      isCosmeticOrAddon: false,
      isAddon: false,
      price: { amount: 57.4, currency: 'ARS' },
      pricePerItem: 14.35,
      cut: 85
    }
  ];

  const bundles = findRelatedXboxBundles('Metro Exodus', '9NSV3QLDVKBG', pool, {
    basePriceArs: 168.6
  });
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].productId, '9NP2B6V2KPXD');
});

test('isSoundtrackTitle filters soundtracks/OSTs without false positives on Frostpunk/Ghostrunner/Lost', () => {
  assert.equal(isSoundtrackTitle('Hollow Knight - Official Soundtrack'), true);
  assert.equal(isSoundtrackTitle('Cyberpunk 2077 Original Soundtracks'), true);
  assert.equal(isSoundtrackTitle('Celeste OST'), true);
  assert.equal(isSoundtrackTitle('Banda Sonora Oficial'), true);
  assert.equal(isSoundtrackTitle('Frostpunk'), false);
  assert.equal(isSoundtrackTitle('Ghostrunner 2'), false);
  assert.equal(isSoundtrackTitle('Lost Planet'), false);
});

test('areStoreOrgsCompatible matches studio variants and rejects unrelated studios', () => {
  assert.equal(areStoreOrgsCompatible(['Kairosoft'], ['Kairosoft Co.,Ltd']), true);
  assert.equal(areStoreOrgsCompatible(['Team17 Digital Ltd'], ['Team 17']), true);
  assert.equal(areStoreOrgsCompatible(['11 bit studios'], ['11 Bit Studios SA']), true);
  assert.equal(areStoreOrgsCompatible(['SEGA Europe Ltd'], ['SEGA']), true);
  assert.equal(areStoreOrgsCompatible(['Witch Beam', 'Balor Games'], ['Witch Beam', 'Humble Games']), true);
  assert.equal(areStoreOrgsCompatible(['Earth Games'], ['BRUNOARTS Entertainment']), false);
  assert.equal(areStoreOrgsCompatible(['SoteroApps'], ["Fool's Theory", 'River End Games']), false);
  // Missing metadata on either side should not false-reject
  assert.equal(areStoreOrgsCompatible([null, ''], ['Studio MDHR']), true);
  assert.equal(areStoreOrgsCompatible(['Studio MDHR'], []), true);
});

test('matchXboxProductToGame rejects homonymous games when expectedOrgs is incompatible', () => {
  const catalog = [
    {
      productId: '9MW3PSWZMPK1',
      title: 'Tactical Force',
      developerName: 'Earth Games',
      publisherName: 'Earth Games',
      isAddon: false,
      price: { amount: 500, currency: 'ARS' }
    }
  ];

  assert.equal(
    matchXboxProductToGame('Tactical Force', catalog, {
      paidElsewhere: true,
      expectedOrgs: ['BRUNOARTS Entertainment']
    }),
    null
  );
  assert.equal(
    matchXboxProductToGame('Tactical Force', catalog, {
      paidElsewhere: true,
      expectedOrgs: ['Earth Games']
    })?.productId,
    '9MW3PSWZMPK1'
  );
});
