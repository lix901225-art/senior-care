/**
 * Summary Report Generator
 *
 * Generates final scrape report with statistics and rankings.
 */
import { createLogger } from './utils/logger.js';
import { loadRawJson, saveRawJson } from './utils/file-store.js';
import type { MergedFacility } from './merge.js';

const log = createLogger('report');

export function generateReport(facilities: MergedFacility[]): string {
  const total = facilities.length;

  // By source
  const bcGovOnly = facilities.filter((f) => f.source === 'bc_gov').length;
  const googleOnly = facilities.filter((f) => f.source === 'google_maps').length;
  const both = facilities.filter((f) => f.source === 'both').length;
  const allSources = facilities.filter((f) => f.source === 'all_sources').length;

  // By region
  const byRegion: Record<string, number> = {};
  for (const f of facilities) {
    const region = f.region || 'Unknown';
    byRegion[region] = (byRegion[region] || 0) + 1;
  }

  // By service type
  const byType: Record<string, number> = {};
  for (const f of facilities) {
    const type = f.serviceType || 'Unknown';
    byType[type] = (byType[type] || 0) + 1;
  }

  // Key signals
  const withChineseServices = facilities.filter((f) => f.chineseServices).length;
  const withMandarinCantonese = facilities.filter((f) => f.mandarinSpeaking || f.cantoneseSpeaking).length;
  const withChineseMeals = facilities.filter((f) => f.chineseMeals).length;
  const withValidEmail = facilities.filter((f) => f.email).length;
  const onXiaohongshu = facilities.filter((f) => f.xiaohongshuRecommended).length;
  const withViolations = facilities.filter((f) => f.violationCount > 0).length;
  const completenessOver80 = facilities.filter((f) => f.completenessScore > 80).length;

  // Top 10 most complete
  const top10 = facilities.slice(0, 10);

  // Needs manual verification (low completeness, conflicting data)
  const needsVerification = facilities
    .filter((f) => f.completenessScore < 30 || (!f.phone && !f.email && !f.website))
    .slice(0, 20);

  // Format region breakdown
  const regionLines = Object.entries(byRegion)
    .sort(([, a], [, b]) => b - a)
    .map(([region, count]) => `  - ${region}: ${count}`)
    .join('\n');

  // Format service type breakdown
  const typeLines = Object.entries(byType)
    .sort(([, a], [, b]) => b - a)
    .map(([type, count]) => `  - ${type}: ${count}`)
    .join('\n');

  // Format top 10
  const top10Lines = top10
    .map((f, i) => `  ${i + 1}. ${f.name} (${f.region || 'unknown'}) — score: ${f.completenessScore}, sources: ${f.sources.join(',')}`)
    .join('\n');

  // Format needs verification
  const verifyLines = needsVerification
    .map((f) => `  - ${f.name} (score: ${f.completenessScore}, source: ${f.source})`)
    .join('\n');

  const report = `
SENIOR CARE FINDER BC - SCRAPER REPORT
=======================================
Generated: ${new Date().toISOString()}

Total facilities found: ${total}

By source:
  - BC Gov only: ${bcGovOnly}
  - Google Maps only: ${googleOnly}
  - Both sources: ${both}
  - All sources combined: ${allSources}

By region:
${regionLines || '  (no region data)'}

By service type:
${typeLines || '  (no service type data)'}

Key signals:
  - With Chinese services confirmed: ${withChineseServices}
  - With Mandarin/Cantonese staff: ${withMandarinCantonese}
  - With Chinese meals: ${withChineseMeals}
  - With valid email (AI can contact): ${withValidEmail}
  - Mentioned on 小红书: ${onXiaohongshu}
  - With inspection violations: ${withViolations}
  - Completeness score >80: ${completenessOver80}

Top 10 most complete facility records:
${top10Lines || '  (none)'}

Facilities needing manual verification (${needsVerification.length}):
${verifyLines || '  (none)'}
`.trim();

  return report;
}

// Standalone execution
if (process.argv[1]?.endsWith('report.ts')) {
  loadRawJson<MergedFacility[]>('merged-facilities.json')
    .then((facilities) => {
      if (!facilities) {
        console.error('No merged data found. Run the merge step first.');
        process.exit(1);
      }
      const report = generateReport(facilities);
      console.log(report);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal:', err);
      process.exit(1);
    });
}
