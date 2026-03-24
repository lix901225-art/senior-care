/**
 * Eventbrite Vancouver Senior Events Scraper
 *
 * Approach:
 * 1. Eventbrite API v3 (public discovery endpoint, no auth required)
 * 2. Search pages for senior/older adult events → extract JSON-LD
 * 3. Fetch individual event card pages for JSON-LD
 *
 * ⚠️  KNOWN LIMITATION: Eventbrite is a React SPA. Search result pages
 * are client-side rendered, so JSON-LD events are NOT present in raw HTML.
 * The API approach (step 1) is the primary working method.
 * For full coverage, the scraper now uses Playwright fallback automatically
 * when the plain HTTP fetch returns 403/429 (Cloudflare / bot detection).
 *
 * Playwright fallback is handled by playwright-utils.ts (fetchWithFallback).
 * Install Chromium once with: npx playwright install chromium
 *
 * Covers: Vancouver, Burnaby, Richmond, Surrey, North Vancouver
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
const SOURCE_NAME = 'Eventbrite';
const LOG_PREFIX = '[eventbrite]';

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const C = level === 'ok' ? '\x1b[32m' : level === 'warn' ? '\x1b[33m' : level === 'err' ? '\x1b[31m' : '\x1b[36m';
  console.log(`\x1b[90m${ts}\x1b[0m ${C}${LOG_PREFIX}\x1b[0m ${msg}`);
}

// ─── JSON-LD extraction from Eventbrite pages ──────────────────────────────

interface EventbriteJsonLd {
  '@type'?: string;
  name?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  url?: string;
  location?: {
    name?: string;
    address?: {
      streetAddress?: string;
      addressLocality?: string;
      addressRegion?: string;
      postalCode?: string;
      addressCountry?: string;
    };
  };
  offers?: {
    price?: string | number;
    priceCurrency?: string;
    url?: string;
    availability?: string;
  } | Array<{
    price?: string | number;
    url?: string;
  }>;
  organizer?: {
    name?: string;
    url?: string;
  };
  image?: string;
}

function extractEventbriteEvents(html: string): EventbriteJsonLd[] {
  const events: EventbriteJsonLd[] = [];
  const matches = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];

  for (const block of matches) {
    try {
      const json = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
      if (!json) continue;
      const data: unknown = JSON.parse(json);
      const items: unknown[] = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const obj = item as EventbriteJsonLd;
        if (obj['@type'] === 'Event') events.push(obj);
      }
    } catch { /* skip */ }
  }

  // Also try window.__SERVER_DATA__ embedded JSON (Eventbrite SPA data)
  const serverDataMatch = html.match(/window\.__SERVER_DATA__\s*=\s*(\{[\s\S]*?\});?\s*(?:<\/script>|window\.)/);
  if (serverDataMatch) {
    try {
      const serverData: Record<string, unknown> = JSON.parse(serverDataMatch[1]);
      // events might be nested in various paths
      const components = serverData.components as Record<string, unknown> | undefined;
      const searchComp = components?.search as Record<string, unknown> | undefined;
      const evts = serverData.events || serverData.search_data || searchComp?.results;
      if (Array.isArray(evts)) {
        for (const e of evts) {
          const evt = e as Record<string, unknown>;
          if (evt.name && evt.start_date) {
            events.push({
              '@type': 'Event',
              name: String(evt.name || evt.title || ''),
              description: String(evt.description || evt.summary || ''),
              startDate: String(evt.start_date || evt.startDate || ''),
              endDate: String(evt.end_date || evt.endDate || ''),
              url: String(evt.url || evt.event_url || ''),
            } as EventbriteJsonLd);
          }
        }
      }
    } catch { /* skip */ }
  }

  return events;
}

// ─── Scrape Eventbrite search pages ───────────────────────────────────────

interface SearchTarget {
  url: string;
  region: Region;
  city: string;
}

async function scrapeSearchPage(target: SearchTarget, stats: ScraperStats): Promise<void> {
  log('info', `  Fetching: ${target.url}`);
  try {
    // Eventbrite is a React SPA — try plain fetch first, fall back to Playwright on 403/429
    const { html, usedPlaywright } = await fetchWithFallback(target.url, {
      fetchHeaders: {
        'Referer': 'https://www.eventbrite.com',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-CA,en;q=0.9',
        'Cache-Control': 'no-cache',
      },
      fetchTimeout: 25_000,
      // Playwright options: wait for React hydration
      waitMs: 3000,
      waitForSelector: '[data-testid="search-result-card-component"], .event-card, article',
    });
    if (usedPlaywright) log('info', `  Used Playwright for ${target.url}`);

    const events = extractEventbriteEvents(html);
    log('info', `  Found ${events.length} JSON-LD events`);

    // Also try HTML card parsing (Eventbrite listing cards)
    const $ = cheerio.load(html);
    const cardLinks: string[] = [];
    $('a[href*="/e/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      if (href.includes('eventbrite.') && href.includes('/e/') && !cardLinks.includes(href)) {
        cardLinks.push(href);
      }
    });

    if (events.length === 0 && cardLinks.length > 0) {
      log('info', `  Found ${cardLinks.length} event card links — fetching details`);
      // Fetch first 5 to avoid rate limiting
      for (const link of cardLinks.slice(0, 5)) {
        await sleep(2000);
        try {
          const eventHtml = await fetchText(link, { timeout: 20_000 });
          const detailEvents = extractEventbriteEvents(eventHtml);
          events.push(...detailEvents);
        } catch (err) {
          log('warn', `  Card fetch failed: ${(err as Error).message}`);
        }
      }
    }

    for (const evt of events) {
      try {
        const title = stripHtml(String(evt.name || ''));
        const desc = stripHtml(String(evt.description || ''));
        const evtUrl = String(evt.url || target.url);

        if (!title || title.length < 3) continue;
        if (!isSeniorRelevant(title, desc)) continue;

        const startDate = evt.startDate ? new Date(evt.startDate) : null;
        const endDate = evt.endDate ? new Date(evt.endDate) : undefined;
        if (!startDate || isNaN(startDate.getTime())) continue;
        // Skip past events
        if (startDate < new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)) continue;

        // Venue
        const loc = evt.location;
        let venueId: string | undefined;
        let activityRegion = target.region;

        if (loc) {
          const locName = loc.name || 'Vancouver';
          const addr = loc.address;
          const addrStr = addr ?
            [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode]
              .filter(Boolean).join(', ') :
            locName;
          const city = addr?.addressLocality || target.city;
          activityRegion = cityToRegion(city);

          venueId = await upsertVenue({
            name: locName,
            address: addrStr,
            region: activityRegion === Region.OTHER ? target.region : activityRegion,
            website: evtUrl,
          }, prisma);
        }

        // Offers
        const offers = Array.isArray(evt.offers) ? evt.offers[0] : evt.offers;
        const rawPrice = String(offers?.price || '0');
        const isFree = !rawPrice || rawPrice === '0' || rawPrice.toLowerCase() === 'free';
        const price = isFree ? undefined : parseFloat(rawPrice) || undefined;

        const result = await upsertActivity({
          title,
          description: desc.slice(0, 1000),
          startTime: startDate,
          endTime: endDate,
          venueId,
          category: inferCategory(title, desc),
          languages: ['English'],
          isFree,
          price,
          priceNote: isFree ? undefined : `$${rawPrice} CAD`,
          registrationType: RegistrationType.ONLINE,
          registrationUrl: evtUrl,
          sourceUrl: evtUrl,
          sourceName: SOURCE_NAME,
          source: DataSource.OTHER,
          isAppropriateForSeniors: true,
        }, prisma);

        if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
        else if (result === 'updated') { stats.updated++; stats.saved++; }
        else stats.skipped++;
      } catch (err) {
        stats.errors++;
        log('warn', `  Event error: ${evt.name} — ${(err as Error).message}`);
      }
    }
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.includes('403') || msg.includes('429') || msg.includes('blocked') || msg.includes('CAPTCHA')) {
      log('warn', `  Eventbrite blocked (${msg}) — rate limited`);
    } else {
      log('warn', `  Page failed: ${msg}`);
    }
    stats.errors++;
  }
}

// ─── Eventbrite search URLs ────────────────────────────────────────────────

const SEARCH_TARGETS: SearchTarget[] = [
  // Seniors/older adults events
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/seniors--events/',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/older-adults/',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
  // Specific activity types
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/tai-chi/',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/gentle-yoga/',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
  {
    url: 'https://www.eventbrite.com/d/canada--bc--richmond/seniors/',
    region: Region.RICHMOND,
    city: 'Richmond',
  },
  {
    url: 'https://www.eventbrite.com/d/canada--bc--burnaby/seniors/',
    region: Region.BURNABY,
    city: 'Burnaby',
  },
  // Chinese/multilingual events
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/chinese-community/',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
  // Free community events
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/free--community--events/?price=free',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
  // Health & wellness
  {
    url: 'https://www.eventbrite.com/d/canada--bc--vancouver/wellness--seniors/',
    region: Region.VANCOUVER,
    city: 'Vancouver',
  },
];

// ─── Also try Eventbrite discoveryAPI (public, no auth) ───────────────────

interface EventbriteApiEvent {
  id: string;
  name?: { text?: string; html?: string };
  description?: { text?: string; html?: string };
  start?: { utc?: string; local?: string };
  end?: { utc?: string; local?: string };
  url?: string;
  is_free?: boolean;
  ticket_availability?: { minimum_ticket_price?: { major_value?: string } };
  venue?: {
    name?: string;
    address?: {
      localized_address_display?: string;
      city?: string;
      country?: string;
    };
    latitude?: string;
    longitude?: string;
  };
  category?: { name?: string };
  tags?: Array<{ display_name?: string }>;
}

async function scrapeEventbriteApi(stats: ScraperStats): Promise<void> {
  // Eventbrite's public search endpoint (no OAuth required for public events)
  const searchQueries = [
    'senior+vancouver+bc',
    'older+adult+vancouver',
    'seniors+richmond+bc',
    'tai+chi+vancouver',
    'wellness+senior+vancouver',
  ];

  for (const q of searchQueries) {
    const apiUrl = `https://www.eventbrite.com/api/v3/destination/events/?event_ids=&page_size=20&expand=event_sales_status,primary_venue,image,saves,ticket_availability,primary_organizer&search_engine=evbsearch&q=${q}&page=1`;

    log('info', `  Eventbrite API search: "${q}"`);
    try {
      const data = await fetchJson<{ events?: EventbriteApiEvent[] }>(apiUrl, {
        timeout: 20_000,
        headers: {
          'Referer': 'https://www.eventbrite.com',
        },
      });

      const events = data.events || [];
      log('info', `  API returned ${events.length} events for "${q}"`);

      for (const evt of events) {
        try {
          const title = evt.name?.text || '';
          const desc = evt.description?.text || '';
          const evtUrl = evt.url || '';

          if (!title || !evtUrl) continue;
          if (!isSeniorRelevant(title, desc)) continue;

          const startDate = evt.start?.utc ? new Date(evt.start.utc) : null;
          const endDate = evt.end?.utc ? new Date(evt.end.utc) : undefined;
          if (!startDate || isNaN(startDate.getTime())) continue;
          if (startDate < new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)) continue;

          const venue = evt.venue;
          let venueId: string | undefined;
          if (venue) {
            const venueName = venue.name || 'Vancouver';
            const addrDisplay = venue.address?.localized_address_display || venue.address?.city || 'Vancouver, BC';
            const city = venue.address?.city || 'Vancouver';
            const region = cityToRegion(city);

            venueId = await upsertVenue({
              name: venueName,
              address: addrDisplay,
              region: region === Region.OTHER ? Region.VANCOUVER : region,
              latitude: venue.latitude ? parseFloat(venue.latitude) : undefined,
              longitude: venue.longitude ? parseFloat(venue.longitude) : undefined,
              website: evtUrl,
            }, prisma);
          }

          const isFree = evt.is_free || false;
          const priceRaw = evt.ticket_availability?.minimum_ticket_price?.major_value;
          const price = isFree ? undefined : priceRaw ? parseFloat(priceRaw) : undefined;

          const result = await upsertActivity({
            title,
            description: desc.slice(0, 1000),
            startTime: startDate,
            endTime: endDate,
            venueId,
            category: inferCategory(title, desc),
            languages: ['English'],
            isFree,
            price,
            priceNote: isFree ? undefined : priceRaw ? `$${priceRaw} CAD` : undefined,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: evtUrl,
            sourceUrl: evtUrl,
            sourceName: SOURCE_NAME,
            source: DataSource.OTHER,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
          log('warn', `  Event error: ${evt.name?.text} — ${(err as Error).message}`);
        }
      }

      await sleep(3000); // Be polite with Eventbrite API
    } catch (err) {
      const msg = (err as Error).message;
      log('warn', `  Eventbrite API failed for "${q}": ${msg}`);
      if (msg.includes('429') || msg.includes('403')) {
        log('warn', '  Rate limited by Eventbrite, pausing...');
        await sleep(10000);
      }
      stats.errors++;
    }
  }
}

// ─── Main export ───────────────────────────────────────────────────────────

export async function scrapeEventbriteVancouver(): Promise<ScraperStats> {
  log('info', '═══ Eventbrite Vancouver Senior Events ═══');
  const stats = emptyStats(SOURCE_NAME);

  // Try the API first (more structured data)
  try {
    await scrapeEventbriteApi(stats);
  } catch (err) {
    log('err', `Eventbrite API failed: ${(err as Error).message}`);
    stats.errors++;
  }

  // Then try search pages (HTML scraping with JSON-LD / Playwright fallback)
  for (const target of SEARCH_TARGETS) {
    await sleep(3000); // Polite delay between pages
    await scrapeSearchPage(target, stats);
  }

  // Close Playwright browser if it was opened
  await closeBrowser();

  log('info', `  Done: created=${stats.created} updated=${stats.updated} errors=${stats.errors}`);
  return stats;
}

// ─── Standalone run ────────────────────────────────────────────────────────

if (process.argv[1]?.includes('eventbrite-vancouver')) {
  scrapeEventbriteVancouver()
    .then(s => { console.log('\nResult:', s); })
    .catch(console.error)
    .finally(() => prisma.$disconnect());
}
