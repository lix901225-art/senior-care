/**
 * Enrich venues that have googlePlaceId but are missing key data fields.
 * Targets: phone, website, rating, photo, opening hours, accessibility, parking.
 * Cost: ~$0.017/call × ~162 venues = ~$2.75
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';
import { sleep } from './utils/rate-limiter.js';

const prisma = new PrismaClient();
const log = createLogger('enrich-missing');
const API_KEY = process.env.GOOGLE_MAPS_API_KEY!;

const FIELD_MASK = [
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'websiteUri',
  'regularOpeningHours',
  'rating',
  'userRatingCount',
  'accessibilityOptions',
  'parkingOptions',
  'photos',
  'editorialSummary',
].join(',');

async function getPlaceDetails(placeId: string) {
  // Ensure correct format: places/{id}
  const fullId = placeId.startsWith('places/') ? placeId : `places/${placeId}`;

  const res = await fetch(`https://places.googleapis.com/v1/${fullId}`, {
    headers: {
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': FIELD_MASK,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status}: ${text.slice(0, 200)}`);
  }

  return res.json();
}

async function main() {
  // Find all venues with googlePlaceId but missing any key field
  const venues = await prisma.activityVenue.findMany({
    where: {
      googlePlaceId: { not: null },
      OR: [
        { phone: null },
        { website: null },
        { googleRating: null },
        { photoUrl: null },
        { openingHours: { isEmpty: true } },
      ],
    },
    select: {
      id: true,
      name: true,
      googlePlaceId: true,
      phone: true,
      website: true,
      googleRating: true,
      photoUrl: true,
      openingHours: true,
      isAccessible: true,
      hasParking: true,
      editorialSummary: true,
      googleReviewCount: true,
    },
  });

  log.info(`Found ${venues.length} venues needing enrichment`);

  let enriched = 0;
  let errors = 0;

  for (let i = 0; i < venues.length; i++) {
    const venue = venues[i];

    try {
      const details = await getPlaceDetails(venue.googlePlaceId!);

      const update: Record<string, unknown> = {};

      // Phone
      if (!venue.phone) {
        const phone = details.nationalPhoneNumber || details.internationalPhoneNumber;
        if (phone) update.phone = phone;
      }

      // Website
      if (!venue.website && details.websiteUri) {
        update.website = details.websiteUri;
      }

      // Rating
      if (!venue.googleRating && details.rating) {
        update.googleRating = details.rating;
      }

      // Review count
      if (!venue.googleReviewCount && details.userRatingCount) {
        update.googleReviewCount = details.userRatingCount;
      }

      // Opening hours
      if ((!venue.openingHours || venue.openingHours.length === 0) && details.regularOpeningHours?.weekdayDescriptions) {
        update.openingHours = details.regularOpeningHours.weekdayDescriptions;
      }

      // Accessibility
      if (details.accessibilityOptions?.wheelchairAccessibleEntrance) {
        update.isAccessible = true;
      }

      // Parking
      if (details.parkingOptions) {
        const hasAnyParking = details.parkingOptions.paidParkingLot ||
          details.parkingOptions.freeParkingLot ||
          details.parkingOptions.paidStreetParking ||
          details.parkingOptions.freeStreetParking ||
          details.parkingOptions.paidGarageParking ||
          details.parkingOptions.freeGarageParking;
        if (hasAnyParking) update.hasParking = true;
      }

      // Photo
      if (!venue.photoUrl && details.photos?.length > 0) {
        const photoName = details.photos[0].name;
        update.photoUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=400&key=${API_KEY}`;
      }

      // Editorial summary
      if (!venue.editorialSummary && details.editorialSummary?.text) {
        update.editorialSummary = details.editorialSummary.text;
      }

      if (Object.keys(update).length > 0) {
        await prisma.activityVenue.update({
          where: { id: venue.id },
          data: update,
        });
        enriched++;
      }

    } catch (err: any) {
      errors++;
      if (err.message.includes('404') || err.message.includes('NOT_FOUND')) {
        // Place doesn't exist anymore, skip silently
      } else {
        log.warn(`  Failed: ${venue.name} — ${err.message.slice(0, 80)}`);
      }
    }

    // Progress every 50
    if ((i + 1) % 50 === 0) {
      log.info(`  Progress: ${i + 1}/${venues.length} (enriched: ${enriched}, errors: ${errors})`);
    }

    // Rate limit: 5 req/sec
    await sleep(200);
  }

  log.info(`\nDone: ${enriched} enriched, ${errors} errors out of ${venues.length}`);

  // Now recalculate completeness scores for ALL venues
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
  log.info('Completeness scores recalculated');

  // Final report
  const total = await prisma.activityVenue.count();
  const withPhone = await prisma.activityVenue.count({ where: { phone: { not: null } } });
  const withWeb = await prisma.activityVenue.count({ where: { website: { not: null } } });
  const withRating = await prisma.activityVenue.count({ where: { googleRating: { not: null } } });
  const withPhoto = await prisma.activityVenue.count({ where: { photoUrl: { not: null } } });
  const withHours = await prisma.activityVenue.count({ where: { openingHours: { isEmpty: false } } });
  const accessible = await prisma.activityVenue.count({ where: { isAccessible: true } });
  const parking = await prisma.activityVenue.count({ where: { hasParking: true } });

  console.log('\n╔══════════════════════════════════════╗');
  console.log('║   修正后数据质量报告                  ║');
  console.log('╚══════════════════════════════════════╝');
  console.log('总场馆: ' + total);
  console.log('有电话: ' + withPhone + '/' + total + ' (' + Math.round(withPhone/total*100) + '%)');
  console.log('有网站: ' + withWeb + '/' + total + ' (' + Math.round(withWeb/total*100) + '%)');
  console.log('有评分: ' + withRating + '/' + total + ' (' + Math.round(withRating/total*100) + '%)');
  console.log('有照片: ' + withPhoto + '/' + total + ' (' + Math.round(withPhoto/total*100) + '%)');
  console.log('有营业时间: ' + withHours + '/' + total + ' (' + Math.round(withHours/total*100) + '%)');
  console.log('无障碍: ' + accessible + '/' + total + ' (' + Math.round(accessible/total*100) + '%)');
  console.log('有停车: ' + parking + '/' + total + ' (' + Math.round(parking/total*100) + '%)');

  // Quality tiers
  const excellent = await prisma.activityVenue.count({ where: { completenessScore: { gte: 81 } } });
  const good = await prisma.activityVenue.count({ where: { completenessScore: { gte: 60, lt: 81 } } });
  const poor = await prisma.activityVenue.count({ where: { completenessScore: { lt: 60 } } });
  console.log('\n质量分布:');
  console.log('  优质(81-100): ' + excellent + ' (' + Math.round(excellent/total*100) + '%)');
  console.log('  良好(60-80): ' + good + ' (' + Math.round(good/total*100) + '%)');
  console.log('  待补(<60): ' + poor + ' (' + Math.round(poor/total*100) + '%)');

  // Still missing with googlePlaceId
  const stillMissing = await prisma.activityVenue.count({
    where: {
      googlePlaceId: { not: null },
      OR: [{ phone: null }, { googleRating: null }],
    },
  });
  console.log('\n仍有ID但缺电话或评分: ' + stillMissing);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
