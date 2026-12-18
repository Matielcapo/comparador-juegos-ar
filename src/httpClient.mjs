const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PrecioPlayAR/2.0',
  'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8'
};

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

const httpStats = {
  totalRequests: 0,
  retries: 0,
  errors: 0
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000, maxRetries = 1) {
  const mergedHeaders = {
    ...DEFAULT_HEADERS,
    ...(options.headers || {})
  };

  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    httpStats.totalRequests += 1;

    try {
      const response = await fetch(url, {
        ...options,
        headers: mergedHeaders,
        signal: controller.signal
      });
      const text = await response.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }

      if (RETRYABLE_STATUS.has(response.status) && attempt < maxRetries) {
        httpStats.retries += 1;
        clearTimeout(timer);
        await sleep(250 + Math.floor(Math.random() * 200));
        continue;
      }

      return { ok: response.ok, status: response.status, json, text };
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        httpStats.retries += 1;
        clearTimeout(timer);
        await sleep(250 + Math.floor(Math.random() * 200));
        continue;
      }
      httpStats.errors += 1;
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }

  httpStats.errors += 1;
  throw lastError || new Error('HTTP request failed');
}

export function getHttpStats() {
  return { ...httpStats };
}
