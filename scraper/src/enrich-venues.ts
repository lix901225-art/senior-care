/**
 * Script 1: Google Place Details enrichment.
 * For all venues with googlePlaceId, fetch details and update fields.
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';
import { sleep } from './utils/rate-limiter.js';

const prisma = new PrismaClient();
const log = createLogger('enrich-venues');

const API_KEY = process.env.GOOGLE_MAPS_API_KEY!;
const BASE = 'https://places.googleapis.com/v1';

const DETAIL_FIELD_MASK = [
  'nationalPhoneNumber',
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
  // Ensure proper format: places/{id}
  const resourceName = placeId.startsWith('places/') ? placeId : `places/${placeId}`;

  const res = await fetch(`${BASE}/${resourceName}`, {
    headers: {
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': DETAIL_FIELD_MASK,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 404) return null;
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

async function main() {
  const venues = await prisma.activityVenue.findMany({
    where: { googlePlaceId: { not: null } },
    select: {
      id: true,
      googlePlaceId: true,
      phone: true,
      website: true,
      name: true,
    },
  });

  log.info(`Found ${venues.length} venues with googlePlaceId to enrich`);

  let enriched = 0;
  let errors = 0;
  const BATCH_SIZE = 50;

  for (let i = 0; i < venues.length; i++) {
    const venue = venues[i];

    try {
      const details = await getPlaceDetails(venue.googlePlaceId!);

      if (!details) {
        log.warn(`Place not found (404): ${venue.name}`);
        errors++;
        await sleep(200);
        continue;
      }

      // Build update data — only update null fields for phone/website
      const updateData: Record<string, any> = {};

      if (!venue.phone && details.nationalPhoneNumber) {
        updateData.phone = details.nationalPhoneNumber;
      }
      if (!venue.website && details.websiteUri) {
        updateData.website = details.websiteUri;
      }

      // Always update these enrichment fields
      if (details.regularOpeningHours?.weekdayDescriptions) {
        updateData.openingHours = details.regularOpeningHours.weekdayDescriptions;
      }

      if (details.accessibilityOptions?.wheelchairAccessibleEntrance !== undefined) {
        updateData.isAccessible = details.accessibilityOptions.wheelchairAccessibleEntrance;
      }

      if (details.parkingOptions) {
        const po = details.parkingOptions;
        const hasAnyParking = po.freeParkingLot || po.paidParkingLot ||
          po.freeStreetParking || po.paidStreetParking ||
          po.valetParking || po.freeGarageParking || po.paidGarageParking;
        updateData.hasParking = !!hasAnyParking;
      }

      if (details.rating !== undefined) {
        updateData.googleRating = details.rating;
      }

      if (details.userRatingCount !== undefined) {
        updateData.googleReviewCount = details.userRatingCount;
      }

      if (details.photos && details.photos.length > 0) {
        const photoName = details.photos[0].name;
        updateData.photoUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=400&key=${API_KEY}`;
      }

      if (details.editorialSummary?.text) {
        updateData.editorialSummary = details.editorialSummary.text;
      }

      if (Object.keys(updateData).length > 0) {
        await prisma.activityVenue.update({
          where: { id: venue.id },
          data: updateData,
        });
        enriched++;
      }
    } catch (err: any) {
      log.warn(`Error enriching "${venue.name}": ${err.message}`);
      errors++;
    }

    // Rate limit: 200ms between requests (5 req/s)
    await sleep(200);

    // Progress log every 50
    if ((i + 1) % BATCH_SIZE === 0) {
      log.info(`Progress: ${i + 1}/${venues.length} processed, ${enriched} enriched, ${errors} errors`);
    }
  }

  log.success(`Done! Enriched: ${enriched}, Errors: ${errors}, Total processed: ${venues.length}`);

  // Summary stats
  const withRating = await prisma.activityVenue.count({ where: { googleRating: { not: null } } });
  const withPhoto = await prisma.activityVenue.count({ where: { photoUrl: { not: null } } });
  const withHours = await prisma.activityVenue.count({ where: { openingHours: { isEmpty: false } } });
  const withPhone = await prisma.activityVenue.count({ where: { phone: { not: null } } });
  const withWebsite = await prisma.activityVenue.count({ where: { website: { not: null } } });

  console.log(`\nEnrichment summary:`);
  console.log(`  With rating: ${withRating}`);
  console.log(`  With photo: ${withPhoto}`);
  console.log(`  With opening hours: ${withHours}`);
  console.log(`  With phone: ${withPhone}`);
  console.log(`  With website: ${withWebsite}`);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
