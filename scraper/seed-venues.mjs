import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const venues = [
  // Vancouver East
  { name: 'Britannia Community Centre', nameZh: '不列颠社区中心', address: '1661 Napier St, Vancouver, BC', lat: 49.2762, lng: -123.0696, region: 'VANCOUVER' },
  { name: 'Hastings Community Centre', nameZh: '黑斯廷斯社区中心', address: '3096 E Hastings St, Vancouver, BC', lat: 49.2812, lng: -123.0378, region: 'VANCOUVER' },
  { name: 'Renfrew Community Centre', nameZh: '伦弗鲁社区中心', address: '2929 E 22nd Ave, Vancouver, BC', lat: 49.2496, lng: -123.0389, region: 'VANCOUVER' },
  { name: 'Killarney Community Centre', nameZh: '基拉尼社区中心', address: '6260 Killarney St, Vancouver, BC', lat: 49.2279, lng: -123.0435, region: 'VANCOUVER' },
  { name: 'Sunset Community Centre', nameZh: '日落社区中心', address: '404 E 51st Ave, Vancouver, BC', lat: 49.2249, lng: -123.0984, region: 'VANCOUVER' },
  // Vancouver Central
  { name: 'Hillcrest Community Centre', nameZh: '山顶社区中心', address: '4575 Clancy Loranger Way, Vancouver, BC', lat: 49.2434, lng: -123.1069, region: 'VANCOUVER' },
  { name: 'Mount Pleasant Community Centre', nameZh: '愉景社区中心', address: '1 Kingsway, Vancouver, BC', lat: 49.2628, lng: -123.1003, region: 'VANCOUVER' },
  { name: 'Trout Lake Community Centre', nameZh: '鳟鱼湖社区中心', address: '3360 Victoria Dr, Vancouver, BC', lat: 49.2558, lng: -123.0651, region: 'VANCOUVER' },
  // Vancouver Downtown
  { name: 'Coal Harbour Community Centre', nameZh: '煤炭港社区中心', address: '480 Broughton St, Vancouver, BC', lat: 49.2904, lng: -123.1250, region: 'VANCOUVER' },
  { name: 'West End Community Centre', nameZh: '西区社区中心', address: '870 Denman St, Vancouver, BC', lat: 49.2887, lng: -123.1365, region: 'VANCOUVER' },
  { name: 'Roundhouse Community Centre', nameZh: '圆屋社区中心', address: '181 Roundhouse Mews, Vancouver, BC', lat: 49.2728, lng: -123.1213, region: 'VANCOUVER' },
  // Burnaby
  { name: 'Bonsor Recreation Complex', nameZh: '邦梭文娱中心', address: '6550 Bonsor Ave, Burnaby, BC', lat: 49.2253, lng: -122.9867, region: 'BURNABY' },
  { name: 'Edmonds Community Centre', nameZh: '埃德蒙兹社区中心', address: '7433 Edmonds St, Burnaby, BC', lat: 49.2128, lng: -122.9592, region: 'BURNABY' },
  { name: 'Cameron Community Centre', nameZh: '卡梅伦社区中心', address: '9523 Cameron St, Burnaby, BC', lat: 49.2597, lng: -122.8918, region: 'BURNABY' },
  // Richmond
  { name: 'Minoru Centre for Active Living', nameZh: '美诺活跃生活中心', address: '7191 Granville Ave, Richmond, BC', lat: 49.1637, lng: -123.1366, region: 'RICHMOND' },
  { name: 'Thompson Community Centre', nameZh: '汤普森社区中心', address: '5151 Granville Ave, Richmond, BC', lat: 49.1785, lng: -123.1366, region: 'RICHMOND' },
  { name: 'Steveston Community Centre', nameZh: '史蒂夫斯顿社区中心', address: '4111 Moncton St, Richmond, BC', lat: 49.1237, lng: -123.1821, region: 'RICHMOND' },
  // Surrey
  { name: 'Newton Seniors Centre', nameZh: '纽顿长者中心', address: '13775 70 Ave, Surrey, BC', lat: 49.1312, lng: -122.8357, region: 'SURREY' },
  { name: 'Guildford Recreation Centre', nameZh: '吉尔福特文娱中心', address: '15105 105 Ave, Surrey, BC', lat: 49.1909, lng: -122.8016, region: 'SURREY' },
  // Coquitlam
  { name: 'Poirier Sport & Leisure Complex', nameZh: '波里耶体育休闲中心', address: '633 Poirier St, Coquitlam, BC', lat: 49.2746, lng: -122.8006, region: 'COQUITLAM' },
  { name: 'Glen Pine Pavilion', nameZh: '格伦松林馆', address: '1200 Glen Pine Ct, Coquitlam, BC', lat: 49.2852, lng: -122.7843, region: 'COQUITLAM' },
  // New Westminster
  { name: 'Century House', nameZh: '百年大厦长者中心', address: '620 Eighth St, New Westminster, BC', lat: 49.2085, lng: -122.9123, region: 'NEW_WESTMINSTER' },
  // North Vancouver
  { name: 'North Vancouver Recreation Centre', nameZh: '北温文娱中心', address: '2300 Lonsdale Ave, North Vancouver, BC', lat: 49.3211, lng: -123.0748, region: 'NORTH_VANCOUVER' },
];

// Next Monday as base date for recurring activities
const baseDate = new Date('2026-03-30T09:00:00');

function nextWeekday(dayOffset, hour, minute) {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

const activityTemplates = [
  {
    category: 'tai_chi',
    title: 'Tai Chi for Seniors',
    titleZh: '长者太极拳健身班',
    description: 'Gentle Tai Chi exercises designed for seniors to improve balance, flexibility, and overall wellness.',
    descriptionZh: '专为长者设计的太极拳课程，帮助改善平衡、柔韧性和整体健康。',
    maxParticipants: 20,
    price: 5.00,
    startTime: nextWeekday(0, 9, 0),  // Monday
    endTime: nextWeekday(0, 10, 0),
    isRecurring: true,
    recurringType: 'weekly',
    recurringDays: ['monday'],
    languages: ['English', 'Chinese'],
  },
  {
    category: 'social',
    title: 'Senior Social Gathering',
    titleZh: '长者社交聚会',
    description: 'A friendly social event for seniors to connect, share stories, and enjoy light refreshments together.',
    descriptionZh: '长者友好社交活动，互相交流、分享故事，享用茶点。',
    maxParticipants: 30,
    price: 0,
    startTime: nextWeekday(2, 14, 0),  // Wednesday
    endTime: nextWeekday(2, 15, 30),
    isRecurring: true,
    recurringType: 'weekly',
    recurringDays: ['wednesday'],
    languages: ['English', 'Chinese'],
  },
  {
    category: 'education',
    title: 'ESL & Computer Basics Class',
    titleZh: '英语及电脑基础课',
    description: 'English language and basic computer skills class tailored for senior newcomers and community members.',
    descriptionZh: '专为长者移民及社区成员设计的英语及电脑基础技能课程。',
    maxParticipants: 15,
    price: 3.00,
    startTime: nextWeekday(1, 10, 0),  // Tuesday
    endTime: nextWeekday(1, 11, 30),
    isRecurring: true,
    recurringType: 'weekly',
    recurringDays: ['tuesday'],
    languages: ['English', 'Chinese'],
  },
  {
    category: 'arts',
    title: 'Calligraphy & Painting Workshop',
    titleZh: '书法绘画工作坊',
    description: 'Express your creativity through traditional Chinese calligraphy and watercolor painting sessions.',
    descriptionZh: '通过传统中国书法和水彩画课程表达您的创意。',
    maxParticipants: 15,
    price: 8.00,
    startTime: nextWeekday(3, 13, 0),  // Thursday
    endTime: nextWeekday(3, 15, 0),
    isRecurring: true,
    recurringType: 'weekly',
    recurringDays: ['thursday'],
    languages: ['English', 'Chinese'],
  },
  {
    category: 'games',
    title: 'Chess, Cards & Mahjong Club',
    titleZh: '棋牌麻将俱乐部',
    description: 'Enjoy chess, card games, and mahjong in a welcoming community setting to keep the mind sharp.',
    descriptionZh: '在友好的社区环境中享受象棋、纸牌和麻将，保持头脑灵活。',
    maxParticipants: 24,
    price: 2.00,
    startTime: nextWeekday(4, 13, 30),  // Friday
    endTime: nextWeekday(4, 15, 30),
    isRecurring: true,
    recurringType: 'weekly',
    recurringDays: ['friday'],
    languages: ['English', 'Chinese'],
  },
];

async function main() {
  console.log(`Seeding ${venues.length} venues...`);
  let venueCreated = 0, venueSkipped = 0, actCreated = 0, actSkipped = 0;

  for (const v of venues) {
    let venue = await prisma.activityVenue.findFirst({ where: { name: v.name } });
    if (venue) {
      venueSkipped++;
      process.stdout.write(`SKIP  venue: ${v.name}\n`);
    } else {
      venue = await prisma.activityVenue.create({
        data: {
          name: v.name,
          nameZh: v.nameZh,
          address: v.address,
          region: v.region,
          latitude: v.lat,
          longitude: v.lng,
          languages: ['English', 'Chinese'],
          isAccessible: true,
        },
      });
      venueCreated++;
      process.stdout.write(`CREATE venue: ${v.name}\n`);
    }

    for (const tmpl of activityTemplates) {
      const existingAct = await prisma.activity.findFirst({
        where: { title: tmpl.title, venueId: venue.id },
      });
      if (existingAct) {
        actSkipped++;
        continue;
      }
      await prisma.activity.create({
        data: {
          title: tmpl.title,
          titleZh: tmpl.titleZh,
          description: tmpl.description,
          descriptionZh: tmpl.descriptionZh,
          category: tmpl.category,
          venueId: venue.id,
          startTime: tmpl.startTime,
          endTime: tmpl.endTime,
          isRecurring: tmpl.isRecurring,
          recurringType: tmpl.recurringType,
          recurringDays: tmpl.recurringDays,
          maxParticipants: tmpl.maxParticipants,
          price: tmpl.price,
          languages: tmpl.languages,
          isActive: true,
          source: 'COMMUNITY_CENTRE',
        },
      });
      actCreated++;
      process.stdout.write(`  + activity: ${tmpl.titleZh}\n`);
    }
  }

  console.log(`\nDone! Venues created=${venueCreated} skipped=${venueSkipped} | Activities created=${actCreated} skipped=${actSkipped}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
