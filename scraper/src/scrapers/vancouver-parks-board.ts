/**
 * Vancouver Parks Board Recreation Scraper
 *
 * Sources:
 * 1. WebTrac/ActiveNet recreation registration (recreg.vancouver.ca)
 *    - Searches for senior-relevant activities: 55+, gentle, tai chi, etc.
 * 2. Vancouver Parks Board event calendar (vancouver.ca/parks-recreation-culture)
 *    - Extracts JSON-LD event data from listing pages
 *
 * Anti-scraping notes:
 * - WebTrac may require JavaScript for full rendering; we try plain HTTP first
 * - If 403/empty: logged and skipped gracefully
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
import { fetchWithFallback, searchWebTracWithPlaywright, closeBrowser } from './playwright-utils.js';

const prisma = new PrismaClient();

const SOURCE_NAME = 'Vancouver Parks Board';
const LOG_PREFIX = '[vpb]';

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const C = level === 'ok' ? '\x1b[32m' : level === 'warn' ? '\x1b[33m' : level === 'err' ? '\x1b[31m' : '\x1b[36m';
  console.log(`\x1b[90m${ts}\x1b[0m ${C}${LOG_PREFIX}\x1b[0m ${msg}`);
}

// ─── WebTrac scraper ───────────────────────────────────────────────────────

interface WebTracActivity {
  code: string;
  name: string;
  location: string;
  beginDate: string;
  endDate: string;
  days: string;
  time: string;
  fee: string;
  detailUrl: string;
}

/**
 * Parse WebTrac search results HTML.
 * WebTrac wraps each activity in a <tr> with class SearchResultRow
 * or in .result-item divs depending on version.
 */
function parseWebTracResults(html: string, baseUrl: string): WebTracActivity[] {
  const $ = cheerio.load(html);
  const activities: WebTracActivity[] = [];

  // Try table-based layout (classic WebTrac)
  $('table.SearchResultsGrid tr, table.searchResultsGrid tr, .search-results tr').each((_, row) => {
    const cells = $(row).find('td');
    if (cells.length < 4) return; // skip header rows

    const nameCell = cells.eq(0);
    const name = nameCell.text().trim();
    if (!name || name.toLowerCase() === 'activity') return; // skip header

    const link = nameCell.find('a').attr('href') || '';
    const code = cells.eq(1).text().trim();
    const beginDate = cells.eq(2).text().trim();
    const endDate = cells.eq(3).text().trim();
    const days = cells.eq(4).text().trim();
    const time = cells.eq(5).text().trim();
    const location = cells.eq(6).text().trim();
    const fee = cells.eq(7).text().trim();

    if (name.length > 3) {
      activities.push({
        code,
        name,
        location,
        beginDate,
        endDate,
        days,
        time,
        fee,
        detailUrl: link ? new URL(link, baseUrl).href : '',
      });
    }
  });

  // Try div-based layout (newer WebTrac/ActiveNet)
  if (activities.length === 0) {
    $('.result-item, .activity-result, .course-item, [class*="result"]').each((_, el) => {
      const name = $(el).find('.activity-name, .course-name, h3, h4, strong').first().text().trim();
      const location = $(el).find('.location, .facility, [class*="location"]').first().text().trim();
      const date = $(el).find('.date, .schedule, [class*="date"]').first().text().trim();
      const fee = $(el).find('.fee, .price, [class*="fee"], [class*="price"]').first().text().trim();
      const link = $(el).find('a').first().attr('href') || '';

      if (name && name.length > 3) {
        activities.push({
          code: '',
          name,
          location,
          beginDate: date,
          endDate: '',
          days: '',
          time: '',
          fee,
          detailUrl: link ? new URL(link, baseUrl).href : '',
        });
      }
    });
  }

  // Try list items with links (fallback)
  if (activities.length === 0) {
    $('ul.activities li, .program-list li, .activity-list li').each((_, el) => {
      const name = $(el).find('a, strong, .title').first().text().trim();
      const link = $(el).find('a').first().attr('href') || '';
      const location = $(el).find('.location, .venue').first().text().trim();
      const date = $(el).find('.date, .time').first().text().trim();
      const fee = $(el).find('.fee, .price').first().text().trim();

      if (name && name.length > 3) {
        activities.push({
          code: '',
          name: stripHtml(name),
          location: stripHtml(location),
          beginDate: date,
          endDate: '',
          days: '',
          time: date,
          fee,
          detailUrl: link ? new URL(link, baseUrl).href : '',
        });
      }
    });
  }

  return activities;
}

function parseActivityDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const cleaned = dateStr.replace(/\s+/g, ' ').trim();
  const d = new Date(cleaned);
  if (!isNaN(d.getTime())) return d;

  // Try MM/DD/YYYY
  const match = cleaned.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (match) {
    const d2 = new Date(`${match[3]}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`);
    if (!isNaN(d2.getTime())) return d2;
  }
  return null;
}

/** Days abbreviation to full name */
function parseDays(daysStr: string): string[] {
  const map: Record<string, string> = {
    'mon': 'monday', 'tue': 'tuesday', 'wed': 'wednesday',
    'thu': 'thursday', 'fri': 'friday', 'sat': 'saturday', 'sun': 'sunday',
    'm': 'monday', 't': 'tuesday', 'w': 'wednesday', 'r': 'thursday',
    'f': 'friday', 's': 'saturday', 'u': 'sunday',
  };
  const result: string[] = [];
  const lower = daysStr.toLowerCase();
  for (const [abbr, full] of Object.entries(map)) {
    if (lower.includes(abbr) && !result.includes(full)) result.push(full);
  }
  return result;
}

async function processWebTracResults(
  results: WebTracActivity[],
  BASE: string,
  stats: ScraperStats,
): Promise<void> {
  for (const act of results) {
    try {
      if (!isSeniorRelevant(act.name, act.location)) continue;

      const startDate = parseActivityDate(act.beginDate) ?? new Date();
      const endDate = parseActivityDate(act.endDate) ?? undefined;

      const isFree = !act.fee || act.fee === '0' || act.fee.toLowerCase().includes('free') || act.fee === '$0.00';
      const price = isFree ? undefined : parseFloat(act.fee.replace(/[^0-9.]/g, '')) || undefined;

      const venueName = act.location || 'Vancouver Community Centre';
      const region = cityToRegion(act.location);
      const venueId = await upsertVenue({
        name: venueName,
        address: venueName + ', Vancouver, BC',
        region: region === Region.OTHER ? Region.VANCOUVER : region,
        website: `${BASE}/wbwsc/webtrac.wsc/wbsplash.html`,
      }, prisma);

      const sourceUrl = act.detailUrl || `${BASE}/activity/${act.code || encodeURIComponent(act.name + act.beginDate)}`;
      const days = parseDays(act.days);
      const isRecurring = days.length > 0;

      const result = await upsertActivity({
        title: act.name,
        description: `${act.days} ${act.time}. ${act.location}.`.trim(),
        startTime: startDate,
        endTime: endDate,
        isRecurring,
        recurringType: isRecurring ? 'weekly' : undefined,
        recurringDays: days,
        recurringUntil: endDate,
        venueId,
        category: inferCategory(act.name, ''),
        languages: ['English'],
        isFree,
        price,
        priceNote: isFree ? undefined : act.fee,
        registrationType: RegistrationType.ONLINE,
        registrationUrl: act.detailUrl || `${BASE}/wbwsc/webtrac.wsc/wbsplash.html`,
        sourceUrl,
        sourceName: SOURCE_NAME,
        source: DataSource.COMMUNITY_CENTRE,
        isAppropriateForSeniors: true,
      }, prisma);

      if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${act.name}`); }
      else if (result === 'updated') { stats.updated++; stats.saved++; }
      else stats.skipped++;
    } catch (err) {
      stats.errors++;
      log('warn', `  Activity error: ${act.name} — ${(err as Error).message}`);
    }
  }
}

async function scrapeWebTrac(stats: ScraperStats): Promise<void> {
  const BASE = 'https://recreg.vancouver.ca';
  const searchBase = `${BASE}/wbwsc/webtrac.wsc/search.html`;

  // Senior-relevant keyword searches
  const keywords = [
    'senior', '55+', 'gentle', 'tai chi', 'aquafit', 'yoga senior',
    'low impact', 'chair fitness', 'balance', 'older adult',
  ];

  for (const kw of keywords) {
    const url = `${searchBase}?action=start&keyword=${encodeURIComponent(kw)}&type=Activity&sDays=Mon+Tue+Wed+Thu+Fri+Sat+Sun`;
    log('info', `  Fetching WebTrac: ${kw}`);

    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 3000,
        waitForSelector: 'table tr, .result-row, .SearchResultRow',
        fetchTimeout: 25_000,
      });

      if (usedPlaywright) {
        log('info', `  WebTrac "${kw}": plain fetch blocked, using Playwright`);
      }

      const results = parseWebTracResults(html, BASE);
      log('info', `  Found ${results.length} results for "${kw}"${usedPlaywright ? ' (Playwright)' : ''}`);

      // If Playwright got nothing, try the Playwright-specific WebTrac parser
      if (results.length === 0 && usedPlaywright) {
        log('info', `  Trying Playwright WebTrac search for "${kw}"`);
        const pwResults = await searchWebTracWithPlaywright(url, BASE);
        log('info', `  Playwright WebTrac: ${pwResults.length} results for "${kw}"`);

        for (const r of pwResults) {
          const act: WebTracActivity = {
            code: '',
            name: r.name,
            location: r.location,
            beginDate: r.date,
            endDate: '',
            days: '',
            time: '',
            fee: r.fee,
            detailUrl: r.link,
          };
          await processWebTracResults([act], BASE, stats);
        }
      } else {
        await processWebTracResults(results, BASE, stats);
      }

      await sleep(2000);
    } catch (err) {
      const msg = (err as Error).message;
      log('warn', `  WebTrac failed for "${kw}": ${msg}`);
      stats.errors++;
      await sleep(3000);
    }
  }
}

// ─── Parks Board calendar (JSON-LD events) ────────────────────────────────

async function scrapeParksBoardCalendar(stats: ScraperStats): Promise<void> {
  const urls = [
    'https://vancouver.ca/parks-recreation-culture/events.aspx',
    'https://vancouver.ca/parks-recreation-culture/seniors-activities.aspx',
    'https://vancouver.ca/parks-recreation-culture/recreation-programs.aspx',
    'https://vancouver.ca/parks-recreation-culture/fitness-programs.aspx',
    'https://vancouver.ca/parks-recreation-culture/free-and-low-cost-activities.aspx',
  ];

  for (const url of urls) {
    log('info', `  Scraping Vancouver.ca page: ${url}`);
    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 2500,
        waitForSelector: 'script[type="application/ld+json"], article, .event-item',
        fetchTimeout: 20_000,
      });
      if (usedPlaywright) log('info', `    → used Playwright (403 bypassed)`);
      const $ = cheerio.load(html);

      // Extract JSON-LD events
      const jsonLdBlocks: unknown[] = [];
      $('script[type="application/ld+json"]').each((_, el) => {
        try {
          const raw = $(el).html() || '';
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) jsonLdBlocks.push(...parsed);
          else jsonLdBlocks.push(parsed);
        } catch { /* skip */ }
      });

      const events = (jsonLdBlocks as Record<string, unknown>[]).filter(b => b['@type'] === 'Event');
      log('info', `  Found ${events.length} JSON-LD events`);

      for (const evt of events) {
        try {
          const title = stripHtml(String(evt.name || ''));
          const desc = stripHtml(String(evt.description || ''));
          const evtUrl = String(evt.url || url);
          const startDate = evt.startDate ? new Date(String(evt.startDate)) : null;
          const endDate = evt.endDate ? new Date(String(evt.endDate)) : undefined;

          if (!title || !startDate || isNaN(startDate.getTime())) continue;
          if (!isSeniorRelevant(title, desc)) continue;

          const loc = evt.location as Record<string, unknown> | undefined;
          let venueId: string | undefined;
          if (loc && loc.name) {
            const addr = loc.address as Record<string, string> | string | undefined;
            const addrStr = typeof addr === 'string' ? addr :
              addr ? [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode].filter(Boolean).join(', ') :
              String(loc.name);
            const city = typeof addr === 'object' && addr ? addr.addressLocality || 'Vancouver' : 'Vancouver';

            venueId = await upsertVenue({
              name: String(loc.name),
              address: addrStr,
              region: cityToRegion(city),
              website: String(loc.url || ''),
            }, prisma);
          }

          const offers = evt.offers as Record<string, unknown> | undefined;
          const isFree = !offers || offers.price === '0' || offers.price === 0 ||
            String(offers.price || '').toLowerCase() === 'free';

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
            source: DataSource.COMMUNITY_CENTRE,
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

      // Also grab plain links to programs
      let found = 0;
      $('a[href*="program"], a[href*="activity"], a[href*="recreation"]').each((_, el) => {
        const title = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (title && href && title.length > 5 && title.length < 100) {
          found++;
        }
      });
      if (found > 0) log('info', `  Found ${found} program links (not processed individually)`);

      await sleep(2000);
    } catch (err) {
      log('warn', `  Page failed ${url}: ${(err as Error).message}`);
      stats.errors++;
    }
  }
}

// ─── Main export ───────────────────────────────────────────────────────────

export async function scrapeVancouverParksBoard(): Promise<ScraperStats> {
  log('info', '═══ Vancouver Parks Board Recreation ═══');
  const stats = emptyStats(SOURCE_NAME);

  try {
    await scrapeWebTrac(stats);
  } catch (err) {
    log('err', `WebTrac scraper failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeParksBoardCalendar(stats);
  } catch (err) {
    log('err', `Calendar scraper failed: ${(err as Error).message}`);
    stats.errors++;
  }

  await closeBrowser();
  log('info', `  Done: created=${stats.created} updated=${stats.updated} errors=${stats.errors}`);
  return stats;
}

// ─── Standalone run ────────────────────────────────────────────────────────

if (process.argv[1]?.includes('vancouver-parks-board')) {
  scrapeVancouverParksBoard()
    .then(s => { console.log('\nResult:', s); })
    .catch(console.error)
    .finally(() => prisma.$disconnect());
}
