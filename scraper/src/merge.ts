/**
 * Deduplication & Merging Logic
 *
 * After all sources are scraped:
 * 1. Match facilities by name similarity (>85%) + address proximity
 * 2. Merge into single master record
 * 3. Priority: BC Gov > Google Maps > Website > Reviews
 * 4. Calculate completeness score
 */
import * as stringSimilarity from 'string-similarity';
import { createLogger } from './utils/logger.js';
import { saveRawJson, loadRawJson } from './utils/file-store.js';
import type { RawFacility, WebsiteExtraction, ReviewSummary } from './types/facility.js';
import type { InspectionRecord } from './scrapers/regulatory.js';
import type { ChineseMention } from './scrapers/chinese-platforms.js';
import type { StaffSignal } from './scrapers/linkedin.js';

const log = createLogger('merge');

// ----- Types -----

export interface MergedFacility {
  name: string;
  address?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  phone?: string;
  email?: string;
  website?: string;

  licenceNumber?: string;
  licenceStatus?: string;
  serviceType?: string;
  bedCount?: number;

  googlePlaceId?: string;
  googleMapsUrl?: string;
  googleRating?: number;
  googleReviewCount?: number;
  googleReviewSummary?: ReviewSummary;
  googlePhotos?: string[];
  openingHours?: string[];

  chineseServices: boolean;
  mandarinSpeaking: boolean;
  cantoneseSpeaking: boolean;
  chineseMeals: boolean;
  xiaohongshuRecommended: boolean;
  xiaohongshuSentiment?: string;

  priceRangeMin?: number;
  priceRangeMax?: number;

  lastInspectionDate?: string;
  violationCount: number;
  complaintCount: number;
  complianceStatus: string;

  facebookFollowers?: number;
  linkedinEmployeeCount?: number;
  hasOpenPositions: boolean;

  servicesOffered?: string[];
  staffQualifications?: string;
  admissionRequirements?: string;
  waitlistInfo?: string;
  uniqueSellingPoints?: string[];

  yelpRating?: number;
  yelpReviewCount?: number;
  yelpPriceRange?: string;

  source: string;
  completenessScore: number;
  sources: string[];
  rawData: Record<string, unknown>;
}

// ----- Deduplication -----

interface FacilityGroup {
  key: string;
  facilities: RawFacility[];
}

function normalise(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function areSameFacility(a: RawFacility, b: RawFacility): boolean {
  const nameA = normalise(a.name);
  const nameB = normalise(b.name);

  // Name similarity check (>85%)
  const nameSimilarity = stringSimilarity.compareTwoStrings(nameA, nameB);
  if (nameSimilarity > 0.85) return true;

  // If one name contains the other
  if (nameA.includes(nameB) || nameB.includes(nameA)) return true;

  // Address proximity (if both have addresses)
  if (a.address && b.address) {
    const addrA = normalise(a.address);
    const addrB = normalise(b.address);
    const addrSimilarity = stringSimilarity.compareTwoStrings(addrA, addrB);
    if (addrSimilarity > 0.8 && nameSimilarity > 0.5) return true;
  }

  // Same Google Place ID
  if (a.googlePlaceId && b.googlePlaceId && a.googlePlaceId === b.googlePlaceId) return true;

  // Same licence number
  if (a.licenceNumber && b.licenceNumber && a.licenceNumber === b.licenceNumber) return true;

  return false;
}

function groupFacilities(facilities: RawFacility[]): FacilityGroup[] {
  const groups: FacilityGroup[] = [];
  const assigned = new Set<number>();

  for (let i = 0; i < facilities.length; i++) {
    if (assigned.has(i)) continue;

    const group: FacilityGroup = {
      key: facilities[i].googlePlaceId || normalise(facilities[i].name),
      facilities: [facilities[i]],
    };
    assigned.add(i);

    for (let j = i + 1; j < facilities.length; j++) {
      if (assigned.has(j)) continue;
      if (areSameFacility(facilities[i], facilities[j])) {
        group.facilities.push(facilities[j]);
        assigned.add(j);
      }
    }

    groups.push(group);
  }

  return groups;
}

// ----- Merging -----

// Priority: bc_gov > google_maps > website > reviews
function sourcePriority(source: string): number {
  if (source === 'bc_gov') return 4;
  if (source === 'google_maps') return 3;
  if (source === 'website') return 2;
  return 1;
}

function mergeGroup(group: FacilityGroup): MergedFacility {
  // Sort by source priority (highest first)
  const sorted = [...group.facilities].sort(
    (a, b) => sourcePriority(b.source) - sourcePriority(a.source),
  );

  const sources = [...new Set(sorted.map((f) => f.source))];
  const source = sources.length > 1 ? (sources.length === sorted.length ? 'all_sources' : 'both') : sources[0];

  // Merge: take first non-empty value by priority
  const pick = <T>(getter: (f: RawFacility) => T | undefined | null): T | undefined => {
    for (const f of sorted) {
      const val = getter(f);
      if (val !== undefined && val !== null && val !== '') return val;
    }
    return undefined;
  };

  const merged: MergedFacility = {
    name: pick((f) => f.name) || group.facilities[0].name,
    address: pick((f) => f.address),
    city: pick((f) => f.city),
    region: pick((f) => f.region),
    postalCode: pick((f) => f.postalCode),
    latitude: pick((f) => f.latitude),
    longitude: pick((f) => f.longitude),
    phone: pick((f) => f.phone),
    email: pick((f) => f.email),
    website: pick((f) => f.website),
    licenceNumber: pick((f) => f.licenceNumber),
    licenceStatus: pick((f) => f.licenceStatus),
    serviceType: pick((f) => f.serviceType),
    bedCount: pick((f) => f.bedCount),
    googlePlaceId: pick((f) => f.googlePlaceId),
    googleMapsUrl: pick((f) => f.googleMapsUrl),
    googleRating: pick((f) => f.googleRating),
    googleReviewCount: pick((f) => f.googleReviewCount),
    googlePhotos: pick((f) => f.googlePhotos),
    openingHours: pick((f) => f.openingHours),
    priceRangeMin: pick((f) => f.priceRangeMin),
    priceRangeMax: pick((f) => f.priceRangeMax),
    chineseServices: sorted.some((f) => f.chineseServices),
    mandarinSpeaking: sorted.some((f) => f.mandarinSpeaking),
    cantoneseSpeaking: sorted.some((f) => f.cantoneseSpeaking),
    chineseMeals: sorted.some((f) => f.chineseMeals),
    xiaohongshuRecommended: false,
    violationCount: 0,
    complaintCount: 0,
    complianceStatus: 'unknown',
    hasOpenPositions: false,
    source,
    completenessScore: 0,
    sources,
    rawData: {},
  };

  return merged;
}

// ----- Enrichment -----

function enrichWithWebsite(
  facility: MergedFacility,
  extractions: Record<string, WebsiteExtraction>,
): void {
  const key = facility.googlePlaceId || normalise(facility.name);
  const extraction = extractions[key];
  if (!extraction) return;

  if (extraction.servicesOffered?.length) facility.servicesOffered = extraction.servicesOffered;
  if (extraction.priceMin) facility.priceRangeMin = facility.priceRangeMin || extraction.priceMin;
  if (extraction.priceMax) facility.priceRangeMax = facility.priceRangeMax || extraction.priceMax;
  if (extraction.chineseServices) facility.chineseServices = true;
  if (extraction.chineseMeals) facility.chineseMeals = true;
  if (extraction.waitlistInfo) facility.waitlistInfo = extraction.waitlistInfo;
  if (extraction.uniqueSellingPoints?.length) facility.uniqueSellingPoints = extraction.uniqueSellingPoints;
  if (extraction.staffQualifications) facility.staffQualifications = extraction.staffQualifications;
  if (extraction.admissionRequirements) facility.admissionRequirements = extraction.admissionRequirements;

  // Check language signals
  if (extraction.languagesSpoken) {
    const langs = extraction.languagesSpoken.map((l) => l.toLowerCase());
    if (langs.some((l) => l.includes('mandarin') || l.includes('chinese'))) {
      facility.mandarinSpeaking = true;
      facility.chineseServices = true;
    }
    if (langs.some((l) => l.includes('cantonese'))) {
      facility.cantoneseSpeaking = true;
      facility.chineseServices = true;
    }
  }

  // Emails
  if (extraction.contactEmails?.length && !facility.email) {
    facility.email = extraction.contactEmails[0];
  }
}

function enrichWithReviews(
  facility: MergedFacility,
  summaries: Record<string, ReviewSummary>,
): void {
  const key = facility.googlePlaceId || normalise(facility.name);
  const summary = summaries[key];
  if (summary) {
    facility.googleReviewSummary = summary;
  }
}

function enrichWithRegulatory(
  facility: MergedFacility,
  records: InspectionRecord[],
): void {
  // Find matching inspection record
  const normName = normalise(facility.name);
  const match = records.find((r) => {
    const similarity = stringSimilarity.compareTwoStrings(normalise(r.facilityName), normName);
    return similarity > 0.8;
  });

  if (match) {
    facility.lastInspectionDate = match.lastInspectionDate;
    facility.violationCount = match.violationCount;
    facility.complaintCount = match.complaintCount;
    facility.complianceStatus = match.complianceStatus;
  }
}

function enrichWithChinese(
  facility: MergedFacility,
  mentions: ChineseMention[],
): void {
  const normName = normalise(facility.name);
  const matching = mentions.filter((m) => {
    if (!m.facilityName) return false;
    return stringSimilarity.compareTwoStrings(normalise(m.facilityName), normName) > 0.7;
  });

  if (matching.length > 0) {
    const xhsMentions = matching.filter((m) => m.platform === 'xiaohongshu');
    if (xhsMentions.length > 0) {
      facility.xiaohongshuRecommended = xhsMentions.some((m) => m.sentiment === 'positive');
      const sentiments = xhsMentions.map((m) => m.sentiment);
      const posCount = sentiments.filter((s) => s === 'positive').length;
      const negCount = sentiments.filter((s) => s === 'negative').length;
      facility.xiaohongshuSentiment = posCount > negCount ? 'positive' : negCount > posCount ? 'negative' : 'neutral';
    }

    if (matching.some((m) => m.mentionsChineseServices)) {
      facility.chineseServices = true;
    }
  }
}

function enrichWithLinkedIn(
  facility: MergedFacility,
  signals: StaffSignal[],
): void {
  const normName = normalise(facility.name);
  const match = signals.find((s) => {
    return stringSimilarity.compareTwoStrings(normalise(s.facilityName), normName) > 0.7;
  });

  if (match) {
    facility.linkedinEmployeeCount = match.linkedinEmployeeCount;
    facility.hasOpenPositions = match.hasOpenPositions;
    if (match.languageSignals.includes('Mandarin')) facility.mandarinSpeaking = true;
    if (match.languageSignals.includes('Cantonese')) facility.cantoneseSpeaking = true;
  }
}

// ----- Completeness Score -----

function calculateCompleteness(f: MergedFacility): number {
  let score = 0;
  const checks = [
    [f.name, 5],
    [f.address, 5],
    [f.city, 3],
    [f.region, 3],
    [f.phone, 5],
    [f.email, 5],
    [f.website, 5],
    [f.licenceNumber, 8],
    [f.serviceType, 5],
    [f.bedCount, 3],
    [f.googlePlaceId, 3],
    [f.googleRating, 5],
    [f.googleReviewCount, 3],
    [f.latitude, 2],
    [f.longitude, 2],
    [f.priceRangeMin || f.priceRangeMax, 5],
    [f.lastInspectionDate, 5],
    [f.complianceStatus !== 'unknown', 5],
    [f.servicesOffered?.length, 5],
    [f.chineseServices, 3],
    [f.googleReviewSummary, 5],
    [f.uniqueSellingPoints?.length, 3],
    [f.linkedinEmployeeCount, 2],
    [f.sources.length > 1, 5],
  ] as const;

  for (const [value, points] of checks) {
    if (value) score += points;
  }

  return Math.min(100, score);
}

// ----- Main Export -----

export interface MergeInput {
  bcGovFacilities: RawFacility[];
  googleMapsFacilities: RawFacility[];
  websiteExtractions: Record<string, WebsiteExtraction>;
  reviewSummaries: Record<string, ReviewSummary>;
  regulatoryRecords: InspectionRecord[];
  chineseMentions: ChineseMention[];
  staffSignals: StaffSignal[];
}

export interface MergeResult {
  facilities: MergedFacility[];
  stats: {
    totalRaw: number;
    totalMerged: number;
    duplicatesRemoved: number;
    bySource: Record<string, number>;
  };
}

export async function mergeFacilities(input: MergeInput): Promise<MergeResult> {
  log.info('Starting deduplication and merge...');

  // Combine all raw facilities
  const allRaw = [...input.bcGovFacilities, ...input.googleMapsFacilities];
  log.info(`Total raw facilities: ${allRaw.length}`);

  // Group duplicates
  const groups = groupFacilities(allRaw);
  log.info(`Grouped into ${groups.length} unique facilities (${allRaw.length - groups.length} duplicates removed)`);

  // Merge each group
  const merged = groups.map(mergeGroup);

  // Enrich with additional data
  log.info('Enriching with website extractions...');
  for (const f of merged) {
    enrichWithWebsite(f, input.websiteExtractions);
  }

  log.info('Enriching with review summaries...');
  for (const f of merged) {
    enrichWithReviews(f, input.reviewSummaries);
  }

  log.info('Enriching with regulatory data...');
  for (const f of merged) {
    enrichWithRegulatory(f, input.regulatoryRecords);
  }

  log.info('Enriching with Chinese platform mentions...');
  for (const f of merged) {
    enrichWithChinese(f, input.chineseMentions);
  }

  log.info('Enriching with LinkedIn/staff signals...');
  for (const f of merged) {
    enrichWithLinkedIn(f, input.staffSignals);
  }

  // Calculate completeness scores
  for (const f of merged) {
    f.completenessScore = calculateCompleteness(f);
  }

  // Sort by completeness
  merged.sort((a, b) => b.completenessScore - a.completenessScore);

  // Calculate stats
  const bySource: Record<string, number> = {};
  for (const f of merged) {
    bySource[f.source] = (bySource[f.source] || 0) + 1;
  }

  const result: MergeResult = {
    facilities: merged,
    stats: {
      totalRaw: allRaw.length,
      totalMerged: merged.length,
      duplicatesRemoved: allRaw.length - merged.length,
      bySource,
    },
  };

  await saveRawJson('merged-facilities.json', merged);
  log.success(`Merge complete: ${merged.length} facilities`);

  return result;
}

// Standalone execution
if (process.argv[1]?.endsWith('merge.ts')) {
  // Load from saved files and merge
  Promise.all([
    loadRawJson<RawFacility[]>('bc-gov-raw.json'),
    loadRawJson<RawFacility[]>('google-maps-raw.json'),
    loadRawJson<Record<string, WebsiteExtraction>>('website-extractions.json'),
    loadRawJson<Record<string, ReviewSummary>>('review-summaries.json'),
    loadRawJson<InspectionRecord[]>('regulatory-raw.json'),
    loadRawJson<ChineseMention[]>('chinese-platforms-raw.json'),
    loadRawJson<StaffSignal[]>('linkedin-raw.json'),
  ])
    .then(([bcGov, google, web, reviews, reg, chinese, linkedin]) =>
      mergeFacilities({
        bcGovFacilities: bcGov || [],
        googleMapsFacilities: google || [],
        websiteExtractions: web || {},
        reviewSummaries: reviews || {},
        regulatoryRecords: reg || [],
        chineseMentions: chinese || [],
        staffSignals: linkedin || [],
      }),
    )
    .then((r) => {
      console.log(`\nMerged: ${r.facilities.length} facilities`);
      console.log('By source:', r.stats.bySource);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
