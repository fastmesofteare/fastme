// Sqlite/requestSqlite.js
import * as SQLite from 'expo-sqlite';

let db = null;

const getDB = async () => {
  if (!db) {
    db = await SQLite.openDatabaseAsync('fastme_requests.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT,
        provider_id TEXT,
        status TEXT,
        service TEXT,
        data TEXT,
        updated_at TEXT
      );
    `);
  }
  return db;
};

export const upsertRequests = async (requestsList) => {
  try {
    const database = await getDB();
    for (const item of requestsList) {
      await database.runAsync(
        `INSERT OR REPLACE INTO requests (id, user_id, provider_id, status, service, data, updated_at) 
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        [
          String(item.id),
          item.user_id || '',
          item.provider_id || '',
          item.status || '',
          item.service || '',
          JSON.stringify(item),
          new Date().toISOString(),
        ]
      );
    }
  } catch (error) {
    console.error('Error upserting requests into SQLite:', error);
  }
};

export const setRequestStatus = async (bookingId, status, updatedBooking = null) => {
  try {
    const database = await getDB();
    if (updatedBooking) {
      await upsertRequests([updatedBooking]);
    } else {
      await database.runAsync(
        `UPDATE requests SET status = ?, updated_at = ? WHERE id = ?;`,
        [status, new Date().toISOString(), String(bookingId)]
      );
    }
  } catch (error) {
    console.error('Error updating status in SQLite:', error);
  }
};

export const getRequestsForUser = async (userId) => {
  try {
    if (!userId || userId === 'undefined') return [];
    const database = await getDB();
    const rows = await database.getAllAsync(
      `SELECT data FROM requests WHERE user_id = ? OR provider_id = ? ORDER BY updated_at DESC;`,
      [String(userId), String(userId)]
    );
    return rows.map((r) => JSON.parse(r.data));
  } catch (error) {
    console.error('Error getting requests from SQLite:', error);
    return [];
  }
};

const listeners = new Set();

export const onRequestChange = (callback) => {
  listeners.add(callback);
  return () => listeners.delete(callback);
};

export const notifyRequestChange = (data) => {
  listeners.forEach((listener) => {
    try {
      listener(data);
    } catch (e) {
      console.warn('Error in requestSqlite listener:', e);
    }
  });
};