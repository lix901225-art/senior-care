/**
 * Cron job: refresh activity data weekly.
 * Detects cancelled activities, updates lastVerifiedAt.
 * Run with: npx tsx src/cron-refresh.ts
 * Schedule: crontab -e → 0 8 * * 1 cd ~/apps/senior-care/scraper && npx tsx src/cron-refresh.ts >> logs/cron.log 2>&1
 */
import { config } from 'dotenv';
config();

import { PrismaClient } from '@prisma/client';
import { createLogger } from './utils/logger.js';

const prisma = new PrismaClient();
const log = createLogger('cron-refresh');

async function main() {
  const startTime = Date.now();
  log.info('=== BrightCare Weekly Data Refresh ===');
  log.info(`Started at: ${new Date().toISOString()}`);

  const stats = {
    activitiesBefore: 0,
    activitiesAfter: 0,
    newActivities: 0,
    cancelledActivities: 0,
    updatedActivities: 0,
    errors: [] as string[],
  };

  // 1. Count current active activities
  stats.activitiesBefore = await prisma.activity.count({ where: { isActive: true } });
  log.info(`Active activities before: ${stats.activitiesBefore}`);

  // 2. Deactivate past one-off events
  const now = new Date();
  const pastEvents = await prisma.activity.updateMany({
    where: {
      isActive: true,
      isRecurring: false,
      startTime: { lt: now },
    },
    data: { isActive: false },
  });
  stats.cancelledActivities += pastEvents.count;
  log.info(`Deactivated ${pastEvents.count} past one-off events`);

  // 3. Flag activities with high report counts
  const flagged = await prisma.activity.updateMany({
    where: {
      reportCount: { gte: 3 },
      isActive: true,
    },
    data: { isActive: false, cancelReasonZh: '多次被用户举报，待核实' },
  });
  if (flagged.count > 0) {
    stats.cancelledActivities += flagged.count;
    log.info(`Flagged ${flagged.count} activities with 3+ reports`);
  }

  // 4. Run scrapers to get fresh data
  log.info('Running activity scrapers...');
  try {
    // Dynamic import to run scrapers
    const { execSync } = await import('node:child_process');
    const scraperDir = process.cwd();

    // Run main scraper
    try {
      execSync('npx tsx src/scrape-activities.ts', {
        cwd: scraperDir,
        timeout: 300000,
        stdio: 'pipe',
      });
      log.info('Main scraper completed');
    } catch (err: any) {
      stats.errors.push(`Main scraper failed: ${err.message}`);
      log.error(`Main scraper failed: ${err.message}`);
    }

    // Run municipal scraper
    try {
      execSync('npx tsx src/scrape-municipal.ts', {
        cwd: scraperDir,
        timeout: 600000,
        stdio: 'pipe',
      });
      log.info('Municipal scraper completed');
    } catch (err: any) {
      stats.errors.push(`Municipal scraper failed: ${err.message}`);
      log.error(`Municipal scraper failed: ${err.message}`);
    }

    // Run batch translate for new activities
    try {
      execSync('npx tsx src/batch-translate.ts', {
        cwd: scraperDir,
        timeout: 120000,
        stdio: 'pipe',
      });
      log.info('Batch translate completed');
    } catch (err: any) {
      stats.errors.push(`Batch translate failed: ${err.message}`);
      log.error(`Batch translate failed: ${err.message}`);
    }
  } catch (err: any) {
    stats.errors.push(`Scraper execution failed: ${err.message}`);
    log.error(`Scraper execution failed: ${err.message}`);
  }

  // 5. Update lastVerifiedAt for all active activities
  await prisma.activity.updateMany({
    where: { isActive: true },
    data: { lastVerifiedAt: new Date() },
  });
  log.info('Updated lastVerifiedAt for all active activities');

  // 6. Run category fix
  try {
    const { execSync } = await import('node:child_process');
    execSync('npx tsx src/fix-categories.ts', {
      cwd: process.cwd(),
      timeout: 30000,
      stdio: 'pipe',
    });
    log.info('Category fix completed');
  } catch { /* non-critical */ }

  // 7. Count results
  stats.activitiesAfter = await prisma.activity.count({ where: { isActive: true } });
  stats.newActivities = Math.max(0, stats.activitiesAfter - stats.activitiesBefore + stats.cancelledActivities);
  stats.updatedActivities = stats.activitiesAfter;

  // 8. Print summary
  const duration = Math.round((Date.now() - startTime) / 1000);
  log.info('');
  log.info('=== Refresh Summary ===');
  log.info(`Duration: ${duration}s`);
  log.info(`Before: ${stats.activitiesBefore} active activities`);
  log.info(`After: ${stats.activitiesAfter} active activities`);
  log.info(`New: ${stats.newActivities}`);
  log.info(`Cancelled/expired: ${stats.cancelledActivities}`);
  log.info(`Errors: ${stats.errors.length}`);
  if (stats.errors.length > 0) {
    for (const err of stats.errors) {
      log.error(`  - ${err}`);
    }
  }
  log.info('======================');

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Cron refresh fatal error:', err);
  process.exit(1);
});
