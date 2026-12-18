# PrecioPlay AR

Comparador instantáneo de precios de juegos de PC en **Steam**, **Epic Games Store** y **Xbox (Microsoft Store AR)** en **pesos argentinos (ARS)** con cotizaciones en vivo e impuestos actualizados.

Demo en vivo: **https://precioplay.vercel.app**

## Características

- **Comparación en vivo entre Steam, Epic Games y Xbox AR:** combina IsThereAnyDeal API (`country=AR`) con consultas directas al catálogo de Microsoft Store Argentina (incluyendo bundles y Play Anywhere).
- **Cotizaciones reales e impuestos argentinos:** toma el Dólar Oficial, Cripto y Dólar ARQ en tiempo real y calcula el precio final en ARS según tu medio de pago y provincia (IIBB):
  - **Dólar Tarjeta** (`Oficial + 21% IVA + IIBB`)
  - **Dólar Cripto** (`Cripto + 21% IVA + IIBB`)
  - **Dólar ARQ** (`0% IVA / 0% IIBB`)
- **Pesificador Gamer:** simulador rápido para convertir cualquier monto en USD o ARS entre los 3 medios de pago.
- **Pegar links directos:** soporta links de **Steam**, **Epic Games Store** y **Xbox / Microsoft Store**, además de autocompletado instantáneo y URLs compartibles (`?q=...`).
- **Reseñas de Steam y Xbox:** calificaciones reales al lado de cada tienda y aviso automático cuando otro medio de pago te ahorra plata.
- **Guardados + Wishlist pública de Steam + Gratis en Epic:** favoritos locales en el navegador con actualización de precios en lote, importador de wishlist pública de Steam y barra de juegos gratis semanales de Epic Games.

## Cómo ejecutar localmente

Requiere **Node.js 20+** (cero dependencias npm).

1. Copiá `.env.example` a `.env` y colocá tu clave gratuita de IsThereAnyDeal (`https://isthereanydeal.com/apps/my/`):
   ```env
   ITAD_API_KEY=tu_clave_aca
   PORT=3456
   ```
2. Iniciá el servidor:
   ```bash
   npm start
   ```
3. Abrí `http://localhost:3456`.

## Tests

```bash
npm test
```
