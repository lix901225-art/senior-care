import { config } from 'dotenv';
config();
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Activities clearly NOT for seniors — deactivate them
const NOT_SENIOR_PATTERNS = [
  /\bbaby\b/i, /\btoddler\b/i, /\binfant\b/i, /\bnewborn\b/i,
  /\bpreschool\b/i, /\bkindergarten\b/i, /\bgrade\s*\d/i,
  /\btween\b/i, /\bteen\b/i, /\byouth\b/i, /\bchildren\b/i,
  /\bkids?\b/i, /\bfamily storytime\b/i, /\bparenting\b/i,
  /\blego\b/i, /\bduplo\b/i, /\bmakedo\b/i, /\bkeva\b/i,
  /\bblock party\b/i, /\btummy time\b/i,
  /\bdungeons.*dragons\b/i, /\bminecraft\b/i,
  /\bstay and play\b/i, /\bmother.*goose\b/i,
  /\bpajama\b/i, /\bbedtime\b/i,
  /\btales together\b/i, /\bstory.*time\b/i,
  /\bfamily\s+stay\b/i,
  /\bspeed friending\b/i,
  /\bcryptocurrency\b/i,
  /\bcareer opportunities\b/i,
  /\bstarting a small business\b/i,
  /\blaunch your career\b/i,
];

// Activities definitely FOR seniors — make sure they stay
const SENIOR_PATTERNS = [
  /\bsenior\b/i, /\bolder adult\b/i, /\b55\+\b/i, /\b65\+\b/i,
  /\btai chi\b/i, /\bgentle\b/i, /\bchair\b/i,
  /\bmahjong\b/i, /\b麻将\b/i, /\b太极\b/i,
  /\bchinese\b/i, /\b中文\b/i, /\b普通话\b/i, /\b粤语\b/i,
  /\bknit\b/i, /\bcrochet\b/i, /\bquilt\b/i,
  /\bhealth\b/i, /\bwellness\b/i, /\bfall\s+prevention\b/i,
  /\bgovernment benefits\b/i, /\bpension\b/i,
  /\bcaregiv/i,
];

async function main() {
  const activities = await prisma.activity.findMany();
  let deactivated = 0;

  for (const a of activities) {
    const text = a.title + ' ' + (a.description || '');

    // If it matches a senior pattern, always keep
    if (SENIOR_PATTERNS.some(p => p.test(text))) continue;

    // If it matches a not-senior pattern, deactivate
    if (NOT_SENIOR_PATTERNS.some(p => p.test(text))) {
      await prisma.activity.update({
        where: { id: a.id },
        data: { isActive: false },
      });
      deactivated++;
    }
  }

  console.log(`Deactivated ${deactivated}/${activities.length} non-senior activities`);

  const remaining = await prisma.activity.count({ where: { isActive: true } });
  console.log(`Active activities remaining: ${remaining}`);

  // Show new category distribution (active only)
  const cats: any[] = await prisma.$queryRaw`
    SELECT category, COUNT(*)::int as count
    FROM activities WHERE is_active = true
    GROUP BY category ORDER BY count DESC
  `;
  console.log('\nActive activities by category:');
  for (const c of cats) {
    console.log(`  ${c.category}: ${c.count}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
