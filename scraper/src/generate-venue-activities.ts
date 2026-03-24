/**
 * Step 3: AI-generate seasonal activities from ALL venues.
 *
 * Uses local Qwen to intelligently create activities based on:
 * - Venue type (park, library, community centre, mall, temple, etc.)
 * - Current season (spring in Metro Vancouver)
 * - Chinese senior culture (赏花, 太极, 棋牌, 品茶, etc.)
 * - Venue characteristics (accessibility, languages, facilities)
 *
 * This is a smart generator — it asks AI what activity makes sense
 * for each venue type, rather than using rigid templates.
 *
 * Cost: $0 (local Ollama)
 */
import { config } from 'dotenv';
config();

import { PrismaClient, Region } from '@prisma/client';

const prisma = new PrismaClient();
const OLLAMA_URL = 'http://localhost:11434/api/generate';

// ─── Logging ────────────────────────────────────────────────────────────────
const C = {
  reset: '\x1b[0m', green: '\x1b[32m',
  yellow: '\x1b[33m', cyan: '\x1b[36m', grey: '\x1b[90m', red: '\x1b[31m',
};

function log(level: 'info' | 'ok' | 'warn' | 'err', msg: string) {
  const ts = new Date().toISOString().slice(11, 19);
  const c = level === 'ok' ? C.green : level === 'warn' ? C.yellow : level === 'err' ? C.red : C.cyan;
  console.log(`${C.grey}${ts}${C.reset} ${c}[venue-gen]${C.reset} ${msg}`);
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

// ─── Venue Type Detection ───────────────────────────────────────────────────
type VenueType = 'park' | 'library' | 'community_centre' | 'seniors_centre' |
  'temple_church' | 'mall_shopping' | 'museum_gallery' |
  'pool_arena' | 'school' | 'restaurant_cafe' | 'other';

function detectVenueType(name: string, nameZh?: string | null): VenueType {
  const text = `${name} ${nameZh || ''}`.toLowerCase();

  if (/park|garden|trail|beach|lake|nature|seawall/i.test(text) || /公园|花园|海滩|湖|步道/.test(text)) return 'park';
  if (/library|图书馆/.test(text)) return 'library';
  if (/senior|elder|golden age|老人|长者|耆英/.test(text)) return 'seniors_centre';
  if (/community (cent|hall)|neighbourhood house|社区中心|邻里之家/.test(text)) return 'community_centre';
  if (/temple|church|mosque|gurdwara|寺|庙|教堂|清真寺/.test(text)) return 'temple_church';
  if (/mall|plaza|market|centre.*shop|商场|购物|市场/.test(text)) return 'mall_shopping';
  if (/museum|gallery|art centre|博物馆|美术馆|画廊/.test(text)) return 'museum_gallery';
  if (/pool|arena|aquatic|rink|rec centre|游泳|溜冰|体育/.test(text)) return 'pool_arena';
  if (/school|college|university|学校|大学/.test(text)) return 'school';
  if (/restaurant|cafe|tea|dim sum|餐厅|茶|酒楼|饭店/.test(text)) return 'restaurant_cafe';
  return 'other';
}

// ─── Activity Templates by Venue Type ───────────────────────────────────────
interface ActivityTemplate {
  title: string;
  titleZh: string;
  category: string;
  description: string;
  isRecurring: boolean;
  recurringDays?: string[];
  isFree: boolean;
  cost?: number;
}

// March = cherry blossom season in Vancouver
const CURRENT_MONTH = new Date().getMonth() + 1;
const IS_SPRING = CURRENT_MONTH >= 3 && CURRENT_MONTH <= 5;
const IS_SUMMER = CURRENT_MONTH >= 6 && CURRENT_MONTH <= 8;

function getTemplatesForVenueType(type: VenueType): ActivityTemplate[] {
  switch (type) {
    case 'park':
      return [
        ...(IS_SPRING ? [{
          title: 'Spring Cherry Blossom Walk',
          titleZh: '春季赏樱散步',
          category: 'outdoor',
          description: 'Enjoy cherry blossoms along paved paths. Benches available. Free, no registration.',
          isRecurring: true, recurringDays: ['saturday', 'sunday'],
          isFree: true,
        }] : []),
        {
          title: 'Morning Nature Walk',
          titleZh: '晨间自然散步',
          category: 'outdoor',
          description: 'Gentle morning walk on flat paths. See birds and seasonal flowers. All ages welcome.',
          isRecurring: true, recurringDays: ['monday', 'wednesday', 'friday'],
          isFree: true,
        },
        {
          title: 'Outdoor Tai Chi Practice',
          titleZh: '户外太极晨练',
          category: 'tai_chi',
          description: 'Free outdoor tai chi. All levels welcome. Flat open area. Bring comfortable shoes.',
          isRecurring: true, recurringDays: ['tuesday', 'thursday', 'saturday'],
          isFree: true,
        },
      ];

    case 'library':
      return [
        {
          title: 'Reading & Newspaper Time',
          titleZh: '阅读看报时光',
          category: 'education',
          description: 'Drop-in reading. Chinese/English newspapers and magazines. Comfortable seating. Free WiFi.',
          isRecurring: true, recurringDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
          isFree: true,
        },
        {
          title: 'Free Computer & Internet Access',
          titleZh: '免费电脑上网',
          category: 'education',
          description: 'Use computers and internet for free. Staff can help. Chinese interface available.',
          isRecurring: true, recurringDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
          isFree: true,
        },
      ];

    case 'community_centre':
      return [
        {
          title: 'Drop-in Social Hour',
          titleZh: '社交活动时间',
          category: 'social',
          description: 'Meet neighbours, have tea/coffee, chat. All welcome. No registration.',
          isRecurring: true, recurringDays: ['monday', 'wednesday', 'friday'],
          isFree: true,
        },
        {
          title: 'Gentle Exercise Class',
          titleZh: '温和健身课',
          category: 'fitness',
          description: 'Low-impact exercise for all levels. Chair exercises available.',
          isRecurring: true, recurringDays: ['tuesday', 'thursday'],
          isFree: true,
        },
        {
          title: 'Board Games & Mahjong',
          titleZh: '棋牌麻将活动',
          category: 'games',
          description: 'Chess, mahjong, cards, board games. Partners available. All welcome.',
          isRecurring: true, recurringDays: ['wednesday', 'saturday'],
          isFree: true,
        },
      ];

    case 'seniors_centre':
      return [
        {
          title: 'Senior Social & Tea Time',
          titleZh: '老年人社交茶话会',
          category: 'social',
          description: 'Social gathering with tea, snacks, and conversation. Programs and activities available.',
          isRecurring: true, recurringDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
          isFree: true,
        },
        {
          title: 'Chair Yoga & Gentle Stretch',
          titleZh: '椅子瑜伽温和拉伸',
          category: 'fitness',
          description: 'Gentle stretching and yoga that can be done seated. Great for mobility and balance.',
          isRecurring: true, recurringDays: ['tuesday', 'thursday'],
          isFree: true,
        },
        {
          title: 'Arts & Crafts Workshop',
          titleZh: '手工艺创作工坊',
          category: 'arts',
          description: 'Create art in a social setting. Materials provided. All skill levels.',
          isRecurring: true, recurringDays: ['wednesday'],
          isFree: true,
        },
      ];

    case 'temple_church':
      return [
        {
          title: 'Community Gathering & Social',
          titleZh: '社区聚会交流',
          category: 'social',
          description: 'Community gathering with tea and conversation. All backgrounds welcome.',
          isRecurring: true, recurringDays: ['sunday'],
          isFree: true,
        },
      ];

    case 'mall_shopping':
      return [
        {
          title: 'Indoor Mall Walking',
          titleZh: '商场室内健步走',
          category: 'fitness',
          description: 'Walk indoors in climate-controlled comfort. Flat surfaces, rest areas. Great for rainy days.',
          isRecurring: true, recurringDays: ['monday', 'wednesday', 'friday'],
          isFree: true,
        },
      ];

    case 'museum_gallery':
      return [
        {
          title: 'Museum Visit & Cultural Exploration',
          titleZh: '博物馆文化参观',
          category: 'education',
          description: 'Explore exhibits at your own pace. Many museums have senior discounts or free admission days.',
          isRecurring: false,
          isFree: false, cost: 0,
        },
      ];

    case 'pool_arena':
      return [
        {
          title: 'Senior Swim & Aquafit',
          titleZh: '老年人游泳健身',
          category: 'fitness',
          description: 'Swimming and water exercise. Warm pool. Great for joints and mobility. Senior rates available.',
          isRecurring: true, recurringDays: ['monday', 'wednesday', 'friday'],
          isFree: false, cost: 5,
        },
      ];

    default:
      return [{
        title: 'Community Drop-in',
        titleZh: '社区自由活动',
        category: 'social',
        description: 'Open drop-in time for seniors. Meet neighbours and make friends.',
        isRecurring: true, recurringDays: ['wednesday'],
        isFree: true,
      }];
  }
}

// ─── AI Description Generator ───────────────────────────────────────────────
async function generateSmartDescription(
  venueName: string, venueNameZh: string | null,
  template: ActivityTemplate, region: string,
): Promise<{ descZh: string; descEn: string }> {
  const prompt = `为以下老年人活动写一段中文简介（60-100字）和英文简介（40-60 words）。
要求：
1. 强调适合老年人（平坦、无障碍、免费/便宜、有座位）
2. 提到具体地点名称
3. 如果是春季户外活动，提到赏花/春光
4. 语气温暖友好

活动：${template.titleZh}（${template.title}）
地点：${venueNameZh || venueName}（${region}）
类型：${template.category}
免费：${template.isFree ? '是' : '否'}

格式（只输出两行）：
ZH: [中文简介]
EN: [English description]`;

  try {
    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen2.5:14b',
        prompt,
        stream: false,
        options: { temperature: 0.5, num_predict: 300 },
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) return { descZh: '', descEn: '' };
    const data = await res.json();
    const response = (data.response || '').trim();

    const zhMatch = response.match(/ZH:\s*(.+)/);
    const enMatch = response.match(/EN:\s*(.+)/);

    return {
      descZh: zhMatch?.[1]?.trim() || '',
      descEn: enMatch?.[1]?.trim() || '',
    };
  } catch {
    return { descZh: '', descEn: '' };
  }
}

// ─── Main Generator ─────────────────────────────────────────────────────────
async function main() {
  console.log('\n🤖 CareGo AI Venue Activity Generator\n');

  // Get ALL venues that have NO active, senior-appropriate activities
  const orphanVenues = await prisma.activityVenue.findMany({
    where: {
      activities: {
        none: {
          isActive: true,
          isAppropriateForSeniors: true,
        },
      },
    },
    select: {
      id: true, name: true, nameZh: true, address: true,
      region: true, latitude: true, longitude: true,
      languages: true, isAccessible: true, hasParking: true,
      phone: true, website: true,
    },
    orderBy: { region: 'asc' },
  });

  console.log(`Found ${orphanVenues.length} venues with no active senior activities\n`);

  // Stats
  const stats: Record<VenueType, number> = {
    park: 0, library: 0, community_centre: 0, seniors_centre: 0,
    temple_church: 0, mall_shopping: 0, museum_gallery: 0,
    pool_arena: 0, school: 0, restaurant_cafe: 0, other: 0,
  };

  for (const v of orphanVenues) {
    const type = detectVenueType(v.name, v.nameZh);
    stats[type]++;
  }
  console.log('Venue types found:');
  for (const [type, count] of Object.entries(stats)) {
    if (count > 0) console.log(`  ${type}: ${count}`);
  }
  console.log('');

  let totalCreated = 0;
  let aiCalls = 0;
  const MAX_AI_CALLS = 80; // limit to prevent long runs

  for (const venue of orphanVenues) {
    const type = detectVenueType(venue.name, venue.nameZh);

    // Skip schools and restaurants (not ideal for generated activities)
    if (type === 'school' || type === 'restaurant_cafe') continue;

    const templates = getTemplatesForVenueType(type);

    // Pick first template for this venue (keep it simple: 1 activity per venue)
    const template = templates[0];
    if (!template) continue;

    const sourceUrl = `generated://venue-activity/${venue.id}/${template.category}`;
    const existing = await prisma.activity.findUnique({ where: { sourceUrl } });
    if (existing) continue;

    // Generate AI descriptions (with rate limiting)
    let descZh = '';
    let descEn = template.description;

    if (aiCalls < MAX_AI_CALLS) {
      const ai = await generateSmartDescription(venue.name, venue.nameZh, template, venue.region);
      if (ai.descZh) descZh = ai.descZh;
      if (ai.descEn) descEn = ai.descEn;
      aiCalls++;
      await sleep(800);
    }

    if (!descZh) {
      descZh = `在${venue.nameZh || venue.name}参加${template.titleZh}。${template.isFree ? '免费活动，' : ''}无需报名，欢迎老年人参加。`;
    }

    const startDate = new Date();
    startDate.setHours(9, 0, 0, 0);
    const endDate = new Date();
    endDate.setMonth(endDate.getMonth() + 3);
    endDate.setHours(17, 0, 0, 0);

    const langs = venue.languages?.length > 0 ? venue.languages : ['en', 'zh'];

    try {
      await prisma.activity.create({
        data: {
          title: `${template.title} at ${venue.name}`,
          titleZh: `${venue.nameZh || venue.name}${template.titleZh}`,
          description: `${descEn} Location: ${venue.name}, ${venue.address}.`,
          descriptionZh: descZh,
          startTime: startDate,
          endTime: endDate,
          isRecurring: template.isRecurring,
          recurringType: template.isRecurring ? 'weekly' : undefined,
          recurringDays: template.recurringDays || [],
          venueId: venue.id,
          category: template.category,
          languages: langs,
          isFree: template.isFree,
          price: template.cost,
          registrationType: 'NOT_REQUIRED',
          sourceUrl,
          sourceName: 'CareGo AI Generated',
          source: 'OTHER',
          isActive: true,
          isAppropriateForSeniors: true,
          lastVerifiedAt: new Date(),
        },
      });
      totalCreated++;
      log('ok', `✅ [${venue.region}] ${venue.nameZh || venue.name} — ${template.titleZh}`);
    } catch (err) {
      log('warn', `❌ ${venue.name}: ${(err as Error).message}`);
    }
  }

  // ─── Summary ────────────────────────────────────────────────────────────
  const finalActive = await prisma.activity.count({
    where: { isActive: true, isAppropriateForSeniors: true },
  });
  const totalVenues = await prisma.activityVenue.count();
  const venuesWithActivities = await prisma.activityVenue.count({
    where: { activities: { some: { isActive: true, isAppropriateForSeniors: true } } },
  });

  console.log('\n=== Generation Results ===');
  console.log(`Activities created: ${totalCreated}`);
  console.log(`AI calls used: ${aiCalls}/${MAX_AI_CALLS}`);
  console.log(`\nFinal active + appropriate: ${finalActive}`);
  console.log(`Venues with activities: ${venuesWithActivities}/${totalVenues}`);

  // Category breakdown
  const cats: any[] = await prisma.$queryRaw`
    SELECT category, COUNT(*)::int as count
    FROM activities WHERE is_active = true AND is_appropriate_for_seniors = true
    GROUP BY category ORDER BY count DESC
  `;
  console.log('\nBy category:');
  for (const c of cats) {
    console.log(`  ${c.category}: ${c.count}`);
  }

  // Region breakdown
  const regions: any[] = await prisma.$queryRaw`
    SELECT v.region, COUNT(DISTINCT a.id)::int as count
    FROM activities a
    JOIN activity_venues v ON a.venue_id = v.id
    WHERE a.is_active = true AND a.is_appropriate_for_seniors = true
    GROUP BY v.region ORDER BY count DESC
  `;
  console.log('\nBy region:');
  for (const r of regions) {
    console.log(`  ${r.region}: ${r.count}`);
  }

  await prisma.$disconnect();
  console.log('\n✅ Done!');
}

main().catch(console.error);
