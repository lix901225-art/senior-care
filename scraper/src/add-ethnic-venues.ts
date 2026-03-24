/**
 * Script 2: Multi-ethnic venue search using Google Places API searchText.
 * Finds venues for underrepresented communities (Punjabi, Filipino, Korean, etc.)
 */
import { config } from 'dotenv';
config();

import { PrismaClient, Region } from '@prisma/client';
import { createLogger } from './utils/logger.js';
import { sleep } from './utils/rate-limiter.js';

const prisma = new PrismaClient();
const log = createLogger('ethnic-venues');

const API_KEY = process.env.GOOGLE_MAPS_API_KEY!;
const BASE = 'https://places.googleapis.com/v1';

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.accessibilityOptions',
].join(',');

interface SearchEntry {
  query: string;
  languageTags: string[];
}

const SEARCHES: SearchEntry[] = [
  // Punjabi/Sikh (Surrey, Delta, Langley focus)
  { query: "gurdwara Surrey BC", languageTags: ["en", "pa"] },
  { query: "gurdwara Delta BC", languageTags: ["en", "pa"] },
  { query: "gurdwara Langley BC", languageTags: ["en", "pa"] },
  { query: "Punjabi community centre Surrey BC", languageTags: ["en", "pa"] },
  { query: "South Asian seniors Surrey BC", languageTags: ["en", "pa"] },
  { query: "PICS Progressive Intercultural Community Services Surrey", languageTags: ["en", "pa"] },

  // Filipino
  { query: "Filipino community centre Vancouver BC", languageTags: ["en", "tl"] },
  { query: "Filipino association Metro Vancouver BC", languageTags: ["en", "tl"] },
  { query: "Philippine community centre BC", languageTags: ["en", "tl"] },

  // Korean
  { query: "Korean community centre Burnaby BC", languageTags: ["en", "ko"] },
  { query: "Korean senior centre Coquitlam BC", languageTags: ["en", "ko"] },
  { query: "Korean church senior program Vancouver BC", languageTags: ["en", "ko"] },

  // Vietnamese
  { query: "Vietnamese community centre Vancouver BC", languageTags: ["en", "vi"] },
  { query: "Vietnamese seniors association BC", languageTags: ["en", "vi"] },

  // Persian/Iranian
  { query: "Iranian community centre North Vancouver BC", languageTags: ["en", "fa"] },
  { query: "Persian cultural centre Vancouver BC", languageTags: ["en", "fa"] },

  // Japanese
  { query: "Japanese community centre Vancouver BC", languageTags: ["en", "ja"] },
  { query: "Nikkei centre Burnaby BC", languageTags: ["en", "ja"] },

  // Buddhist temples
  { query: "Buddhist temple Vancouver BC", languageTags: ["en", "zh"] },
  { query: "Buddhist temple Richmond BC", languageTags: ["en", "zh"] },
  { query: "Buddhist temple Burnaby BC", languageTags: ["en", "zh"] },

  // Chinese (supplementary)
  { query: "Chinese benevolent association Vancouver BC", languageTags: ["en", "zh"] },
  { query: "Chinese cultural centre Vancouver BC", languageTags: ["en", "zh"] },
  { query: "Chinese seniors association Richmond BC", languageTags: ["en", "zh"] },

  // Seniors-specific
  { query: "55+ centre Vancouver BC", languageTags: ["en"] },
  { query: "older adults centre Burnaby BC", languageTags: ["en"] },
  { query: "seniors activity centre Surrey BC", languageTags: ["en"] },
  { query: "seniors recreation centre Langley BC", languageTags: ["en"] },
  { query: "seniors wellness centre Coquitlam BC", languageTags: ["en"] },
];

function inferRegionFromAddress(address: string): Region {
  const lower = address.toLowerCase();
  if (lower.includes('north vancouver')) return 'NORTH_VANCOUVER';
  if (lower.includes('west vancouver')) return 'WEST_VANCOUVER';
  if (lower.includes('new westminster')) return 'NEW_WESTMINSTER';
  if (lower.includes('vancouver')) return 'VANCOUVER';
  if (lower.includes('richmond')) return 'RICHMOND';
  if (lower.includes('burnaby')) return 'BURNABY';
  if (lower.includes('surrey') || lower.includes('white rock')) return 'SURREY';
  if (lower.includes('coquitlam') || lower.includes('port coquitlam') || lower.includes('port moody')) return 'COQUITLAM';
  if (lower.includes('delta') || lower.includes('tsawwassen') || lower.includes('ladner')) return 'DELTA';
  if (lower.includes('langley')) return 'LANGLEY';
  if (lower.includes('maple ridge') || lower.includes('pitt meadows')) return 'OTHER';
  return 'OTHER';
}

function detectLanguages(name: string, defaultLangs: string[]): string[] {
  const langs = new Set(defaultLangs);
  const lower = name.toLowerCase();

  if (lower.includes('chinese') || lower.includes('中') || lower.includes('success') || lower.includes('华')) langs.add('zh');
  if (lower.includes('gurdwara') || lower.includes('sikh') || lower.includes('punjab')) langs.add('pa');
  if (lower.includes('filipino') || lower.includes('philippine')) langs.add('tl');
  if (lower.includes('korean')) langs.add('ko');
  if (lower.includes('vietnam') || lower.includes('viet')) langs.add('vi');
  if (lower.includes('iranian') || lower.includes('persian')) langs.add('fa');
  if (lower.includes('japanese') || lower.includes('nikkei')) langs.add('ja');
  if (lower.includes('buddhist') || lower.includes('佛')) langs.add('zh');

  langs.add('en');
  return Array.from(langs);
}

async function searchPlaces(query: string) {
  const body = {
    textQuery: query,
    locationBias: {
      circle: { center: { latitude: 49.2827, longitude: -123.1207 }, radius: 50000 },
    },
    maxResultCount: 20,
  };

  const res = await fetch(`${BASE}/places:searchText`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

async function main() {
  // Load existing googlePlaceIds
  const existingIds = new Set(
    (await prisma.activityVenue.findMany({ select: { googlePlaceId: true } }))
      .map(v => v.googlePlaceId)
      .filter(Boolean),
  );
  log.info(`Existing venues with Google Place IDs: ${existingIds.size}`);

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
        const region = inferRegionFromAddress(address);
        const name = place.displayName?.text || 'Unknown';
        const languages = detectLanguages(name, search.languageTags);
        const accessible = place.accessibilityOptions?.wheelchairAccessibleEntrance ?? false;

        try {
          await prisma.activityVenue.create({
            data: {
              name,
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
          log.success(`Created: ${name} [${languages.join(', ')}]`);
        } catch (err: any) {
          if (err.code === 'P2002') {
            skipped++;
          } else {
            log.warn(`Failed to create "${name}": ${err.message}`);
          }
        }
      }

      log.info(`  → ${places.length} results, ${created} total new so far`);
    } catch (err) {
      log.error(`  Failed: ${err}`);
    }
  }

  log.success(`Done! Created ${created} new venues, skipped ${skipped} duplicates`);

  // Print summary
  const total = await prisma.activityVenue.count();
  console.log(`\nTotal venues now: ${total}`);

  await prisma.$disconnect();
}

main().catch((err) => { console.error('Fatal:', err); process.exit(1); });
