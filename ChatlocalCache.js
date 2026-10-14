// localCache.js
// Tiny synchronous in-memory cache used to supply immediate conversation previews
// and cached messages at navigation time.

const conversationsByUser = new Map(); // key: userId -> Array of conversation previews
const messagesByOther = new Map(); // key: otherId -> Array of messages (ordered asc)

/**
 * Conversations
 */
export function setConversationsForUser(userId, convs = []) {
  if (!userId) return;
  conversationsByUser.set(String(userId), convs);
}

export function getConversationsForUser(userId) {
  if (!userId) return [];
  return conversationsByUser.get(String(userId)) || [];
}

/**
 * Messages cached by otherId (thread key).
 * If you have multi-account runtime, change keys to `${userId}:${otherId}`.
 */
export function setMessagesForOther(otherId, messages = []) {
  if (!otherId) return;
  messagesByOther.set(String(otherId), messages);
}

export function getMessagesForOther(otherId) {
  if (!otherId) return [];
  return messagesByOther.get(String(otherId)) || [];
}

export function clearAllLocalCache() {
  conversationsByUser.clear();
  messagesByOther.clear();
}