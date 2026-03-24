/**
 * Municipal Recreation & Library Activity Scrapers
 * Scrapes community activities for seniors from:
 * 1. BiblioCommons Libraries (Burnaby, Surrey, Coquitlam, North Vancouver)
 * 2. ActiveNet Municipal Recreation (Vancouver, Surrey, Coquitlam, North Van, New West, Delta, Langley)
 * 3. NVRC Programs (North Vancouver Recreation)
 * 4. New Westminster City Events
 */

import { config } from 'dotenv';
config();

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';
import * as cheerio from 'cheerio';
import OpenAI from 'openai';
import { chromium, Browser, Page } from 'playwright';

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
  console.log(`${colours.grey}${ts}${colours.reset} ${c}[municipal]${colours.reset} ${msg}`);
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
    .replace(/&#8211;/g, '\u2013')
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;/g, '\u201c')
    .replace(/&#8221;/g, '\u201d')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

function cityToRegion(city: string): Region {
  const c = city.toLowerCase().trim();
  if (c.includes('north') && c.includes('van')) return Region.NORTH_VANCOUVER;
  if (c.includes('west') && c.includes('van')) return Region.WEST_VANCOUVER;
  if (c.includes('new west')) return Region.NEW_WESTMINSTER;
  if (c.includes('vancouver')) return Region.VANCOUVER;
  if (c.includes('richmond')) return Region.RICHMOND;
  if (c.includes('burnaby')) return Region.BURNABY;
  if (c.includes('surrey')) return Region.SURREY;
  if (c.includes('coquitlam')) return Region.COQUITLAM;
  if (c.includes('delta')) return Region.DELTA;
  if (c.includes('langley')) return Region.LANGLEY;
  return Region.OTHER;
}

function inferCategory(title: string, desc: string): string {
  const text = `${title} ${desc}`.toLowerCase();
  if (/tai chi|太极/i.test(text)) return 'tai_chi';
  if (/yoga|pilates|stretch|fitness|exercise|gym|qigong/i.test(text)) return 'fitness';
  if (/dance|dancing|zumba|line dance/i.test(text)) return 'dance';
  if (/walk|hiking/i.test(text)) return 'fitness';
  if (/chess|mahjong|bingo|bridge|cards|board game|puzzle/i.test(text)) return 'games';
  if (/cook|baking|kitchen|culinary/i.test(text)) return 'cooking';
  if (/paint|craft|draw|knit|crochet|sew|quilt|ceramic|pottery|watercolour|calligraphy/i.test(text)) return 'arts';
  if (/music|choir|sing|concert|ukulele|guitar|piano|drum/i.test(text)) return 'music';
  if (/esl|english|language|mandarin|cantonese|french|conversation/i.test(text)) return 'language';
  if (/health|blood pressure|fall|nutrition|wellness|medical|brain|memory/i.test(text)) return 'health';
  if (/computer|phone|smartphone|tech|digital|tablet/i.test(text)) return 'education';
  if (/book|reading|lecture|workshop|seminar|course|program|learn/i.test(text)) return 'education';
  if (/social|coffee|tea|lunch|chat|party|potluck|movie|film/i.test(text)) return 'social';
  if (/support|caregiver|grief|counsel/i.test(text)) return 'social';
  return 'other';
}

/** Check if an activity is senior-relevant */
function isSeniorRelevant(title: string, desc: string, category: string): boolean {
  const text = `${title} ${desc}`.toLowerCase();

  // Direct senior keywords
  const seniorKeywords = [
    'senior', 'older adult', '55+', '65+', '50+', 'gentle', 'chair',
    'tai chi', 'retired', 'pension', 'elder', 'golden age',
  ];
  if (seniorKeywords.some((kw) => text.includes(kw))) return true;

  // Senior-friendly categories
  if (['tai_chi', 'health', 'games'].includes(category)) {
    if (/mahjong|bingo|bridge/i.test(text)) return true;
    if (category === 'tai_chi' || category === 'health') return true;
  }

  // Chinese/Cantonese/Punjabi community activities
  if (/chinese|cantonese|mandarin|punjabi|粤语|普通话|国语/i.test(text)) return true;

  return false;
}

/** More inclusive filter for library events */
function isSeniorRelevantLibrary(title: string, desc: string, category: string): boolean {
  // Library events: be more inclusive
  if (isSeniorRelevant(title, desc, category)) return true;

  const text = `${title} ${desc}`.toLowerCase();
  // Also keep workshops, book clubs, arts programs, social events
  const libKeywords = [
    'workshop', 'book club', 'arts', 'craft', 'knit', 'crochet',
    'esl', 'conversation', 'tech', 'computer', 'digital',
    'health', 'wellness', 'meditation', 'mindful',
    'adult', 'community', 'social', 'film', 'movie',
    'tax', 'financial', 'newcomer', 'immigrant',
  ];
  if (libKeywords.some((kw) => text.includes(kw))) return true;

  return false;
}

// ─── Translation ───────────────────────────────────────────────────────────────

let translationCount = 0;
const MAX_TRANSLATIONS = 100;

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

/** Batch translate up to 5 titles at once */
async function batchTranslate(titles: string[]): Promise<(string | null)[]> {
  if (translationCount >= MAX_TRANSLATIONS) return titles.map(() => null);
  const client = getDeepSeek();
  if (!client) return titles.map(() => null);

  // Filter out already-Chinese titles
  const toTranslate = titles.filter((t) => t && !hasChinese(t));
  if (toTranslate.length === 0) return titles.map(() => null);

  const remaining = MAX_TRANSLATIONS - translationCount;
  const batch = toTranslate.slice(0, Math.min(5, remaining));

  try {
    translationCount += batch.length;
    const numbered = batch.map((t, i) => `${i + 1}. ${t}`).join('\n');
    const resp = await client.chat.completions.create({
      model: 'deepseek-chat',
      messages: [
        {
          role: 'system',
          content:
            '请将以下社区活动标题翻译成自然的中文，适合老年人阅读。每行一个，保持编号格式。只返回翻译，不要其他内容。',
        },
        { role: 'user', content: numbered },
      ],
      max_tokens: 1000,
    });

    const result = resp.choices[0]?.message?.content?.trim() || '';
    const lines = result.split('\n').filter((l) => l.trim());
    const translations: Map<string, string> = new Map();

    for (const line of lines) {
      const match = line.match(/^(\d+)\.\s*(.+)/);
      if (match) {
        const idx = parseInt(match[1]) - 1;
        if (idx >= 0 && idx < batch.length) {
          translations.set(batch[idx], match[2].trim());
        }
      }
    }

    return titles.map((t) => {
      if (hasChinese(t)) return null;
      return translations.get(t) || null;
    });
  } catch (err) {
    log('warn', `Batch translation failed: ${err instanceof Error ? err.message : err}`);
    return titles.map(() => null);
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

const venueCache: Map<string, string> = new Map();

async function upsertVenue(v: VenueInput): Promise<string> {
  const cacheKey = `${v.name}||${v.address}`;
  if (venueCache.has(cacheKey)) return venueCache.get(cacheKey)!;

  // Try partial match on name
  const existing = await prisma.activityVenue.findFirst({
    where: {
      OR: [
        { name: v.name, address: v.address },
        { name: { contains: v.name, mode: 'insensitive' } },
      ],
    },
  });
  if (existing) {
    venueCache.set(cacheKey, existing.id);
    return existing.id;
  }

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
  venueCache.set(cacheKey, created.id);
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
  price?: number;
  priceNote?: string;
  registrationType: RegistrationType;
  registrationUrl?: string;
  sourceUrl: string;
  sourceName: string;
  source: DataSource;
}

/** Buffer activities for batch translation before saving */
const activityBuffer: ActivityInput[] = [];

async function flushActivities(): Promise<number> {
  if (activityBuffer.length === 0) return 0;

  let saved = 0;

  // Process in batches of 5 for translation
  for (let i = 0; i < activityBuffer.length; i += 5) {
    const batch = activityBuffer.slice(i, i + 5);
    const titles = batch.map((a) => a.title);

    // Check which ones already have titleZh in DB
    const existing = await Promise.all(
      batch.map((a) =>
        prisma.activity.findUnique({ where: { sourceUrl: a.sourceUrl }, select: { titleZh: true } }),
      ),
    );
    const needsTranslation = batch.filter((_, idx) => !existing[idx]?.titleZh);

    let translations: (string | null)[] = [];
    if (needsTranslation.length > 0 && translationCount < MAX_TRANSLATIONS) {
      translations = await batchTranslate(needsTranslation.map((a) => a.title));
    }

    let transIdx = 0;
    for (let j = 0; j < batch.length; j++) {
      const a = batch[j];
      try {
        let titleZh: string | null = null;
        if (!existing[j]?.titleZh && needsTranslation.includes(a)) {
          titleZh = translations[transIdx] || null;
          transIdx++;
        }

        await prisma.activity.upsert({
          where: { sourceUrl: a.sourceUrl },
          update: {
            title: a.title,
            ...(titleZh ? { titleZh } : {}),
            description: a.description || null,
            startTime: a.startTime,
            endTime: a.endTime || null,
            venueId: a.venueId || null,
            category: a.category,
            languages: a.languages,
            isFree: a.isFree,
            price: a.price || null,
            priceNote: a.priceNote || null,
            registrationType: a.registrationType,
            registrationUrl: a.registrationUrl || null,
            lastVerifiedAt: new Date(),
            isActive: true,
          },
          create: {
            title: a.title,
            titleZh,
            description: a.description || null,
            startTime: a.startTime,
            endTime: a.endTime || null,
            venueId: a.venueId || null,
            category: a.category,
            languages: a.languages,
            isFree: a.isFree,
            price: a.price || null,
            priceNote: a.priceNote || null,
            registrationType: a.registrationType,
            registrationUrl: a.registrationUrl || null,
            sourceUrl: a.sourceUrl,
            sourceName: a.sourceName,
            source: a.source,
            lastVerifiedAt: new Date(),
            isActive: true,
          },
        });
        saved++;
      } catch (err) {
        log('err', `  Failed to save: ${a.title} — ${err instanceof Error ? err.message : err}`);
      }
    }
  }

  activityBuffer.length = 0;
  return saved;
}

// ─── Counters ──────────────────────────────────────────────────────────────────

const counts: Record<string, number> = {};

function addCount(source: string, n: number = 1) {
  counts[source] = (counts[source] || 0) + n;
}

// ════════════════════════════════════════════════════════════════════════════════
//  1. BiblioCommons Libraries (RSS feeds)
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
  contact: { phone: string; email: string } | null;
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
      contactInfo = {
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

async function scrapeLibraryRss(
  librarySlug: string,
  libraryName: string,
  defaultCity: string,
  region: Region,
  maxPages: number,
): Promise<void> {
  log('info', `--- Scraping ${libraryName} Events (RSS) ---`);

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

      for (const evt of events) {
        try {
          if (evt.isCancelled) continue;

          const desc = stripHtml(evt.description);
          const category = inferCategory(evt.title, desc);

          // Library: use inclusive filter
          if (!isSeniorRelevantLibrary(evt.title, desc, category)) continue;
          relevantEvents++;

          const startTime = evt.startDate ? new Date(evt.startDate) : null;
          const endTime = evt.endDate ? new Date(evt.endDate) : null;
          if (!startTime || isNaN(startTime.getTime())) continue;

          // Venue
          let venueId: string | undefined;
          if (evt.location && evt.location.name && !evt.isVirtual) {
            const loc = evt.location;
            const addressParts = [loc.number, loc.street].filter(Boolean).join(' ');
            const fullAddress = [addressParts, loc.city || defaultCity, 'BC', loc.zip].filter(Boolean).join(', ');

            venueId = await upsertVenue({
              name: `${libraryName} \u2013 ${loc.name}`,
              address: fullAddress,
              region: cityToRegion(loc.city || defaultCity),
              latitude: parseFloat(loc.latitude) || 0,
              longitude: parseFloat(loc.longitude) || 0,
              phone: evt.contact?.phone || undefined,
              website: undefined,
              languages: ['English'],
            });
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
          if (evt.categories.includes('Cantonese')) langs.push('Cantonese');
          if (evt.categories.includes('Mandarin')) langs.push('Mandarin');
          if (evt.categories.includes('French')) langs.push('French');
          if (langs.length === 0) langs.push('English');

          activityBuffer.push({
            title: evt.title,
            description: desc || undefined,
            startTime,
            endTime: endTime || undefined,
            venueId,
            category,
            languages: langs,
            isFree: true,
            registrationType: regType,
            registrationUrl: regUrl,
            sourceUrl: evt.link,
            sourceName: libraryName,
            source: DataSource.PUBLIC_LIBRARY,
          });

          log('ok', `  + ${evt.title}`);
        } catch (err) {
          log('err', `  Failed: ${evt.title} \u2014 ${err instanceof Error ? err.message : err}`);
        }
      }

      await sleep(1500);
    } catch (err) {
      log('err', `  Page ${page} failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  const saved = await flushActivities();
  addCount(libraryName, saved);
  log('info', `  ${libraryName}: ${totalEvents} total, ${relevantEvents} relevant, ${saved} saved`);
}

async function scrapeBurnabyLib(): Promise<void> {
  await scrapeLibraryRss('burnaby', 'Burnaby Public Library', 'Burnaby', Region.BURNABY, 5);
}

async function scrapeSurreyLib(): Promise<void> {
  await scrapeLibraryRss('surrey', 'Surrey Libraries', 'Surrey', Region.SURREY, 5);
}

async function scrapeCoquitlamLib(): Promise<void> {
  await scrapeLibraryRss('coqlibrary', 'Coquitlam Public Library', 'Coquitlam', Region.COQUITLAM, 5);
}

async function scrapeNorthVanLib(): Promise<void> {
  await scrapeLibraryRss('nvcl', 'North Vancouver City Library', 'North Vancouver', Region.NORTH_VANCOUVER, 5);
}

// Also try HTML scraping for libraries that may not have RSS
async function scrapeLibraryHtml(
  url: string,
  libraryName: string,
  defaultCity: string,
  region: Region,
): Promise<void> {
  log('info', `--- Scraping ${libraryName} Events (HTML) ---`);

  try {
    const html = await fetchText(url);
    const $ = cheerio.load(html);

    let saved = 0;

    // Look for JSON-LD
    const jsonLdBlocks: any[] = [];
    $('script[type="application/ld+json"]').each((_i, el) => {
      try {
        const raw = $(el).html() || '';
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) jsonLdBlocks.push(...parsed);
        else jsonLdBlocks.push(parsed);
      } catch { /* skip */ }
    });

    const events = jsonLdBlocks.filter((b) => b['@type'] === 'Event');
    if (events.length > 0) {
      log('info', `  Found ${events.length} events in JSON-LD`);

      for (const evt of events) {
        try {
          const title = stripHtml(evt.name || '');
          const description = stripHtml(evt.description || '');
          const eventUrl = evt.url || url;
          const startDate = evt.startDate ? new Date(evt.startDate) : null;
          const endDate = evt.endDate ? new Date(evt.endDate) : null;

          if (!title || !startDate || isNaN(startDate.getTime())) continue;

          const category = inferCategory(title, description);
          if (!isSeniorRelevantLibrary(title, description, category)) continue;

          let venueId: string | undefined;
          const loc = evt.location;
          if (loc && loc.name) {
            const addr = loc.address;
            const addressStr = addr
              ? [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode]
                  .filter(Boolean)
                  .join(', ')
              : loc.name;

            venueId = await upsertVenue({
              name: loc.name,
              address: addressStr || loc.name,
              region,
              latitude: 0,
              longitude: 0,
              languages: ['English'],
            });
          }

          activityBuffer.push({
            title,
            description: description || undefined,
            startTime: startDate,
            endTime: endDate || undefined,
            venueId,
            category,
            languages: ['English'],
            isFree: true,
            registrationType: RegistrationType.NOT_REQUIRED,
            registrationUrl: eventUrl,
            sourceUrl: eventUrl,
            sourceName: libraryName,
            source: DataSource.PUBLIC_LIBRARY,
          });
          log('ok', `  + ${title}`);
        } catch (err) {
          log('err', `  Event error: ${err instanceof Error ? err.message : err}`);
        }
      }

      saved = await flushActivities();
    }

    // Try __NEXT_DATA__
    if (saved === 0) {
      const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (nextDataMatch) {
        try {
          const nextData = JSON.parse(nextDataMatch[1]);
          const props = nextData?.props?.pageProps;
          if (props?.events || props?.items) {
            const items = props.events || props.items || [];
            log('info', `  Found ${items.length} events in __NEXT_DATA__`);

            for (const item of items) {
              const title = item.title || item.name || '';
              const description = item.description || item.body || '';
              const eventUrl = item.url || item.slug ? `${url}/${item.slug}` : url;
              const startStr = item.startDate || item.start || item.date;
              const startDate = startStr ? new Date(startStr) : null;

              if (!title || !startDate || isNaN(startDate.getTime())) continue;

              const category = inferCategory(title, description);
              if (!isSeniorRelevantLibrary(title, description, category)) continue;

              activityBuffer.push({
                title,
                description: stripHtml(description) || undefined,
                startTime: startDate,
                category,
                languages: ['English'],
                isFree: true,
                registrationType: RegistrationType.NOT_REQUIRED,
                sourceUrl: eventUrl,
                sourceName: libraryName,
                source: DataSource.PUBLIC_LIBRARY,
              });
              log('ok', `  + ${title}`);
            }
            saved = await flushActivities();
          }
        } catch { /* skip malformed */ }
      }
    }

    // Fallback: parse event cards from HTML
    if (saved === 0) {
      // Common event card selectors
      const selectors = [
        '.event-card', '.event-item', '.event-listing', '.events-list-item',
        '.views-row', 'article.event', '[class*="event"]', '.listing-item',
      ];

      for (const sel of selectors) {
        const cards = $(sel);
        if (cards.length > 0) {
          log('info', `  Found ${cards.length} event cards with selector: ${sel}`);
          cards.each((_i, card) => {
            const $card = $(card);
            const title = $card.find('h2, h3, h4, .title, .event-title, a').first().text().trim();
            const dateText = $card.find('.date, .event-date, time, .event-time').first().text().trim();
            const link = $card.find('a').first().attr('href') || '';
            const desc = $card.find('.description, .event-description, p').first().text().trim();

            if (!title) return;

            const category = inferCategory(title, desc);
            if (!isSeniorRelevantLibrary(title, desc, category)) return;

            let startTime: Date;
            if (dateText) {
              const parsed = new Date(dateText);
              startTime = isNaN(parsed.getTime()) ? new Date() : parsed;
            } else {
              startTime = new Date();
              startTime.setHours(9, 0, 0, 0);
            }

            const fullUrl = link.startsWith('http') ? link : link.startsWith('/') ? new URL(link, url).href : url;

            activityBuffer.push({
              title,
              description: desc || undefined,
              startTime,
              category,
              languages: ['English'],
              isFree: true,
              registrationType: RegistrationType.NOT_REQUIRED,
              sourceUrl: fullUrl,
              sourceName: libraryName,
              source: DataSource.PUBLIC_LIBRARY,
            });
            log('ok', `  + ${title}`);
          });
          saved = await flushActivities();
          break;
        }
      }
    }

    addCount(libraryName, saved);
    log('info', `  ${libraryName} HTML: ${saved} activities saved`);
  } catch (err) {
    log('err', `  ${libraryName} HTML scrape failed: ${err instanceof Error ? err.message : err}`);
  }
}

// ════════════════════════════════════════════════════════════════════════════════
//  2. ActiveNet Municipal Recreation
// ════════════════════════════════════════════════════════════════════════════════

interface ActiveNetConfig {
  city: string;
  url: string;
  region: Region;
  sourceName: string;
}

const ACTIVENET_SOURCES: ActiveNetConfig[] = [
  {
    city: 'Vancouver',
    url: 'https://anc.ca.apm.activecommunities.com/vancouver/activity/search?onlineSiteId=0&activity_select_param=2&activity_keyword=senior',
    region: Region.VANCOUVER,
    sourceName: 'City of Vancouver Recreation',
  },
  {
    city: 'Surrey',
    url: 'https://anc.ca.apm.activecommunities.com/surrey/activity/search?activity_keyword=senior',
    region: Region.SURREY,
    sourceName: 'City of Surrey Recreation',
  },
  {
    city: 'Coquitlam',
    url: 'https://anc.ca.apm.activecommunities.com/coquitlam/activity/search?activity_keyword=senior',
    region: Region.COQUITLAM,
    sourceName: 'City of Coquitlam Recreation',
  },
  {
    city: 'North Vancouver',
    url: 'https://anc.ca.apm.activecommunities.com/northvancouver/activity/search?activity_keyword=senior',
    region: Region.NORTH_VANCOUVER,
    sourceName: 'City of North Vancouver Recreation',
  },
  {
    city: 'New Westminster',
    url: 'https://anc.ca.apm.activecommunities.com/newwestminster/activity/search?activity_keyword=senior',
    region: Region.NEW_WESTMINSTER,
    sourceName: 'City of New Westminster Recreation',
  },
  {
    city: 'Delta',
    url: 'https://anc.ca.apm.activecommunities.com/delta/activity/search?activity_keyword=senior',
    region: Region.DELTA,
    sourceName: 'City of Delta Recreation',
  },
  {
    city: 'Langley',
    url: 'https://anc.ca.apm.activecommunities.com/langley/activity/search?activity_keyword=senior',
    region: Region.LANGLEY,
    sourceName: 'City of Langley Recreation',
  },
];

async function scrapeActiveNet(cfg: ActiveNetConfig): Promise<void> {
  log('info', `--- Scraping ActiveNet: ${cfg.city} ---`);

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(10_000);

    log('info', `  Navigating to ${cfg.url}`);
    await page.goto(cfg.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });

    // Wait for activity cards to render — try up to 15 seconds
    const cardSelectors = [
      '.activity-card',
      '.result-item',
      '.activity-item',
      '.search-result',
      '[class*="activity-card"]',
      '[class*="ActivityCard"]',
      '[class*="search-result"]',
      '.list-item',
    ];

    // First try waiting for the most common selector
    try {
      await page.waitForSelector('.activity-card, .search-result, .result-item, [class*="activity-card"]', { timeout: 15_000 });
    } catch {
      // If no card renders in 15s, we'll still try the fallbacks
      log('warn', `  Timed out waiting for activity cards in ${cfg.city}`);
    }

    let found = false;
    for (const sel of cardSelectors) {
      try {
        const cardCount = await page.locator(sel).count();
        if (cardCount > 0) {
          log('info', `  Found ${cardCount} cards with selector: ${sel}`);
          found = true;

          // Get the full HTML and parse with Cheerio for reliability
          const html = await page.content();
          const $ = cheerio.load(html);

          $(sel).each((_i, card) => {
            try {
              const $card = $(card);
              const titleEl = $card.find('h3, h4, .activity-name, .title, a').first();
              const titleClean = titleEl.text().trim();
              if (!titleClean || titleClean.length < 3) return;

              // Get link
              const linkEl = $card.find('a').first().attr('href') || titleEl.attr('href') || '';
              const fullLink = linkEl.startsWith('http')
                ? linkEl
                : linkEl.startsWith('/')
                ? `https://anc.ca.apm.activecommunities.com${linkEl}`
                : `${cfg.url}#${encodeURIComponent(titleClean)}`;

              // Get date text
              const dateText = $card.find('[class*="date"], [class*="Date"], time, .date').first().text().trim();

              // Get location
              const locationText = $card.find('[class*="location"], [class*="Location"], .location').first().text().trim();

              // Get price
              const priceText = $card.find('[class*="price"], [class*="Price"], [class*="fee"], [class*="Fee"], .price').first().text().trim();

              // Parse date
              let startTime: Date;
              if (dateText) {
                const parsed = new Date(dateText);
                if (!isNaN(parsed.getTime())) {
                  startTime = parsed;
                } else {
                  const dateMatch = dateText.match(/(\w+ \d{1,2},?\s*\d{4})/);
                  if (dateMatch) {
                    const dp = new Date(dateMatch[1]);
                    startTime = isNaN(dp.getTime()) ? new Date() : dp;
                  } else {
                    startTime = new Date();
                  }
                }
              } else {
                startTime = new Date();
              }
              if (startTime.getHours() === 0 && startTime.getMinutes() === 0) {
                startTime.setHours(9, 0, 0, 0);
              }

              // Parse price
              let isFree = true;
              let price: number | undefined;
              let priceNote: string | undefined;
              if (priceText) {
                priceNote = priceText;
                const priceMatch = priceText.match(/\$\s*([\d.]+)/);
                if (priceMatch) {
                  price = parseFloat(priceMatch[1]);
                  if (price > 0) isFree = false;
                }
                if (/free|no charge|no cost/i.test(priceText)) isFree = true;
              }

              const desc = locationText;
              const category = inferCategory(titleClean, desc);

              activityBuffer.push({
                title: titleClean,
                description: desc || undefined,
                startTime,
                venueId: undefined,
                category,
                languages: ['English'],
                isFree,
                price,
                priceNote,
                registrationType: RegistrationType.ONLINE,
                registrationUrl: fullLink,
                sourceUrl: fullLink,
                sourceName: cfg.sourceName,
                source: DataSource.COMMUNITY_CENTRE,
              });
              log('ok', `  + ${titleClean}`);
            } catch (err) {
              // Individual card error, continue
            }
          });
          break;
        }
      } catch {
        // selector not found, try next
      }
    }

    if (!found) {
      log('warn', `  No activity cards found for ${cfg.city}, trying page content extraction`);

      // Fallback: get full HTML and parse with Cheerio
      const html = await page.content();
      const $ = cheerio.load(html);

      // Look for any links or headings with activity-like content
      const items: { title: string; link: string }[] = [];
      $('a').each((_i, el) => {
        const text = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (text.length >= 10 && text.length <= 200 && href.includes('activity')) {
          items.push({ title: text, link: href });
        }
      });

      if (items.length === 0) {
        // Try script tags for JSON data
        $('script').each((_i, el) => {
          const scriptText = $(el).html() || '';
          // Look for activity data in window.__state__ or similar
          const stateMatch = scriptText.match(/window\.__\w+__\s*=\s*(\{[\s\S]*?\});?\s*(?:<\/script>|$)/);
          if (stateMatch) {
            try {
              const state = JSON.parse(stateMatch[1]);
              const findActivities = (obj: any, depth = 0): any[] => {
                if (depth > 5) return [];
                if (Array.isArray(obj)) {
                  return obj.flatMap((item) => {
                    if (item?.activityName || item?.activity_name || item?.name) return [item];
                    return findActivities(item, depth + 1);
                  });
                }
                if (typeof obj === 'object' && obj !== null) {
                  return Object.values(obj).flatMap((v) => findActivities(v, depth + 1));
                }
                return [];
              };
              const activities = findActivities(state);
              for (const act of activities.slice(0, 50)) {
                const title = act.activityName || act.activity_name || act.name || '';
                if (title) items.push({ title, link: act.url || '' });
              }
            } catch { /* skip */ }
          }
        });
      }

      for (const item of items.slice(0, 50)) {
        const category = inferCategory(item.title, '');
        const link = item.link.startsWith('http')
          ? item.link
          : item.link.startsWith('/')
          ? `https://anc.ca.apm.activecommunities.com${item.link}`
          : `${cfg.url}#${encodeURIComponent(item.title.slice(0, 60))}`;

        activityBuffer.push({
          title: item.title,
          startTime: new Date(),
          category,
          languages: ['English'],
          isFree: false,
          registrationType: RegistrationType.ONLINE,
          registrationUrl: link,
          sourceUrl: link,
          sourceName: cfg.sourceName,
          source: DataSource.COMMUNITY_CENTRE,
        });
        log('ok', `  + ${item.title}`);
      }
    }

    const saved = await flushActivities();
    addCount(cfg.sourceName, saved);
    log('info', `  ${cfg.city} ActiveNet: ${saved} activities saved`);
  } catch (err) {
    log('err', `  ActiveNet ${cfg.city} failed: ${err instanceof Error ? err.message : err}`);
  } finally {
    if (browser) await browser.close();
  }
}

// ════════════════════════════════════════════════════════════════════════════════
//  3. NVRC Programs (North Vancouver Recreation)
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeNVRC(): Promise<void> {
  log('info', '--- Scraping NVRC Programs ---');

  try {
    const html = await fetchText('https://www.nvrc.ca/programs');
    const $ = cheerio.load(html);

    let saved = 0;

    // Look for program listings
    const selectors = [
      '.program-item', '.views-row', 'article', '.listing-item',
      '.program-listing', '.node--type-program', '[class*="program"]',
      '.field-content', 'li', '.item-list li',
    ];

    for (const sel of selectors) {
      const items = $(sel);
      if (items.length > 3) {
        log('info', `  Found ${items.length} items with selector: ${sel}`);

        items.each((_i, el) => {
          const $el = $(el);
          const title = $el.find('h2, h3, h4, a, .title').first().text().trim();
          const desc = $el.find('p, .description, .body, .field-content').first().text().trim();
          const link = $el.find('a').first().attr('href') || '';

          if (!title || title.length < 5) return;

          const category = inferCategory(title, desc);
          if (!isSeniorRelevant(title, desc, category)) return;

          const fullUrl = link.startsWith('http') ? link : link.startsWith('/') ? `https://www.nvrc.ca${link}` : 'https://www.nvrc.ca/programs';

          const startTime = new Date();
          startTime.setHours(9, 0, 0, 0);

          activityBuffer.push({
            title,
            description: desc || undefined,
            startTime,
            category,
            languages: ['English'],
            isFree: false,
            registrationType: RegistrationType.ONLINE,
            registrationUrl: fullUrl,
            sourceUrl: fullUrl,
            sourceName: 'North Vancouver Recreation Commission',
            source: DataSource.COMMUNITY_CENTRE,
          });
          log('ok', `  + ${title}`);
        });
        saved = await flushActivities();
        break;
      }
    }

    // If no cards found, try anchor text
    if (saved === 0) {
      $('a').each((_i, el) => {
        const text = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (text.length < 5 || text.length > 200) return;

        const category = inferCategory(text, '');
        if (!isSeniorRelevant(text, '', category)) return;

        const fullUrl = href.startsWith('http') ? href : href.startsWith('/') ? `https://www.nvrc.ca${href}` : 'https://www.nvrc.ca/programs';

        const startTime = new Date();
        startTime.setHours(9, 0, 0, 0);

        activityBuffer.push({
          title: text,
          startTime,
          category,
          languages: ['English'],
          isFree: false,
          registrationType: RegistrationType.ONLINE,
          registrationUrl: fullUrl,
          sourceUrl: fullUrl,
          sourceName: 'North Vancouver Recreation Commission',
          source: DataSource.COMMUNITY_CENTRE,
        });
        log('ok', `  + ${text}`);
      });
      saved = await flushActivities();
    }

    addCount('NVRC', saved);
    log('info', `  NVRC: ${saved} activities saved`);
  } catch (err) {
    log('err', `  NVRC scrape failed: ${err instanceof Error ? err.message : err}`);
  }
}

// ════════════════════════════════════════════════════════════════════════════════
//  4. New Westminster City Events
// ════════════════════════════════════════════════════════════════════════════════

async function scrapeNewWest(): Promise<void> {
  log('info', '--- Scraping New Westminster City Events ---');

  try {
    const html = await fetchText('https://www.newwestcity.ca/parks-and-recreation/events');
    const $ = cheerio.load(html);

    let saved = 0;

    // Look for JSON-LD events
    const jsonLdBlocks: any[] = [];
    $('script[type="application/ld+json"]').each((_i, el) => {
      try {
        const raw = $(el).html() || '';
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) jsonLdBlocks.push(...parsed);
        else jsonLdBlocks.push(parsed);
      } catch { /* skip */ }
    });

    const events = jsonLdBlocks.filter((b) => b['@type'] === 'Event');
    if (events.length > 0) {
      log('info', `  Found ${events.length} events in JSON-LD`);

      for (const evt of events) {
        const title = stripHtml(evt.name || '');
        const description = stripHtml(evt.description || '');
        const eventUrl = evt.url || 'https://www.newwestcity.ca/parks-and-recreation/events';
        const startDate = evt.startDate ? new Date(evt.startDate) : null;

        if (!title || !startDate || isNaN(startDate.getTime())) continue;

        const category = inferCategory(title, description);

        activityBuffer.push({
          title,
          description: description || undefined,
          startTime: startDate,
          category,
          languages: ['English'],
          isFree: true,
          registrationType: RegistrationType.NOT_REQUIRED,
          registrationUrl: eventUrl,
          sourceUrl: eventUrl,
          sourceName: 'City of New Westminster',
          source: DataSource.GOVERNMENT_PROGRAM,
        });
        log('ok', `  + ${title}`);
      }
      saved = await flushActivities();
    }

    // Fallback: parse HTML event cards
    if (saved === 0) {
      const selectors = [
        '.event-item', '.event-card', '.views-row', 'article',
        '.listing-item', '[class*="event"]', '.node--type-event',
        '.field-content', 'li.event',
      ];

      for (const sel of selectors) {
        const items = $(sel);
        if (items.length > 0) {
          log('info', `  Found ${items.length} items with: ${sel}`);

          items.each((_i, el) => {
            const $el = $(el);
            const title = $el.find('h2, h3, h4, .title, a').first().text().trim();
            const desc = $el.find('p, .description').first().text().trim();
            const link = $el.find('a').first().attr('href') || '';
            const dateText = $el.find('.date, time, .event-date').first().text().trim();

            if (!title || title.length < 5) return;

            let startTime: Date;
            if (dateText) {
              const parsed = new Date(dateText);
              startTime = isNaN(parsed.getTime()) ? new Date() : parsed;
            } else {
              startTime = new Date();
            }
            if (startTime.getHours() === 0) startTime.setHours(9, 0, 0, 0);

            const fullUrl = link.startsWith('http') ? link : link.startsWith('/') ? `https://www.newwestcity.ca${link}` : 'https://www.newwestcity.ca/parks-and-recreation/events';

            const category = inferCategory(title, desc);

            activityBuffer.push({
              title,
              description: desc || undefined,
              startTime,
              category,
              languages: ['English'],
              isFree: true,
              registrationType: RegistrationType.NOT_REQUIRED,
              sourceUrl: fullUrl,
              sourceName: 'City of New Westminster',
              source: DataSource.GOVERNMENT_PROGRAM,
            });
            log('ok', `  + ${title}`);
          });
          saved = await flushActivities();
          break;
        }
      }
    }

    // Last fallback: links that look like events
    if (saved === 0) {
      $('a').each((_i, el) => {
        const text = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (text.length < 5 || text.length > 200) return;
        if (!href.includes('event') && !href.includes('program')) return;

        const category = inferCategory(text, '');
        const fullUrl = href.startsWith('http') ? href : `https://www.newwestcity.ca${href}`;

        const startTime = new Date();
        startTime.setHours(9, 0, 0, 0);

        activityBuffer.push({
          title: text,
          startTime,
          category,
          languages: ['English'],
          isFree: true,
          registrationType: RegistrationType.NOT_REQUIRED,
          sourceUrl: fullUrl,
          sourceName: 'City of New Westminster',
          source: DataSource.GOVERNMENT_PROGRAM,
        });
        log('ok', `  + ${text}`);
      });
      saved = await flushActivities();
    }

    addCount('City of New Westminster', saved);
    log('info', `  New Westminster: ${saved} activities saved`);
  } catch (err) {
    log('err', `  New Westminster scrape failed: ${err instanceof Error ? err.message : err}`);
  }
}

// ════════════════════════════════════════════════════════════════════════════════
//  Main
// ════════════════════════════════════════════════════════════════════════════════

async function main(): Promise<void> {
  log('info', '========================================================');
  log('info', '  Municipal Recreation & Library Activity Scraper');
  log('info', '  Greater Vancouver');
  log('info', '========================================================');

  // ── 1. BiblioCommons Libraries (RSS) ──
  log('info', '');
  log('info', '=== SECTION 1: BiblioCommons Libraries (RSS) ===');

  try { await scrapeBurnabyLib(); } catch (err) { log('err', `Burnaby Library failed: ${err}`); }
  await sleep(2000);

  try { await scrapeSurreyLib(); } catch (err) { log('err', `Surrey Library failed: ${err}`); }
  await sleep(2000);

  try { await scrapeCoquitlamLib(); } catch (err) { log('err', `Coquitlam Library failed: ${err}`); }
  await sleep(2000);

  try { await scrapeNorthVanLib(); } catch (err) { log('err', `North Van Library failed: ${err}`); }
  await sleep(2000);

  // Also try direct HTML scraping as fallback for any that returned 0
  for (const lib of [
    { url: 'https://burnaby.bibliocommons.com/v2/events', name: 'Burnaby Public Library (HTML)', city: 'Burnaby', region: Region.BURNABY },
    { url: 'https://www.surreylibraries.ca/events', name: 'Surrey Libraries (HTML)', city: 'Surrey', region: Region.SURREY },
    { url: 'https://www.coqlibrary.ca/events', name: 'Coquitlam Public Library (HTML)', city: 'Coquitlam', region: Region.COQUITLAM },
    { url: 'https://www.nvcl.ca/events', name: 'North Vancouver City Library (HTML)', city: 'North Vancouver', region: Region.NORTH_VANCOUVER },
  ]) {
    if ((counts[lib.name.replace(' (HTML)', '')] || 0) === 0) {
      try { await scrapeLibraryHtml(lib.url, lib.name, lib.city, lib.region); } catch (err) { log('err', `${lib.name} failed: ${err}`); }
      await sleep(1500);
    }
  }

  // ── 2. ActiveNet Recreation ──
  log('info', '');
  log('info', '=== SECTION 2: ActiveNet Municipal Recreation ===');

  for (const cfg of ACTIVENET_SOURCES) {
    try { await scrapeActiveNet(cfg); } catch (err) { log('err', `ActiveNet ${cfg.city} failed: ${err}`); }
    await sleep(2000);
  }

  // ── 3. NVRC ──
  log('info', '');
  log('info', '=== SECTION 3: NVRC Programs ===');
  try { await scrapeNVRC(); } catch (err) { log('err', `NVRC failed: ${err}`); }
  await sleep(1500);

  // ── 4. New Westminster ──
  log('info', '');
  log('info', '=== SECTION 4: New Westminster City Events ===');
  try { await scrapeNewWest(); } catch (err) { log('err', `New Westminster failed: ${err}`); }

  // ── Summary ──
  log('info', '');
  log('info', '========================================================');
  log('info', '                    FINAL SUMMARY');
  log('info', '========================================================');

  log('info', '');
  log('info', '  Activities by source (this run):');
  let totalThisRun = 0;
  for (const [source, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    if (count > 0) {
      log('info', `    ${source}: ${count}`);
      totalThisRun += count;
    }
  }
  log('info', `    TOTAL: ${totalThisRun}`);

  log('info', `  Translations used: ${translationCount}/${MAX_TRANSLATIONS}`);

  // DB summary
  try {
    const activitiesBySource = await prisma.activity.groupBy({
      by: ['source'],
      _count: true,
    });
    const activitiesByCategory = await prisma.activity.groupBy({
      by: ['category'],
      _count: true,
    });
    const venuesByRegion = await prisma.activityVenue.groupBy({
      by: ['region'],
      _count: true,
    });

    log('info', '');
    log('info', '  Activities by source (total in DB):');
    for (const s of activitiesBySource) {
      log('info', `    ${s.source}: ${s._count}`);
    }

    log('info', '');
    log('info', '  Activities by category (total in DB):');
    for (const c of activitiesByCategory.sort((a, b) => b._count - a._count)) {
      log('info', `    ${c.category}: ${c._count}`);
    }

    log('info', '');
    log('info', '  Venues by region (total in DB):');
    for (const r of venuesByRegion) {
      log('info', `    ${r.region}: ${r._count}`);
    }

    // Sample titles
    const samples = await prisma.activity.findMany({
      where: {
        source: { in: [DataSource.PUBLIC_LIBRARY, DataSource.COMMUNITY_CENTRE, DataSource.GOVERNMENT_PROGRAM] },
      },
      select: { title: true, sourceName: true, category: true },
      orderBy: { createdAt: 'desc' },
      take: 15,
    });
    if (samples.length > 0) {
      log('info', '');
      log('info', '  Sample titles (latest):');
      for (const s of samples) {
        log('info', `    [${s.category}] ${s.title} (${s.sourceName})`);
      }
    }
  } catch (err) {
    log('err', `  DB summary failed: ${err instanceof Error ? err.message : err}`);
  }

  await prisma.$disconnect();
  log('ok', 'Done!');
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
