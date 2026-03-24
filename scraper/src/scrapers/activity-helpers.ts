/**
 * Shared helpers for Vancouver area activity scrapers.
 * Used by: vancouver-parks-board, vpl-events, city-of-vancouver-events,
 *           burnaby-recreation, richmond-recreation, eventbrite-vancouver
 */

import { PrismaClient, Region, DataSource, RegistrationType } from '@prisma/client';

// ─── HTTP ──────────────────────────────────────────────────────────────────

export function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

export async function fetchText(
  url: string,
  opts: { timeout?: number; headers?: Record<string, string> } = {},
): Promise<string> {
  const { timeout = 30_000, headers = {} } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'CareGo/1.0 (Senior Activity Finder for Greater Vancouver; research-only)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-CA,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T = unknown>(
  url: string,
  opts: Parameters<typeof fetchText>[1] = {},
): Promise<T> {
  const text = await fetchText(url, {
    ...opts,
    headers: {
      Accept: 'application/json, text/plain, */*',
      ...opts.headers,
    },
  });
  return JSON.parse(text) as T;
}

// ─── Text utils ────────────────────────────────────────────────────────────

export function stripHtml(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8211;/g, '–')
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

// ─── Region mapping ────────────────────────────────────────────────────────

export function cityToRegion(city: string): Region {
  const c = city.toLowerCase().trim();
  if (c.includes('north') && c.includes('van')) return Region.NORTH_VANCOUVER;
  if (c.includes('west') && c.includes('van')) return Region.WEST_VANCOUVER;
  if (c.includes('new west')) return Region.NEW_WESTMINSTER;
  if (c.includes('vancouver')) return Region.VANCOUVER;
  if (c.includes('richmond')) return Region.RICHMOND;
  if (c.includes('burnaby')) return Region.BURNABY;
  if (c.includes('surrey')) return Region.SURREY;
  if (c.includes('coquitlam') || c.includes('port moody') || c.includes('port coquitlam')) return Region.COQUITLAM;
  if (c.includes('delta') || c.includes('ladner') || c.includes('tsawwassen')) return Region.DELTA;
  if (c.includes('langley')) return Region.LANGLEY;
  return Region.OTHER;
}

// ─── Category inference ────────────────────────────────────────────────────

export function inferCategory(title: string, desc: string): string {
  const text = `${title} ${desc}`.toLowerCase();
  if (/tai chi|tai-chi|太极|qigong|qi gong/.test(text)) return 'tai_chi';
  if (/yoga|pilates|stretch|fitness|exercise|aerobic|zumba|cardio|spin|cycle|aquafit|swim/.test(text)) return 'fitness';
  if (/dance|dancing|line dance|ballroom|folk dance|salsa|tango|waltz/.test(text)) return 'dance';
  if (/walk|hiking|stroll|hike/.test(text)) return 'fitness';
  if (/chess|mahjong|bingo|bridge|cards|cribbage|canasta|board game|puzzle|checkers|domino/.test(text)) return 'games';
  if (/cook|bak|kitchen|culinary|recipe|food prep/.test(text)) return 'cooking';
  if (/paint|art|craft|draw|pottery|ceramic|watercolour|watercolor|knit|crochet|sew|stitch|quilt|sketch|scrapbook/.test(text)) return 'arts';
  if (/music|sing|choir|concert|instrument|guitar|piano|ukulele|drum|harmonica|song/.test(text)) return 'music';
  if (/esl|english as|english class|language|conversation club|french|mandarin|cantonese|spanish/.test(text)) return 'language';
  if (/health|wellness|blood pressure|nutrition|mindful|meditation|mental health|first aid|safety|fall prevention/.test(text)) return 'health';
  if (/computer|tech|digital|internet|tablet|smartphone|ipad|email|zoom|how to use/.test(text)) return 'education';
  if (/learn|workshop|seminar|lecture|class|course|tax|financial|benefit|legal|rights|literacy/.test(text)) return 'education';
  if (/social|club|group|meetup|gathering|coffee|tea|lunch|potluck|drop-in|drop in|friend|connect/.test(text)) return 'social';
  if (/book|read|story|film|movie|photo/.test(text)) return 'social';
  return 'other';
}

// ─── Senior relevance filter ───────────────────────────────────────────────

export function isSeniorRelevant(title: string, description: string, tags: string[] = []): boolean {
  const text = `${title} ${description} ${tags.join(' ')}`.toLowerCase();

  // Strong senior-specific keywords → always include
  const strongKw = [
    'senior', '55+', '60+', '65+', '70+', 'older adult', 'elder', 'retiree', 'retirement',
    '老人', '长者', '耆老', '银发', '乐龄',
  ];
  if (strongKw.some(k => text.includes(k))) return true;

  // Activity-type keywords common for seniors
  const activityKw = [
    'tai chi', 'tai-chi', 'qigong', 'qi gong',
    'gentle', 'chair exercise', 'low impact', 'low-impact', 'seated',
    'fall prevention', 'balance class',
    'esl', 'english class', 'conversation practice',
    'knit', 'crochet', 'quilting',
    'book club', 'film club', 'reading group',
    'chess', 'mahjong', 'bingo', 'bridge',
    'computer help', 'tech help', 'digital literacy', 'internet class',
    'income tax', 'tax clinic', 'benefit workshop', 'pension',
    'blood pressure', 'health check', 'nutrition workshop',
    'mindful', 'meditation',
    'choir', 'singing',
    'watercolour', 'watercolor', 'pottery class',
    'drop-in social', 'coffee morning', 'social hour',
    'chinese', 'cantonese', 'mandarin', '中文', '普通话', '粤语',
    'punjabi', 'korean', 'filipino', 'tagalog', 'vietnamese',
    'newcomer', 'immigrant', 'settlement',
    'walking club', 'gentle yoga',
    'aquafit', 'aqua fit', 'water aerobic',
  ];
  if (activityKw.some(k => text.includes(k))) return true;

  // Category tag signals
  const seniorTags = ['seniors', 'adults', 'newcomers', '55+', 'all ages', 'active adults', 'older'];
  if (tags.some(t => seniorTags.some(st => t.toLowerCase().includes(st)))) return true;

  return false;
}

// ─── Prisma helpers ────────────────────────────────────────────────────────

export interface VenueInput {
  name: string;
  address: string;
  region: Region;
  latitude?: number;
  longitude?: number;
  phone?: string;
  website?: string;
  languages?: string[];
}

export async function upsertVenue(v: VenueInput, prisma: PrismaClient): Promise<string> {
  // Try exact name + address match first
  const exact = await prisma.activityVenue.findFirst({
    where: { name: v.name, address: v.address },
    select: { id: true },
  });
  if (exact) return exact.id;

  // Try name-only match in same region (to avoid duplicates from address variations)
  const nameMatch = await prisma.activityVenue.findFirst({
    where: { name: { equals: v.name, mode: 'insensitive' }, region: v.region },
    select: { id: true },
  });
  if (nameMatch) return nameMatch.id;

  const created = await prisma.activityVenue.create({
    data: {
      name: v.name,
      address: v.address,
      region: v.region,
      latitude: v.latitude ?? 0,
      longitude: v.longitude ?? 0,
      phone: v.phone ?? null,
      website: v.website ?? null,
      languages: v.languages ?? ['English'],
    },
  });
  return created.id;
}

export interface ActivityInput {
  title: string;
  description?: string;
  startTime: Date;
  endTime?: Date;
  isRecurring?: boolean;
  recurringType?: string;
  recurringDays?: string[];
  recurringUntil?: Date;
  venueId?: string;
  customAddress?: string;
  category: string;
  languages: string[];
  isFree: boolean;
  price?: number;
  priceNote?: string;
  registrationType: RegistrationType;
  registrationUrl?: string;
  registrationPhone?: string;
  sourceUrl: string;
  sourceName: string;
  source: DataSource;
  isAppropriateForSeniors?: boolean;
}

export async function upsertActivity(
  a: ActivityInput,
  prisma: PrismaClient,
): Promise<'created' | 'updated' | 'skipped'> {
  const data = {
    title: a.title,
    description: a.description ?? null,
    startTime: a.startTime,
    endTime: a.endTime ?? null,
    isRecurring: a.isRecurring ?? false,
    recurringType: a.recurringType ?? null,
    recurringDays: a.recurringDays ?? [],
    recurringUntil: a.recurringUntil ?? null,
    venueId: a.venueId ?? null,
    customAddress: a.customAddress ?? null,
    category: a.category,
    languages: a.languages,
    isFree: a.isFree,
    price: a.price ?? null,
    priceNote: a.priceNote ?? null,
    registrationType: a.registrationType,
    registrationUrl: a.registrationUrl ?? null,
    registrationPhone: a.registrationPhone ?? null,
    isAppropriateForSeniors: a.isAppropriateForSeniors ?? true,
    lastVerifiedAt: new Date(),
    isActive: true,
  };

  const existing = await prisma.activity.findUnique({
    where: { sourceUrl: a.sourceUrl },
    select: { id: true },
  });

  if (existing) {
    await prisma.activity.update({ where: { sourceUrl: a.sourceUrl }, data });
    return 'updated';
  }

  await prisma.activity.create({
    data: {
      ...data,
      sourceUrl: a.sourceUrl,
      sourceName: a.sourceName,
      source: a.source,
    },
  });
  return 'created';
}

export interface ScraperStats {
  source: string;
  saved: number;   // created + updated
  created: number;
  updated: number;
  skipped: number;
  errors: number;
}

export function emptyStats(source: string): ScraperStats {
  return { source, saved: 0, created: 0, updated: 0, skipped: 0, errors: 0 };
}
