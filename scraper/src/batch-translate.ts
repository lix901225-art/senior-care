/**
 * Batch translate activity titles to Chinese using DeepSeek.
 * Cost: ~$0.03 for 150 titles.
 */
import { config } from 'dotenv';
config();
import { PrismaClient } from '@prisma/client';
import OpenAI from 'openai';

const prisma = new PrismaClient();
const ai = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: process.env.DEEPSEEK_BASE_URL,
});

async function translateBatch(titles: string[]): Promise<string[]> {
  const numbered = titles.map((t, i) => `${i + 1}. ${t}`).join('\n');
  const res = await ai.chat.completions.create({
    model: 'deepseek-chat',
    messages: [
      {
        role: 'system',
        content: '你是一个翻译助手。将社区活动标题翻译成简洁的中文，适合老年人阅读。每行一个翻译，格式为"序号. 翻译"。不要加任何解释。',
      },
      { role: 'user', content: numbered },
    ],
    temperature: 0.3,
  });

  const text = res.choices[0]?.message?.content || '';
  const lines = text.split('\n').filter(l => l.trim());
  return lines.map(l => l.replace(/^\d+\.\s*/, '').trim());
}

async function main() {
  const untranslated = await prisma.activity.findMany({
    where: { isActive: true, titleZh: null },
    select: { id: true, title: true },
  });

  console.log(`${untranslated.length} activities need translation`);
  if (untranslated.length === 0) {
    await prisma.$disconnect();
    return;
  }

  // Process in batches of 10
  const BATCH_SIZE = 10;
  let translated = 0;

  for (let i = 0; i < untranslated.length; i += BATCH_SIZE) {
    const batch = untranslated.slice(i, i + BATCH_SIZE);
    const titles = batch.map(a => a.title);

    try {
      const zhTitles = await translateBatch(titles);

      for (let j = 0; j < batch.length; j++) {
        const zhTitle = zhTitles[j];
        if (zhTitle && zhTitle.length > 0) {
          await prisma.activity.update({
            where: { id: batch[j].id },
            data: { titleZh: zhTitle },
          });
          translated++;
        }
      }
      console.log(`  Batch ${Math.floor(i / BATCH_SIZE) + 1}: translated ${zhTitles.length} titles`);
    } catch (err) {
      console.error(`  Batch failed: ${err}`);
    }

    // Rate limit
    await new Promise(r => setTimeout(r, 500));
  }

  console.log(`\nDone: ${translated}/${untranslated.length} translated`);
  const total = await prisma.activity.count({ where: { isActive: true, titleZh: { not: null } } });
  console.log(`Total with Chinese title: ${total}`);

  await prisma.$disconnect();
}

main().catch(console.error);
