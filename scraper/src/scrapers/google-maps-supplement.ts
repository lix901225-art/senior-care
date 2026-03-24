/**
 * Supplementary Google Maps searches to catch facilities
 * missed by the primary queries.
 */
import { config } from 'dotenv';
config();

import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../utils/logger.js';
import { sleep } from '../utils/rate-limiter.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const log = createLogger('gmap-supplement');

const API_KEY = process.env.GOOGLE_MAPS_API_KEY!;
const BASE = 'https://places.googleapis.com/v1';

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.googleMapsUri',
  'places.websiteUri',
  'places.nationalPhoneNumber',
  'places.addressComponents',
  'places.photos',
  'places.editorialSummary',
  'places.reviews',
  'places.regularOpeningHours',
  'nextPageToken',
].join(',');

const EXTRA_QUERIES = [
  'nursing home Vancouver BC',
  'care home Vancouver BC',
  'senior residence Vancouver BC',
  'adult day program Vancouver BC',
  'adult day program Richmond BC',
  'adult day program Surrey BC',
  'respite care Vancouver BC',
  'dementia care Richmond BC',
  'nursing home Burnaby BC',
  'care facility Surrey BC',
  'senior home Coquitlam BC',
  'care home Langley BC',
  'nursing home New Westminster BC',
  'old age home Vancouver BC',
  'elder care home Richmond BC',
  'independent living Vancouver BC',
  'independent living Richmond BC',
  'retirement community Langley BC',
  'retirement community Surrey BC',
  'aged care Vancouver BC',
];

interface Place {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  addressComponents?: any[];
  photos?: any[];
  editorialSummary?: { text: string };
  reviews?: any[];
  regularOpeningHours?: { weekdayDescriptions?: string[] };
}

async function searchPlaces(query: string, pageToken?: string): Promise<{ places: Place[]; nextPageToken?: string }> {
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
  const data = await res.json();
  return { places: data.places || [], nextPageToken: data.nextPageToken };
}

function inferRegion(address: string): string {
  const lower = address.toLowerCase();
  if (lower.includes('vancouver') && !lower.includes('north vancouver') && !lower.includes('west vancouver')) return 'Vancouver';
  if (lower.includes('north vancouver') || lower.includes('west vancouver')) return 'North Vancouver';
  if (lower.includes('richmond')) return 'Richmond';
  if (lower.includes('burnaby')) return 'Burnaby';
  if (lower.includes('surrey') || lower.includes('white rock')) return 'Surrey';
  if (lower.includes('coquitlam') || lower.includes('port coquitlam') || lower.includes('port moody')) return 'Coquitlam';
  if (lower.includes('delta') || lower.includes('tsawwassen') || lower.includes('ladner')) return 'Delta';
  if (lower.includes('langley')) return 'Langley';
  if (lower.includes('new westminster')) return 'New Westminster';
  if (lower.includes('maple ridge') || lower.includes('pitt meadows')) return 'Maple Ridge';
  if (lower.includes('abbotsford') || lower.includes('chilliwack') || lower.includes('mission')) return 'Fraser Valley';
  return 'Other';
}

async function main() {
  const rawPath = join(__dirname, '../../output/google-maps-raw.json');
  const existing = JSON.parse(await readFile(rawPath, 'utf-8'));
  const existingIds = new Set(existing.map((f: any) => f.googlePlaceId));
  log.info(`Loaded ${existing.length} existing facilities (${existingIds.size} unique IDs)`);

  const newFacilities: any[] = [];

  for (const query of EXTRA_QUERIES) {
    await sleep(500);
    log.info(`Searching: "${query}"`);

    try {
      let { places, nextPageToken } = await searchPlaces(query);
      let newCount = 0;

      for (const p of places) {
        if (!p.id || existingIds.has(p.id)) continue;
        existingIds.add(p.id);
        newCount++;

        const addr = p.formattedAddress || '';
        newFacilities.push({
          name: p.displayName?.text || 'Unknown',
          address: addr,
          city: p.addressComponents?.find((c: any) => c.types?.includes('locality'))?.longText,
          postalCode: p.addressComponents?.find((c: any) => c.types?.includes('postal_code'))?.longText,
          region: inferRegion(addr),
          latitude: p.location?.latitude,
          longitude: p.location?.longitude,
          phone: p.nationalPhoneNumber,
          website: p.websiteUri,
          googlePlaceId: p.id,
          googleMapsUrl: p.googleMapsUri,
          googleRating: p.rating,
          googleReviewCount: p.userRatingCount,
          googlePhotos: (p.photos || []).slice(0, 5).map((ph: any) =>
            `https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=800&key=${API_KEY}`
          ),
          openingHours: p.regularOpeningHours?.weekdayDescriptions,
          source: 'google_maps',
          rawData: {
            editorialSummary: p.editorialSummary?.text,
            reviews: (p.reviews || []).slice(0, 5).map((r: any) => ({
              author: r.authorAttribution?.displayName,
              rating: r.rating,
              text: r.text?.text,
            })),
          },
        });
      }

      // Page 2
      if (nextPageToken) {
        await sleep(2000);
        try {
          const page2 = await searchPlaces(query, nextPageToken);
          for (const p of page2.places) {
            if (!p.id || existingIds.has(p.id)) continue;
            existingIds.add(p.id);
            newCount++;
            newFacilities.push({
              name: p.displayName?.text || 'Unknown',
              address: p.formattedAddress,
              region: inferRegion(p.formattedAddress || ''),
              latitude: p.location?.latitude,
              longitude: p.location?.longitude,
              googlePlaceId: p.id,
              googleRating: p.rating,
              googleReviewCount: p.userRatingCount,
              source: 'google_maps',
              rawData: { fromSupplement: true },
            });
          }
        } catch { /* skip pagination errors */ }
      }

      log.info(`  → ${places.length} results, ${newCount} new`);
    } catch (err) {
      log.error(`  Failed: ${err}`);
    }
  }

  // Merge into existing
  const merged = [...existing, ...newFacilities];
  await writeFile(rawPath, JSON.stringify(merged, null, 2));
  log.success(`Added ${newFacilities.length} new facilities → total ${merged.length}`);
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
