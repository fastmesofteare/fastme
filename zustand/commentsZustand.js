import { create } from 'zustand';
import { supabase } from '../confi/supabase';
import {
  cacheComments,
  getCachedComments,
  patchCachedComment,
} from '../Sqlite/commentsSqlite';

export const useCommentsStore = create((set, get) => ({
  comments: [],
  loadingComments: false,
  postingComment: false,
  selectedPost: null,
  showCommentsModal: false,
  commentText: '',

  setComments: (comments) => set({ comments: Array.isArray(comments) ? comments : [] }),
  setSelectedPost: (selectedPost) => set({ selectedPost }),
  setShowCommentsModal: (showCommentsModal) => set({ showCommentsModal }),
  setCommentText: (commentText) => set({ commentText: commentText ?? '' }),

  hydrateCommentsFromCache: async (postId) => {
    if (!postId) return;
    try {
      const cached = await getCachedComments(postId);
      set({ comments: cached || [] });
    } catch (e) {
      console.warn('Failed hydrating comments from SQLite:', e?.message || e);
    }
  },

  loadComments: async (postId, currentUserId) => {
    if (!postId) return;
    set({ loadingComments: true });
    try {
      const { data, error } = await supabase
        .from('post_comments')
        .select(`
          id,
          post_id,
          user_id,
          comment,
          created_at,
          profile:profiles (id, full_name, avatar_url, is_verified)
        `)
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      if (error) throw error;

      const commentIds = (data || []).map((c) => c.id);

      let likesMap = {};
      if (commentIds.length > 0) {
        const { data: likesData } = await supabase
          .from('comment_likes')
          .select('comment_id, user_id')
          .in('comment_id', commentIds);

        (likesData || []).forEach((l) => {
          if (!likesMap[l.comment_id]) likesMap[l.comment_id] = { count: 0, isLiked: false };
          likesMap[l.comment_id].count += 1;
          if (l.user_id === currentUserId) likesMap[l.comment_id].isLiked = true;
        });
      }

      const formatted = (data || []).map((item) => ({
        ...item,
        likes_count: likesMap[item.id]?.count || 0,
        is_liked: likesMap[item.id]?.isLiked || false,
      }));

      set({ comments: formatted, loadingComments: false });
      await cacheComments(postId, formatted);
    } catch (err) {
      console.error('loadComments error:', err?.message || err);
      set({ loadingComments: false });
    }
  },

  toggleCommentLike: async (commentId, userId) => {
    if (!userId || !commentId) return;
    const comments = get().comments;
    const target = comments.find((c) => c.id === commentId);
    if (!target) return;

    const nextLiked = !target.is_liked;
    const nextCount = Math.max(0, (target.likes_count || 0) + (nextLiked ? 1 : -1));

    const updated = comments.map((c) =>
      c.id === commentId ? { ...c, is_liked: nextLiked, likes_count: nextCount } : c
    );

    set({ comments: updated });
    await patchCachedComment(target.post_id, commentId, {
      is_liked: nextLiked,
      likes_count: nextCount,
    });

    try {
      if (nextLiked) {
        await supabase.from('comment_likes').insert({ comment_id: commentId, user_id: userId });
      } else {
        await supabase
          .from('comment_likes')
          .delete()
          .eq('comment_id', commentId)
          .eq('user_id', userId);
      }
    } catch (err) {
      set({ comments });
      await patchCachedComment(target.post_id, commentId, {
        is_liked: target.is_liked,
        likes_count: target.likes_count,
      });
      console.error('toggleCommentLike error:', err?.message || err);
    }
  },

  postComment: async (postId, userId, text, currentUserProfile) => {
    // Safely parse text and fallback to store state without crashing on trim
    const rawText = text ?? get().commentText ?? '';
    const cleanText = typeof rawText === 'string' ? rawText.trim() : '';

    if (!cleanText || !postId || !userId) return;

    set({ postingComment: true });
    try {
      const { data, error } = await supabase
        .from('post_comments')
        .insert({ post_id: postId, user_id: userId, comment: cleanText })
        .select(`
          id,
          post_id,
          user_id,
          comment,
          created_at,
          profile:profiles (id, full_name, avatar_url, is_verified)
        `)
        .single();

      if (error) throw error;

      const newComment = {
        ...data,
        profile: data?.profile || currentUserProfile,
        likes_count: 0,
        is_liked: false,
      };

      const updated = [...get().comments, newComment];
      set({ comments: updated, commentText: '', postingComment: false });
      await cacheComments(postId, updated);
    } catch (err) {
      set({ postingComment: false });
      console.error('postComment error:', err?.message || err);
      throw err;
    }
  },
}));