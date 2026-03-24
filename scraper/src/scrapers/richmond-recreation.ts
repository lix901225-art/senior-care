/**
 * Richmond Community Centres & Recreation Scraper
 *
 * Sources:
 * 1. richmond.ca/parks/rec — recreation programs
 * 2. ActiveNet Richmond registration portal
 * 3. Richmond Oval programs
 * 4. Chinese-language community programs in Richmond
 *
 * Richmond has the highest Chinese-speaking senior population in Metro Vancouver.
 * Special focus on Mandarin/Cantonese programs.
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import * as cheerio from 'cheerio';
import {
  fetchText, fetchJson, sleep, stripHtml,
  inferCategory, isSeniorRelevant,
  upsertVenue, upsertActivity,
  ScraperStats, emptyStats,
} from './activity-helpers.js';
import { fetchWithFallback, searchActiveNetWithPlaywright, closeBrowser } from './playwright-utils.js';

const prisma = new PrismaClient();
const SOURCE_NAME = 'Richmond Recreation';
const LOG_PREFIX = '[richmond]';

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const C = level === 'ok' ? '\x1b[32m' : level === 'warn' ? '\x1b[33m' : level === 'err' ? '\x1b[31m' : '\x1b[36m';
  console.log(`\x1b[90m${ts}\x1b[0m ${C}${LOG_PREFIX}\x1b[0m ${msg}`);
}

// Richmond community centres with coordinates
const RICHMOND_CENTRES = [
  {
    name: 'Minoru Centre for Active Living',
    nameZh: '米诺活力生活中心',
    address: '7191 Minoru Blvd, Richmond, BC V6Y 1Z1',
    lat: 49.1666, lng: -123.1430,
    phone: '604-276-4300',
    website: 'https://www.richmond.ca/parks/rec/minoru.htm',
    hasChinese: true,
  },
  {
    name: 'Broadmoor Community Centre',
    nameZh: '博德摩尔社区中心',
    address: '7833 Broadmoor Blvd, Richmond, BC V7A 4S4',
    lat: 49.1354, lng: -123.1282,
    phone: '604-276-4300',
    website: 'https://www.richmond.ca/parks/rec',
    hasChinese: true,
  },
  {
    name: 'Thompson Community Centre',
    nameZh: '汤普森社区中心',
    address: '7700 Minoru Gate, Richmond, BC V6Y 1R8',
    lat: 49.1663, lng: -123.1508,
    phone: '604-276-4300',
    website: 'https://www.richmond.ca/parks/rec',
    hasChinese: true,
  },
  {
    name: 'Gateway Theatre',
    nameZh: '门户剧院',
    address: '6500 Gilbert Rd, Richmond, BC V7C 3V4',
    lat: 49.1699, lng: -123.1603,
    phone: '604-270-1812',
    website: 'https://www.gatewaytheatre.com',
    hasChinese: false,
  },
  {
    name: 'Steveston Community Centre',
    nameZh: '史蒂夫斯顿社区中心',
    address: '4111 Moncton St, Richmond, BC V7E 3A8',
    lat: 49.1227, lng: -123.1895,
    phone: '604-718-8600',
    website: 'https://www.richmond.ca/parks/rec',
    hasChinese: false,
  },
  {
    name: 'South Arm Community Centre',
    nameZh: '南臂社区中心',
    address: '8880 Williams Rd, Richmond, BC V7A 1G6',
    lat: 49.1369, lng: -123.1549,
    phone: '604-276-4300',
    website: 'https://www.richmond.ca/parks/rec',
    hasChinese: true,
  },
];

// ─── richmond.ca recreation pages ─────────────────────────────────────────

async function scrapeRichmondCa(stats: ScraperStats): Promise<void> {
  // ⚠️  NOTE: richmond.ca URL structure changed in 2024.
  // Working URLs as of 2026-03: /recreation.htm, /events.htm
  // If getting 404, check https://www.richmond.ca for current URL structure.
  // ActiveNet portal (anc.ca.apm.activecommunities.com/richmond) requires JS rendering.
  const pages = [
    'https://www.richmond.ca/recreation.htm',
    'https://www.richmond.ca/events.htm',
    'https://www.richmond.ca/parks-recreation.htm',
    'https://www.richmond.ca/parks.htm',
    'https://www.richmond.ca/seniors.htm',
    'https://www.richmond.ca/health/seniors.htm',
  ];

  for (const url of pages) {
    log('info', `  Fetching: ${url}`);
    try {
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 2500,
        waitForSelector: 'script[type="application/ld+json"], .program-item, a[href*="program"]',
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

            const loc = item.location as Record<string, unknown> | undefined;
            let venueId: string;
            if (loc?.name) {
              const locName = String(loc.name);
              const centre = RICHMOND_CENTRES.find(c =>
                c.name.toLowerCase().includes(locName.toLowerCase().split(' ')[0]) ||
                locName.toLowerCase().includes(c.name.toLowerCase().split(' ')[0])
              );
              venueId = await upsertVenue({
                name: centre?.name || locName,
                address: centre?.address || locName + ', Richmond, BC',
                region: Region.RICHMOND,
                latitude: centre?.lat,
                longitude: centre?.lng,
                phone: centre?.phone,
                website: centre?.website,
                languages: centre?.hasChinese ? ['English', 'Chinese'] : ['English'],
              }, prisma);
            } else {
              venueId = await upsertVenue({
                name: 'Richmond Recreation',
                address: 'Richmond, BC',
                region: Region.RICHMOND,
                website: 'https://www.richmond.ca/parks/rec',
                languages: ['English', 'Chinese'],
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
              sourceUrl: String(item.url || url),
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

      // HTML program links
      const programs: Array<{name: string; href: string; desc: string}> = [];
      $('a[href*="program"], a[href*="activity"], a[href*="senior"], a[href*="class"], a[href*="course"]').each((_, el) => {
        const name = $(el).text().trim();
        const href = $(el).attr('href') || '';
        const desc = $(el).closest('li, p, td, div').text().trim();
        if (name && name.length > 5 && name.length < 120) {
          const fullHref = href.startsWith('http') ? href : `https://www.richmond.ca${href}`;
          programs.push({ name: stripHtml(name), href: fullHref, desc: stripHtml(desc) });
        }
      });

      log('info', `  Found ${programs.length} program links on ${url}`);

      for (const prog of programs) {
        if (!isSeniorRelevant(prog.name, prog.desc)) continue;

        try {
          const venueId = await upsertVenue({
            name: 'Richmond Recreation',
            address: 'Richmond, BC',
            region: Region.RICHMOND,
            website: 'https://www.richmond.ca/parks/rec',
            languages: ['English', 'Chinese'],
          }, prisma);

          const result = await upsertActivity({
            title: prog.name,
            description: prog.desc.slice(0, 500) || undefined,
            startTime: new Date(),
            venueId,
            category: inferCategory(prog.name, prog.desc),
            languages: prog.desc.toLowerCase().includes('chinese') || prog.desc.includes('中文') ? ['English', 'Chinese'] : ['English'],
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
      log('warn', `  richmond.ca failed ${url}: ${(err as Error).message}`);
      stats.errors++;
    }
  }
}

// ─── ActiveNet Richmond API ────────────────────────────────────────────────

async function processActiveNetResults(
  items: Array<{ name: string; location: string; date: string; fee: string; link: string }>,
  BASE: string,
  stats: ScraperStats,
): Promise<void> {
  for (const item of items) {
    if (!item.name || item.name.length < 3) continue;
    if (!isSeniorRelevant(item.name, item.location)) continue;

    try {
      const centre = RICHMOND_CENTRES.find(c =>
        item.location.toLowerCase().includes(c.name.toLowerCase().split(' ')[0])
      );
      const venueId = await upsertVenue({
        name: centre?.name || item.location || 'Richmond Recreation Centre',
        address: centre?.address || (item.location ? item.location + ', Richmond, BC' : 'Richmond, BC'),
        region: Region.RICHMOND,
        latitude: centre?.lat,
        longitude: centre?.lng,
        phone: centre?.phone,
        website: centre?.website || 'https://www.richmond.ca/parks/rec',
        languages: centre?.hasChinese ? ['English', 'Chinese'] : ['English'],
      }, prisma);

      const isFree = !item.fee || item.fee === '$0.00' || item.fee.toLowerCase().includes('free');
      const startDate = item.date ? new Date(item.date) : new Date();
      const fullLink = item.link.startsWith('http') ? item.link : `${BASE}${item.link}`;

      const result = await upsertActivity({
        title: item.name,
        startTime: !isNaN(startDate.getTime()) ? startDate : new Date(),
        venueId,
        category: inferCategory(item.name, item.location),
        languages: ['English'],
        isFree,
        price: isFree ? undefined : parseFloat(item.fee.replace(/[^0-9.]/g, '')) || undefined,
        priceNote: isFree ? undefined : item.fee,
        registrationType: RegistrationType.ONLINE,
        registrationUrl: fullLink,
        sourceUrl: fullLink + `#${encodeURIComponent(item.name.slice(0, 20))}`,
        sourceName: SOURCE_NAME,
        source: DataSource.COMMUNITY_CENTRE,
        isAppropriateForSeniors: true,
      }, prisma);

      if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${item.name}`); }
      else if (result === 'updated') { stats.updated++; stats.saved++; }
      else stats.skipped++;
    } catch (err) {
      stats.errors++;
    }
  }
}

async function scrapeActiveNetRichmond(stats: ScraperStats): Promise<void> {
  const BASE = 'https://anc.ca.apm.activecommunities.com/richmond';
  const keywords = ['senior', '55 plus', 'tai chi', 'gentle', 'aquafit', 'balance'];

  for (const kw of keywords) {
    const url = `${BASE}/activity/search?searchText=${encodeURIComponent(kw)}&category_ids=`;
    log('info', `  ActiveNet Richmond: "${kw}"`);

    try {
      // ActiveNet is always JS-rendered — try plain fetch first, then Playwright
      const { html, usedPlaywright } = await fetchWithFallback(url, {
        waitMs: 4000,
        waitForSelector: '.activity-result, .an-activity, .search-result-item, tr.activity-row, [class*="ActivityCard"]',
        fetchTimeout: 20_000,
      });

      const $ = cheerio.load(html);
      const htmlItems: Array<{ name: string; location: string; date: string; fee: string; link: string }> = [];

      $('.activity-result, .an-activity, .search-result-item, tr.activity-row').each((_, el) => {
        const name = $(el).find('.activity-name, .activity-title, td:first-child').first().text().trim();
        const location = $(el).find('.activity-location, .facility-name, .location').first().text().trim();
        const date = $(el).find('.activity-date, .date-range, .schedule').first().text().trim();
        const fee = $(el).find('.activity-fee, .fee, .price').first().text().trim();
        const link = $(el).find('a').first().attr('href') || BASE;
        if (name && name.length > 3) htmlItems.push({ name, location, date, fee, link });
      });

      if (htmlItems.length > 0) {
        log('info', `  Found ${htmlItems.length} items${usedPlaywright ? ' (Playwright)' : ''}`);
        await processActiveNetResults(htmlItems, BASE, stats);
      } else {
        // HTML parsing got nothing — use Playwright-specific ActiveNet parser
        log('info', `  No HTML results, using Playwright ActiveNet search for "${kw}"`);
        const pwResults = await searchActiveNetWithPlaywright(BASE, kw);
        log('info', `  Playwright ActiveNet: ${pwResults.length} results for "${kw}"`);
        await processActiveNetResults(pwResults, BASE, stats);
      }

      await sleep(3000);
    } catch (err) {
      log('warn', `  ActiveNet failed for "${kw}": ${(err as Error).message}`);
      stats.errors++;
    }
  }
}

// ─── Chinese community organizations in Richmond ───────────────────────────

async function scrapeRichmondChineseOrgs(stats: ScraperStats): Promise<void> {
  const orgs = [
    {
      url: 'https://www.successbc.ca/service-locations/richmond-offices/',
      name: 'SUCCESS Richmond',
      source: DataSource.CHINESE_ORGANIZATION,
    },
    {
      url: 'https://www.chinesecrc.com/events/',
      name: 'Chinese Cultural Centre Richmond',
      source: DataSource.CHINESE_ORGANIZATION,
    },
    {
      url: 'https://www.richmondcentreforseniors.ca/programs',
      name: 'Richmond Centre for Seniors',
      source: DataSource.SENIORS_CENTRE,
    },
  ];

  for (const org of orgs) {
    log('info', `  Chinese org: ${org.url}`);
    try {
      const html = await fetchText(org.url, { timeout: 20_000 });
      const $ = cheerio.load(html);

      // JSON-LD
      const jsonMatches = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];
      for (const block of jsonMatches) {
        try {
          const json = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
          const data: unknown = JSON.parse(json);
          const items: Record<string, unknown>[] = (Array.isArray(data) ? data : [data]) as Record<string, unknown>[];
          for (const item of items) {
            if (item['@type'] !== 'Event') continue;
            const title = stripHtml(String(item.name || ''));
            if (!title) continue;
            const startDate = item.startDate ? new Date(String(item.startDate)) : new Date();
            const evtUrl = String(item.url || org.url);

            const venueId = await upsertVenue({
              name: org.name,
              address: 'Richmond, BC',
              region: Region.RICHMOND,
              website: org.url,
              languages: ['English', 'Chinese'],
            }, prisma);

            const result = await upsertActivity({
              title,
              startTime: !isNaN(startDate.getTime()) ? startDate : new Date(),
              venueId,
              category: inferCategory(title, ''),
              languages: ['English', 'Chinese'],
              isFree: true,
              registrationType: RegistrationType.NOT_REQUIRED,
              sourceUrl: evtUrl,
              sourceName: org.name,
              source: org.source,
              isAppropriateForSeniors: true,
            }, prisma);

            if (result === 'created') { stats.created++; stats.saved++; log('ok', `  ✓ ${title}`); }
            else if (result === 'updated') { stats.updated++; stats.saved++; }
            else stats.skipped++;
          }
        } catch { /* skip */ }
      }

      await sleep(2000);
    } catch (err) {
      log('warn', `  ${org.name} failed: ${(err as Error).message}`);
    }
  }
}

// ─── Main export ───────────────────────────────────────────────────────────

export async function scrapeRichmondRecreation(): Promise<ScraperStats> {
  log('info', '═══ Richmond Community Centres & Recreation ═══');
  const stats = emptyStats(SOURCE_NAME);

  try {
    await scrapeRichmondCa(stats);
  } catch (err) {
    log('err', `richmond.ca failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeActiveNetRichmond(stats);
  } catch (err) {
    log('err', `ActiveNet failed: ${(err as Error).message}`);
    stats.errors++;
  }

  try {
    await scrapeRichmondChineseOrgs(stats);
  } catch (err) {
    log('err', `Chinese orgs failed: ${(err as Error).message}`);
    stats.errors++;
  }

  await closeBrowser();
  log('info', `  Done: created=${stats.created} updated=${stats.updated} errors=${stats.errors}`);
  return stats;
}

// ─── Standalone run ────────────────────────────────────────────────────────

if (process.argv[1]?.includes('richmond-recreation')) {
  scrapeRichmondRecreation()
    .then(s => { console.log('\nResult:', s); })
    .catch(console.error)
    .finally(() => prisma.$disconnect());
}
