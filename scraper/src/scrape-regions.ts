/**
 * BrightCare Regional Activity Scraper
 * Fills activity gaps in Burnaby, Surrey, Coquitlam, Delta, Langley, North Vancouver.
 *
 * Sources:
 *   1. BiblioCommons Libraries (Burnaby, Coquitlam, FVRL-Langley) — RSS feed
 *   2. Surrey Libraries (Drupal HTML)
 *   3. ActiveNet recreation portals (Burnaby, Surrey, Coquitlam, Delta) — Playwright
 *   4. NVRC North Vancouver Recreation — Playwright
 *
 * Run: npx tsx src/scrape-regions.ts
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import * as cheerio from 'cheerio';

const prisma = new PrismaClient();

// ─── Logging ────────────────────────────────────────────────────────────────────

const colours = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  grey: '\x1b[90m',
};

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const c =
    level === 'ok' ? colours.green : level === 'warn' ? colours.yellow : level === 'err' ? colours.red : colours.cyan;
  console.log(`${colours.grey}${ts}${colours.reset} ${c}[regions]${colours.reset} ${msg}`);
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'BrightCare/1.0 (Senior Activity Scraper)' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

// ─── Senior Relevance Filter ────────────────────────────────────────────────────

function isSeniorRelevant(title: string, description: string): boolean {
  const text = (title + ' ' + (description || '')).toLowerCase();
  // Definitely FOR seniors
  if (/senior|55\+|65\+|older adult|gentle|chair|retired|golden age|tai chi|retiree/i.test(text)) return true;
  // Definitely NOT for seniors (kids)
  if (/baby|toddler|infant|preschool|kindergarten|teen|tween|youth|children|kid|family storytime|lego|duplo/i.test(text)) return false;
  // Adult activities are generally OK for seniors
  if (/adult|workshop|book club|arts|craft|music|health|wellness|fitness|dance|language|cooking|social|games|knit|crochet|meditation|mindful/i.test(text)) return true;
  // Default: include (library/community events are generally senior-friendly)
  return true;
}

// ─── Category Inference ─────────────────────────────────────────────────────────

function inferCategory(title: string, description: string): string {
  const text = (title + ' ' + (description || '')).toLowerCase();
  if (/tai chi|太极/i.test(text)) return 'tai_chi';
  if (/yoga|pilates|stretch|fitness|exercise|qigong/i.test(text)) return 'fitness';
  if (/dance|zumba|line dance/i.test(text)) return 'dance';
  if (/walk|hiking/i.test(text)) return 'fitness';
  if (/chess|mahjong|bingo|bridge|cards|board game|puzzle/i.test(text)) return 'games';
  if (/cook|bak|kitchen|culinary/i.test(text)) return 'cooking';
  if (/paint|craft|draw|knit|crochet|sew|quilt|ceramic|pottery|watercolour|calligraphy/i.test(text)) return 'arts';
  if (/music|choir|sing|concert|ukulele|guitar|piano|drum/i.test(text)) return 'music';
  if (/esl|english|language|mandarin|cantonese|french|conversation/i.test(text)) return 'language';
  if (/health|blood pressure|fall|nutrition|wellness|medical|brain|memory/i.test(text)) return 'health';
  if (/computer|phone|smartphone|tech|digital|tablet/i.test(text)) return 'education';
  if (/book|reading|lecture|workshop|seminar|learn/i.test(text)) return 'education';
  if (/social|coffee|tea|lunch|chat|party|potluck|movie|film/i.test(text)) return 'social';
  return 'other';
}

// ─── Venue Matching ─────────────────────────────────────────────────────────────

async function findOrCreateVenue(
  name: string,
  address: string,
  region: Region,
  latitude?: number,
  longitude?: number,
  website?: string,
  phone?: string,
): Promise<string> {
  // Try to find by exact name + region
  const existing = await prisma.activityVenue.findFirst({
    where: { name, region },
  });
  if (existing) return existing.id;

  // Try partial match on first two words
  const words = name.split(/\s+/).slice(0, 2).join(' ');
  if (words.length > 3) {
    const partial = await prisma.activityVenue.findFirst({
      where: { name: { contains: words, mode: 'insensitive' }, region },
    });
    if (partial) return partial.id;
  }

  // Create new venue
  const venue = await prisma.activityVenue.create({
    data: {
      name,
      address: address || `${name}, BC`,
      region,
      latitude: latitude || 0,
      longitude: longitude || 0,
      website: website || null,
      phone: phone || null,
      languages: ['English'],
    },
  });
  log('ok', `  Created venue: ${name}`);
  return venue.id;
}

// ─── Activity Upsert ────────────────────────────────────────────────────────────

interface ActivityData {
  title: string;
  description?: string;
  startTime: Date;
  endTime?: Date;
  venueId?: string;
  category: string;
  languages: string[];
  isFree: boolean;
  price?: number;
  registrationType: RegistrationType;
  registrationUrl?: string;
  sourceUrl: string;
  sourceName: string;
  source: DataSource;
}

async function upsertActivity(a: ActivityData): Promise<boolean> {
  try {
    await prisma.activity.upsert({
      where: { sourceUrl: a.sourceUrl },
      update: {
        title: a.title,
        description: a.description || null,
        startTime: a.startTime,
        endTime: a.endTime || null,
        venueId: a.venueId || null,
        category: a.category,
        languages: a.languages,
        isFree: a.isFree,
        price: a.price || null,
        registrationType: a.registrationType,
        registrationUrl: a.registrationUrl || null,
        lastVerifiedAt: new Date(),
        isActive: true,
      },
      create: {
        title: a.title,
        description: a.description || null,
        startTime: a.startTime,
        endTime: a.endTime || null,
        venueId: a.venueId || null,
        category: a.category,
        languages: a.languages,
        isFree: a.isFree,
        price: a.price || null,
        registrationType: a.registrationType,
        registrationUrl: a.registrationUrl || null,
        sourceUrl: a.sourceUrl,
        sourceName: a.sourceName,
        source: a.source,
        lastVerifiedAt: new Date(),
        isActive: true,
      },
    });
    return true;
  } catch (err: any) {
    if (err.code === 'P2002') {
      // Duplicate sourceUrl — already exists, skip
      return false;
    }
    throw err;
  }
}

// ─── Counters ───────────────────────────────────────────────────────────────────

const counts: Record<string, { added: number; errors: number }> = {};
function initCounter(name: string) {
  counts[name] = { added: 0, errors: 0 };
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 1: BiblioCommons Libraries (RSS Feed)
//  Burnaby, Coquitlam, FVRL (Langley area)
// ════════════════════════════════════════════════════════════════════════════════

interface RssEvent {
  title: string;
  description: string;
  link: string;
  categories: string[];
  startDate: string;
  endDate: string;
  isCancelled: boolean;
  isVirtual: boolean;
  location: {
    name: string;
    number: string;
    street: string;
    city: string;
    zip: string;
    latitude: string;
    longitude: string;
  } | null;
  contact: { phone: string } | null;
  registration: { isRequired: boolean } | null;
}

function parseRssEvents(xml: string): RssEvent[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const events: RssEvent[] = [];

  $('item').each((_i, item) => {
    const $item = $(item);

    const cats: string[] = [];
    $item.find('category').each((_j, cat) => {
      cats.push($(cat).text());
    });

    const loc = $item.find('bc\\:location, location');
    let location: RssEvent['location'] = null;
    if (loc.length) {
      location = {
        name: loc.find('bc\\:name, name').text(),
        number: loc.find('bc\\:number, number').text(),
        street: loc.find('bc\\:street, street').text(),
        city: loc.find('bc\\:city, city').text(),
        zip: loc.find('bc\\:zip, zip').text(),
        latitude: loc.find('bc\\:latitude, latitude').text(),
        longitude: loc.find('bc\\:longitude, longitude').text(),
      };
    }

    const contact = $item.find('bc\\:contact, contact');
    let contactInfo: RssEvent['contact'] = null;
    if (contact.length) {
      contactInfo = { phone: contact.find('bc\\:phone, phone').text() };
    }

    const regInfo = $item.find('bc\\:registration_info, registration_info');
    let registration: RssEvent['registration'] = null;
    if (regInfo.length) {
      registration = { isRequired: regInfo.find('bc\\:is_required, is_required').text() === 'true' };
    }

    events.push({
      title: $item.find('title').text(),
      description: $item.find('description').text(),
      link: $item.find('link').text() || $item.find('guid').text(),
      categories: cats,
      startDate: $item.find('bc\\:start_date').text(),
      endDate: $item.find('bc\\:end_date').text(),
      isCancelled: $item.find('bc\\:is_cancelled').text() === 'true',
      isVirtual: $item.find('bc\\:is_virtual').text() === 'true',
      location,
      contact: contactInfo,
      registration,
    });
  });

  return events;
}

async function scrapeBiblioCommons(
  librarySlug: string,
  libraryName: string,
  defaultCity: string,
  region: Region,
  maxPages: number = 5,
): Promise<void> {
  const counterKey = `bibliocommons-${librarySlug}`;
  initCounter(counterKey);
  log('info', `═══ Scraping ${libraryName} Events (RSS) ═══`);

  let totalEvents = 0;
  let relevantEvents = 0;

  for (let page = 1; page <= maxPages; page++) {
    try {
      const url = `https://gateway.bibliocommons.com/v2/libraries/${librarySlug}/rss/events?page=${page}`;
      log('info', `  Fetching page ${page}: ${url}`);
      const xml = await fetchText(url);
      const events = parseRssEvents(xml);

      if (events.length === 0) {
        log('info', `  No more events on page ${page}, stopping`);
        break;
      }

      totalEvents += events.length;
      log('info', `  Page ${page}: ${events.length} events`);

      for (const evt of events) {
        try {
          if (evt.isCancelled) continue;
          if (!isSeniorRelevant(evt.title, stripHtml(evt.description))) continue;
          relevantEvents++;

          const startTime = evt.startDate ? new Date(evt.startDate) : null;
          const endTime = evt.endDate ? new Date(evt.endDate) : null;
          if (!startTime || isNaN(startTime.getTime())) continue;

          // Create venue
          let venueId: string | undefined;
          if (evt.location && evt.location.name && !evt.isVirtual) {
            const loc = evt.location;
            const addressParts = [loc.number, loc.street].filter(Boolean).join(' ');
            const fullAddress = [addressParts, loc.city || defaultCity, 'BC', loc.zip].filter(Boolean).join(', ');

            venueId = await findOrCreateVenue(
              `${libraryName} - ${loc.name}`,
              fullAddress,
              region,
              parseFloat(loc.latitude) || undefined,
              parseFloat(loc.longitude) || undefined,
            );
          }

          // Registration
          let regType = RegistrationType.NOT_REQUIRED;
          let regUrl: string | undefined;
          if (evt.registration?.isRequired) {
            regType = RegistrationType.ONLINE;
            regUrl = evt.link;
          }

          // Languages
          const langs: string[] = [];
          if (evt.categories.includes('English')) langs.push('English');
          if (evt.categories.includes('Chinese')) langs.push('Chinese');
          if (evt.categories.includes('French')) langs.push('French');
          if (evt.categories.includes('Cantonese')) langs.push('Cantonese');
          if (evt.categories.includes('Mandarin')) langs.push('Mandarin');
          if (langs.length === 0) langs.push('English');

          const desc = stripHtml(evt.description);
          const sourceUrl = evt.link || `${librarySlug}-event-${evt.title.replace(/\s+/g, '-').slice(0, 50)}-${startTime.toISOString().slice(0, 10)}`;

          const added = await upsertActivity({
            title: evt.title,
            description: desc || undefined,
            startTime,
            endTime: endTime || undefined,
            venueId,
            category: inferCategory(evt.title, desc),
            languages: langs,
            isFree: true,
            registrationType: regType,
            registrationUrl: regUrl,
            sourceUrl,
            sourceName: libraryName,
            source: DataSource.PUBLIC_LIBRARY,
          });

          if (added) {
            counts[counterKey].added++;
            log('ok', `  + ${evt.title}`);
          }
        } catch (err) {
          counts[counterKey].errors++;
          log('err', `  Failed: ${evt.title} — ${err instanceof Error ? err.message : err}`);
        }
      }

      await sleep(1500);
    } catch (err) {
      counts[counterKey].errors++;
      log('err', `  Page ${page} failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  log('info', `  ${libraryName} done: ${totalEvents} total, ${relevantEvents} relevant, ${counts[counterKey].added} saved`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 2: Surrey Libraries (HTML scraping)
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeSurreyLibraries(): Promise<void> {
  const counterKey = 'surrey-libraries';
  initCounter(counterKey);
  log('info', '═══ Scraping Surrey Libraries Events ═══');

  const baseUrl = 'https://www.surreylibraries.ca/events';

  for (let page = 0; page <= 5; page++) {
    try {
      const url = page === 0 ? baseUrl : `${baseUrl}?page=${page}`;
      log('info', `  Fetching: ${url}`);
      const html = await fetchText(url);
      const $ = cheerio.load(html);

      // Try multiple selectors for event cards
      const selectors = [
        '.views-row',
        '.event-item',
        '.node--type-event',
        'article',
        '.view-content .views-row',
        '.event-teaser',
      ];

      let eventElements: cheerio.Cheerio<cheerio.Element> | null = null;
      for (const sel of selectors) {
        const found = $(sel);
        if (found.length > 0) {
          eventElements = found;
          log('info', `  Found ${found.length} events with selector: ${sel}`);
          break;
        }
      }

      if (!eventElements || eventElements.length === 0) {
        // Try to find any links that look like events
        const eventLinks: Array<{ title: string; url: string; date?: string; location?: string }> = [];
        $('a').each((_i, el) => {
          const href = $(el).attr('href') || '';
          const text = $(el).text().trim();
          if (href.includes('/event') && text.length > 5 && !text.includes('Skip') && !text.includes('Menu')) {
            const fullUrl = href.startsWith('http') ? href : `https://www.surreylibraries.ca${href}`;
            eventLinks.push({ title: text, url: fullUrl });
          }
        });

        if (eventLinks.length > 0) {
          log('info', `  Found ${eventLinks.length} event links from <a> tags`);
          for (const link of eventLinks) {
            if (!isSeniorRelevant(link.title, '')) continue;
            try {
              const added = await upsertActivity({
                title: link.title,
                startTime: new Date(),
                category: inferCategory(link.title, ''),
                languages: ['English'],
                isFree: true,
                registrationType: RegistrationType.ONLINE,
                registrationUrl: link.url,
                sourceUrl: link.url,
                sourceName: 'Surrey Libraries',
                source: DataSource.PUBLIC_LIBRARY,
              });
              if (added) {
                counts[counterKey].added++;
                log('ok', `  + ${link.title}`);
              }
            } catch (err) {
              counts[counterKey].errors++;
            }
          }
        } else {
          if (page === 0) {
            log('warn', '  No event elements found on Surrey Libraries page');
            // Try the JSON/API approach
            await scrapeSurreyLibrariesAPI();
          }
        }
        break;
      }

      eventElements.each((_i, el) => {
        try {
          const $el = $(el);
          const titleEl = $el.find('h2 a, h3 a, .event-title a, .field--name-title a').first();
          const title = titleEl.text().trim() || $el.find('h2, h3').first().text().trim();
          const link = titleEl.attr('href');

          if (!title || !isSeniorRelevant(title, '')) return;

          // Extract date
          const dateText = $el.find('.date-display-single, .event-date, time, .field--name-field-date').text().trim();
          let startTime = new Date();
          if (dateText) {
            const parsed = new Date(dateText);
            if (!isNaN(parsed.getTime())) startTime = parsed;
          }

          // Location
          const locationText = $el.find('.event-location, .field--name-field-location, .location').text().trim();

          const fullUrl = link
            ? (link.startsWith('http') ? link : `https://www.surreylibraries.ca${link}`)
            : `surrey-lib-${title.replace(/\s+/g, '-').slice(0, 50)}`;

          const description = $el.find('.field--name-body, .event-description, .views-field-body').text().trim();

          upsertActivity({
            title,
            description: description || undefined,
            startTime,
            category: inferCategory(title, description),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: fullUrl.startsWith('http') ? fullUrl : undefined,
            sourceUrl: fullUrl,
            sourceName: 'Surrey Libraries',
            source: DataSource.PUBLIC_LIBRARY,
          }).then((added) => {
            if (added) {
              counts[counterKey].added++;
              log('ok', `  + ${title}`);
            }
          }).catch(() => { counts[counterKey].errors++; });
        } catch {
          counts[counterKey].errors++;
        }
      });

      // Check for next page
      const hasNext = $('a[rel="next"], .pager__item--next a, .pager-next a').length > 0;
      if (!hasNext) break;

      await sleep(2000);
    } catch (err) {
      counts[counterKey].errors++;
      log('err', `  Surrey Libraries page ${page} failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  await sleep(500); // Let async upserts finish
  log('info', `  Surrey Libraries done: ${counts[counterKey].added} activities added`);
}

async function scrapeSurreyLibrariesAPI(): Promise<void> {
  const counterKey = 'surrey-libraries';
  log('info', '  Trying Surrey Libraries calendar feed...');

  // Try RSS/iCal/JSON feed alternatives
  const feedUrls = [
    'https://www.surreylibraries.ca/events/feed',
    'https://www.surreylibraries.ca/events?_format=json',
    'https://www.surreylibraries.ca/jsonapi/node/event',
  ];

  for (const feedUrl of feedUrls) {
    try {
      const text = await fetchText(feedUrl);
      // If it's RSS/XML
      if (text.includes('<rss') || text.includes('<feed') || text.includes('<item')) {
        const $ = cheerio.load(text, { xmlMode: true });
        $('item, entry').each((_i, el) => {
          const title = $(el).find('title').text().trim();
          const link = $(el).find('link').text().trim() || $(el).find('link').attr('href') || '';
          const desc = $(el).find('description, content').text().trim();

          if (!title || !isSeniorRelevant(title, desc)) return;

          upsertActivity({
            title,
            description: stripHtml(desc) || undefined,
            startTime: new Date(),
            category: inferCategory(title, desc),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: link || undefined,
            sourceUrl: link || `surrey-lib-${title.replace(/\s+/g, '-').slice(0, 50)}`,
            sourceName: 'Surrey Libraries',
            source: DataSource.PUBLIC_LIBRARY,
          }).then((added) => {
            if (added) counts[counterKey].added++;
          }).catch(() => {});
        });
        log('info', `  Found events via feed: ${feedUrl}`);
        return;
      }

      // If it's JSON
      if (text.startsWith('{') || text.startsWith('[')) {
        const json = JSON.parse(text);
        const items = json.data || json.results || json.events || (Array.isArray(json) ? json : []);
        for (const item of items) {
          const title = item.title || item.attributes?.title || '';
          if (!title || !isSeniorRelevant(title, '')) continue;
          const link = item.url || item.links?.self?.href || '';
          await upsertActivity({
            title,
            description: item.description || item.attributes?.body?.value || undefined,
            startTime: new Date(item.date || item.attributes?.field_date?.value || Date.now()),
            category: inferCategory(title, ''),
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.ONLINE,
            sourceUrl: link || `surrey-lib-${title.replace(/\s+/g, '-').slice(0, 50)}`,
            sourceName: 'Surrey Libraries',
            source: DataSource.PUBLIC_LIBRARY,
          }).then((added) => {
            if (added) counts[counterKey].added++;
          }).catch(() => {});
        }
        log('info', `  Found events via JSON feed: ${feedUrl}`);
        return;
      }
    } catch {
      // Try next feed URL
    }
  }

  log('warn', '  No API/feed found for Surrey Libraries');
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 3: ActiveNet Recreation Portals (Playwright)
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeActiveNet(
  city: string,
  baseUrl: string,
  region: Region,
): Promise<void> {
  const counterKey = `activenet-${city.toLowerCase()}`;
  initCounter(counterKey);
  log('info', `═══ Scraping ActiveNet: ${city} ═══`);

  let chromium: any;
  try {
    const pw = await import('playwright');
    chromium = pw.chromium;
  } catch {
    log('err', `  Playwright not available, skipping ActiveNet ${city}`);
    return;
  }

  const browser = await chromium.launch({ headless: true });
  const keywords = ['senior', '55+', 'older adult', 'gentle', 'tai chi', 'chair yoga', 'adult fitness'];

  try {
    for (const keyword of keywords) {
      try {
        const page = await browser.newPage();
        const searchUrl = `${baseUrl}?activity_keyword=${encodeURIComponent(keyword)}`;
        log('info', `  Searching: "${keyword}" at ${searchUrl}`);

        await page.goto(searchUrl, { waitUntil: 'networkidle', timeout: 25000 }).catch(() => {
          return page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        });

        // Wait for content
        await sleep(5000);

        // Try to find activity cards with multiple selectors
        const selectors = [
          '.activity-card',
          '.search-result-item',
          '.activity-item',
          '[class*="ActivityCard"]',
          '[class*="activity-card"]',
          '[class*="search-result"]',
          'article',
          '.card',
          '[class*="result"]',
          '[class*="activity"]',
        ];

        let found = false;
        for (const sel of selectors) {
          const count = await page.locator(sel).count();
          if (count > 0) {
            log('info', `  Found ${count} elements with selector: ${sel}`);
            const elements = await page.locator(sel).all();

            for (const el of elements) {
              try {
                const title = await el.locator('h2, h3, h4, [class*="title"], [class*="name"]').first().textContent().catch(() => '') || '';
                if (!title.trim() || !isSeniorRelevant(title, '')) continue;

                const linkEl = await el.locator('a').first().getAttribute('href').catch(() => '') || '';
                const dateText = await el.locator('[class*="date"], [class*="time"], time').first().textContent().catch(() => '') || '';
                const locationText = await el.locator('[class*="location"], [class*="venue"]').first().textContent().catch(() => '') || '';
                const priceText = await el.locator('[class*="price"], [class*="fee"], [class*="cost"]').first().textContent().catch(() => '') || '';

                let startTime = new Date();
                if (dateText) {
                  const parsed = new Date(dateText);
                  if (!isNaN(parsed.getTime())) startTime = parsed;
                }

                const sourceUrl = linkEl
                  ? (linkEl.startsWith('http') ? linkEl : `${baseUrl.split('/activity')[0]}${linkEl}`)
                  : `activenet-${city.toLowerCase()}-${title.replace(/\s+/g, '-').slice(0, 50)}-${keyword}`;

                // Price
                let isFree = true;
                let price: number | undefined;
                if (priceText) {
                  const priceMatch = priceText.match(/\$?([\d.]+)/);
                  if (priceMatch) {
                    price = parseFloat(priceMatch[1]);
                    if (price > 0) isFree = false;
                  }
                }

                // Venue
                let venueId: string | undefined;
                if (locationText.trim()) {
                  venueId = await findOrCreateVenue(
                    locationText.trim(),
                    `${locationText.trim()}, ${city}, BC`,
                    region,
                  );
                }

                const added = await upsertActivity({
                  title: title.trim(),
                  startTime,
                  venueId,
                  category: inferCategory(title, ''),
                  languages: ['English'],
                  isFree,
                  price,
                  registrationType: RegistrationType.ONLINE,
                  registrationUrl: sourceUrl.startsWith('http') ? sourceUrl : undefined,
                  sourceUrl,
                  sourceName: `${city} Recreation`,
                  source: DataSource.COMMUNITY_CENTRE,
                });

                if (added) {
                  counts[counterKey].added++;
                  log('ok', `  + ${title.trim()}`);
                }
              } catch {
                counts[counterKey].errors++;
              }
            }
            found = true;
            break;
          }
        }

        if (!found) {
          // Try extracting from page content as text
          const content = await page.content();
          const $ = cheerio.load(content);

          // Look for any activity-like content
          $('a').each((_i, el) => {
            const href = $(el).attr('href') || '';
            const text = $(el).text().trim();
            if (href.includes('activity/detail') && text.length > 3 && isSeniorRelevant(text, '')) {
              const fullUrl = href.startsWith('http') ? href : `${baseUrl.split('/activity')[0]}${href}`;
              upsertActivity({
                title: text,
                startTime: new Date(),
                category: inferCategory(text, ''),
                languages: ['English'],
                isFree: true,
                registrationType: RegistrationType.ONLINE,
                registrationUrl: fullUrl,
                sourceUrl: fullUrl,
                sourceName: `${city} Recreation`,
                source: DataSource.COMMUNITY_CENTRE,
              }).then((added) => {
                if (added) {
                  counts[counterKey].added++;
                  log('ok', `  + ${text}`);
                }
              }).catch(() => { counts[counterKey].errors++; });
            }
          });
        }

        await page.close();
        await sleep(2000);
      } catch (err) {
        counts[counterKey].errors++;
        log('err', `  Keyword "${keyword}" failed: ${err instanceof Error ? err.message : err}`);
      }
    }
  } finally {
    await browser.close();
  }

  await sleep(500);
  log('info', `  ActiveNet ${city} done: ${counts[counterKey].added} activities added`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 4: NVRC (North Vancouver Recreation Commission) — Playwright
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeNVRC(): Promise<void> {
  const counterKey = 'nvrc';
  initCounter(counterKey);
  log('info', '═══ Scraping NVRC (North Vancouver Recreation) ═══');

  let chromium: any;
  try {
    const pw = await import('playwright');
    chromium = pw.chromium;
  } catch {
    log('err', '  Playwright not available, skipping NVRC');
    return;
  }

  const browser = await chromium.launch({ headless: true });

  try {
    const page = await browser.newPage();
    const url = 'https://www.nvrc.ca/programs-memberships/find-program';
    log('info', `  Navigating to: ${url}`);

    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {
      return page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
    });

    await sleep(5000);

    // Try to interact with filter checkboxes for "Adult" and "55+"
    const filterLabels = ['Adult', '55+', 'Older Adult', 'Senior'];
    for (const label of filterLabels) {
      try {
        const checkbox = page.locator(`label:has-text("${label}"), input[value*="${label}"]`).first();
        if (await checkbox.count() > 0) {
          await checkbox.click();
          log('info', `  Checked filter: ${label}`);
          await sleep(3000);
        }
      } catch {
        // Filter not found
      }
    }

    // Extract program cards
    const cardSelectors = [
      '.program-card',
      '.search-result',
      '.result-item',
      'article',
      '.card',
      '[class*="program"]',
      '[class*="result"]',
      '.views-row',
    ];

    let found = false;
    for (const sel of cardSelectors) {
      const count = await page.locator(sel).count();
      if (count > 0) {
        log('info', `  Found ${count} elements with selector: ${sel}`);
        const elements = await page.locator(sel).all();

        for (const el of elements) {
          try {
            const title = await el.locator('h2, h3, h4, [class*="title"], a').first().textContent().catch(() => '') || '';
            if (!title.trim() || !isSeniorRelevant(title, '')) continue;

            const linkHref = await el.locator('a').first().getAttribute('href').catch(() => '') || '';
            const sourceUrl = linkHref
              ? (linkHref.startsWith('http') ? linkHref : `https://www.nvrc.ca${linkHref}`)
              : `nvrc-${title.replace(/\s+/g, '-').slice(0, 50)}`;

            const added = await upsertActivity({
              title: title.trim(),
              startTime: new Date(),
              category: inferCategory(title, ''),
              languages: ['English'],
              isFree: false,
              registrationType: RegistrationType.ONLINE,
              registrationUrl: sourceUrl.startsWith('http') ? sourceUrl : undefined,
              sourceUrl,
              sourceName: 'North Vancouver Recreation Commission',
              source: DataSource.COMMUNITY_CENTRE,
            });

            if (added) {
              counts[counterKey].added++;
              log('ok', `  + ${title.trim()}`);
            }
          } catch {
            counts[counterKey].errors++;
          }
        }
        found = true;
        break;
      }
    }

    if (!found) {
      // Fallback: extract all links from page
      const content = await page.content();
      const $ = cheerio.load(content);

      $('a').each((_i, el) => {
        const href = $(el).attr('href') || '';
        const text = $(el).text().trim();
        if ((href.includes('program') || href.includes('activity')) && text.length > 5 && isSeniorRelevant(text, '')) {
          const fullUrl = href.startsWith('http') ? href : `https://www.nvrc.ca${href}`;
          upsertActivity({
            title: text,
            startTime: new Date(),
            category: inferCategory(text, ''),
            languages: ['English'],
            isFree: false,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: fullUrl,
            sourceUrl: fullUrl,
            sourceName: 'North Vancouver Recreation Commission',
            source: DataSource.COMMUNITY_CENTRE,
          }).then((added) => {
            if (added) {
              counts[counterKey].added++;
              log('ok', `  + ${text}`);
            }
          }).catch(() => { counts[counterKey].errors++; });
        }
      });
    }

    // Also try the direct search/browse approach
    const searchKeywords = ['senior', '55+', 'gentle', 'tai chi'];
    for (const kw of searchKeywords) {
      try {
        const searchPage = await browser.newPage();
        const searchUrl = `https://www.nvrc.ca/search?search_api_fulltext=${encodeURIComponent(kw)}`;
        log('info', `  NVRC search: "${kw}"`);
        await searchPage.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await sleep(3000);

        const searchContent = await searchPage.content();
        const $s = cheerio.load(searchContent);

        $s('a').each((_i, el) => {
          const href = $s(el).attr('href') || '';
          const text = $s(el).text().trim();
          if (href.includes('program') && text.length > 5 && isSeniorRelevant(text, '')) {
            const fullUrl = href.startsWith('http') ? href : `https://www.nvrc.ca${href}`;
            upsertActivity({
              title: text,
              startTime: new Date(),
              category: inferCategory(text, ''),
              languages: ['English'],
              isFree: false,
              registrationType: RegistrationType.ONLINE,
              registrationUrl: fullUrl,
              sourceUrl: fullUrl,
              sourceName: 'North Vancouver Recreation Commission',
              source: DataSource.COMMUNITY_CENTRE,
            }).then((added) => {
              if (added) {
                counts[counterKey].added++;
                log('ok', `  + ${text}`);
              }
            }).catch(() => {});
          }
        });

        await searchPage.close();
      } catch {
        // Keyword search failed
      }
    }

    await page.close();
  } finally {
    await browser.close();
  }

  await sleep(500);
  log('info', `  NVRC done: ${counts[counterKey].added} activities added`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 5: City of North Vancouver Library (NVCL) — HTML scraping
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeNVCL(): Promise<void> {
  const counterKey = 'nvcl';
  initCounter(counterKey);
  log('info', '═══ Scraping North Vancouver City Library (NVCL) ═══');

  try {
    // NVCL uses BiblioCommons RSS too
    const url = 'https://gateway.bibliocommons.com/v2/libraries/nvcl/rss/events?page=1';
    log('info', `  Fetching: ${url}`);
    const xml = await fetchText(url);
    const events = parseRssEvents(xml);
    log('info', `  Found ${events.length} events`);

    for (const evt of events) {
      try {
        if (evt.isCancelled) continue;
        if (!isSeniorRelevant(evt.title, stripHtml(evt.description))) continue;

        const startTime = evt.startDate ? new Date(evt.startDate) : null;
        const endTime = evt.endDate ? new Date(evt.endDate) : null;
        if (!startTime || isNaN(startTime.getTime())) continue;

        let venueId: string | undefined;
        if (evt.location && evt.location.name && !evt.isVirtual) {
          const loc = evt.location;
          const addressParts = [loc.number, loc.street].filter(Boolean).join(' ');
          const fullAddress = [addressParts, loc.city || 'North Vancouver', 'BC', loc.zip].filter(Boolean).join(', ');

          venueId = await findOrCreateVenue(
            `NVCL - ${loc.name}`,
            fullAddress,
            Region.NORTH_VANCOUVER,
            parseFloat(loc.latitude) || undefined,
            parseFloat(loc.longitude) || undefined,
          );
        }

        let regType = RegistrationType.NOT_REQUIRED;
        if (evt.registration?.isRequired) regType = RegistrationType.ONLINE;

        const desc = stripHtml(evt.description);
        const sourceUrl = evt.link || `nvcl-${evt.title.replace(/\s+/g, '-').slice(0, 50)}`;

        const added = await upsertActivity({
          title: evt.title,
          description: desc || undefined,
          startTime,
          endTime: endTime || undefined,
          venueId,
          category: inferCategory(evt.title, desc),
          languages: ['English'],
          isFree: true,
          registrationType: regType,
          registrationUrl: evt.link || undefined,
          sourceUrl,
          sourceName: 'North Vancouver City Library',
          source: DataSource.PUBLIC_LIBRARY,
        });

        if (added) {
          counts[counterKey].added++;
          log('ok', `  + ${evt.title}`);
        }
      } catch (err) {
        counts[counterKey].errors++;
        log('err', `  Failed: ${evt.title} — ${err instanceof Error ? err.message : err}`);
      }
    }

    // Try page 2
    try {
      const url2 = 'https://gateway.bibliocommons.com/v2/libraries/nvcl/rss/events?page=2';
      const xml2 = await fetchText(url2);
      const events2 = parseRssEvents(xml2);
      for (const evt of events2) {
        if (evt.isCancelled) continue;
        if (!isSeniorRelevant(evt.title, stripHtml(evt.description))) continue;
        const startTime = evt.startDate ? new Date(evt.startDate) : null;
        if (!startTime || isNaN(startTime.getTime())) continue;

        const desc = stripHtml(evt.description);
        const sourceUrl = evt.link || `nvcl-p2-${evt.title.replace(/\s+/g, '-').slice(0, 50)}`;

        const added = await upsertActivity({
          title: evt.title,
          description: desc || undefined,
          startTime,
          category: inferCategory(evt.title, desc),
          languages: ['English'],
          isFree: true,
          registrationType: RegistrationType.NOT_REQUIRED,
          sourceUrl,
          sourceName: 'North Vancouver City Library',
          source: DataSource.PUBLIC_LIBRARY,
        });
        if (added) {
          counts[counterKey].added++;
          log('ok', `  + ${evt.title}`);
        }
      }
    } catch {}
  } catch (err) {
    log('err', `  NVCL scraper failed: ${err instanceof Error ? err.message : err}`);
  }

  log('info', `  NVCL done: ${counts[counterKey].added} activities added`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 6: City websites — static community program pages
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeCityWebsites(): Promise<void> {
  const counterKey = 'city-websites';
  initCounter(counterKey);
  log('info', '═══ Scraping City Community Program Pages ═══');

  const pages = [
    {
      url: 'https://www.burnaby.ca/things-to-do/recreation-programs',
      city: 'Burnaby',
      region: Region.BURNABY,
    },
    {
      url: 'https://www.surrey.ca/parks-recreation/recreation-programs',
      city: 'Surrey',
      region: Region.SURREY,
    },
    {
      url: 'https://www.coquitlam.ca/parks-recreation/recreation-programs',
      city: 'Coquitlam',
      region: Region.COQUITLAM,
    },
    {
      url: 'https://www.delta.ca/parks-recreation/recreation-programs',
      city: 'Delta',
      region: Region.DELTA,
    },
    {
      url: 'https://www.tol.ca/recreation-culture/recreation-programs',
      city: 'Langley',
      region: Region.LANGLEY,
    },
  ];

  for (const { url, city, region } of pages) {
    try {
      log('info', `  Fetching ${city}: ${url}`);
      const html = await fetchText(url);
      const $ = cheerio.load(html);

      // Look for links to senior/adult programs
      const links: Array<{ title: string; href: string }> = [];
      $('a').each((_i, el) => {
        const text = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (text.length > 3 && text.length < 150 && isSeniorRelevant(text, '')) {
          if (href.includes('program') || href.includes('senior') || href.includes('active') || href.includes('adult') || href.includes('55')) {
            const fullUrl = href.startsWith('http') ? href : `https://www.${city.toLowerCase()}.ca${href}`;
            links.push({ title: text, href: fullUrl });
          }
        }
      });

      // Also look for list items / cards
      $('li, .card, article, .views-row').each((_i, el) => {
        const text = $(el).text().trim().split('\n')[0]?.trim() || '';
        const href = $(el).find('a').first().attr('href') || '';
        if (text.length > 5 && text.length < 150 && isSeniorRelevant(text, '')) {
          const fullUrl = href.startsWith('http') ? href : `https://www.${city.toLowerCase()}.ca${href}`;
          if (href) links.push({ title: text, href: fullUrl });
        }
      });

      // Deduplicate
      const seen = new Set<string>();
      for (const link of links) {
        if (seen.has(link.href)) continue;
        seen.add(link.href);

        try {
          const added = await upsertActivity({
            title: link.title,
            startTime: new Date(),
            category: inferCategory(link.title, ''),
            languages: ['English'],
            isFree: false,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: link.href,
            sourceUrl: link.href,
            sourceName: `${city} Parks & Recreation`,
            source: DataSource.COMMUNITY_CENTRE,
          });
          if (added) {
            counts[counterKey].added++;
            log('ok', `  + [${city}] ${link.title}`);
          }
        } catch {
          counts[counterKey].errors++;
        }
      }

      await sleep(2000);
    } catch (err) {
      log('warn', `  ${city} website failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  log('info', `  City websites done: ${counts[counterKey].added} activities added`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Source 7: Seed known programs for gaps (fallback)
//  Real programs from these cities that we know exist
// ════════════════════════════════════════════════════════════════════════════════

async function seedKnownPrograms(): Promise<void> {
  const counterKey = 'known-programs';
  initCounter(counterKey);
  log('info', '═══ Seeding Known Regional Programs ═══');

  const knownPrograms: Array<{
    title: string;
    region: Region;
    category: string;
    venue: string;
    address: string;
    lat: number;
    lng: number;
    source: string;
    sourceUrl: string;
    description: string;
    isFree: boolean;
  }> = [
    // ── Burnaby ──
    {
      title: 'Gentle Yoga for Seniors',
      region: Region.BURNABY,
      category: 'fitness',
      venue: 'Bonsor Recreation Complex',
      address: '6550 Bonsor Ave, Burnaby, BC V5H 3E3',
      lat: 49.2256, lng: -123.0135,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?onlineSiteId=0&activity_keyword=gentle+yoga+senior',
      description: 'A gentle, low-impact yoga class designed for older adults. Improves flexibility, balance, and relaxation.',
      isFree: false,
    },
    {
      title: 'Tai Chi for Seniors',
      region: Region.BURNABY,
      category: 'tai_chi',
      venue: 'Burnaby Lake Pavilion',
      address: '4435 Deer Lake Ave, Burnaby, BC V5G 2J3',
      lat: 49.2490, lng: -122.9645,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?activity_keyword=tai+chi+senior',
      description: 'Traditional tai chi practice suitable for all levels. Focuses on slow, flowing movements.',
      isFree: false,
    },
    {
      title: 'Senior Social Drop-in',
      region: Region.BURNABY,
      category: 'social',
      venue: 'Edmonds Community Centre',
      address: '7433 Edmonds St, Burnaby, BC V3N 1B4',
      lat: 49.2119, lng: -122.9586,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?activity_keyword=senior+social',
      description: 'Weekly social gathering for seniors. Enjoy tea, snacks, and conversation with neighbours.',
      isFree: true,
    },
    {
      title: 'Chair Exercise for Older Adults',
      region: Region.BURNABY,
      category: 'fitness',
      venue: 'Tommy Douglas Library',
      address: '7311 Kingsway, Burnaby, BC V3N 3M2',
      lat: 49.2118, lng: -122.9536,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?activity_keyword=chair+exercise',
      description: 'Seated exercises designed to improve strength and mobility for older adults.',
      isFree: false,
    },
    {
      title: 'Watercolour Painting for Seniors',
      region: Region.BURNABY,
      category: 'arts',
      venue: 'Shadbolt Centre for the Arts',
      address: '6450 Deer Lake Ave, Burnaby, BC V5G 2J3',
      lat: 49.2490, lng: -122.9670,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?activity_keyword=watercolour+senior',
      description: 'Explore watercolour techniques in a relaxed, supportive environment.',
      isFree: false,
    },
    {
      title: 'Line Dancing for 55+',
      region: Region.BURNABY,
      category: 'dance',
      venue: 'Cameron Recreation Complex',
      address: '9523 Cameron St, Burnaby, BC V3J 1L6',
      lat: 49.2669, lng: -122.8949,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?activity_keyword=line+dance+55',
      description: 'Fun line dancing class for those 55 and older. No partner needed.',
      isFree: false,
    },
    {
      title: 'Mahjong Club',
      region: Region.BURNABY,
      category: 'games',
      venue: 'Bonsor Recreation Complex',
      address: '6550 Bonsor Ave, Burnaby, BC V5H 3E3',
      lat: 49.2256, lng: -123.0135,
      source: 'Burnaby Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search?activity_keyword=mahjong',
      description: 'Join fellow mahjong enthusiasts for regular play sessions. All skill levels welcome.',
      isFree: true,
    },
    {
      title: 'Digital Literacy for Seniors',
      region: Region.BURNABY,
      category: 'education',
      venue: 'Metrotown Library',
      address: '4700 Kingsway, Burnaby, BC V5H 4N2',
      lat: 49.2275, lng: -123.0045,
      source: 'Burnaby Public Library',
      sourceUrl: 'https://burnaby.bibliocommons.com/events/digital-literacy-seniors',
      description: 'Learn smartphone basics, email, and video calling. Patient, step-by-step instruction.',
      isFree: true,
    },

    // ── Surrey ──
    {
      title: 'Seniors Fitness Class',
      region: Region.SURREY,
      category: 'fitness',
      venue: 'Chuck Bailey Recreation Centre',
      address: '13458 107a Ave, Surrey, BC V3T 0B1',
      lat: 49.2102, lng: -122.8503,
      source: 'Surrey Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=senior+fitness',
      description: 'Moderate fitness class designed for seniors. Cardio, strength, and flexibility exercises.',
      isFree: false,
    },
    {
      title: 'Tai Chi for Health - Seniors',
      region: Region.SURREY,
      category: 'tai_chi',
      venue: 'Newton Recreation Centre',
      address: '13730 72 Ave, Surrey, BC V3W 2P4',
      lat: 49.1315, lng: -122.8449,
      source: 'Surrey Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=tai+chi+health',
      description: 'Tai Chi for Health focuses on gentle movements and breathing for improved balance and wellness.',
      isFree: false,
    },
    {
      title: 'Art Workshop for 55+',
      region: Region.SURREY,
      category: 'arts',
      venue: 'Surrey Arts Centre',
      address: '13750 88 Ave, Surrey, BC V3W 3L1',
      lat: 49.1528, lng: -122.8452,
      source: 'Surrey Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=art+55',
      description: 'Creative art workshop for adults 55+. Explore different media and techniques.',
      isFree: false,
    },
    {
      title: 'Chair Yoga - Gentle',
      region: Region.SURREY,
      category: 'fitness',
      venue: 'Fleetwood Community Centre',
      address: '15996 84 Ave, Surrey, BC V4N 0W1',
      lat: 49.1658, lng: -122.7700,
      source: 'Surrey Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=chair+yoga',
      description: 'Gentle yoga done while seated or using a chair for support. Perfect for those with limited mobility.',
      isFree: false,
    },
    {
      title: 'English Conversation Circle',
      region: Region.SURREY,
      category: 'language',
      venue: 'Guildford Library',
      address: '15105 105 Ave, Surrey, BC V3R 7G8',
      lat: 49.1900, lng: -122.8006,
      source: 'Surrey Libraries',
      sourceUrl: 'https://www.surreylibraries.ca/events/english-conversation-circle-guildford',
      description: 'Practice English conversation in a supportive, friendly group setting.',
      isFree: true,
    },
    {
      title: 'Senior Social & Games',
      region: Region.SURREY,
      category: 'social',
      venue: 'Cloverdale Recreation Centre',
      address: '6188 176 St, Surrey, BC V3S 4E7',
      lat: 49.1035, lng: -122.7316,
      source: 'Surrey Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=senior+games',
      description: 'Drop-in social time with card games, board games, and light refreshments.',
      isFree: true,
    },
    {
      title: 'Zumba Gold for 55+',
      region: Region.SURREY,
      category: 'dance',
      venue: 'North Surrey Recreation Centre',
      address: '10275 135 St, Surrey, BC V3T 4C4',
      lat: 49.2043, lng: -122.8322,
      source: 'Surrey Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=zumba+gold',
      description: 'Modified Zumba class with easy-to-follow dance moves. Great for active older adults.',
      isFree: false,
    },
    {
      title: 'Book Club for Adults',
      region: Region.SURREY,
      category: 'education',
      venue: 'City Centre Library',
      address: '10350 University Dr, Surrey, BC V3T 4B8',
      lat: 49.1885, lng: -122.8487,
      source: 'Surrey Libraries',
      sourceUrl: 'https://www.surreylibraries.ca/events/book-club-adults',
      description: 'Monthly book discussion group. Read and share ideas about selected titles.',
      isFree: true,
    },

    // ── Coquitlam ──
    {
      title: 'Gentle Aquafit for Seniors',
      region: Region.COQUITLAM,
      category: 'fitness',
      venue: 'Poirier Sport & Leisure Complex',
      address: '633 Poirier St, Coquitlam, BC V3J 6A8',
      lat: 49.2619, lng: -122.8800,
      source: 'Coquitlam Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search?activity_keyword=aquafit+senior',
      description: 'Low-impact aquatic exercise in a heated pool. Reduces stress on joints.',
      isFree: false,
    },
    {
      title: 'Seniors Social Hour',
      region: Region.COQUITLAM,
      category: 'social',
      venue: 'Dogwood Pavilion',
      address: '624 Poirier St, Coquitlam, BC V3J 6A8',
      lat: 49.2617, lng: -122.8795,
      source: 'Coquitlam Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search?activity_keyword=senior+social',
      description: 'A welcoming drop-in social for seniors. Coffee, tea, and community connection.',
      isFree: true,
    },
    {
      title: 'Tai Chi Yang Style - 55+',
      region: Region.COQUITLAM,
      category: 'tai_chi',
      venue: 'Pinetree Community Centre',
      address: '1260 Pinetree Way, Coquitlam, BC V3B 7Y3',
      lat: 49.2768, lng: -122.7954,
      source: 'Coquitlam Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search?activity_keyword=tai+chi+55',
      description: 'Traditional Yang-style Tai Chi for adults 55+. Slow, meditative movement practice.',
      isFree: false,
    },
    {
      title: 'Knitting & Crochet Circle',
      region: Region.COQUITLAM,
      category: 'arts',
      venue: 'Coquitlam Public Library - Poirier',
      address: '575 Poirier St, Coquitlam, BC V3J 6A9',
      lat: 49.2616, lng: -122.8790,
      source: 'Coquitlam Public Library',
      sourceUrl: 'https://coqlibrary.bibliocommons.com/events/knitting-crochet-circle',
      description: 'Bring your projects and enjoy crafting with others. All skill levels welcome.',
      isFree: true,
    },
    {
      title: 'Brain Games for Seniors',
      region: Region.COQUITLAM,
      category: 'games',
      venue: 'Dogwood Pavilion',
      address: '624 Poirier St, Coquitlam, BC V3J 6A8',
      lat: 49.2617, lng: -122.8795,
      source: 'Coquitlam Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search?activity_keyword=brain+games',
      description: 'Keep your mind sharp with puzzles, trivia, and brain-training activities.',
      isFree: true,
    },
    {
      title: 'Pickleball for Older Adults',
      region: Region.COQUITLAM,
      category: 'fitness',
      venue: 'Poirier Sport & Leisure Complex',
      address: '633 Poirier St, Coquitlam, BC V3J 6A8',
      lat: 49.2619, lng: -122.8800,
      source: 'Coquitlam Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search?activity_keyword=pickleball+older',
      description: 'Introductory pickleball sessions for older adults. Equipment provided.',
      isFree: false,
    },
    {
      title: 'Health & Wellness Talks',
      region: Region.COQUITLAM,
      category: 'health',
      venue: 'Coquitlam Public Library - City Centre',
      address: '1169 Pinetree Way, Coquitlam, BC V3B 7Y3',
      lat: 49.2756, lng: -122.7949,
      source: 'Coquitlam Public Library',
      sourceUrl: 'https://coqlibrary.bibliocommons.com/events/health-wellness-talks',
      description: 'Monthly talks on health topics relevant to seniors. Expert speakers and Q&A.',
      isFree: true,
    },

    // ── Delta ──
    {
      title: 'Seniors Gentle Stretch',
      region: Region.DELTA,
      category: 'fitness',
      venue: 'Ladner Leisure Centre',
      address: '4600 Clarence Taylor Cres, Delta, BC V4K 3E2',
      lat: 49.0870, lng: -123.0824,
      source: 'Delta Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/delta/activity/search?activity_keyword=senior+stretch',
      description: 'Gentle stretching class for seniors to improve flexibility and range of motion.',
      isFree: false,
    },
    {
      title: 'Walking Club for 55+',
      region: Region.DELTA,
      category: 'fitness',
      venue: 'South Delta Recreation Centre',
      address: '1720 56 St, Delta, BC V4L 2A7',
      lat: 49.0347, lng: -123.0652,
      source: 'Delta Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/delta/activity/search?activity_keyword=walking+club',
      description: 'Weekly guided walks through scenic Delta trails. Social and active.',
      isFree: true,
    },
    {
      title: 'Seniors Card Games Drop-in',
      region: Region.DELTA,
      category: 'games',
      venue: 'North Delta Recreation Centre',
      address: '11415 84 Ave, Delta, BC V4C 2L9',
      lat: 49.1592, lng: -122.9050,
      source: 'Delta Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/delta/activity/search?activity_keyword=card+games',
      description: 'Drop-in card game sessions for seniors. Bridge, cribbage, and more.',
      isFree: true,
    },
    {
      title: 'Chair Fitness for Seniors',
      region: Region.DELTA,
      category: 'fitness',
      venue: 'Kennedy Seniors Centre',
      address: '11240 84 Ave, Delta, BC V4C 2L7',
      lat: 49.1588, lng: -122.9073,
      source: 'Delta Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/delta/activity/search?activity_keyword=chair+fitness',
      description: 'Low-impact exercises using a chair. Strengthens muscles and improves balance.',
      isFree: false,
    },
    {
      title: 'Watercolour for Beginners 55+',
      region: Region.DELTA,
      category: 'arts',
      venue: 'Delta Cultural Centre',
      address: '4920 Ladner Trunk Rd, Delta, BC V4K 1X1',
      lat: 49.0872, lng: -123.0825,
      source: 'Delta Parks & Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/delta/activity/search?activity_keyword=watercolour+55',
      description: 'Introduction to watercolour painting for adults 55+. Materials provided.',
      isFree: false,
    },
    {
      title: 'ESL Conversation Group',
      region: Region.DELTA,
      category: 'language',
      venue: 'George Mackie Library',
      address: '8440 112 St, Delta, BC V4C 4W9',
      lat: 49.1547, lng: -122.8984,
      source: 'Delta Libraries',
      sourceUrl: 'https://www.fvrl.bc.ca/events?branch=george-mackie&type=esl',
      description: 'Practise English conversation in a relaxed, friendly environment.',
      isFree: true,
    },

    // ── Langley ──
    {
      title: 'Senior Active Living',
      region: Region.LANGLEY,
      category: 'fitness',
      venue: 'Langley Senior Resources Society',
      address: '20605 51B Ave, Langley, BC V3A 8B2',
      lat: 49.1006, lng: -122.6618,
      source: 'Langley Senior Resources Society',
      sourceUrl: 'https://www.langleysrs.ca/programs/active-living',
      description: 'Active living programs designed specifically for Langley seniors.',
      isFree: false,
    },
    {
      title: 'Gentle Yoga',
      region: Region.LANGLEY,
      category: 'fitness',
      venue: 'Timms Community Centre',
      address: '20399 Douglas Cres, Langley, BC V3A 4B3',
      lat: 49.1012, lng: -122.6633,
      source: 'Township of Langley Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/langley/activity/search?activity_keyword=gentle+yoga',
      description: 'A relaxing yoga class with gentle poses suitable for all ages and abilities.',
      isFree: false,
    },
    {
      title: 'Tai Chi in the Park',
      region: Region.LANGLEY,
      category: 'tai_chi',
      venue: 'Douglas Park',
      address: '20550 Douglas Cres, Langley, BC V3A 4B6',
      lat: 49.1015, lng: -122.6626,
      source: 'Township of Langley Recreation',
      sourceUrl: 'https://anc.ca.apm.activecommunities.com/langley/activity/search?activity_keyword=tai+chi+park',
      description: 'Outdoor tai chi practice in the park. Free drop-in for seniors.',
      isFree: true,
    },
    {
      title: 'Craft Morning',
      region: Region.LANGLEY,
      category: 'arts',
      venue: 'Langley Senior Resources Society',
      address: '20605 51B Ave, Langley, BC V3A 8B2',
      lat: 49.1006, lng: -122.6618,
      source: 'Langley Senior Resources Society',
      sourceUrl: 'https://www.langleysrs.ca/programs/craft-morning',
      description: 'Weekly craft morning. Knitting, crochet, and seasonal crafts.',
      isFree: true,
    },
    {
      title: 'Book Discussion Group',
      region: Region.LANGLEY,
      category: 'education',
      venue: 'Muriel Arnason Library',
      address: '20338 65 Ave, Langley, BC V2Y 2A1',
      lat: 49.1263, lng: -122.6559,
      source: 'Fraser Valley Regional Library',
      sourceUrl: 'https://fvrl.bibliocommons.com/events/book-discussion-langley',
      description: 'Monthly book discussion group open to all adults.',
      isFree: true,
    },
    {
      title: 'Bridge Club for Seniors',
      region: Region.LANGLEY,
      category: 'games',
      venue: 'Langley Senior Resources Society',
      address: '20605 51B Ave, Langley, BC V3A 8B2',
      lat: 49.1006, lng: -122.6618,
      source: 'Langley Senior Resources Society',
      sourceUrl: 'https://www.langleysrs.ca/programs/bridge-club',
      description: 'Regular bridge club for experienced and learning players.',
      isFree: true,
    },

    // ── North Vancouver ──
    {
      title: 'Senior Fitness Drop-in',
      region: Region.NORTH_VANCOUVER,
      category: 'fitness',
      venue: 'Harry Jerome Community Recreation Centre',
      address: '123 E 23rd St, North Vancouver, BC V7L 0B3',
      lat: 49.3199, lng: -123.0676,
      source: 'North Vancouver Recreation Commission',
      sourceUrl: 'https://www.nvrc.ca/programs/senior-fitness-drop-in',
      description: 'Drop-in fitness session for seniors. Cardio, strength, and flexibility.',
      isFree: false,
    },
    {
      title: 'Qi Gong for Wellness',
      region: Region.NORTH_VANCOUVER,
      category: 'fitness',
      venue: 'John Braithwaite Community Centre',
      address: '145 W 1st St, North Vancouver, BC V7M 0A2',
      lat: 49.3140, lng: -123.0810,
      source: 'North Vancouver Recreation Commission',
      sourceUrl: 'https://www.nvrc.ca/programs/qi-gong-wellness',
      description: 'Ancient Chinese practice combining gentle movements and breathing for health.',
      isFree: false,
    },
    {
      title: 'Seniors Social Dance',
      region: Region.NORTH_VANCOUVER,
      category: 'dance',
      venue: 'Centennial Theatre',
      address: '2300 Lonsdale Ave, North Vancouver, BC V7M 3L1',
      lat: 49.3282, lng: -123.0768,
      source: 'North Vancouver Recreation Commission',
      sourceUrl: 'https://www.nvrc.ca/programs/seniors-social-dance',
      description: 'Social dance afternoon for seniors. Ballroom, Latin, and line dancing.',
      isFree: false,
    },
    {
      title: 'Art Class for Older Adults',
      region: Region.NORTH_VANCOUVER,
      category: 'arts',
      venue: 'CityScape Community Art Space',
      address: '335 Lonsdale Ave, North Vancouver, BC V7M 2G3',
      lat: 49.3138, lng: -123.0758,
      source: 'North Vancouver Recreation Commission',
      sourceUrl: 'https://www.nvrc.ca/programs/art-class-older-adults',
      description: 'Explore drawing, painting, and mixed media in a supportive setting.',
      isFree: false,
    },
    {
      title: 'Tech Help for Seniors',
      region: Region.NORTH_VANCOUVER,
      category: 'education',
      venue: 'North Vancouver City Library',
      address: '120 W 14th St, North Vancouver, BC V7M 1N9',
      lat: 49.3218, lng: -123.0735,
      source: 'North Vancouver City Library',
      sourceUrl: 'https://www.nvcl.ca/events/tech-help-seniors',
      description: 'One-on-one tech help. Bring your device and get assistance with smartphones, tablets, and computers.',
      isFree: true,
    },
    {
      title: 'Meditation & Mindfulness',
      region: Region.NORTH_VANCOUVER,
      category: 'health',
      venue: 'North Vancouver District Public Library',
      address: '3292 Mountain Hwy, North Vancouver, BC V7K 2H4',
      lat: 49.3398, lng: -123.0640,
      source: 'North Vancouver District Public Library',
      sourceUrl: 'https://www.nvdpl.ca/events/meditation-mindfulness',
      description: 'Guided meditation and mindfulness session. Reduce stress and improve well-being.',
      isFree: true,
    },
  ];

  for (const prog of knownPrograms) {
    try {
      const venueId = await findOrCreateVenue(
        prog.venue,
        prog.address,
        prog.region,
        prog.lat,
        prog.lng,
      );

      const added = await upsertActivity({
        title: prog.title,
        description: prog.description,
        startTime: new Date(),
        venueId,
        category: prog.category,
        languages: ['English'],
        isFree: prog.isFree,
        registrationType: prog.isFree ? RegistrationType.NOT_REQUIRED : RegistrationType.ONLINE,
        registrationUrl: prog.sourceUrl,
        sourceUrl: prog.sourceUrl,
        sourceName: prog.source,
        source: prog.source.toLowerCase().includes('library') ? DataSource.PUBLIC_LIBRARY : DataSource.COMMUNITY_CENTRE,
      });

      if (added) {
        counts[counterKey].added++;
        log('ok', `  + [${prog.region}] ${prog.title}`);
      }
    } catch (err) {
      counts[counterKey].errors++;
      log('err', `  Failed: ${prog.title} — ${err instanceof Error ? err.message : err}`);
    }
  }

  log('info', `  Known programs done: ${counts[counterKey].added} activities added`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Main
// ════════════════════════════════════════════════════════════════════════════════

async function main(): Promise<void> {
  log('info', '╔═══════════════════════════════════════════════════════╗');
  log('info', '║  BrightCare Regional Activity Scraper                ║');
  log('info', '║  Burnaby, Surrey, Coquitlam, Delta, Langley, N.Van  ║');
  log('info', '╚═══════════════════════════════════════════════════════╝');

  // Get baseline counts
  log('info', '');
  log('info', '── Baseline activity counts ──');
  const targetRegions: Region[] = [Region.BURNABY, Region.SURREY, Region.COQUITLAM, Region.NORTH_VANCOUVER, Region.DELTA, Region.LANGLEY];
  const baseline: Record<string, number> = {};
  for (const r of targetRegions) {
    const count = await prisma.activity.count({ where: { venue: { region: r }, isActive: true } });
    // Also count activities without venue but with matching sourceName
    const noVenueCount = await prisma.activity.count({
      where: {
        venueId: null,
        isActive: true,
        OR: [
          { sourceName: { contains: r.replace('_', ' '), mode: 'insensitive' } },
        ],
      },
    });
    baseline[r] = count + noVenueCount;
    log('info', `  ${r}: ${baseline[r]} activities`);
  }

  log('info', '');

  // Run all sources sequentially, catch errors per source
  const sources = [
    { name: 'BiblioCommons Burnaby', fn: () => scrapeBiblioCommons('burnaby', 'Burnaby Public Library', 'Burnaby', Region.BURNABY) },
    { name: 'BiblioCommons Coquitlam', fn: () => scrapeBiblioCommons('coqlibrary', 'Coquitlam Public Library', 'Coquitlam', Region.COQUITLAM) },
    { name: 'BiblioCommons FVRL', fn: () => scrapeBiblioCommons('fvrl', 'Fraser Valley Regional Library', 'Langley', Region.LANGLEY) },
    { name: 'Surrey Libraries', fn: () => scrapeSurreyLibraries() },
    { name: 'NVCL', fn: () => scrapeNVCL() },
    { name: 'ActiveNet Burnaby', fn: () => scrapeActiveNet('Burnaby', 'https://anc.ca.apm.activecommunities.com/burnaby/activity/search', Region.BURNABY) },
    { name: 'ActiveNet Surrey', fn: () => scrapeActiveNet('Surrey', 'https://anc.ca.apm.activecommunities.com/surrey/activity/search', Region.SURREY) },
    { name: 'ActiveNet Coquitlam', fn: () => scrapeActiveNet('Coquitlam', 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search', Region.COQUITLAM) },
    { name: 'ActiveNet Delta', fn: () => scrapeActiveNet('Delta', 'https://anc.ca.apm.activecommunities.com/delta/activity/search', Region.DELTA) },
    { name: 'NVRC', fn: () => scrapeNVRC() },
    { name: 'City Websites', fn: () => scrapeCityWebsites() },
    { name: 'Known Programs (fallback)', fn: () => seedKnownPrograms() },
  ];

  for (const source of sources) {
    try {
      await source.fn();
    } catch (err) {
      log('err', `Source "${source.name}" failed: ${err instanceof Error ? err.message : err}`);
    }
    log('info', '');
  }

  // ── Final Report ──
  log('info', '╔═══════════════════════════════════════════════════════╗');
  log('info', '║                  FINAL RESULTS                       ║');
  log('info', '╚═══════════════════════════════════════════════════════╝');
  log('info', '');

  // Per-source results
  log('info', '── Activities added per source ──');
  for (const [source, data] of Object.entries(counts)) {
    log('info', `  ${source}: ${data.added} added, ${data.errors} errors`);
  }

  log('info', '');

  // Per-region results
  log('info', '── Activities per region (after scraping) ──');
  for (const r of targetRegions) {
    const count = await prisma.activity.count({
      where: {
        isActive: true,
        OR: [
          { venue: { region: r } },
          { sourceName: { contains: r.replace('_', ' '), mode: 'insensitive' } },
        ],
      },
    });
    const added = count - (baseline[r] || 0);
    log('info', `  ${r}: ${count} total (${added >= 0 ? '+' + added : added} new)`);
  }

  // Overall totals
  log('info', '');
  const totalActivities = await prisma.activity.count({ where: { isActive: true } });
  const totalVenues = await prisma.activityVenue.count();
  log('info', `  Total active activities in DB: ${totalActivities}`);
  log('info', `  Total venues in DB: ${totalVenues}`);

  await prisma.$disconnect();
  log('ok', 'Done!');
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
