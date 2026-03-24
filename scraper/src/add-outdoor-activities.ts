/**
 * Script 3: Add outdoor activities for seniors.
 * NO API cost — directly inserts venues and activities into the database.
 */
import { config } from 'dotenv';
config();

import { PrismaClient, Region } from '@prisma/client';
import { createLogger } from './utils/logger.js';

const prisma = new PrismaClient();
const log = createLogger('outdoor-activities');

interface OutdoorEntry {
  venue: {
    name: string;
    nameZh?: string;
    address: string;
    region: Region;
    lat: number;
    lng: number;
  };
  activity: {
    title: string;
    titleZh?: string;
    description: string;
    descriptionZh?: string;
    category: string;
    startTime: string;
    endTime?: string;
    isRecurring: boolean;
    recurringType?: string;
    recurringDays?: string[];
    isFree: boolean;
    cost?: number;
    costNote?: string;
    registrationType: 'NOT_REQUIRED' | 'PHONE' | 'ONLINE' | 'IN_PERSON';
    languages: string[];
  };
}

const outdoorActivities: OutdoorEntry[] = [
  {
    venue: { name: "Queen Elizabeth Park", nameZh: "伊丽莎白女王公园", address: "4600 Cambie St, Vancouver, BC", region: "VANCOUVER", lat: 49.2418, lng: -123.1139 },
    activity: {
      title: "Cherry Blossom Viewing at Queen Elizabeth Park",
      titleZh: "女王公园赏樱花",
      description: "One of Vancouver's best spots for cherry blossom viewing. Flat paved paths, benches available. The Quarry Garden and Bloedel Conservatory area have the most trees.",
      descriptionZh: "温哥华最佳赏樱地点之一。公园内有平坦铺装步道和休息长椅，石坑花园和布洛德尔温室区域樱花最多。适合老年人散步赏花，有无障碍通道。",
      category: "outdoor", startTime: "2026-03-15T09:00:00Z", endTime: "2026-04-15T17:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Stanley Park", nameZh: "史丹利公园", address: "Stanley Park, Vancouver, BC", region: "VANCOUVER", lat: 49.3017, lng: -123.1417 },
    activity: {
      title: "Spring Walking at Stanley Park Seawall",
      titleZh: "史丹利公园海堤春季散步",
      description: "Walk along the famous 10km Seawall. Flat, paved, wheelchair accessible. Beautiful ocean and mountain views. Rest areas and washrooms along the way.",
      descriptionZh: "沿着著名的10公里海堤步道散步。路面平坦，轮椅可通行。沿途有美丽的海景和山景，设有休息区和洗手间。适合各年龄段老人。",
      category: "outdoor", startTime: "2026-03-01T08:00:00Z", endTime: "2026-10-31T18:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "UBC Botanical Garden", nameZh: "UBC植物园", address: "6804 SW Marine Dr, Vancouver, BC", region: "VANCOUVER", lat: 49.2513, lng: -123.2493 },
    activity: {
      title: "Spring Flowers at UBC Botanical Garden",
      titleZh: "UBC植物园春季赏花",
      description: "Beautiful spring blooms including rhododendrons and magnolias. Paved main paths. Senior admission $7. Benches throughout.",
      descriptionZh: "春季杜鹃花和玉兰花盛开。主步道铺装平坦。老人票$7。园内设有多处休息长椅。",
      category: "outdoor", startTime: "2026-03-01T10:00:00Z", endTime: "2026-05-31T16:00:00Z",
      isRecurring: false, isFree: false, cost: 7.0, costNote: "Senior admission $7",
      registrationType: "NOT_REQUIRED", languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Garry Point Park", nameZh: "加里角公园", address: "12011 Seventh Ave, Richmond, BC", region: "RICHMOND", lat: 49.1196, lng: -123.1851 },
    activity: {
      title: "Garry Point Park Spring Walk & Cherry Blossoms",
      titleZh: "加里角公园春季散步赏樱",
      description: "Scenic waterfront park with cherry blossom trees. Flat paths suitable for seniors. Near Steveston Village for tea afterwards.",
      descriptionZh: "海滨公园，有樱花树。步道平坦，适合老年人散步。附近是史蒂夫斯顿渔村，散步后可以去喝茶。",
      category: "outdoor", startTime: "2026-03-15T08:00:00Z", endTime: "2026-04-30T18:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "VanDusen Botanical Garden", nameZh: "范杜森植物园", address: "5251 Oak St, Vancouver, BC", region: "VANCOUVER", lat: 49.2386, lng: -123.1335 },
    activity: {
      title: "VanDusen Garden Spring Visit",
      titleZh: "范杜森植物园春季游览",
      description: "World-class botanical garden with spring magnolias, cherry blossoms, and tulips. Wheelchair accessible paths. Senior admission $8.70.",
      descriptionZh: "世界级植物园，春季有玉兰花、樱花和郁金香。轮椅可通行的步道。老人票$8.70。",
      category: "outdoor", startTime: "2026-03-01T10:00:00Z", endTime: "2026-05-31T17:00:00Z",
      isRecurring: false, isFree: false, cost: 8.70, costNote: "Senior admission $8.70",
      registrationType: "NOT_REQUIRED", languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Burnaby Mountain Park", nameZh: "本拿比山公园", address: "Centennial Way, Burnaby, BC", region: "BURNABY", lat: 49.2788, lng: -122.9465 },
    activity: {
      title: "Burnaby Mountain Lookout Walk",
      titleZh: "本拿比山观景散步",
      description: "Scenic viewpoint with views of Burrard Inlet, Indian Arm, and North Shore mountains. Paved paths to the viewpoint. Free parking.",
      descriptionZh: "有巴拉德湾、印第安臂和北岸山脉的美丽景色。通往观景台的步道铺装平坦。免费停车。",
      category: "outdoor", startTime: "2026-03-01T09:00:00Z", endTime: "2026-10-31T18:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Deer Lake Park", nameZh: "鹿湖公园", address: "6450 Deer Lake Ave, Burnaby, BC", region: "BURNABY", lat: 49.2288, lng: -122.9782 },
    activity: {
      title: "Deer Lake Lakeside Walk",
      titleZh: "鹿湖环湖散步",
      description: "Beautiful lakeside walk with flat, well-maintained trails. See ducks and herons. Benches along the way. About 5km loop, can do partial sections.",
      descriptionZh: "美丽的湖边散步，步道平坦维护良好。可以看到鸭子和苍鹭。沿途有长椅。全程约5公里，可以只走一段。",
      category: "outdoor", startTime: "2026-03-01T08:00:00Z", endTime: "2026-10-31T18:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Richmond Nature Park", nameZh: "列治文自然公园", address: "11851 Westminster Hwy, Richmond, BC", region: "RICHMOND", lat: 49.1667, lng: -123.1167 },
    activity: {
      title: "Richmond Nature Park Boardwalk Walk",
      titleZh: "列治文自然公园木栈道散步",
      description: "Peaceful nature park with boardwalk trails through a bog ecosystem. Flat and easy walking. Nature house with exhibits. Free admission.",
      descriptionZh: "宁静的自然公园，木栈道穿过沼泽生态系统。路面平坦，步行轻松。有自然展览馆。免费入场。",
      category: "outdoor", startTime: "2026-03-01T09:00:00Z", endTime: "2026-10-31T17:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Surrey Civic Plaza", nameZh: "素里市政广场", address: "13450 104 Ave, Surrey, BC", region: "SURREY", lat: 49.1905, lng: -122.8493 },
    activity: {
      title: "Surrey Civic Plaza Morning Tai Chi",
      titleZh: "素里市政广场晨练太极拳",
      description: "Free outdoor morning tai chi in the plaza. All levels welcome. Bring comfortable shoes. Weather permitting.",
      descriptionZh: "广场免费晨练太极拳。欢迎各水平参加。请穿舒适鞋子。视天气情况。",
      category: "tai_chi", startTime: "2026-03-01T08:00:00Z",
      isRecurring: true, recurringType: "weekly", recurringDays: ["monday", "wednesday", "friday"],
      isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Central Park Burnaby", nameZh: "本拿比中央公园", address: "3883 Imperial St, Burnaby, BC", region: "BURNABY", lat: 49.2271, lng: -123.0165 },
    activity: {
      title: "Central Park Walking Group for Seniors",
      titleZh: "本拿比中央公园长者步行团",
      description: "Weekly walking group for seniors 55+. Meet at the main entrance. 45-minute gentle walk through the park. Flat paths, rest stops available.",
      descriptionZh: "55岁以上长者步行团。在公园正门集合。45分钟公园轻松散步。路面平坦，可随时休息。",
      category: "fitness", startTime: "2026-03-01T09:30:00Z",
      isRecurring: true, recurringType: "weekly", recurringDays: ["tuesday", "thursday"],
      isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh"]
    }
  },
  {
    venue: { name: "Bear Creek Park", nameZh: "熊溪公园", address: "13750 88 Ave, Surrey, BC", region: "SURREY", lat: 49.1613, lng: -122.8443 },
    activity: {
      title: "Bear Creek Park Nature Walk for Seniors",
      titleZh: "熊溪公园长者自然散步",
      description: "Gentle nature walk through forested trails. Some sections unpaved but flat. Beautiful creek and wildlife. Free parking available.",
      descriptionZh: "穿过森林步道的轻松自然散步。部分路段未铺装但平坦。美丽的溪流和野生动物。有免费停车场。",
      category: "outdoor", startTime: "2026-03-01T09:00:00Z", endTime: "2026-10-31T17:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh", "pa"]
    }
  },
  {
    venue: { name: "Minoru Park", nameZh: "米诺鲁公园", address: "7191 Granville Ave, Richmond, BC", region: "RICHMOND", lat: 49.1647, lng: -123.1369 },
    activity: {
      title: "Minoru Park Morning Exercise Group",
      titleZh: "米诺鲁公园晨练健身团",
      description: "Daily morning exercise for seniors in the park. Gentle stretching, tai chi movements, and walking. Chinese and English speaking leaders.",
      descriptionZh: "每日清晨长者公园健身。包括轻柔拉伸、太极动作和散步。有中英文领操员。",
      category: "fitness", startTime: "2026-03-01T07:30:00Z",
      isRecurring: true, recurringType: "weekly", recurringDays: ["monday","tuesday","wednesday","thursday","friday","saturday","sunday"],
      isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh", "yue"]
    }
  },
  {
    venue: { name: "Coquitlam Town Centre Park", nameZh: "高贵林市中心公园", address: "1299 Pinetree Way, Coquitlam, BC", region: "COQUITLAM", lat: 49.2767, lng: -122.7958 },
    activity: {
      title: "Town Centre Park Lakeside Walk",
      titleZh: "高贵林市中心公园湖边散步",
      description: "Beautiful walk around the lake at Town Centre Park. Flat paved path, about 2km loop. Near Coquitlam Centre for shopping after.",
      descriptionZh: "市中心公园环湖散步。平坦铺装步道，约2公里一圈。附近有高贵林购物中心，散步后可以去逛。",
      category: "outdoor", startTime: "2026-03-01T08:00:00Z", endTime: "2026-10-31T18:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "zh", "ko"]
    }
  },
  {
    venue: { name: "North Vancouver Waterfront Park", nameZh: "北温哥华海滨公园", address: "100 Carrie Cates Ct, North Vancouver, BC", region: "NORTH_VANCOUVER", lat: 49.3105, lng: -123.0821 },
    activity: {
      title: "Lonsdale Quay Waterfront Walk",
      titleZh: "朗斯代尔码头海滨散步",
      description: "Scenic waterfront walk near Lonsdale Quay. Views of Vancouver skyline. Flat paths. Can combine with SeaBus ride and Lonsdale Quay Market visit.",
      descriptionZh: "朗斯代尔码头附近的海滨散步。可以看到温哥华天际线。路面平坦。可以搭配海上巴士和朗斯代尔码头市场游览。",
      category: "outdoor", startTime: "2026-03-01T09:00:00Z", endTime: "2026-10-31T18:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en", "fa"]
    }
  },
  {
    venue: { name: "Delta Heritage Airpark", nameZh: "三角洲文化飞行公园", address: "4103 34B St, Delta, BC", region: "DELTA", lat: 49.0744, lng: -123.0667 },
    activity: {
      title: "Delta Airpark Scenic Walk",
      titleZh: "三角洲飞行公园风景散步",
      description: "Watch small planes take off and land while walking along flat trails. Unique experience. Free admission. Picnic tables available.",
      descriptionZh: "在平坦步道散步的同时观看小型飞机起降。独特体验。免费入场。有野餐桌。",
      category: "outdoor", startTime: "2026-03-01T09:00:00Z", endTime: "2026-10-31T17:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en"]
    }
  },
  {
    venue: { name: "Campbell Valley Regional Park", nameZh: "坎贝尔谷地区公园", address: "20290 16 Ave, Langley, BC", region: "LANGLEY", lat: 49.0206, lng: -122.6615 },
    activity: {
      title: "Campbell Valley Park Easy Trail Walk",
      titleZh: "坎贝尔谷公园轻松步道散步",
      description: "Beautiful regional park with flat, easy trails through meadows and forest. Historic Lochiel Schoolhouse. Free. Washrooms available.",
      descriptionZh: "美丽的地区公园，有穿过草地和森林的平坦步道。有历史悠久的洛基尔校舍。免费。有洗手间。",
      category: "outdoor", startTime: "2026-03-01T09:00:00Z", endTime: "2026-10-31T17:00:00Z",
      isRecurring: false, isFree: true, registrationType: "NOT_REQUIRED",
      languages: ["en"]
    }
  },
];

async function main() {
  log.info(`Adding ${outdoorActivities.length} outdoor activities...`);

  let venuesCreated = 0;
  let activitiesCreated = 0;
  let skipped = 0;

  for (const entry of outdoorActivities) {
    // Upsert venue by name
    let venue = await prisma.activityVenue.findFirst({
      where: { name: entry.venue.name },
    });

    if (!venue) {
      venue = await prisma.activityVenue.create({
        data: {
          name: entry.venue.name,
          nameZh: entry.venue.nameZh,
          address: entry.venue.address,
          region: entry.venue.region,
          latitude: entry.venue.lat,
          longitude: entry.venue.lng,
          languages: entry.activity.languages,
          hasChineseStaff: entry.activity.languages.includes('zh'),
          isAccessible: true, // parks are generally accessible
          hasParking: true,
        },
      });
      venuesCreated++;
      log.info(`Created venue: ${venue.name}`);
    }

    // Create activity (use sourceUrl as unique key)
    const sourceUrl = `https://brightcare.ca/manual/outdoor/${entry.venue.name.toLowerCase().replace(/\s+/g, '-')}`;

    const existing = await prisma.activity.findUnique({ where: { sourceUrl } });
    if (existing) {
      skipped++;
      log.info(`Skipped (exists): ${entry.activity.title}`);
      continue;
    }

    await prisma.activity.create({
      data: {
        title: entry.activity.title,
        titleZh: entry.activity.titleZh,
        description: entry.activity.description,
        descriptionZh: entry.activity.descriptionZh,
        category: entry.activity.category,
        startTime: new Date(entry.activity.startTime),
        endTime: entry.activity.endTime ? new Date(entry.activity.endTime) : null,
        isRecurring: entry.activity.isRecurring,
        recurringType: entry.activity.recurringType,
        recurringDays: entry.activity.recurringDays || [],
        isFree: entry.activity.isFree,
        price: entry.activity.cost,
        priceNote: entry.activity.costNote,
        registrationType: entry.activity.registrationType,
        languages: entry.activity.languages,
        venueId: venue.id,
        sourceUrl,
        sourceName: "BrightCare Manual Entry",
        source: "OTHER",
        isActive: true,
      },
    });
    activitiesCreated++;
    log.success(`Created activity: ${entry.activity.title}`);
  }

  log.success(`Done! Venues created: ${venuesCreated}, Activities created: ${activitiesCreated}, Skipped: ${skipped}`);
  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
