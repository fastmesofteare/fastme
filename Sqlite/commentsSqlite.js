import { getDb } from './db';

export async function cacheComments(postId, comments) {
  if (!postId) return;
  const db = await getDb();
  const list = Array.isArray(comments) ? comments : [];
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM comments_cache WHERE post_id = ?', [String(postId)]);
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c || !c.id) continue; // Skip invalid items

      // Ensure comment property is safely handled as a string
      const safeComment = {
        ...c,
        comment: typeof c.comment === 'string' ? c.comment.trim() : (c.comment ?? ''),
      };

      await db.runAsync(
        'INSERT INTO comments_cache (id, post_id, position, data, updated_at) VALUES (?, ?, ?, ?, ?)',
        [String(c.id), String(postId), i, JSON.stringify(safeComment), now]
      );
    }
  });
}

export async function getCachedComments(postId) {
  if (!postId) return null;
  const db = await getDb();
  const rows = await db.getAllAsync(
    'SELECT data FROM comments_cache WHERE post_id = ? ORDER BY position ASC',
    [String(postId)]
  );
  if (!rows || rows.length === 0) return null;

  return rows
    .map((r) => {
      try {
        return JSON.parse(r.data);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export async function patchCachedComment(postId, commentId, patch) {
  if (!postId || !commentId) return;
  const db = await getDb();
  const row = await db.getFirstAsync(
    'SELECT data FROM comments_cache WHERE post_id = ? AND id = ?',
    [String(postId), String(commentId)]
  );
  if (!row) return;

  try {
    const existing = JSON.parse(row.data);
    const merged = { ...existing, ...patch };
    await db.runAsync(
      'UPDATE comments_cache SET data = ?, updated_at = ? WHERE post_id = ? AND id = ?',
      [JSON.stringify(merged), Date.now(), String(postId), String(commentId)]
    );
  } catch (err) {
    console.warn('Error patching cached comment:', err);
  }
}

export async function clearCommentsCache(postId) {
  if (!postId) return;
  const db = await getDb();
  await db.runAsync('DELETE FROM comments_cache WHERE post_id = ?', [String(postId)]);
}