/**
 * AI-powered activity classification using local Qwen 2.5 14B.
 * Replaces keyword-based regex classification with LLM understanding.
 * Cost: $0 (local Ollama)
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const OLLAMA_URL = 'http://localhost:11434/api/generate';

const VALID_CATEGORIES = [
  'tai_chi', 'dance', 'fitness', 'arts', 'music', 'language',
  'health', 'social', 'cooking', 'games', 'education', 'outdoor', 'other',
];

async function classifyBatch(activities: { id: string; title: string; description: string | null }[]): Promise<Record<string, string>> {
  const list = activities
    .map((a, i) => `${i + 1}. ${a.title}${a.description ? ' — ' + a.description.slice(0, 80) : ''}`)
    .join('\n');

  const prompt = `Classify each activity into exactly ONE category from this list:
tai_chi, dance, fitness, arts, music, language, health, social, cooking, games, education, outdoor, other

Rules:
- tai_chi: tai chi, qigong, 太极
- fitness: yoga, exercise, stretching, walking group, badminton, swimming, pilates
- dance: any dance (line dance, zumba, ballroom, Latin)
- arts: painting, crafts, knitting, pottery, calligraphy, drawing, sewing
- music: choir, singing, instruments, concerts
- language: ESL, conversation practice, language learning
- health: wellness, nutrition, blood pressure, fall prevention, mental health
- social: coffee chat, lunch social, movie, potluck, gathering, book club
- cooking: cooking, baking, culinary
- games: chess, mahjong, bingo, bridge, cards, puzzles
- education: computer class, technology, workshops, lectures, seminars
- outdoor: park walks, garden, nature, cherry blossom, hiking
- other: anything that doesn't fit above

Return ONLY numbered lines with the category, like:
1. fitness
2. arts
3. social

Activities:
${list}

Categories:`;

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
        options: { temperature: 0.1, num_predict: 512 },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return {};
    const data = await res.json();
    const response = data.response || '';

    const result: Record<string, string> = {};
    const lines = response.split('\n');
    for (const line of lines) {
      const match = line.match(/^(\d+)\.\s*(\w+)/);
      if (match) {
        const idx = parseInt(match[1]) - 1;
        const cat = match[2].toLowerCase();
        if (idx >= 0 && idx < activities.length && VALID_CATEGORIES.includes(cat)) {
          result[activities[idx].id] = cat;
        }
      }
    }
    return result;
  } catch {
    return {};
  }
}

async function main() {
  // Get activities that are classified as 'other' or 'education' (over-represented)
  const activities = await prisma.activity.findMany({
    where: {
      isActive: true,
      category: { in: ['other', 'education'] },
    },
    select: { id: true, title: true, description: true, category: true },
  });

  console.log(`Found ${activities.length} activities to reclassify (other + education)`);

  let reclassified = 0;
  const BATCH_SIZE = 10;

  for (let i = 0; i < activities.length; i += BATCH_SIZE) {
    const batch = activities.slice(i, i + BATCH_SIZE);
    const results = await classifyBatch(batch);

    for (const [id, newCat] of Object.entries(results)) {
      const old = batch.find((a) => a.id === id);
      if (old && newCat !== old.category) {
        await prisma.activity.update({
          where: { id },
          data: { category: newCat },
        });
        reclassified++;
      }
    }

    process.stdout.write(`\r  Progress: ${Math.min(i + BATCH_SIZE, activities.length)}/${activities.length} (reclassified: ${reclassified})`);
  }

  console.log(`\n\nDone! Reclassified ${reclassified}/${activities.length} activities`);

  // Show new distribution
  const cats: any[] = await prisma.$queryRaw`
    SELECT category, COUNT(*)::int as count
    FROM activities WHERE is_active = true
    GROUP BY category ORDER BY count DESC
  `;
  console.log('\nNew category distribution:');
  for (const c of cats) {
    console.log(`  ${c.category}: ${c.count}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
