/**
 * Playwright utilities for scraping JavaScript-rendered pages and
 * sites with anti-bot measures (Cloudflare, etc.)
 *
 * Usage pattern:
 *   const html = await fetchWithFallback(url);
 *   // or directly:
 *   const html = await fetchWithPlaywright(url);
 */

import { chromium, Browser, BrowserContext } from 'playwright';

// ─── Singleton browser management ─────────────────────────────────────────

let _browser: Browser | null = null;

export async function getBrowser(): Promise<Browser> {
  if (!_browser || !_browser.isConnected()) {
    _browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
      ],
    });
  }
  return _browser;
}

/**
 * Alias for getBrowser() — start headless browser and return it.
 * Use closeBrowser() when done to free resources.
 */
export async function launchBrowser(): Promise<Browser> {
  return getBrowser();
}

export async function closeBrowser(): Promise<void> {
  if (_browser) {
    await _browser.close();
    _browser = null;
  }
}

/**
 * Visit a URL with a real Chromium browser and return the fully-rendered HTML.
 * Convenience wrapper around fetchWithPlaywright with sensible defaults.
 */
export async function fetchWithBrowser(url: string): Promise<string> {
  return fetchWithPlaywright(url);
}

// ─── Core fetch with Playwright ────────────────────────────────────────────

export interface PlaywrightFetchOptions {
  /** ms to wait after navigation for JS to render (default 2000) */
  waitMs?: number;
  /** CSS selector to wait for before extracting (optional) */
  waitForSelector?: string;
  /** Timeout for navigation (default 30000) */
  timeout?: number;
  /** Extra HTTP headers */
  headers?: Record<string, string>;
  /** Whether to block images/fonts to speed up loading */
  blockMedia?: boolean;
}

/**
 * Fetch a page using a real Chromium browser.
 * Returns the fully-rendered HTML after JS execution.
 */
export async function fetchWithPlaywright(
  url: string,
  opts: PlaywrightFetchOptions = {},
): Promise<string> {
  const {
    waitMs = 2000,
    waitForSelector,
    timeout = 30_000,
    headers = {},
    blockMedia = true,
  } = opts;

  const browser = await getBrowser();
  const context: BrowserContext = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'en-CA',
    extraHTTPHeaders: {
      'Accept-Language': 'en-CA,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
      ...headers,
    },
  });

  const page = await context.newPage();

  try {
    if (blockMedia) {
      await page.route('**/*.{png,jpg,jpeg,gif,svg,ico,woff,woff2,ttf,mp4,webm}', r => r.abort());
    }

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout });

    // Wait for specific selector if provided
    if (waitForSelector) {
      try {
        await page.waitForSelector(waitForSelector, { timeout: 10_000 });
      } catch {
        // Selector didn't appear — continue anyway with what we have
      }
    }

    // Extra wait for JS rendering
    if (waitMs > 0) {
      try {
        await page.waitForTimeout(waitMs);
      } catch {
        // Page may have been closed/redirected — that's fine
      }
    }

    return await page.content();
  } finally {
    await context.close();
  }
}

// ─── Smart fetch with 403 fallback ────────────────────────────────────────

export interface FetchWithFallbackOptions extends PlaywrightFetchOptions {
  /** Normal fetch headers */
  fetchHeaders?: Record<string, string>;
  /** Fetch timeout (default 20000) */
  fetchTimeout?: number;
}

/**
 * Try plain HTTP fetch first. If it returns 403/429/0, fall back to Playwright.
 * Returns { html, usedPlaywright }
 */
export async function fetchWithFallback(
  url: string,
  opts: FetchWithFallbackOptions = {},
): Promise<{ html: string; usedPlaywright: boolean }> {
  const { fetchHeaders = {}, fetchTimeout = 20_000, ...pwOpts } = opts;

  // Try plain fetch first
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), fetchTimeout);
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-CA,en;q=0.9',
        ...fetchHeaders,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      return { html: await res.text(), usedPlaywright: false };
    }

    // 403, 429, or other blocking status → fall back to Playwright
    if (res.status === 403 || res.status === 429 || res.status === 503) {
      const html = await fetchWithPlaywright(url, pwOpts);
      return { html, usedPlaywright: true };
    }

    throw new Error(`HTTP ${res.status} ${res.statusText}`);
  } catch (err) {
    const msg = (err as Error).message;
    // If it was an abort or non-HTTP error, try Playwright
    if (msg.includes('fetch') || msg.includes('abort') || msg.includes('network')) {
      const html = await fetchWithPlaywright(url, pwOpts);
      return { html, usedPlaywright: true };
    }
    throw err;
  }
}

// ─── WebTrac / ActiveNet helper ────────────────────────────────────────────

export interface WebTracResult {
  name: string;
  location: string;
  date: string;
  fee: string;
  link: string;
}

/**
 * Search WebTrac/ActiveNet for a keyword using Playwright.
 * Handles the JS-rendered search results grid.
 */
export async function searchWebTracWithPlaywright(
  searchUrl: string,
  baseUrl: string,
): Promise<WebTracResult[]> {
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'en-CA',
  });
  const page = await context.newPage();
  const results: WebTracResult[] = [];

  try {
    await page.route('**/*.{png,jpg,jpeg,gif,svg,ico,woff,woff2,ttf}', r => r.abort());
    await page.goto(searchUrl, { waitUntil: 'networkidle', timeout: 30_000 });

    // Wait for results to load
    await page.waitForTimeout(3000);

    // Try to find results in various WebTrac layouts
    const rows = await page.$$('table tr, .result-row, .SearchResultRow, .activity-result, tr.activity-row');

    for (const row of rows) {
      try {
        const cells = await row.$$('td');
        if (cells.length >= 3) {
          const name = await cells[0].innerText().catch(() => '');
          const date = await cells[2].innerText().catch(() => '');
          const location = cells.length > 5 ? await cells[5].innerText().catch(() => '') : '';
          const fee = cells.length > 0 ? await cells[cells.length - 1].innerText().catch(() => '') : '';
          const link = await row.$eval('a', el => (el as unknown as { href: string }).href).catch(() => '');

          if (name && name.trim().length > 3 && !name.toLowerCase().includes('activity name')) {
            results.push({
              name: name.trim(),
              location: location.trim(),
              date: date.trim(),
              fee: fee.trim(),
              link: link || baseUrl,
            });
          }
        } else {
          // Div-based layout
          const name = await row.$eval('.activity-name, .course-name, h3, h4, strong', el => el.textContent?.trim() ?? '').catch(() => '');
          const location = await row.$eval('.location, .facility, [class*="location"]', el => el.textContent?.trim() ?? '').catch(() => '');
          const date = await row.$eval('.date, .schedule, [class*="date"]', el => el.textContent?.trim() ?? '').catch(() => '');
          const fee = await row.$eval('.fee, .price, [class*="fee"]', el => el.textContent?.trim() ?? '').catch(() => '');
          const link = await row.$eval('a', el => (el as unknown as { href: string }).href).catch(() => '');

          if (name && name.trim().length > 3) {
            results.push({ name: name.trim(), location: location.trim(), date: date.trim(), fee: fee.trim(), link: link || baseUrl });
          }
        }
      } catch { /* skip row */ }
    }
  } finally {
    await context.close();
  }

  return results;
}

// ─── ActiveNet portal helper ───────────────────────────────────────────────

export interface ActiveNetResult {
  name: string;
  location: string;
  date: string;
  fee: string;
  link: string;
}

/**
 * Search ActiveNet portal for a keyword using Playwright.
 * ActiveNet is heavily JS-rendered and requires browser execution.
 */
export async function searchActiveNetWithPlaywright(
  baseUrl: string,
  keyword: string,
): Promise<ActiveNetResult[]> {
  const searchUrl = `${baseUrl}/activity/search?searchText=${encodeURIComponent(keyword)}`;
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'en-CA',
  });
  const page = await context.newPage();
  const results: ActiveNetResult[] = [];

  try {
    await page.route('**/*.{png,jpg,jpeg,gif,svg,ico,woff,woff2,ttf}', r => r.abort());
    await page.goto(searchUrl, { waitUntil: 'networkidle', timeout: 35_000 });
    await page.waitForTimeout(4000);

    // ActiveNet-specific selectors
    const selectors = [
      '.activity-result',
      '.an-activity',
      '.search-result-item',
      'tr.activity-row',
      '[class*="ActivityCard"]',
      '[class*="activity-card"]',
      '.course-item',
    ];

    for (const sel of selectors) {
      const items = await page.$$(sel);
      if (items.length === 0) continue;

      for (const item of items) {
        try {
          const name = await item.$eval(
            '.activity-name, .activity-title, h3, h4, [class*="title"], [class*="name"]',
            el => el.textContent?.trim() ?? ''
          ).catch(() => '');
          const location = await item.$eval(
            '.activity-location, .facility-name, .location, [class*="location"], [class*="facility"]',
            el => el.textContent?.trim() ?? ''
          ).catch(() => '');
          const date = await item.$eval(
            '.activity-date, .date-range, .schedule, [class*="date"], [class*="schedule"]',
            el => el.textContent?.trim() ?? ''
          ).catch(() => '');
          const fee = await item.$eval(
            '.activity-fee, .fee, .price, [class*="fee"], [class*="price"]',
            el => el.textContent?.trim() ?? ''
          ).catch(() => '');
          const link = await item.$eval('a', el => (el as unknown as { href: string }).href).catch(() => '');

          if (name && name.length > 3) {
            results.push({ name, location, date, fee, link: link || baseUrl });
          }
        } catch { /* skip */ }
      }

      if (results.length > 0) break; // Found with this selector
    }
  } finally {
    await context.close();
  }

  return results;
}
