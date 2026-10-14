import { getDb } from './db';

export async function cachePosts(posts) {
  const db = await getDb();
  const list = Array.isArray(posts) ? posts : [];
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM posts_cache');
    for (let i = 0; i < list.length; i++) {
      const post = list[i];
      await db.runAsync(
        'INSERT INTO posts_cache (id, position, data, updated_at) VALUES (?, ?, ?, ?)',
        [String(post.id), i, JSON.stringify(post), now]
      );
    }
  });
}

export async function getCachedPosts() {
  const db = await getDb();
  const rows = await db.getAllAsync('SELECT data FROM posts_cache ORDER BY position ASC');
  if (!rows || rows.length === 0) return null;
  return rows.map((r) => JSON.parse(r.data));
}

export async function patchCachedPost(postId, patch) {
  const db = await getDb();
  const row = await db.getFirstAsync('SELECT data FROM posts_cache WHERE id = ?', [String(postId)]);
  if (!row) return;
  const merged = { ...JSON.parse(row.data), ...patch };
  await db.runAsync('UPDATE posts_cache SET data = ?, updated_at = ? WHERE id = ?', [
    JSON.stringify(merged),
    Date.now(),
    String(postId),
  ]);
}

export async function removeCachedPost(postId) {
  const db = await getDb();
  await db.runAsync('DELETE FROM posts_cache WHERE id = ?', [String(postId)]);
}

export async function clearPostsCache() {
  const db = await getDb();
  await db.runAsync('DELETE FROM posts_cache');
}