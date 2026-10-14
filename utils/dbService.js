// dbService.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';

let useSqlite = false;
let dbInstance = null;
let initPromise = null;

function log(...args) {
  console.log('[dbService]', ...args);
}

// ---------------- Database Initialization & Connection ----------------

async function getDb() {
  if (dbInstance) return dbInstance;

  try {
    if (typeof SQLite.openDatabaseAsync === 'function') {
      dbInstance = await SQLite.openDatabaseAsync('fastme.db');
      useSqlite = true;
      return dbInstance;
    }
    log('openDatabaseAsync not found on expo-sqlite, using AsyncStorage fallback');
    useSqlite = false;
    return null;
  } catch (err) {
    log('Failed to open SQLite database, falling back to AsyncStorage:', err?.message || err);
    useSqlite = false;
    return null;
  }
}

/**
 * initDatabase - creates tables and runs migrations if SQLite is available;
 * otherwise gracefully falls back to AsyncStorage.
 */
export const initDatabase = async () => {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await getDb();
    if (!db || !useSqlite) {
      log('initDatabase: SQLite unavailable, using AsyncStorage fallback');
      return;
    }

    try {
      try {
        await db.execAsync('PRAGMA journal_mode = WAL;');
      } catch (e) {
        log('PRAGMA WAL failed (non-critical):', e?.message || e);
      }

      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS local_cache (
          key TEXT PRIMARY KEY,
          value TEXT,
          user_id TEXT,
          updated_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS bookings (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          provider_id TEXT,
          status TEXT,
          description TEXT,
          customer_name TEXT,
          created_at TEXT
        );
      `);

      // Migration: Add customer_name column if missing
      try {
        const cols = await db.getAllAsync(`PRAGMA table_info(bookings);`);
        const hasCustomer = (cols || []).some(
          (c) => String(c.name).toLowerCase() === 'customer_name'
        );
        if (!hasCustomer) {
          await db.execAsync(`ALTER TABLE bookings ADD COLUMN customer_name TEXT;`);
          log('Migration: added bookings.customer_name');
        }
      } catch (mErr) {
        log('Migration check skipped:', mErr?.message || mErr);
      }

      log('✅ SQLite DB initialized with modern expo-sqlite API');
    } catch (e) {
      console.error('[dbService] initDatabase error:', e);
      useSqlite = false;
    }
  })();

  return initPromise;
};

// Auto-trigger initialization on import
initDatabase().catch(() => {});

// ---------------- AsyncStorage Fallback Helpers ----------------

const AS_PREFIX = 'fastme_fallback_';

async function asSet(key, value) {
  try {
    await AsyncStorage.setItem(AS_PREFIX + key, JSON.stringify(value));
  } catch (e) {
    console.warn('[dbService] AsyncStorage set error', e);
  }
}

async function asGet(key) {
  try {
    const raw = await AsyncStorage.getItem(AS_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('[dbService] AsyncStorage get error', e);
    return null;
  }
}

async function asRemove(key) {
  try {
    await AsyncStorage.removeItem(AS_PREFIX + key);
  } catch (e) {
    console.warn('[dbService] AsyncStorage remove error', e);
  }
}

// ---------------- Cache Helpers ----------------

export const saveToCache = async (key, value, userId) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_cache (key, value, user_id, updated_at) VALUES (?, ?, ?, ?);`,
        [key, JSON.stringify(value), userId || null, Date.now()]
      );
      return;
    } catch (e) {
      console.error('[dbService] saveToCache (sqlite) error:', e);
    }
  }

  const storeKey = `${userId || 'global'}::${key}`;
  await asSet(storeKey, { value, updated_at: Date.now() });
};

export const getFromCache = async (key, userId) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      const row = await db.getFirstAsync(
        `SELECT value FROM local_cache WHERE key = ? AND (user_id = ? OR (user_id IS NULL AND ? IS NULL)) LIMIT 1;`,
        [key, userId || null, userId || null]
      );
      return row?.value ? JSON.parse(row.value) : null;
    } catch (e) {
      console.error('[dbService] getFromCache (sqlite) error:', e);
    }
  }

  const storeKey = `${userId || 'global'}::${key}`;
  const entry = await asGet(storeKey);
  return entry ? entry.value : null;
};

// ---------------- Bookings Local Storage ----------------

export const saveFullBookingLocally = async (booking) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      const id = booking.id || `local_${Date.now()}`;
      await db.runAsync(
        `INSERT OR REPLACE INTO bookings (id, user_id, provider_id, status, description, customer_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        [
          id,
          booking.user_id || null,
          booking.provider_id || null,
          booking.status || null,
          booking.description || '',
          booking.customer_name || '',
          booking.created_at || new Date().toISOString(),
        ]
      );
      return;
    } catch (e) {
      console.error('[dbService] saveFullBookingLocally (sqlite) error:', e);
    }
  }

  const storeKey = `bookings::${booking.user_id || 'global'}`;
  const existing = (await asGet(storeKey)) || [];
  const updated = existing.filter((b) => b.id !== booking.id);
  updated.unshift(booking);
  await asSet(storeKey, updated);
};

export const saveBookingLocally = async (booking) => saveFullBookingLocally(booking);

export const saveMyRequestLocally = async (request) => saveFullBookingLocally(request);

// ---------------- jobs_completed Local Counter ----------------

export const updateJobsCompletedLocally = async (providerId, increment = 1) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      const row = await db.getFirstAsync(
        `SELECT value FROM local_cache WHERE key = 'jobs_completed' AND user_id = ? LIMIT 1;`,
        [providerId]
      );
      let currentCount = 0;
      if (row?.value) currentCount = Number(JSON.parse(row.value)) || 0;
      const newCount = currentCount + (Number(increment) || 0);

      await db.runAsync(
        `INSERT OR REPLACE INTO local_cache (key, value, user_id, updated_at) VALUES (?, ?, ?, ?);`,
        ['jobs_completed', JSON.stringify(newCount), providerId, Date.now()]
      );
      return newCount;
    } catch (e) {
      console.error('[dbService] updateJobsCompletedLocally (sqlite) error:', e);
    }
  }

  const storeKey = `jobs_completed::${providerId}`;
  const cur = (await asGet(storeKey)) || 0;
  const newCount = (Number(cur) || 0) + (Number(increment) || 0);
  await asSet(storeKey, newCount);
  return newCount;
};

export const getJobsCompletedLocally = async (providerId) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      const row = await db.getFirstAsync(
        `SELECT value FROM local_cache WHERE key = 'jobs_completed' AND user_id = ? LIMIT 1;`,
        [providerId]
      );
      return row?.value ? JSON.parse(row.value) : 0;
    } catch (e) {
      console.error('[dbService] getJobsCompletedLocally (sqlite) error:', e);
    }
  }

  const storeKey = `jobs_completed::${providerId}`;
  return (await asGet(storeKey)) || 0;
};

// ---------------- Posts Cache Helpers ----------------

export const savePostsToCache = async (posts, userId) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_cache (key, value, user_id, updated_at) VALUES (?, ?, ?, ?);`,
        ['posts_list', JSON.stringify(posts || []), userId || null, Date.now()]
      );
      return;
    } catch (e) {
      console.error('[dbService] savePostsToCache (sqlite) error:', e);
    }
  }

  const storeKey = `posts_list::${userId || 'global'}`;
  await asSet(storeKey, posts || []);
};

export const getPostsFromCache = async (userId) => {
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      const row = await db.getFirstAsync(
        `SELECT value FROM local_cache WHERE key = 'posts_list' AND (user_id = ? OR (user_id IS NULL AND ? IS NULL)) LIMIT 1;`,
        [userId || null, userId || null]
      );
      return row?.value ? JSON.parse(row.value) : null;
    } catch (e) {
      console.error('[dbService] getPostsFromCache (sqlite) error:', e);
    }
  }

  const storeKey = `posts_list::${userId || 'global'}`;
  return (await asGet(storeKey)) || null;
};

// ---------------- Comments Cache Helpers ----------------

export const saveCommentsToCache = async (postId, comments = [], userId = null) => {
  const key = `comments_list::${postId}`;
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_cache (key, value, user_id, updated_at) VALUES (?, ?, ?, ?);`,
        [key, JSON.stringify(comments || []), userId || null, Date.now()]
      );
      return;
    } catch (e) {
      console.error('[dbService] saveCommentsToCache (sqlite) error:', e);
    }
  }

  const storeKey = `${userId || 'global'}::${key}`;
  await asSet(storeKey, { value: comments || [], updated_at: Date.now() });
};

export const getCommentsFromCache = async (postId, userId = null) => {
  const key = `comments_list::${postId}`;
  await initDatabase();
  const db = await getDb();

  if (useSqlite && db) {
    try {
      const row = await db.getFirstAsync(
        `SELECT value FROM local_cache WHERE key = ? AND (user_id = ? OR (user_id IS NULL AND ? IS NULL)) LIMIT 1;`,
        [key, userId || null, userId || null]
      );
      return row?.value ? JSON.parse(row.value) : null;
    } catch (e) {
      console.error('[dbService] getCommentsFromCache (sqlite) error:', e);
    }
  }

  const storeKey = `${userId || 'global'}::${key}`;
  const entry = await asGet(storeKey);
  return entry ? entry.value : null;
};