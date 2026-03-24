/**
 * Source 2: Google Maps Places API (New)
 *
 * Uses the new Places API (v1) REST endpoints:
 * - POST /v1/places:searchText  (text search)
 * - GET  /v1/places/{id}        (place details)
 *
 * Searches for senior care facilities across Greater Vancouver.
 */
import { createLogger } from '../utils/logger.js';
import { RateLimiter, sleep } from '../utils/rate-limiter.js';
import { saveRawJson } from '../utils/file-store.js';
import type { RawFacility, ScraperResult, ServiceType } from '../types/facility.js';

const log = createLogger('google-maps');

const limiter = new RateLimiter(5, 2, 'google-maps');

const PLACES_API_BASE = 'https://places.googleapis.com/v1';

const SEARCH_QUERIES = [
  { query: 'assisted living Vancouver BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'memory care Vancouver BC', serviceType: 'MEMORY_CARE' as ServiceType },
  { query: 'long term care home Vancouver BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: 'retirement home Richmond BC', serviceType: 'INDEPENDENT_LIVING' as ServiceType },
  { query: 'senior care Burnaby BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'assisted living Surrey BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'senior care Surrey BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: 'retirement residence Coquitlam BC', serviceType: 'INDEPENDENT_LIVING' as ServiceType },
  { query: 'senior living North Vancouver BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'care home Delta BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: 'assisted living Langley BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
  { query: 'senior care New Westminster BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: 'retirement home Maple Ridge BC', serviceType: 'INDEPENDENT_LIVING' as ServiceType },
  { query: 'long term care Abbotsford BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: '养老院 Vancouver BC', serviceType: 'LONG_TERM_CARE' as ServiceType },
  { query: '长者照护 Richmond BC', serviceType: 'ASSISTED_LIVING' as ServiceType },
];

// Field mask for text search (controls what data is returned)
const SEARCH_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.googleMapsUri',
  'places.websiteUri',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.addressComponents',
  'places.photos',
  'places.editorialSummary',
  'places.reviews',
  'places.regularOpeningHours',
  'places.accessibilityOptions',
  'nextPageToken',
].join(',');

function getApiKey(): string {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY not set');
  return key;
}

function inferRegion(address: string): string | undefined {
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

function extractFromComponents(components: any[], type: string): string | undefined {
  const c = components?.find((comp: any) =>
    comp.types?.includes(type),
  );
  return c?.longText || c?.shortText;
}

interface PlacesSearchResult {
  places?: PlaceResult[];
  nextPageToken?: string;
}

interface PlaceResult {
  id: string;
  displayName?: { text: string; languageCode: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  addressComponents?: any[];
  photos?: any[];
  editorialSummary?: { text: string };
  reviews?: any[];
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  accessibilityOptions?: { wheelchairAccessibleEntrance?: boolean };
}

async function searchPlaces(
  apiKey: string,
  textQuery: string,
  pageToken?: string,
): Promise<PlacesSearchResult> {
  const body: Record<string, unknown> = {
    textQuery,
    languageCode: 'en',
    locationBias: {
      // Greater Vancouver area bias
      circle: {
        center: { latitude: 49.2827, longitude: -123.1207 },
        radius: 50000, // 50km radius covers all of Greater Vancouver
      },
    },
    maxResultCount: 20,
  };

  if (pageToken) {
    body.pageToken = pageToken;
  }

  const res = await fetch(`${PLACES_API_BASE}/places:searchText`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': SEARCH_FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Places API searchText failed (${res.status}): ${errText}`);
  }

  return res.json();
}

function placeToFacility(place: PlaceResult, serviceType: ServiceType, apiKey: string): RawFacility {
  const address = place.formattedAddress || '';
  const city = extractFromComponents(place.addressComponents || [], 'locality');
  const postalCode = extractFromComponents(place.addressComponents || [], 'postal_code');

  const reviews = (place.reviews || []).slice(0, 5).map((r: any) => ({
    author: r.authorAttribution?.displayName,
    rating: r.rating,
    text: r.text?.text,
    time: r.publishTime,
    language: r.text?.languageCode,
  }));

  const photos = (place.photos || []).slice(0, 5).map((p: any) => {
    const photoRef = p.name; // e.g. "places/xxx/photos/yyy"
    return `https://places.googleapis.com/v1/${photoRef}/media?maxWidthPx=800&key=${apiKey}`;
  });

  const facility: RawFacility = {
    name: place.displayName?.text || 'Unknown',
    address,
    city,
    postalCode,
    region: inferRegion(address),
    latitude: place.location?.latitude,
    longitude: place.location?.longitude,
    phone: place.nationalPhoneNumber || place.internationalPhoneNumber || undefined,
    website: place.websiteUri || undefined,
    serviceType,
    googlePlaceId: place.id,
    googleMapsUrl: place.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${place.id}`,
    googleRating: place.rating,
    googleReviewCount: place.userRatingCount,
    googlePhotos: photos.length > 0 ? photos : undefined,
    openingHours: place.regularOpeningHours?.weekdayDescriptions,
    source: 'google_maps',
    rawData: {
      editorialSummary: place.editorialSummary?.text,
      reviews,
      wheelchairAccessible: place.accessibilityOptions?.wheelchairAccessibleEntrance,
    },
  };

  // Detect Chinese services from all text content
  const allText = JSON.stringify(place).toLowerCase();
  if (allText.includes('chinese') || allText.includes('mandarin') || allText.includes('cantonese') || allText.includes('中文')) {
    facility.chineseServices = true;
  }
  if (allText.includes('mandarin') || allText.includes('普通话')) {
    facility.mandarinSpeaking = true;
  }
  if (allText.includes('cantonese') || allText.includes('广东话') || allText.includes('粤语')) {
    facility.cantoneseSpeaking = true;
  }

  return facility;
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

  log.info(`Starting Google Maps scraper (New API) with ${SEARCH_QUERIES.length} queries...`);

  for (const { query, serviceType } of SEARCH_QUERIES) {
    await limiter.acquire();
    log.info(`Searching: "${query}"`);

    try {
      const searchRes = await searchPlaces(apiKey, query);
      const places = searchRes.places || [];
      log.info(`  Found ${places.length} results`);

      for (const place of places) {
        if (!place.id || seenPlaceIds.has(place.id)) continue;
        seenPlaceIds.add(place.id);
        allFacilities.push(placeToFacility(place, serviceType, apiKey));
      }

      // Handle pagination
      let nextPageToken = searchRes.nextPageToken;
      let page = 1;
      while (nextPageToken && page < 3) {
        await sleep(2000);
        await limiter.acquire();
        page++;
        log.info(`  Page ${page}...`);

        try {
          const nextRes = await searchPlaces(apiKey, query, nextPageToken);
          const nextPlaces = nextRes.places || [];

          for (const place of nextPlaces) {
            if (!place.id || seenPlaceIds.has(place.id)) continue;
            seenPlaceIds.add(place.id);
            allFacilities.push(placeToFacility(place, serviceType, apiKey));
          }

          nextPageToken = nextRes.nextPageToken;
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
  import('dotenv').then(async (d) => {
    d.config();
    const r = await scrapeGoogleMaps();
    console.log(`\nDone: ${r.facilities.length} facilities, ${r.errors.length} errors`);
    process.exit(0);
  }).catch((err) => {
    console.error('Fatal:', err);
    process.exit(1);
  });
}
