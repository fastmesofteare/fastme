import AsyncStorage from '@react-native-async-storage/async-storage';

const PROFILE_CACHE_KEY = 'fastme_cached_profile';
const CONVERSATIONS_CACHE_KEY = 'fastme_cached_conversations';
const UNREAD_COUNTS_CACHE_KEY = 'fastme_unread_counts';
const POSTS_CACHE_KEY = 'fastme_cached_posts';
const COMMENTS_CACHE_PREFIX = 'fastme_cached_comments_';

export async function getProfileFromStorage() {
  try {
    const json = await AsyncStorage.getItem(PROFILE_CACHE_KEY);
    return json ? JSON.parse(json) : null;
  } catch (error) {
    console.warn('getProfileFromStorage error:', error.message);
    return null;
  }
}

export async function saveProfileToStorage(profile) {
  if (!profile) return;
  try {
    await AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profile));
  } catch (error) {
    console.warn('saveProfileToStorage error:', error.message);
    throw error;
  }
}

export async function clearProfileFromStorage() {
  try {
    await AsyncStorage.removeItem(PROFILE_CACHE_KEY);
  } catch (error) {
    console.warn('clearProfileFromStorage error:', error.message);
  }
}

// --- Conversation-list preview cache -----------------------------------
// ChatListScreen shows this instantly on mount (before the network fetch
// resolves) and rewrites it on every realtime update, so the chat list
// loads fast and stays in sync without waiting on Supabase every time.
// Single shared key by design — ChatListScreen already guards which user
// it's allowed to trust via CACHE_OWNER_KEY before reading this.

export async function getConversationsFromStorage() {
  try {
    const json = await AsyncStorage.getItem(CONVERSATIONS_CACHE_KEY);
    return json ? JSON.parse(json) : null;
  } catch (error) {
    console.warn('getConversationsFromStorage error:', error.message);
    return null;
  }
}

export async function saveConversationsToStorage(conversations) {
  try {
    await AsyncStorage.setItem(CONVERSATIONS_CACHE_KEY, JSON.stringify(conversations || []));
  } catch (error) {
    console.warn('saveConversationsToStorage error:', error.message);
    throw error;
  }
}


export async function getUnreadCountsFromStorage() {
  try {
    const json = await AsyncStorage.getItem(UNREAD_COUNTS_CACHE_KEY);
    return json ? JSON.parse(json) : {};
  } catch (error) {
    console.warn('getUnreadCountsFromStorage error:', error.message);
    return {};
  }
}

export async function saveUnreadCountsToStorage(counts) {
  try {
    await AsyncStorage.setItem(UNREAD_COUNTS_CACHE_KEY, JSON.stringify(counts || {}));
  } catch (error) {
    console.warn('saveUnreadCountsToStorage error:', error.message);
    throw error;
  }
}

// --- News feed (posts) cache ---------------------------------------------
// PostsScreen shows this instantly on mount, before the (now-batched)
// network fetch resolves, so the feed isn't a blank spinner every open.

export async function getPostsFromStorage() {
  try {
    const json = await AsyncStorage.getItem(POSTS_CACHE_KEY);
    return json ? JSON.parse(json) : null;
  } catch (error) {
    console.warn('getPostsFromStorage error:', error.message);
    return null;
  }
}

export async function savePostsToStorage(posts) {
  try {
    await AsyncStorage.setItem(POSTS_CACHE_KEY, JSON.stringify(posts || []));
  } catch (error) {
    console.warn('savePostsToStorage error:', error.message);
    throw error;
  }
}

// --- Post-comments cache ---------------------------------------------------
// Keyed per post so opening comments on post A never shows post B's cache.

export async function getCommentsFromStorage(postId) {
  if (!postId) return null;
  try {
    const json = await AsyncStorage.getItem(COMMENTS_CACHE_PREFIX + postId);
    return json ? JSON.parse(json) : null;
  } catch (error) {
    console.warn('getCommentsFromStorage error:', error.message);
    return null;
  }
}

export async function saveCommentsToStorage(postId, comments) {
  if (!postId) return;
  try {
    await AsyncStorage.setItem(COMMENTS_CACHE_PREFIX + postId, JSON.stringify(comments || []));
  } catch (error) {
    console.warn('saveCommentsToStorage error:', error.message);
    throw error;
  }
}