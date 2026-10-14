
/**
 * @param {() => Promise<any>} fn - the operation to attempt. Receives the
 *   current attempt index (0-based).
 * @param {object} [options]
 * @param {number} [options.retries=3] - number of retries after the first attempt
 * @param {number} [options.baseDelayMs=500] - base delay before first retry
 * @param {number} [options.maxDelayMs=8000] - cap on backoff delay
 * @param {(err: Error, attempt: number, delayMs: number) => void} [options.onRetry]
 * @returns {Promise<any>}
 */
export async function retryWithBackoff(
  fn,
  { retries = 3, baseDelayMs = 500, maxDelayMs = 8000, onRetry } = {}
) {
  let attempt = 0;
  let lastError;

  while (attempt <= retries) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;

      if (attempt === retries) break;

      // Exponential backoff with a little jitter so retries from multiple
      // services don't all land on the same tick.
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 200);

      if (typeof onRetry === 'function') {
        try {
          onRetry(error, attempt, delay);
        } catch (_) {
          // never let a logging callback break the retry loop
        }
      }

      await new Promise((resolve) => setTimeout(resolve, delay));
      attempt += 1;
    }
  }

  throw lastError;
}