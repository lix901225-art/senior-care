/**
 * Translate activities to 5 languages using local Ollama (qwen2.5:14b).
 * Completely free — no external API calls.
 *
 * Languages: 粤語(yue), ਪੰਜਾਬੀ(pa), 한국어(ko), Filipino(tl), Tiếng Việt(vi)
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const OLLAMA_URL = 'http://localhost:11434/api/generate';
const MODEL = 'qwen2.5:14b';

async function translate(title: string, description: string | null): Promise<Record<string, string> | null> {
  const desc = description || title;

  const prompt = `You are a professional translator. Translate the following community activity information into 5 languages.

Return ONLY a valid JSON object, no other text:
{"yue_title":"粤語標題","yue_desc":"粤語描述","pa_title":"ਪੰਜਾਬੀ ਸਿਰਲੇਖ","pa_desc":"ਪੰਜਾਬੀ ਵਰਣਨ","ko_title":"한국어 제목","ko_desc":"한국어 설명","tl_title":"Filipino title","tl_desc":"Filipino description","vi_title":"Tiếng Việt tiêu đề","vi_desc":"Tiếng Việt mô tả"}

Title: ${title}
Description: ${desc}

Return ONLY the JSON object:`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000); // 60s timeout

    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        prompt,
        stream: false,
        options: {
          temperature: 0.3,
          num_predict: 1024,
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!res.ok) {
      console.error(`  Ollama error: ${res.status}`);
      return null;
    }

    const data = await res.json();
    const response = data.response || '';

    // Extract JSON from response (might have extra text around it)
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error('  No JSON found in response');
      return null;
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return parsed;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      console.error('  Timeout (60s)');
    } else {
      console.error(`  Error: ${err.message}`);
    }
    return null;
  }
}

async function main() {
  // Count activities needing translation
  const activities = await prisma.activity.findMany({
    where: {
      isActive: true,
      titleYue: null, // If yue is null, assume all 5 are null
    },
    select: {
      id: true,
      title: true,
      description: true,
      titleZh: true,
      descriptionZh: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  console.log(`Found ${activities.length} activities needing 5-language translation`);
  console.log(`Model: ${MODEL} (local, $0)`);
  console.log(`Estimated time: ~${Math.round(activities.length * 15 / 60)} minutes`);
  console.log('');

  let completed = 0;
  let failed = 0;
  const startTime = Date.now();

  for (let i = 0; i < activities.length; i++) {
    const act = activities[i];
    const title = act.title;
    const desc = act.descriptionZh || act.description || act.titleZh || title;

    process.stdout.write(`[${i + 1}/${activities.length}] ${title.slice(0, 50)}... `);

    const result = await translate(title, desc);

    if (result) {
      try {
        await prisma.activity.update({
          where: { id: act.id },
          data: {
            titleYue: result.yue_title || null,
            titlePa: result.pa_title || null,
            titleKo: result.ko_title || null,
            titleTl: result.tl_title || null,
            titleVi: result.vi_title || null,
            descriptionYue: result.yue_desc || null,
            descriptionPa: result.pa_desc || null,
            descriptionKo: result.ko_desc || null,
            descriptionTl: result.tl_desc || null,
            descriptionVi: result.vi_desc || null,
          },
        });
        completed++;
        console.log('✅');
      } catch (err: any) {
        failed++;
        console.log('❌ DB error');
      }
    } else {
      failed++;
      console.log('❌ Translation failed');
    }

    // Progress report every 50
    if ((i + 1) % 50 === 0) {
      const elapsed = Math.round((Date.now() - startTime) / 1000);
      const rate = (i + 1) / elapsed;
      const remaining = Math.round((activities.length - i - 1) / rate / 60);
      console.log(`  --- Progress: ${i + 1}/${activities.length} | ${completed} OK | ${failed} failed | ~${remaining}min left ---`);
    }
  }

  const totalTime = Math.round((Date.now() - startTime) / 1000);
  console.log(`\n=== Done ===`);
  console.log(`Completed: ${completed}/${activities.length}`);
  console.log(`Failed: ${failed}`);
  console.log(`Time: ${Math.floor(totalTime / 60)}m ${totalTime % 60}s`);
  console.log(`Cost: $0 (local Ollama)`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
