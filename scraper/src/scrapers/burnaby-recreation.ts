/**
 * Burnaby Recreation Scraper
 *
 * Sources:
 * 1. Burnaby Recreation WebTrac (webreg.burnaby.ca) — course search
 * 2. burnaby.ca/recreation — program guide and activity listings
 * 3. Burnaby seniors programs page
 *
 * Burnaby has a significant Chinese-speaking population; Chinese activities flagged.
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import * as cheerio from 'cheerio';
import {
  fetchText, sleep, stripHtml, cityToRegion,
  inferCategory, isSeniorRelevant,
  upsertVenue, upsertActivity,
  ScraperStats, emptyStats,
} from './activity-helpers.js';
import { fetchWithFallback, searchWebTracWithPlaywright, searchActiveNetWithPlaywright, closeBrowser } from './playwright-utils.js';

const prisma = new PrismaClient();
const SOURCE_NAME = 'Burnaby Recreation';
const LOG_PREFIX = '[burnaby]';

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const C = level === 'ok' ? '\x1b[32m' : level === 'warn' ? '\x1b[33m' : level === 'err' ? '\x1b[31m' : '\x1b[36m';
  console.log(`\x1b[90m${ts}\x1b[0m ${C}${LOG_PREFIX}\x1b[0m ${msg}`);
}

// Burnaby community centres with known addresses
const BURNABY_CENTRES = [
  {
    name: 'Bonsor Recreation Complex',
    address: '6550 Bonsor Ave, Burnaby, BC V5H 3G4',
    lat: 49.2261, lng: -122.9997,
    phone: '604-297-4955',
    website: 'https://www.burnaby.ca/recreation/community-recreation-centres/bonsor-recreation-complex',
  },
  {
    name: 'Cameron Recreation Centre',
    address: '9523 Cameron St, Burnaby, BC V3J 1L6',
    lat: 49.2716, lng: -122.9345,
    phone: '604-421-5211',
    website: 'https://www.burnaby.ca/recreation/community-recreation-centres/cameron-recreation-centre',
  },
  {
    name: 'Edmonds Community Centre',
    address: '7282 Kingsway, Burnaby, BC V5E 1G3',
    lat: 49.2228, lng: -122.9663,
    phone: '604-520-3765',
    website: 'https://www.burnaby.ca/recreation/community-recreation-centres/edmonds-community-centre',
  },
  {
    name: 'Eileen Dailly Leisure Pool & Fitness Centre',
    address: '240 Willingdon Ave, Burnaby, BC V5C 5G4',
    lat: 49.2700, lng: -123.0041,
    phone: '604-298-7754',
    website: 'https://www.burnaby.ca/recreation/community-recreation-centres/eileen-dailly-leisure-pool',
  },
  {
    name: 'Kensington Community Centre',
    address: '5720 Holland St, Burnaby, BC V5B 3J7',
    lat: 49.2803, lng: -122.9793,
    phone: '604-291-0266',
    website: 'https://www.burnaby.ca/recreation/community-recreation-centres/kensington-community-centre',
  },
  {
    name: 'Mcgill Library & Community Centre',
    address: '4595 Albert St, Burnaby, BC V5C 2G7',
    lat: 49.2689, lng: -122.9980,
    phone: '604-299-8955',
    website: 'https://www.burnaby.ca/recreation/community-recreation-centres',
  },
];

// ─── WebTrac scraper for Burnaby ───────────────────────────────────────────

async function scrapeWebTrac(stats: ScraperStats): Promise<void> {
  // Burnaby migrated from webreg.burnaby.ca to ActiveNet (anc.ca.apm.activecommunities.com/burnaby)
  const BASE = 'https://anc.ca.apm.activecommunities.com/burnaby';
  const searchBase = `${BASE}/activity/search`;

  const keywords = ['senior', '55+', 'gentle', 'tai chi', 'aquafit', 'balance', 'low impact', 'older adult', '华人', 'cantonese', 'mandarin'];

  for (const kw of keywords) {
    const url = `${searchBase}?searchText=${encodeURIComponent(kw)}`;
    log('info', `  WebTrac Burnaby: "${kw}"`);

    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 3000,
        waitForSelector: 'table tr, .result-row, .SearchResultRow',
        fetchTimeout: 20_000,
      });
      if (usedPlaywright) log('info', `  WebTrac "${kw}": using Playwright`);

      const $ = cheerio.load(html);

      // Collect results from HTML
      interface BurnabyResult { name: string; location: string; date: string; fee: string; link: string }
      const burnabyResults: BurnabyResult[] = [];

      $('table tr, .result-row, .SearchResultRow').each((_, row) => {
        const cells = $(row).find('td');
        if (cells.length < 3) return;
        const name = cells.eq(0).text().trim();
        if (!name || name.length < 3) return;
        if (!isSeniorRelevant(name, '')) return;
        const location = cells.eq(cells.length > 5 ? 5 : cells.length - 2).text().trim() || 'Burnaby Community Centre';
        const date = cells.eq(2).text().trim();
        const fee = cells.eq(cells.length - 1).text().trim();
        const link = cells.eq(0).find('a').attr('href') || '';
        burnabyResults.push({ name, location, date, fee, link: link ? (link.startsWith('http') ? link : `${BASE}${link}`) : `${BASE}/home` });
      });

      // If HTML parsing got nothing, try Playwright ActiveNet search directly
      if (burnabyResults.length === 0) {
        log('info', `  No results in HTML, using Playwright ActiveNet for "${kw}"`);
        const pwResults = await searchActiveNetWithPlaywright(BASE, kw);
        for (const r of pwResults) {
          if (isSeniorRelevant(r.name, r.location)) burnabyResults.push(r);
        }
      }

      log('info', `  Found ${burnabyResults.length} relevant items for "${kw}"`);

      for (const r of burnabyResults) {
        try {
          const centre = BURNABY_CENTRES.find(c => c.name.toLowerCase().includes(r.location.toLowerCase().split(' ')[0]));
          const venueId = await upsertVenue({
            name: centre?.name || r.location || 'Burnaby Recreation',
            address: centre?.address || r.location + ', Burnaby, BC',
            region: Region.BURNABY,
            latitude: centre?.lat,
            longitude: centre?.lng,
            phone: centre?.phone,
            website: centre?.website || 'https://www.burnaby.ca/recreation-and-arts',
          }, prisma);

          const isFree = !r.fee || r.fee === '$0.00' || r.fee.toLowerCase().includes('free');
          const price = isFree ? undefined : parseFloat(r.fee.replace(/[^0-9.]/g, '')) || undefined;
          const startDate = r.date ? new Date(r.date) : new Date();
          const validDate = !isNaN(startDate.getTime()) ? startDate : new Date();

          const result = await upsertActivity({
            title: r.name,
            startTime: validDate,
            venueId,
            category: inferCategory(r.name, ''),
            languages: ['English'],
            isFree,
            price,
            priceNote: isFree ? undefined : r.fee,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: r.link || 'https://anc.ca.apm.activecommunities.com/burnaby/home',
            sourceUrl: (r.link || 'https://anc.ca.apm.activecommunities.com/burnaby') + `#${encodeURIComponent(r.name)}`,
            sourceName: SOURCE_NAME,
            source: DataSource.COMMUNITY_CENTRE,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${r.name}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
          log('warn', `  Activity error: ${r.name} — ${(err as Error).message}`);
        }
      }

      await sleep(2000);
    } catch (err) {
      log('warn', `  WebTrac failed for "${kw}": ${(err as Error).message}`);
      stats.errors++;
      await sleep(3000);
    }
  }
}

// ─── burnaby.ca website scraping ───────────────────────────────────────────

async function scrapeBurnabyCa(stats: ScraperStats): Promise<void> {
  // URL structure updated 2026-03: Burnaby migrated to /recreation-and-arts/
  const pages = [
    'https://www.burnaby.ca/recreation-and-arts/activities-and-registration',
    'https://www.burnaby.ca/recreation-and-arts/activities-and-registration/daily-activities',
    'https://www.burnaby.ca/recreation-and-arts/events',
    'https://www.burnaby.ca/services-and-payments/seniors-and-family-support',
    'https://www.burnaby.ca/recreation-and-arts/events?field_event_category_target_id=776',
  ];

  for (const url of pages) {
    log('info', `  Fetching: ${url}`);
    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 2500,
        waitForSelector: 'article, .program-item, .event-item, script[type="application/ld+json"]',
        fetchTimeout: 20_000,
      });
      if (usedPlaywright) log('info', `    → used Playwright`);
      const $ = cheerio.load(html);

      // Extract JSON-LD events
      const jsonMatches = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];
      for (const block of jsonMatches) {
        try {
          const json = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
          const data: unknown = JSON.parse(json);
          const items: Record<string, unknown>[] = (Array.isArray(data) ? data : [data]) as Record<string, unknown>[];

          for (const item of items) {
            if (item['@type'] !== 'Event') continue;
            const title = stripHtml(String(item.name || ''));
            const desc = stripHtml(String(item.description || ''));
            if (!title || !isSeniorRelevant(title, desc)) continue;

            const startDate = item.startDate ? new Date(String(item.startDate)) : null;
            if (!startDate || isNaN(startDate.getTime())) continue;
            const evtUrl = String(item.url || url);

            const venueId = await upsertVenue({
              name: 'Burnaby Recreation',
              address: 'Burnaby, BC',
              region: Region.BURNABY,
              website: 'https://www.burnaby.ca/recreation',
            }, prisma);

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
              sourceName: SOURCE_NAME,
              source: DataSource.COMMUNITY_CENTRE,
              isAppropriateForSeniors: true,
            }, prisma);

            if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
            else if (result === 'updated') { stats.updated++; stats.saved++; }
            else stats.skipped++;
          }
        } catch { /* skip */ }
      }

      // Parse HTML program listings
      $('article, .program-item, .event-item, li.activity').each((_, el) => {
        const title = $(el).find('h2, h3, h4, .title, a').first().text().trim();
        const desc = $(el).find('p, .description, .summary').first().text().trim();
        const link = $(el).find('a').first().attr('href') || url;
        const fullLink = link.startsWith('http') ? link : `https://www.burnaby.ca${link}`;

        if (!title || title.length < 3 || !isSeniorRelevant(title, desc)) return;

        (async () => {
          try {
            const venueId = await upsertVenue({
              name: 'Burnaby Recreation',
              address: 'Burnaby, BC',
              region: Region.BURNABY,
              website: 'https://www.burnaby.ca/recreation',
            }, prisma);

            const result = await upsertActivity({
              title: stripHtml(title),
              description: stripHtml(desc) || undefined,
              startTime: new Date(),
              venueId,
              category: inferCategory(title, desc),
              languages: ['English'],
              isFree: true,
              registrationType: RegistrationType.ONLINE,
              registrationUrl: fullLink,
              sourceUrl: fullLink + `#${encodeURIComponent(title.slice(0, 30))}`,
              sourceName: SOURCE_NAME,
              source: DataSource.COMMUNITY_CENTRE,
              isAppropriateForSeniors: true,
            }, prisma);

            if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
            else if (result === 'updated') { stats.updated++; stats.saved++; }
            else stats.skipped++;
          } catch (err) {
            stats.errors++;
          }
        })();
      });

      await sleep(2000);
    } catch (err) {
      log('warn', `  burnaby.ca failed ${url}: ${(err as Error).message}`);
      stats.errors++;
    }
  }
}

// ─── Burnaby seniors services ──────────────────────────────────────────────

async function scrapeBurnabySeniors(stats: ScraperStats): Promise<void> {
  const seniorPages = [
    'https://www.burnaby.ca/services-and-payments/seniors-and-family-support',
    'https://www.burnaby.ca/recreation-and-arts/activities-and-registration',
  ];

  for (const url of seniorPages) {
    log('info', `  Seniors page: ${url}`);
    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 2000,
        fetchTimeout: 20_000,
      });
      if (usedPlaywright) log('info', `    → used Playwright`);
      const $ = cheerio.load(html);

      // Extract any links to specific programs
      const programs: Array<{name: string; href: string; desc: string}> = [];
      $('a[href*="program"], a[href*="activity"], a[href*="senior"], a[href*="recreation"]').each((_, el) => {
        const name = $(el).text().trim();
        const href = $(el).attr('href') || '';
        const desc = $(el).closest('li, p, div').text().trim();

        if (name && name.length > 5 && name.length < 100) {
          const fullHref = href.startsWith('http') ? href : `https://www.burnaby.ca${href}`;
          programs.push({ name: stripHtml(name), href: fullHref, desc: stripHtml(desc) });
        }
      });

      log('info', `  Found ${programs.length} program links`);

      for (const prog of programs) {
        if (!isSeniorRelevant(prog.name, prog.desc)) continue;

        try {
          const venueId = await upsertVenue({
            name: 'Burnaby Seniors Services',
            address: 'Burnaby, BC',
            region: Region.BURNABY,
            website: 'https://www.burnaby.ca',
          }, prisma);

          const result = await upsertActivity({
            title: prog.name,
            description: prog.desc.slice(0, 500) || undefined,
            startTime: new Date(),
            venueId,
            category: inferCategory(prog.name, prog.desc),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: prog.href,
            sourceUrl: prog.href + `#${encodeURIComponent(prog.name.slice(0, 20))}`,
            sourceName: SOURCE_NAME,
            source: DataSource.COMMUNITY_CENTRE,
            isAppropriateForSeniors: true,
          }, prisma);

          if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${prog.name}`); }
          else if (result === 'updated') { stats.updated++; stats.saved++; }
          else stats.skipped++;
        } catch (err) {
          stats.errors++;
        }
      }

      await sleep(2000);
    } catch (err) {
      log('warn', `  Seniors page failed ${url}: ${(err as Error).message}`);
    }
  }
}

// ─── Main export ───────────────────────────────────────────────────────────

export async function scrapeBurnabyRecreation(): Promise<ScraperStats> {
  log('info', '═══ Burnaby Recreation ═══');
  const stats = emptyStats(SOURCE_NAME);

  try {
    await scrapeWebTrac(stats);
  } catch (err) {
    log('err', `WebTrac failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeBurnabyCa(stats);
  } catch (err) {
    log('err', `burnaby.ca failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeBurnabySeniors(stats);
  } catch (err) {
    log('err', `Seniors scraper failed: ${(err as Error).message}`);
    stats.errors++;
  }

  await closeBrowser();
  log('info', `  Done: created=${stats.created} updated=${stats.updated} errors=${stats.errors}`);
  return stats;
}

// ─── Standalone run ────────────────────────────────────────────────────────

if (process.argv[1]?.includes('burnaby-recreation')) {
  scrapeBurnabyRecreation()
    .then(s => { console.log('\nResult:', s); })
    .catch(console.error)
    .finally(() => prisma.$disconnect());
}
