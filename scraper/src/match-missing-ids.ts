/**
 * Find Google Place IDs for venues that don't have one.
 * Uses Places API searchText with venue name + address.
 * Then enriches with Place Details.
 * Cost: ~115 searchText ($0.032 each) + ~115 Details ($0.017 each) = ~$5.64
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';
import { sleep } from './utils/rate-limiter.js';

const prisma = new PrismaClient();
const log = createLogger('match-ids');
const API_KEY = process.env.GOOGLE_MAPS_API_KEY!;

async function findPlaceId(name: string, address: string): Promise<string | null> {
  const query = `${name} ${address}`;
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': 'places.id',
    },
    body: JSON.stringify({
      textQuery: query,
      maxResultCount: 1,
      locationBias: {
        circle: { center: { latitude: 49.2827, longitude: -123.1207 }, radius: 50000 },
      },
    }),
  });

  if (!res.ok) return null;
  const data = await res.json();
  return data.places?.[0]?.id || null;
}

async function getDetails(placeId: string) {
  const fullId = placeId.startsWith('places/') ? placeId : `places/${placeId}`;
  const res = await fetch(`https://places.googleapis.com/v1/${fullId}`, {
    headers: {
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': 'nationalPhoneNumber,websiteUri,regularOpeningHours,rating,userRatingCount,accessibilityOptions,parkingOptions,photos,editorialSummary',
    },
  });
  if (!res.ok) return null;
  return res.json();
}

async function main() {
  const venues = await prisma.activityVenue.findMany({
    where: { googlePlaceId: null },
    select: { id: true, name: true, address: true, phone: true, website: true, googleRating: true },
  });

  log.info(`Found ${venues.length} venues without googlePlaceId`);

  // Skip "Webinar" and similar non-physical venues
  const physical = venues.filter(v =>
    !v.name.toLowerCase().includes('webinar') &&
    !v.name.toLowerCase().includes('online') &&
    !v.name.toLowerCase().includes('virtual')
  );
  log.info(`Physical venues to process: ${physical.length}`);

  let matched = 0;
  let enriched = 0;
  let errors = 0;

  for (let i = 0; i < physical.length; i++) {
    const venue = physical[i];

    try {
      // Step 1: Find Google Place ID
      const placeId = await findPlaceId(venue.name, venue.address);
      if (!placeId) {
        errors++;
        continue;
      }

      // Check if this placeId already exists in DB (avoid unique constraint)
      const existing = await prisma.activityVenue.findUnique({
        where: { googlePlaceId: placeId },
      });
      if (existing) {
        // This venue is a duplicate of an existing one, skip
        continue;
      }

      matched++;

      // Step 2: Get details
      await sleep(200);
      const details = await getDetails(placeId);

      const update: Record<string, unknown> = { googlePlaceId: placeId };

      if (details) {
        if (!venue.phone && details.nationalPhoneNumber) {
          update.phone = details.nationalPhoneNumber;
        }
        if (!venue.website && details.websiteUri) {
          update.website = details.websiteUri;
        }
        if (!venue.googleRating && details.rating) {
          update.googleRating = details.rating;
          update.googleReviewCount = details.userRatingCount;
        }
        if (details.regularOpeningHours?.weekdayDescriptions) {
          update.openingHours = details.regularOpeningHours.weekdayDescriptions;
        }
        if (details.accessibilityOptions?.wheelchairAccessibleEntrance) {
          update.isAccessible = true;
        }
        if (details.parkingOptions) {
          const hasParking = Object.values(details.parkingOptions).some(Boolean);
          if (hasParking) update.hasParking = true;
        }
        if (details.photos?.[0]) {
          update.photoUrl = `https://places.googleapis.com/v1/${details.photos[0].name}/media?maxWidthPx=400&key=${API_KEY}`;
        }
        if (details.editorialSummary?.text) {
          update.editorialSummary = details.editorialSummary.text;
        }
        enriched++;
      }

      await prisma.activityVenue.update({
        where: { id: venue.id },
        data: update,
      });

    } catch (err: any) {
      errors++;
    }

    if ((i + 1) % 20 === 0) {
      log.info(`  Progress: ${i + 1}/${physical.length} (matched: ${matched}, enriched: ${enriched})`);
    }

    await sleep(300); // Rate limit
  }

  log.info(`\nDone: ${matched} matched, ${enriched} enriched, ${errors} errors`);

  // Recalculate completeness scores
  log.info('Recalculating completeness scores...');
  const allVenues = await prisma.activityVenue.findMany();
  for (const v of allVenues) {
    let score = 0;
    if (v.latitude && v.longitude) score += 20;
    if (v.phone) score += 15;
    if (v.website) score += 10;
    if (v.openingHours && v.openingHours.length > 0) score += 15;
    if (v.hasChineseStaff || v.languages.includes('zh')) score += 15;
    if (v.isAccessible) score += 10;
    if (v.googleRating) score += 10;
    if (v.photoUrl) score += 5;

    if (score !== v.completenessScore) {
      await prisma.activityVenue.update({
        where: { id: v.id },
        data: { completenessScore: score },
      });
    }
  }

  // Final report
  const total = await prisma.activityVenue.count();
  const withPhone = await prisma.activityVenue.count({ where: { phone: { not: null } } });
  const withWeb = await prisma.activityVenue.count({ where: { website: { not: null } } });
  const withRating = await prisma.activityVenue.count({ where: { googleRating: { not: null } } });
  const withPhoto = await prisma.activityVenue.count({ where: { photoUrl: { not: null } } });
  const withHours = await prisma.activityVenue.count({ where: { openingHours: { isEmpty: false } } });
  const accessible = await prisma.activityVenue.count({ where: { isAccessible: true } });
  const parking = await prisma.activityVenue.count({ where: { hasParking: true } });
  const excellent = await prisma.activityVenue.count({ where: { completenessScore: { gte: 81 } } });
  const good = await prisma.activityVenue.count({ where: { completenessScore: { gte: 60, lt: 81 } } });
  const poor = await prisma.activityVenue.count({ where: { completenessScore: { lt: 60 } } });

  console.log('\n╔══════════════════════════════════════╗');
  console.log('║   修正后数据质量报告（最终）          ║');
  console.log('╚══════════════════════════════════════╝');
  console.log(`总场馆: ${total}`);
  console.log(`有电话: ${withPhone}/${total} (${Math.round(withPhone/total*100)}%)`);
  console.log(`有网站: ${withWeb}/${total} (${Math.round(withWeb/total*100)}%)`);
  console.log(`有评分: ${withRating}/${total} (${Math.round(withRating/total*100)}%)`);
  console.log(`有照片: ${withPhoto}/${total} (${Math.round(withPhoto/total*100)}%)`);
  console.log(`有营业时间: ${withHours}/${total} (${Math.round(withHours/total*100)}%)`);
  console.log(`无障碍: ${accessible}/${total} (${Math.round(accessible/total*100)}%)`);
  console.log(`有停车: ${parking}/${total} (${Math.round(parking/total*100)}%)`);
  console.log(`\n质量分布:`);
  console.log(`  优质(81-100): ${excellent} (${Math.round(excellent/total*100)}%)`);
  console.log(`  良好(60-80): ${good} (${Math.round(good/total*100)}%)`);
  console.log(`  待补(<60): ${poor} (${Math.round(poor/total*100)}%)`);

  const stillNoId = await prisma.activityVenue.count({ where: { googlePlaceId: null } });
  console.log(`\n仍无 googlePlaceId: ${stillNoId}`);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
