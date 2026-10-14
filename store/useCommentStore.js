// store/useCommentStore.js
import { create } from 'zustand';
import { supabase } from '../confi/supabase';
import { saveCommentsToCache, getCommentsFromCache } from '../utils/dbService';

/**
 * Collect unique user ids from a flat comments array
 */
const collectUserIds = (comments = []) => {
  const ids = new Set();
  (comments || []).forEach((c) => {
    if (c && c.user_id) ids.add(c.user_id);
  });
  return Array.from(ids);
};

/**
 * Merge fetched profile objects into comments array.
 */
const mergeProfilesIntoComments = (comments = [], profileById = {}) => {
  return (comments || []).map((c) => ({
    ...c,
    profile: profileById[c.user_id] || c.profile || null,
    likes_count: Number(c.likes_count || 0),
    is_liked: !!(c.is_liked),
  }));
};

/**
 * Turn a flat list of comments into a nested tree
 */
const nestCommentReplies = (comments = []) => {
  const list = Array.isArray(comments) ? comments : [];
  const byId = {};
  list.forEach((c) => {
    if (!c) return;
    byId[c.id] = { ...c, replies: [] };
  });

  const roots = [];
  list.forEach((c) => {
    if (!c) return;
    const node = byId[c.id];
    const parentId = c.parent_id || null;
    if (parentId && byId[parentId]) {
      byId[parentId].replies.push(node);
    } else {
      roots.push(node);
    }
  });

  const byCreatedAt = (a, b) => new Date(a.created_at) - new Date(b.created_at);
  roots.forEach((r) => r.replies.sort(byCreatedAt));
  roots.sort(byCreatedAt);

  return roots;
};

/**
 * Ensure each comment has an up-to-date profile object with is_verified.
 */
async function ensureProfilesMerged(comments = []) {
  if (!Array.isArray(comments) || comments.length === 0) return comments;

  const toFetch = new Set();
  comments.forEach((c) => {
    if (!c) return;
    const prof = c.profile;
    if (!prof || typeof prof.is_verified === 'undefined') {
      if (c.user_id) toFetch.add(c.user_id);
    }
  });

  if (toFetch.size === 0) {
    return mergeProfilesIntoComments(comments, {});
  }

  const userIds = Array.from(toFetch);
  try {
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id, full_name, avatar_url, is_verified')
      .in('id', userIds);

    if (profilesError) {
      console.warn('ensureProfilesMerged: profiles fetch error', profilesError);
      return mergeProfilesIntoComments(comments, {});
    }

    const profileById = {};
    (profiles || []).forEach((p) => {
      profileById[p.id] = p;
    });

    return mergeProfilesIntoComments(comments, profileById);
  } catch (err) {
    console.error('ensureProfilesMerged unexpected error', err);
    return mergeProfilesIntoComments(comments, {});
  }
}

export const useCommentStore = create((set, get) => ({
  // UI
  showCommentsModal: false,
  selectedPost: null,

  // Comments data
  comments: [],
  commentText: '',
  loadingComments: false,
  postingComment: false,

  // Actions
  setShowCommentsModal: (v) => set({ showCommentsModal: v }),

  // 1. CRITICAL FIX: Instantly clear comments when switching or deselecting a post
  setSelectedPost: (post) => set({ 
    selectedPost: post, 
    comments: [], // Clears previous post comments immediately!
    commentText: '',
    loadingComments: !!post, // show loader right away, before the modal renders
  }),

  setCommentText: (text) => set({ commentText: text }),

  // Hydrate from local cache only (strictly for this postId)
  hydrateCommentsFromCache: async (postId, userId = null) => {
    if (!postId) {
      set({ comments: [] });
      return;
    }
    // Wipe comments before attempting cache hydration to prevent bleed-through
    set({ comments: [] });
    try {
      const cached = await getCommentsFromCache(postId, userId);
      // Double check that user hasn't switched posts while reading cache
      if (get().selectedPost?.id !== postId) return;

      if (!Array.isArray(cached) || cached.length === 0) {
        set({ comments: [] });
        return;
      }

      const merged = await ensureProfilesMerged(cached);
      const normalized = (merged || []).map((c) => ({
        ...c,
        likes_count: Number(c.likes_count || 0),
        is_liked: !!c.is_liked,
      }));

      if (get().selectedPost?.id === postId) {
        set({ comments: nestCommentReplies(normalized) });
      }
    } catch (err) {
      console.warn('hydrateCommentsFromCache error', err);
      set({ comments: [] });
    }
  },

  // Load fresh comments from server for this specific postId
  loadComments: async (postId, currentUserId = null) => {
    if (!postId) return;
    set({ loadingComments: true });

    try {
      const { data: commentsData, error: commentsError } = await supabase
        .from('post_comments')
        .select('id, post_id, user_id, parent_id, comment, created_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true })
        .limit(1000);

      if (commentsError) {
        console.error('loadComments supabase error', commentsError);
        set({ loadingComments: false });
        return;
      }

      // Check if user navigated away to another post during fetch
      if (get().selectedPost?.id && String(get().selectedPost.id) !== String(postId)) {
        set({ loadingComments: false });
        return;
      }

      const comments = Array.isArray(commentsData) ? commentsData : [];
      if (comments.length === 0) {
        set({ comments: [], loadingComments: false });
        try { await saveCommentsToCache(postId, [], currentUserId); } catch (_) {}
        return;
      }

      // Merge in profile data
      const merged = await ensureProfilesMerged(comments);

      // Fetch ALL likes for these comments so we can compute counts + which ones I liked
      const likesCountMap = {};
      const likedCommentIds = new Set();
      try {
        const commentIds = comments.map((c) => c.id);
        const { data: likeRows, error: likesErr } = await supabase
          .from('comment_likes')
          .select('comment_id, user_id')
          .in('comment_id', commentIds);

        if (likesErr) {
          console.warn('loadComments: error fetching likes', likesErr);
        } else {
          (likeRows || []).forEach((l) => {
            likesCountMap[l.comment_id] = (likesCountMap[l.comment_id] || 0) + 1;
            if (currentUserId && String(l.user_id) === String(currentUserId)) {
              likedCommentIds.add(l.comment_id);
            }
          });
        }
      } catch (e) {
        console.warn('loadComments: error fetching likes', e);
      }

      const finalComments = (merged || []).map((c) => ({
        ...c,
        likes_count: likesCountMap[c.id] || 0,
        is_liked: likedCommentIds.has(c.id),
      }));

      // Only apply to state if we are still on the same post
      if (get().selectedPost?.id && String(get().selectedPost.id) === String(postId)) {
        set({ comments: nestCommentReplies(finalComments), loadingComments: false });
      }

      try {
        await saveCommentsToCache(postId, finalComments, currentUserId);
      } catch (cacheErr) {}
    } catch (err) {
      console.error('Unexpected loadComments error', err);
      set({ loadingComments: false });
    }
  },

  // Post a new comment
  postComment: async (postId, userId, text, currentUserProfile = null) => {
    if (!postId || !userId || !text?.trim()) throw new Error('Missing comment data');
    set({ postingComment: true });

    try {
      const tempId = `local_${Date.now()}`;
      const now = new Date().toISOString();
      const optimistic = {
        id: tempId,
        post_id: postId,
        user_id: userId,
        comment: text.trim(),
        created_at: now,
        likes_count: 0,
        is_liked: false,
        profile: currentUserProfile || null,
        replies: [],
      };

      set((state) => {
        // Only append if still viewing the same post
        if (state.selectedPost?.id === postId) {
          return { comments: [...state.comments, optimistic], commentText: '' };
        }
        return { commentText: '' };
      });

      const { data, error } = await supabase
        .from('post_comments')
        .insert([{
          post_id: postId,
          user_id: userId,
          comment: text.trim(),
        }])
        .select()
        .single();

      if (error) throw error;

      const serverItem = {
        ...data,
        profile: currentUserProfile || null,
        likes_count: 0,
        is_liked: false,
        replies: [],
      };

      set((state) => {
        if (state.selectedPost?.id === postId) {
          const list = state.comments.map((c) => (String(c.id) === String(tempId) ? serverItem : c));
          return { comments: list };
        }
        return state;
      });

      // Send comment notification
      try {
        const { data: post } = await supabase
          .from('posts')
          .select('user_id')
          .eq('id', postId)
          .maybeSingle();

        if (post?.user_id && post.user_id !== userId) {
          const { sendPostNotification } = await import('../services/postNotification');
          sendPostNotification({
            type: 'comment',
            recipientId: post.user_id,
            actorId: userId,
            postId: postId,
            commentId: serverItem.id,
            message: text.trim(),
          }).catch(() => {});
        }
      } catch (notifErr) {}

      return serverItem;
    } catch (err) {
      console.error('postComment error:', err);
      throw err;
    } finally {
      set({ postingComment: false });
    }
  },

  // Toggle comment like
  toggleCommentLike: async (commentId, userId) => {
    if (!commentId || !userId) return;
    const state = get();
    
    // Find comment in roots or replies
    let target = null;
    for (const c of state.comments) {
      if (String(c.id) === String(commentId)) {
        target = c;
        break;
      }
      const foundReply = (c.replies || []).find((r) => String(r.id) === String(commentId));
      if (foundReply) {
        target = foundReply;
        break;
      }
    }

    if (!target) return;

    const currentlyLiked = !!target.is_liked;
    const newLikesCount = Math.max(0, Number(target.likes_count || 0) + (currentlyLiked ? -1 : 1));

    const updater = (item) => {
      if (String(item.id) === String(commentId)) {
        return { ...item, is_liked: !currentlyLiked, likes_count: newLikesCount };
      }
      if (item.replies && item.replies.length > 0) {
        return { ...item, replies: item.replies.map(updater) };
      }
      return item;
    };

    set({ comments: state.comments.map(updater) });

    try {
      if (!currentlyLiked) {
        await supabase.from('comment_likes').insert({
          comment_id: commentId,
          user_id: userId,
        });
      } else {
        await supabase
          .from('comment_likes')
          .delete()
          .eq('comment_id', commentId)
          .eq('user_id', userId);
      }
    } catch (err) {
      console.error('toggleCommentLike error:', err);
      set({ comments: state.comments }); // roll back optimistic update
    }
  },

  reset: () => set({
    comments: [],
    commentText: '',
    loadingComments: false,
    postingComment: false,
    showCommentsModal: false,
    selectedPost: null,
  }),
}));