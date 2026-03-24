/**
 * Script 4: Generate Chinese descriptions using DeepSeek API.
 * For activities missing descriptionZh, generate using AI.
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';
import { sleep } from './utils/rate-limiter.js';
import OpenAI from 'openai';

const prisma = new PrismaClient();
const log = createLogger('generate-descriptions');

const client = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY!,
  baseURL: process.env.DEEPSEEK_BASE_URL!,
});

async function generateDescriptions(activities: { id: string; title: string; titleZh: string | null; category: string; venueName: string }[]) {
  const items = activities.map((a, i) => {
    const name = a.titleZh || a.title;
    return `${i + 1}. 活动：${name}\n   类别：${a.category}\n   地点：${a.venueName}`;
  }).join('\n');

  const prompt = `根据以下活动信息，为每个活动写2-3句中文描述，适合老年人阅读。包含：活动内容、适合人群、注意事项。

每个描述用数字编号对应，只返回描述文字，格式如下：
1. 描述内容
2. 描述内容
...

${items}`;

  const response = await client.chat.completions.create({
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7,
    max_tokens: 2000,
  });

  const text = response.choices[0]?.message?.content || '';

  // Parse numbered responses
  const results: Map<number, string> = new Map();
  const lines = text.split('\n');
  let currentNum = 0;
  let currentText = '';

  for (const line of lines) {
    const match = line.match(/^(\d+)\.\s*(.+)/);
    if (match) {
      if (currentNum > 0 && currentText) {
        results.set(currentNum, currentText.trim());
      }
      currentNum = parseInt(match[1]);
      currentText = match[2];
    } else if (currentNum > 0 && line.trim()) {
      currentText += ' ' + line.trim();
    }
  }
  if (currentNum > 0 && currentText) {
    results.set(currentNum, currentText.trim());
  }

  return results;
}

async function main() {
  const activities = await prisma.activity.findMany({
    where: {
      isActive: true,
      descriptionZh: null,
    },
    select: {
      id: true,
      title: true,
      titleZh: true,
      category: true,
      venue: { select: { name: true } },
    },
    take: 200,
  });

  log.info(`Found ${activities.length} activities missing descriptionZh`);

  if (activities.length === 0) {
    log.success('No activities need descriptions. Done!');
    await prisma.$disconnect();
    return;
  }

  const BATCH_SIZE = 10;
  let updated = 0;
  let errors = 0;

  for (let i = 0; i < activities.length; i += BATCH_SIZE) {
    const batch = activities.slice(i, i + BATCH_SIZE);
    const batchData = batch.map(a => ({
      id: a.id,
      title: a.title,
      titleZh: a.titleZh,
      category: a.category,
      venueName: a.venue?.name || 'Unknown',
    }));

    try {
      const descriptions = await generateDescriptions(batchData);

      for (let j = 0; j < batch.length; j++) {
        const desc = descriptions.get(j + 1);
        if (desc) {
          await prisma.activity.update({
            where: { id: batch[j].id },
            data: { descriptionZh: desc },
          });
          updated++;
        }
      }

      log.info(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: generated ${descriptions.size} descriptions`);
    } catch (err: any) {
      log.error(`Batch error: ${err.message}`);
      errors++;
    }

    await sleep(500);
  }

  log.success(`Done! Updated: ${updated}, Errors: ${errors}`);

  const remaining = await prisma.activity.count({
    where: { isActive: true, descriptionZh: null },
  });
  console.log(`\nActivities still missing descriptionZh: ${remaining}`);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
