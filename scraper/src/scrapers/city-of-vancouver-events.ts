/**
 * City of Vancouver Events Calendar Scraper
 *
 * Sources:
 * 1. Vancouver Open Data API (Socrata) — events dataset
 * 2. vancouver.ca pages with JSON-LD — may return 403 (server blocks bots)
 * 3. vancouver.ca RSS feeds
 * 4. Metro Vancouver / HelloBC events
 *
 * ⚠️  KNOWN LIMITATION: vancouver.ca returns HTTP 403 for all programmatic
 * requests (Cloudflare WAF). The Open Data portal datasets for "events" are
 * not yet published. To bypass, use Playwright with a real browser.
 *
 * Workaround options:
 * 1. Use Playwright: playwright.chromium.launch() → navigate → extract
 * 2. Wait for Vancouver Open Data to publish an events dataset
 * 3. Use the ActiveNet API (recreg.vancouver.ca) for recreation activities
 *    (handled by vancouver-parks-board.ts)
 *
 * Focuses on community events, free activities, festivals, and seniors programs.
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import * as cheerio from 'cheerio';
import {
  fetchText, fetchJson, sleep, stripHtml, cityToRegion,
  inferCategory, isSeniorRelevant,
  upsertVenue, upsertActivity,
  ScraperStats, emptyStats,
} from './activity-helpers.js';
import { fetchWithFallback, closeBrowser } from './playwright-utils.js';

const prisma = new PrismaClient();
const SOURCE_NAME = 'City of Vancouver';
const LOG_PREFIX = '[cov]';

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const C = level === 'ok' ? '\x1b[32m' : level === 'warn' ? '\x1b[33m' : level === 'err' ? '\x1b[31m' : '\x1b[36m';
  console.log(`\x1b[90m${ts}\x1b[0m ${C}${LOG_PREFIX}\x1b[0m ${msg}`);
}

// ─── JSON-LD event extraction ──────────────────────────────────────────────

function extractJsonLdEvents(html: string): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = [];
  const matches = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];

  for (const block of matches) {
    try {
      const json = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
      if (!json) continue;
      const data: unknown = JSON.parse(json);
      const items: unknown[] = Array.isArray(data) ? data : [data];

      for (const item of items) {
        const obj = item as Record<string, unknown>;
        if (obj['@type'] === 'Event') events.push(obj);
        // ItemList containing Events
        if (obj['@type'] === 'ItemList') {
          const listItems = (obj.itemListElement as unknown[]) || [];
          for (const li of listItems) {
            const liObj = li as Record<string, unknown>;
            if (liObj['@type'] === 'Event') events.push(liObj);
            const inner = liObj.item as Record<string, unknown>;
            if (inner?.['@type'] === 'Event') events.push(inner);
          }
        }
      }
    } catch { /* skip */ }
  }
  return events;
}

async function processJsonLdEvents(
  events: Record<string, unknown>[],
  pageUrl: string,
  stats: ScraperStats,
): Promise<void> {
  for (const evt of events) {
    try {
      const title = stripHtml(String(evt.name || ''));
      const desc = stripHtml(String(evt.description || ''));
      const evtUrl = String(evt.url || pageUrl);

      if (!title || title.length < 3) continue;
      if (!isSeniorRelevant(title, desc)) continue;

      const startDate = evt.startDate ? new Date(String(evt.startDate)) : null;
      const endDate = evt.endDate ? new Date(String(evt.endDate)) : undefined;
      if (!startDate || isNaN(startDate.getTime())) continue;

      const loc = evt.location as Record<string, unknown> | undefined;
      let venueId: string | undefined;
      if (loc) {
        const locName = String(loc.name || 'City of Vancouver');
        const addr = loc.address as Record<string, string> | string | undefined;
        const addrStr = typeof addr === 'string' ? addr :
          addr ? [addr.streetAddress, addr.addressLocality || 'Vancouver', 'BC', addr.postalCode].filter(Boolean).join(', ') :
          locName;
        const city = typeof addr === 'object' && addr ? addr.addressLocality || 'Vancouver' : 'Vancouver';

        venueId = await upsertVenue({
          name: locName,
          address: addrStr,
          region: cityToRegion(city),
          website: String(loc.url || ''),
        }, prisma);
      }

      const offers = evt.offers as Record<string, unknown> | undefined;
      const isFree = !offers || offers.price === '0' || offers.price === 0 ||
        String(offers.price || '').toLowerCase() === 'free' || !offers.price;

      const result = await upsertActivity({
        title,
        description: desc,
        startTime: startDate,
        endTime: endDate,
        venueId,
        category: inferCategory(title, desc),
        languages: ['English'],
        isFree,
        price: isFree ? undefined : Number(offers?.price) || undefined,
        registrationType: offers?.url ? RegistrationType.ONLINE : RegistrationType.NOT_REQUIRED,
        registrationUrl: String(offers?.url || ''),
        sourceUrl: evtUrl,
        sourceName: SOURCE_NAME,
        source: DataSource.GOVERNMENT_PROGRAM,
        isAppropriateForSeniors: true,
      }, prisma);

      if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
      else if (result === 'updated') { stats.updated++; stats.saved++; }
      else stats.skipped++;
    } catch (err) {
      stats.errors++;
      log('warn', `  Event error: ${(err as Error).message}`);
    }
  }
}

// ─── vancouver.ca event listing pages ─────────────────────────────────────

async function scrapeVancouverCa(stats: ScraperStats): Promise<void> {
  const pages = [
    'https://vancouver.ca/news-calendar/events.aspx',
    'https://vancouver.ca/parks-recreation-culture/seniors-activities.aspx',
    'https://vancouver.ca/home-property-development/neighbourhood-houses.aspx',
    'https://vancouver.ca/people-programs/seniors-services.aspx',
    'https://vancouver.ca/parks-recreation-culture/recreation-programs.aspx',
  ];

  for (const url of pages) {
    log('info', `  Fetching: ${url}`);
    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 3000,
        waitForSelector: 'script[type="application/ld+json"], article.event, .event-item, .listing-item',
        fetchTimeout: 25_000,
      });
      if (usedPlaywright) log('info', `    → used Playwright (403 bypassed)`);
      const $ = cheerio.load(html);

      // Extract JSON-LD
      const ldEvents = extractJsonLdEvents(html);
      if (ldEvents.length > 0) {
        log('info', `  Found ${ldEvents.length} JSON-LD events`);
        await processJsonLdEvents(ldEvents, url, stats);
      }

      // Extract events from HTML listing patterns
      const eventItems: Array<{title: string; href: string; date: string; desc: string}> = [];

      // Common City of Vancouver event list patterns
      $('article.event, .event-item, .listing-item, .cal-item, li.event').each((_, el) => {
        const title = $(el).find('h2, h3, h4, .event-title, .title, a').first().text().trim();
        const href = $(el).find('a').first().attr('href') || url;
        const date = $(el).find('.date, time, .event-date, [datetime]').first().text().trim() ||
                     $(el).find('[datetime]').first().attr('datetime') || '';
        const desc = $(el).find('.description, .summary, p').first().text().trim();

        if (title && title.length > 3) {
          eventItems.push({ title: stripHtml(title), href: href.startsWith('http') ? href : `https://vancouver.ca${href}`, date, desc });
        }
      });

      // Generic content links (fallback)
      if (eventItems.length === 0) {
        $('main a[href*="event"], main a[href*="program"], main a[href*="activity"], .content-area a').each((_, el) => {
          const title = $(el).text().trim();
          const href = $(el).attr('href') || '';
          if (title && title.length > 5 && title.length < 100 && !title.toLowerCase().includes('more info') && !title.toLowerCase().includes('click here')) {
            const fullHref = href.startsWith('http') ? href : `https://vancouver.ca${href}`;
            eventItems.push({ title: stripHtml(title), href: fullHref, date: '', desc: '' });
          }
        });
      }

      log('info', `  Found ${eventItems.length} event items on page`);

      for (const item of eventItems) {
        if (!isSeniorRelevant(item.title, item.desc)) continue;

        try {
          const startDate = item.date ? new Date(item.date) : new Date();
          const validDate = !isNaN(startDate.getTime()) ? startDate : new Date();

          const venueId = await upsertVenue({
            name: SOURCE_NAME,
            address: 'Vancouver, BC',
            region: Region.VANCOUVER,
            website: 'https://vancouver.ca',
          }, prisma);

          const result = await upsertActivity({
            title: item.title,
            description: item.desc || undefined,
            startTime: validDate,
            venueId,
            category: inferCategory(item.title, item.desc),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.NOT_REQUIRED,
            registrationUrl: item.href,
            sourceUrl: item.href,
            sourceName: SOURCE_NAME,
            source: DataSource.GOVERNMENT_PROGRAM,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${item.title}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
          log('warn', `  Item error: ${item.title} — ${(err as Error).message}`);
        }
      }

      await sleep(2500);
    } catch (err) {
      log('warn', `  Failed ${url}: ${(err as Error).message}`);
      stats.errors++;
    }
  }
}

// ─── Vancouver RSS feeds ───────────────────────────────────────────────────

async function scrapeVancouverRss(stats: ScraperStats): Promise<void> {
  const feeds = [
    'https://feeds.vancouver.ca/events',
    'https://vancouver.ca/rss/events.aspx',
    'https://feeds.vancouver.ca/news',
  ];

  for (const url of feeds) {
    log('info', `  Trying RSS: ${url}`);
    try {
      const xml = await fetchText(url, { timeout: 15_000 });
      const $ = cheerio.load(xml, { xmlMode: true });

      const items: Array<{title: string; link: string; date: string; desc: string}> = [];
      $('item').each((_, el) => {
        const title = $(el).find('title').text().trim();
        const link = $(el).find('link').text().trim() || $(el).find('guid').text().trim();
        const date = $(el).find('pubDate').text().trim() || $(el).find('dc\\:date').text().trim();
        const desc = $(el).find('description').text().trim();
        if (title && link) items.push({ title, link, date, desc: stripHtml(desc) });
      });

      log('info', `  RSS ${url}: ${items.length} items`);

      for (const item of items) {
        if (!isSeniorRelevant(item.title, item.desc)) continue;

        try {
          const startDate = item.date ? new Date(item.date) : new Date();
          const validDate = !isNaN(startDate.getTime()) ? startDate : new Date();

          const venueId = await upsertVenue({
            name: SOURCE_NAME,
            address: 'Vancouver, BC',
            region: Region.VANCOUVER,
            website: 'https://vancouver.ca',
          }, prisma);

          const result = await upsertActivity({
            title: item.title,
            description: item.desc || undefined,
            startTime: validDate,
            venueId,
            category: inferCategory(item.title, item.desc),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.NOT_REQUIRED,
            registrationUrl: item.link,
            sourceUrl: item.link,
            sourceName: SOURCE_NAME,
            source: DataSource.GOVERNMENT_PROGRAM,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${item.title}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
        }
      }
      await sleep(2000);
    } catch (err) {
      log('warn', `  RSS failed ${url}: ${(err as Error).message}`);
    }
  }
}

// ─── Vancouver Open Data API ───────────────────────────────────────────────
// Socrata/Open Data portal — no auth required

interface VancouverOpenDataEvent {
  event_name?: string;
  event_description?: string;
  start_date?: string;
  end_date?: string;
  location?: string;
  address?: string;
  website?: string;
  is_free?: string | boolean;
  event_type?: string;
  category?: string;
  [key: string]: unknown;
}

async function scrapeVancouverOpenData(stats: ScraperStats): Promise<void> {
  // Vancouver's Socrata open data API for events
  const openDataUrls = [
    'https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/community-events/records?limit=100&offset=0',
    'https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/events-calendar/records?limit=100&offset=0',
    // Try Socrata format too
    'https://opendata.vancouver.ca/resource/4zxk-3q49.json?$limit=100',
  ];

  for (const url of openDataUrls) {
    log('info', `  Vancouver Open Data: ${url}`);
    try {
      const data = await fetchJson<{ results?: VancouverOpenDataEvent[]; total_count?: number } | VancouverOpenDataEvent[]>(
        url, { timeout: 20_000 }
      );

      const records: VancouverOpenDataEvent[] = Array.isArray(data)
        ? data
        : (data as { results?: VancouverOpenDataEvent[] }).results || [];

      log('info', `  Open Data returned ${records.length} records`);

      for (const record of records) {
        try {
          const title = String(record.event_name || record.name || '').trim();
          const desc = String(record.event_description || record.description || '').trim();

          if (!title || title.length < 3) continue;
          if (!isSeniorRelevant(title, desc)) continue;

          const startDate = record.start_date ? new Date(String(record.start_date)) : new Date();
          const endDate = record.end_date ? new Date(String(record.end_date)) : undefined;
          if (isNaN(startDate.getTime())) continue;

          const location = String(record.location || record.address || 'Vancouver, BC');
          const sourceUrl = String(record.website || `https://vancouver.ca#event-${encodeURIComponent(title.slice(0, 20))}`);

          const venueId = await upsertVenue({
            name: location || 'City of Vancouver',
            address: location.includes(',') ? location : location + ', Vancouver, BC',
            region: Region.VANCOUVER,
            website: String(record.website || 'https://vancouver.ca'),
          }, prisma);

          const isFree = record.is_free === 'true' || record.is_free === true ||
            String(record.is_free || '').toLowerCase() === 'yes';

          const result = await upsertActivity({
            title,
            description: desc,
            startTime: startDate,
            endTime: endDate,
            venueId,
            category: inferCategory(title, desc),
            languages: ['English'],
            isFree,
            registrationType: RegistrationType.NOT_REQUIRED,
            sourceUrl,
            sourceName: SOURCE_NAME,
            source: DataSource.GOVERNMENT_PROGRAM,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
          log('warn', `  Record error: ${(err as Error).message}`);
        }
      }

      if (records.length > 0) break; // Success, don't try other endpoints
      await sleep(2000);
    } catch (err) {
      log('warn', `  Open Data failed ${url}: ${(err as Error).message}`);
    }
  }
}

// ─── Metro Vancouver / TransLink community event aggregators ───────────────

async function scrapeMetroVancouverEvents(stats: ScraperStats): Promise<void> {
  const sources = [
    {
      url: 'https://www.metrovancouver.org/events',
      name: 'Metro Vancouver',
      region: Region.VANCOUVER,
    },
    {
      url: 'https://www.hellobc.com/things-to-do/events/?region=vancouver&category=free',
      name: 'HelloBC Vancouver Events',
      region: Region.VANCOUVER,
    },
  ];

  for (const src of sources) {
    log('info', `  Fetching: ${src.url}`);
    try {
      const html = await fetchText(src.url, { timeout: 20_000 });
      const ldEvents = extractJsonLdEvents(html);

      if (ldEvents.length > 0) {
        log('info', `  ${src.name}: ${ldEvents.length} JSON-LD events`);
        await processJsonLdEvents(ldEvents, src.url, stats);
      } else {
        log('info', `  ${src.name}: no JSON-LD events found`);
      }

      await sleep(2000);
    } catch (err) {
      log('warn', `  ${src.name} failed: ${(err as Error).message}`);
    }
  }
}

// ─── Main export ───────────────────────────────────────────────────────────

export async function scrapeCityOfVancouverEvents(): Promise<ScraperStats> {
  log('info', '═══ City of Vancouver Events ═══');
  const stats = emptyStats(SOURCE_NAME);

  // Try Open Data API first (most reliable)
  try {
    await scrapeVancouverOpenData(stats);
  } catch (err) {
    log('err', `Open Data API failed: ${(err as Error).message}`);
    stats.errors++;
  }

  // Try website scraping (may get 403)
  try {
    await scrapeVancouverCa(stats);
  } catch (err) {
    log('err', `vancouver.ca scraper failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeVancouverRss(stats);
  } catch (err) {
    log('err', `RSS scraper failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeMetroVancouverEvents(stats);
  } catch (err) {
    log('err', `Metro Vancouver scraper failed: ${(err as Error).message}`);
    stats.errors++;
  }

  await closeBrowser();
  log('info', `  Done: created=${stats.created} updated=${stats.updated} errors=${stats.errors}`);
  return stats;
}

// ─── Standalone run ────────────────────────────────────────────────────────

if (process.argv[1]?.includes('city-of-vancouver-events')) {
  scrapeCityOfVancouverEvents()
    .then(s => { console.log('\nResult:', s); })
    .catch(console.error)
    .finally(() => prisma.$disconnect());
}
