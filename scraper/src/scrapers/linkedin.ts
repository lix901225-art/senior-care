/**
 * Source 7: LinkedIn & Staff Signals
 *
 * Searches LinkedIn for facility staff data via Google.
 * Direct LinkedIn scraping is not feasible, so we use Google search.
 */
import * as cheerio from 'cheerio';
import { createLogger } from '../utils/logger.js';
import { safeFetch } from '../utils/fetch.js';
import { RateLimiter } from '../utils/rate-limiter.js';
import { saveRawJson } from '../utils/file-store.js';

const log = createLogger('linkedin');

const limiter = new RateLimiter(1, 0.2, 'linkedin');

// ----- Types -----

export interface StaffSignal {
  facilityName: string;
  linkedinEmployeeCount?: number;
  hasOpenPositions: boolean;
  languageSignals: string[];
  leadershipNames?: string[];
  jobPostings?: string[];
  rawData?: Record<string, unknown>;
}

// ----- Google Search for LinkedIn Data -----

async function searchLinkedInViaGoogle(facilityName: string): Promise<StaffSignal> {
  const signal: StaffSignal = {
    facilityName,
    hasOpenPositions: false,
    languageSignals: [],
  };

  // Search for company LinkedIn page
  await limiter.acquire();
  try {
    const companyQuery = `site:linkedin.com/company "${facilityName}" BC`;
    const html = await safeFetch(
      `https://www.google.com/search?q=${encodeURIComponent(companyQuery)}`,
      { timeout: 10_000, retries: 0 },
    );
    const $ = cheerio.load(html);

    $('div.g, .tF2Cxc').each((_, el) => {
      const snippet = $(el).find('.VwiC3b, .IsZvec').text();

      // Extract employee count
      const empMatch = snippet.match(/(\d+)\s*(?:employees|staff|workers)/i);
      if (empMatch) {
        signal.linkedinEmployeeCount = parseInt(empMatch[1]);
      }

      // Check for language mentions
      if (snippet.toLowerCase().includes('mandarin') || snippet.toLowerCase().includes('chinese')) {
        signal.languageSignals.push('Mandarin');
      }
      if (snippet.toLowerCase().includes('cantonese')) {
        signal.languageSignals.push('Cantonese');
      }
      if (snippet.toLowerCase().includes('punjabi')) {
        signal.languageSignals.push('Punjabi');
      }
    });
  } catch {
    // Google might block, expected
  }

  // Search for job postings (signals turnover/growth)
  await limiter.acquire();
  try {
    const jobQuery = `site:linkedin.com/jobs "${facilityName}" BC`;
    const html = await safeFetch(
      `https://www.google.com/search?q=${encodeURIComponent(jobQuery)}`,
      { timeout: 10_000, retries: 0 },
    );
    const $ = cheerio.load(html);

    const jobPostings: string[] = [];
    $('div.g h3, .tF2Cxc h3').each((_, el) => {
      const title = $(el).text().trim();
      if (title && title.length > 5) {
        jobPostings.push(title);
      }
    });

    if (jobPostings.length > 0) {
      signal.hasOpenPositions = true;
      signal.jobPostings = jobPostings.slice(0, 5);
    }
  } catch {
    // Expected to sometimes fail
  }

  // Search for leadership/management
  await limiter.acquire();
  try {
    const leaderQuery = `site:linkedin.com/in "${facilityName}" director OR manager OR administrator BC`;
    const html = await safeFetch(
      `https://www.google.com/search?q=${encodeURIComponent(leaderQuery)}`,
      { timeout: 10_000, retries: 0 },
    );
    const $ = cheerio.load(html);

    const leaders: string[] = [];
    $('div.g h3, .tF2Cxc h3').each((_, el) => {
      const title = $(el).text().trim();
      // LinkedIn profile titles usually have "Name - Title - Company"
      if (title.includes('-') || title.includes('|')) {
        leaders.push(title);
      }
    });

    if (leaders.length > 0) {
      signal.leadershipNames = leaders.slice(0, 5);
    }
  } catch {
    // Expected
  }

  return signal;
}

// ----- Indeed Job Search (additional signal) -----

async function searchIndeedJobs(facilityName: string): Promise<{ hasJobs: boolean; jobCount: number }> {
  await limiter.acquire();
  try {
    const query = encodeURIComponent(`"${facilityName}" senior care`);
    const url = `https://ca.indeed.com/jobs?q=${query}&l=Vancouver%2C+BC`;
    const html = await safeFetch(url, { timeout: 10_000, retries: 0 });
    const $ = cheerio.load(html);

    const countText = $('#searchCountPages, .jobsearch-JobCountAndSortPane-jobCount').text();
    const countMatch = countText.match(/(\d+)/);
    const count = countMatch ? parseInt(countMatch[1]) : 0;

    return { hasJobs: count > 0, jobCount: count };
  } catch {
    return { hasJobs: false, jobCount: 0 };
  }
}

// ----- Main Export -----

export interface LinkedInResult {
  signals: StaffSignal[];
  errors: string[];
  duration: number;
}

export async function scrapeLinkedIn(facilityNames: string[]): Promise<LinkedInResult> {
  const start = Date.now();
  const errors: string[] = [];
  const signals: StaffSignal[] = [];

  log.info(`Searching LinkedIn/jobs for ${facilityNames.length} facilities...`);

  // Limit to 30 facilities to avoid excessive Google searches
  const namesToSearch = facilityNames.slice(0, 30);

  for (const name of namesToSearch) {
    try {
      log.info(`LinkedIn search: ${name}`);
      const signal = await searchLinkedInViaGoogle(name);

      // Also check Indeed for job postings
      const indeedResult = await searchIndeedJobs(name);
      if (indeedResult.hasJobs) {
        signal.hasOpenPositions = true;
        signal.rawData = { ...signal.rawData, indeedJobCount: indeedResult.jobCount };
      }

      signals.push(signal);
    } catch (err) {
      errors.push(`LinkedIn search failed for ${name}: ${err}`);
    }
  }

  await saveRawJson('linkedin-raw.json', signals);

  const duration = Date.now() - start;
  log.success(`LinkedIn scraping complete: ${signals.length} signals in ${(duration / 1000).toFixed(1)}s`);

  return { signals, errors, duration };
}

// Standalone execution
if (process.argv[1]?.endsWith('linkedin.ts')) {
  scrapeLinkedIn(['Sunrise Senior Living', 'Amica Senior Lifestyles'])
    .then((r) => {
      console.log(`\nDone: ${r.signals.length} signals, ${r.errors.length} errors`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
