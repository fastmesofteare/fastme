import { create } from 'zustand';
import { supabase } from '../confi/supabase';

export const usePostStore = create((set, get) => ({
  // State
  posts: [],
  loading: false,
  refreshing: false,
  error: null,

  // Post creation
  postCaption: '',
  postImage: null,
  uploadingPost: false,

  // Menu
  menuPostId: null,

  // Edit modal
  showEditModal: false,
  editingPost: null,
  editCaption: '',
  savingEdit: false,

  // Gallery
  showGallery: false,
  galleryPhotos: [],

  // Actions
  setPosts: (posts) => set({ posts }),
  setLoading: (loading) => set({ loading }),
  setRefreshing: (refreshing) => set({ refreshing }),
  setError: (error) => set({ error }),
  setPostCaption: (caption) => set({ postCaption: caption }),
  setPostImage: (image) => set({ postImage: image }),
  setUploadingPost: (uploading) => set({ uploadingPost: uploading }),
  setMenuPostId: (id) => set({ menuPostId: id }),
  setShowEditModal: (show) => set({ showEditModal: show }),
  setEditingPost: (post) => set({ editingPost: post }),
  setEditCaption: (caption) => set({ editCaption: caption }),
  setSavingEdit: (saving) => set({ savingEdit: saving }),
  setShowGallery: (show) => set({ showGallery: show }),
  setGalleryPhotos: (photos) => set({ galleryPhotos: photos }),

  // Load posts
  loadPosts: async (userId) => {
    set({ loading: true, error: null });
    try {
      const { data: postsData, error: postsError } = await supabase
        .from('posts')
        .select('id, caption, image_url, created_at, user_id')
        .order('created_at', { ascending: false })
        .limit(50);

      if (postsError) throw postsError;

      const postsWithProfiles = await Promise.all(
        (postsData || []).map(async (post) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, bio')
            .eq('id', post.user_id)
            .maybeSingle();

          const { count: likesCount } = await supabase
            .from('post_likes')
            .select('*', { count: 'exact', head: true })
            .eq('post_id', post.id);

          const { count: commentsCount } = await supabase
            .from('post_comments')
            .select('*', { count: 'exact', head: true })
            .eq('post_id', post.id);

          const { data: userLike } = await supabase
            .from('post_likes')
            .select('id')
            .eq('post_id', post.id)
            .eq('user_id', userId)
            .maybeSingle();

          const { data: userSave } = await supabase
            .from('saved_posts')
            .select('id')
            .eq('post_id', post.id)
            .eq('user_id', userId)
            .maybeSingle();

          return {
            ...post,
            profile,
            likesCount: likesCount || 0,
            commentsCount: commentsCount || 0,
            isLiked: !!userLike,
            isSaved: !!userSave,
          };
        })
      );

      set({ posts: postsWithProfiles, loading: false });
    } catch (error) {
      console.error('Error loading posts:', error);
      set({ error: error.message, loading: false });
    }
  },

  // Like post
  likePost: async (postId, isLiked, userId) => {
    const posts = get().posts;
    const updatedPosts = posts.map(p =>
      p.id === postId
        ? { ...p, isLiked: !isLiked, likesCount: isLiked ? p.likesCount - 1 : p.likesCount + 1 }
        : p
    );
    set({ posts: updatedPosts });

    try {
      if (isLiked) {
        const { error } = await supabase
          .from('post_likes')
          .delete()
          .eq('post_id', postId)
          .eq('user_id', userId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('post_likes').insert({
          post_id: postId,
          user_id: userId,
        });
        if (error) throw error;
      }
    } catch (error) {
      console.error('Error toggling like:', error);
      // Revert on error
      set({ posts });
      throw error;
    }
  },

  // Save post
  savePost: async (postId, isSaved, userId) => {
    const posts = get().posts;
    const updatedPosts = posts.map(p =>
      p.id === postId ? { ...p, isSaved: !isSaved } : p
    );
    set({ posts: updatedPosts });

    try {
      if (isSaved) {
        const { error } = await supabase
          .from('saved_posts')
          .delete()
          .eq('post_id', postId)
          .eq('user_id', userId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('saved_posts').insert({
          post_id: postId,
          user_id: userId,
        });
        if (error) throw error;
      }
    } catch (error) {
      console.error('Error saving post:', error);
      set({ posts });
      throw error;
    }
  },

  // Delete post
  deletePost: async (postId, userId) => {
    const posts = get().posts;
    try {
      const { error } = await supabase
        .from('posts')
        .delete()
        .eq('id', postId)
        .eq('user_id', userId);

      if (error) throw error;
      set({ posts: posts.filter(p => p.id !== postId) });
    } catch (error) {
      console.error('Error deleting post:', error);
      throw error;
    }
  },

  // Reset
  reset: () => set({
    posts: [],
    postCaption: '',
    postImage: null,
    menuPostId: null,
    showEditModal: false,
    editingPost: null,
    editCaption: '',
  }),
}));