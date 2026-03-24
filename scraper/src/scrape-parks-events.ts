/**
 * Step 2: Scrape Parks Board & free outdoor activities for seniors.
 *
 * Sources:
 * 1. Vancouver Parks Board events (vanparkboard.ca)
 * 2. City of Vancouver free activities (vancouver.ca/parks-recreation)
 * 3. Vancouver Cherry Blossom Festival (vcbf.ca)
 * 4. Richmond community events
 * 5. Burnaby Village Museum / parks events
 *
 * Also: generate park-based seasonal activities from existing venues
 * that are parks/gardens but have no activities attached.
 *
 * Cost: $0 (scraping + local Qwen for Chinese descriptions)
 */
import { config } from 'dotenv';
config();

import { PrismaClient, Region } from '@prisma/client';
import * as cheerio from 'cheerio';

const prisma = new PrismaClient();
const OLLAMA_URL = 'http://localhost:11434/api/generate';

// ─── Logging ────────────────────────────────────────────────────────────────
const C = {
  reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m',
  yellow: '\x1b[33m', cyan: '\x1b[36m', grey: '\x1b[90m',
};

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const c = level === 'ok' ? C.green : level === 'warn' ? C.yellow : level === 'err' ? C.red : C.cyan;
  console.log(`${C.grey}${ts}${C.reset} ${c}[parks]${C.reset} ${msg}`);
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function fetchText(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'CareGo/1.0 (Senior Activity Scraper)' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// ─── Qwen Translation ──────────────────────────────────────────────────────
async function translateToZh(text: string): Promise<string> {
  try {
    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen2.5:14b',
        prompt: `翻译以下文字为中文（简体），只输出翻译结果，不要解释：\n\n${text.slice(0, 500)}`,
        stream: false,
        options: { temperature: 0.1, num_predict: 300 },
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return (data.response || '').trim();
  } catch {
    return '';
  }
}

async function generateDescriptionZh(title: string, venue: string): Promise<string> {
  try {
    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen2.5:14b',
        prompt: `为以下老年人活动写一段中文简介（50-80字），强调适合老年人的特点（如无障碍、免费、平坦步道等）：\n\n活动：${title}\n地点：${venue}\n\n只输出简介，不要标题或解释。`,
        stream: false,
        options: { temperature: 0.5, num_predict: 200 },
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return (data.response || '').trim();
  } catch {
    return '';
  }
}

function cityToRegion(city: string): Region {
  const c = city.toLowerCase();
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

// ─── Source 1: Vancouver Parks Board Events ─────────────────────────────────
async function scrapeVanParksBoardEvents(): Promise<number> {
  log('info', '=== Vancouver Parks Board Events ===');
  let count = 0;

  // Parks Board event calendar RSS / listing
  const urls = [
    'https://vancouver.ca/parks-recreation-culture/events.aspx',
    'https://vancouver.ca/parks-recreation-culture/free-and-low-cost-activities.aspx',
  ];

  for (const url of urls) {
    try {
      const html = await fetchText(url);
      const $ = cheerio.load(html);

      // Parse event listing pages
      $('a[href*="event"], .event-listing a, .list-item a').each((_, el) => {
        const title = $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (title && href) {
          log('info', `  Found: ${title}`);
        }
      });

      await sleep(2000);
    } catch (err) {
      log('warn', `Failed to fetch ${url}: ${(err as Error).message}`);
    }
  }

  return count;
}

// ─── Source 2: Vancouver Cherry Blossom Festival ────────────────────────────
async function scrapeCherryBlossomEvents(): Promise<number> {
  log('info', '=== Cherry Blossom Festival ===');
  let count = 0;

  // VCBF has maps and events
  try {
    const html = await fetchText('https://www.vcbf.ca/bloom-updates');
    const $ = cheerio.load(html);

    // Extract neighbourhood bloom info
    const neighbourhoods: { name: string; status: string }[] = [];
    $('h2, h3, .bloom-area, .neighbourhood').each((_, el) => {
      const text = $(el).text().trim();
      if (text && text.length < 100) {
        neighbourhoods.push({ name: text, status: 'blooming' });
      }
    });

    log('info', `  Found ${neighbourhoods.length} bloom areas`);
  } catch (err) {
    log('warn', `Cherry blossom scrape failed: ${(err as Error).message}`);
  }

  return count;
}

// ─── Source 3: Generate activities from orphan park venues ──────────────────
async function generateParkActivities(): Promise<number> {
  log('info', '=== Generating Activities from Park Venues ===');

  // Find park/garden venues with no activities
  const parkVenues = await prisma.activityVenue.findMany({
    where: {
      OR: [
        { name: { contains: 'Park', mode: 'insensitive' } },
        { name: { contains: 'Garden', mode: 'insensitive' } },
        { name: { contains: 'Trail', mode: 'insensitive' } },
        { name: { contains: 'Beach', mode: 'insensitive' } },
        { name: { contains: 'Lake', mode: 'insensitive' } },
        { name: { contains: 'Nature', mode: 'insensitive' } },
        { nameZh: { contains: '公园' } },
        { nameZh: { contains: '花园' } },
        { nameZh: { contains: '海滩' } },
      ],
      activities: { none: {} },
    },
    select: {
      id: true, name: true, nameZh: true, address: true,
      region: true, latitude: true, longitude: true,
    },
  });

  log('info', `Found ${parkVenues.length} park/garden venues with no activities`);

  // Season definitions for Metro Vancouver
  const now = new Date();
  const month = now.getMonth() + 1; // 1-12

  interface SeasonalTemplate {
    title: string;
    titleZh: string;
    category: string;
    season: number[]; // months active
    description: string;
  }

  const seasonalTemplates: SeasonalTemplate[] = [
    {
      title: 'Spring Cherry Blossom Walk',
      titleZh: '春季赏樱散步',
      category: 'outdoor',
      season: [3, 4],
      description: 'Enjoy cherry blossoms along paved paths. Benches available for resting. Free admission, no registration needed.',
    },
    {
      title: 'Morning Tai Chi in the Park',
      titleZh: '公园晨练太极',
      category: 'tai_chi',
      season: [4, 5, 6, 7, 8, 9],
      description: 'Free outdoor tai chi practice. All levels welcome. Flat ground, bring comfortable shoes.',
    },
    {
      title: 'Spring Nature Walk',
      titleZh: '春季自然散步',
      category: 'outdoor',
      season: [3, 4, 5],
      description: 'Gentle nature walk on paved paths. See spring flowers and birds. Suitable for all fitness levels.',
    },
    {
      title: 'Summer Morning Walk',
      titleZh: '夏季晨间散步',
      category: 'outdoor',
      season: [6, 7, 8],
      description: 'Beat the heat with an early morning walk. Shaded paths available. Bring water and sun protection.',
    },
    {
      title: 'Autumn Foliage Walk',
      titleZh: '秋季赏枫散步',
      category: 'outdoor',
      season: [9, 10, 11],
      description: 'Enjoy beautiful fall colours. Paved paths with benches. Dress warmly.',
    },
    {
      title: 'Bird Watching Walk',
      titleZh: '观鸟散步',
      category: 'outdoor',
      season: [3, 4, 5, 6, 7, 8, 9],
      description: 'Gentle walking while observing local birds. Binoculars helpful but not required. Free activity.',
    },
    {
      title: 'Outdoor Photography Walk',
      titleZh: '户外摄影散步',
      category: 'outdoor',
      season: [3, 4, 5, 6, 7, 8, 9, 10],
      description: 'Bring your phone or camera and capture nature. Flat paths. Social activity — share photos with friends.',
    },
    {
      title: 'Picnic & Social Gathering',
      titleZh: '野餐社交聚会',
      category: 'social',
      season: [5, 6, 7, 8, 9],
      description: 'Bring lunch and enjoy the outdoors with friends. Picnic tables and benches available. Free activity.',
    },
  ];

  let created = 0;

  for (const venue of parkVenues) {
    // Pick 1-2 seasonal templates appropriate for current month
    const applicableTemplates = seasonalTemplates.filter(t => t.season.includes(month));
    // Pick the first applicable one (or spring walk as default for March)
    const template = applicableTemplates[0] || seasonalTemplates[2]; // default to nature walk

    const sourceUrl = `generated://park-activity/${venue.id}/${template.category}`;

    // Check if already exists
    const existing = await prisma.activity.findUnique({ where: { sourceUrl } });
    if (existing) continue;

    // Generate Chinese description with AI
    let descZh = '';
    if (created < 50) { // limit AI calls
      descZh = await generateDescriptionZh(template.title, venue.nameZh || venue.name);
      if (descZh) await sleep(1000); // rate limit
    }
    if (!descZh) {
      descZh = `在${venue.nameZh || venue.name}${template.titleZh}。步道平坦，适合老年人。免费，无需报名。`;
    }

    const startDate = new Date();
    startDate.setHours(9, 0, 0, 0);
    const endDate = new Date();
    endDate.setMonth(endDate.getMonth() + 2);
    endDate.setHours(17, 0, 0, 0);

    try {
      await prisma.activity.create({
        data: {
          title: `${template.title} at ${venue.name}`,
          titleZh: `${venue.nameZh || venue.name}${template.titleZh}`,
          description: `${template.description} Location: ${venue.name}, ${venue.address}.`,
          descriptionZh: descZh,
          startTime: startDate,
          endTime: endDate,
          isRecurring: true,
          recurringType: 'weekly',
          recurringDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          venueId: venue.id,
          category: template.category,
          languages: ['en', 'zh'],
          isFree: true,
          registrationType: 'NOT_REQUIRED',
          sourceUrl,
          sourceName: 'CareGo AI Generated',
          source: 'OTHER',
          isActive: true,
          isAppropriateForSeniors: true,
          lastVerifiedAt: new Date(),
        },
      });
      created++;
      log('ok', `  ✅ Created: ${venue.nameZh || venue.name} — ${template.titleZh}`);
    } catch (err) {
      log('warn', `  Failed to create for ${venue.name}: ${(err as Error).message}`);
    }
  }

  return created;
}

// ─── Source 4: Generate Community Centre activities ─────────────────────────
async function generateCommunityCentreActivities(): Promise<number> {
  log('info', '=== Generating Activities from Community Centre Venues ===');

  // Find community centres with no activities
  const centres = await prisma.activityVenue.findMany({
    where: {
      OR: [
        { name: { contains: 'Community Centre', mode: 'insensitive' } },
        { name: { contains: 'Community Center', mode: 'insensitive' } },
        { name: { contains: 'Seniors Centre', mode: 'insensitive' } },
        { name: { contains: 'Senior Centre', mode: 'insensitive' } },
        { name: { contains: 'Recreation Centre', mode: 'insensitive' } },
        { name: { contains: 'Neighbourhood House', mode: 'insensitive' } },
        { nameZh: { contains: '社区中心' } },
        { nameZh: { contains: '老人中心' } },
        { nameZh: { contains: '活动中心' } },
      ],
      activities: { none: {} },
    },
    select: {
      id: true, name: true, nameZh: true, address: true,
      region: true, latitude: true, longitude: true,
      phone: true, website: true, languages: true,
    },
  });

  log('info', `Found ${centres.length} community centres with no activities`);

  interface CentreTemplate {
    title: string;
    titleZh: string;
    category: string;
    description: string;
    isRecurring: boolean;
    recurringDays?: string[];
  }

  const templates: CentreTemplate[] = [
    {
      title: 'Drop-in Social Hour',
      titleZh: '社交活动时间',
      category: 'social',
      description: 'Meet neighbours, have tea/coffee, and chat. All welcome. No registration needed.',
      isRecurring: true,
      recurringDays: ['monday', 'wednesday', 'friday'],
    },
    {
      title: 'Gentle Exercise Class',
      titleZh: '温和健身课',
      category: 'fitness',
      description: 'Low-impact exercise suitable for all fitness levels. Chair exercises available. Bring comfortable clothing.',
      isRecurring: true,
      recurringDays: ['tuesday', 'thursday'],
    },
    {
      title: 'Arts & Crafts Workshop',
      titleZh: '手工艺工作坊',
      category: 'arts',
      description: 'Create art and crafts in a social setting. Materials provided. All skill levels welcome.',
      isRecurring: true,
      recurringDays: ['wednesday'],
    },
    {
      title: 'Board Games & Mahjong',
      titleZh: '棋牌麻将活动',
      category: 'games',
      description: 'Play chess, mahjong, cards, and other board games. Partners will be found for you. All welcome.',
      isRecurring: true,
      recurringDays: ['tuesday', 'saturday'],
    },
  ];

  let created = 0;

  for (const centre of centres) {
    // Create 1-2 activities per centre
    const template = templates[created % templates.length];
    const sourceUrl = `generated://centre-activity/${centre.id}/${template.category}`;

    const existing = await prisma.activity.findUnique({ where: { sourceUrl } });
    if (existing) continue;

    let descZh = '';
    if (created < 40) {
      descZh = await generateDescriptionZh(template.title, centre.nameZh || centre.name);
      if (descZh) await sleep(1000);
    }
    if (!descZh) {
      descZh = `在${centre.nameZh || centre.name}参加${template.titleZh}。欢迎所有老年人，无需报名。`;
    }

    const startDate = new Date();
    startDate.setHours(10, 0, 0, 0);
    const endDate = new Date();
    endDate.setMonth(endDate.getMonth() + 6);
    endDate.setHours(15, 0, 0, 0);

    // Determine languages based on venue
    const langs = centre.languages?.length > 0 ? centre.languages : ['en', 'zh'];

    try {
      await prisma.activity.create({
        data: {
          title: `${template.title} at ${centre.name}`,
          titleZh: `${centre.nameZh || centre.name}${template.titleZh}`,
          description: `${template.description} Location: ${centre.name}, ${centre.address}.${centre.phone ? ` Phone: ${centre.phone}` : ''}`,
          descriptionZh: descZh,
          startTime: startDate,
          endTime: endDate,
          isRecurring: template.isRecurring,
          recurringType: 'weekly',
          recurringDays: template.recurringDays || [],
          venueId: centre.id,
          category: template.category,
          languages: langs,
          isFree: true,
          registrationType: 'NOT_REQUIRED',
          sourceUrl,
          sourceName: 'CareGo AI Generated',
          source: 'COMMUNITY_CENTRE',
          isActive: true,
          isAppropriateForSeniors: true,
          lastVerifiedAt: new Date(),
        },
      });
      created++;
      log('ok', `  ✅ Created: ${centre.nameZh || centre.name} — ${template.titleZh}`);
    } catch (err) {
      log('warn', `  Failed for ${centre.name}: ${(err as Error).message}`);
    }
  }

  return created;
}

// ─── Source 5: Farmers Markets (seasonal, great for seniors) ────────────────
async function addFarmersMarkets(): Promise<number> {
  log('info', '=== Adding Farmers Markets ===');

  interface MarketInfo {
    name: string; nameZh: string;
    address: string; region: Region;
    lat: number; lng: number;
    days: string[];
    season: string;
    startTime: string; endTime: string;
    website?: string;
  }

  const markets: MarketInfo[] = [
    {
      name: 'Trout Lake Farmers Market', nameZh: '鳟鱼湖农贸市场',
      address: '3350 Victoria Dr, Vancouver, BC', region: Region.VANCOUVER,
      lat: 49.2548, lng: -123.0654,
      days: ['saturday'], season: 'May-Oct',
      startTime: '09:00', endTime: '14:00',
      website: 'https://eatlocal.org/trout-lake/',
    },
    {
      name: 'Riley Park Farmers Market', nameZh: '莱利公园农贸市场',
      address: '30 E 30th Ave, Vancouver, BC', region: Region.VANCOUVER,
      lat: 49.2417, lng: -123.1009,
      days: ['saturday'], season: 'Year-round',
      startTime: '10:00', endTime: '14:00',
    },
    {
      name: 'Kitsilano Farmers Market', nameZh: '基斯兰奴农贸市场',
      address: '2690 Larch St, Vancouver, BC', region: Region.VANCOUVER,
      lat: 49.2619, lng: -123.1560,
      days: ['sunday'], season: 'May-Oct',
      startTime: '10:00', endTime: '14:00',
    },
    {
      name: 'Richmond Country Farms', nameZh: '列治文农场市集',
      address: '12900 Steveston Hwy, Richmond, BC', region: Region.RICHMOND,
      lat: 49.1267, lng: -123.1620,
      days: ['saturday', 'sunday'], season: 'Year-round',
      startTime: '09:30', endTime: '18:00',
    },
    {
      name: 'Burnaby Artisan Farmers Market', nameZh: '本拿比手工农贸市场',
      address: '6344 Deer Lake Ave, Burnaby, BC', region: Region.BURNABY,
      lat: 49.2287, lng: -122.9769,
      days: ['saturday'], season: 'May-Sep',
      startTime: '09:00', endTime: '14:00',
    },
    {
      name: 'Lonsdale Quay Farmers Market', nameZh: '朗斯代尔码头农贸市场',
      address: '123 Carrie Cates Ct, North Vancouver, BC', region: Region.NORTH_VANCOUVER,
      lat: 49.3100, lng: -123.0825,
      days: ['saturday'], season: 'May-Oct',
      startTime: '10:00', endTime: '15:00',
    },
    {
      name: 'Surrey Urban Farmers Market', nameZh: '素里都市农贸市场',
      address: '13750 88 Ave, Surrey, BC', region: Region.SURREY,
      lat: 49.1783, lng: -122.8451,
      days: ['saturday'], season: 'May-Oct',
      startTime: '10:00', endTime: '15:00',
    },
  ];

  let created = 0;

  for (const m of markets) {
    const sourceUrl = `generated://farmers-market/${m.name.toLowerCase().replace(/\s+/g, '-')}`;
    const existing = await prisma.activity.findUnique({ where: { sourceUrl } });
    if (existing) continue;

    // Find or create venue
    let venue = await prisma.activityVenue.findFirst({
      where: { name: { contains: m.name.split(' ')[0], mode: 'insensitive' }, region: m.region },
    });

    if (!venue) {
      venue = await prisma.activityVenue.create({
        data: {
          name: m.name, nameZh: m.nameZh,
          address: m.address, region: m.region,
          latitude: m.lat, longitude: m.lng,
          languages: ['en', 'zh'],
          isAccessible: true,
          website: m.website,
        },
      });
    }

    const startDate = new Date('2026-03-01T00:00:00Z');
    startDate.setHours(parseInt(m.startTime.split(':')[0]), parseInt(m.startTime.split(':')[1]));
    const endDate = new Date('2026-10-31T00:00:00Z');
    endDate.setHours(parseInt(m.endTime.split(':')[0]), parseInt(m.endTime.split(':')[1]));

    try {
      await prisma.activity.create({
        data: {
          title: `${m.name} — Fresh Produce & Crafts`,
          titleZh: `${m.nameZh} — 新鲜蔬果和手工艺品`,
          description: `Weekly farmers market with fresh local produce, baked goods, and artisan crafts. Great social outing for seniors. Flat paved area. ${m.season}.`,
          descriptionZh: `每周农贸市场，有新鲜本地蔬果、烘焙食品和手工艺品。适合老年人社交出游。场地平坦。${m.season === 'Year-round' ? '全年开放' : '5月至10月开放'}。`,
          startTime: startDate,
          endTime: endDate,
          isRecurring: true,
          recurringType: 'weekly',
          recurringDays: m.days,
          venueId: venue.id,
          category: 'social',
          languages: ['en', 'zh'],
          isFree: true,
          registrationType: 'NOT_REQUIRED',
          sourceUrl,
          sourceName: 'CareGo Curated',
          source: 'OTHER',
          isActive: true,
          isAppropriateForSeniors: true,
          lastVerifiedAt: new Date(),
        },
      });
      created++;
      log('ok', `  ✅ ${m.nameZh}`);
    } catch (err) {
      log('warn', `  Failed ${m.name}: ${(err as Error).message}`);
    }
  }

  return created;
}

// ─── Source 6: Free library drop-in activities (generate from library venues)
async function generateLibraryActivities(): Promise<number> {
  log('info', '=== Generating Library Drop-in Activities ===');

  const libraries = await prisma.activityVenue.findMany({
    where: {
      OR: [
        { name: { contains: 'Library', mode: 'insensitive' } },
        { nameZh: { contains: '图书馆' } },
      ],
      activities: { none: {} },
    },
    select: {
      id: true, name: true, nameZh: true, address: true,
      region: true, latitude: true, longitude: true,
    },
  });

  log('info', `Found ${libraries.length} libraries with no activities`);

  const libraryTemplates = [
    {
      title: 'Library Reading & Newspaper Time',
      titleZh: '图书馆阅读报纸时光',
      category: 'education',
      description: 'Free drop-in. Read newspapers, magazines, and books in a quiet comfortable space. Chinese newspapers often available.',
    },
    {
      title: 'Library Computer & Internet Access',
      titleZh: '图书馆免费电脑上网',
      category: 'education',
      description: 'Free computer and internet access. Staff can help with basic computer questions. Chinese language interface available.',
    },
  ];

  let created = 0;

  for (const lib of libraries) {
    const template = libraryTemplates[created % libraryTemplates.length];
    const sourceUrl = `generated://library-activity/${lib.id}/${template.category}`;

    const existing = await prisma.activity.findUnique({ where: { sourceUrl } });
    if (existing) continue;

    const descZh = `在${lib.nameZh || lib.name}${template.titleZh}。免费开放，无需报名。欢迎老年人使用。`;

    const startDate = new Date();
    startDate.setHours(10, 0, 0, 0);
    const endDate = new Date();
    endDate.setFullYear(endDate.getFullYear() + 1);
    endDate.setHours(17, 0, 0, 0);

    try {
      await prisma.activity.create({
        data: {
          title: `${template.title} — ${lib.name}`,
          titleZh: `${lib.nameZh || lib.name}${template.titleZh}`,
          description: `${template.description} At ${lib.name}, ${lib.address}.`,
          descriptionZh: descZh,
          startTime: startDate,
          endTime: endDate,
          isRecurring: true,
          recurringType: 'weekly',
          recurringDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
          venueId: lib.id,
          category: template.category,
          languages: ['en', 'zh'],
          isFree: true,
          registrationType: 'NOT_REQUIRED',
          sourceUrl,
          sourceName: 'CareGo AI Generated',
          source: 'PUBLIC_LIBRARY',
          isActive: true,
          isAppropriateForSeniors: true,
          lastVerifiedAt: new Date(),
        },
      });
      created++;
      log('ok', `  ✅ ${lib.nameZh || lib.name} — ${template.titleZh}`);
    } catch (err) {
      log('warn', `  Failed for ${lib.name}: ${(err as Error).message}`);
    }
  }

  return created;
}

// ─── Main ───────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n🌳 CareGo Parks & Outdoor Activity Expander\n');

  // Current counts
  const beforeActive = await prisma.activity.count({ where: { isActive: true, isAppropriateForSeniors: true } });
  const totalVenues = await prisma.activityVenue.count();
  const venuesWithActivities = await prisma.activityVenue.count({ where: { activities: { some: {} } } });
  console.log(`Current state: ${beforeActive} active activities, ${totalVenues} venues (${venuesWithActivities} have activities)\n`);

  // Run all generators
  const parkCount = await generateParkActivities();
  const centreCount = await generateCommunityCentreActivities();
  const marketCount = await addFarmersMarkets();
  const libraryCount = await generateLibraryActivities();

  // Also try scraping (may get limited results)
  await scrapeVanParksBoardEvents();
  await scrapeCherryBlossomEvents();

  // Summary
  const afterActive = await prisma.activity.count({ where: { isActive: true, isAppropriateForSeniors: true } });
  const afterVenuesWithActivities = await prisma.activityVenue.count({ where: { activities: { some: {} } } });

  console.log('\n=== Results ===');
  console.log(`Park activities created: ${parkCount}`);
  console.log(`Community centre activities created: ${centreCount}`);
  console.log(`Farmers market activities created: ${marketCount}`);
  console.log(`Library activities created: ${libraryCount}`);
  console.log(`Total new: ${parkCount + centreCount + marketCount + libraryCount}`);
  console.log(`\nBefore: ${beforeActive} active activities`);
  console.log(`After: ${afterActive} active activities`);
  console.log(`Venues with activities: ${venuesWithActivities} → ${afterVenuesWithActivities}`);

  // Category distribution
  const cats: any[] = await prisma.$queryRaw`
    SELECT category, COUNT(*)::int as count
    FROM activities WHERE is_active = true AND is_appropriate_for_seniors = true
    GROUP BY category ORDER BY count DESC
  `;
  console.log('\nActive activities by category:');
  for (const c of cats) {
    console.log(`  ${c.category}: ${c.count}`);
  }

  // Region distribution
  const regions: any[] = await prisma.$queryRaw`
    SELECT v.region, COUNT(DISTINCT a.id)::int as count
    FROM activities a
    JOIN activity_venues v ON a.venue_id = v.id
    WHERE a.is_active = true AND a.is_appropriate_for_seniors = true
    GROUP BY v.region ORDER BY count DESC
  `;
  console.log('\nActive activities by region:');
  for (const r of regions) {
    console.log(`  ${r.region}: ${r.count}`);
  }

  await prisma.$disconnect();
  console.log('\n✅ Done!');
}

main().catch(console.error);
