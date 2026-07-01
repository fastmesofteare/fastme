import { create } from 'zustand';
import { supabase } from '../confi/supabase';

export const useCommentStore = create((set, get) => ({
  // State
  showCommentsModal: false,
  selectedPost: null,
  comments: [],
  commentText: '',
  loadingComments: false,
  postingComment: false,
  error: null,

  // Actions
  setShowCommentsModal: (show) => set({ showCommentsModal: show }),
  setSelectedPost: (post) => set({ selectedPost: post }),
  setComments: (comments) => set({ comments }),
  setCommentText: (text) => set({ commentText: text }),
  setLoadingComments: (loading) => set({ loadingComments: loading }),
  setPostingComment: (posting) => set({ postingComment: posting }),
  setError: (error) => set({ error }),

  // Load comments
  loadComments: async (postId) => {
    set({ loadingComments: true, error: null });
    try {
      const { data: commentsData, error: commentsError } = await supabase
        .from('post_comments')
        .select('id, comment, created_at, user_id')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      if (commentsError) throw commentsError;

      const { data: repliesData, error: repliesError } = await supabase
        .from('reply_comments')
        .select('id, reply_text, created_at, user_id, comment_id')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      if (repliesError) throw repliesError;

      const commentsWithProfiles = await Promise.all(
        (commentsData || []).map(async (comment) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url')
            .eq('id', comment.user_id)
            .maybeSingle();
          return { ...comment, profile };
        })
      );

      const repliesWithProfiles = await Promise.all(
        (repliesData || []).map(async (reply) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url')
            .eq('id', reply.user_id)
            .maybeSingle();
          return { ...reply, profile };
        })
      );

      const commentsWithReplies = commentsWithProfiles.map(comment => ({
        ...comment,
        replies: repliesWithProfiles.filter(r => r.comment_id === comment.id)
      }));

      set({ comments: commentsWithReplies, loadingComments: false });
    } catch (error) {
      console.error('Error loading comments:', error);
      set({ error: error.message, loadingComments: false });
    }
  },

  // Post comment
  postComment: async (postId, userId, text) => {
    set({ postingComment: true, error: null });
    try {
      const { data, error } = await supabase
        .from('post_comments')
        .insert({
          post_id: postId,
          user_id: userId,
          comment: text.trim(),
        })
        .select();

      if (error) throw error;

      set({ commentText: '', postingComment: false });
      return data;
    } catch (error) {
      console.error('Error posting comment:', error);
      set({ error: error.message, postingComment: false });
      throw error;
    }
  },

  // Reset
  reset: () => set({
    showCommentsModal: false,
    selectedPost: null,
    comments: [],
    commentText: '',
    error: null,
  }),
}));