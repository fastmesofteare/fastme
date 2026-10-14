import * as SQLite from 'expo-sqlite';

const DB_NAME = 'fastme_home_cache.db';

let dbInstance = null;
let transactionQueue = Promise.resolve();

// Mutex lock helper: Enforces one write transaction at a time
function runInLock(task) {
  const result = transactionQueue.then(task, task);
  transactionQueue = result.catch(() => {});
  return result;
}

// Opens database instance once
async function getDb() {
  if (!dbInstance) {
    dbInstance = await SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbInstance;
}

// ============================================================
// SCHEMA
// ============================================================

const CREATE_PROVIDERS_TABLE = `
  CREATE TABLE IF NOT EXISTS providers_cache (
    user_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, provider_id)
  );
`;

const CREATE_KV_TABLE = `
  CREATE TABLE IF NOT EXISTS kv_cache (
    cache_key TEXT NOT NULL PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

const CREATE_PROVIDERS_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_providers_cache_user
  ON providers_cache (user_id);
`;

let initPromise = null;

export function initHomeDb() {
  if (initPromise) return initPromise;

  initPromise = runInLock(async () => {
    const db = await getDb();
    await db.runAsync(CREATE_PROVIDERS_TABLE);
    await db.runAsync(CREATE_KV_TABLE);
    await db.runAsync(CREATE_PROVIDERS_INDEX);
    return db;
  });

  return initPromise;
}

function kvKey(bucket, userId) {
  return `${bucket}:${userId}`;
}

// ============================================================
// PROVIDERS
// ============================================================

export async function cacheProviders(userId, providers) {
  if (!userId || !Array.isArray(providers)) return;

  await initHomeDb();

  return runInLock(async () => {
    const db = await getDb();
    const now = Date.now();

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'DELETE FROM providers_cache WHERE user_id = ?;',
        [userId]
      );

      for (const provider of providers) {
        if (!provider?.id) continue;

        await db.runAsync(
          `
          INSERT OR REPLACE INTO providers_cache
            (user_id, provider_id, payload, updated_at)
          VALUES (?, ?, ?, ?);
          `,
          [userId, provider.id, JSON.stringify(provider), now]
        );
      }
    });
  });
}

export async function getCachedProviders(userId) {
  if (!userId) return [];

  await initHomeDb();
  const db = await getDb();

  const rows = await db.getAllAsync(
    `
    SELECT payload
    FROM providers_cache
    WHERE user_id = ?
    ORDER BY updated_at DESC;
    `,
    [userId]
  );

  const providers = [];

  for (const row of rows) {
    try {
      providers.push(JSON.parse(row.payload));
    } catch (e) {
      // Skip corrupted row
    }
  }

  return providers;
}

export async function getCachedProvidersAge(userId) {
  if (!userId) return null;

  await initHomeDb();
  const db = await getDb();

  const row = await db.getFirstAsync(
    `
    SELECT MAX(updated_at) AS ts
    FROM providers_cache
    WHERE user_id = ?;
    `,
    [userId]
  );

  const ts = row?.ts;

  return ts ? Date.now() - ts : null;
}

// ============================================================
// GENERIC KV
// ============================================================

async function setKv(bucket, userId, value) {
  if (!userId) return;

  await initHomeDb();

  return runInLock(async () => {
    const db = await getDb();

    await db.runAsync(
      `
      INSERT OR REPLACE INTO kv_cache
        (cache_key, payload, updated_at)
      VALUES (?, ?, ?);
      `,
      [kvKey(bucket, userId), JSON.stringify(value), Date.now()]
    );
  });
}

async function getKv(bucket, userId) {
  if (!userId) return null;

  await initHomeDb();
  const db = await getDb();

  const row = await db.getFirstAsync(
    `
    SELECT payload
    FROM kv_cache
    WHERE cache_key = ?;
    `,
    [kvKey(bucket, userId)]
  );

  if (!row) return null;

  try {
    return JSON.parse(row.payload);
  } catch (e) {
    return null;
  }
}

export const cacheBadges = (userId, badges) =>
  setKv('badges', userId, badges);

export const getCachedBadges = (userId) =>
  getKv('badges', userId);

export const cacheLastLocation = (userId, location) =>
  setKv('last_location', userId, location);

export const getCachedLastLocation = (userId) =>
  getKv('last_location', userId);

export const cacheMyJobsCompleted = (userId, count) =>
  setKv('my_jobs_completed', userId, { count });

export const getCachedMyJobsCompleted = async (userId) => {
  const row = await getKv('my_jobs_completed', userId);
  return row?.count ?? null;
};

// ============================================================
// CLEAR
// ============================================================

export async function clearHomeCache(userId) {
  await initHomeDb();

  return runInLock(async () => {
    const db = await getDb();

    if (userId) {
      await db.withTransactionAsync(async () => {
        await db.runAsync(
          'DELETE FROM providers_cache WHERE user_id = ?;',
          [userId]
        );

        await db.runAsync(
          'DELETE FROM kv_cache WHERE cache_key LIKE ?;',
          [`%:${userId}`]
        );
      });
    } else {
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM providers_cache;');
        await db.runAsync('DELETE FROM kv_cache;');
      });
    }
  });
}