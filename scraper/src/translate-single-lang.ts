/**
 * Translate activities one language at a time.
 * Faster per-request, fewer timeouts.
 * Usage: npx tsx src/translate-single-lang.ts [yue|pa|ko|tl|vi]
 */
import { config } from 'dotenv';
config();
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const OLLAMA_URL = 'http://localhost:11434/api/generate';
const MODEL = 'qwen2.5:14b';

const LANG_CONFIG: Record<string, { field: string; descField: string; name: string; prompt: string }> = {
  yue: { field: 'titleYue', descField: 'descriptionYue', name: '粤語', prompt: '翻译成粤語（繁體字）' },
  pa: { field: 'titlePa', descField: 'descriptionPa', name: 'ਪੰਜਾਬੀ', prompt: 'Translate to Punjabi (Gurmukhi script)' },
  ko: { field: 'titleKo', descField: 'descriptionKo', name: '한국어', prompt: 'Translate to Korean' },
  tl: { field: 'titleTl', descField: 'descriptionTl', name: 'Filipino', prompt: 'Translate to Filipino/Tagalog' },
  vi: { field: 'titleVi', descField: 'descriptionVi', name: 'Tiếng Việt', prompt: 'Translate to Vietnamese' },
};

async function translate(text: string, langPrompt: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        prompt: `${langPrompt}. Return ONLY the translation, nothing else:\n\n${text}`,
        stream: false,
        options: { temperature: 0.3, num_predict: 256 },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const data = await res.json();
    const result = (data.response || '').trim();
    // Clean: remove quotes, "Translation:" prefix, etc.
    return result.replace(/^["']|["']$/g, '').replace(/^(Translation|翻译|翻譯)[:：]\s*/i, '').trim() || null;
  } catch {
    return null;
  }
}

async function main() {
  const lang = process.argv[2];
  if (!lang || !LANG_CONFIG[lang]) {
    console.log('Usage: npx tsx src/translate-single-lang.ts [yue|pa|ko|tl|vi]');
    console.log('Runs all 5 sequentially if no argument given.');

    // Run all 5 sequentially
    for (const l of ['yue', 'pa', 'ko', 'tl', 'vi']) {
      await runLanguage(l);
    }
    return;
  }

  await runLanguage(lang);
}

async function runLanguage(lang: string) {
  const cfg = LANG_CONFIG[lang];
  console.log(`\n=== Translating to ${cfg.name} (${lang}) ===`);

  const where: any = { isActive: true, [cfg.field]: null };
  const activities = await prisma.activity.findMany({
    where,
    select: { id: true, title: true, titleZh: true, description: true, descriptionZh: true },
  });

  console.log(`Need to translate: ${activities.length} activities`);
  if (activities.length === 0) return;

  let done = 0;
  let failed = 0;
  const startTime = Date.now();

  for (let i = 0; i < activities.length; i++) {
    const act = activities[i];
    const titleSource = act.titleZh || act.title;
    const descSource = act.descriptionZh || act.description || '';

    // Translate title
    const translatedTitle = await translate(titleSource, cfg.prompt);
    if (!translatedTitle) {
      failed++;
      if ((i + 1) % 50 === 0) {
        const elapsed = Math.round((Date.now() - startTime) / 1000);
        console.log(`  [${i + 1}/${activities.length}] done=${done} failed=${failed} ${elapsed}s`);
      }
      continue;
    }

    // Translate description (shorter, skip if empty)
    let translatedDesc: string | null = null;
    if (descSource.length > 5) {
      translatedDesc = await translate(descSource.slice(0, 200), cfg.prompt);
    }

    const update: any = { [cfg.field]: translatedTitle };
    if (translatedDesc) update[cfg.descField] = translatedDesc;

    await prisma.activity.update({ where: { id: act.id }, data: update });
    done++;

    if ((i + 1) % 50 === 0) {
      const elapsed = Math.round((Date.now() - startTime) / 1000);
      const rate = (i + 1) / elapsed;
      const remaining = Math.round((activities.length - i - 1) / rate / 60);
      console.log(`  [${i + 1}/${activities.length}] done=${done} failed=${failed} ~${remaining}min left`);
    }
  }

  const totalTime = Math.round((Date.now() - startTime) / 1000);
  console.log(`${cfg.name}: ${done} translated, ${failed} failed, ${Math.floor(totalTime / 60)}m${totalTime % 60}s`);
}

main().then(() => prisma.$disconnect()).catch(console.error);
