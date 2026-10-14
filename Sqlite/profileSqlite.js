import * as SQLite from 'expo-sqlite';

let db;

export const initProfileDB = async () => {
  try {
    db = await SQLite.openDatabaseAsync('fastme_profile.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY NOT NULL,
        full_name TEXT,
        email TEXT,
        phone TEXT,
        profession TEXT,
        date_of_birth TEXT,
        gender TEXT,
        bio TEXT,
        avatar_url TEXT,
        cover_url TEXT,
        is_verified INTEGER,
        is_provider INTEGER,
        country TEXT,
        state TEXT,
        local_government_area TEXT,
        updated_at TEXT
      );
      CREATE TABLE IF NOT EXISTS user_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        image_url TEXT NOT NULL
      );
    `);
  } catch (error) {
    console.error('Failed to initialize Profile SQLite DB:', error);
  }
};

export const saveProfileToSqlite = async (profile) => {
  if (!profile || !profile.id) return;
  try {
    if (!db) db = await SQLite.openDatabaseAsync('fastme_profile.db');
    await db.runAsync(
      `INSERT OR REPLACE INTO profiles (
        id, full_name, email, phone, profession, date_of_birth, gender, bio, avatar_url, cover_url, is_verified, is_provider, country, state, local_government_area, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        profile.id,
        profile.full_name || null,
        profile.email || null,
        profile.phone || null,
        profile.profession || null,
        profile.date_of_birth || null,
        profile.gender || null,
        profile.bio || null,
        profile.avatar_url || null,
        profile.cover_url || null,
        profile.is_verified ? 1 : 0,
        profile.is_provider ? 1 : 0,
        profile.country || null,
        profile.state || null,
        profile.local_government_area || null,
        profile.updated_at || new Date().toISOString(),
      ]
    );
  } catch (error) {
    console.error('Error saving profile to SQLite:', error);
  }
};

export const getProfileFromSqlite = async (userId) => {
  try {
    if (!db) db = await SQLite.openDatabaseAsync('fastme_profile.db');
    const result = await db.getFirstAsync('SELECT * FROM profiles WHERE id = ?;', [userId]);
    if (!result) return null;
    return {
      ...result,
      is_verified: Boolean(result.is_verified),
      is_provider: Boolean(result.is_provider),
    };
  } catch (error) {
    console.error('Error fetching profile from SQLite:', error);
    return null;
  }
};

export const savePhotosToSqlite = async (userId, photoUrls) => {
  try {
    if (!db) db = await SQLite.openDatabaseAsync('fastme_profile.db');
    await db.runAsync('DELETE FROM user_photos WHERE user_id = ?;', [userId]);
    for (const url of photoUrls) {
      await db.runAsync('INSERT INTO user_photos (user_id, image_url) VALUES (?, ?);', [userId, url]);
    }
  } catch (error) {
    console.error('Error caching photos in SQLite:', error);
  }
};

export const getPhotosFromSqlite = async (userId) => {
  try {
    if (!db) db = await SQLite.openDatabaseAsync('fastme_profile.db');
    const rows = await db.getAllAsync('SELECT image_url FROM user_photos WHERE user_id = ?;', [userId]);
    return rows.map((r) => r.image_url);
  } catch (error) {
    console.error('Error getting photos from SQLite:', error);
    return [];
  }
};