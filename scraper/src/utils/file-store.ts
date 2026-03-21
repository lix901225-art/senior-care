import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from './logger.js';

const log = createLogger('file-store');

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = join(__dirname, '../../output');

/**
 * Save raw JSON backup before DB insert.
 */
export async function saveRawJson(filename: string, data: unknown): Promise<string> {
  const filepath = join(OUTPUT_DIR, filename);
  await mkdir(dirname(filepath), { recursive: true });
  await writeFile(filepath, JSON.stringify(data, null, 2), 'utf-8');
  log.success(`Saved ${filepath}`);
  return filepath;
}

/**
 * Load previously saved JSON.
 */
export async function loadRawJson<T = unknown>(filename: string): Promise<T | null> {
  const filepath = join(OUTPUT_DIR, filename);
  try {
    const text = await readFile(filepath, 'utf-8');
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
