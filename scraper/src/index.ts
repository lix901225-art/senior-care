/**
 * SeniorCareFinderBC — Main Pipeline Orchestrator
 *
 * Runs all scrapers in order, merges results, generates report.
 * Each source runs independently so partial results are saved.
 */
import { config } from 'dotenv';
config();

import { createLogger } from './utils/logger.js';
import { saveRawJson } from './utils/file-store.js';
import { scrapeBcGov } from './scrapers/bc-gov.js';
import { scrapeGoogleMaps } from './scrapers/google-maps.js';
import { scrapeWebsites } from './scrapers/website-scraper.js';
import { mineReviews } from './scrapers/review-mining.js';
import { scrapeChinesePlatforms } from './scrapers/chinese-platforms.js';
import { scrapeRegulatory } from './scrapers/regulatory.js';
import { scrapeLinkedIn } from './scrapers/linkedin.js';
import { mergeFacilities } from './merge.js';
import { generateReport } from './report.js';
import type { RawFacility } from './types/facility.js';
import type { WebsiteExtraction, ReviewSummary } from './types/facility.js';
import type { InspectionRecord } from './scrapers/regulatory.js';
import type { ChineseMention } from './scrapers/chinese-platforms.js';
import type { StaffSignal } from './scrapers/linkedin.js';

const log = createLogger('pipeline');

async function main() {
  const pipelineStart = Date.now();
  log.info('=== SeniorCareFinderBC Scraper Pipeline ===');
  log.info(`Started at: ${new Date().toISOString()}`);

  const allFacilities: RawFacility[] = [];
  const pipelineErrors: string[] = [];

  // ----- Step 1: BC Gov Scraper -----
  log.info('\n=== STEP 1/8: BC Government Websites ===');
  let bcGovFacilities: RawFacility[] = [];
  try {
    const bcGovResult = await scrapeBcGov();
    bcGovFacilities = bcGovResult.facilities;
    allFacilities.push(...bcGovFacilities);
    pipelineErrors.push(...bcGovResult.errors);
    log.success(`Step 1 complete: ${bcGovResult.facilities.length} facilities`);
  } catch (err) {
    const msg = `Step 1 (BC Gov) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 2: Google Maps Scraper -----
  log.info('\n=== STEP 2/8: Google Maps Places API ===');
  let googleFacilities: RawFacility[] = [];
  try {
    const googleResult = await scrapeGoogleMaps();
    googleFacilities = googleResult.facilities;
    allFacilities.push(...googleFacilities);
    pipelineErrors.push(...googleResult.errors);
    log.success(`Step 2 complete: ${googleResult.facilities.length} facilities`);
  } catch (err) {
    const msg = `Step 2 (Google Maps) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 3: Website Scraper (Claude AI) -----
  log.info('\n=== STEP 3/8: Individual Facility Websites ===');
  let websiteExtractions: Record<string, WebsiteExtraction> = {};
  try {
    const websiteResult = await scrapeWebsites({ facilities: allFacilities });
    websiteExtractions = Object.fromEntries(websiteResult.extractions);
    pipelineErrors.push(...websiteResult.errors);
    log.success(`Step 3 complete: ${websiteResult.extractions.size} extractions`);
  } catch (err) {
    const msg = `Step 3 (Websites) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 4: Review Mining -----
  log.info('\n=== STEP 4/8: Review Mining ===');
  let reviewSummaries: Record<string, ReviewSummary> = {};
  try {
    const reviewResult = await mineReviews({ facilities: allFacilities });
    reviewSummaries = Object.fromEntries(reviewResult.reviewSummaries);
    pipelineErrors.push(...reviewResult.errors);
    log.success(`Step 4 complete: ${reviewResult.reviewSummaries.size} summaries, ${reviewResult.yelpResults.length} yelp`);
  } catch (err) {
    const msg = `Step 4 (Reviews) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 5: Chinese Platforms -----
  log.info('\n=== STEP 5/8: Chinese Community Platforms ===');
  let chineseMentions: ChineseMention[] = [];
  try {
    const chineseResult = await scrapeChinesePlatforms();
    chineseMentions = chineseResult.mentions;
    pipelineErrors.push(...chineseResult.errors);
    log.success(`Step 5 complete: ${chineseResult.mentions.length} mentions`);
  } catch (err) {
    const msg = `Step 5 (Chinese Platforms) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 6: Regulatory Data -----
  log.info('\n=== STEP 6/8: Regulatory & Inspection Data ===');
  let regulatoryRecords: InspectionRecord[] = [];
  try {
    const regulatoryResult = await scrapeRegulatory();
    regulatoryRecords = regulatoryResult.records;
    pipelineErrors.push(...regulatoryResult.errors);
    log.success(`Step 6 complete: ${regulatoryResult.records.length} records`);
  } catch (err) {
    const msg = `Step 6 (Regulatory) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 7: LinkedIn & Staff Signals -----
  log.info('\n=== STEP 7/8: LinkedIn & Staff Signals ===');
  let staffSignals: StaffSignal[] = [];
  try {
    const facilityNames = allFacilities.map((f) => f.name);
    const uniqueNames = [...new Set(facilityNames)];
    const linkedinResult = await scrapeLinkedIn(uniqueNames);
    staffSignals = linkedinResult.signals;
    pipelineErrors.push(...linkedinResult.errors);
    log.success(`Step 7 complete: ${linkedinResult.signals.length} signals`);
  } catch (err) {
    const msg = `Step 7 (LinkedIn) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
  }

  // ----- Step 8: Deduplication & Merge -----
  log.info('\n=== STEP 8/8: Deduplication & Merge ===');
  let mergedFacilities: import('./merge.js').MergedFacility[] = [];
  try {
    const mergeResult = await mergeFacilities({
      bcGovFacilities,
      googleMapsFacilities: googleFacilities,
      websiteExtractions,
      reviewSummaries,
      regulatoryRecords,
      chineseMentions,
      staffSignals,
    });
    mergedFacilities = mergeResult.facilities;
    log.success(`Step 8 complete: ${mergeResult.facilities.length} merged (${mergeResult.stats.duplicatesRemoved} dups removed)`);
  } catch (err) {
    const msg = `Step 8 (Merge) fatal error: ${err}`;
    pipelineErrors.push(msg);
    log.error(msg);
    mergedFacilities = [];
  }

  // ----- Generate Report -----
  log.info('\n=== GENERATING REPORT ===');
  const report = generateReport(mergedFacilities);
  console.log('\n' + report);

  // Save report to file
  const { writeFile } = await import('node:fs/promises');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const reportPath = join(__dirname, '../output/report.txt');
  await writeFile(reportPath, report, 'utf-8');
  log.success(`Report saved to ${reportPath}`);

  // Save pipeline summary
  const pipelineDuration = Date.now() - pipelineStart;
  await saveRawJson('pipeline-summary.json', {
    startedAt: new Date(pipelineStart).toISOString(),
    completedAt: new Date().toISOString(),
    durationMs: pipelineDuration,
    durationHuman: `${Math.round(pipelineDuration / 1000)}s`,
    totalFacilities: mergedFacilities.length,
    totalErrors: pipelineErrors.length,
    errors: pipelineErrors,
  });

  log.info(`\n=== Pipeline complete in ${Math.round(pipelineDuration / 1000)}s ===`);
  log.info(`Total facilities: ${mergedFacilities.length}`);
  log.info(`Total errors: ${pipelineErrors.length}`);

  if (pipelineErrors.length > 0) {
    log.warn('Errors encountered (pipeline continued):');
    for (const err of pipelineErrors.slice(0, 10)) {
      log.warn(`  - ${err}`);
    }
    if (pipelineErrors.length > 10) {
      log.warn(`  ... and ${pipelineErrors.length - 10} more`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    log.error(`Pipeline fatal error: ${err}`);
    process.exit(1);
  });
