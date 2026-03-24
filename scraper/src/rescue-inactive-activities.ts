/**
 * Step 1: Rescue inactive activities that are actually suitable for seniors.
 *
 * The previous filter was too aggressive — it killed activities with keywords
 * like "family" or "camp" even when they were appropriate (e.g. "family walk",
 * "day camp for seniors"). This script uses local Qwen AI to re-evaluate
 * each inactive activity and rescue the ones suitable for 55+ seniors.
 *
 * Cost: $0 (local Ollama)
 */
import { config } from 'dotenv';
config();
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const OLLAMA_URL = 'http://localhost:11434/api/generate';

// Quick keyword pre-filter: definitely NOT for seniors, skip AI call
const DEFINITELY_NOT_SENIOR = [
  /\btoddler\b/i, /\bbaby\b/i, /\binfant\b/i, /\bnewborn\b/i,
  /\bpreschool\b/i, /\bkindergarten\b/i, /\bgrade\s*[1-9]\b/i,
  /\btween\b/i, /\bIT\s+developer\b/i, /\bprogrammer\b/i,
  /\bpython\s+programming\b/i, /\bweb\s+development\b/i,
  /\bNDECC\b/, /\bACCEP[\-\s]?IEHP\b/i,
  /\binternationally educated health professional\b/i,
  /\bcoding\s+boot\s*camp\b/i,
  /\blego\b/i, /\bduplo\b/i, /\bminecraft\b/i,
  /\bdungeons.*dragons\b/i,
  /\btummy time\b/i, /\bpajama\b/i,
];

// Quick keyword pre-filter: definitely FOR seniors, auto-rescue
const DEFINITELY_SENIOR = [
  /\bsenior\b/i, /\bolder\s+adult\b/i, /\b55\+\b/, /\b65\+\b/,
  /\btai\s*chi\b/i, /\b太极\b/, /\bqi\s*gong\b/i, /\b气功\b/,
  /\bgentle\s+(yoga|exercise|stretch)/i,
  /\bchair\s+(exercise|yoga)/i,
  /\bmahjong\b/i, /\b麻将\b/,
  /\bfall\s+prevention\b/i,
  /\bpension\b/i, /\bretirement\b/i,
  /\bdementia\b/i, /\bmemory\s+care\b/i,
];

async function callQwen(title: string, description: string): Promise<{ suitable: boolean; reason: string }> {
  const text = `${title}\n${description || ''}`.slice(0, 500);

  const prompt = `你是老年活动评估助手。判断以下活动是否适合55岁以上的老年人参加。

活动信息：
${text}

适合老人的例子：散步、公园、花园、图书馆、社区中心、手工、绘画、音乐、健康讲座、太极、瑜伽、文化活动、节日庆祝、赏花、鸟类观察、摄影、棋牌、社交聚会、烹饪、读书会、志愿者活动、博物馆、农贸市场
不适合老人的例子：IT培训、编程、职业发展、儿童专属活动、幼儿活动、剧烈运动比赛

注意："family"活动不一定不适合老人，比如"family walk"或"family day at park"老人完全可以参加。
"all ages"活动也适合老人。
免费社区活动通常适合老人。

回答格式（只回答一行）：
YES|理由 或 NO|理由`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen2.5:14b',
        prompt,
        stream: false,
        options: { temperature: 0.1, num_predict: 100 },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return { suitable: false, reason: 'AI unavailable' };
    const data = await res.json();
    const response = (data.response || '').trim();

    const firstLine = response.split('\n')[0];
    if (firstLine.startsWith('YES')) {
      const reason = firstLine.replace(/^YES\s*\|?\s*/, '').trim();
      return { suitable: true, reason: reason || '适合老人参加' };
    }
    return { suitable: false, reason: firstLine.replace(/^NO\s*\|?\s*/, '').trim() || '不适合' };
  } catch (err) {
    console.error('Qwen error:', (err as Error).message);
    return { suitable: false, reason: 'AI error' };
  }
}

async function main() {
  console.log('=== Rescuing inactive activities with AI ===\n');

  // Get all inactive activities
  const inactiveActivities = await prisma.activity.findMany({
    where: { isActive: false },
    select: {
      id: true,
      title: true,
      titleZh: true,
      description: true,
      descriptionZh: true,
      category: true,
      isFree: true,
      startTime: true,
      endTime: true,
      isRecurring: true,
    },
  });

  console.log(`Total inactive activities: ${inactiveActivities.length}\n`);

  let rescued = 0;
  let skippedDefinitelyNot = 0;
  let skippedExpired = 0;
  let rescuedAutoSenior = 0;
  let aiEvaluated = 0;
  const rescuedList: { title: string; reason: string }[] = [];

  for (let i = 0; i < inactiveActivities.length; i++) {
    const a = inactiveActivities[i];
    const text = [a.title, a.titleZh, a.description, a.descriptionZh].filter(Boolean).join(' ');

    // Skip expired non-recurring activities
    if (!a.isRecurring && a.endTime && new Date(a.endTime) < new Date()) {
      skippedExpired++;
      continue;
    }
    if (!a.isRecurring && a.startTime && new Date(a.startTime) < new Date('2026-03-01')) {
      skippedExpired++;
      continue;
    }

    // Quick filter: definitely not senior
    if (DEFINITELY_NOT_SENIOR.some(p => p.test(text))) {
      skippedDefinitelyNot++;
      continue;
    }

    // Quick filter: definitely senior — auto rescue
    if (DEFINITELY_SENIOR.some(p => p.test(text))) {
      await prisma.activity.update({
        where: { id: a.id },
        data: { isActive: true, isAppropriateForSeniors: true },
      });
      rescued++;
      rescuedAutoSenior++;
      rescuedList.push({ title: a.titleZh || a.title, reason: '关键词匹配（自动）' });
      continue;
    }

    // AI evaluation
    const result = await callQwen(a.title, a.description || a.descriptionZh || '');
    aiEvaluated++;

    if (result.suitable) {
      await prisma.activity.update({
        where: { id: a.id },
        data: { isActive: true, isAppropriateForSeniors: true },
      });
      rescued++;
      rescuedList.push({ title: a.titleZh || a.title, reason: result.reason });
    }

    // Progress log every 20
    if (aiEvaluated % 20 === 0) {
      console.log(`  Progress: ${i + 1}/${inactiveActivities.length} checked, ${rescued} rescued so far...`);
    }
  }

  console.log('\n=== Results ===');
  console.log(`Total inactive: ${inactiveActivities.length}`);
  console.log(`Skipped (expired): ${skippedExpired}`);
  console.log(`Skipped (definitely not senior): ${skippedDefinitelyNot}`);
  console.log(`Auto-rescued (senior keywords): ${rescuedAutoSenior}`);
  console.log(`AI evaluated: ${aiEvaluated}`);
  console.log(`AI rescued: ${rescued - rescuedAutoSenior}`);
  console.log(`Total rescued: ${rescued}`);

  if (rescuedList.length > 0) {
    console.log('\n--- Rescued activities ---');
    for (const item of rescuedList) {
      console.log(`  ✅ ${item.title}`);
      console.log(`     Reason: ${item.reason}`);
    }
  }

  // Final counts
  const finalActive = await prisma.activity.count({ where: { isActive: true, isAppropriateForSeniors: true } });
  const finalInactive = await prisma.activity.count({ where: { isActive: false } });
  console.log(`\n=== Final State ===`);
  console.log(`Active + Appropriate: ${finalActive}`);
  console.log(`Still Inactive: ${finalInactive}`);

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

  await prisma.$disconnect();
}

main().catch(console.error);
