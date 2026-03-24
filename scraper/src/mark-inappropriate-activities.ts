import { config } from 'dotenv';
config();
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ============================================================
// Activities that absolutely should NOT appear on a senior platform
// ============================================================
const NOT_APPROPRIATE_PATTERNS = [
  // Career / Employment / Professional Training
  /\binternationally educated health professional\b/i,
  /\bIEHP\b/,
  /\bIT\s+developer\b/i,
  /\binformation technology\b/i,
  /\bstudy group for\b.*?\b(nurse|engineer|doctor|developer|accountant)/i,
  /\bcareer training\b/i,
  /\bemployment training\b/i,
  /\bprofessional certification\b/i,
  /\bNDECC\b/,
  /\bACCEP[\-\s]?IEHP\b/i,
  /\bdeveloper\b/i,
  /\bprogrammer\b/i,
  /\bjob fair\b/i,
  /\bemployment\b/i,
  /\bcareer opportunities\b/i,
  /\blaunch your career\b/i,
  /\bjob search\b/i,
  /\bresume\s+(writing|workshop|building)\b/i,
  /\binterview\s+(skills|prep|workshop)\b/i,
  /\bwork\s+permit\b/i,
  /\bco-?op\s+placement\b/i,
  /\binternship\b/i,
  /\bstartup\s+(accelerat|incubat)/i,
  /\bcoding\s+(boot\s*camp|workshop)\b/i,
  /\bpython\s+(for|workshop|beginner|programming)\b/i,
  /\bdata\s+science\b/i,
  /\bmachine\s+learning\s+workshop\b/i,
  /\bweb\s+development\b/i,
  /\bsoftware\s+engineer/i,
  /\bnetworking\s+event\b/i,
  /\bprofessional\s+development\b/i,
  /\bstarting a small business\b/i,
  /\bcryptocurrency\b/i,

  // Youth / Children / Baby
  /\byouth\b/i,
  /\bchildren\b/i,
  /\bkids?\b/i,
  /\btoddler\b/i,
  /\bbaby\b/i,
  /\binfant\b/i,
  /\bpreschool\b/i,
  /\bnewborn\b/i,
  /\bkindergarten\b/i,
  /\bgrade\s*\d/i,
  /\btween\b/i,
  /\bteen\b/i,
  /\bfamily storytime\b/i,
  /\bparenting\b/i,
  /\btummy time\b/i,
  /\bstay and play\b/i,
  /\bmother.*goose\b/i,
  /\bpajama\b/i,
  /\bbedtime\b/i,
  /\btales together\b/i,
  /\bstory\s*time\b/i,
  /\blego\b/i,
  /\bduplo\b/i,
  /\bmakedo\b/i,
  /\bkeva\b/i,
  /\bdungeons.*dragons\b/i,
  /\bminecraft\b/i,
  /\bspeed friending\b/i,
  /\bpostnatal\b/i,
  /\bpokemon\b/i,
  /\brobotics\b/i,
  /\bcamp\b/i,
];

// ============================================================
// These patterns always mark as appropriate (override NOT patterns)
// ============================================================
const ALWAYS_APPROPRIATE_PATTERNS = [
  /\bsenior\b/i,
  /\bolder\s+adult\b/i,
  /\b55\+\b/,
  /\b65\+\b/,
  /\btai\s*chi\b/i,
  /\b太极\b/,
  /\bqi\s*gong\b/i,
  /\b气功\b/,
  /\bgentle\b/i,
  /\bchair\s+(exercise|yoga|fitness)/i,
  /\bmahjong\b/i,
  /\b麻将\b/,
  /\bknit/i,
  /\bcrochet/i,
  /\bquilt/i,
  /\bwellness/i,
  /\bfall\s+prevention\b/i,
  /\bgovernment\s+benefits\b/i,
  /\bpension\b/i,
  /\bcaregiv/i,
  /\b中文\b/,
  /\b粤语\b/,
  /\b普通话\b/,
  /\bretiree\b/i,
  /\bretirement\b/i,
  /\bmemory\s+(care|loss|exercise)/i,
  /\bdementia\b/i,
  /\bbrain\s+health\b/i,
  /\bbone\s+(health|density)/i,
  /\bblood\s+pressure\b/i,
  /\bdiabetes\s+(manage|prevent|screen)/i,
  /\bhearing\s+(aid|loss|screen)/i,
];

async function main() {
  console.log('=== Marking inappropriate activities for seniors ===\n');

  const activities = await prisma.activity.findMany({
    select: {
      id: true,
      title: true,
      titleZh: true,
      description: true,
      descriptionZh: true,
      category: true,
      isActive: true,
    },
  });

  console.log(`Total activities in database: ${activities.length}`);

  let markedInappropriate = 0;
  let markedAppropriate = 0;
  const inappropriateList: { title: string; reason: string }[] = [];

  for (const a of activities) {
    const text = [a.title, a.titleZh, a.description, a.descriptionZh]
      .filter(Boolean)
      .join(' ');

    // Check if it's definitely for seniors first
    if (ALWAYS_APPROPRIATE_PATTERNS.some((p) => p.test(text))) {
      await prisma.activity.update({
        where: { id: a.id },
        data: { isAppropriateForSeniors: true },
      });
      markedAppropriate++;
      continue;
    }

    // Check if it matches NOT appropriate patterns
    const matchedPattern = NOT_APPROPRIATE_PATTERNS.find((p) => p.test(text));
    if (matchedPattern) {
      await prisma.activity.update({
        where: { id: a.id },
        data: { isAppropriateForSeniors: false },
      });
      markedInappropriate++;
      inappropriateList.push({
        title: a.titleZh || a.title,
        reason: matchedPattern.toString(),
      });
      continue;
    }

    // Default: appropriate
    await prisma.activity.update({
      where: { id: a.id },
      data: { isAppropriateForSeniors: true },
    });
    markedAppropriate++;
  }

  console.log(`\n✅ Marked appropriate: ${markedAppropriate}`);
  console.log(`❌ Marked NOT appropriate: ${markedInappropriate}`);

  if (inappropriateList.length > 0) {
    console.log('\n--- Inappropriate activities ---');
    for (const item of inappropriateList) {
      console.log(`  ❌ ${item.title}`);
      console.log(`     Matched: ${item.reason}`);
    }
  }

  // Show stats
  const activeAppropriate = await prisma.activity.count({
    where: { isActive: true, isAppropriateForSeniors: true },
  });
  const activeInappropriate = await prisma.activity.count({
    where: { isActive: true, isAppropriateForSeniors: false },
  });
  const inactive = await prisma.activity.count({
    where: { isActive: false },
  });

  console.log('\n=== Summary ===');
  console.log(`Active + Appropriate: ${activeAppropriate}`);
  console.log(`Active + NOT Appropriate: ${activeInappropriate}`);
  console.log(`Inactive: ${inactive}`);

  // Category distribution of appropriate activities
  const cats: any[] = await prisma.$queryRaw`
    SELECT category, COUNT(*)::int as count
    FROM activities
    WHERE is_active = true AND is_appropriate_for_seniors = true
    GROUP BY category ORDER BY count DESC
  `;
  console.log('\nAppropriate activities by category:');
  for (const c of cats) {
    console.log(`  ${c.category}: ${c.count}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
