import * as SQLite from 'expo-sqlite';

const DB_NAME = 'fastme.db';
let dbPromise = null;

export function getDb() {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME).then(async (db) => {
      await db.execAsync('PRAGMA journal_mode = WAL;');
      await bootstrap(db);
      return db;
    });
  }
  return dbPromise;
}

async function bootstrap(db) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS posts_cache (
      id            TEXT PRIMARY KEY NOT NULL,
      position      INTEGER NOT NULL,
      data          TEXT NOT NULL,
      updated_at    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_posts_cache_position ON posts_cache(position);

    CREATE TABLE IF NOT EXISTS comments_cache (
      id            TEXT NOT NULL,
      post_id       TEXT NOT NULL,
      position      INTEGER NOT NULL,
      data          TEXT NOT NULL,
      updated_at    INTEGER NOT NULL,
      PRIMARY KEY (post_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_comments_cache_post ON comments_cache(post_id, position);

    CREATE TABLE IF NOT EXISTS kv_cache (
      key           TEXT PRIMARY KEY NOT NULL,
      value         TEXT NOT NULL,
      updated_at    INTEGER NOT NULL
    );
  `);
}

export async function kvGet(key) {
  if (!key) return null;
  const db = await getDb();
  const row = await db.getFirstAsync('SELECT value FROM kv_cache WHERE key = ?', [String(key)]);
  if (!row || row.value === undefined || row.value === null) return null;
  
  try {
    const parsed = JSON.parse(row.value);
    // If the cached value is a string, return trimmed/fallback string
    if (typeof parsed === 'string') return parsed.trim();
    return parsed;
  } catch {
    return null;
  }
}

export async function kvSet(key, value) {
  if (!key) return;
  const db = await getDb();
  
  // Convert undefined values to null so JSON.stringify doesn't fail
  const safeValue = value === undefined ? null : value;

  await db.runAsync(
    'INSERT INTO kv_cache (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    [String(key), JSON.stringify(safeValue), Date.now()]
  );
}

export async function kvDelete(key) {
  if (!key) return;
  const db = await getDb();
  await db.runAsync('DELETE FROM kv_cache WHERE key = ?', [String(key)]);
}