/**
 * Source 2: Google Maps Places API
 *
 * Searches for senior care facilities across Greater Vancouver
 * using text search and enriches with Place Details.
 */
import { Client, PlaceType1 } from '@googlemaps/google-maps-services-js';
import { createLogger } from '../utils/logger.js';
import { RateLimiter, sleep } from '../utils/rate-limiter.js';
import { saveRawJson } from '../utils/file-store.js';
import type { RawFacility, ScraperResult, ServiceType } from '../types/facility.js';

const log = createLogger('google-maps');

// Google Maps API: 100 QPS allowed but we'll be conservative
const limiter = new RateLimiter(5, 2, 'google-maps');

const SEARCH_QUERIES = [
  { query: 'assisted living Vancouver BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'memory care Vancouver BC', serviceType: 'MEMORY_CARE' as ServiceType },
  { query: 'long term care home Vancouver BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: 'retirement home Richmond BC', serviceType: 'INDEPENDENT_LIVING' as ServiceType },
  { query: 'senior care Burnaby BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'assisted living Surrey BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'retirement residence Coquitlam BC', serviceType: 'INDEPENDENT_LIVING' as ServiceType },
  { query: 'senior living North Vancouver BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: '养老院 Vancouver BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: '长者照护 Richmond BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
];

function getApiKey(): string {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY not set');
  return key;
}

function inferRegion(address: string): string | undefined {
  const lower = address.toLowerCase();
  if (lower.includes('vancouver') && !lower.includes('north vancouver')) return 'Vancouver';
  if (lower.includes('north vancouver') || lower.includes('west vancouver')) return 'North Vancouver';
  if (lower.includes('richmond')) return 'Richmond';
  if (lower.includes('burnaby')) return 'Burnaby';
  if (lower.includes('surrey') || lower.includes('white rock')) return 'Surrey';
  if (lower.includes('coquitlam') || lower.includes('port moody')) return 'Coquitlam';
  if (lower.includes('delta')) return 'Delta';
  if (lower.includes('langley')) return 'Langley';
  if (lower.includes('new westminster')) return 'New Westminster';
  if (lower.includes('maple ridge')) return 'Maple Ridge';
  return 'Other';
}

function extractCity(components: { long_name: string; types: string[] }[]): string | undefined {
  const city = components.find((c) => c.types.includes('locality'));
  return city?.long_name;
}

function extractPostalCode(components: { long_name: string; types: string[] }[]): string | undefined {
  const pc = components.find((c) => c.types.includes('postal_code'));
  return pc?.long_name;
}

export async function scrapeGoogleMaps(): Promise<ScraperResult> {
  const start = Date.now();
  const errors: string[] = [];
  const seenPlaceIds = new Set<string>();
  const allFacilities: RawFacility[] = [];

  let apiKey: string;
  try {
    apiKey = getApiKey();
  } catch {
    log.warn('GOOGLE_MAPS_API_KEY not set — skipping Google Maps scraper');
    return { source: 'google_maps', facilities: [], errors: ['API key not configured'], duration: 0 };
  }

  const client = new Client({});
  log.info(`Starting Google Maps scraper with ${SEARCH_QUERIES.length} queries...`);

  for (const { query, serviceType } of SEARCH_QUERIES) {
    await limiter.acquire();
    log.info(`Searching: "${query}"`);

    try {
      // Text Search
      const searchRes = await client.textSearch({
        params: {
          query,
          key: apiKey,
          region: 'ca',
        },
      });

      const results = searchRes.data.results || [];
      log.info(`  Found ${results.length} results`);

      for (const place of results) {
        if (!place.place_id || seenPlaceIds.has(place.place_id)) continue;
        seenPlaceIds.add(place.place_id);

        // Get detailed info
        await limiter.acquire();
        try {
          const detailRes = await client.placeDetails({
            params: {
              place_id: place.place_id,
              key: apiKey,
              fields: [
                'name',
                'formatted_address',
                'formatted_phone_number',
                'website',
                'rating',
                'user_ratings_total',
                'opening_hours',
                'photos',
                'reviews',
                'editorial_summary',
                'address_components',
                'geometry',
                'url',
                'wheelchair_accessible_entrance',
              ],
            },
          });

          const d = detailRes.data.result;
          if (!d || !d.name) continue;

          const city = d.address_components ? extractCity(d.address_components as any) : undefined;
          const postalCode = d.address_components ? extractPostalCode(d.address_components as any) : undefined;

          const reviews = (d.reviews || []).slice(0, 5).map((r: any) => ({
            author: r.author_name,
            rating: r.rating,
            text: r.text,
            time: r.time,
            language: r.language,
          }));

          const photos = (d.photos || []).slice(0, 5).map((p: any) =>
            `https://maps.googleapis.com/maps/api/place/photo?maxwidth=800&photoreference=${p.photo_reference}&key=${apiKey}`,
          );

          const facility: RawFacility = {
            name: d.name,
            address: d.formatted_address,
            city,
            postalCode,
            region: inferRegion(d.formatted_address || ''),
            latitude: d.geometry?.location?.lat,
            longitude: d.geometry?.location?.lng,
            phone: d.formatted_phone_number || undefined,
            website: d.website || undefined,
            serviceType,
            googlePlaceId: place.place_id,
            googleMapsUrl: d.url || `https://www.google.com/maps/place/?q=place_id:${place.place_id}`,
            googleRating: d.rating,
            googleReviewCount: d.user_ratings_total,
            googlePhotos: photos,
            openingHours: d.opening_hours?.weekday_text,
            source: 'google_maps',
            rawData: {
              editorialSummary: (d as any).editorial_summary?.overview,
              reviews,
              wheelchairAccessible: (d as any).wheelchair_accessible_entrance,
            },
          };

          // Check for Chinese services in reviews or description
          const allText = JSON.stringify(d).toLowerCase();
          if (allText.includes('chinese') || allText.includes('mandarin') || allText.includes('cantonese') || allText.includes('中文')) {
            facility.chineseServices = true;
          }
          if (allText.includes('mandarin') || allText.includes('普通话')) {
            facility.mandarinSpeaking = true;
          }
          if (allText.includes('cantonese') || allText.includes('广东话') || allText.includes('粤语')) {
            facility.cantoneseSpeaking = true;
          }

          allFacilities.push(facility);
        } catch (err) {
          const msg = `Failed place details for ${place.place_id}: ${err}`;
          errors.push(msg);
          log.warn(msg);
        }
      }

      // Handle pagination if there's a next_page_token
      let nextPageToken = searchRes.data.next_page_token;
      let page = 1;
      while (nextPageToken && page < 3) {
        await sleep(2000); // Google requires ~2s delay for next page
        await limiter.acquire();
        page++;
        log.info(`  Page ${page}...`);

        try {
          const nextRes = await client.textSearch({
            params: {
              query,
              key: apiKey,
              pagetoken: nextPageToken,
            },
          });

          const nextResults = nextRes.data.results || [];
          for (const place of nextResults) {
            if (!place.place_id || seenPlaceIds.has(place.place_id)) continue;
            seenPlaceIds.add(place.place_id);

            // Simplified: just basic info for paginated results
            allFacilities.push({
              name: place.name || 'Unknown',
              address: place.formatted_address,
              region: inferRegion(place.formatted_address || ''),
              latitude: place.geometry?.location?.lat,
              longitude: place.geometry?.location?.lng,
              googlePlaceId: place.place_id,
              googleRating: place.rating,
              googleReviewCount: place.user_ratings_total,
              serviceType,
              source: 'google_maps',
              rawData: { fromPagination: true },
            });
          }

          nextPageToken = nextRes.data.next_page_token;
        } catch (err) {
          log.warn(`Pagination failed for "${query}" page ${page}: ${err}`);
          break;
        }
      }
    } catch (err) {
      const msg = `Search failed for "${query}": ${err}`;
      errors.push(msg);
      log.error(msg);
    }
  }

  await saveRawJson('google-maps-raw.json', allFacilities);

  const duration = Date.now() - start;
  log.success(`Google Maps scraper complete: ${allFacilities.length} facilities in ${(duration / 1000).toFixed(1)}s`);

  return {
    source: 'google_maps',
    facilities: allFacilities,
    errors,
    duration,
  };
}

// Standalone execution
if (process.argv[1]?.endsWith('google-maps.ts')) {
  import('dotenv').then((d) => d.config());
  scrapeGoogleMaps()
    .then((r) => {
      console.log(`\nDone: ${r.facilities.length} facilities, ${r.errors.length} errors`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
