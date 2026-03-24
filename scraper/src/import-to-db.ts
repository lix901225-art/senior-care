/**
 * Import scraped Google Maps data into PostgreSQL.
 * Replaces seed data with real facilities.
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const prisma = new PrismaClient();

async function main() {
  const rawPath = join(__dirname, '../output/google-maps-raw.json');
  const raw = JSON.parse(await readFile(rawPath, 'utf-8'));

  console.log(`Loaded ${raw.length} facilities from google-maps-raw.json`);

  // Clear existing data
  console.log('Clearing existing data...');
  await prisma.facilityReview.deleteMany();
  await prisma.aIContactLog.deleteMany();
  await prisma.facility.deleteMany();
  await prisma.familyRequest.deleteMany();
  await prisma.scrapeRun.deleteMany();

  let imported = 0;
  let skipped = 0;
  const seenNames = new Set<string>();

  for (const f of raw) {
    // Skip exact name duplicates
    const nameKey = (f.name || '').toLowerCase().trim();
    if (!nameKey || seenNames.has(nameKey)) {
      skipped++;
      continue;
    }
    seenNames.add(nameKey);

    // Map serviceType string to enum
    const validTypes = ['ASSISTED_LIVING', 'LONG_TERM_CARE', 'INDEPENDENT_LIVING', 'MEMORY_CARE', 'ADULT_DAY_PROGRAM'];
    const serviceType = validTypes.includes(f.serviceType) ? f.serviceType : null;

    // Calculate completeness score
    let completeness = 0;
    if (f.name) completeness += 5;
    if (f.address) completeness += 5;
    if (f.city) completeness += 3;
    if (f.region && f.region !== 'Other') completeness += 3;
    if (f.phone) completeness += 5;
    if (f.website) completeness += 5;
    if (f.googlePlaceId) completeness += 3;
    if (f.googleRating) completeness += 5;
    if (f.googleReviewCount) completeness += 3;
    if (f.latitude) completeness += 2;
    if (f.longitude) completeness += 2;
    if (serviceType) completeness += 5;
    if (f.googlePhotos?.length) completeness += 3;
    if (f.openingHours?.length) completeness += 3;
    if (f.chineseServices) completeness += 3;
    if (f.rawData?.editorialSummary) completeness += 3;
    if (f.rawData?.reviews?.length) completeness += 5;
    completeness = Math.min(100, completeness);

    try {
      await prisma.facility.create({
        data: {
          name: f.name,
          address: f.address || null,
          city: f.city || null,
          region: f.region || null,
          postalCode: f.postalCode || null,
          latitude: f.latitude || null,
          longitude: f.longitude || null,
          phone: f.phone || null,
          website: f.website || null,
          serviceType: serviceType as any,
          googlePlaceId: f.googlePlaceId || null,
          googleMapsUrl: f.googleMapsUrl || null,
          googleRating: f.googleRating || null,
          googleReviewCount: f.googleReviewCount || null,
          googlePhotos: f.googlePhotos || null,
          openingHours: f.openingHours || null,
          chineseServices: f.chineseServices || false,
          mandarinSpeaking: f.mandarinSpeaking || false,
          cantoneseSpeaking: f.cantoneseSpeaking || false,
          chineseMeals: f.chineseMeals || false,
          source: 'google_maps',
          completenessScore: completeness,
          rawData: f.rawData || null,
        },
      });
      imported++;
    } catch (err: any) {
      // Skip duplicate googlePlaceId
      if (err.code === 'P2002') {
        skipped++;
      } else {
        console.error(`Failed to import "${f.name}": ${err.message}`);
        skipped++;
      }
    }
  }

  console.log(`\nImported: ${imported} facilities`);
  console.log(`Skipped: ${skipped} (duplicates or errors)`);

  // Print summary
  const regions = await prisma.facility.groupBy({
    by: ['region'],
    _count: true,
    orderBy: { _count: { region: 'desc' } },
  });
  console.log('\nBy region:');
  for (const r of regions) {
    console.log(`  ${r.region}: ${r._count}`);
  }

  const types = await prisma.facility.groupBy({
    by: ['serviceType'],
    _count: true,
    orderBy: { _count: { serviceType: 'desc' } },
  });
  console.log('\nBy service type:');
  for (const t of types) {
    console.log(`  ${t.serviceType}: ${t._count}`);
  }

  const total = await prisma.facility.count();
  console.log(`\nTotal in database: ${total}`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});
