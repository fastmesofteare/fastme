// store/usePostStore.js
import { create } from 'zustand';
import { supabase } from '../confi/supabase';
import {
  cachePosts,
  getCachedPosts,
  patchCachedPost,
  removeCachedPost,
} from '../Sqlite/newsSqlite';

// Helper function to shuffle post feed
const shuffleArray = (arr) => {
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

const POST_POOL_LIMIT = 150;

// Same rules as CompleteProfile's normalizeLgaForSearch, plus stripping separators/suffixes,
// so "Ikeja", "ikeja " and "Ikeja LGA" all compare as equal.
const normalizeLga = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/local government area|local government|\blga\b/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

export const usePostStore = create((set, get) => ({
  posts: [],
  loading: false,
  refreshing: false,
  postCaption: '',
  postImage: null,
  uploadingPost: false,
  menuPostId: null,
  showEditModal: false,
  editingPost: null,
  editCaption: '',
  savingEdit: false,
  showGallery: false,
  galleryPhotos: [],

  setPosts: (posts) => set({ posts: Array.isArray(posts) ? posts : [] }),
  setPostCaption: (postCaption) => set({ postCaption: postCaption ?? '' }),
  setPostImage: (postImage) => set({ postImage }),
  setUploadingPost: (uploadingPost) => set({ uploadingPost }),
  setMenuPostId: (menuPostId) => set({ menuPostId }),
  setShowEditModal: (showEditModal) => set({ showEditModal }),
  setEditingPost: (editingPost) => set({ editingPost }),
  setEditCaption: (editCaption) => set({ editCaption: editCaption ?? '' }),
  setSavingEdit: (savingEdit) => set({ savingEdit }),
  setShowGallery: (showGallery) => set({ showGallery }),
  setGalleryPhotos: (galleryPhotos) => set({ galleryPhotos: Array.isArray(galleryPhotos) ? galleryPhotos : [] }),

  hydratePostsFromCache: async () => {
    try {
      const cached = await getCachedPosts();
      if (cached && cached.length > 0) {
        set({ posts: cached });
      }
    } catch (e) {
      console.warn('Failed to hydrate posts from SQLite:', e?.message || e);
    }
  },

  loadPosts: async (userId) => {
    set({ loading: true });
    try {
      let viewerLga = '';

      if (userId) {
        const { data: viewerProfile } = await supabase
          .from('profiles')
          .select('lga_normalized, local_government_area')
          .eq('id', userId)
          .maybeSingle();

        viewerLga = normalizeLga(viewerProfile?.lga_normalized || viewerProfile?.local_government_area);
      }

      // 1. Fetch profiles to decide who is premium and who shares the viewer's LGA
      const { data: allProfiles, error: profileErr } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, bio, is_verified, lga_normalized, local_government_area');

      if (profileErr) throw profileErr;

      const profileById = {};
      const eligibleAuthorIds = new Set();

      (allProfiles || []).forEach((prof) => {
        profileById[prof.id] = prof;
        const authorLga = normalizeLga(prof.lga_normalized || prof.local_government_area);

        if (userId && String(prof.id) === String(userId)) {
          // Viewers always see their own posts
          eligibleAuthorIds.add(prof.id);
        } else if (prof.is_verified === true) {
          // Premium author -> nationwide
          eligibleAuthorIds.add(prof.id);
        } else if (viewerLga && authorLga && authorLga === viewerLga) {
          // Non-premium author -> only the same LGA
          eligibleAuthorIds.add(prof.id);
        }
      });

    const eligibleList = Array.from(eligibleAuthorIds);
    if (eligibleList.length === 0) {
      set({ posts: [], loading: false });
      await cachePosts([]);
      return;
    }

    // 2. Fetch posts from the eligible authors
    const { data: postsData, error: postsError } = await supabase
      .from('posts')
      .select('id, caption, image_url, created_at, user_id')
      .in('user_id', eligibleList)
      .order('created_at', { ascending: false })
      .limit(POST_POOL_LIMIT);

    if (postsError) throw postsError;

    const posts = postsData || [];
    if (posts.length === 0) {
      set({ posts: [], loading: false });
      await cachePosts([]);
      return;
    }

    const postIds = posts.map((p) => p.id);

    const queries = [
      supabase.from('post_likes').select('post_id').in('post_id', postIds),
      supabase.from('post_comments').select('id, post_id, user_id, comment, created_at').in('post_id', postIds).order('created_at', { ascending: false }),
    ];

    if (userId) {
      queries.push(
        supabase.from('post_likes').select('post_id').in('post_id', postIds).eq('user_id', userId)
      );
      queries.push(
        supabase.from('saved_posts').select('post_id').in('post_id', postIds).eq('user_id', userId)
      );
    } else {
      queries.push(Promise.resolve({ data: [] }));
      queries.push(Promise.resolve({ data: [] }));
    }

    const [
      { data: allLikes },
      { data: allComments },
      { data: userLikes },
      { data: userSaves },
    ] = await Promise.all(queries);

    const likesCountByPost = {};
    (allLikes || []).forEach((l) => {
      const pid = String(l.post_id);
      likesCountByPost[pid] = (likesCountByPost[pid] || 0) + 1;
    });

    const commentsCountByPost = {};
    const commentsByPost = {};
    (allComments || []).forEach((c) => {
      const pid = String(c.post_id);
      commentsCountByPost[pid] = (commentsCountByPost[pid] || 0) + 1;
      if (!commentsByPost[pid]) commentsByPost[pid] = [];
      commentsByPost[pid].push({
        ...c,
        profile: profileById[c.user_id] || null,
      });
    });

    const likedPostIds = new Set(
      userId && Array.isArray(userLikes)
        ? userLikes.map((l) => String(l.post_id))
        : []
    );

    const savedPostIds = new Set(
      userId && Array.isArray(userSaves)
        ? userSaves.map((s) => String(s.post_id))
        : []
    );

    const postsWithProfiles = posts.map((post) => {
      const pid = String(post.id);
      return {
        ...post,
        profile: profileById[post.user_id] || null,
        likesCount: likesCountByPost[pid] || 0,
        commentsCount: commentsCountByPost[pid] || 0,
        latest_comment: commentsByPost[pid]?.[0] || null,
        isLiked: likedPostIds.has(pid),
        isSaved: savedPostIds.has(pid),
      };
    });

    const shuffledPosts = shuffleArray(postsWithProfiles);
    set({ posts: shuffledPosts, loading: false });
    await cachePosts(shuffledPosts);
  } catch (err) {
    console.error('loadPosts error:', err?.message || err);
    set({ loading: false });
  }
},

  likePost: async (postId, isLiked, userId) => {
    if (!userId || !postId) return;
    const posts = get().posts;
    const target = posts.find((p) => String(p.id) === String(postId));
    if (!target) return;

    const nextLiked = !isLiked;
    const nextCount = Math.max(0, (target.likesCount || 0) + (nextLiked ? 1 : -1));

    const updatedPosts = posts.map((p) =>
      String(p.id) === String(postId)
        ? { ...p, isLiked: nextLiked, likesCount: nextCount }
        : p
    );

    set({ posts: updatedPosts });
    await patchCachedPost(postId, {
      isLiked: nextLiked,
      likesCount: nextCount,
    });

    try {
      if (nextLiked) {
        const { error } = await supabase.from('post_likes').insert({
          post_id: postId,
          user_id: userId,
        });
        if (error) throw error;

        if (target.user_id && target.user_id !== userId) {
          const { sendPostNotification } = await import('../services/postNotification');
          sendPostNotification({
            type: 'like',
            recipientId: target.user_id,
            actorId: userId,
            postId: postId,
          }).catch((err) => console.warn('Like notification failed:', err));
        }
      } else {
        const { error } = await supabase
          .from('post_likes')
          .delete()
          .eq('post_id', postId)
          .eq('user_id', userId);
        if (error) throw error;
      }
    } catch (error) {
      console.error('Error toggling like:', error);
      set({ posts });
      await patchCachedPost(postId, {
        isLiked: target.isLiked,
        likesCount: target.likesCount,
      });
    }
  },

  updatePost: async (postId, userId, caption) => {
    if (!postId || !userId) throw new Error('Missing post data');
    const clean = (caption ?? '').trim();
    const prev = get().posts;
    const target = prev.find((p) => String(p.id) === String(postId));
    if (!target) return;
    if (!clean && !target.image_url) throw new Error('A post needs a caption or an image.');

    set({ savingEdit: true });
    set({
      posts: prev.map((p) => (String(p.id) === String(postId) ? { ...p, caption: clean || null } : p)),
    });

    try {
      const { error } = await supabase
        .from('posts')
        .update({ caption: clean || null })
        .eq('id', postId)
        .eq('user_id', userId);
      if (error) throw error;
      await patchCachedPost(postId, { caption: clean || null });
    } catch (error) {
      set({ posts: prev });
      console.error('Error updating post:', error);
      throw error;
    } finally {
      set({ savingEdit: false });
    }
  },

  savePost: async (postId, isSaved, userId) => {
    if (!userId || !postId) return;
    const posts = get().posts;
    const target = posts.find((p) => String(p.id) === String(postId));

    const updatedPosts = posts.map((p) =>
      String(p.id) === String(postId) ? { ...p, isSaved: !isSaved } : p
    );

    set({ posts: updatedPosts });
    await patchCachedPost(postId, { isSaved: !isSaved });

    try {
      if (!isSaved) {
        const { error } = await supabase.from('saved_posts').insert({
          post_id: postId,
          user_id: userId,
        });
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('saved_posts')
          .delete()
          .eq('post_id', postId)
          .eq('user_id', userId);
        if (error) throw error;
      }
    } catch (error) {
      console.error('Error saving post:', error);
      set({ posts });
      if (target) {
        await patchCachedPost(postId, { isSaved: target.isSaved });
      }
    }
  },

  deletePost: async (postId, userId) => {
    const posts = get().posts;
    try {
      const { error } = await supabase
        .from('posts')
        .delete()
        .eq('id', postId)
        .eq('user_id', userId);

      if (error) throw error;
      set({ posts: posts.filter((p) => String(p.id) !== String(postId)) });
      await removeCachedPost(postId);
    } catch (error) {
      console.error('Error deleting post:', error);
      throw error;
    }
  },

  reset: () =>
    set({
      posts: [],
      postCaption: '',
      postImage: null,
      menuPostId: null,
      showEditModal: false,
      editingPost: null,
      editCaption: '',
      loading: false,
      uploadingPost: false,
    }),
}));