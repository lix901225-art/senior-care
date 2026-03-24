/**
 * Comprehensive venue scraper for all Greater Vancouver municipalities.
 * Uses Google Maps Places API (New) to find:
 * - Community centres / recreation centres
 * - Public libraries
 * - Seniors centres
 * - Chinese/South Asian community organizations
 * - Churches with senior programs
 */
import { config } from 'dotenv';
config();

import { PrismaClient, Region } from '@prisma/client';
import { createLogger } from './utils/logger.js';
import { sleep } from './utils/rate-limiter.js';

const prisma = new PrismaClient();
const log = createLogger('venue-scraper');

const API_KEY = process.env.GOOGLE_MAPS_API_KEY!;
const BASE = 'https://places.googleapis.com/v1';

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.addressComponents',
  'places.accessibilityOptions',
  'nextPageToken',
].join(',');

// Comprehensive search queries by region
const SEARCHES: { query: string; region: Region; type: string }[] = [
  // Vancouver
  { query: 'community centre Vancouver BC', region: 'VANCOUVER', type: 'community_centre' },
  { query: 'recreation centre Vancouver BC', region: 'VANCOUVER', type: 'community_centre' },
  { query: 'seniors centre Vancouver BC', region: 'VANCOUVER', type: 'seniors_centre' },
  { query: 'public library Vancouver BC', region: 'VANCOUVER', type: 'library' },
  { query: 'Chinese community centre Vancouver BC', region: 'VANCOUVER', type: 'chinese_org' },
  { query: 'neighbourhood house Vancouver BC', region: 'VANCOUVER', type: 'community_centre' },

  // Richmond
  { query: 'community centre Richmond BC', region: 'RICHMOND', type: 'community_centre' },
  { query: 'seniors centre Richmond BC', region: 'RICHMOND', type: 'seniors_centre' },
  { query: 'public library Richmond BC', region: 'RICHMOND', type: 'library' },
  { query: 'Chinese community Richmond BC', region: 'RICHMOND', type: 'chinese_org' },

  // Burnaby
  { query: 'community centre Burnaby BC', region: 'BURNABY', type: 'community_centre' },
  { query: 'recreation centre Burnaby BC', region: 'BURNABY', type: 'community_centre' },
  { query: 'seniors centre Burnaby BC', region: 'BURNABY', type: 'seniors_centre' },
  { query: 'public library Burnaby BC', region: 'BURNABY', type: 'library' },

  // Surrey
  { query: 'community centre Surrey BC', region: 'SURREY', type: 'community_centre' },
  { query: 'recreation centre Surrey BC', region: 'SURREY', type: 'community_centre' },
  { query: 'seniors centre Surrey BC', region: 'SURREY', type: 'seniors_centre' },
  { query: 'public library Surrey BC', region: 'SURREY', type: 'library' },
  { query: 'Sikh temple Surrey BC', region: 'SURREY', type: 'community_centre' },
  { query: 'South Asian community centre Surrey BC', region: 'SURREY', type: 'community_centre' },

  // Coquitlam / Tri-Cities
  { query: 'community centre Coquitlam BC', region: 'COQUITLAM', type: 'community_centre' },
  { query: 'recreation centre Port Coquitlam BC', region: 'COQUITLAM', type: 'community_centre' },
  { query: 'community centre Port Moody BC', region: 'COQUITLAM', type: 'community_centre' },
  { query: 'public library Coquitlam BC', region: 'COQUITLAM', type: 'library' },
  { query: 'seniors centre Coquitlam BC', region: 'COQUITLAM', type: 'seniors_centre' },

  // North Vancouver
  { query: 'community centre North Vancouver BC', region: 'NORTH_VANCOUVER', type: 'community_centre' },
  { query: 'recreation centre North Vancouver BC', region: 'NORTH_VANCOUVER', type: 'community_centre' },
  { query: 'public library North Vancouver BC', region: 'NORTH_VANCOUVER', type: 'library' },
  { query: 'seniors centre North Vancouver BC', region: 'NORTH_VANCOUVER', type: 'seniors_centre' },

  // West Vancouver
  { query: 'community centre West Vancouver BC', region: 'WEST_VANCOUVER', type: 'community_centre' },
  { query: 'seniors centre West Vancouver BC', region: 'WEST_VANCOUVER', type: 'seniors_centre' },
  { query: 'public library West Vancouver BC', region: 'WEST_VANCOUVER', type: 'library' },

  // New Westminster
  { query: 'community centre New Westminster BC', region: 'NEW_WESTMINSTER', type: 'community_centre' },
  { query: 'seniors centre New Westminster BC', region: 'NEW_WESTMINSTER', type: 'seniors_centre' },
  { query: 'public library New Westminster BC', region: 'NEW_WESTMINSTER', type: 'library' },

  // Delta
  { query: 'community centre Delta BC', region: 'DELTA', type: 'community_centre' },
  { query: 'recreation centre Tsawwassen BC', region: 'DELTA', type: 'community_centre' },
  { query: 'recreation centre Ladner BC', region: 'DELTA', type: 'community_centre' },
  { query: 'public library Delta BC', region: 'DELTA', type: 'library' },
  { query: 'seniors centre Delta BC', region: 'DELTA', type: 'seniors_centre' },

  // Langley
  { query: 'community centre Langley BC', region: 'LANGLEY', type: 'community_centre' },
  { query: 'recreation centre Langley BC', region: 'LANGLEY', type: 'community_centre' },
  { query: 'seniors centre Langley BC', region: 'LANGLEY', type: 'seniors_centre' },
  { query: 'public library Langley BC', region: 'LANGLEY', type: 'library' },

  // Maple Ridge / Pitt Meadows
  { query: 'community centre Maple Ridge BC', region: 'OTHER', type: 'community_centre' },
  { query: 'recreation centre Pitt Meadows BC', region: 'OTHER', type: 'community_centre' },
  { query: 'seniors centre Maple Ridge BC', region: 'OTHER', type: 'seniors_centre' },
  { query: 'public library Maple Ridge BC', region: 'OTHER', type: 'library' },

  // White Rock
  { query: 'community centre White Rock BC', region: 'SURREY', type: 'community_centre' },
  { query: 'seniors centre White Rock BC', region: 'SURREY', type: 'seniors_centre' },
];

async function searchPlaces(query: string, pageToken?: string) {
  const body: Record<string, unknown> = {
    textQuery: query,
    locationBias: {
      circle: { center: { latitude: 49.2827, longitude: -123.1207 }, radius: 50000 },
    },
    maxResultCount: 20,
  };
  if (pageToken) body.pageToken = pageToken;

  const res = await fetch(`${BASE}/places:searchText`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json();
}

function inferRegionFromAddress(address: string, defaultRegion: Region): Region {
  const lower = address.toLowerCase();
  if (lower.includes('vancouver') && !lower.includes('north vancouver') && !lower.includes('west vancouver')) return 'VANCOUVER';
  if (lower.includes('north vancouver')) return 'NORTH_VANCOUVER';
  if (lower.includes('west vancouver')) return 'WEST_VANCOUVER';
  if (lower.includes('richmond')) return 'RICHMOND';
  if (lower.includes('burnaby')) return 'BURNABY';
  if (lower.includes('surrey') || lower.includes('white rock')) return 'SURREY';
  if (lower.includes('coquitlam') || lower.includes('port coquitlam') || lower.includes('port moody')) return 'COQUITLAM';
  if (lower.includes('new westminster')) return 'NEW_WESTMINSTER';
  if (lower.includes('delta') || lower.includes('tsawwassen') || lower.includes('ladner')) return 'DELTA';
  if (lower.includes('langley')) return 'LANGLEY';
  if (lower.includes('maple ridge') || lower.includes('pitt meadows')) return 'OTHER';
  return defaultRegion;
}

async function main() {
  const existingIds = new Set(
    (await prisma.activityVenue.findMany({ select: { googlePlaceId: true } }))
      .map(v => v.googlePlaceId)
      .filter(Boolean),
  );
  log.info(`Existing venues: ${existingIds.size} with Google Place IDs`);

  let created = 0;
  let skipped = 0;
  const seenIds = new Set(existingIds);

  for (const search of SEARCHES) {
    await sleep(500);
    log.info(`Searching: "${search.query}"`);

    try {
      const data = await searchPlaces(search.query);
      const places = data.places || [];

      for (const place of places) {
        if (!place.id || seenIds.has(place.id)) {
          skipped++;
          continue;
        }
        seenIds.add(place.id);

        const address = place.formattedAddress || '';
        const region = inferRegionFromAddress(address, search.region);

        // Detect accessibility
        const accessible = place.accessibilityOptions?.wheelchairAccessibleEntrance ?? false;

        // Determine venue type
        let venueType = search.type;
        const nameLower = (place.displayName?.text || '').toLowerCase();
        if (nameLower.includes('library')) venueType = 'library';
        if (nameLower.includes('senior')) venueType = 'seniors_centre';

        // Detect languages from name
        const languages = ['en'];
        const nameAndAddr = nameLower + ' ' + address.toLowerCase();
        if (nameAndAddr.includes('chinese') || nameAndAddr.includes('中') || nameAndAddr.includes('success')) {
          languages.push('zh');
        }
        if (nameAndAddr.includes('sikh') || nameAndAddr.includes('punjab') || nameAndAddr.includes('south asian')) {
          languages.push('pa');
        }
        if (nameAndAddr.includes('korean')) languages.push('ko');
        if (nameAndAddr.includes('filipino') || nameAndAddr.includes('philippine')) languages.push('tl');
        if (nameAndAddr.includes('vietnam')) languages.push('vi');

        try {
          await prisma.activityVenue.create({
            data: {
              name: place.displayName?.text || 'Unknown',
              address,
              region,
              latitude: place.location?.latitude || 0,
              longitude: place.location?.longitude || 0,
              phone: place.nationalPhoneNumber || null,
              website: place.websiteUri || null,
              languages,
              isAccessible: accessible,
              googlePlaceId: place.id,
              hasChineseStaff: languages.includes('zh'),
            },
          });
          created++;
        } catch (err: any) {
          if (err.code === 'P2002') {
            skipped++;
          } else {
            log.warn(`Failed to create "${place.displayName?.text}": ${err.message}`);
          }
        }
      }

      // Page 2
      if (data.nextPageToken) {
        await sleep(2000);
        try {
          const page2 = await searchPlaces(search.query, data.nextPageToken);
          for (const place of (page2.places || [])) {
            if (!place.id || seenIds.has(place.id)) { skipped++; continue; }
            seenIds.add(place.id);

            const address = place.formattedAddress || '';
            const region = inferRegionFromAddress(address, search.region);
            try {
              await prisma.activityVenue.create({
                data: {
                  name: place.displayName?.text || 'Unknown',
                  address,
                  region,
                  latitude: place.location?.latitude || 0,
                  longitude: place.location?.longitude || 0,
                  phone: place.nationalPhoneNumber || null,
                  website: place.websiteUri || null,
                  languages: ['en'],
                  googlePlaceId: place.id,
                },
              });
              created++;
            } catch { skipped++; }
          }
        } catch { /* skip */ }
      }

      log.info(`  → ${places.length} results, ${created} total new so far`);
    } catch (err) {
      log.error(`  Failed: ${err}`);
    }
  }

  log.success(`Done! Created ${created} new venues, skipped ${skipped} duplicates`);

  // Print summary
  const byRegion = await prisma.activityVenue.groupBy({
    by: ['region'],
    _count: true,
    orderBy: { _count: { region: 'desc' } },
  });
  const total = await prisma.activityVenue.count();
  console.log(`\nTotal venues: ${total}`);
  console.log('By region:');
  for (const r of byRegion) {
    console.log(`  ${r.region}: ${r._count}`);
  }

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
