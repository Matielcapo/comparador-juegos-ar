import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArNumber, parseFinanzasArgyHtml } from '../src/dolarClient.mjs';

test('parseArNumber handles Argentine comma decimals and dot decimals', () => {
  assert.equal(parseArNumber('1643,94'), 1643.94);
  assert.equal(parseArNumber('1.643,94'), 1643.94);
  assert.equal(parseArNumber('1776.3273'), 1776.3273);
  assert.equal(parseArNumber('1655'), 1655);
  assert.equal(parseArNumber('$ 2.138,50'), 2138.5);
});

test('parseFinanzasArgyHtml decodes Astro island PanelGeneralClient dollar quotes', () => {
  const payload = {
    initialPanelData: [
      0,
      {
        panel: [
          1,
          [
            [0, { titulo: [0, 'Dólar Blue'], venta: [0, '1655'], compra: [0, '1635'], lastUpdate: [0, '2026-12-05T13:37:26.254Z'] }],
            [0, { titulo: [0, 'Dólar Oficial'], venta: [0, '1643,94'], compra: [0, '1590,07'], fecha: [0, '04/12/2026 - 16:09'] }],
            [0, { titulo: [0, 'Dólar Tarjeta'], venta: [0, '2138,50'], compra: [0, '1595,00'] }],
            [0, { titulo: [0, 'Dólar Nexo'], venta: [0, '1776.3273'], compra: [0, '1746.7162'] }],
            [0, { titulo: [0, 'Dólar MEP'], venta: [0, '1660,57'], compra: [0, '1660,57'], fecha: [0, '04/12/2026 - 19:55'] }],
            [0, { titulo: [0, 'Dólar CCL'], venta: [0, '1751,98'], compra: [0, '1751,98'] }],
            [0, { titulo: [0, 'Dólar Mayorista'], venta: [0, '1621,00'], compra: [0, '1612,00'] }]
          ]
        ]
      }
    ]
  };

  const encoded = JSON.stringify(payload).replace(/"/g, '&quot;');
  const html = `<html><body><astro-island props="${encoded}"></astro-island></body></html>`;

  const parsed = parseFinanzasArgyHtml(html);
  assert.equal(parsed.source, 'finanzasargy');
  assert.equal(parsed.sourceLabel, 'Finanzas Argy');
  assert.equal(parsed.rates.oficial, 1643.94);
  assert.equal(parsed.rates.mep, 1660.57);
  assert.equal(parsed.rates.cripto, 1776.3273);
  assert.equal(parsed.rates.tarjeta, 2138.5);
  assert.equal(parsed.rates.blue, 1655);
  assert.equal(parsed.rates.mayorista, 1621);
  assert.equal(parsed.rates.ccl, 1751.98);
});
