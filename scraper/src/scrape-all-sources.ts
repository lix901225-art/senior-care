/**
 * CareGo — Scrape All Real Activity Sources
 *
 * Orchestrates all scrapers in sequence:
 * 1. Vancouver Parks Board (recreg.vancouver.ca + WebTrac)
 * 2. VPL + Metro Libraries (BiblioCommons JSON API)
 * 3. City of Vancouver Events (vancouver.ca + RSS)
 * 4. Burnaby Recreation (webreg.burnaby.ca + burnaby.ca)
 * 5. Richmond Recreation (richmond.ca + ActiveNet)
 * 6. Eventbrite Vancouver Senior Events
 *
 * Usage:
 *   npx tsx src/scrape-all-sources.ts
 *   npx tsx src/scrape-all-sources.ts --source vpl
 *   npx tsx src/scrape-all-sources.ts --source eventbrite
 *
 * If a scraper fails or is blocked (403/429), it logs the error and continues.
 */

import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { scrapeVancouverParksBoard } from './scrapers/vancouver-parks-board.js';
import { scrapeVPLEvents } from './scrapers/vpl-events.js';
import { scrapeCityOfVancouverEvents } from './scrapers/city-of-vancouver-events.js';
import { scrapeBurnabyRecreation } from './scrapers/burnaby-recreation.js';
import { scrapeRichmondRecreation } from './scrapers/richmond-recreation.js';
import { scrapeEventbriteVancouver } from './scrapers/eventbrite-vancouver.js';
import type { ScraperStats } from './scrapers/activity-helpers.js';

const prisma = new PrismaClient();

const C = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
  bold: '\x1b[1m',
  grey: '\x1b[90m',
};

function log(msg: string, colour: string = C.cyan) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`${C.grey}${ts}${C.reset} ${colour}${msg}${C.reset}`);
}

function printBanner() {
  console.log('');
  console.log(`${C.bold}${C.cyan}╔══════════════════════════════════════════════════════════╗${C.reset}`);
  console.log(`${C.bold}${C.cyan}║   CareGo — Real Activity Data Scraper (Greater Vancouver) ║${C.reset}`);
  console.log(`${C.bold}${C.cyan}╚══════════════════════════════════════════════════════════╝${C.reset}`);
  console.log('');
}

function printSummaryTable(results: Array<{ stats: ScraperStats; duration: number; error?: string }>) {
  console.log('');
  console.log(`${C.bold}${C.magenta}═══════════════════════════════════════════════════════════${C.reset}`);
  console.log(`${C.bold}${C.magenta}  FINAL SUMMARY${C.reset}`);
  console.log(`${C.bold}${C.magenta}═══════════════════════════════════════════════════════════${C.reset}`);
  console.log('');

  const header = `  ${'Source'.padEnd(30)} ${'Created'.padStart(8)} ${'Updated'.padStart(8)} ${'Errors'.padStart(7)} ${'Time'.padStart(7)}`;
  console.log(`${C.grey}${header}${C.reset}`);
  console.log(`${C.grey}  ${'─'.repeat(68)}${C.reset}`);

  let totalCreated = 0, totalUpdated = 0, totalErrors = 0;

  for (const r of results) {
    const { stats, duration, error } = r;
    totalCreated += stats.created;
    totalUpdated += stats.updated;
    totalErrors += stats.errors;

    const statusColour = error ? C.red : stats.created + stats.updated > 0 ? C.green : C.yellow;
    const statusStr = error ? ' [FAILED]' : '';
    const row = `  ${(stats.source + statusStr).padEnd(30)} ${String(stats.created).padStart(8)} ${String(stats.updated).padStart(8)} ${String(stats.errors).padStart(7)} ${String(Math.round(duration / 1000) + 's').padStart(7)}`;
    console.log(`${statusColour}${row}${C.reset}`);
  }

  console.log(`${C.grey}  ${'─'.repeat(68)}${C.reset}`);
  const total = `  ${'TOTAL'.padEnd(30)} ${String(totalCreated).padStart(8)} ${String(totalUpdated).padStart(8)} ${String(totalErrors).padStart(7)}`;
  console.log(`${C.bold}${total}${C.reset}`);
  console.log('');
}

async function printDatabaseStats() {
  const [totalActivities, totalVenues, activeActivities, activitiesBySrc] = await Promise.all([
    prisma.activity.count(),
    prisma.activityVenue.count(),
    prisma.activity.count({ where: { isActive: true, isAppropriateForSeniors: true } }),
    prisma.activity.groupBy({ by: ['source'], _count: true }),
  ]);

  console.log(`${C.cyan}  Database status after scraping:${C.reset}`);
  console.log(`    Total activities:  ${totalActivities}`);
  console.log(`    Active & senior:   ${activeActivities}`);
  console.log(`    Total venues:      ${totalVenues}`);
  console.log('');
  console.log(`${C.cyan}  Activities by source:${C.reset}`);
  for (const s of activitiesBySrc.sort((a, b) => b._count - a._count)) {
    console.log(`    ${String(s.source || 'null').padEnd(25)} ${s._count}`);
  }
  console.log('');
}

// ─── Scraper registry ─────────────────────────────────────────────────────

interface ScraperEntry {
  key: string;
  label: string;
  fn: () => Promise<ScraperStats>;
}

const ALL_SCRAPERS: ScraperEntry[] = [
  {
    key: 'vpb',
    label: 'Vancouver Parks Board',
    fn: scrapeVancouverParksBoard,
  },
  {
    key: 'vpl',
    label: 'Metro Vancouver Libraries',
    fn: scrapeVPLEvents,
  },
  {
    key: 'cov',
    label: 'City of Vancouver Events',
    fn: scrapeCityOfVancouverEvents,
  },
  {
    key: 'burnaby',
    label: 'Burnaby Recreation',
    fn: scrapeBurnabyRecreation,
  },
  {
    key: 'richmond',
    label: 'Richmond Recreation',
    fn: scrapeRichmondRecreation,
  },
  {
    key: 'eventbrite',
    label: 'Eventbrite Vancouver',
    fn: scrapeEventbriteVancouver,
  },
];

// ─── Main ─────────────────────────────────────────────────────────────────

async function main() {
  printBanner();

  // Parse --source argument for selective running
  const args = process.argv.slice(2);
  const sourceArg = args.includes('--source') ? args[args.indexOf('--source') + 1] : null;
  const dryRun = args.includes('--dry-run');

  const scrapers = sourceArg
    ? ALL_SCRAPERS.filter(s => s.key === sourceArg || s.label.toLowerCase().includes(sourceArg.toLowerCase()))
    : ALL_SCRAPERS;

  if (scrapers.length === 0) {
    console.error(`${C.red}No scraper found for: ${sourceArg}${C.reset}`);
    console.log(`Available: ${ALL_SCRAPERS.map(s => s.key).join(', ')}`);
    process.exit(1);
  }

  if (sourceArg) {
    log(`Running selected scraper: ${scrapers.map(s => s.label).join(', ')}`, C.yellow);
  } else {
    log(`Running all ${scrapers.length} scrapers`, C.cyan);
  }

  if (dryRun) {
    log('DRY RUN mode — no database writes', C.yellow);
  }

  // Print current DB state before
  const beforeCount = await prisma.activity.count({ where: { isActive: true } });
  log(`Activities before: ${beforeCount}`, C.grey);
  console.log('');

  const results: Array<{ stats: ScraperStats; duration: number; error?: string }> = [];
  const startTime = Date.now();

  for (const scraper of scrapers) {
    log(`━━━ Starting: ${scraper.label} ━━━`, C.magenta);
    const t0 = Date.now();

    try {
      const stats = await scraper.fn();
      const duration = Date.now() - t0;
      results.push({ stats, duration });
      log(`Finished: ${scraper.label} — +${stats.created} new, ↻${stats.updated} updated (${Math.round(duration / 1000)}s)`, C.green);
    } catch (err) {
      const duration = Date.now() - t0;
      const msg = err instanceof Error ? err.message : String(err);
      log(`FAILED: ${scraper.label} — ${msg}`, C.red);
      results.push({
        stats: { source: scraper.label, saved: 0, created: 0, updated: 0, skipped: 0, errors: 1 },
        duration,
        error: msg,
      });
    }

    // Pause between scrapers to be polite
    if (scrapers.indexOf(scraper) < scrapers.length - 1) {
      log('Pausing 5 seconds before next scraper...', C.grey);
      await new Promise(r => setTimeout(r, 5000));
    }
  }

  const totalDuration = Date.now() - startTime;

  // Print summary
  printSummaryTable(results);

  log(`Total time: ${Math.round(totalDuration / 1000)}s`, C.grey);
  console.log('');

  // Print DB stats after
  await printDatabaseStats();

  // Final status
  const totalNew = results.reduce((sum, r) => sum + r.stats.created, 0);
  const totalFailed = results.filter(r => r.error).length;

  if (totalNew > 0) {
    log(`✅ Scraped ${totalNew} new activities! Run batch-translate.ts to add Chinese translations.`, C.green);
  } else {
    log('ℹ️  No new activities found. Sites may be rate-limited or blocking.', C.yellow);
    log('   Try again later, or check individual scrapers with --source flag.', C.yellow);
  }

  if (totalFailed > 0) {
    log(`⚠️  ${totalFailed} scraper(s) failed — check logs above for details.`, C.yellow);
  }

  console.log('');
  console.log(`${C.grey}Hint: Run translations: npx tsx src/batch-translate.ts${C.reset}`);
  console.log(`${C.grey}Hint: Check DB: npx prisma studio${C.reset}`);
  console.log('');
}

main()
  .catch(err => {
    console.error(`${C.red}Fatal error:${C.reset}`, err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
