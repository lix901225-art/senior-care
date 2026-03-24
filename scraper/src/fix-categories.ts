import { config } from 'dotenv';
config();
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const rules: [RegExp, string][] = [
  [/tai chi|太极/i, 'tai_chi'],
  [/yoga|瑜伽/i, 'fitness'],
  [/dance|dancing|舞蹈|line dance|zumba/i, 'dance'],
  [/walk|hiking|walking group/i, 'fitness'],
  [/fitness|exercise|gym|stretch|pilates|qigong|气功/i, 'fitness'],
  [/chess|mahjong|麻将|bingo|bridge|cards|board game|棋|puzzle|sudoku/i, 'games'],
  [/cook|bak|kitchen|烹饪|cooking|food/i, 'cooking'],
  [/paint|craft|draw|knit|crochet|sew|quilt|ceramic|pottery|watercolour|calligraphy|书法|stitch|weav/i, 'arts'],
  [/music|choir|sing|concert|ukulele|guitar|piano|音乐|drum/i, 'music'],
  [/esl|english class|language class|mandarin class|cantonese class|conversation practice|french class|语言/i, 'language'],
  [/health|blood pressure|fall prevention|nutrition|wellness|medical|brain|memory|dementia|mental/i, 'health'],
  [/computer|phone|smartphone|tech|digital|ipad|tablet|cyber|online safety/i, 'education'],
  [/book club|reading|story.*time|librar|写作|author|lecture|learn|workshop|seminar|class|course|program/i, 'education'],
  [/social|coffee|tea time|lunch|chat|friend|gather|party|celebration|potluck|mixer/i, 'social'],
  [/support|caregiv|grief|counsel|peer support/i, 'social'],
  [/movie|film|cinema|screening/i, 'social'],
  [/garden|plant|floral/i, 'other'],
];

async function main() {
  const activities = await prisma.activity.findMany();
  let updated = 0;

  for (const a of activities) {
    const text = (a.title + ' ' + (a.description || '')).toLowerCase();
    let newCat = 'other';
    for (const [pattern, cat] of rules) {
      if (pattern.test(text)) {
        newCat = cat;
        break;
      }
    }
    if (newCat !== a.category) {
      await prisma.activity.update({ where: { id: a.id }, data: { category: newCat } });
      updated++;
    }
  }

  console.log(`Updated ${updated}/${activities.length} categories`);

  const cats: any[] = await prisma.$queryRaw`
    SELECT category, COUNT(*)::int as count
    FROM activities
    GROUP BY category
    ORDER BY count DESC
  `;
  console.log('\nNew distribution:');
  for (const c of cats) {
    console.log(`  ${c.category}: ${c.count}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
