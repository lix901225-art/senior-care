/**
 * Script 5: Auto-tag languages on venues and activities.
 * Uses name-based detection rules and region heuristics.
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';

const prisma = new PrismaClient();
const log = createLogger('auto-tag-languages');

function detectLanguagesFromName(name: string): string[] {
  const detected: string[] = [];
  const lower = name.toLowerCase();

  if (lower.includes('chinese') || lower.includes('中') || lower.includes('success') || lower.includes('华')) detected.push('zh');
  if (lower.includes('gurdwara') || lower.includes('sikh') || lower.includes('punjabi')) detected.push('pa');
  if (lower.includes('filipino') || lower.includes('philippine')) detected.push('tl');
  if (lower.includes('korean')) detected.push('ko');
  if (lower.includes('vietnamese') || lower.includes('viet')) detected.push('vi');
  if (lower.includes('iranian') || lower.includes('persian')) detected.push('fa');
  if (lower.includes('japanese') || lower.includes('nikkei')) detected.push('ja');
  if (lower.includes('buddhist') || lower.includes('佛')) detected.push('zh');

  return detected;
}

async function main() {
  const venues = await prisma.activityVenue.findMany({
    select: {
      id: true,
      name: true,
      nameZh: true,
      region: true,
      languages: true,
      hasChineseStaff: true,
    },
  });

  log.info(`Processing ${venues.length} venues for language tags...`);

  let venuesUpdated = 0;

  for (const venue of venues) {
    const currentLangs = new Set(venue.languages);
    const detected = detectLanguagesFromName(venue.name);

    // Add detected languages
    for (const lang of detected) {
      currentLangs.add(lang);
    }

    // Ensure 'en' is always present
    currentLangs.add('en');

    // Richmond heuristic: add 'zh' if not already present
    if (venue.region === 'RICHMOND' && !currentLangs.has('zh')) {
      currentLangs.add('zh');
    }

    // If nameZh exists, likely Chinese-serving
    if (venue.nameZh && !currentLangs.has('zh')) {
      currentLangs.add('zh');
    }

    const newLangs = Array.from(currentLangs);
    const hasZh = currentLangs.has('zh');

    // Check if anything changed
    const langsChanged = newLangs.length !== venue.languages.length ||
      newLangs.some(l => !venue.languages.includes(l));
    const staffChanged = hasZh !== venue.hasChineseStaff;

    if (langsChanged || staffChanged) {
      await prisma.activityVenue.update({
        where: { id: venue.id },
        data: {
          languages: newLangs,
          hasChineseStaff: hasZh,
        },
      });
      venuesUpdated++;
    }
  }

  log.success(`Updated ${venuesUpdated} venues with language tags`);

  // Now propagate to activities
  const activities = await prisma.activity.findMany({
    where: { venueId: { not: null } },
    select: {
      id: true,
      languages: true,
      venue: { select: { languages: true } },
    },
  });

  let activitiesUpdated = 0;

  for (const activity of activities) {
    if (!activity.venue) continue;

    const currentLangs = new Set(activity.languages);
    let changed = false;

    for (const lang of activity.venue.languages) {
      if (!currentLangs.has(lang)) {
        currentLangs.add(lang);
        changed = true;
      }
    }

    if (changed) {
      await prisma.activity.update({
        where: { id: activity.id },
        data: { languages: Array.from(currentLangs) },
      });
      activitiesUpdated++;
    }
  }

  log.success(`Updated ${activitiesUpdated} activities with venue language tags`);

  // Summary
  const langStats: Record<string, number> = {};
  const allVenues = await prisma.activityVenue.findMany({ select: { languages: true } });
  for (const v of allVenues) {
    for (const l of v.languages) {
      langStats[l] = (langStats[l] || 0) + 1;
    }
  }

  console.log('\nLanguage distribution across venues:');
  for (const [lang, count] of Object.entries(langStats).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${lang}: ${count} venues`);
  }

  const chineseStaff = await prisma.activityVenue.count({ where: { hasChineseStaff: true } });
  console.log(`\nVenues with hasChineseStaff=true: ${chineseStaff}`);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
