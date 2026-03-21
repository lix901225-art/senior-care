/**
 * Source 4: Review Mining
 *
 * - Google Reviews (via Places API — already captured in google-maps scraper)
 * - Yelp (web scraping)
 * - Facebook (page search)
 *
 * Summarises reviews using DeepSeek API.
 */
import OpenAI from 'openai';
import * as cheerio from 'cheerio';
import { createLogger } from '../utils/logger.js';
import { safeFetch } from '../utils/fetch.js';
import { RateLimiter } from '../utils/rate-limiter.js';
import { saveRawJson, loadRawJson } from '../utils/file-store.js';
import type { RawFacility, ReviewSummary } from '../types/facility.js';

const log = createLogger('review-mining');

const webLimiter = new RateLimiter(1, 0.25, 'yelp');
const aiLimiter = new RateLimiter(1, 0.5, 'deepseek-review');

// ----- Google Review Summarisation -----

const REVIEW_SUMMARY_PROMPT = `Analyze these reviews for a senior care facility and return ONLY valid JSON:

{
  "praised": ["top 3 praised aspects"],
  "complained": ["top 3 complained aspects"],
  "sentiment_score": 0.7,  // -1 to 1 scale
  "cultural_mentions": ["any mentions of language/cultural services"]
}

Reviews:
`;

async function summariseGoogleReviews(
  client: OpenAI,
  reviews: { text: string; rating: number; author: string }[],
  facilityName: string,
): Promise<ReviewSummary | null> {
  if (!reviews.length) return null;

  await aiLimiter.acquire();
  try {
    const reviewText = reviews
      .map((r) => `[${r.rating}/5 by ${r.author}]: ${r.text}`)
      .join('\n\n');

    const response = await client.chat.completions.create({
      model: 'deepseek-chat',
      max_tokens: 512,
      messages: [{ role: 'user', content: REVIEW_SUMMARY_PROMPT + reviewText }],
    });

    const text = response.choices[0]?.message?.content?.trim() || '';
    const jsonStr = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const data = JSON.parse(jsonStr);

    return {
      praised: data.praised || [],
      complained: data.complained || [],
      sentimentScore: data.sentiment_score ?? 0,
      culturalMentions: data.cultural_mentions || [],
    };
  } catch (err) {
    log.error(`DeepSeek review summary failed for ${facilityName}: ${err}`);
    return null;
  }
}

// ----- Yelp Scraping -----

interface YelpResult {
  name: string;
  rating?: number;
  reviewCount?: number;
  priceRange?: string;
  categories?: string[];
  address?: string;
  phone?: string;
}

async function scrapeYelp(): Promise<YelpResult[]> {
  const results: YelpResult[] = [];
  const queries = [
    'senior+care+Vancouver+BC',
    'assisted+living+Vancouver+BC',
    'retirement+homes+Vancouver+BC',
    'senior+care+Richmond+BC',
    'assisted+living+Surrey+BC',
  ];

  for (const query of queries) {
    await webLimiter.acquire();
    const url = `https://www.yelp.ca/search?find_desc=${query}&find_loc=Vancouver%2C+BC`;

    try {
      log.info(`Yelp search: ${query}`);
      const html = await safeFetch(url, { timeout: 15_000, retries: 1 });
      const $ = cheerio.load(html);

      // Yelp search results parsing
      $('[data-testid="serp-ia-card"], .container__09f24__mpR8_, .businessName__09f24__EYSZE').each((_, el) => {
        const $el = $(el);
        const parent = $el.closest('[class*="container"]').length ? $el.closest('[class*="container"]') : $el.parent().parent();

        const name = $el.find('a[href*="/biz/"], h3, .businessName__09f24__EYSZE a').first().text().trim();
        if (!name) return;

        const ratingText = parent.find('[aria-label*="star rating"], [class*="rating"]').attr('aria-label') || '';
        const ratingMatch = ratingText.match(/([\d.]+)\s*star/);
        const rating = ratingMatch ? parseFloat(ratingMatch[1]) : undefined;

        const reviewText = parent.find('[class*="reviewCount"], .reviewCount').text();
        const reviewMatch = reviewText.match(/(\d+)/);
        const reviewCount = reviewMatch ? parseInt(reviewMatch[1]) : undefined;

        const priceRange = parent.find('[class*="priceRange"]').text().trim() || undefined;
        const address = parent.find('[class*="secondaryAttributes"], address').text().trim() || undefined;

        results.push({ name, rating, reviewCount, priceRange, address });
      });

      // Alternative: try parsing embedded JSON
      $('script[type="application/ld+json"]').each((_, script) => {
        try {
          const data = JSON.parse($(script).html() || '');
          if (data['@type'] === 'LocalBusiness' || data['@type']?.includes('LocalBusiness')) {
            results.push({
              name: data.name,
              rating: data.aggregateRating?.ratingValue,
              reviewCount: data.aggregateRating?.reviewCount,
              address: data.address?.streetAddress,
              phone: data.telephone,
            });
          }
        } catch {
          // Not valid JSON-LD, skip
        }
      });

      log.success(`Yelp: found ${results.length} results for "${query}"`);
    } catch (err) {
      log.warn(`Yelp scrape failed for "${query}": ${err}`);
    }
  }

  return results;
}

// ----- Facebook Page Search -----

interface FacebookResult {
  name: string;
  followers?: number;
  responseRate?: string;
  lastPost?: string;
}

async function scrapeFacebook(facilityNames: string[]): Promise<FacebookResult[]> {
  const results: FacebookResult[] = [];

  // Facebook heavily restricts scraping. We'll do basic search page scraping.
  for (const name of facilityNames.slice(0, 20)) {
    await webLimiter.acquire();
    const searchUrl = `https://www.facebook.com/search/pages/?q=${encodeURIComponent(name + ' senior care BC')}`;

    try {
      // Facebook will likely block this, but we try
      const html = await safeFetch(searchUrl, { timeout: 10_000, retries: 0 });

      // Most likely we get a login wall
      if (html.includes('login') || html.length < 1000) {
        log.info(`Facebook: login wall for "${name}" (expected)`);
        continue;
      }

      const $ = cheerio.load(html);
      const pageText = $('body').text();
      const followersMatch = pageText.match(/([\d,]+)\s*(?:followers|likes)/i);

      results.push({
        name,
        followers: followersMatch ? parseInt(followersMatch[1].replace(/,/g, '')) : undefined,
      });
    } catch {
      // Expected to fail for most queries
    }
  }

  log.info(`Facebook: found ${results.length} results`);
  return results;
}

// ----- Main Export -----

export interface ReviewMiningInput {
  facilities: RawFacility[];
}

export interface ReviewMiningResult {
  reviewSummaries: Map<string, ReviewSummary>;
  yelpResults: YelpResult[];
  facebookResults: FacebookResult[];
  errors: string[];
  duration: number;
}

export async function mineReviews(input: ReviewMiningInput): Promise<ReviewMiningResult> {
  const start = Date.now();
  const errors: string[] = [];
  const reviewSummaries = new Map<string, ReviewSummary>();

  const apiKey = process.env.DEEPSEEK_API_KEY;
  const baseURL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
  const hasAiKey = !!apiKey;
  const ai = hasAiKey ? new OpenAI({ apiKey, baseURL }) : null;

  // 1. Summarise Google reviews (from raw data captured in google-maps scraper)
  if (ai) {
    log.info('Summarising Google reviews with DeepSeek...');
    for (const facility of input.facilities) {
      const reviews = (facility.rawData as any)?.reviews;
      if (!reviews || !Array.isArray(reviews) || reviews.length === 0) continue;

      const key = facility.googlePlaceId || facility.name;
      const summary = await summariseGoogleReviews(ai, reviews, facility.name);
      if (summary) {
        reviewSummaries.set(key, summary);
      }
    }
    log.success(`Summarised reviews for ${reviewSummaries.size} facilities`);
  } else {
    log.warn('DEEPSEEK_API_KEY not set — skipping review summarisation');
  }

  // 2. Yelp scraping
  let yelpResults: YelpResult[] = [];
  try {
    yelpResults = await scrapeYelp();
    await saveRawJson('yelp-raw.json', yelpResults);
  } catch (err) {
    const msg = `Yelp scraping failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  // 3. Facebook scraping
  let facebookResults: FacebookResult[] = [];
  try {
    const names = input.facilities.map((f) => f.name);
    facebookResults = await scrapeFacebook(names);
    await saveRawJson('facebook-raw.json', facebookResults);
  } catch (err) {
    const msg = `Facebook scraping failed: ${err}`;
    errors.push(msg);
    log.error(msg);
  }

  // Save review summaries
  const summaryObj: Record<string, ReviewSummary> = {};
  for (const [key, val] of reviewSummaries) {
    summaryObj[key] = val;
  }
  await saveRawJson('review-summaries.json', summaryObj);

  const duration = Date.now() - start;
  log.success(`Review mining complete in ${(duration / 1000).toFixed(1)}s`);

  return { reviewSummaries, yelpResults, facebookResults, errors, duration };
}

// Standalone execution
if (process.argv[1]?.endsWith('review-mining.ts')) {
  import('dotenv').then((d) => d.config());
  mineReviews({ facilities: [] })
    .then((r) => {
      console.log(`\nDone: ${r.reviewSummaries.size} summaries, ${r.yelpResults.length} yelp, ${r.facebookResults.length} facebook`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
