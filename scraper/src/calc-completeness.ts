/**
 * Script 6: Calculate completeness score for each venue.
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';

const prisma = new PrismaClient();
const log = createLogger('calc-completeness');

function calcScore(venue: {
  latitude: number;
  longitude: number;
  phone: string | null;
  website: string | null;
  openingHours: string[];
  hasChineseStaff: boolean;
  languages: string[];
  isAccessible: boolean;
  googleRating: number | null;
  photoUrl: string | null;
}): number {
  let score = 0;

  if (venue.latitude && venue.longitude) score += 20;
  if (venue.phone) score += 15;
  if (venue.website) score += 10;
  if (venue.openingHours.length > 0) score += 15;
  if (venue.hasChineseStaff || venue.languages.includes('zh')) score += 15;
  if (venue.isAccessible) score += 10;
  if (venue.googleRating) score += 10;
  if (venue.photoUrl) score += 5;

  return score;
}

async function main() {
  const venues = await prisma.activityVenue.findMany({
    select: {
      id: true,
      latitude: true,
      longitude: true,
      phone: true,
      website: true,
      openingHours: true,
      hasChineseStaff: true,
      languages: true,
      isAccessible: true,
      googleRating: true,
      photoUrl: true,
      completenessScore: true,
    },
  });

  log.info(`Calculating completeness for ${venues.length} venues...`);

  let updated = 0;
  const scoreDistribution: Record<string, number> = {
    '0-20': 0,
    '21-40': 0,
    '41-60': 0,
    '61-80': 0,
    '81-100': 0,
  };

  for (const venue of venues) {
    const score = calcScore(venue);

    if (score !== venue.completenessScore) {
      await prisma.activityVenue.update({
        where: { id: venue.id },
        data: { completenessScore: score },
      });
      updated++;
    }

    if (score <= 20) scoreDistribution['0-20']++;
    else if (score <= 40) scoreDistribution['21-40']++;
    else if (score <= 60) scoreDistribution['41-60']++;
    else if (score <= 80) scoreDistribution['61-80']++;
    else scoreDistribution['81-100']++;
  }

  log.success(`Updated ${updated} venue completeness scores`);

  console.log('\nCompleteness score distribution:');
  for (const [range, count] of Object.entries(scoreDistribution)) {
    const bar = '█'.repeat(Math.ceil(count / 5));
    console.log(`  ${range}: ${count} ${bar}`);
  }

  const avg = venues.reduce((sum, v) => sum + calcScore(v), 0) / venues.length;
  console.log(`\nAverage completeness score: ${avg.toFixed(1)}/100`);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
