/**
 * Source 6: Regulatory & Inspection Data
 *
 * Scrapes BC Community Care Licensing inspection reports.
 * This is a major trust signal — violation and complaint data.
 */
import * as cheerio from 'cheerio';
import { createLogger } from '../utils/logger.js';
import { safeFetch } from '../utils/fetch.js';
import { RateLimiter } from '../utils/rate-limiter.js';
import { saveRawJson } from '../utils/file-store.js';

const log = createLogger('regulatory');

const limiter = new RateLimiter(1, 0.33, 'regulatory');

// ----- Types -----

export interface InspectionRecord {
  facilityName: string;
  facilityAddress?: string;
  lastInspectionDate?: string;
  violationCount: number;
  violations?: string[];
  complaintCount: number;
  complaints?: string[];
  complianceStatus: 'compliant' | 'non_compliant' | 'under_review' | 'unknown';
  sourceUrl?: string;
  rawData?: Record<string, unknown>;
}

// ----- BC HealthSpace (Community Care Licensing) -----

const HEALTHSPACE_BASE = 'https://www.healthspace.ca';

async function scrapeHealthSpace(): Promise<InspectionRecord[]> {
  const records: InspectionRecord[] = [];

  // Search for residential care facilities in each health authority
  const healthAuthorities = [
    { code: 'FHACCFL', name: 'Fraser Health' },
    { code: 'VCHACCFL', name: 'Vancouver Coastal Health' },
    { code: 'IHACCFL', name: 'Interior Health' },
  ];

  const facilityTypes = ['Long+Term+Care', 'Assisted+Living'];

  for (const ha of healthAuthorities) {
    for (const ft of facilityTypes) {
      await limiter.acquire();
      const searchUrl = `${HEALTHSPACE_BASE}/Clients/BCCDC/BCCDC_Website.nsf/CCFL-Facilities?SearchView&Query=%5BFacilityType%5D%3D${ft}+AND+%5BHealthAuthority%5D%3D${encodeURIComponent(ha.name)}&SearchMax=200`;

      try {
        log.info(`HealthSpace: ${ha.name} — ${ft.replace(/\+/g, ' ')}`);
        const html = await safeFetch(searchUrl, { timeout: 30_000, retries: 2 });
        const $ = cheerio.load(html);

        const facilityLinks: { name: string; href: string; address?: string }[] = [];

        // Extract facility links from search results
        $('table tr').each((_, row) => {
          const cells = $(row).find('td');
          if (cells.length < 2) return;

          const nameCell = $(cells[0]);
          const name = nameCell.text().trim();
          const href = nameCell.find('a').attr('href');

          if (!name || !href || name === 'Facility Name') return;

          facilityLinks.push({
            name,
            href: href.startsWith('http') ? href : `${HEALTHSPACE_BASE}${href}`,
            address: $(cells[1])?.text().trim(),
          });
        });

        log.info(`  Found ${facilityLinks.length} facilities, fetching inspection data...`);

        // Follow each facility link to get inspection details
        for (const link of facilityLinks) {
          await limiter.acquire();
          try {
            const facilityHtml = await safeFetch(link.href, { timeout: 15_000, retries: 1 });
            const $f = cheerio.load(facilityHtml);

            const pageText = $f('body').text();

            // Extract inspection info
            const inspectionDate = extractDate(pageText);
            const violations = extractViolations($f);
            const complaints = extractComplaints($f);

            let complianceStatus: InspectionRecord['complianceStatus'] = 'unknown';
            if (pageText.toLowerCase().includes('in compliance') || pageText.toLowerCase().includes('compliant')) {
              complianceStatus = 'compliant';
            } else if (pageText.toLowerCase().includes('non-compliance') || pageText.toLowerCase().includes('not in compliance')) {
              complianceStatus = 'non_compliant';
            } else if (pageText.toLowerCase().includes('under review') || pageText.toLowerCase().includes('pending')) {
              complianceStatus = 'under_review';
            }

            records.push({
              facilityName: link.name,
              facilityAddress: link.address,
              lastInspectionDate: inspectionDate || undefined,
              violationCount: violations.length,
              violations: violations.length > 0 ? violations : undefined,
              complaintCount: complaints.length,
              complaints: complaints.length > 0 ? complaints : undefined,
              complianceStatus,
              sourceUrl: link.href,
              rawData: {
                healthAuthority: ha.name,
                facilityType: ft.replace(/\+/g, ' '),
              },
            });
          } catch (err) {
            log.warn(`Failed to fetch inspection for ${link.name}: ${err}`);
            records.push({
              facilityName: link.name,
              facilityAddress: link.address,
              violationCount: 0,
              complaintCount: 0,
              complianceStatus: 'unknown',
              sourceUrl: link.href,
            });
          }
        }
      } catch (err) {
        log.error(`HealthSpace search failed for ${ha.name}/${ft}: ${err}`);
      }
    }
  }

  return records;
}

// ----- BC Gov Inspection Reports -----

async function scrapeBcGovInspections(): Promise<InspectionRecord[]> {
  const records: InspectionRecord[] = [];

  try {
    await limiter.acquire();
    log.info('Scraping BC Gov inspection data...');
    const url = 'https://www.health.gov.bc.ca/hcc/';
    const html = await safeFetch(url, { timeout: 30_000 });
    const $ = cheerio.load(html);

    // Find inspection report links
    const inspectionLinks: string[] = [];
    $('a').each((_, el) => {
      const href = $(el).attr('href') || '';
      const text = $(el).text().toLowerCase();
      if (text.includes('inspection') || text.includes('report') || text.includes('compliance')) {
        const fullUrl = href.startsWith('http') ? href : `https://www.health.gov.bc.ca${href}`;
        inspectionLinks.push(fullUrl);
      }
    });

    for (const link of inspectionLinks.slice(0, 10)) {
      await limiter.acquire();
      try {
        const pageHtml = await safeFetch(link, { timeout: 15_000, retries: 1 });
        const $page = cheerio.load(pageHtml);

        // Try to extract tabular inspection data
        $page('table tbody tr').each((_, row) => {
          const cells = $page(row).find('td');
          if (cells.length < 3) return;

          const name = $page(cells[0]).text().trim();
          if (!name) return;

          records.push({
            facilityName: name,
            lastInspectionDate: extractDate($page(cells[1]).text()) || undefined,
            violationCount: parseInt($page(cells[2]).text()) || 0,
            complaintCount: parseInt($page(cells[3])?.text()) || 0,
            complianceStatus: 'unknown',
            sourceUrl: link,
          });
        });
      } catch (err) {
        log.warn(`Failed to follow inspection link ${link}: ${err}`);
      }
    }
  } catch (err) {
    log.error(`BC Gov inspection scrape failed: ${err}`);
  }

  return records;
}

// ----- Helpers -----

function extractDate(text: string): string | null {
  // Match common date formats
  const patterns = [
    /(\d{4}-\d{2}-\d{2})/, // 2024-01-15
    /(\w+ \d{1,2},?\s*\d{4})/, // January 15, 2024
    /(\d{1,2}\/\d{1,2}\/\d{4})/, // 01/15/2024
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function extractViolations($: cheerio.CheerioAPI): string[] {
  const violations: string[] = [];

  // Look for violation sections
  $('*').each((_, el) => {
    const text = $(el).text().trim();
    if (text.toLowerCase().includes('violation') || text.toLowerCase().includes('non-compliance')) {
      const items = $(el).find('li, p').toArray();
      for (const item of items) {
        const itemText = $(item).text().trim();
        if (itemText && itemText.length > 10 && itemText.length < 500) {
          violations.push(itemText);
        }
      }
    }
  });

  // Deduplicate
  return [...new Set(violations)].slice(0, 20);
}

function extractComplaints($: cheerio.CheerioAPI): string[] {
  const complaints: string[] = [];

  $('*').each((_, el) => {
    const text = $(el).text().trim();
    if (text.toLowerCase().includes('complaint') || text.toLowerCase().includes('concern')) {
      const items = $(el).find('li, p').toArray();
      for (const item of items) {
        const itemText = $(item).text().trim();
        if (itemText && itemText.length > 10 && itemText.length < 500) {
          complaints.push(itemText);
        }
      }
    }
  });

  return [...new Set(complaints)].slice(0, 20);
}

// ----- Main Export -----

export interface RegulatoryResult {
  records: InspectionRecord[];
  errors: string[];
  duration: number;
}

export async function scrapeRegulatory(): Promise<RegulatoryResult> {
  const start = Date.now();
  const errors: string[] = [];
  const allRecords: InspectionRecord[] = [];

  log.info('Starting regulatory data scraping...');

  // 1. HealthSpace (primary source)
  try {
    const hsRecords = await scrapeHealthSpace();
    allRecords.push(...hsRecords);
    log.success(`HealthSpace: ${hsRecords.length} records`);
  } catch (err) {
    const msg = `HealthSpace failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  // 2. BC Gov inspection reports
  try {
    const govRecords = await scrapeBcGovInspections();
    allRecords.push(...govRecords);
    log.success(`BC Gov inspections: ${govRecords.length} records`);
  } catch (err) {
    const msg = `BC Gov inspections failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  await saveRawJson('regulatory-raw.json', allRecords);

  const duration = Date.now() - start;
  log.success(`Regulatory scraping complete: ${allRecords.length} records in ${(duration / 1000).toFixed(1)}s`);

  return { records: allRecords, errors, duration };
}

// Standalone execution
if (process.argv[1]?.endsWith('regulatory.ts')) {
  scrapeRegulatory()
    .then((r) => {
      console.log(`\nDone: ${r.records.length} records, ${r.errors.length} errors`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
