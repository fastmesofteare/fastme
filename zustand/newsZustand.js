import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../confi/supabase';
import { togglePalConnection, getUserPalsSet } from '../services/palCount';
import {
  cachePosts,
  getCachedPosts,
  patchCachedPost,
  removeCachedPost,
  clearPostsCache,
} from '../Sqlite/newsSqlite';

const PALS_CACHE_KEY = 'cached_my_pals_v2';
let pendingPalToggles = 0; // while > 0, server refreshes must not overwrite optimistic pal state

const persistPals = (ownerId, idsSet) =>
  AsyncStorage.setItem(
    PALS_CACHE_KEY,
    JSON.stringify({ ownerId: String(ownerId), ids: Array.from(idsSet) })
  ).catch(() => {});

export const usePostStore = create((set, get) => ({
  myPalIds: new Set(),
  palsOwnerId: null,
  palsReady: false,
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

  // Posts and pals are read in parallel and applied in a single set(),
  // so the first paint already has the correct Add/Remove Pal state.
  hydratePostsFromCache: async () => {
    try {
      const [cachedPosts, rawPals] = await Promise.all([
        getCachedPosts().catch(() => null),
        AsyncStorage.getItem(PALS_CACHE_KEY).catch(() => null),
      ]);

      const patch = {};
      if (cachedPosts && cachedPosts.length > 0) patch.posts = cachedPosts;

      if (rawPals && !get().palsReady) {
        try {
          const parsed = JSON.parse(rawPals);
          if (parsed && Array.isArray(parsed.ids)) {
            patch.myPalIds = new Set(parsed.ids.map(String));
            patch.palsOwnerId = parsed.ownerId ?? null;
            patch.palsReady = true;
          }
        } catch (_) {}
      }

      if (Object.keys(patch).length > 0) set(patch);
    } catch (e) {
      console.warn('Failed to hydrate posts from cache:', e?.message || e);
    }
  },

  // Call when the signed-in user is known: drops cached pals that belong to someone else.
  ensurePalsOwner: (userId) => {
    if (!userId) return;
    const { palsOwnerId } = get();
    if (palsOwnerId && String(palsOwnerId) !== String(userId)) {
      set({ myPalIds: new Set(), palsOwnerId: null, palsReady: false });
    }
  },

  refreshPals: async (userId) => {
    if (!userId) return;
    try {
      const ids = await getUserPalsSet(userId);
      if (pendingPalToggles > 0) return; // a toggle is in flight; its result is newer
      const next = new Set(Array.from(ids || []).map(String));
      set({ myPalIds: next, palsOwnerId: String(userId), palsReady: true });
      persistPals(userId, next);
    } catch (e) {
      console.warn('refreshPals error:', e?.message || e);
    }
  },

  togglePal: async (targetUserId, userId) => {
    if (!targetUserId || !userId) return;
    const target = String(targetUserId);
    const wasPal = get().myPalIds.has(target);

    const apply = (add) => {
      const next = new Set(get().myPalIds);
      if (add) next.add(target);
      else next.delete(target);
      set({ myPalIds: next, palsOwnerId: String(userId), palsReady: true });
      persistPals(userId, next);
    };

    apply(!wasPal); // optimistic, instant
    pendingPalToggles++;
    try {
      const { success } = await togglePalConnection(userId, targetUserId);
      if (!success) {
        apply(wasPal);
        return;
      }
      if (!wasPal) {
        const { sendPostNotification } = await import('../services/postNotification');
        sendPostNotification({
          type: 'pal',
          recipientId: targetUserId,
          actorId: userId,
        }).catch((err) => console.warn('Pal notification failed:', err));
      }
    } catch (e) {
      apply(wasPal);
    } finally {
      pendingPalToggles = Math.max(0, pendingPalToggles - 1);
    }
  },

  loadPosts: async (userId) => {
    set({ loading: true });
    // start the pal fetch immediately, in parallel with the posts query
    const palsPromise = userId
      ? getUserPalsSet(userId).catch(() => null)
      : Promise.resolve(null);
    try {
      const { data: postsData, error: postsError } = await supabase
        .from('posts')
        .select(`
          id,
          caption,
          image_url,
          created_at,
          user_id,
          profile:profiles!left (id, full_name, avatar_url, is_verified)
        `)
        .order('created_at', { ascending: false });

      if (postsError) throw postsError;

      const rawPosts = postsData || [];

      if (rawPosts.length === 0) {
        set({ posts: [], loading: false });
        await clearPostsCache();
        return;
      }

      const postIds = rawPosts.map((p) => p.id);

      const [{ data: likes }, { data: comments }, { data: saved }] = await Promise.all([
        supabase.from('post_likes').select('post_id, user_id').in('post_id', postIds),
        supabase.from('post_comments').select('post_id').in('post_id', postIds),
        userId
          ? supabase.from('post_saves').select('post_id').eq('user_id', userId).in('post_id', postIds)
          : { data: [] },
      ]);

      const formatted = rawPosts.map((post) => {
        const postLikes = (likes || []).filter((l) => l.post_id === post.id);
        const postComments = (comments || []).filter((c) => c.post_id === post.id);
        const isLiked = userId ? postLikes.some((l) => l.user_id === userId) : false;
        const isSaved = userId ? (saved || []).some((s) => s.post_id === post.id) : false;

        return {
          ...post,
          likesCount: postLikes.length,
          commentsCount: postComments.length,
          isLiked,
          isSaved,
        };
      });

      const palsSet = await palsPromise;
      const palPatch =
        palsSet && pendingPalToggles === 0
          ? { myPalIds: new Set(Array.from(palsSet).map(String)), palsOwnerId: String(userId), palsReady: true }
          : {};

      set({ posts: formatted, loading: false, ...palPatch });
      if (palPatch.myPalIds) persistPals(userId, palPatch.myPalIds);
      await cachePosts(formatted);
    } catch (err) {
      console.error('loadPosts error:', err?.message || err);
      set({ loading: false });
    }
  },

 likePost: async (postId, currentLiked, userId) => {
  if (!userId || !postId) return;
  const posts = get().posts;
  const target = posts.find((p) => p.id === postId);
  if (!target) return;

  const nextLiked = !currentLiked;
  const nextCount = Math.max(0, (target.likesCount || 0) + (nextLiked ? 1 : -1));

  set({
    posts: posts.map((p) =>
      p.id === postId ? { ...p, isLiked: nextLiked, likesCount: nextCount } : p
    ),
  });

  await patchCachedPost(postId, { isLiked: nextLiked, likesCount: nextCount });

  try {
    if (nextLiked) {
      await supabase.from('post_likes').insert({ post_id: postId, user_id: userId });

      // Notify the post author
      if (target.user_id && target.user_id !== userId) {
        const { sendPostNotification } = await import('../services/postNotification');
        sendPostNotification({
          type: 'like',
          recipientId: target.user_id,
          actorId: userId,
          postId: postId,
        }).catch((e) => console.warn('Post like notification failed:', e));
      }
    } else {
      await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', userId);
    }
  } catch (err) {
    set({ posts });
    await patchCachedPost(postId, { isLiked: currentLiked, likesCount: target.likesCount });
    console.error('likePost error:', err?.message || err);
  }
},

  savePost: async (postId, currentSaved, userId) => {
    if (!userId || !postId) return;
    const posts = get().posts;
    const nextSaved = !currentSaved;

    set({
      posts: posts.map((p) => (p.id === postId ? { ...p, isSaved: nextSaved } : p)),
    });

    await patchCachedPost(postId, { isSaved: nextSaved });

    try {
      if (nextSaved) {
        await supabase.from('post_saves').insert({ post_id: postId, user_id: userId });
      } else {
        await supabase.from('post_saves').delete().eq('post_id', postId).eq('user_id', userId);
      }
    } catch (err) {
      set({ posts });
      await patchCachedPost(postId, { isSaved: currentSaved });
      console.error('savePost error:', err?.message || err);
    }
  },

  deletePost: async (postId, userId) => {
    if (!postId || !userId) return;
    const prev = get().posts;
    set({ posts: prev.filter((p) => p.id !== postId) });
    await removeCachedPost(postId);

    try {
      const { error } = await supabase.from('posts').delete().eq('id', postId).eq('user_id', userId);
      if (error) throw error;
    } catch (err) {
      set({ posts: prev });
      await cachePosts(prev);
      console.error('deletePost error:', err?.message || err);
    }
  },
}));