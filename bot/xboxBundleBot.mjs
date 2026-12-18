import { DEFAULT_BUNDLE_SEEDS, scanXboxBundlesAr } from '../src/xboxBundleBot.mjs';

function parseArgs(argv) {
  const opts = {
    maxArs: Infinity,
    onlyBundles: false,
    pages: 2,
    seeds: null,
    json: false
  };

  for (const arg of argv) {
    if (arg === '--only-bundles') {
      opts.onlyBundles = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg.startsWith('--max-ars=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val > 0) opts.maxArs = val;
    } else if (arg.startsWith('--pages=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 1) opts.pages = val;
    } else if (arg.startsWith('--query=')) {
      const val = arg.slice('--query='.length);
      const custom = val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (custom.length > 0) {
        opts.seeds = [...new Set([...custom, ...DEFAULT_BUNDLE_SEEDS])];
      }
    }
  }

  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.json) {
    console.log('🤖 Escaneando bundles de Xbox PC Argentina...');
  }

  const snapshot = await scanXboxBundlesAr({
    seeds: opts.seeds || DEFAULT_BUNDLE_SEEDS,
    pagesPerSeed: opts.pages
  });

  let items = snapshot.items;
  if (opts.onlyBundles) {
    items = items.filter((i) => i.isBundle);
  }
  if (Number.isFinite(opts.maxArs)) {
    items = items.filter((i) => i.price.amount <= opts.maxArs);
  }

  if (opts.json) {
    console.log(JSON.stringify({ ...snapshot, items }, null, 2));
    return;
  }

  console.log(
    `\n✅ Escaneo completo en ${(snapshot.durationMs / 1000).toFixed(1)}s | ` +
      `Candidatos: ${snapshot.totalScanned} | Con precio PC AR: ${snapshot.totalFound} | ` +
      `Bundles reales (2+ ítems): ${snapshot.trueBundlesCount} | Precio Bug/Ganga: ${snapshot.precioBugCount}\n`
  );

  const preview = items.slice(0, 25).map((item) => ({
    Tier: item.dealTier === 'precio_bug' ? 'PRECIO BUG' : item.dealTier === 'ganga' ? 'GANGA' : 'Normal',
    Items: item.isBundle ? `${item.bundledCount} ítems` : '1 juego',
    'Base ARS': `$${Math.round(item.price.amount)}`,
    'Est. CABA (+23%)': `$${Math.round(item.price.amount * 1.23)}`,
    Dcto: item.cut > 0 ? `-${item.cut}%` : '—',
    GamePass: item.inGamePass ? 'Sí' : 'No',
    Titulo: item.title.slice(0, 48),
    URL: item.url
  }));

  if (preview.length === 0) {
    console.log('No hubo resultados con esos filtros.');
  } else {
    console.table(preview);
  }
}

main().catch((err) => {
  console.error('❌ Error en el bot de bundles:', err);
  process.exit(1);
});
