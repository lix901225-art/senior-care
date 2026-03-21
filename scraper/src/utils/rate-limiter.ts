import { createLogger } from './logger.js';

const log = createLogger('rate-limiter');

/**
 * Simple token-bucket rate limiter.
 * Ensures we don't exceed API rate limits.
 */
export class RateLimiter {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private maxTokens: number,
    private refillPerSecond: number,
    private name: string = 'default',
  ) {
    this.tokens = maxTokens;
    this.lastRefill = Date.now();
  }

  private refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.refillPerSecond);
    this.lastRefill = now;
  }

  async acquire(): Promise<void> {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return;
    }
    const waitMs = Math.ceil((1 - this.tokens) / this.refillPerSecond * 1000);
    log.info(`${this.name}: rate limited, waiting ${waitMs}ms`);
    await sleep(waitMs);
    this.refill();
    this.tokens -= 1;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry with exponential backoff.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { maxRetries?: number; baseDelay?: number; label?: string } = {},
): Promise<T> {
  const { maxRetries = 3, baseDelay = 1000, label = 'operation' } = opts;
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt);
        log.warn(`${label}: attempt ${attempt + 1} failed, retrying in ${delay}ms — ${lastError.message}`);
        await sleep(delay);
      }
    }
  }

  throw lastError;
}
