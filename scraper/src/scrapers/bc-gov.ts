/**
 * Source 1: BC Government Official Websites
 *
 * Scrapes:
 * - BC Community Care Licensing facility search
 * - BC Seniors Advocate Directory
 * - BC Assisted Living Registry
 */
import * as cheerio from 'cheerio';
import { createLogger } from '../utils/logger.js';
import { safeFetch } from '../utils/fetch.js';
import { RateLimiter, sleep } from '../utils/rate-limiter.js';
import { saveRawJson } from '../utils/file-store.js';
import type { RawFacility, ScraperResult, ServiceType } from '../types/facility.js';

const log = createLogger('bc-gov');

// Rate limit: 1 request per 2 seconds to be respectful
const limiter = new RateLimiter(1, 0.5, 'bc-gov');

// ----- BC Community Care Licensing -----

const HCC_SEARCH_URL = 'https://www.health.gov.bc.ca/hcc/search.html';

/**
 * The BC HCC facility search is a server-side rendered form.
 * We search by health authority region for senior care types.
 */
async function scrapeHccSearch(): Promise<RawFacility[]> {
  const facilities: RawFacility[] = [];

  // The HCC search is form-based. We'll try to fetch the search page
  // and extract what data is available, then follow result links.
  const healthAuthorities = [
    'Fraser Health',
    'Vancouver Coastal Health',
    'Interior Health',
    'Island Health',
    'Northern Health',
  ];

  const facilityTypes = [
    { query: 'Long Term Care', serviceType: 'LONG_TERM_CARE' as ServiceType },
    { query: 'Assisted Living', serviceType: 'ASSISTED_LIVING' as ServiceType },
    { query: 'Adult Day', serviceType: 'ADULT_DAY_PROGRAM' as ServiceType },
  ];

  for (const ha of healthAuthorities) {
    for (const ft of facilityTypes) {
      await limiter.acquire();
      try {
        // The HCC search uses POST with form data
        const searchUrl = `https://www.healthspace.ca/Clients/BCCDC/BCCDC_Website.nsf/CCFL-Facilities?SearchView&Query=%5BFacilityType%5D%3D${encodeURIComponent(ft.query)}+AND+%5BHealthAuthority%5D%3D${encodeURIComponent(ha)}&SearchMax=500`;

        log.info(`Searching HCC: ${ha} — ${ft.query}`);
        const html = await safeFetch(searchUrl, { timeout: 30_000, retries: 2 });
        const $ = cheerio.load(html);

        // Parse facility entries from search results
        $('table tr').each((_, row) => {
          const cells = $(row).find('td');
          if (cells.length < 3) return;

          const name = $(cells[0]).text().trim();
          const address = $(cells[1]).text().trim();
          const city = $(cells[2]).text().trim();

          if (!name || name === 'Facility Name') return; // skip header

          const link = $(cells[0]).find('a').attr('href');

          facilities.push({
            name,
            address,
            city,
            region: ha,
            serviceType: ft.serviceType,
            licenceStatus: 'active', // if listed, assumed active
            website: link ? `https://www.healthspace.ca${link}` : undefined,
            source: 'bc_gov',
            rawData: { healthAuthority: ha, facilityType: ft.query, searchUrl },
          });
        });
      } catch (err) {
        log.error(`Failed HCC search for ${ha} / ${ft.query}: ${err}`);
      }
    }
  }

  return facilities;
}

// ----- BC Seniors Advocate Long-Term Care Directory -----

const SENIORS_ADVOCATE_URL = 'https://www.seniorsadvocatebc.ca/long-term-care-directory/';

async function scrapeSeniorsAdvocate(): Promise<RawFacility[]> {
  const facilities: RawFacility[] = [];

  try {
    await limiter.acquire();
    log.info('Scraping Seniors Advocate directory...');
    const html = await safeFetch(SENIORS_ADVOCATE_URL, { timeout: 30_000 });
    const $ = cheerio.load(html);

    // The directory may use a table or list format
    // Try multiple selectors for robustness
    $('table tbody tr, .facility-row, .directory-item, article.facility').each((_, el) => {
      const $el = $(el);
      const name = $el.find('td:first-child, .facility-name, h3, h4').first().text().trim();
      if (!name) return;

      const allText = $el.text();
      const address = $el.find('td:nth-child(2), .address').text().trim();
      const city = $el.find('td:nth-child(3), .city').text().trim();
      const phone = extractPhone(allText);
      const beds = extractNumber(allText, /(\d+)\s*(?:bed|funded)/i);

      facilities.push({
        name,
        address: address || undefined,
        city: city || undefined,
        region: inferRegion(city || address || allText),
        phone: phone || undefined,
        bedCount: beds || undefined,
        serviceType: 'LONG_TERM_CARE',
        source: 'bc_gov',
        rawData: { sourceUrl: SENIORS_ADVOCATE_URL, rawText: allText.slice(0, 500) },
      });
    });

    // Also try parsing any embedded JSON data (some gov sites use data tables)
    $('script').each((_, script) => {
      const content = $(script).html() || '';
      if (content.includes('facilit') || content.includes('data')) {
        try {
          const match = content.match(/var\s+\w+\s*=\s*(\[[\s\S]*?\]);/);
          if (match) {
            const data = JSON.parse(match[1]);
            if (Array.isArray(data)) {
              for (const item of data) {
                if (item.name || item.Name || item.facility_name) {
                  facilities.push({
                    name: item.name || item.Name || item.facility_name,
                    address: item.address || item.Address,
                    city: item.city || item.City,
                    phone: item.phone || item.Phone,
                    bedCount: item.beds || item.bed_count,
                    serviceType: 'LONG_TERM_CARE',
                    source: 'bc_gov',
                    rawData: item,
                  });
                }
              }
            }
          }
        } catch {
          // Script wasn't parseable JSON, skip
        }
      }
    });

    log.success(`Seniors Advocate: found ${facilities.length} facilities`);
  } catch (err) {
    log.error(`Failed to scrape Seniors Advocate: ${err}`);
  }

  return facilities;
}

// ----- BC Assisted Living Registry -----

const ASSISTED_LIVING_URL = 'https://www.health.gov.bc.ca/assisted-living/';

async function scrapeAssistedLivingRegistry(): Promise<RawFacility[]> {
  const facilities: RawFacility[] = [];

  try {
    await limiter.acquire();
    log.info('Scraping BC Assisted Living Registry...');
    const html = await safeFetch(ASSISTED_LIVING_URL, { timeout: 30_000 });
    const $ = cheerio.load(html);

    // Look for links to the actual registry/search
    const registryLinks: string[] = [];
    $('a').each((_, el) => {
      const href = $(el).attr('href') || '';
      if (href.includes('registrar') || href.includes('registry') || href.includes('search')) {
        registryLinks.push(href.startsWith('http') ? href : `https://www.health.gov.bc.ca${href}`);
      }
    });

    // Follow registry links
    for (const link of registryLinks.slice(0, 3)) {
      await limiter.acquire();
      try {
        const pageHtml = await safeFetch(link, { timeout: 30_000 });
        const $page = cheerio.load(pageHtml);

        $page('table tbody tr, .listing, .facility-entry').each((_, el) => {
          const $el = $page(el);
          const name = $el.find('td:first-child, .name').text().trim();
          if (!name || name.toLowerCase().includes('name')) return;

          const allText = $el.text();
          facilities.push({
            name,
            address: $el.find('td:nth-child(2), .address').text().trim() || undefined,
            city: $el.find('td:nth-child(3), .city').text().trim() || undefined,
            phone: extractPhone(allText) || undefined,
            serviceType: 'ASSISTED_LIVING',
            licenceStatus: 'registered',
            source: 'bc_gov',
            rawData: { sourceUrl: link, rawText: allText.slice(0, 500) },
          });
        });
      } catch (err) {
        log.warn(`Failed to follow registry link ${link}: ${err}`);
      }
    }

    log.success(`Assisted Living Registry: found ${facilities.length} facilities`);
  } catch (err) {
    log.error(`Failed to scrape Assisted Living Registry: ${err}`);
  }

  return facilities;
}

// ----- Helpers -----

function extractPhone(text: string): string | null {
  const match = text.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  return match ? match[0].trim() : null;
}

function extractNumber(text: string, pattern: RegExp): number | null {
  const match = text.match(pattern);
  return match ? parseInt(match[1], 10) : null;
}

function inferRegion(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes('vancouver') && !lower.includes('north vancouver')) return 'Vancouver';
  if (lower.includes('north vancouver') || lower.includes('west vancouver')) return 'North Vancouver';
  if (lower.includes('richmond')) return 'Richmond';
  if (lower.includes('burnaby')) return 'Burnaby';
  if (lower.includes('surrey') || lower.includes('white rock')) return 'Surrey';
  if (lower.includes('coquitlam') || lower.includes('port moody') || lower.includes('port coquitlam')) return 'Coquitlam';
  if (lower.includes('delta') || lower.includes('ladner') || lower.includes('tsawwassen')) return 'Delta';
  if (lower.includes('langley')) return 'Langley';
  if (lower.includes('abbotsford') || lower.includes('chilliwack') || lower.includes('mission')) return 'Fraser Valley';
  if (lower.includes('new westminster')) return 'New Westminster';
  if (lower.includes('maple ridge') || lower.includes('pitt meadows')) return 'Maple Ridge';
  return undefined;
}

// ----- Main Export -----

export async function scrapeBcGov(): Promise<ScraperResult> {
  const start = Date.now();
  const errors: string[] = [];
  const allFacilities: RawFacility[] = [];

  log.info('Starting BC Government scraper...');

  // Run all three scrapers
  try {
    const hcc = await scrapeHccSearch();
    allFacilities.push(...hcc);
    log.success(`HCC: ${hcc.length} facilities`);
  } catch (err) {
    const msg = `HCC scraper failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  try {
    const seniors = await scrapeSeniorsAdvocate();
    allFacilities.push(...seniors);
    log.success(`Seniors Advocate: ${seniors.length} facilities`);
  } catch (err) {
    const msg = `Seniors Advocate scraper failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  try {
    const assisted = await scrapeAssistedLivingRegistry();
    allFacilities.push(...assisted);
    log.success(`Assisted Living: ${assisted.length} facilities`);
  } catch (err) {
    const msg = `Assisted Living scraper failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  // Save raw backup
  await saveRawJson('bc-gov-raw.json', allFacilities);

  const duration = Date.now() - start;
  log.success(`BC Gov scraper complete: ${allFacilities.length} facilities in ${(duration / 1000).toFixed(1)}s`);

  return {
    source: 'bc_gov',
    facilities: allFacilities,
    errors,
    duration,
  };
}

// Allow standalone execution
if (process.argv[1]?.endsWith('bc-gov.ts')) {
  scrapeBcGov()
    .then((r) => {
      console.log(`\nDone: ${r.facilities.length} facilities, ${r.errors.length} errors`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
