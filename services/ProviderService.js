import { useProviderStore } from '../store/useProviderStore';
import { runSafely } from './safeTask';
import { retryWithBackoff } from './retryWithBackoff';

export const ProviderService = {
  /**
   * @param {string} userId
   * @param {{ lat: number, lng: number }} location
   */
  async start(userId, location) {
    if (!userId) {
      return { success: false, error: new Error('ProviderService: missing userId') };
    }
    // location is optional — loadProviders() falls back to loading every
    // provider (online + offline) when it's not set yet.

    return runSafely('providers:load', async () => {
      await retryWithBackoff(
        () => useProviderStore.getState().loadProviders(userId, location),
        {
          retries: 3,
          baseDelayMs: 1000,
          onRetry: (err, attempt) =>
            console.warn(`ProviderService: retry ${attempt + 1} after error:`, err?.message),
        }
      );

      return useProviderStore.getState().providers;
    });
  },
};