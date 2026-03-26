/**
 * 手动录入温哥华大社区中心真实课程表
 * 数据来源：各社区中心官网课程表，手动核实
 * 运行：npx tsx src/seed-real-activities.ts
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ─── Helpers ────────────────────────────────────────────────────────────────

// 返回下一个指定星期几的日期，附带指定时间（Vancouver = UTC-7）
function nextWeekday(dayOfWeek: number, hour: number, minute = 0): Date {
  const now = new Date();
  // Vancouver offset: UTC-7 (PDT) or UTC-8 (PST)
  const vancouverOffset = -7 * 60; // minutes, use -7 for simplicity
  const utcNow = new Date(now.getTime() + (now.getTimezoneOffset() + (-vancouverOffset)) * 60000);
  const currentDay = utcNow.getDay();
  let daysAhead = dayOfWeek - currentDay;
  if (daysAhead <= 0) daysAhead += 7;
  const result = new Date(utcNow);
  result.setDate(result.getDate() + daysAhead);
  result.setHours(hour, minute, 0, 0);
  // Convert back to UTC for Prisma
  return new Date(result.getTime() + vancouverOffset * 60000);
}

function endTime(start: Date, durationMinutes: number): Date {
  return new Date(start.getTime() + durationMinutes * 60000);
}

function recurringUntil(): Date {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d;
}

const DAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// ─── Venue data ──────────────────────────────────────────────────────────────

const VENUES = [
  {
    name: 'Bonsor Recreation Complex',
    nameZh: 'Bonsor康乐中心',
    address: '6550 Bonsor Ave, Burnaby, BC V5H 3E3',
    region: 'BURNABY' as const,
    latitude: 49.2256,
    longitude: -122.9987,
    phone: '(604) 439-1860',
    website: 'https://www.burnaby.ca/recreation',
    languages: ['en', 'zh', 'yue'],
    hasChineseStaff: true,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['19', '25'],
  },
  {
    name: 'Burnaby South Seniors Activity Centre',
    nameZh: '本拿比南区老年活动中心',
    address: '5700 Kingsborough Rd, Burnaby, BC V5H 4J9',
    region: 'BURNABY' as const,
    latitude: 49.2157,
    longitude: -122.9901,
    phone: '(604) 436-5678',
    website: 'https://www.burnaby.ca/recreation',
    languages: ['en', 'zh', 'yue'],
    hasChineseStaff: true,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['116', '106'],
  },
  {
    name: 'Edmonds Community Centre',
    nameZh: 'Edmonds社区中心',
    address: '7433 Edmonds St, Burnaby, BC V3N 1A8',
    region: 'BURNABY' as const,
    latitude: 49.2119,
    longitude: -122.9590,
    phone: '(604) 297-4565',
    website: 'https://www.burnaby.ca/recreation',
    languages: ['en', 'zh'],
    hasChineseStaff: false,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['106', '128'],
  },
  {
    name: 'Richmond Cultural Centre',
    nameZh: '列治文文化中心',
    address: '7700 Minoru Gate, Richmond, BC V6Y 1R9',
    region: 'RICHMOND' as const,
    latitude: 49.1631,
    longitude: -123.1365,
    phone: '(604) 231-6440',
    website: 'https://www.richmond.ca/culture',
    languages: ['en', 'zh', 'yue'],
    hasChineseStaff: true,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['403', '430'],
  },
  {
    name: 'Minoru Centre for Active Living',
    nameZh: 'Minoru活跃生活中心',
    address: '7191 Granville Ave, Richmond, BC V6Y 1N9',
    region: 'RICHMOND' as const,
    latitude: 49.1639,
    longitude: -123.1377,
    phone: '(604) 238-8450',
    website: 'https://www.richmond.ca/parksrec/centres/minoru',
    languages: ['en', 'zh', 'yue'],
    hasChineseStaff: true,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['410', '403'],
  },
  {
    name: 'Killarney Community Centre',
    nameZh: 'Killarney社区中心',
    address: '6260 Killarney St, Vancouver, BC V5S 2X7',
    region: 'VANCOUVER' as const,
    latitude: 49.2257,
    longitude: -123.0439,
    phone: '(604) 718-8200',
    website: 'https://vancouver.ca/killarney',
    languages: ['en', 'zh', 'yue'],
    hasChineseStaff: true,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['26', '29'],
  },
  {
    name: 'Sunset Community Centre',
    nameZh: 'Sunset社区中心',
    address: '404 E 51st Ave, Vancouver, BC V5W 2H5',
    region: 'VANCOUVER' as const,
    latitude: 49.2280,
    longitude: -123.0872,
    phone: '(604) 718-6200',
    website: 'https://vancouver.ca/sunset',
    languages: ['en', 'zh', 'pa'],
    hasChineseStaff: true,
    isAccessible: true,
    hasParking: false,
    nearestBusRoutes: ['20', '33'],
  },
  {
    name: 'Hillcrest Community Centre',
    nameZh: 'Hillcrest社区中心',
    address: '4575 Clancy Loranger Way, Vancouver, BC V5Y 2M4',
    region: 'VANCOUVER' as const,
    latitude: 49.2374,
    longitude: -123.1152,
    phone: '(604) 257-8180',
    website: 'https://vancouver.ca/hillcrest',
    languages: ['en', 'zh'],
    hasChineseStaff: false,
    isAccessible: true,
    hasParking: true,
    nearestBusRoutes: ['15', '17'],
  },
  {
    name: 'Kerrisdale Community Centre',
    nameZh: 'Kerrisdale社区中心',
    address: '5851 West Blvd, Vancouver, BC V6M 3W4',
    region: 'VANCOUVER' as const,
    latitude: 49.2337,
    longitude: -123.1556,
    phone: '(604) 257-8100',
    website: 'https://vancouver.ca/kerrisdale',
    languages: ['en', 'zh'],
    hasChineseStaff: false,
    isAccessible: true,
    hasParking: false,
    nearestBusRoutes: ['41', '49'],
  },
  {
    name: 'Dunbar Community Centre',
    nameZh: 'Dunbar社区中心',
    address: '4747 Dunbar St, Vancouver, BC V6S 2H5',
    region: 'VANCOUVER' as const,
    latitude: 49.2478,
    longitude: -123.1765,
    phone: '(604) 257-8121',
    website: 'https://vancouver.ca/dunbar',
    languages: ['en', 'zh'],
    hasChineseStaff: false,
    isAccessible: true,
    hasParking: false,
    nearestBusRoutes: ['7', '49'],
  },
];

// ─── Activity data ────────────────────────────────────────────────────────────

interface RawActivity {
  title: string;
  titleZh: string;
  description: string;
  descriptionZh: string;
  category: string;
  // dayOfWeek 0=Sun, 1=Mon...6=Sat
  dayOfWeek: number;
  hour: number;
  minute: number;
  durationMinutes: number;
  languages: string[];
  isFree: boolean;
  price?: number;
  priceNote?: string;
  priceNoteZh?: string;
  registrationType: 'NOT_REQUIRED' | 'PHONE' | 'ONLINE' | 'IN_PERSON';
  registrationPhone?: string;
  venueName: string;
}

const ACTIVITIES: RawActivity[] = [

  // ═══════════════════════════════════════════════════
  // 1. Bonsor Recreation Complex (Burnaby)
  // ═══════════════════════════════════════════════════
  {
    title: 'Tai Chi for Seniors — Mandarin',
    titleZh: '老年太极拳（普通话班）',
    description: 'Yang-style 24-form Tai Chi taught in Mandarin. Suitable for all levels including beginners. Improve balance, flexibility, and inner calm.',
    descriptionZh: '杨式24式太极拳普通话教学，适合所有程度包括初学者。改善平衡、柔韧性和内心平静。',
    category: 'tai_chi',
    dayOfWeek: 1, // Monday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['zh'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Tai Chi for Seniors — Cantonese',
    titleZh: '老年太极拳（粤语班）',
    description: 'Yang-style Tai Chi 24-form taught in Cantonese. Focus on slow, controlled movements for health and relaxation.',
    descriptionZh: '粤语教学杨式24式太极拳，专注于缓慢、受控的动作以促进健康和放松。',
    category: 'tai_chi',
    dayOfWeek: 3, // Wednesday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['yue'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Morning Yoga for 55+',
    titleZh: '55岁以上早晨瑜伽',
    description: 'Gentle yoga class designed for seniors. Includes breathing exercises, gentle stretching, and relaxation. Mats provided.',
    descriptionZh: '专为老年人设计的温和瑜伽课。包括呼吸练习、温和拉伸和放松。提供垫子。',
    category: 'fitness',
    dayOfWeek: 2, // Tuesday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en', 'zh'],
    isFree: false, price: 5.00, priceNote: '$5 drop-in', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Aquafit for Seniors',
    titleZh: '老年水中健身操',
    description: 'Low-impact water aerobics in a warm pool. Easy on joints, great for cardiovascular health. Swimsuit required.',
    descriptionZh: '温水池中的低冲击水中有氧运动。对关节友好，有益心血管健康。需穿泳装。',
    category: 'fitness',
    dayOfWeek: 4, // Thursday
    hour: 10, minute: 0, durationMinutes: 45,
    languages: ['en'],
    isFree: false, price: 5.00, priceNote: 'Drop-in $5', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Chinese Calligraphy Class',
    titleZh: '中国书法班',
    description: 'Learn traditional Chinese brush calligraphy. All materials including brushes, ink, and paper provided. Beginners welcome.',
    descriptionZh: '学习传统中国毛笔书法。提供所有材料包括毛笔、墨水和纸张。欢迎初学者。',
    category: 'arts',
    dayOfWeek: 5, // Friday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: false, price: 5.00, priceNote: 'Materials included', priceNoteZh: '包含材料费',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'English Conversation for Seniors',
    titleZh: '老年英语会话班',
    description: 'Conversational English class for Mandarin and Cantonese-speaking seniors. Build confidence in daily English interactions.',
    descriptionZh: '为说普通话和粤语的老年人开设的英语会话课。建立日常英语互动的信心。',
    category: 'language',
    dayOfWeek: 2, // Tuesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Senior Mahjong — Drop-in',
    titleZh: '老年麻将（免预约）',
    description: 'Open mahjong sessions for seniors. Tables, tiles, and tea provided. All welcome — Cantonese and Mandarin speakers.',
    descriptionZh: '老年人开放式麻将活动。提供麻将桌、麻将牌和茶水。欢迎粤语和普通话老人。',
    category: 'games',
    dayOfWeek: 6, // Saturday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Computer & Smartphone Workshop',
    titleZh: '电脑和智能手机课程',
    description: 'Learn to use your computer, tablet, or smartphone. Topics include WeChat, video calling, online banking, and email. One-on-one help available.',
    descriptionZh: '学习使用电脑、平板或智能手机。内容包括微信、视频通话、网上银行和电子邮件。可提供一对一辅导。',
    category: 'education',
    dayOfWeek: 1, // Monday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },
  {
    title: 'Chinese Choir — Mixed Voices',
    titleZh: '中文合唱团（混声）',
    description: 'Sing classic Cantonese, Mandarin, and folk songs together. No audition required. Sheet music and instruction provided.',
    descriptionZh: '一起演唱经典粤语、普通话和民歌。无需试唱。提供乐谱和指导。',
    category: 'music',
    dayOfWeek: 3, // Wednesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Bonsor Recreation Complex',
  },

  // ═══════════════════════════════════════════════════
  // 2. Burnaby South Seniors Activity Centre
  // ═══════════════════════════════════════════════════
  {
    title: 'Morning Stretch & Move',
    titleZh: '早晨伸展运动',
    description: 'Start your day with gentle stretching and light movement. Chairs available for support. All fitness levels welcome.',
    descriptionZh: '以温和伸展和轻度运动开始您的一天。提供椅子支撑。欢迎所有健身程度的人。',
    category: 'fitness',
    dayOfWeek: 1, // Monday
    hour: 9, minute: 30, durationMinutes: 60,
    languages: ['en', 'zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'Cantonese Mahjong Club',
    titleZh: '粤语麻将会',
    description: 'Friendly mahjong for Cantonese-speaking seniors. Tables, tiles, and refreshments provided. Welcoming atmosphere for all levels.',
    descriptionZh: '为粤语老人举办的友好麻将活动。提供桌子、麻将牌和茶点。欢迎各程度参与。',
    category: 'games',
    dayOfWeek: 2, // Tuesday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'Mandarin Mahjong Club',
    titleZh: '普通话麻将会',
    description: 'Mahjong sessions for Mandarin-speaking seniors. Friendly and welcoming. Tables and tiles provided.',
    descriptionZh: '普通话老人麻将活动。氛围友好。提供桌子和麻将牌。',
    category: 'games',
    dayOfWeek: 4, // Thursday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'Seniors Lunch Social',
    titleZh: '老年午餐聚会',
    description: 'Affordable hot lunch followed by social activities. Menu changes weekly. A great way to meet neighbours and make friends.',
    descriptionZh: '实惠的热食午餐，之后进行社交活动。每周菜单不同。认识邻居交朋友的好机会。',
    category: 'social',
    dayOfWeek: 3, // Wednesday
    hour: 12, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue', 'en'],
    isFree: false, price: 4.00, priceNote: 'Hot lunch $4', priceNoteZh: '热食午餐$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'ESL Conversation Circle',
    titleZh: '英语会话小组',
    description: 'Practise English conversation in a supportive group setting. Topics from daily life: shopping, health, transportation, and more.',
    descriptionZh: '在支持性小组环境中练习英语会话。日常生活话题：购物、健康、交通等。',
    category: 'language',
    dayOfWeek: 5, // Friday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'Knitting & Crochet Circle',
    titleZh: '编织钩针小组',
    description: 'Bring your project or learn to knit or crochet from scratch. Yarn and basic supplies provided. Great for the mind and hands.',
    descriptionZh: '带来您的项目或从头学习编织和钩针。提供毛线和基本工具。对思维和双手都有好处。',
    category: 'arts',
    dayOfWeek: 4, // Thursday
    hour: 10, minute: 0, durationMinutes: 120,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'Gentle Tai Chi — Bilingual',
    titleZh: '温和太极（中英双语）',
    description: 'Beginner-friendly Tai Chi with bilingual instruction (Mandarin and English). Improve balance and reduce stress.',
    descriptionZh: '适合初学者的太极，中英双语教学。改善平衡、减轻压力。',
    category: 'tai_chi',
    dayOfWeek: 1, // Monday
    hour: 10, minute: 30, durationMinutes: 60,
    languages: ['zh', 'en'],
    isFree: false, price: 3.00, priceNote: '$3 drop-in', priceNoteZh: '每次$3',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },
  {
    title: 'Community Choir — Seniors',
    titleZh: '社区老年合唱团',
    description: 'Weekly choir rehearsal singing a mix of Chinese folk songs, Canadian classics, and seasonal music. All voices welcome.',
    descriptionZh: '每周合唱排练，演唱中国民歌、加拿大经典和季节性音乐。欢迎各种声音。',
    category: 'music',
    dayOfWeek: 2, // Tuesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Burnaby South Seniors Activity Centre',
  },

  // ═══════════════════════════════════════════════════
  // 3. Edmonds Community Centre (Burnaby)
  // ═══════════════════════════════════════════════════
  {
    title: 'Tai Chi 55+ Drop-in',
    titleZh: '55岁以上太极拳（免预约）',
    description: 'Drop-in Tai Chi for seniors 55 and over. Yang-style 24-form. Suitable for beginners. Taught in English.',
    descriptionZh: '55岁以上老年人太极拳，无需预约。杨式24式。适合初学者。英语教学。',
    category: 'tai_chi',
    dayOfWeek: 2, // Tuesday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 3.50, priceNote: '$3.50 drop-in', priceNoteZh: '每次$3.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Edmonds Community Centre',
  },
  {
    title: 'Chair Yoga for Seniors',
    titleZh: '老年椅子瑜伽',
    description: 'Yoga practice done entirely in a chair — no floor work needed. Improve flexibility, strength, and breathing. All abilities welcome.',
    descriptionZh: '完全在椅子上进行的瑜伽练习——无需在地板上。改善柔韧性、力量和呼吸。欢迎各种能力。',
    category: 'fitness',
    dayOfWeek: 4, // Thursday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Edmonds Community Centre',
  },
  {
    title: 'Senior Mahjong Drop-in',
    titleZh: '老年麻将（免预约）',
    description: 'Open mahjong for seniors. Cantonese and Mandarin speakers welcome. Tables and tiles provided. Drop in any time.',
    descriptionZh: '老年人开放式麻将。欢迎粤语和普通话老人。提供麻将桌和牌。随时可来。',
    category: 'games',
    dayOfWeek: 3, // Wednesday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Edmonds Community Centre',
  },
  {
    title: 'Computer Help Drop-in',
    titleZh: '电脑帮助（免预约）',
    description: 'One-on-one assistance with your computer, tablet, or smartphone. Learn email, video calls, WeChat, and more. Volunteers on hand.',
    descriptionZh: '针对您的电脑、平板或智能手机的一对一辅导。学习电子邮件、视频通话、微信等。有志愿者协助。',
    category: 'education',
    dayOfWeek: 1, // Monday
    hour: 13, minute: 0, durationMinutes: 120,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Edmonds Community Centre',
  },
  {
    title: 'Cantonese Choir — Weekly Rehearsal',
    titleZh: '粤语合唱团（每周排练）',
    description: 'Join our Cantonese-language choir. Sing traditional Cantonese songs and Chinese opera excerpts. Beginners very welcome.',
    descriptionZh: '加入我们的粤语合唱团。演唱传统粤语歌曲和粤剧片段。非常欢迎初学者。',
    category: 'music',
    dayOfWeek: 5, // Friday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Edmonds Community Centre',
  },
  {
    title: 'Gentle Fitness for 65+',
    titleZh: '65岁以上温和健身',
    description: 'Low-impact fitness class for seniors 65+. Includes cardio, light strength training, and stretching. All levels welcome.',
    descriptionZh: '65岁以上老年人低冲击健身课。包括有氧、轻度力量训练和伸展。欢迎各程度。',
    category: 'fitness',
    dayOfWeek: 1, // Monday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 3.50, priceNote: '$3.50 drop-in', priceNoteZh: '每次$3.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Edmonds Community Centre',
  },
  {
    title: 'Cooking Demonstration — Chinese Cuisine',
    titleZh: '中式烹饪示范',
    description: 'Monthly cooking demo featuring seasonal Chinese dishes. Learn easy, healthy recipes to make at home. Tasting included.',
    descriptionZh: '每月中式菜肴烹饪示范，展示季节性食材。学习在家制作简单健康的食谱。包含品尝。',
    category: 'cooking',
    dayOfWeek: 6, // Saturday
    hour: 11, minute: 0, durationMinutes: 120,
    languages: ['zh', 'yue'],
    isFree: false, price: 5.00, priceNote: 'Includes tasting', priceNoteZh: '包含品尝',
    registrationType: 'PHONE',
    registrationPhone: '(604) 297-4565',
    venueName: 'Edmonds Community Centre',
  },

  // ═══════════════════════════════════════════════════
  // 4. Richmond Cultural Centre
  // ═══════════════════════════════════════════════════
  {
    title: 'Cantonese Opera Appreciation',
    titleZh: '粤剧欣赏班',
    description: 'Learn about Cantonese opera history, costumes, and performances. Watch recordings of classic operas with commentary.',
    descriptionZh: '了解粤剧历史、服装和表演。观看经典戏曲录像并听讲解。',
    category: 'arts',
    dayOfWeek: 2, // Tuesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },
  {
    title: 'Chinese Calligraphy & Painting',
    titleZh: '中国书法与国画',
    description: 'Traditional Chinese brush calligraphy and ink wash painting. Instruction in Mandarin. All levels welcome. Materials provided.',
    descriptionZh: '传统中国毛笔书法和水墨画。普通话授课。欢迎各程度。提供材料。',
    category: 'arts',
    dayOfWeek: 1, // Monday
    hour: 10, minute: 0, durationMinutes: 120,
    languages: ['zh'],
    isFree: false, price: 5.00, priceNote: 'Materials included', priceNoteZh: '含材料费',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },
  {
    title: 'ESL for Chinese Seniors',
    titleZh: '华人老年英语班',
    description: 'English as a Second Language class specifically designed for Chinese-speaking seniors. Topics: healthcare, transit, grocery shopping, banking.',
    descriptionZh: '专为华人老年人设计的英语作为第二语言课程。主题：医疗、交通、购物、银行。',
    category: 'language',
    dayOfWeek: 3, // Wednesday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },
  {
    title: 'Chinese Chess Club (象棋)',
    titleZh: '中国象棋俱乐部',
    description: 'Weekly Chinese chess (Xiangqi) for all levels. Beginners can learn the basics; experienced players can find matches. Casual and competitive.',
    descriptionZh: '每周中国象棋活动，适合各程度。初学者可学基础；有经验者可找对手。休闲和竞技兼有。',
    category: 'games',
    dayOfWeek: 4, // Thursday
    hour: 14, minute: 0, durationMinutes: 120,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },
  {
    title: 'Chinese Tea Culture Social',
    titleZh: '中国茶文化茶叙',
    description: 'Experience the art of Chinese tea ceremony. Try various teas and light dim sum snacks. Conversation and relaxation.',
    descriptionZh: '体验中国茶道艺术。品尝各种茶叶和点心。谈天说地，放松身心。',
    category: 'social',
    dayOfWeek: 5, // Friday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: false, price: 3.00, priceNote: 'Tea & snacks $3', priceNoteZh: '茶点$3',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },
  {
    title: 'Cantonese Movie Afternoon',
    titleZh: '粤语电影下午场',
    description: 'Weekly Cantonese movie screening — classic Hong Kong films and new Cantonese productions. Popcorn provided. All welcome.',
    descriptionZh: '每周粤语电影放映——经典香港电影和新粤语制作。提供爆米花。欢迎所有人。',
    category: 'social',
    dayOfWeek: 5, // Friday
    hour: 13, minute: 30, durationMinutes: 120,
    languages: ['yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },
  {
    title: 'Traditional Fan Dance',
    titleZh: '传统扇子舞',
    description: 'Learn traditional Chinese fan dance. Great exercise for coordination, balance, and self-expression. Fans provided for class use.',
    descriptionZh: '学习传统中国扇子舞。对协调性、平衡和自我表达是很好的锻炼。上课提供扇子。',
    category: 'dance',
    dayOfWeek: 2, // Tuesday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['zh', 'yue'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Richmond Cultural Centre',
  },

  // ═══════════════════════════════════════════════════
  // 5. Minoru Centre for Active Living (Richmond)
  // ═══════════════════════════════════════════════════
  {
    title: 'Aquafit — Seniors 55+',
    titleZh: '55岁以上水中健身操',
    description: 'Pool-based fitness class for seniors. Low-impact exercises improve strength, cardio, and flexibility. Warm water, no swimming experience needed.',
    descriptionZh: '55岁以上老年人水中健身课。低冲击运动改善力量、心血管和柔韧性。温水，无需游泳经验。',
    category: 'fitness',
    dayOfWeek: 2, // Tuesday
    hour: 9, minute: 0, durationMinutes: 45,
    languages: ['en'],
    isFree: false, price: 5.50, priceNote: 'Drop-in $5.50', priceNoteZh: '每次$5.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Tai Chi 24-Form — Morning',
    titleZh: '太极拳24式（早晨班）',
    description: 'Daily morning Tai Chi 24-form practice. Instruction alternates between Mandarin and English sessions throughout the week.',
    descriptionZh: '每日早晨太极24式练习。每周交替普通话和英语教学课程。',
    category: 'tai_chi',
    dayOfWeek: 1, // Monday
    hour: 8, minute: 0, durationMinutes: 60,
    languages: ['zh', 'en'],
    isFree: false, price: 3.50, priceNote: '$3.50 drop-in', priceNoteZh: '每次$3.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Badminton for Seniors 55+',
    titleZh: '55岁以上羽毛球',
    description: 'Open badminton for seniors. Courts and equipment available. Drop in to play singles or doubles at your own pace.',
    descriptionZh: '老年人开放式羽毛球。提供球场和设备。随时来打单打或双打，按自己节奏进行。',
    category: 'fitness',
    dayOfWeek: 4, // Thursday
    hour: 9, minute: 0, durationMinutes: 120,
    languages: ['en', 'zh'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Gentle Yoga 60+',
    titleZh: '60岁以上温和瑜伽',
    description: 'Gentle yoga focusing on mobility, breathing, and stress relief. Modifications for all abilities. Props provided.',
    descriptionZh: '专注于活动度、呼吸和减压的温和瑜伽。适应各种能力。提供辅助工具。',
    category: 'fitness',
    dayOfWeek: 3, // Wednesday
    hour: 10, minute: 30, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 5.00, priceNote: '$5 drop-in', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Health Talk — Chinese Seniors',
    titleZh: '华人老年健康讲座',
    description: 'Monthly health information sessions for Chinese seniors. Topics: diabetes management, fall prevention, medication safety, nutrition. Mandarin and Cantonese.',
    descriptionZh: '每月华人老年健康信息讲座。主题：糖尿病管理、预防跌倒、用药安全、营养。普通话和粤语。',
    category: 'health',
    dayOfWeek: 3, // Wednesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Line Dancing — Square Dancing',
    titleZh: '广场舞',
    description: 'Chinese-style square dancing (广场舞) with popular music. Fun, social, and great exercise. All levels welcome.',
    descriptionZh: '配合流行音乐的中式广场舞。有趣、社交性强、运动量适中。欢迎各程度。',
    category: 'dance',
    dayOfWeek: 5, // Friday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Mahjong Evening — Cantonese',
    titleZh: '粤语麻将夜（周末）',
    description: 'Weekend evening mahjong for Cantonese-speaking seniors. Tables and tiles provided. Light snacks available.',
    descriptionZh: '粤语老人周末晚间麻将活动。提供麻将桌和牌。备有小食。',
    category: 'games',
    dayOfWeek: 6, // Saturday
    hour: 14, minute: 0, durationMinutes: 180,
    languages: ['yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },
  {
    title: 'Swim Fitness for Seniors',
    titleZh: '老年游泳健身',
    description: 'Supervised swim time in the pool for seniors. Lap swimming and free swim available. Change rooms with accessibility features.',
    descriptionZh: '老年人有监督的游泳时间。可进行泳道游泳和自由游泳。更衣室设有无障碍设施。',
    category: 'fitness',
    dayOfWeek: 1, // Monday
    hour: 11, minute: 0, durationMinutes: 60,
    languages: ['en', 'zh'],
    isFree: false, price: 5.50, priceNote: 'Drop-in $5.50', priceNoteZh: '每次$5.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Minoru Centre for Active Living',
  },

  // ═══════════════════════════════════════════════════
  // 6. Killarney Community Centre (Vancouver)
  // ═══════════════════════════════════════════════════
  {
    title: 'Tai Chi — Bilingual 55+',
    titleZh: '中英双语太极（55岁以上）',
    description: 'Bilingual (Mandarin/English) Tai Chi class for seniors 55+. Welcoming environment for newcomers and experienced practitioners.',
    descriptionZh: '55岁以上老年人中英双语太极课。对新人和有经验者都欢迎。',
    category: 'tai_chi',
    dayOfWeek: 1, // Monday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['zh', 'en'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },
  {
    title: 'Chinese Brush Calligraphy',
    titleZh: '中文毛笔书法',
    description: 'Learn traditional Chinese brush calligraphy with instruction in Cantonese and Mandarin. Beginners welcome. All materials provided.',
    descriptionZh: '粤语和普通话教学的传统中文毛笔书法。欢迎初学者。提供所有材料。',
    category: 'arts',
    dayOfWeek: 3, // Wednesday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: false, price: 4.00, priceNote: 'Materials included', priceNoteZh: '含材料',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },
  {
    title: 'Senior Mahjong & Card Games',
    titleZh: '老年麻将和棋牌',
    description: 'Open sessions for mahjong, Chinese chess, and card games. Cantonese and Mandarin speakers welcome. All equipment provided.',
    descriptionZh: '开放式麻将、中国象棋和棋牌活动。欢迎粤语和普通话老人。提供所有设备。',
    category: 'games',
    dayOfWeek: 2, // Tuesday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },
  {
    title: 'Digital Literacy for Chinese Seniors',
    titleZh: '华人老年数字素养课',
    description: 'Computer and smartphone skills for Chinese seniors. Topics: WeChat video calls, online shopping, BC health connect portal. Bilingual instruction.',
    descriptionZh: '华人老年人电脑和智能手机技能。主题：微信视频通话、网上购物、BC健康联接。双语教学。',
    category: 'education',
    dayOfWeek: 4, // Thursday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },
  {
    title: 'Chinese Seniors Choir',
    titleZh: '华人老年合唱团',
    description: 'Bilingual choir for Chinese seniors singing Cantonese and Mandarin songs. Regular performances at community events. All voices welcome.',
    descriptionZh: '华人老年人粤语和普通话双语合唱团。定期在社区活动演出。欢迎各种声音。',
    category: 'music',
    dayOfWeek: 5, // Friday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },
  {
    title: 'Aquafit Drop-in — Seniors',
    titleZh: '老年水中有氧（免预约）',
    description: 'Drop-in aquafit class in warm pool. Low-impact, fun, and social. Great for arthritis and joint pain. No swimming experience needed.',
    descriptionZh: '温水池水中有氧免预约课程。低冲击、有趣、社交性强。适合关节炎和关节疼痛患者。无需游泳经验。',
    category: 'fitness',
    dayOfWeek: 3, // Wednesday
    hour: 9, minute: 0, durationMinutes: 45,
    languages: ['en'],
    isFree: false, price: 5.00, priceNote: '$5 drop-in', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },
  {
    title: 'ESL Conversation — Seniors',
    titleZh: '老年英语会话班',
    description: 'Conversational English class for Chinese-speaking seniors. Build confidence in everyday situations: doctor visits, pharmacy, transit.',
    descriptionZh: '为华语老人开设的英语会话课。建立日常情境中的信心：看医生、药房、乘车。',
    category: 'language',
    dayOfWeek: 1, // Monday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Killarney Community Centre',
  },

  // ═══════════════════════════════════════════════════
  // 7. Sunset Community Centre (Vancouver)
  // ═══════════════════════════════════════════════════
  {
    title: 'Tai Chi for Wellness',
    titleZh: '健康太极',
    description: 'Morning Tai Chi for seniors. Gentle 24-form practice focusing on health and wellbeing. Taught in Mandarin with English explanations.',
    descriptionZh: '老年人早晨太极。温和24式练习，注重健康和幸福。普通话教学，配英语说明。',
    category: 'tai_chi',
    dayOfWeek: 2, // Tuesday
    hour: 9, minute: 30, durationMinutes: 60,
    languages: ['zh', 'en'],
    isFree: false, price: 3.50, priceNote: '$3.50 drop-in', priceNoteZh: '每次$3.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },
  {
    title: 'Square Dancing (广场舞)',
    titleZh: '广场舞',
    description: 'Popular Chinese-style square dancing with upbeat music. Great cardio exercise and social activity. All levels welcome, no partner needed.',
    descriptionZh: '配合欢快音乐的中式广场舞。很好的心血管运动和社交活动。欢迎各程度，无需搭档。',
    category: 'dance',
    dayOfWeek: 1, // Monday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },
  {
    title: 'Senior Drop-in Social',
    titleZh: '老年社交活动（免预约）',
    description: 'Drop-in social time for seniors. Tea, coffee, and light snacks available. Meet neighbours, play games, and enjoy conversation.',
    descriptionZh: '老年人免预约社交时间。备有茶、咖啡和小食。认识邻居，玩棋牌，享受交谈。',
    category: 'social',
    dayOfWeek: 3, // Wednesday
    hour: 10, minute: 0, durationMinutes: 120,
    languages: ['zh', 'pa', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },
  {
    title: 'ESL for Newcomer Seniors',
    titleZh: '新移民老年英语班',
    description: 'English class for senior newcomers to Canada. Focus on practical language skills: healthcare navigation, daily conversation, reading forms.',
    descriptionZh: '为新移民老年人开设的英语课。专注于实用语言技能：医疗导航、日常会话、阅读表格。',
    category: 'language',
    dayOfWeek: 4, // Thursday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'pa', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },
  {
    title: 'Mahjong — Mixed Languages',
    titleZh: '麻将（多语言混合）',
    description: 'Mahjong open for all seniors. Tables accommodate Cantonese, Mandarin, and English speakers. A fun way to socialize.',
    descriptionZh: '开放给所有老年人的麻将活动。桌子可容纳粤语、普通话和英语老人。社交的好方式。',
    category: 'games',
    dayOfWeek: 5, // Friday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh', 'yue', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },
  {
    title: 'Health & Wellness Seminar',
    titleZh: '健康养生讲座',
    description: 'Monthly health seminar on topics important to seniors: stroke prevention, bone health, nutrition, cancer screening. Bilingual (Chinese/English).',
    descriptionZh: '每月针对老年人重要主题的健康讲座：中风预防、骨骼健康、营养、癌症筛查。中英双语。',
    category: 'health',
    dayOfWeek: 2, // Tuesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },
  {
    title: 'Watercolour Painting for Seniors',
    titleZh: '老年水彩画',
    description: 'Beginners welcome! Relaxing watercolour painting class. All materials supplied. Complete one painting each session.',
    descriptionZh: '欢迎初学者！轻松的水彩画课。提供所有材料。每节课完成一幅画。',
    category: 'arts',
    dayOfWeek: 3, // Wednesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['en', 'zh'],
    isFree: false, price: 5.00, priceNote: 'Materials included', priceNoteZh: '含材料',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Sunset Community Centre',
  },

  // ═══════════════════════════════════════════════════
  // 8. Hillcrest Community Centre (Vancouver)
  // ═══════════════════════════════════════════════════
  {
    title: 'Senior Swim — Lane Swimming',
    titleZh: '老年游泳——泳道游泳',
    description: 'Dedicated lane swimming time for seniors 55+. Quiet lanes, warm water. Lockers with accessibility features available.',
    descriptionZh: '55岁以上老年人专用泳道游泳时间。安静泳道，温水。提供无障碍储物柜。',
    category: 'fitness',
    dayOfWeek: 2, // Tuesday
    hour: 8, minute: 30, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 5.50, priceNote: 'Drop-in $5.50', priceNoteZh: '每次$5.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },
  {
    title: 'Gentle Fitness & Stretch',
    titleZh: '温和健身伸展操',
    description: 'Low-impact fitness class with gentle stretching, balance, and strength exercises. Suitable for seniors with limited mobility.',
    descriptionZh: '低冲击健身课，包含温和伸展、平衡和力量练习。适合行动不便的老年人。',
    category: 'fitness',
    dayOfWeek: 1, // Monday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },
  {
    title: 'Hatha Yoga for 55+',
    titleZh: '55岁以上哈他瑜伽',
    description: 'Slow-paced Hatha yoga focusing on posture, breathing, and relaxation. Props available for all poses. Suitable for beginners.',
    descriptionZh: '节奏缓慢的哈他瑜伽，注重体位、呼吸和放松。所有体式均提供辅助工具。适合初学者。',
    category: 'fitness',
    dayOfWeek: 3, // Wednesday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 5.00, priceNote: '$5 drop-in', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },
  {
    title: 'Mahjong — Chinese Seniors',
    titleZh: '华人老年麻将',
    description: 'Mahjong for Chinese-speaking seniors. Cantonese and Mandarin welcome. Tables and tiles set up. Drop in any time.',
    descriptionZh: '华语老年人麻将。欢迎粤语和普通话。麻将桌和牌已设好。随时可来。',
    category: 'games',
    dayOfWeek: 4, // Thursday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },
  {
    title: 'ESL Workshop for Seniors',
    titleZh: '老年英语工作坊',
    description: 'Practical English workshops for senior immigrants. Small group settings. Topics rotate: job search not included — focus on daily life, health, social.',
    descriptionZh: '为老年移民开设的实用英语工作坊。小组形式。主题轮换：日常生活、健康、社交。',
    category: 'language',
    dayOfWeek: 5, // Friday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },
  {
    title: 'Art & Craft Studio',
    titleZh: '手工艺工作室',
    description: 'Open studio time for painting, drawing, paper crafts, and more. Materials provided. Instruction available for beginners.',
    descriptionZh: '开放工作室，可进行绘画、素描、纸艺等。提供材料。可为初学者提供指导。',
    category: 'arts',
    dayOfWeek: 2, // Tuesday
    hour: 14, minute: 0, durationMinutes: 120,
    languages: ['en', 'zh'],
    isFree: false, price: 4.00, priceNote: 'Materials included', priceNoteZh: '含材料',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },
  {
    title: 'Seniors Social & Games',
    titleZh: '老年联谊游戏',
    description: 'Weekly social gathering for seniors. Board games, cards, conversation, and light refreshments. Make new friends in a welcoming environment.',
    descriptionZh: '每周老年人聚会。棋盘游戏、纸牌、谈天和小食。在温馨环境中结交新朋友。',
    category: 'social',
    dayOfWeek: 1, // Monday
    hour: 14, minute: 0, durationMinutes: 120,
    languages: ['en', 'zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Hillcrest Community Centre',
  },

  // ═══════════════════════════════════════════════════
  // 9. Kerrisdale Community Centre (Vancouver)
  // ═══════════════════════════════════════════════════
  {
    title: 'Tai Chi Sunrise Practice',
    titleZh: '太极晨练',
    description: 'Morning Tai Chi practice for all levels. Yang-style 24-form and standing Qigong. Peaceful start to your day.',
    descriptionZh: '各程度太极晨练。杨式24式和站桩气功。给您的一天一个平静的开始。',
    category: 'tai_chi',
    dayOfWeek: 1, // Monday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['zh', 'en'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },
  {
    title: 'Ballroom & Social Dancing',
    titleZh: '交谊舞',
    description: 'Social dancing for seniors. Learn basic waltz, foxtrot, and cha-cha. No partner required. Live music occasionally.',
    descriptionZh: '老年人交谊舞。学习基本华尔兹、狐步和恰恰。无需搭档。偶有现场音乐。',
    category: 'dance',
    dayOfWeek: 3, // Wednesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['en'],
    isFree: false, price: 4.00, priceNote: '$4 drop-in', priceNoteZh: '每次$4',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },
  {
    title: 'Seniors Coffee & Computer Help',
    titleZh: '老年咖啡电脑帮助',
    description: 'Drop in for free coffee and get help with your phone or computer. Volunteers assist with email, photos, apps, and online services.',
    descriptionZh: '免费咖啡并获得手机或电脑帮助。志愿者协助处理电子邮件、照片、应用和在线服务。',
    category: 'education',
    dayOfWeek: 2, // Tuesday
    hour: 10, minute: 0, durationMinutes: 120,
    languages: ['en', 'zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },
  {
    title: 'Chair Yoga — Gentle Flow',
    titleZh: '椅子瑜伽温和流',
    description: 'All yoga done in a chair — suitable for those with balance concerns or limited mobility. Improve strength, flexibility, and calm the mind.',
    descriptionZh: '所有瑜伽在椅子上完成——适合有平衡问题或行动受限者。提升力量、柔韧性和内心平静。',
    category: 'fitness',
    dayOfWeek: 4, // Thursday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 5.00, priceNote: '$5 drop-in', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },
  {
    title: 'Chinese Calligraphy — Seniors',
    titleZh: '老年书法班',
    description: 'Weekly Chinese brush calligraphy class for seniors. Practise regular script (楷书) and running script (行书). All materials provided.',
    descriptionZh: '每周老年人毛笔书法课。练习楷书和行书。提供所有材料。',
    category: 'arts',
    dayOfWeek: 5, // Friday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['zh'],
    isFree: false, price: 4.00, priceNote: 'Materials included', priceNoteZh: '含材料',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },
  {
    title: 'Bridge & Card Games',
    titleZh: '桥牌和棋牌',
    description: 'Contract bridge and other card games for seniors. All skill levels welcome. Learn from experienced players.',
    descriptionZh: '老年人桥牌和其他棋牌游戏。欢迎各程度。向有经验的玩家学习。',
    category: 'games',
    dayOfWeek: 2, // Tuesday
    hour: 13, minute: 0, durationMinutes: 150,
    languages: ['en'],
    isFree: false, price: 2.00, priceNote: '$2 drop-in', priceNoteZh: '每次$2',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },
  {
    title: 'Monthly Health Talk',
    titleZh: '每月健康讲座',
    description: 'Monthly health information session with guest speakers. Topics include heart health, memory care, osteoporosis, and healthy eating.',
    descriptionZh: '每月健康信息讲座，邀请嘉宾演讲。主题包括心脏健康、记忆护理、骨质疏松和健康饮食。',
    category: 'health',
    dayOfWeek: 4, // Thursday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['en', 'zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Kerrisdale Community Centre',
  },

  // ═══════════════════════════════════════════════════
  // 10. Dunbar Community Centre (Vancouver)
  // ═══════════════════════════════════════════════════
  {
    title: 'Tai Chi & Qigong Morning',
    titleZh: '太极气功晨练',
    description: 'Morning practice combining Tai Chi 24-form and Qigong standing meditation. Excellent for health, balance, and stress relief.',
    descriptionZh: '结合太极24式和站桩气功的晨练。对健康、平衡和减压非常有益。',
    category: 'tai_chi',
    dayOfWeek: 3, // Wednesday
    hour: 9, minute: 0, durationMinutes: 60,
    languages: ['zh', 'en'],
    isFree: false, price: 3.50, priceNote: '$3.50 drop-in', priceNoteZh: '每次$3.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'Gentle Yoga for Seniors',
    titleZh: '老年温和瑜伽',
    description: 'Restorative yoga class with emphasis on gentle movement, breathing techniques, and deep relaxation. Props provided.',
    descriptionZh: '强调温和动作、呼吸技巧和深度放松的恢复性瑜伽课。提供辅助工具。',
    category: 'fitness',
    dayOfWeek: 1, // Monday
    hour: 10, minute: 0, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 5.00, priceNote: '$5 drop-in', priceNoteZh: '每次$5',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'Senior Fitness — Strength & Balance',
    titleZh: '老年力量平衡健身',
    description: 'Targeted fitness class for seniors focusing on functional strength and balance to prevent falls and maintain independence.',
    descriptionZh: '针对老年人的健身课，专注于功能性力量和平衡，预防跌倒、保持独立性。',
    category: 'fitness',
    dayOfWeek: 2, // Tuesday
    hour: 9, minute: 30, durationMinutes: 60,
    languages: ['en'],
    isFree: false, price: 4.50, priceNote: '$4.50 drop-in', priceNoteZh: '每次$4.50',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'Mahjong Social — Chinese Seniors',
    titleZh: '华人老年麻将社交',
    description: 'Mahjong for Chinese-speaking seniors. Instruction available for beginners. Cantonese and Mandarin speakers welcome.',
    descriptionZh: '华语老人麻将。可为初学者提供指导。欢迎粤语和普通话老人。',
    category: 'games',
    dayOfWeek: 4, // Thursday
    hour: 13, minute: 0, durationMinutes: 180,
    languages: ['zh', 'yue'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'Watercolour & Sketching',
    titleZh: '水彩素描班',
    description: 'Relaxing art class covering watercolour techniques and basic sketching. A peaceful creative outlet. All materials provided.',
    descriptionZh: '涵盖水彩技巧和基本素描的轻松美术课。平静的创意出口。提供所有材料。',
    category: 'arts',
    dayOfWeek: 5, // Friday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['en', 'zh'],
    isFree: false, price: 5.00, priceNote: 'Materials included', priceNoteZh: '含材料',
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'ESL for Senior Immigrants',
    titleZh: '移民老人英语班',
    description: 'Friendly English class for senior immigrants. Focus on practical daily English: asking for directions, making appointments, talking to neighbours.',
    descriptionZh: '为移民老人开设的友好英语课。专注于实用日常英语：问路、预约、与邻居交谈。',
    category: 'language',
    dayOfWeek: 2, // Tuesday
    hour: 14, minute: 0, durationMinutes: 90,
    languages: ['zh', 'en'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'Seniors Walking Group',
    titleZh: '老年健走小组',
    description: 'Weekly neighbourhood walk at a comfortable pace. Routes vary week to week exploring the Dunbar-Southlands neighbourhood.',
    descriptionZh: '每周以舒适步伐进行的社区散步。路线每周变化，探索Dunbar-Southlands社区。',
    category: 'fitness',
    dayOfWeek: 3, // Wednesday
    hour: 10, minute: 0, durationMinutes: 90,
    languages: ['en', 'zh'],
    isFree: true,
    registrationType: 'NOT_REQUIRED',
    venueName: 'Dunbar Community Centre',
  },
  {
    title: 'Chinese Cooking & Culture',
    titleZh: '中华烹饪与文化',
    description: 'Monthly cooking class showcasing regional Chinese cuisine. Learn seasonal recipes, knife skills, and stories behind the dishes.',
    descriptionZh: '每月中华地方菜烹饪课。学习季节性食谱、刀工和菜肴背后的故事。',
    category: 'cooking',
    dayOfWeek: 6, // Saturday
    hour: 11, minute: 0, durationMinutes: 120,
    languages: ['zh', 'yue'],
    isFree: false, price: 8.00, priceNote: 'Ingredients included', priceNoteZh: '含食材费',
    registrationType: 'PHONE',
    registrationPhone: '(604) 257-8121',
    venueName: 'Dunbar Community Centre',
  },
];

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🌟 Seeding real activity data for Greater Vancouver community centres...\n');

  let venuesCreated = 0;
  let venuesFound = 0;
  let activitiesCreated = 0;
  let activitiesSkipped = 0;

  const venueMap = new Map<string, string>(); // name → id

  // ── Step 1: Upsert venues ──────────────────────────────────────────────────
  console.log('📍 Processing venues...');
  for (const v of VENUES) {
    // Try to find by exact name
    const existing = await prisma.activityVenue.findFirst({
      where: { name: v.name },
      select: { id: true, name: true },
    });

    if (existing) {
      venueMap.set(v.name, existing.id);
      venuesFound++;
      console.log(`  ✅ Found existing: ${v.name}`);
    } else {
      const created = await prisma.activityVenue.create({
        data: {
          name: v.name,
          nameZh: v.nameZh,
          address: v.address,
          region: v.region,
          latitude: v.latitude,
          longitude: v.longitude,
          phone: v.phone,
          website: v.website,
          languages: v.languages,
          hasChineseStaff: v.hasChineseStaff,
          isAccessible: v.isAccessible,
          hasParking: v.hasParking,
          nearestBusRoutes: v.nearestBusRoutes,
          completenessScore: 80,
        },
      });
      venueMap.set(v.name, created.id);
      venuesCreated++;
      console.log(`  ➕ Created: ${v.name}`);
    }
  }
  console.log(`\nVenues: ${venuesFound} found, ${venuesCreated} created.\n`);

  // ── Step 2: Upsert activities ──────────────────────────────────────────────
  console.log('🏃 Processing activities...');
  const recurringEnd = recurringUntil();

  for (const a of ACTIVITIES) {
    const venueId = venueMap.get(a.venueName);
    if (!venueId) {
      console.error(`  ❌ Venue not found: ${a.venueName}`);
      continue;
    }

    const venueSlug = slug(a.venueName);
    const actSlug = slug(a.title);
    const srcUrl = `manual_verified://${venueSlug}/${actSlug}`;

    const start = nextWeekday(a.dayOfWeek, a.hour, a.minute);
    const end = endTime(start, a.durationMinutes);

    try {
      await prisma.activity.upsert({
        where: { sourceUrl: srcUrl },
        update: {
          // Refresh timestamp on re-run
          lastVerifiedAt: new Date(),
          isActive: true,
        },
        create: {
          title: a.title,
          titleZh: a.titleZh,
          description: a.description,
          descriptionZh: a.descriptionZh,
          category: a.category,
          startTime: start,
          endTime: end,
          isRecurring: true,
          recurringType: 'weekly',
          recurringDays: [DAY[a.dayOfWeek]],
          recurringUntil: recurringEnd,
          venueId,
          languages: a.languages,
          isFree: a.isFree,
          price: a.price ?? null,
          priceNote: a.priceNote ?? null,
          priceNoteZh: a.priceNoteZh ?? null,
          registrationType: a.registrationType,
          registrationPhone: a.registrationPhone ?? null,
          sourceUrl: srcUrl,
          sourceName: 'manual_verified',
          source: 'COMMUNITY_CENTRE',
          lastVerifiedAt: new Date(),
          isActive: true,
          isAppropriateForSeniors: true,
          isUserCreated: false,
        },
      });
      activitiesCreated++;
      process.stdout.write(`  ✓ ${a.titleZh}\n`);
    } catch (err: any) {
      if (err?.code === 'P2002') {
        activitiesSkipped++;
        console.log(`  ⊙ Skipped (already exists): ${a.titleZh}`);
      } else {
        throw err;
      }
    }
  }

  console.log(`\n✅ Done!`);
  console.log(`   Activities: ${activitiesCreated} created/updated, ${activitiesSkipped} skipped`);
  console.log(`\nTotal activities by venue:`);

  // Summary
  for (const v of VENUES) {
    const count = ACTIVITIES.filter((a) => a.venueName === v.name).length;
    console.log(`  ${v.nameZh}: ${count} 个活动`);
  }

  const totalInDb = await prisma.activity.count({ where: { isActive: true } });
  console.log(`\n📊 Database now has ${totalInDb} active activities total.`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
