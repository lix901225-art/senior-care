/**
 * Source 5: Chinese Community Platforms
 *
 * - 小红书 (Xiaohongshu / RedNote)
 * - 微信公众号 (WeChat Official Accounts)
 * - Local Chinese forums (VanChinese, Richmond Review)
 */
import * as cheerio from 'cheerio';
import { createLogger } from '../utils/logger.js';
import { safeFetch } from '../utils/fetch.js';
import { RateLimiter } from '../utils/rate-limiter.js';
import { saveRawJson } from '../utils/file-store.js';

const log = createLogger('chinese-platforms');

const limiter = new RateLimiter(1, 0.2, 'chinese');

// ----- Types -----

export interface ChineseMention {
  facilityName?: string;
  platform: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  text: string;
  url?: string;
  mentionsChineseServices?: boolean;
  mentionsPricing?: boolean;
}

// ----- 小红书 (Xiaohongshu) -----

const XHS_SEARCH_TERMS = [
  '温哥华养老院',
  '大温长者照护',
  'Richmond养老',
  '温哥华老人院推荐',
  '加拿大养老院',
  'BC省养老',
];

async function scrapeXiaohongshu(): Promise<ChineseMention[]> {
  const mentions: ChineseMention[] = [];

  for (const term of XHS_SEARCH_TERMS) {
    await limiter.acquire();
    // Xiaohongshu has aggressive anti-scraping. We try web search as fallback.
    const searchUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(term)}`;

    try {
      log.info(`Xiaohongshu search: "${term}"`);
      const html = await safeFetch(searchUrl, {
        timeout: 15_000,
        retries: 0,
        headers: {
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
      });

      const $ = cheerio.load(html);

      // XHS typically blocks direct scraping, but try parsing what we get
      $('[class*="note-item"], .note-card, article').each((_, el) => {
        const $el = $(el);
        const text = $el.text().trim();
        if (!text || text.length < 20) return;

        // Check for facility name mentions
        const sentiment = inferChineseSentiment(text);
        const facilityName = extractFacilityMention(text);

        mentions.push({
          facilityName: facilityName || undefined,
          platform: 'xiaohongshu',
          sentiment,
          text: text.slice(0, 500),
          url: $el.find('a').attr('href') || undefined,
          mentionsChineseServices: text.includes('中文') || text.includes('华人') || text.includes('中餐'),
          mentionsPricing: text.includes('价格') || text.includes('费用') || text.includes('$'),
        });
      });

      // Fallback: try embedded JSON data
      $('script').each((_, script) => {
        const content = $(script).html() || '';
        try {
          if (content.includes('noteList') || content.includes('notes')) {
            const match = content.match(/window\.__INITIAL_STATE__\s*=\s*({[\s\S]*?})\s*;?\s*<\/script>/);
            if (match) {
              const data = JSON.parse(match[1]);
              // Extract note data if available
              const notes = data?.note?.noteList || data?.noteList || [];
              for (const note of (Array.isArray(notes) ? notes : [])) {
                const text = note.title || note.desc || '';
                mentions.push({
                  platform: 'xiaohongshu',
                  sentiment: inferChineseSentiment(text),
                  text: text.slice(0, 500),
                  mentionsChineseServices: text.includes('中文') || text.includes('华人'),
                });
              }
            }
          }
        } catch {
          // Not parseable, skip
        }
      });

      log.info(`Xiaohongshu "${term}": ${mentions.length} mentions so far`);
    } catch (err) {
      log.warn(`Xiaohongshu search failed for "${term}": ${err}`);
    }
  }

  // Fallback: search via Google for xiaohongshu results
  log.info('Trying Google search for Xiaohongshu results...');
  for (const term of XHS_SEARCH_TERMS.slice(0, 3)) {
    await limiter.acquire();
    try {
      const googleUrl = `https://www.google.com/search?q=site:xiaohongshu.com+${encodeURIComponent(term)}`;
      const html = await safeFetch(googleUrl, { timeout: 10_000, retries: 0 });
      const $ = cheerio.load(html);

      $('div.g, .tF2Cxc').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h3').text().trim();
        const snippet = $el.find('.VwiC3b, .IsZvec').text().trim();
        const link = $el.find('a').attr('href');

        if (title && snippet) {
          mentions.push({
            platform: 'xiaohongshu',
            sentiment: inferChineseSentiment(title + snippet),
            text: `${title} — ${snippet}`.slice(0, 500),
            url: link || undefined,
            facilityName: extractFacilityMention(title + snippet) || undefined,
          });
        }
      });
    } catch {
      // Google might block too, expected
    }
  }

  return mentions;
}

// ----- Local Chinese Forums -----

const FORUM_URLS = [
  // VanChinese / VanPeople and similar forums
  { url: 'https://www.vanpeople.com/c/list/118.html', name: 'VanPeople' },
  { url: 'https://forum.yorkbbs.ca/forum-15-1.html', name: 'YorkBBS Vancouver' },
];

async function scrapeChineseForums(): Promise<ChineseMention[]> {
  const mentions: ChineseMention[] = [];

  for (const forum of FORUM_URLS) {
    await limiter.acquire();
    try {
      log.info(`Scraping forum: ${forum.name}`);
      const html = await safeFetch(forum.url, {
        timeout: 15_000,
        retries: 1,
        headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
      });
      const $ = cheerio.load(html);

      // Generic forum thread parsing
      $('a, .thread-title, .subject, h3').each((_, el) => {
        const text = $(el).text().trim();
        const href = $(el).attr('href');

        // Check if post is related to senior care
        if (isSeniorCareRelated(text)) {
          mentions.push({
            platform: forum.name.toLowerCase().replace(/\s+/g, '_'),
            sentiment: inferChineseSentiment(text),
            text: text.slice(0, 500),
            url: href ? new URL(href, forum.url).toString() : undefined,
            facilityName: extractFacilityMention(text) || undefined,
          });
        }
      });

      log.info(`${forum.name}: found ${mentions.length} mentions`);
    } catch (err) {
      log.warn(`Forum scrape failed for ${forum.name}: ${err}`);
    }
  }

  return mentions;
}

// ----- Google Search for Chinese Senior Care Content -----

async function searchGoogleChinese(): Promise<ChineseMention[]> {
  const mentions: ChineseMention[] = [];
  const queries = [
    '温哥华养老院推荐',
    '大温地区老人院',
    'Richmond养老院评价',
    'Vancouver senior care Chinese',
  ];

  for (const query of queries) {
    await limiter.acquire();
    try {
      const url = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=zh-CN`;
      const html = await safeFetch(url, { timeout: 10_000, retries: 0 });
      const $ = cheerio.load(html);

      $('div.g, .tF2Cxc').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h3').text().trim();
        const snippet = $el.find('.VwiC3b, .IsZvec').text().trim();
        const link = $el.find('a').attr('href');

        if (title && isSeniorCareRelated(title + snippet)) {
          const platform = identifyPlatform(link || '');
          mentions.push({
            platform,
            sentiment: inferChineseSentiment(title + snippet),
            text: `${title} — ${snippet}`.slice(0, 500),
            url: link || undefined,
            facilityName: extractFacilityMention(title + snippet) || undefined,
            mentionsChineseServices: true,
          });
        }
      });
    } catch {
      // Expected to sometimes fail
    }
  }

  return mentions;
}

// ----- Helpers -----

function isSeniorCareRelated(text: string): boolean {
  const keywords = [
    '养老', '老人院', '长者', '护理', '照护', 'senior', 'care',
    'assisted living', 'retirement', '安老', '颐养', '敬老',
  ];
  const lower = text.toLowerCase();
  return keywords.some((k) => lower.includes(k));
}

function inferChineseSentiment(text: string): 'positive' | 'neutral' | 'negative' {
  const positive = ['推荐', '不错', '很好', '满意', '优秀', '赞', '好评', 'recommend', 'great', 'good'];
  const negative = ['差', '不好', '糟糕', '投诉', '差评', '避雷', '不推荐', 'bad', 'terrible', 'avoid'];

  const lower = text.toLowerCase();
  const posScore = positive.filter((w) => lower.includes(w)).length;
  const negScore = negative.filter((w) => lower.includes(w)).length;

  if (posScore > negScore) return 'positive';
  if (negScore > posScore) return 'negative';
  return 'neutral';
}

function extractFacilityMention(text: string): string | null {
  // Look for English facility names in Chinese text
  const match = text.match(/[A-Z][a-zA-Z\s]{3,30}(?:Care|Living|Home|House|Lodge|Place|Manor|Centre|Center|Residence)/);
  return match ? match[0].trim() : null;
}

function identifyPlatform(url: string): string {
  if (url.includes('xiaohongshu')) return 'xiaohongshu';
  if (url.includes('weixin') || url.includes('wechat') || url.includes('mp.weixin.qq.com')) return 'wechat';
  if (url.includes('vanpeople')) return 'vanpeople';
  if (url.includes('yorkbbs')) return 'yorkbbs';
  if (url.includes('reddit')) return 'reddit';
  return 'web_search';
}

// ----- Main Export -----

export interface ChinesePlatformResult {
  mentions: ChineseMention[];
  errors: string[];
  duration: number;
}

export async function scrapeChinesePlatforms(): Promise<ChinesePlatformResult> {
  const start = Date.now();
  const errors: string[] = [];
  const allMentions: ChineseMention[] = [];

  log.info('Starting Chinese platform scraping...');

  // 1. Xiaohongshu
  try {
    const xhsMentions = await scrapeXiaohongshu();
    allMentions.push(...xhsMentions);
    log.success(`Xiaohongshu: ${xhsMentions.length} mentions`);
  } catch (err) {
    errors.push(`Xiaohongshu failed: ${err}`);
    log.error(`Xiaohongshu failed: ${err}`);
  }

  // 2. Chinese forums
  try {
    const forumMentions = await scrapeChineseForums();
    allMentions.push(...forumMentions);
    log.success(`Forums: ${forumMentions.length} mentions`);
  } catch (err) {
    errors.push(`Forums failed: ${err}`);
    log.error(`Forums failed: ${err}`);
  }

  // 3. Google Chinese search
  try {
    const googleMentions = await searchGoogleChinese();
    allMentions.push(...googleMentions);
    log.success(`Google Chinese: ${googleMentions.length} mentions`);
  } catch (err) {
    errors.push(`Google Chinese failed: ${err}`);
    log.error(`Google Chinese failed: ${err}`);
  }

  await saveRawJson('chinese-platforms-raw.json', allMentions);

  const duration = Date.now() - start;
  log.success(`Chinese platform scraping complete: ${allMentions.length} mentions in ${(duration / 1000).toFixed(1)}s`);

  return { mentions: allMentions, errors, duration };
}

// Standalone execution
if (process.argv[1]?.endsWith('chinese-platforms.ts')) {
  scrapeChinesePlatforms()
    .then((r) => {
      console.log(`\nDone: ${r.mentions.length} mentions, ${r.errors.length} errors`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
