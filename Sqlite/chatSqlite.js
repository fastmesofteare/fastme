// Sqlite/chatSqlite.js
import * as SQLite from 'expo-sqlite';

const DB_NAME = 'fastme_chat_cache.db';

// SQLite allows 999 bound variables per statement; 80 rows * 5 columns = 400.
const ROWS_PER_INSERT = 80;
const MAX_CACHED_MESSAGES_PER_THREAD = 200;

let dbPromise = null;

async function getDb() {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbPromise;
}

// One exec call for the whole schema (was 4 separate awaits). WAL makes writes cheaper and lets
// reads happen while a write is in flight.
const SCHEMA = `
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS conversations_cache (
    user_id TEXT NOT NULL,
    other_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    last_time INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, other_id)
  );

  CREATE INDEX IF NOT EXISTS idx_conversations_cache_user
  ON conversations_cache (user_id, last_time DESC);

  CREATE TABLE IF NOT EXISTS chat_messages_cache (
    user_id TEXT NOT NULL,
    other_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, other_id, message_id)
  );

  CREATE INDEX IF NOT EXISTS idx_chat_messages_cache_thread
  ON chat_messages_cache (user_id, other_id, created_at DESC);
`;

let initPromise = null;

export function initChatDb() {
  if (!initPromise) {
    initPromise = (async () => {
      const db = await getDb();
      await db.execAsync(SCHEMA);
      return db;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

// Writes run one at a time so a "replace the whole thread" write can never interleave with
// another one (this is what the old per-row loop could not guarantee).
let writeQueue = Promise.resolve();
function enqueueWrite(task) {
  const run = writeQueue.then(task);
  writeQueue = run.catch(() => {});
  return run;
}

// Multi-row upsert: one statement per ~80 rows instead of one await per row.
async function upsertRows(db, table, columns, rows) {
  const rowPlaceholder = `(${columns.map(() => '?').join(', ')})`;
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    const chunk = rows.slice(i, i + ROWS_PER_INSERT);
    await db.runAsync(
      `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES ${chunk
        .map(() => rowPlaceholder)
        .join(', ')};`,
      chunk.flat()
    );
  }
}

const toMillis = (value, fallback) => {
  if (!value) return fallback;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : fallback;
};

// ============================================================
// CONVERSATIONS
// ============================================================

// Replaces the user's cached conversation list with exactly `conversations`.
// An empty array now clears the cache (before, it returned early, so a deleted
// conversation could come back from SQLite).
export function cacheConversations(userId, conversations) {
  if (!userId || !Array.isArray(conversations)) return Promise.resolve();

  return enqueueWrite(async () => {
    try {
      const db = await initChatDb();
      const now = Date.now();

      const rows = [];
      for (const conv of conversations) {
        const otherId = conv?.otherId || conv?.id;
        if (!otherId) continue;
        rows.push([
          userId,
          String(otherId),
          JSON.stringify(conv),
          toMillis(conv?.lastTime, 0),
          now,
        ]);
      }

      if (rows.length === 0) {
        await db.runAsync('DELETE FROM conversations_cache WHERE user_id = ?;', [userId]);
        return;
      }

      // Insert first, delete leftovers after, so a reader never sees a half-empty list.
      await upsertRows(
        db,
        'conversations_cache',
        ['user_id', 'other_id', 'payload', 'last_time', 'updated_at'],
        rows
      );

      const ids = rows.map((r) => r[1]);
      if (ids.length <= 900) {
        await db.runAsync(
          `DELETE FROM conversations_cache
           WHERE user_id = ? AND other_id NOT IN (${ids.map(() => '?').join(',')});`,
          [userId, ...ids]
        );
      }
    } catch (err) {
      console.warn('cacheConversations error:', err.message);
    }
  });
}

export function upsertCachedConversation(userId, conversation) {
  const otherId = conversation?.otherId || conversation?.id;
  if (!userId || !otherId) return Promise.resolve();

  return enqueueWrite(async () => {
    try {
      const db = await initChatDb();
      await upsertRows(
        db,
        'conversations_cache',
        ['user_id', 'other_id', 'payload', 'last_time', 'updated_at'],
        [
          [
            userId,
            String(otherId),
            JSON.stringify(conversation),
            toMillis(conversation?.lastTime, 0),
            Date.now(),
          ],
        ]
      );
    } catch (err) {
      console.warn('upsertCachedConversation error:', err.message);
    }
  });
}

export async function getCachedConversations(userId) {
  if (!userId) return [];

  try {
    const db = await initChatDb();
    const rows = await db.getAllAsync(
      `SELECT payload FROM conversations_cache
       WHERE user_id = ?
       ORDER BY last_time DESC;`,
      [userId]
    );

    const conversations = [];
    for (const row of rows) {
      try {
        const conv = JSON.parse(row.payload);
        // A "typing..." flag must never be restored from disk.
        conversations.push(conv?.isTyping ? { ...conv, isTyping: false } : conv);
      } catch (e) {
        // Skip corrupted
      }
    }
    return conversations;
  } catch (err) {
    console.warn('getCachedConversations error:', err.message);
    return [];
  }
}

export function deleteCachedConversation(userId, otherId) {
  if (!userId || !otherId) return Promise.resolve();
  return enqueueWrite(async () => {
    try {
      const db = await initChatDb();
      await db.runAsync('DELETE FROM conversations_cache WHERE user_id = ? AND other_id = ?;', [
        userId,
        String(otherId),
      ]);
    } catch (err) {
      console.warn('deleteCachedConversation error:', err.message);
    }
  });
}

// ============================================================
// MESSAGES
// ============================================================

// Replaces the cached copy of one thread with exactly `messages`.
// An empty array now wipes the thread (before, it returned early, which is why a cleared
// chat came back from the cache).
export function cacheMessages(userId, otherId, messages) {
  if (!userId || !otherId || !Array.isArray(messages)) return Promise.resolve();

  return enqueueWrite(async () => {
    try {
      const db = await initChatDb();

      const rows = [];
      for (const msg of messages.slice(-MAX_CACHED_MESSAGES_PER_THREAD)) {
        if (!msg?.id) continue;
        rows.push([
          userId,
          String(otherId),
          String(msg.id),
          JSON.stringify(msg),
          toMillis(msg.created_at, Date.now()),
        ]);
      }

      if (rows.length === 0) {
        await db.runAsync('DELETE FROM chat_messages_cache WHERE user_id = ? AND other_id = ?;', [
          userId,
          String(otherId),
        ]);
        return;
      }

      await upsertRows(
        db,
        'chat_messages_cache',
        ['user_id', 'other_id', 'message_id', 'payload', 'created_at'],
        rows
      );

      const ids = rows.map((r) => r[2]);
      await db.runAsync(
        `DELETE FROM chat_messages_cache
         WHERE user_id = ? AND other_id = ? AND message_id NOT IN (${ids.map(() => '?').join(',')});`,
        [userId, String(otherId), ...ids]
      );
    } catch (err) {
      console.warn('cacheMessages error:', err.message);
    }
  });
}

// Newest `limit` messages of a thread, oldest first.
export async function getCachedMessages(userId, otherId, limit = 60) {
  if (!userId || !otherId) return [];

  try {
    const db = await initChatDb();
    const rows = await db.getAllAsync(
      `SELECT payload FROM chat_messages_cache
       WHERE user_id = ? AND other_id = ?
       ORDER BY created_at DESC
       LIMIT ?;`,
      [userId, String(otherId), limit]
    );

    const messages = [];
    for (let i = rows.length - 1; i >= 0; i--) {
      try {
        messages.push(JSON.parse(rows[i].payload));
      } catch (e) {
        // Skip corrupted
      }
    }
    return messages;
  } catch (err) {
    console.warn('getCachedMessages error:', err.message);
    return [];
  }
}

// Wipes one thread from the device (used by "Clear chat" and "Delete conversation").
export function deleteCachedThread(userId, otherId) {
  if (!userId || !otherId) return Promise.resolve();
  return enqueueWrite(async () => {
    try {
      const db = await initChatDb();
      await db.runAsync('DELETE FROM chat_messages_cache WHERE user_id = ? AND other_id = ?;', [
        userId,
        String(otherId),
      ]);
    } catch (err) {
      console.warn('deleteCachedThread error:', err.message);
    }
  });
}

export function clearChatCache(userId) {
  return enqueueWrite(async () => {
    try {
      const db = await initChatDb();
      if (userId) {
        await db.runAsync('DELETE FROM conversations_cache WHERE user_id = ?;', [userId]);
        await db.runAsync('DELETE FROM chat_messages_cache WHERE user_id = ?;', [userId]);
      } else {
        await db.runAsync('DELETE FROM conversations_cache;');
        await db.runAsync('DELETE FROM chat_messages_cache;');
      }
    } catch (err) {
      console.warn('clearChatCache error:', err.message);
    }
  });
}