// Catálogo de demostración con la misma estructura exacta de /api/itad/compare
// Permite probar la comparación instantánea Steam (USD), Epic (USD) y Xbox PC (ARS)
// con cotización en vivo de DolarApi antes de ingresar una API Key gratuita de IsThereAnyDeal.

export const DEMO_GAMES = [
  {
    id: 'demo-hollow-knight',
    slug: 'hollow-knight',
    title: 'Hollow Knight',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/367520/header.jpg',
    historyLow: { all: { amount: 2.49, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 4.99, currency: 'USD' },
        regular: { amount: 4.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/367520/Hollow_Knight/',
        storeLow: { amount: 2.49, currency: 'USD' }
      },
      epic: {
        shopId: 16,
        shopName: 'Epic Game Store',
        price: { amount: 5.99, currency: 'USD' },
        regular: { amount: 5.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.epicgames.com/es-ES/p/hollow-knight',
        storeLow: { amount: 2.99, currency: 'USD' }
      },
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 2149, currency: 'ARS' },
        regular: { amount: 2149, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/hollow-knight-edicion-corazon-vacio/9MW9469V91LM',
        storeLow: { amount: 1074, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-hades',
    slug: 'hades',
    title: 'Hades',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg',
    historyLow: { all: { amount: 3.19, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 7.99, currency: 'USD' },
        regular: { amount: 7.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1145360/Hades/',
        storeLow: { amount: 3.19, currency: 'USD' }
      },
      epic: {
        shopId: 16,
        shopName: 'Epic Game Store',
        price: { amount: 3.99, currency: 'USD' },
        regular: { amount: 9.99, currency: 'USD' },
        cut: 60,
        voucher: null,
        url: 'https://store.epicgames.com/es-ES/p/hades',
        storeLow: { amount: 3.99, currency: 'USD' }
      },
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 3599, currency: 'ARS' },
        regular: { amount: 3599, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/hades/9P8DL6W0JWC8',
        storeLow: { amount: 1439, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-elden-ring',
    slug: 'elden-ring',
    title: 'ELDEN RING',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1245620/header.jpg',
    historyLow: { all: { amount: 28.79, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 47.99, currency: 'USD' },
        regular: { amount: 47.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1245620/ELDEN_RING/',
        storeLow: { amount: 28.79, currency: 'USD' }
      },
      epic: null,
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 42999, currency: 'ARS' },
        regular: { amount: 42999, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/elden-ring/9P3J32CTXLRZ',
        storeLow: { amount: 25799, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-cyberpunk-2077',
    slug: 'cyberpunk-2077',
    title: 'Cyberpunk 2077',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/header.jpg',
    historyLow: { all: { amount: 17.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 22.49, currency: 'USD' },
        regular: { amount: 44.99, currency: 'USD' },
        cut: 50,
        voucher: null,
        url: 'https://store.steampowered.com/app/1091500/Cyberpunk_2077/',
        storeLow: { amount: 17.99, currency: 'USD' }
      },
      epic: {
        shopId: 16,
        shopName: 'Epic Game Store',
        price: { amount: 20.24, currency: 'USD' },
        regular: { amount: 44.99, currency: 'USD' },
        cut: 55,
        voucher: null,
        url: 'https://store.epicgames.com/es-ES/p/cyberpunk-2077',
        storeLow: { amount: 20.24, currency: 'USD' }
      },
      xbox: null
    }
  },
  {
    id: 'demo-stardew-valley',
    slug: 'stardew-valley',
    title: 'Stardew Valley',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/413150/header.jpg',
    historyLow: { all: { amount: 2.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 4.99, currency: 'USD' },
        regular: { amount: 4.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/413150/Stardew_Valley/',
        storeLow: { amount: 2.99, currency: 'USD' }
      },
      epic: null,
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 1199, currency: 'ARS' },
        regular: { amount: 1199, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/stardew-valley/C3D891Z6TNQM',
        storeLow: { amount: 719, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-baldurs-gate-3',
    slug: 'baldurs-gate-3',
    title: "Baldur's Gate 3",
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1086940/header.jpg',
    historyLow: { all: { amount: 27.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 34.99, currency: 'USD' },
        regular: { amount: 34.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1086940/Baldurs_Gate_3/',
        storeLow: { amount: 27.99, currency: 'USD' }
      },
      epic: null,
      xbox: null
    }
  },
  {
    id: 'demo-rdr2',
    slug: 'red-dead-redemption-2',
    title: 'Red Dead Redemption 2',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1174180/header.jpg',
    historyLow: { all: { amount: 14.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 19.79, currency: 'USD' },
        regular: { amount: 59.99, currency: 'USD' },
        cut: 67,
        voucher: null,
        url: 'https://store.steampowered.com/app/1174180/Red_Dead_Redemption_2/',
        storeLow: { amount: 14.99, currency: 'USD' }
      },
      epic: {
        shopId: 16,
        shopName: 'Epic Game Store',
        price: { amount: 17.99, currency: 'USD' },
        regular: { amount: 59.99, currency: 'USD' },
        cut: 70,
        voucher: null,
        url: 'https://store.epicgames.com/es-ES/p/red-dead-redemption-2',
        storeLow: { amount: 17.99, currency: 'USD' }
      },
      xbox: null
    }
  },
  {
    id: 'demo-forza-horizon-5',
    slug: 'forza-horizon-5',
    title: 'Forza Horizon 5',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1551360/header.jpg',
    historyLow: { all: { amount: 16.49, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 32.99, currency: 'USD' },
        regular: { amount: 32.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1551360/Forza_Horizon_5/',
        storeLow: { amount: 16.49, currency: 'USD' }
      },
      epic: null,
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 19999, currency: 'ARS' },
        regular: { amount: 39999, currency: 'ARS' },
        cut: 50,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/forza-horizon-5-edicion-estandar/9NKX70BBCDRN',
        storeLow: { amount: 19999, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-palworld',
    slug: 'palworld',
    title: 'Palworld',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1623730/header.jpg',
    historyLow: { all: { amount: 11.24, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 14.99, currency: 'USD' },
        regular: { amount: 14.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1623730/Palworld/',
        storeLow: { amount: 11.24, currency: 'USD' }
      },
      epic: null,
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 4299, currency: 'ARS' },
        regular: { amount: 4299, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/palworld-game-preview/9NKV34X9P3V4',
        storeLow: { amount: 3224, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-celeste',
    slug: 'celeste',
    title: 'Celeste',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/504230/header.jpg',
    historyLow: { all: { amount: 1.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 10.49, currency: 'USD' },
        regular: { amount: 10.49, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/504230/Celeste/',
        storeLow: { amount: 1.99, currency: 'USD' }
      },
      epic: {
        shopId: 16,
        shopName: 'Epic Game Store',
        price: { amount: 6.99, currency: 'USD' },
        regular: { amount: 6.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.epicgames.com/es-ES/p/celeste',
        storeLow: { amount: 1.74, currency: 'USD' }
      },
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 289, currency: 'ARS' },
        regular: { amount: 289, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/celeste/BWMQL2TJRK5N',
        storeLow: { amount: 72, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-lies-of-p',
    slug: 'lies-of-p',
    title: 'Lies of P',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1627720/header.jpg',
    historyLow: { all: { amount: 19.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 39.99, currency: 'USD' },
        regular: { amount: 39.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1627720/Lies_of_P/',
        storeLow: { amount: 19.99, currency: 'USD' }
      },
      epic: null,
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 24999, currency: 'ARS' },
        regular: { amount: 24999, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/games/store/lies-of-p/9PCM4V50P03L',
        storeLow: { amount: 14999, currency: 'ARS' }
      }
    }
  },
  {
    id: 'demo-silksong',
    slug: 'hollow-knight-silksong',
    title: 'Hollow Knight: Silksong',
    type: 'game',
    image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1030300/header.jpg',
    historyLow: { all: { amount: 6.99, currency: 'USD' } },
    stores: {
      steam: {
        shopId: 61,
        shopName: 'Steam',
        price: { amount: 6.99, currency: 'USD' },
        regular: { amount: 6.99, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.steampowered.com/app/1030300/Hollow_Knight_Silksong/',
        storeLow: { amount: 6.99, currency: 'USD' }
      },
      epic: {
        shopId: 16,
        shopName: 'Epic Game Store',
        price: { amount: 7.49, currency: 'USD' },
        regular: { amount: 7.49, currency: 'USD' },
        cut: 0,
        voucher: null,
        url: 'https://store.epicgames.com/',
        storeLow: { amount: 7.49, currency: 'USD' }
      },
      xbox: {
        shopId: 48,
        shopName: 'Microsoft Store',
        price: { amount: 4499, currency: 'ARS' },
        regular: { amount: 4499, currency: 'ARS' },
        cut: 0,
        voucher: null,
        url: 'https://www.xbox.com/es-AR/',
        storeLow: { amount: 4499, currency: 'ARS' }
      }
    }
  }
];
