/**
 * Vancouver Public Library Events Scraper
 *
 * Uses the BiblioCommons JSON API (different from the existing RSS approach in scrape-activities.ts).
 * Endpoint: https://gateway.bibliocommons.com/v2/libraries/{slug}/events
 *
 * Also covers Burnaby Public Library, Surrey Libraries, Coquitlam Public Library
 * via the same BiblioCommons API (these failed with RSS in scrape-municipal.ts).
 *
 * Filter: senior-relevant events only (see isSeniorRelevant helper)
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import {
  fetchText, fetchJson, sleep, stripHtml, cityToRegion,
  inferCategory, isSeniorRelevant,
  upsertVenue, upsertActivity,
  ScraperStats, emptyStats,
} from './activity-helpers.js';

const prisma = new PrismaClient();
const LOG_PREFIX = '[vpl]';

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const C = level === 'ok' ? '\x1b[32m' : level === 'warn' ? '\x1b[33m' : level === 'err' ? '\x1b[31m' : '\x1b[36m';
  console.log(`\x1b[90m${ts}\x1b[0m ${C}${LOG_PREFIX}\x1b[0m ${msg}`);
}

// ─── BiblioCommons JSON API ────────────────────────────────────────────────

interface BiblioEvent {
  id: string;
  title: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  is_cancelled?: boolean;
  is_virtual?: boolean;
  registration_info?: {
    is_required?: boolean;
    is_full?: boolean;
    registration_url?: string;
  };
  locations?: Array<{
    id: string;
    name?: string;
    branch_name?: string;
    street?: string;
    city?: string;
    zip?: string;
    latitude?: number | string;
    longitude?: number | string;
    phone?: string;
  }>;
  categories?: string[];
  event_url?: string;
  url?: string;
}

interface BiblioResponse {
  events?: BiblioEvent[];
  items?: BiblioEvent[];
  data?: BiblioEvent[];
  pagination?: { total?: number; page?: number; per_page?: number };
  meta?: { total?: number };
}

/**
 * Normalize various BiblioCommons JSON response shapes.
 */
function extractEvents(data: BiblioResponse): BiblioEvent[] {
  if (Array.isArray(data.events)) return data.events;
  if (Array.isArray(data.items)) return data.items;
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data)) return data as unknown as BiblioEvent[];
  return [];
}

interface LibraryConfig {
  slug: string;
  name: string;
  defaultCity: string;
  region: Region;
  website: string;
  source: DataSource;
}

const LIBRARIES: LibraryConfig[] = [
  {
    slug: 'vpl',
    name: 'Vancouver Public Library',
    defaultCity: 'Vancouver',
    region: Region.VANCOUVER,
    website: 'https://www.vpl.ca',
    source: DataSource.PUBLIC_LIBRARY,
  },
  {
    slug: 'bpl',
    name: 'Burnaby Public Library',
    defaultCity: 'Burnaby',
    region: Region.BURNABY,
    website: 'https://www.bpl.bc.ca',
    source: DataSource.PUBLIC_LIBRARY,
  },
  {
    slug: 'spl',
    name: 'Surrey Libraries',
    defaultCity: 'Surrey',
    region: Region.SURREY,
    website: 'https://www.surreylibraries.ca',
    source: DataSource.PUBLIC_LIBRARY,
  },
  {
    slug: 'coquitlam',
    name: 'Coquitlam Public Library',
    defaultCity: 'Coquitlam',
    region: Region.COQUITLAM,
    website: 'https://www.coqlibrary.ca',
    source: DataSource.PUBLIC_LIBRARY,
  },
  {
    slug: 'nvdpl',
    name: 'North Vancouver District Public Library',
    defaultCity: 'North Vancouver',
    region: Region.NORTH_VANCOUVER,
    website: 'https://www.nvdpl.ca',
    source: DataSource.PUBLIC_LIBRARY,
  },
];

async function scrapeLibraryJson(lib: LibraryConfig, stats: ScraperStats): Promise<void> {
  log('info', `  Scraping ${lib.name} (JSON API)...`);

  // Try multiple API endpoint variants
  const endpoints = [
    `https://gateway.bibliocommons.com/v2/libraries/${lib.slug}/events?pagination[page]=1&pagination[perPage]=100`,
    `https://gateway.bibliocommons.com/v2/libraries/${lib.slug}/events?limit=100&page=1`,
    `https://${lib.slug}.bibliocommons.com/v2/events?pagination[page]=1&pagination[perPage]=100`,
  ];

  let events: BiblioEvent[] = [];
  let worked = false;

  for (const endpoint of endpoints) {
    try {
      const data = await fetchJson<BiblioResponse>(endpoint, { timeout: 20_000 });
      events = extractEvents(data);
      if (events.length > 0) {
        log('info', `  ${lib.name}: ${events.length} events from ${endpoint}`);
        worked = true;
        break;
      }
    } catch (err) {
      // Try next endpoint
    }
  }

  if (!worked) {
    // Fallback: try RSS as XML (already done in scrape-activities.ts for VPL/RPL,
    // but try here for Burnaby/Surrey/Coquitlam)
    try {
      const rssUrl = `https://gateway.bibliocommons.com/v2/libraries/${lib.slug}/rss/events?page=1`;
      const xml = await fetchText(rssUrl, { timeout: 20_000 });

      // Parse minimal RSS for title, link, dates
      const titleMatches = xml.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/g) || xml.match(/<title>(.*?)<\/title>/g) || [];
      const linkMatches = xml.match(/<link>(.*?)<\/link>/g) || xml.match(/<guid>(.*?)<\/guid>/g) || [];
      const startDateMatches = xml.match(/<bc:start_date>(.*?)<\/bc:start_date>/g) || [];

      const count = Math.min(titleMatches.length, linkMatches.length);
      log('info', `  ${lib.name} RSS: ${count} items found`);

      for (let i = 0; i < count; i++) {
        const title = (titleMatches[i] || '').replace(/<.*?>/g, '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
        const link = (linkMatches[i] || '').replace(/<.*?>/g, '').trim();
        const startStr = (startDateMatches[i] || '').replace(/<.*?>/g, '').trim();

        if (!title || title === 'Events' || !link) continue;
        if (!isSeniorRelevant(title, '')) continue;

        const startDate = startStr ? new Date(startStr) : new Date();
        if (isNaN(startDate.getTime())) continue;

        try {
          const venueId = await upsertVenue({
            name: lib.name,
            address: lib.defaultCity + ', BC',
            region: lib.region,
            website: lib.website,
            languages: ['English'],
          }, prisma);

          const result = await upsertActivity({
            title,
            startTime: startDate,
            venueId,
            category: inferCategory(title, ''),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.NOT_REQUIRED,
            registrationUrl: link,
            sourceUrl: link,
            sourceName: lib.name,
            source: lib.source,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
        }
      }
      return;
    } catch (rssErr) {
      log('warn', `  ${lib.name}: all endpoints failed (${(rssErr as Error).message})`);
      stats.errors++;
      return;
    }
  }

  // Process JSON events
  for (const evt of events) {
    try {
      if (evt.is_cancelled) continue;

      const title = stripHtml(evt.title || '');
      const desc = stripHtml(evt.description || '');
      const cats = evt.categories || [];

      if (!isSeniorRelevant(title, desc, cats)) continue;

      const startDate = evt.start_date ? new Date(evt.start_date) : null;
      const endDate = evt.end_date ? new Date(evt.end_date) : undefined;
      if (!startDate || isNaN(startDate.getTime())) continue;

      // Build event URL
      const evtId = evt.id || '';
      const evtUrl = evt.event_url || evt.url ||
        `https://${lib.slug}.bibliocommons.com/events/${evtId}`;

      // Venue from location data
      let venueId: string;
      const loc = evt.locations?.[0];
      if (loc && !evt.is_virtual) {
        const streetNum = loc.street || '';
        const fullAddr = [streetNum, loc.city || lib.defaultCity, 'BC', loc.zip].filter(Boolean).join(', ');
        const branchName = loc.name || loc.branch_name || lib.name;

        venueId = await upsertVenue({
          name: `${lib.name} – ${branchName}`,
          address: fullAddr,
          region: cityToRegion(loc.city || lib.defaultCity),
          latitude: typeof loc.latitude === 'string' ? parseFloat(loc.latitude) : loc.latitude,
          longitude: typeof loc.longitude === 'string' ? parseFloat(loc.longitude) : loc.longitude,
          phone: loc.phone,
          website: lib.website,
          languages: ['English'],
        }, prisma);
      } else {
        venueId = await upsertVenue({
          name: lib.name,
          address: `${lib.defaultCity}, BC`,
          region: lib.region,
          website: lib.website,
          languages: ['English'],
        }, prisma);
      }

      // Languages from categories
      const langs: string[] = [];
      if (cats.includes('English') || !cats.some(c => ['Chinese','French','Cantonese','Mandarin','Punjabi'].includes(c))) langs.push('English');
      if (cats.includes('Chinese') || cats.includes('Cantonese') || cats.includes('Mandarin')) langs.push('Chinese');
      if (cats.includes('French')) langs.push('French');
      if (cats.includes('Punjabi')) langs.push('Punjabi');
      if (langs.length === 0) langs.push('English');

      const regRequired = evt.registration_info?.is_required ?? false;
      const regUrl = evt.registration_info?.registration_url || evtUrl;

      const result = await upsertActivity({
        title,
        description: desc,
        startTime: startDate,
        endTime: endDate,
        venueId,
        category: inferCategory(title, desc),
        languages: langs,
        isFree: true, // library events are generally free
        registrationType: regRequired ? RegistrationType.ONLINE : RegistrationType.NOT_REQUIRED,
        registrationUrl: regRequired ? regUrl : undefined,
        sourceUrl: evtUrl,
        sourceName: lib.name,
        source: lib.source,
        isAppropriateForSeniors: true,
      }, prisma);

      if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
      else if (result === 'updated') { stats.updated++; stats.saved++; }
      else stats.skipped++;
    } catch (err) {
      stats.errors++;
      log('warn', `  Event error: ${evt.title} — ${(err as Error).message}`);
    }
  }

  await sleep(1500);
}

// ─── Also scrape VPL website directly ─────────────────────────────────────

async function scrapeVPLWebsite(stats: ScraperStats): Promise<void> {
  log('info', '  Scraping vpl.ca website directly...');

  const pages = [
    'https://www.vpl.ca/programs-and-events/events',
    'https://www.vpl.ca/programs-and-events/programs',
  ];

  for (const url of pages) {
    try {
      const html = await fetchText(url, { timeout: 20_000 });

      // Extract JSON-LD events
      const jsonLdMatches = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];
      for (const block of jsonLdMatches) {
        try {
          const json = block.replace(/<script[^>]*>|<\/script>/gi, '');
          const data: unknown = JSON.parse(json);
          const items: Record<string, unknown>[] = Array.isArray(data) ? data : [data as Record<string, unknown>];

          for (const item of items) {
            if (item['@type'] !== 'Event') continue;

            const title = stripHtml(String(item.name || ''));
            const desc = stripHtml(String(item.description || ''));
            if (!title || !isSeniorRelevant(title, desc)) continue;

            const startDate = item.startDate ? new Date(String(item.startDate)) : null;
            if (!startDate || isNaN(startDate.getTime())) continue;

            const evtUrl = String(item.url || url);
            const loc = item.location as Record<string, unknown> | undefined;
            let venueId: string | undefined;
            if (loc?.name) {
              const addr = loc.address as Record<string, string> | string | undefined;
              const addrStr = typeof addr === 'string' ? addr :
                addr ? [addr.streetAddress, addr.addressLocality].filter(Boolean).join(', ') : String(loc.name);
              venueId = await upsertVenue({
                name: String(loc.name),
                address: addrStr,
                region: Region.VANCOUVER,
                website: 'https://www.vpl.ca',
              }, prisma);
            }

            const result = await upsertActivity({
              title,
              description: desc,
              startTime: startDate,
              venueId,
              category: inferCategory(title, desc),
              languages: ['English'],
              isFree: true,
              registrationType: RegistrationType.NOT_REQUIRED,
              sourceUrl: evtUrl,
              sourceName: 'Vancouver Public Library',
              source: DataSource.PUBLIC_LIBRARY,
              isAppropriateForSeniors: true,
            }, prisma);

            if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
            else if (result === 'updated') { stats.updated++; stats.saved++; }
            else stats.skipped++;
          }
        } catch { /* skip malformed JSON */ }
      }

      await sleep(2000);
    } catch (err) {
      log('warn', `  VPL website failed ${url}: ${(err as Error).message}`);
    }
  }
}

// ─── Main export ───────────────────────────────────────────────────────────

export async function scrapeVPLEvents(): Promise<ScraperStats> {
  log('info', '═══ Vancouver & Metro Libraries Events ═══');
  const stats = emptyStats('Metro Vancouver Libraries');

  for (const lib of LIBRARIES) {
    await scrapeLibraryJson(lib, stats);
    await sleep(2000);
  }

  await scrapeVPLWebsite(stats);

  log('info', `  Done: created=${stats.created} updated=${stats.updated} errors=${stats.errors}`);
  return stats;
}

// ─── Standalone run ────────────────────────────────────────────────────────

if (process.argv[1]?.includes('vpl-events')) {
  scrapeVPLEvents()
    .then(s => { console.log('\nResult:', s); })
    .catch(console.error)
    .finally(() => prisma.$disconnect());
}
