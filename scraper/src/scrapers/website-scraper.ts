/**
 * Source 3: Individual Facility Websites
 *
 * For every facility with a known website URL:
 * - Scrape homepage and key pages
 * - Use DeepSeek API to extract structured data
 */
import OpenAI from 'openai';
import * as cheerio from 'cheerio';
import { createLogger } from '../utils/logger.js';
import { safeFetch } from '../utils/fetch.js';
import { RateLimiter } from '../utils/rate-limiter.js';
import { saveRawJson, loadRawJson } from '../utils/file-store.js';
import type { RawFacility, WebsiteExtraction } from '../types/facility.js';

const log = createLogger('website-scraper');

// Be respectful: 1 request per 3 seconds for websites, slower for AI API
const webLimiter = new RateLimiter(1, 0.33, 'web');
const aiLimiter = new RateLimiter(1, 0.5, 'deepseek-api');

const EXTRACTION_PROMPT = `Extract the following from this senior care facility website content. Return ONLY valid JSON, no markdown.

1. services_offered: list of services (e.g., ["assisted living", "memory care", "respite care"])
2. price_range: string like "$4,000-$6,000/month" or null
3. price_min: number (monthly, CAD) or null
4. price_max: number (monthly, CAD) or null
5. languages_spoken: list of languages mentioned (e.g., ["English", "Mandarin", "Cantonese"])
6. chinese_services: boolean - are Chinese/Mandarin/Cantonese services explicitly mentioned?
7. chinese_meals: boolean - are Chinese food/meals offered?
8. waitlist_info: string describing waitlist if mentioned, or null
9. contact_emails: list of email addresses found
10. unique_selling_points: list of 3-5 key differentiators
11. staff_qualifications: summary of staff credentials if mentioned
12. admission_requirements: summary of admission process if mentioned

Website content:
`;

function getAiClient(): OpenAI | null {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const baseURL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
  if (!apiKey) return null;
  return new OpenAI({ apiKey, baseURL });
}

/**
 * Strip HTML to readable text, keeping essential structure.
 */
function htmlToText(html: string): string {
  const $ = cheerio.load(html);
  $('script, style, nav, footer, header, .nav, .footer, .header, .menu, .cookie').remove();

  const mainContent = $('main, article, .content, .main, #content, #main').text();
  const bodyText = mainContent || $('body').text();

  return bodyText
    .replace(/\s+/g, ' ')
    .replace(/\n\s*\n/g, '\n')
    .trim()
    .slice(0, 8000);
}

/**
 * Find key pages to scrape from a website.
 */
function findKeyPages(html: string, baseUrl: string): string[] {
  const $ = cheerio.load(html);
  const pages: string[] = [];
  const base = new URL(baseUrl);

  $('a').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;

    const text = $(el).text().toLowerCase();
    const isKeyPage =
      text.includes('about') ||
      text.includes('service') ||
      text.includes('care') ||
      text.includes('pricing') ||
      text.includes('rates') ||
      text.includes('contact') ||
      text.includes('admission') ||
      text.includes('language') ||
      text.includes('culture');

    if (isKeyPage) {
      try {
        const url = new URL(href, baseUrl);
        if (url.hostname === base.hostname && !pages.includes(url.toString())) {
          pages.push(url.toString());
        }
      } catch {
        // Invalid URL, skip
      }
    }
  });

  return pages.slice(0, 5);
}

/**
 * Extract data from a website using DeepSeek.
 */
async function extractWithAi(
  client: OpenAI,
  websiteText: string,
  facilityName: string,
): Promise<WebsiteExtraction | null> {
  await aiLimiter.acquire();

  try {
    const response = await client.chat.completions.create({
      model: 'deepseek-chat',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: EXTRACTION_PROMPT + websiteText,
        },
      ],
    });

    const text = response.choices[0]?.message?.content?.trim() || '';

    // Parse JSON from response (handle potential markdown wrapping)
    const jsonStr = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const data = JSON.parse(jsonStr);

    return {
      servicesOffered: data.services_offered || [],
      priceRange: data.price_range || undefined,
      priceMin: data.price_min || undefined,
      priceMax: data.price_max || undefined,
      languagesSpoken: data.languages_spoken || [],
      chineseServices: data.chinese_services || false,
      chineseMeals: data.chinese_meals || false,
      waitlistInfo: data.waitlist_info || undefined,
      contactEmails: data.contact_emails || [],
      uniqueSellingPoints: data.unique_selling_points || [],
      staffQualifications: data.staff_qualifications || undefined,
      admissionRequirements: data.admission_requirements || undefined,
    };
  } catch (err) {
    log.error(`DeepSeek extraction failed for ${facilityName}: ${err}`);
    return null;
  }
}

export interface WebsiteScraperInput {
  facilities: RawFacility[];
}

export interface WebsiteScraperResult {
  extractions: Map<string, WebsiteExtraction>;
  errors: string[];
  duration: number;
}

export async function scrapeWebsites(input: WebsiteScraperInput): Promise<WebsiteScraperResult> {
  const start = Date.now();
  const errors: string[] = [];
  const extractions = new Map<string, WebsiteExtraction>();

  const ai = getAiClient();
  if (!ai) {
    log.warn('DEEPSEEK_API_KEY not set — skipping website extraction');
    return { extractions, errors: ['DeepSeek API key not configured'], duration: 0 };
  }

  const withWebsites = input.facilities.filter((f) => f.website);
  log.info(`Scraping ${withWebsites.length} facility websites...`);

  // Check for cached results
  const cached = await loadRawJson<Record<string, WebsiteExtraction>>('website-extractions.json');
  if (cached) {
    for (const [key, val] of Object.entries(cached)) {
      extractions.set(key, val);
    }
    log.info(`Loaded ${extractions.size} cached extractions`);
  }

  for (const facility of withWebsites) {
    const key = facility.googlePlaceId || facility.name;
    if (extractions.has(key)) {
      log.info(`Skipping ${facility.name} (cached)`);
      continue;
    }

    log.info(`Scraping website: ${facility.name} — ${facility.website}`);

    try {
      await webLimiter.acquire();
      const html = await safeFetch(facility.website!, { timeout: 15_000, retries: 1 });
      let combinedText = htmlToText(html);

      const subPages = findKeyPages(html, facility.website!);
      for (const pageUrl of subPages.slice(0, 3)) {
        await webLimiter.acquire();
        try {
          const pageHtml = await safeFetch(pageUrl, { timeout: 10_000, retries: 0 });
          combinedText += '\n\n---\n\n' + htmlToText(pageHtml);
        } catch {
          // Sub-page failed, not critical
        }
      }

      combinedText = combinedText.slice(0, 12000);

      const extraction = await extractWithAi(ai, combinedText, facility.name);
      if (extraction) {
        extractions.set(key, extraction);
        log.success(`Extracted data for ${facility.name}`);
      }
    } catch (err) {
      const msg = `Website scrape failed for ${facility.name}: ${err}`;
      errors.push(msg);
      log.warn(msg);
    }
  }

  const extractionObj: Record<string, WebsiteExtraction> = {};
  for (const [key, val] of extractions) {
    extractionObj[key] = val;
  }
  await saveRawJson('website-extractions.json', extractionObj);

  const duration = Date.now() - start;
  log.success(`Website scraper complete: ${extractions.size} extractions in ${(duration / 1000).toFixed(1)}s`);

  return { extractions, errors, duration };
}

// Standalone execution
if (process.argv[1]?.endsWith('website-scraper.ts')) {
  import('dotenv').then((d) => d.config());
  const testFacilities: RawFacility[] = [];
  scrapeWebsites({ facilities: testFacilities })
    .then((r) => {
      console.log(`\nDone: ${r.extractions.size} extractions, ${r.errors.length} errors`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
