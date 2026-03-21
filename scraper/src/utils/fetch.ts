import { createLogger } from './logger.js';
import { withRetry, sleep } from './rate-limiter.js';

const log = createLogger('fetch');

interface FetchOpts {
  headers?: Record<string, string>;
  timeout?: number;
  retries?: number;
  delay?: number; // delay before request (rate limiting)
}

/**
 * Fetch with retry, timeout, and rate-limit delay support.
 */
export async function safeFetch(url: string, opts: FetchOpts = {}): Promise<string> {
  const { headers = {}, timeout = 30_000, retries = 3, delay = 0 } = opts;

  if (delay > 0) await sleep(delay);

  return withRetry(
    async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);

      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'SeniorCareFinderBC/1.0 (Research Bot)',
            ...headers,
          },
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: ${res.statusText} for ${url}`);
        }

        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    },
    { maxRetries: retries, label: url },
  );
}

/**
 * Fetch JSON with retry.
 */
export async function fetchJson<T = unknown>(url: string, opts: FetchOpts = {}): Promise<T> {
  const text = await safeFetch(url, opts);
  return JSON.parse(text) as T;
}
