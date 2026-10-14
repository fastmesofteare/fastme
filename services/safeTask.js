const runningTasks = new Set();

/**
 * @param {string} taskName - unique key for de-duplication + logging
 * @param {() => Promise<any>} fn
 * @param {object} [opts]
 * @param {boolean} [opts.silent=false] - suppress console.error on failure
 * @returns {Promise<{ success: boolean, skipped?: boolean, result?: any, error?: Error }>}
 */
export async function runSafely(taskName, fn, { silent = false } = {}) {
  if (runningTasks.has(taskName)) {
    console.log(`⏭️  [safeTask] Skipping duplicate task: ${taskName}`);
    return { success: false, skipped: true };
  }

  runningTasks.add(taskName);
  try {
    const result = await fn();
    return { success: true, result };
  } catch (error) {
    if (!silent) {
      console.error(`❌ [safeTask] "${taskName}" failed:`, error?.message || error);
    }
    return { success: false, error };
  } finally {
    runningTasks.delete(taskName);
  }
}

export function isTaskRunning(taskName) {
  return runningTasks.has(taskName);
}