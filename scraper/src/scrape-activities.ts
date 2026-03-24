/**
 * BrightCare Activity Scrapers
 * Scrapes community activities for seniors in Greater Vancouver from multiple sources:
 * 1. SUCCESS BC Events (successbc.ca)
 * 2. Vancouver Public Library Events (VPL via BiblioCommons RSS)
 * 3. Richmond Public Library Events (RPL via BiblioCommons RSS)
 * 4. Google Maps venue search (supplementary)
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import * as cheerio from 'cheerio';
import OpenAI from 'openai';

const prisma = new PrismaClient();

// ─── Logging ───────────────────────────────────────────────────────────────────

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
  console.log(`${colours.grey}${ts}${colours.reset} ${c}[activities]${colours.reset} ${msg}`);
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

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
    .replace(/&#8211;/g, '–')
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

/** Map a city string to Region enum */
function cityToRegion(city: string): Region {
  const c = city.toLowerCase().trim();
  if (c.includes('vancouver') && c.includes('north')) return Region.NORTH_VANCOUVER;
  if (c.includes('vancouver') && c.includes('west')) return Region.WEST_VANCOUVER;
  if (c.includes('vancouver')) return Region.VANCOUVER;
  if (c.includes('richmond')) return Region.RICHMOND;
  if (c.includes('burnaby')) return Region.BURNABY;
  if (c.includes('surrey')) return Region.SURREY;
  if (c.includes('coquitlam')) return Region.COQUITLAM;
  if (c.includes('new westminster')) return Region.NEW_WESTMINSTER;
  if (c.includes('delta')) return Region.DELTA;
  if (c.includes('langley')) return Region.LANGLEY;
  return Region.OTHER;
}

/** Infer activity category from title/description */
function inferCategory(title: string, desc: string): string {
  const text = `${title} ${desc}`.toLowerCase();
  if (/tai chi|太极/.test(text)) return 'tai_chi';
  if (/dance|dancing|舞/.test(text)) return 'dance';
  if (/fitness|exercise|yoga|gym|stretch|gentle movement|chair exercise/.test(text)) return 'fitness';
  if (/paint|art|craft|draw|pottery|ceramic|watercolour|knit|crochet|sew|stitch|quilt/.test(text)) return 'arts';
  if (/music|sing|choir|concert|instrument|guitar|piano|ukulele/.test(text)) return 'music';
  if (/language|esl|english|french|mandarin|cantonese|conversation practice/.test(text)) return 'language';
  if (/health|wellness|medical|blood pressure|nutrition|mental health|mindful|meditation/.test(text)) return 'health';
  if (/cook|bak|recipe|food|cuisine|kitchen/.test(text)) return 'cooking';
  if (/game|chess|mahjong|bridge|bingo|card|board game|puzzle/.test(text)) return 'games';
  if (/education|learn|workshop|seminar|lecture|class|course|computer|tech|digital|tax|financial|career/.test(text)) return 'education';
  if (/social|club|group|circle|meetup|friend|community|volunteer|storytime|book/.test(text)) return 'social';
  return 'other';
}

// ─── Translation ───────────────────────────────────────────────────────────────

let translationCount = 0;
const MAX_TRANSLATIONS = 50;

let openaiClient: OpenAI | null = null;
function getDeepSeek(): OpenAI | null {
  if (openaiClient) return openaiClient;
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const baseURL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
  if (!apiKey) {
    log('warn', 'DEEPSEEK_API_KEY not set — skipping translations');
    return null;
  }
  openaiClient = new OpenAI({ apiKey, baseURL });
  return openaiClient;
}

async function translateToZh(text: string): Promise<string | null> {
  if (!text || hasChinese(text)) return null;
  if (translationCount >= MAX_TRANSLATIONS) return null;
  const client = getDeepSeek();
  if (!client) return null;

  try {
    translationCount++;
    const resp = await client.chat.completions.create({
      model: 'deepseek-chat',
      messages: [
        {
          role: 'system',
          content: '请将以下社区活动信息翻译成自然的中文，适合老年人阅读，用字简单易懂。只返回翻译，不要其他内容。',
        },
        { role: 'user', content: text },
      ],
      max_tokens: 500,
    });
    return resp.choices[0]?.message?.content?.trim() || null;
  } catch (err) {
    log('warn', `Translation failed: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

// ─── Venue Upsert ──────────────────────────────────────────────────────────────

interface VenueInput {
  name: string;
  address: string;
  region: Region;
  latitude: number;
  longitude: number;
  phone?: string;
  website?: string;
  languages?: string[];
}

async function upsertVenue(v: VenueInput): Promise<string> {
  const existing = await prisma.activityVenue.findFirst({
    where: { name: v.name, address: v.address },
  });
  if (existing) return existing.id;

  const created = await prisma.activityVenue.create({
    data: {
      name: v.name,
      address: v.address,
      region: v.region,
      latitude: v.latitude,
      longitude: v.longitude,
      phone: v.phone || null,
      website: v.website || null,
      languages: v.languages || ['English'],
    },
  });
  log('ok', `  Created venue: ${v.name}`);
  return created.id;
}

// ─── Activity Upsert ──────────────────────────────────────────────────────────

interface ActivityInput {
  title: string;
  description?: string;
  startTime: Date;
  endTime?: Date;
  venueId?: string;
  category: string;
  languages: string[];
  isFree: boolean;
  registrationType: RegistrationType;
  registrationUrl?: string;
  registrationPhone?: string;
  sourceUrl: string;
  sourceName: string;
  source: DataSource;
}

async function upsertActivity(a: ActivityInput): Promise<void> {
  // Translate title & description if needed
  const titleZh = await translateToZh(a.title);
  const descZh = a.description ? await translateToZh(a.description.slice(0, 300)) : null;

  await prisma.activity.upsert({
    where: { sourceUrl: a.sourceUrl } as any,
    update: {
      title: a.title,
      titleZh,
      description: a.description || null,
      descriptionZh: descZh,
      startTime: a.startTime,
      endTime: a.endTime || null,
      venueId: a.venueId || null,
      category: a.category,
      languages: a.languages,
      isFree: a.isFree,
      registrationType: a.registrationType,
      registrationUrl: a.registrationUrl || null,
      registrationPhone: a.registrationPhone || null,
      lastVerifiedAt: new Date(),
      isActive: true,
    },
    create: {
      title: a.title,
      titleZh,
      description: a.description || null,
      descriptionZh: descZh,
      startTime: a.startTime,
      endTime: a.endTime || null,
      venueId: a.venueId || null,
      category: a.category,
      languages: a.languages,
      isFree: a.isFree,
      registrationType: a.registrationType,
      registrationUrl: a.registrationUrl || null,
      registrationPhone: a.registrationPhone || null,
      sourceUrl: a.sourceUrl,
      sourceName: a.sourceName,
      source: a.source,
      lastVerifiedAt: new Date(),
      isActive: true,
    },
  });
}

// ─── Counters ──────────────────────────────────────────────────────────────────

const counts = {
  venues: { success: 0, vpl: 0, rpl: 0, google: 0 },
  activities: { success: 0, vpl: 0, rpl: 0 },
  errors: { success: 0, vpl: 0, rpl: 0, google: 0 },
};

// ════════════════════════════════════════════════════════════════════════════════
//  1. SUCCESS BC Events
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeSuccess(): Promise<void> {
  log('info', '═══ Scraping SUCCESS BC Events ═══');

  try {
    const html = await fetchText('https://successbc.ca/events/list/');
    const $ = cheerio.load(html);

    // Extract JSON-LD blocks
    const jsonLdBlocks: any[] = [];
    $('script[type="application/ld+json"]').each((_i, el) => {
      try {
        const raw = $(el).html() || '';
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          jsonLdBlocks.push(...parsed);
        } else {
          jsonLdBlocks.push(parsed);
        }
      } catch { /* skip malformed JSON */ }
    });

    const events = jsonLdBlocks.filter((b) => b['@type'] === 'Event');
    log('info', `  Found ${events.length} events in JSON-LD`);

    for (const evt of events) {
      try {
        const title = stripHtml(evt.name || '');
        const description = stripHtml(evt.description || '');
        const url = evt.url || '';
        const startDate = evt.startDate ? new Date(evt.startDate) : null;
        const endDate = evt.endDate ? new Date(evt.endDate) : null;

        if (!title || !url || !startDate || isNaN(startDate.getTime())) {
          log('warn', `  Skipping event with missing data: ${title || 'untitled'}`);
          continue;
        }

        // Venue
        let venueId: string | undefined;
        const loc = evt.location;
        if (loc && loc.name && loc.name !== 'Online') {
          const addr = loc.address;
          const addressStr = addr
            ? [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode]
                .filter(Boolean)
                .join(', ') || loc.name
            : loc.name;
          const city = addr?.addressLocality || 'Vancouver';

          venueId = await upsertVenue({
            name: loc.name,
            address: addressStr,
            region: cityToRegion(city),
            latitude: 0,
            longitude: 0,
            website: loc.url || undefined,
            languages: ['English', 'Chinese'],
          });
          counts.venues.success++;
        }

        // Registration
        let regType = RegistrationType.NOT_REQUIRED;
        let regUrl: string | undefined;
        if (evt.offers?.url) {
          regType = RegistrationType.ONLINE;
          regUrl = evt.offers.url;
        }

        const isFree = evt.offers?.price === '0' || evt.offers?.price === 0;

        await upsertActivity({
          title,
          description,
          startTime: startDate,
          endTime: endDate || undefined,
          venueId,
          category: inferCategory(title, description),
          languages: hasChinese(title) ? ['Chinese', 'English'] : ['English'],
          isFree,
          registrationType: regType,
          registrationUrl: regUrl,
          sourceUrl: url,
          sourceName: 'SUCCESS BC',
          source: DataSource.CHINESE_ORGANIZATION,
        });

        counts.activities.success++;
        log('ok', `  ✓ ${title}`);
        await sleep(200);
      } catch (err) {
        counts.errors.success++;
        log('err', `  Failed on event: ${err instanceof Error ? err.message : err}`);
      }
    }
  } catch (err) {
    log('err', `SUCCESS BC scraper failed: ${err instanceof Error ? err.message : err}`);
  }

  log('info', `  SUCCESS BC done: ${counts.activities.success} activities, ${counts.venues.success} venues`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  2 & 3. BiblioCommons RSS (VPL + RPL)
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
    id: string;
    name: string;
    number: string;
    street: string;
    city: string;
    zip: string;
    latitude: string;
    longitude: string;
    details: string;
  } | null;
  contact: { name: string; phone: string; email: string } | null;
  registration: { isRequired: boolean; isFull: boolean } | null;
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
        id: loc.find('bc\\:id, id').text(),
        name: loc.find('bc\\:name, name').text(),
        number: loc.find('bc\\:number, number').text(),
        street: loc.find('bc\\:street, street').text(),
        city: loc.find('bc\\:city, city').text(),
        zip: loc.find('bc\\:zip, zip').text(),
        latitude: loc.find('bc\\:latitude, latitude').text(),
        longitude: loc.find('bc\\:longitude, longitude').text(),
        details: loc.find('bc\\:location_details, location_details').text(),
      };
    }

    const contact = $item.find('bc_contact, bc\\:contact');
    let contactInfo: RssEvent['contact'] = null;
    if (contact.length) {
      contactInfo = {
        name: contact.find('bc\\:name, name').text(),
        phone: contact.find('bc\\:phone, phone').text(),
        email: contact.find('bc\\:email, email').text(),
      };
    }

    const regInfo = $item.find('bc\\:registration_info, registration_info');
    let registration: RssEvent['registration'] = null;
    if (regInfo.length) {
      registration = {
        isRequired: regInfo.find('bc\\:is_required, is_required').text() === 'true',
        isFull: regInfo.find('bc\\:is_full, is_full').text() === 'true',
      };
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

/** Senior-relevant keyword filter */
function isSeniorRelevant(evt: RssEvent): boolean {
  const text = `${evt.title} ${evt.description} ${evt.categories.join(' ')}`.toLowerCase();
  const seniorKeywords = [
    'senior', 'older adult', '55+', '65+', 'elder', 'retiree', 'retirement',
    'gentle', 'tai chi', 'chair exercise', 'low impact',
    'health', 'wellness', 'blood pressure', 'nutrition', 'mindful', 'meditation',
    'esl', 'conversation practice', 'language',
    'knit', 'crochet', 'stitch', 'quilt', 'craft', 'art',
    'book club', 'film club', 'chess', 'mahjong', 'bridge', 'bingo',
    'tech help', 'computer', 'digital literacy',
    'tax', 'benefit', 'financial',
    'chinese', 'cantonese', 'mandarin',
    'meetup', 'social', 'community',
    'career', 'resume', 'volunteer',
    'newcomer', 'immigrant',
  ];
  // Also include if categories contain "Seniors" or "Adults"
  if (evt.categories.some((c) => ['Seniors', 'Adults', 'Newcomers'].includes(c))) return true;
  return seniorKeywords.some((kw) => text.includes(kw));
}

async function scrapeLibraryRss(
  librarySlug: string,
  libraryName: string,
  defaultCity: string,
  maxPages: number,
  counterKey: 'vpl' | 'rpl',
): Promise<void> {
  log('info', `═══ Scraping ${libraryName} Events (RSS) ═══`);

  let totalEvents = 0;
  let relevantEvents = 0;

  for (let page = 1; page <= maxPages; page++) {
    try {
      const url = `https://gateway.bibliocommons.com/v2/libraries/${librarySlug}/rss/events?page=${page}`;
      log('info', `  Fetching page ${page}...`);
      const xml = await fetchText(url);
      const events = parseRssEvents(xml);

      if (events.length === 0) {
        log('info', `  No more events on page ${page}, stopping`);
        break;
      }

      totalEvents += events.length;

      for (const evt of events) {
        try {
          // Skip cancelled
          if (evt.isCancelled) continue;

          // Filter for senior-relevant events
          if (!isSeniorRelevant(evt)) continue;
          relevantEvents++;

          // Parse dates
          const startTime = evt.startDate ? new Date(evt.startDate) : null;
          const endTime = evt.endDate ? new Date(evt.endDate) : null;
          if (!startTime || isNaN(startTime.getTime())) continue;

          // Create venue
          let venueId: string | undefined;
          if (evt.location && evt.location.name && !evt.isVirtual) {
            const loc = evt.location;
            const addressParts = [loc.number, loc.street].filter(Boolean).join(' ');
            const fullAddress = [addressParts, loc.city || defaultCity, 'BC', loc.zip].filter(Boolean).join(', ');

            venueId = await upsertVenue({
              name: `${libraryName} – ${loc.name}`,
              address: fullAddress,
              region: cityToRegion(loc.city || defaultCity),
              latitude: parseFloat(loc.latitude) || 0,
              longitude: parseFloat(loc.longitude) || 0,
              phone: evt.contact?.phone || undefined,
              website: `https://${librarySlug === 'vpl' ? 'vpl' : 'yourlibrary'}.bibliocommons.com`,
              languages: ['English'],
            });
            counts.venues[counterKey]++;
          }

          // Registration
          let regType = RegistrationType.NOT_REQUIRED;
          let regUrl: string | undefined;
          if (evt.registration?.isRequired) {
            regType = RegistrationType.ONLINE;
            regUrl = evt.link;
          }

          // Languages from categories
          const langs: string[] = [];
          if (evt.categories.includes('English')) langs.push('English');
          if (evt.categories.includes('Chinese')) langs.push('Chinese');
          if (evt.categories.includes('French')) langs.push('French');
          if (evt.categories.includes('Cantonese')) langs.push('Cantonese');
          if (evt.categories.includes('Mandarin')) langs.push('Mandarin');
          if (langs.length === 0) langs.push('English');

          const desc = stripHtml(evt.description);

          await upsertActivity({
            title: evt.title,
            description: desc || undefined,
            startTime,
            endTime: endTime || undefined,
            venueId,
            category: inferCategory(evt.title, desc),
            languages: langs,
            isFree: true, // Library events are generally free
            registrationType: regType,
            registrationUrl: regUrl,
            sourceUrl: evt.link,
            sourceName: libraryName,
            source: DataSource.PUBLIC_LIBRARY,
          });

          counts.activities[counterKey]++;
          log('ok', `  ✓ ${evt.title}`);
        } catch (err) {
          counts.errors[counterKey]++;
          log('err', `  Failed: ${evt.title} — ${err instanceof Error ? err.message : err}`);
        }
      }

      await sleep(1500); // Rate limit between pages
    } catch (err) {
      log('err', `  Page ${page} failed: ${err instanceof Error ? err.message : err}`);
      counts.errors[counterKey]++;
    }
  }

  log('info', `  ${libraryName} done: ${totalEvents} total events, ${relevantEvents} senior-relevant, ${counts.activities[counterKey]} saved`);
}

async function scrapeVPL(): Promise<void> {
  await scrapeLibraryRss('vpl', 'Vancouver Public Library', 'Vancouver', 5, 'vpl');
}

async function scrapeRPL(): Promise<void> {
  await scrapeLibraryRss('yourlibrary', 'Richmond Public Library', 'Richmond', 5, 'rpl');
}

// ════════════════════════════════════════════════════════════════════════════════
//  4. Google Maps Venue Search
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeVenuesFromGoogle(): Promise<void> {
  log('info', '═══ Searching Google Maps for Community Centres ═══');

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    log('warn', 'GOOGLE_MAPS_API_KEY not set — skipping Google Maps venue search');
    return;
  }

  const queries = [
    { q: 'community centre Vancouver BC', region: Region.VANCOUVER },
    { q: 'seniors centre Vancouver BC', region: Region.VANCOUVER },
    { q: 'community centre Richmond BC', region: Region.RICHMOND },
    { q: 'seniors centre Richmond BC', region: Region.RICHMOND },
    { q: 'community centre Burnaby BC', region: Region.BURNABY },
    { q: 'seniors centre Burnaby BC', region: Region.BURNABY },
    { q: 'community centre Surrey BC', region: Region.SURREY },
    { q: 'community centre Coquitlam BC', region: Region.COQUITLAM },
    { q: 'community centre North Vancouver BC', region: Region.NORTH_VANCOUVER },
  ];

  for (const { q, region } of queries) {
    try {
      log('info', `  Searching: "${q}"`);

      const url = `https://places.googleapis.com/v1/places:searchText`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.websiteUri',
        },
        body: JSON.stringify({ textQuery: q, maxResultCount: 10 }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        const errText = await res.text();
        log('err', `  Google API error ${res.status}: ${errText.slice(0, 200)}`);
        continue;
      }

      const data = (await res.json()) as any;
      const places = data.places || [];

      for (const place of places) {
        try {
          const name = place.displayName?.text || '';
          const address = place.formattedAddress || '';
          const lat = place.location?.latitude || 0;
          const lng = place.location?.longitude || 0;

          if (!name || !address) continue;

          // Determine actual region from address
          const actualRegion = cityToRegion(address);

          await upsertVenue({
            name,
            address,
            region: actualRegion !== Region.OTHER ? actualRegion : region,
            latitude: lat,
            longitude: lng,
            phone: place.nationalPhoneNumber || undefined,
            website: place.websiteUri || undefined,
            languages: ['English'],
          });
          counts.venues.google++;
        } catch (err) {
          counts.errors.google++;
          log('err', `  Venue error: ${err instanceof Error ? err.message : err}`);
        }
      }

      await sleep(1500);
    } catch (err) {
      counts.errors.google++;
      log('err', `  Search failed for "${q}": ${err instanceof Error ? err.message : err}`);
    }
  }

  log('info', `  Google Maps done: ${counts.venues.google} venues found`);
}

// ════════════════════════════════════════════════════════════════════════════════
//  Main
// ════════════════════════════════════════════════════════════════════════════════

async function main(): Promise<void> {
  log('info', '╔══════════════════════════════════════════════════╗');
  log('info', '║  BrightCare Activity Scraper — Greater Vancouver  ║');
  log('info', '╚══════════════════════════════════════════════════╝');

  // Need unique constraint on sourceUrl for upsert — we'll use create-or-update approach
  // First, add a unique index if it doesn't exist (handled via Prisma schema)

  try {
    await scrapeSuccess();
    await sleep(2000);

    await scrapeVPL();
    await sleep(2000);

    await scrapeRPL();
    await sleep(2000);

    await scrapeVenuesFromGoogle();
  } catch (err) {
    log('err', `Fatal error: ${err instanceof Error ? err.message : err}`);
  }

  // Print summary
  log('info', '');
  log('info', '╔══════════════════════════════════════════════════╗');
  log('info', '║                  FINAL SUMMARY                   ║');
  log('info', '╚══════════════════════════════════════════════════╝');
  log('info', '');
  log('info', '  Venues created:');
  log('info', `    SUCCESS BC:    ${counts.venues.success}`);
  log('info', `    VPL:           ${counts.venues.vpl}`);
  log('info', `    RPL:           ${counts.venues.rpl}`);
  log('info', `    Google Maps:   ${counts.venues.google}`);
  log('info', `    TOTAL:         ${counts.venues.success + counts.venues.vpl + counts.venues.rpl + counts.venues.google}`);
  log('info', '');
  log('info', '  Activities created:');
  log('info', `    SUCCESS BC:    ${counts.activities.success}`);
  log('info', `    VPL:           ${counts.activities.vpl}`);
  log('info', `    RPL:           ${counts.activities.rpl}`);
  log('info', `    TOTAL:         ${counts.activities.success + counts.activities.vpl + counts.activities.rpl}`);
  log('info', '');
  log('info', '  Errors:');
  log('info', `    SUCCESS BC:    ${counts.errors.success}`);
  log('info', `    VPL:           ${counts.errors.vpl}`);
  log('info', `    RPL:           ${counts.errors.rpl}`);
  log('info', `    Google Maps:   ${counts.errors.google}`);
  log('info', '');
  log('info', `  Translations used: ${translationCount}/${MAX_TRANSLATIONS}`);

  // Region breakdown
  const venuesByRegion = await prisma.activityVenue.groupBy({
    by: ['region'],
    _count: true,
  });
  const activitiesBySource = await prisma.activity.groupBy({
    by: ['source'],
    _count: true,
  });

  log('info', '');
  log('info', '  Venues by region (total in DB):');
  for (const r of venuesByRegion) {
    log('info', `    ${r.region}: ${r._count}`);
  }
  log('info', '');
  log('info', '  Activities by source (total in DB):');
  for (const s of activitiesBySource) {
    log('info', `    ${s.source}: ${s._count}`);
  }

  await prisma.$disconnect();
  log('ok', 'Done!');
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
