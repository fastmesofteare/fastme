// File: screens/news.js
import React, { useState, useEffect, useCallback, useRef, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  FlatList,
  Modal,
  ActivityIndicator,
  Alert,
  Dimensions,
  StatusBar,
  RefreshControl,
  TouchableWithoutFeedback,
  Animated as RNAnimated,
  Share,
  KeyboardAvoidingView,
  Platform,
  Linking,
  BackHandler,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
} from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../confi/supabase';
import * as FileSystem from 'expo-file-system/legacy';
import VerifiedBadge from '../components/VerifiedBadge';

import { useAuthStore } from '../store/useAuthStore';
import { usePostStore } from '../store/usePostStore';
import { useCommentStore } from '../store/useCommentStore';
import { useUIStore } from '../store/useUIStore';
import { useTheme } from '../context/ThemeContext';

// Import Pal helper functions and Notification service
import { togglePalConnection, getUserPalsSet } from '../services/palCount';
import { sendPostNotification } from '../services/postNotification';

const { width, height } = Dimensions.get('window');
const PAGE_SIZE = 10;
const PINK_COLOR = '#EB4FA3';

// In-memory instant sync cache to eliminate any startup/open delay flicker
let globalCachedPalsMap = new Map();

// ==========================================
// SKELETON PLACEHOLDER LOADER
// ==========================================
function NewsFeedSkeletonLoader({ colors, isDark }) {
  const pulseAnim = useRef(new RNAnimated.Value(0.35)).current;

  useEffect(() => {
    const pulseLoop = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(pulseAnim, {
          toValue: 0.85,
          duration: 750,
          useNativeDriver: true,
        }),
        RNAnimated.timing(pulseAnim, {
          toValue: 0.35,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();
    return () => pulseLoop.stop();
  }, [pulseAnim]);

  const blockBg = isDark ? '#2D3748' : '#E2E8F0';

  return (
    <View style={{ flex: 1, paddingVertical: 10 }}>
      <View
        style={[
          styles.fbWhatOnYourMindCard,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.fbWhatOnYourMindRow}>
          <RNAnimated.View
            style={[
              styles.fbCreateAvatar,
              { backgroundColor: blockBg, opacity: pulseAnim },
            ]}
          />
          <RNAnimated.View
            style={[
              styles.fbPillInput,
              { backgroundColor: blockBg, opacity: pulseAnim, height: 36 },
            ]}
          />
        </View>
      </View>

      {[1, 2, 3].map((key) => (
        <View
          key={key}
          style={[styles.fbCard, { backgroundColor: colors.surface, marginBottom: 8 }]}
        >
          <View style={styles.fbHeader}>
            <View style={styles.fbHeaderLeft}>
              <RNAnimated.View
                style={[
                  styles.fbAvatar,
                  { backgroundColor: blockBg, opacity: pulseAnim },
                ]}
              />
              <View style={styles.fbHeaderInfo}>
                <RNAnimated.View
                  style={{
                    width: 140,
                    height: 14,
                    borderRadius: 7,
                    backgroundColor: blockBg,
                    opacity: pulseAnim,
                    marginBottom: 6,
                  }}
                />
                <RNAnimated.View
                  style={{
                    width: 190,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: blockBg,
                    opacity: pulseAnim,
                  }}
                />
              </View>
            </View>
          </View>

          <View style={styles.fbCaptionWrapper}>
            <RNAnimated.View
              style={{
                width: '92%',
                height: 12,
                borderRadius: 6,
                backgroundColor: blockBg,
                opacity: pulseAnim,
                marginBottom: 6,
              }}
            />
            <RNAnimated.View
              style={{
                width: '65%',
                height: 12,
                borderRadius: 6,
                backgroundColor: blockBg,
                opacity: pulseAnim,
              }}
            />
          </View>

          <RNAnimated.View
            style={[
              styles.fbImage,
              {
                backgroundColor: blockBg,
                opacity: pulseAnim,
                height: key === 1 ? 260 : 200,
              },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

function FullScreenGallery({ photos, initialIndex = 0, onClose }) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const scrollX = useRef(new RNAnimated.Value(0)).current;

  const handleScroll = RNAnimated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: false }
  );

  const onScrollEnd = (event) => {
    const contentOffsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(contentOffsetX / width);
    setCurrentIndex(index);
  };

  return (
    <View style={galleryStyles.container}>
      <View style={galleryStyles.header}>
        <TouchableOpacity onPress={onClose} style={{ padding: 6 }}>
          <Ionicons name="close" size={28} color="#fff" />
        </TouchableOpacity>
        <View style={galleryStyles.counter}>
          <Text style={galleryStyles.pageCounter}>
            {currentIndex + 1} / {photos.length}
          </Text>
        </View>
      </View>

      <RNAnimated.ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        onMomentumScrollEnd={onScrollEnd}
        scrollEventThrottle={16}
        style={galleryStyles.scrollView}
      >
        {photos.map((photo, index) => (
          <View key={index} style={galleryStyles.slide}>
            <Image source={{ uri: photo }} style={galleryStyles.image} resizeMode="contain" />
          </View>
        ))}
      </RNAnimated.ScrollView>
    </View>
  );
}

const galleryStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 44 : 16,
    paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.7)',
    zIndex: 10,
  },
  counter: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 14,
  },
  pageCounter: { color: '#fff', fontSize: 13, fontWeight: '700' },
  scrollView: { flex: 1 },
  slide: { width, height, justifyContent: 'center', alignItems: 'center' },
  image: { width, height: '100%' },
});

function FormattedText({
  text = '',
  limit = 140,
  textStyle = {},
  linkStyle = {},
  hashtagStyle = {},
  onHashtagPress,
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  if (!text) return null;

  const handleUrlPress = async (url) => {
    try {
      const formattedUrl = url.startsWith('http://') || url.startsWith('https://') ? url : `https://${url}`;
      const supported = await Linking.canOpenURL(formattedUrl);
      if (supported) await Linking.openURL(formattedUrl);
    } catch (error) {}
  };

  const isLongText = text.length > limit;
  const displayedText = isExpanded || !isLongText ? text : `${text.slice(0, limit)}... `;

  const renderParsedContent = (content) => {
    const regex = /(https?:\/\/[^\s]+|www\.[^\s]+|#[a-zA-Z0-9_]+|@[a-zA-Z0-9_]+)/g;
    const parts = content.split(regex);

    return parts.map((part, index) => {
      if (!part) return null;
      if (part.match(/^(https?:\/\/[^\s]+|www\.[^\s]+)$/gi)) {
        return (
          <Text key={index} style={[formattedTextStyles.link, linkStyle]} onPress={() => handleUrlPress(part)}>
            {part}
          </Text>
        );
      }
      if (part.startsWith('#') || part.startsWith('@')) {
        return (
          <Text key={index} style={[formattedTextStyles.mention, hashtagStyle]} onPress={() => onHashtagPress?.(part)}>
            {part}
          </Text>
        );
      }
      return <Text key={index}>{part}</Text>;
    });
  };

  return (
    <Text style={[formattedTextStyles.baseText, textStyle]}>
      {renderParsedContent(displayedText)}
      {isLongText && (
        <Text style={formattedTextStyles.readMoreText} onPress={() => setIsExpanded(!isExpanded)}>
          {isExpanded ? ' See less' : ' more'}
        </Text>
      )}
    </Text>
  );
}

const formattedTextStyles = StyleSheet.create({
  baseText: { fontSize: 15, color: '#1F2937', lineHeight: 21, fontWeight: '400' },
  link: { color: '#2563EB', textDecorationLine: 'underline' },
  mention: { color: PINK_COLOR, fontWeight: '700' },
  readMoreText: { color: '#65676B', fontWeight: '700', fontSize: 14 },
});

const CommentItem = memo(function CommentItem({
  comment,
  postId,
  currentUserId,
  currentUserProfile,
  onReplyPress,
  onCommentPress,
  onPressProfile,
  replies = [],
  formatTime,
  isReply = false,
  colors,
}) {
  const [showReplies, setShowReplies] = useState(true);

  // Entrance animation
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, { duration: 220 });
  }, [comment?.id]);

  const animatedBubbleStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [8, 0]) },
      { scale: interpolate(progress.value, [0, 1], [0.98, 1]) },
    ],
  }));

  const [isLiked, setIsLiked] = useState(Boolean(comment?.is_liked || comment?.liked_by_me));
  const [likeCount, setLikeCount] = useState(Number(comment?.likes_count ?? comment?.like_count ?? 0));
  const isLikingRef = useRef(false);
  const toggleCommentLike = useCommentStore((s) => s.toggleCommentLike);

  useEffect(() => {
    setIsLiked(Boolean(comment?.is_liked || comment?.liked_by_me));
    setLikeCount(Number(comment?.likes_count ?? comment?.like_count ?? 0));
  }, [comment?.id, comment?.is_liked, comment?.liked_by_me, comment?.likes_count, comment?.like_count]);

  const authorId = comment.user_id || comment.profile?.id || comment.profiles?.id;

  const handleLikeComment = async () => {
    if (!currentUserId || isLikingRef.current) return;
    isLikingRef.current = true;

    const nextLiked = !isLiked;
    const nextCount = Math.max(0, likeCount + (nextLiked ? 1 : -1));
    setIsLiked(nextLiked);
    setLikeCount(nextCount);

    try {
      if (typeof toggleCommentLike === 'function') {
        await toggleCommentLike(comment.id, currentUserId);
      } else {
        if (nextLiked) {
          await supabase.from('comment_likes').insert({ comment_id: comment.id, user_id: currentUserId });
        } else {
          await supabase.from('comment_likes').delete().eq('comment_id', comment.id).eq('user_id', currentUserId);
        }
      }

      if (nextLiked && comment.user_id && String(comment.user_id) !== String(currentUserId)) {
        sendPostNotification({
          type: isReply ? 'reply_like' : 'comment_like',
          recipientId: comment.user_id,
          actorId: currentUserId,
          postId: postId,
          commentId: comment.id,
        }).catch((err) => console.warn('Comment like notification failed:', err));
      }
    } catch (err) {
      setIsLiked(!nextLiked);
      setLikeCount((c) => Math.max(0, c + (nextLiked ? -1 : 1)));
    } finally {
      isLikingRef.current = false;
    }
  };

  return (
    <Animated.View style={[commentStyles.container, isReply && { marginTop: 6 }, animatedBubbleStyle]}>
      <View style={commentStyles.commentItem}>
        {/* ONLY AVATAR OPENS PROFILE */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            if (authorId && typeof onPressProfile === 'function') {
              onPressProfile(authorId);
            }
          }}
          disabled={!authorId}
        >
          <Image
            source={{
              uri:
                comment.profile?.avatar_url ||
                comment.profiles?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  comment.profile?.full_name || comment.profiles?.full_name || 'User'
                )}&background=EB4FA3&color=fff`,
            }}
            style={[commentStyles.commentAvatar, isReply && commentStyles.replyAvatar]}
          />
        </TouchableOpacity>

        <View style={commentStyles.commentContent}>
          {/* SINGLE TAP OPENS ACTION SHEET */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => onCommentPress?.(comment)}
          >
            <View style={[commentStyles.bubble, { backgroundColor: colors?.surfaceSecondary || '#F0F2F5' }]}>
              <Text style={[commentStyles.commentUser, { color: colors?.text || '#050505' }]}>
                {comment.profile?.full_name || comment.profiles?.full_name || 'User'}
              </Text>

              <FormattedText
                text={comment.comment}
                limit={160}
                textStyle={[commentStyles.commentText, { color: colors?.text || '#050505' }]}
              />
            </View>
          </TouchableOpacity>

          <View style={commentStyles.commentActions}>
            <Text style={[commentStyles.commentTime, { color: colors?.textMuted || '#65676B' }]}>
              {formatTime(comment.created_at)}
            </Text>
            <TouchableOpacity onPress={handleLikeComment} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text
                style={[
                  commentStyles.actionText,
                  { color: colors?.textMuted || '#65676B' },
                  isLiked && { color: PINK_COLOR, fontWeight: '700' },
                ]}
              >
                Like
              </Text>
            </TouchableOpacity>

            <TouchableOpacity 
              onPress={() => onReplyPress?.(comment)} 
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={[commentStyles.actionText, { color: colors?.textMuted || '#65676B' }]}>
                Reply
              </Text>
            </TouchableOpacity>

            {likeCount > 0 && (
              <View style={commentStyles.likeCounterTag}>
                <Ionicons name="heart" size={10} color="#FFF" />
                <Text style={commentStyles.likeCounterText}>{likeCount}</Text>
              </View>
            )}
          </View>
        </View>
      </View>

      {replies.length > 0 && (
        <View style={commentStyles.nestedSection}>
          {showReplies && <View style={[commentStyles.verticalThreadLine, { backgroundColor: '#CCD0D5' }]} />}
          {showReplies && (
            <View style={commentStyles.repliesList}>
              {replies.map((r) => (
                <View key={r.id} style={commentStyles.replyWrapper}>
                  <View style={[commentStyles.horizontalConnectorLine, { backgroundColor: '#CCD0D5' }]} />
                  <View style={{ flex: 1 }}>
                    <CommentItem
                      comment={r}
                      postId={postId}
                      currentUserId={currentUserId}
                      currentUserProfile={currentUserProfile}
                      onReplyPress={onReplyPress}
                      onCommentPress={onCommentPress}
                      onPressProfile={onPressProfile}
                      replies={r.replies || []}
                      formatTime={formatTime}
                      isReply={true}
                      colors={colors}
                    />
                  </View>
                </View>
              ))}
            </View>
          )}

          <TouchableOpacity style={commentStyles.toggleRepliesBtn} onPress={() => setShowReplies(!showReplies)}>
            <View style={[commentStyles.toggleLine, { backgroundColor: '#CCD0D5' }]} />
            <Text style={[commentStyles.toggleText, { color: colors?.textMuted || '#65676B' }]}>
              {showReplies ? 'Hide replies' : `View ${replies.length} replies`}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </Animated.View>
  );
});

export default function PostsScreen({ navigation }) {
  const { currentUser, currentUserProfile, initializeAuth } = useAuthStore();
  const {
    posts,
    refreshing,
    postCaption,
    postImage,
    uploadingPost,
    showEditModal,
    editingPost,
    editCaption,
    savingEdit,
    showGallery,
    galleryPhotos,
    loadPosts,
    likePost,
    savePost,
    deletePost,
    updatePost,
    setPostCaption,
    setPostImage,
    setUploadingPost,
    setEditingPost,
    setEditCaption,
    setShowEditModal,
    setShowGallery,
    setGalleryPhotos,
    hydratePostsFromCache,
  } = usePostStore();

  const {
    showCommentsModal,
    selectedPost,
    comments,
    commentText,
    postingComment,
    setShowCommentsModal,
    setSelectedPost,
    setCommentText,
    loadComments,
    hydrateCommentsFromCache,
    postComment,
  } = useCommentStore();

  const { showCreatePost, setShowCreatePost } = useUIStore();
  const { colors, isDark } = useTheme();

  // Initial loader state
  const [initialLoading, setInitialLoading] = useState(true);
  const [isCommentsLoading, setIsCommentsLoading] = useState(false);

  // Single Bottom Input Reply state & input ref
  const [replyingTo, setReplyingTo] = useState(null);
  const commentInputRef = useRef(null);

  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const isFetchingPosts = useRef(false);
  const isLoadingMorePostsRef = useRef(false);
  const commentsFlatListRef = useRef(null);
  const reopenCommentsAfterProfileRef = useRef(null);

  // Search states
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState({ posts: [], profiles: [] });

  // Notifications states
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [notificationsList, setNotificationsList] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  // Instant Post 3-dot bottom sheet menu
  const [activeMenuPost, setActiveMenuPost] = useState(null);
  const [hiddenPostIds, setHiddenPostIds] = useState(new Set());

  // Instant In-memory Cache init for Pal Tracking Set
  const [myPalIds, setMyPalIds] = useState(() => {
    if (currentUser?.id && globalCachedPalsMap.has(currentUser.id)) {
      return new Set(globalCachedPalsMap.get(currentUser.id));
    }
    return new Set();
  });

  // Comment Action Menu state (single tap)
  const [activeCommentMenu, setActiveCommentMenu] = useState(null);
  const [hiddenCommentIds, setHiddenCommentIds] = useState(new Set());
  const [editCommentModalVisible, setEditCommentModalVisible] = useState(false);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [updatingComment, setUpdatingComment] = useState(false);

  // Close modals smoothly on hardware back
  const handleCloseCommentsModal = useCallback(() => {
    setReplyingTo(null);
    setShowCommentsModal(false);
  }, [setShowCommentsModal]);

  // Handle hardware back button for active modals on Android
  useEffect(() => {
    const onBackPress = () => {
      if (activeCommentMenu) {
        setActiveCommentMenu(null);
        return true;
      }
      if (editCommentModalVisible) {
        setEditCommentModalVisible(false);
        return true;
      }
      if (showGallery) {
        setShowGallery(false);
        return true;
      }
      if (showCommentsModal) {
        handleCloseCommentsModal();
        return true;
      }
      if (showCreatePost) {
        setShowCreatePost(false);
        return true;
      }
      if (showSearchModal) {
        setShowSearchModal(false);
        return true;
      }
      if (showNotificationsModal) {
        setShowNotificationsModal(false);
        return true;
      }
      return false;
    };

    const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => backHandler.remove();
  }, [
    activeCommentMenu,
    editCommentModalVisible,
    showGallery,
    showCommentsModal,
    showCreatePost,
    showSearchModal,
    showNotificationsModal,
    handleCloseCommentsModal,
    setShowGallery,
    setShowCreatePost,
  ]);

  const navigateToUserProfile = useCallback((targetUserId) => {
    if (!targetUserId) {
      Alert.alert('Notice', 'Unable to find this user profile.');
      return;
    }

    if (selectedPost) {
      reopenCommentsAfterProfileRef.current = { post: selectedPost };
    }

    setActiveCommentMenu(null);
    setShowCommentsModal(false);

    setTimeout(() => {
      if (navigation?.push) {
        navigation.push('UserProfile', { userId: targetUserId });
      } else {
        navigation?.navigate('UserProfile', { userId: targetUserId });
      }
    }, 80);
  }, [navigation, selectedPost, setShowCommentsModal]);

  // Synchronous + persistent local storage hydration for Pals
  useEffect(() => {
    if (!currentUser?.id) return;
    const userId = currentUser.id;

    if (globalCachedPalsMap.has(userId)) {
      setMyPalIds(new Set(globalCachedPalsMap.get(userId)));
    }

    AsyncStorage.getItem(`cached_my_pals_${userId}`).then((cached) => {
      if (cached) {
        try {
          const arr = JSON.parse(cached);
          if (Array.isArray(arr)) {
            const palSet = new Set(arr);
            globalCachedPalsMap.set(userId, palSet);
            setMyPalIds(palSet);
          }
        } catch (_) {}
      }
    });

    getUserPalsSet(userId).then((set) => {
      globalCachedPalsMap.set(userId, set);
      setMyPalIds(set);
      AsyncStorage.setItem(`cached_my_pals_${userId}`, JSON.stringify(Array.from(set))).catch(() => {});
    });
  }, [currentUser?.id]);

  useEffect(() => {
    const unsubscribe = navigation?.addListener('focus', async () => {
      const pending = reopenCommentsAfterProfileRef.current;
      if (!pending?.post) return;

      reopenCommentsAfterProfileRef.current = null;

      setTimeout(async () => {
        setSelectedPost(pending.post);
        setReplyingTo(null);
        setShowCommentsModal(true);

        if (typeof hydrateCommentsFromCache === 'function') {
          hydrateCommentsFromCache(pending.post.id, currentUser?.id);
        }

        setIsCommentsLoading(true);
        await loadComments(pending.post.id, currentUser?.id);
        setIsCommentsLoading(false);
      }, 50);
    });

    return unsubscribe;
  }, [
    navigation,
    currentUser?.id,
    setSelectedPost,
    setShowCommentsModal,
    hydrateCommentsFromCache,
    loadComments,
  ]);

  const handleTogglePal = useCallback(async (targetUserId) => {
    if (!currentUser?.id || !targetUserId) return;
    const targetIdStr = String(targetUserId);
    const userId = currentUser.id;

    const isCurrentlyPal = myPalIds.has(targetIdStr);

    setMyPalIds((prev) => {
      const next = new Set(prev);
      if (isCurrentlyPal) next.delete(targetIdStr);
      else next.add(targetIdStr);

      globalCachedPalsMap.set(userId, next);
      AsyncStorage.setItem(`cached_my_pals_${userId}`, JSON.stringify(Array.from(next))).catch(() => {});
      return next;
    });

    try {
      const { success } = await togglePalConnection(userId, targetUserId);
      if (!success) {
        setMyPalIds((prev) => {
          const rollback = new Set(prev);
          if (isCurrentlyPal) rollback.add(targetIdStr);
          else rollback.delete(targetIdStr);

          globalCachedPalsMap.set(userId, rollback);
          AsyncStorage.setItem(`cached_my_pals_${userId}`, JSON.stringify(Array.from(rollback))).catch(() => {});
          return rollback;
        });
        return;
      }

      if (!isCurrentlyPal) {
        sendPostNotification({
          type: 'pal',
          recipientId: targetUserId,
          actorId: userId,
        }).catch((err) => console.warn('Pal notification failed:', err));
      }
    } catch (e) {
      setMyPalIds((prev) => {
        const rollback = new Set(prev);
        if (isCurrentlyPal) rollback.add(targetIdStr);
        else rollback.delete(targetIdStr);
        globalCachedPalsMap.set(userId, rollback);
        return rollback;
      });
    }
  }, [currentUser?.id, myPalIds]);

  const isOwner = (post) => post?.user_id === currentUser?.id;

  const fetchInAppNotifications = useCallback(async (userId) => {
    if (!userId) return;
    try {
      const { data: rawNotifs, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error || !rawNotifs) return;

      const actorIds = [...new Set(rawNotifs.map((n) => n.actor_id).filter(Boolean))];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, is_verified')
        .in('id', actorIds);

      const profileMap = {};
      (profiles || []).forEach((p) => { profileMap[p.id] = p; });

      const formatted = rawNotifs.map((n) => ({
        ...n,
        actor: profileMap[n.actor_id] || null,
      }));

      setNotificationsList(formatted);
      setUnreadNotificationCount(formatted.filter((n) => !n.is_read).length);
    } catch (err) {
      console.warn('Could not fetch notifications:', err);
    }
  }, []);

  useEffect(() => {
    if (!currentUser?.id) return;
    fetchInAppNotifications(currentUser.id);

    const channel = supabase
      .channel(`public:notifications:${currentUser.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${currentUser.id}` },
        () => fetchInAppNotifications(currentUser.id)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser?.id, fetchInAppNotifications]);

  const handleOpenNotificationsModal = async () => {
    setShowNotificationsModal(true);
    if (!currentUser?.id || unreadNotificationCount === 0) return;

    try {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', currentUser.id)
        .eq('is_read', false);

      setUnreadNotificationCount(0);
      setNotificationsList((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (err) {}
  };

  const handlePerformSearch = async (text) => {
    setSearchQuery(text);
    if (!text.trim()) {
      setSearchResults({ posts: [], profiles: [] });
      return;
    }
    setIsSearching(true);
    try {
      const [{ data: foundPosts }, { data: foundProfiles }] = await Promise.all([
        supabase
          .from('posts')
          .select(`
            id,
            caption,
            image_url,
            created_at,
            user_id,
            profile:profiles(id, full_name, avatar_url, is_verified, local_government_area, lga_normalized),
            post_likes(count),
            post_comments(count)
          `)
          .ilike('caption', `%${text.trim()}%`)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('profiles')
          .select('id, full_name, avatar_url, bio, is_verified, local_government_area')
          .ilike('full_name', `%${text.trim()}%`)
          .limit(20),
      ]);

      const formattedFoundPosts = (foundPosts || []).map((p) => ({
        ...p,
        likesCount: p.post_likes?.[0]?.count || 0,
        commentsCount: p.post_comments?.[0]?.count || 0,
        isLiked: false,
      }));

      setSearchResults({
        posts: formattedFoundPosts,
        profiles: foundProfiles || [],
      });
    } catch (error) {
      console.warn('Search query error:', error);
    } finally {
      setIsSearching(false);
    }
  };

  const handleOpenPostComments = async (post) => {
    setReplyingTo(null);
    setSelectedPost(post);
    setShowCommentsModal(true);

    if (typeof hydrateCommentsFromCache === 'function') {
      hydrateCommentsFromCache(post.id, currentUser?.id);
    }

    setIsCommentsLoading(true);
    try {
      await loadComments(post.id, currentUser?.id);
    } finally {
      setIsCommentsLoading(false);
    }
  };

  const handleSelectSearchedPost = async (postItem) => {
    setShowSearchModal(false);
    const completePost = {
      ...postItem,
      likesCount: postItem.likesCount ?? 0,
      commentsCount: postItem.commentsCount ?? 0,
      profile: postItem.profile || { full_name: 'User', avatar_url: null, is_verified: false },
    };
    await handleOpenPostComments(completePost);
  };

  const formatTime = (dateString) => {
    if (!dateString) return '';
    const diffMs = new Date() - new Date(dateString);
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m`;
    if (diffHours < 24) return `${diffHours}h`;
    if (diffDays < 7) return `${diffDays}d`;
    return new Date(dateString).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  useEffect(() => {
    if (!currentUser) initializeAuth();
    hydratePostsFromCache();
  }, []);

  const fetchPostsOnce = useCallback(
    async (userId) => {
      if (!userId || isFetchingPosts.current) return;
      isFetchingPosts.current = true;
      try {
        await loadPosts(userId);
      } finally {
        isFetchingPosts.current = false;
        setInitialLoading(false);
      }
    },
    [loadPosts]
  );

  useEffect(() => {
    if (currentUser?.id) {
      fetchPostsOnce(currentUser.id);
    }
  }, [currentUser, fetchPostsOnce]);

  useEffect(() => {
    if (Array.isArray(posts) && posts.length > 0) {
      setInitialLoading(false);
    }
  }, [posts]);

  const onRefresh = useCallback(async () => {
    if (!currentUser?.id || isFetchingPosts.current) return;
    await Promise.all([
      fetchPostsOnce(currentUser.id),
      fetchInAppNotifications(currentUser.id),
      getUserPalsSet(currentUser.id).then((set) => {
        globalCachedPalsMap.set(currentUser.id, set);
        setMyPalIds(set);
        AsyncStorage.setItem(`cached_my_pals_${currentUser.id}`, JSON.stringify(Array.from(set))).catch(() => {});
      }),
    ]);
  }, [currentUser, fetchPostsOnce, fetchInAppNotifications]);

  async function pickImage() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
      });
      if (!result.canceled) setPostImage(result.assets[0]);
    } catch (error) {
      Alert.alert('Error', 'Failed to pick image');
    }
  }

  async function uploadImageToSupabase(imageUri) {
    const fileName = `posts/${currentUser.id}-${Date.now()}.jpg`;
    const base64 = await FileSystem.readAsStringAsync(imageUri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const binaryString = global.atob ? global.atob(base64) : Buffer.from(base64, 'base64').toString('binary');
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);

    const { error } = await supabase.storage
      .from('stories')
      .upload(fileName, bytes.buffer, { contentType: 'image/jpeg', upsert: false });

    if (error) throw error;
    const { data: publicUrlData } = supabase.storage.from('stories').getPublicUrl(fileName);
    return publicUrlData.publicUrl;
  }

  async function handleCreatePost() {
    if (!postCaption.trim() && !postImage) {
      Alert.alert('Empty Post', 'Please write something or select a photo.');
      return;
    }
    setShowCreatePost(false);
    setUploadingPost(true);

    try {
      let imageUrl = null;
      if (postImage) imageUrl = await uploadImageToSupabase(postImage.uri);

      const { error } = await supabase
        .from('posts')
        .insert([{ user_id: currentUser.id, caption: postCaption.trim() || null, image_url: imageUrl }]);

      if (error) throw error;
      setPostCaption('');
      setPostImage(null);
      await loadPosts(currentUser.id);
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to create post');
    } finally {
      setUploadingPost(false);
    }
  }

  async function handleSharePost(post) {
    try {
      const messageParts = [];
      if (post.caption) messageParts.push(post.caption);
      if (post.image_url) messageParts.push(post.image_url);
      await Share.share({ message: messageParts.join('\n\n') || 'Check out this post' });

      if (post.user_id && String(post.user_id) !== String(currentUser?.id)) {
        sendPostNotification({
          type: 'share',
          recipientId: post.user_id,
          actorId: currentUser?.id,
          postId: post.id,
        }).catch((err) => console.warn('Share notification failed:', err));
      }
    } catch (err) {}
  }

  const handleLikePost = async (post) => {
    if (!currentUser?.id) return;
    const willLike = !post.isLiked;

    await likePost(post.id, post.isLiked, currentUser.id);

    if (willLike && post.user_id && String(post.user_id) !== String(currentUser.id)) {
      sendPostNotification({
        type: 'like',
        recipientId: post.user_id,
        actorId: currentUser.id,
        postId: post.id,
      }).catch((err) => console.warn('Like notification failed:', err));
    }
  };

  const handleLikePostInModal = async () => {
    if (!selectedPost || !currentUser?.id) return;
    const nextLiked = !selectedPost.isLiked;
    const nextCount = Math.max(0, (selectedPost.likesCount || 0) + (nextLiked ? 1 : -1));

    useCommentStore.setState({
      selectedPost: {
        ...selectedPost,
        isLiked: nextLiked,
        likesCount: nextCount,
      },
    });

    await likePost(selectedPost.id, selectedPost.isLiked, currentUser.id);

    if (nextLiked && selectedPost.user_id && String(selectedPost.user_id) !== String(currentUser.id)) {
      sendPostNotification({
        type: 'like',
        recipientId: selectedPost.user_id,
        actorId: currentUser.id,
        postId: selectedPost.id,
      }).catch((err) => console.warn('Modal like notification failed:', err));
    }
  };

  // ==================== COMMENT ACTION HANDLERS ====================
  const handleStartReply = (targetComment) => {
    setReplyingTo(targetComment);
    setTimeout(() => {
      commentInputRef.current?.focus();
    }, 60);
  };

  const handleCopyComment = async (text) => {
    if (text) {
      await Clipboard.setStringAsync(text);
      Alert.alert('Copied', 'Comment copied to clipboard.');
    }
    setActiveCommentMenu(null);
  };

  const handleDeleteComment = (commentId) => {
    setActiveCommentMenu(null);
    Alert.alert('Delete Comment', 'Are you sure you want to delete this comment?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await supabase.from('post_comments').delete().eq('id', commentId);
            if (selectedPost?.id) {
              await loadComments(selectedPost.id, currentUser?.id);
            }
          } catch (err) {
            Alert.alert('Error', 'Failed to delete comment.');
          }
        },
      },
    ]);
  };

  const handleEditComment = (comment) => {
    setActiveCommentMenu(null);
    setEditingCommentText(comment.comment || '');
    setEditCommentModalVisible(true);
  };

  const handleSaveEditedComment = async () => {
    if (!editingCommentText.trim() || !activeCommentMenu?.id) return;
    setUpdatingComment(true);
    try {
      await supabase
        .from('post_comments')
        .update({ comment: editingCommentText.trim() })
        .eq('id', activeCommentMenu.id);

      setEditCommentModalVisible(false);
      setEditingCommentText('');
      setActiveCommentMenu(null);
      if (selectedPost?.id) {
        await loadComments(selectedPost.id, currentUser?.id);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to update comment.');
    } finally {
      setUpdatingComment(false);
    }
  };

  const handleHideComment = (commentId) => {
    setHiddenCommentIds((prev) => new Set([...prev, commentId]));
    setActiveCommentMenu(null);
  };

  const handleReportComment = () => {
    setActiveCommentMenu(null);
    Alert.alert('Reported', 'Thank you. We will review this comment.');
  };

  const renderPost = useCallback(({ item: post }) => {
    const previewComment = post.latest_comment || (post.comments && post.comments[0]) || null;
    const isPostOwner = isOwner(post);
    const isPal = myPalIds.has(String(post.user_id));

    const isAuthorPremium = Boolean(post.profile?.is_verified);
    const authorLga = post.profile?.local_government_area || post.profile?.lga_normalized;
    const locationScopeLabel = isAuthorPremium
      ? 'Nationwide'
      : authorLga
      ? authorLga
      : 'Local';

    return (
      <View style={[styles.fbCard, { backgroundColor: colors.surface }]}>
        <View style={styles.fbHeader}>
          <TouchableOpacity
            style={styles.fbHeaderLeft}
            activeOpacity={0.8}
            onPress={() => navigation?.navigate('Profile', { screen: 'UserProfile', params: { userId: post.user_id } })}
          >
            <Image
              source={{
                uri:
                  post.profile?.avatar_url ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(
                    post.profile?.full_name || 'User'
                  )}&background=EB4FA3&color=fff`,
              }}
              style={styles.fbAvatar}
            />
            <View style={styles.fbHeaderInfo}>
              <View style={styles.fbNameRow}>
                <Text style={[styles.fbName, { color: colors.text }]} numberOfLines={1}>
                  {post.profile?.full_name || 'User'}
                </Text>
                {isAuthorPremium && (
                  <VerifiedBadge isVerified badgeSize={14} style={{ marginLeft: 4 }} />
                )}
                {!isPostOwner && (
                  <TouchableOpacity
                    onPress={() => handleTogglePal(post.user_id)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={[styles.fbFollowText, isPal ? { color: colors.textMuted } : { color: '#1877F2' }]}>
                      {isPal ? ' • Remove Pal' : ' • Add Pal'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.fbMetaRow}>
                <Text style={[styles.fbMetaText, { color: colors.textMuted || '#65676B' }]}>
                  Recommended post · <Text style={{ fontWeight: '600', color: isAuthorPremium ? PINK_COLOR : colors.text }}>{locationScopeLabel}</Text> · {formatTime(post.created_at)}
                </Text>
                <Ionicons
                  name={isAuthorPremium ? 'globe-outline' : 'location-outline'}
                  size={12}
                  color={isAuthorPremium ? PINK_COLOR : colors.textMuted || '#65676B'}
                  style={{ marginLeft: 4 }}
                />
              </View>
            </View>
          </TouchableOpacity>

          <View style={styles.fbHeaderRight}>
            <TouchableOpacity
              onPress={() => setActiveMenuPost(post)}
              style={styles.headerActionBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="ellipsis-horizontal" size={19} color={colors.textMuted || '#65676B'} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setHiddenPostIds((prev) => new Set(prev).add(post.id))}
              style={[styles.headerActionBtn, { marginLeft: 8 }]}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="close" size={20} color={colors.textMuted || '#65676B'} />
            </TouchableOpacity>
          </View>
        </View>

        {post.caption ? (
          <View style={styles.fbCaptionWrapper}>
            <FormattedText text={post.caption} limit={160} textStyle={[styles.fbCaption, { color: colors.text }]} />
          </View>
        ) : null}

        {post.image_url ? (
          <TouchableOpacity
            activeOpacity={0.95}
            onPress={() => {
              setGalleryPhotos([post.image_url]);
              setShowGallery(true);
            }}
          >
            <Image source={{ uri: post.image_url }} style={styles.fbImage} resizeMode="cover" />
          </TouchableOpacity>
        ) : null}

        <View style={styles.fbStatsRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={styles.likeIconBadge}>
              <Ionicons name="thumbs-up" size={10} color="#FFF" />
            </View>
            <Text style={[styles.statText, { color: colors.textMuted || '#65676B' }]}>
              {post.likesCount || 0}
            </Text>
          </View>
          <TouchableOpacity onPress={() => handleOpenPostComments(post)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={[styles.statText, { color: colors.textMuted || '#65676B' }]}>
              {post.commentsCount || 0} {post.commentsCount === 1 ? 'comment' : 'comments'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.fbActionsBar, { borderTopColor: colors.border || '#E4E6EB' }]}>
          <TouchableOpacity
            style={styles.fbActionBtn}
            onPress={() => handleLikePost(post)}
          >
            <Ionicons
              name={post.isLiked ? 'thumbs-up' : 'thumbs-up-outline'}
              size={19}
              color={post.isLiked ? PINK_COLOR : colors.textMuted || '#65676B'}
            />
            <Text style={[styles.fbActionLabel, { color: post.isLiked ? PINK_COLOR : colors.textMuted || '#65676B' }]}>
              Like
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.fbActionBtn} onPress={() => handleOpenPostComments(post)}>
            <Ionicons name="chatbubble-outline" size={18} color={colors.textMuted || '#65676B'} />
            <Text style={[styles.fbActionLabel, { color: colors.textMuted || '#65676B' }]}>
              Comment
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.fbActionBtn} onPress={() => handleSharePost(post)}>
            <MaterialCommunityIcons name="share-outline" size={22} color={colors.textMuted || '#65676B'} />
            <Text style={[styles.fbActionLabel, { color: colors.textMuted || '#65676B' }]}>
              Share
            </Text>
          </TouchableOpacity>
        </View>

        {previewComment ? (
          <View style={styles.inlineCommentSection}>
            <Image
              source={{
                uri:
                  previewComment.profile?.avatar_url ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(
                    previewComment.profile?.full_name || 'User'
                  )}&background=EB4FA3&color=fff`,
              }}
              style={styles.inlineCommentAvatar}
            />
            <View style={{ flex: 1 }}>
              <View style={[styles.inlineBubble, { backgroundColor: colors.surfaceSecondary || '#F0F2F5' }]}>
                <Text style={[styles.inlineAuthor, { color: colors.text || '#050505' }]}>
                  {previewComment.profile?.full_name || 'User'}
                </Text>
                <Text style={[styles.inlineCommentBody, { color: colors.text || '#050505' }]}>
                  {previewComment.comment}
                </Text>
              </View>
              <View style={styles.inlineActionsRow}>
                <TouchableOpacity onPress={() => handleOpenPostComments(post)}>
                  <Text style={[styles.inlineActionLink, { color: colors.textMuted || '#65676B' }]}>
                    Reply
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : null}
      </View>
    );
  }, [colors, currentUser?.id, myPalIds, handleLikePost, handleTogglePal]);

  const visiblePosts = Array.isArray(posts)
    ? posts.filter((p) => !hiddenPostIds.has(p.id)).slice(0, visibleCount)
    : [];
  const visibleComments = comments.filter((c) => !hiddenCommentIds.has(c.id));
  const menuIsOwner = activeMenuPost ? isOwner(activeMenuPost) : false;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.surface }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.surface} />

      {/* HEADER */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Fastme</Text>
        <View style={styles.headerIcons}>
          <TouchableOpacity onPress={() => setShowSearchModal(true)} style={styles.headerIconBtn}>
            <Ionicons name="search" size={21} color={colors.text} />
          </TouchableOpacity>

          <TouchableOpacity onPress={handleOpenNotificationsModal} style={styles.headerIconBtn}>
            <Ionicons name="notifications-outline" size={22} color={colors.text} />
            {unreadNotificationCount > 0 && (
              <View style={styles.headerBadge}>
                <Text style={styles.headerBadgeText}>
                  {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* SKELETON LOADER */}
      {initialLoading && visiblePosts.length === 0 ? (
        <NewsFeedSkeletonLoader colors={colors} isDark={isDark} />
      ) : (
        <FlatList
          data={visiblePosts}
          keyExtractor={(item) => String(item.id)}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={PINK_COLOR} />}
          initialNumToRender={6}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          onEndReached={() => {
            if (isLoadingMorePostsRef.current || visibleCount >= (posts?.length || 0)) return;
            isLoadingMorePostsRef.current = true;
            setVisibleCount((v) => Math.min(v + PAGE_SIZE, posts.length));
            setTimeout(() => { isLoadingMorePostsRef.current = false; }, 300);
          }}
          ListHeaderComponent={
            <View style={[styles.fbWhatOnYourMindCard, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
              <TouchableOpacity
                style={styles.fbWhatOnYourMindRow}
                activeOpacity={0.85}
                onPress={() => setShowCreatePost(true)}
              >
                <Image
                  source={{
                    uri:
                      currentUserProfile?.avatar_url ||
                      `https://ui-avatars.com/api/?name=${encodeURIComponent(
                        currentUserProfile?.full_name || 'User'
                      )}&background=EB4FA3&color=fff`,
                  }}
                  style={styles.fbCreateAvatar}
                />
                <View style={[styles.fbPillInput, { backgroundColor: colors.surfaceSecondary || '#F0F2F5' }]}>
                  <Text style={[styles.fbPillText, { color: colors.textMuted || '#65676B' }]}>
                    What's on your mind?
                  </Text>
                </View>
                <TouchableOpacity onPress={() => { pickImage(); setShowCreatePost(true); }} style={{ padding: 4 }}>
                  <Ionicons name="images-outline" size={24} color="#45BD62" />
                </TouchableOpacity>
              </TouchableOpacity>
            </View>
          }
          renderItem={renderPost}
          ItemSeparatorComponent={() => (
            <View style={[styles.fbSeparator, { backgroundColor: colors.border || '#E4E6EB' }]} />
          )}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      )}

      {/* FULL SCREEN GALLERY MODAL */}
      <Modal 
        visible={showGallery} 
        animationType="fade" 
        transparent={false}
        onRequestClose={() => setShowGallery(false)}
      >
        <FullScreenGallery photos={galleryPhotos} initialIndex={0} onClose={() => setShowGallery(false)} />
      </Modal>

      {/* SEARCH MODAL */}
      <Modal 
        visible={showSearchModal} 
        animationType="slide" 
        transparent={false}
        onRequestClose={() => setShowSearchModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={[styles.searchTopBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={() => setShowSearchModal(false)} style={{ padding: 4 }}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <View style={[styles.searchInputWrapper, { backgroundColor: colors.surfaceSecondary || '#F0F2F5' }]}>
              <Ionicons name="search" size={18} color={colors.textMuted || '#65676B'} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder="Search posts or users..."
                placeholderTextColor={colors.textMuted || '#65676B'}
                value={searchQuery}
                onChangeText={handlePerformSearch}
                autoFocus
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => handlePerformSearch('')}>
                  <Ionicons name="close-circle" size={18} color={colors.textMuted || '#65676B'} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {isSearching ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
              <ActivityIndicator size="large" color={PINK_COLOR} />
            </View>
          ) : (
            <ScrollView style={{ flex: 1 }}>
              {searchResults.profiles.length > 0 && (
                <View style={styles.searchSection}>
                  <Text style={[styles.searchSectionTitle, { color: colors.textMuted }]}>PEOPLE</Text>
                  {searchResults.profiles.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={styles.searchProfileRow}
                      onPress={() => {
                        setShowSearchModal(false);
                        navigation?.navigate('Profile', { screen: 'UserProfile', params: { userId: p.id } });
                      }}
                    >
                      <Image
                        source={{
                          uri:
                            p.avatar_url ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(p.full_name || 'User')}&background=EB4FA3&color=fff`,
                        }}
                        style={styles.searchAvatar}
                      />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={[styles.searchProfileName, { color: colors.text }]}>{p.full_name}</Text>
                        {p.bio ? <Text numberOfLines={1} style={{ fontSize: 13, color: colors.textMuted }}>{p.bio}</Text> : null}
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {searchResults.posts.length > 0 && (
                <View style={styles.searchSection}>
                  <Text style={[styles.searchSectionTitle, { color: colors.textMuted }]}>POSTS</Text>
                  {searchResults.posts.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.searchPostRow, { borderBottomColor: colors.border }]}
                      onPress={() => handleSelectSearchedPost(p)}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontWeight: '700', fontSize: 14, color: colors.text }}>
                          {p.profile?.full_name || 'User'}
                        </Text>
                        <Text numberOfLines={2} style={{ fontSize: 14, color: colors.text, marginTop: 2 }}>
                          {p.caption}
                        </Text>
                      </View>
                      {p.image_url ? (
                        <Image source={{ uri: p.image_url }} style={{ width: 44, height: 44, borderRadius: 6, marginLeft: 10 }} />
                      ) : null}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {!isSearching && searchQuery && searchResults.posts.length === 0 && searchResults.profiles.length === 0 && (
                <View style={{ padding: 40, alignItems: 'center' }}>
                  <Text style={{ color: colors.textMuted, fontSize: 14 }}>No results found for "{searchQuery}"</Text>
                </View>
              )}
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>

      {/* NOTIFICATIONS MODAL */}
      <Modal 
        visible={showNotificationsModal} 
        animationType="slide" 
        transparent={false}
        onRequestClose={() => setShowNotificationsModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={[styles.searchTopBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={() => setShowNotificationsModal(false)} style={{ padding: 4 }}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text style={[styles.modalHeaderTitle, { color: colors.text, marginLeft: 12 }]}>Notifications</Text>
          </View>

          <FlatList
            data={notificationsList}
            keyExtractor={(item) => String(item.id)}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[
                  styles.notificationRow,
                  {
                    backgroundColor: item.is_read ? colors.surface : colors.surfaceSecondary || '#F0F2F5',
                    borderBottomColor: colors.border,
                  },
                ]}
                onPress={() => {
                  setShowNotificationsModal(false);
                  if (item.post_id) {
                    const target = posts.find((p) => String(p.id) === String(item.post_id));
                    if (target) {
                      handleOpenPostComments(target);
                    }
                  }
                }}
              >
                <Image
                  source={{
                    uri:
                      item.actor?.avatar_url ||
                      `https://ui-avatars.com/api/?name=${encodeURIComponent(
                        item.actor?.full_name || 'U'
                      )}&background=EB4FA3&color=fff`,
                  }}
                  style={styles.notificationAvatar}
                />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={[styles.notificationText, { color: colors.text }]}>
                    <Text style={{ fontWeight: '700' }}>{item.actor?.full_name || 'Someone'}</Text>{' '}
                    {item.type === 'pal' && 'added you as a pal.'}
                    {item.type === 'like' && 'liked your post.'}
                    {item.type === 'comment' && 'commented on your post.'}
                    {item.type === 'reply' && 'replied to your comment.'}
                    {item.type === 'comment_like' && 'liked your comment.'}
                    {item.type === 'reply_like' && 'liked your reply.'}
                    {item.type === 'share' && 'shared your post.'}
                    {!['pal', 'like', 'comment', 'reply', 'comment_like', 'reply_like', 'share'].includes(item.type) &&
                      (item.message || 'interacted with your content.')}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted || '#65676B', marginTop: 4 }}>
                    {formatTime(item.created_at)}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <View style={{ padding: 40, alignItems: 'center' }}>
                <Ionicons name="notifications-off-outline" size={44} color={colors.textMuted || '#9CA3AF'} />
                <Text style={{ color: colors.textMuted, marginTop: 12, fontSize: 14 }}>No notifications yet</Text>
              </View>
            }
          />
        </SafeAreaView>
      </Modal>

      {/* CREATE POST MODAL */}
      <Modal 
        visible={showCreatePost} 
        animationType="slide" 
        transparent={false}
        onRequestClose={() => setShowCreatePost(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={[styles.modalHeader, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={() => setShowCreatePost(false)}>
              <Ionicons name="close" size={26} color={colors.text} />
            </TouchableOpacity>
            <Text style={[styles.modalHeaderTitle, { color: colors.text }]}>Create post</Text>
            <TouchableOpacity onPress={handleCreatePost} disabled={uploadingPost}>
              {uploadingPost ? (
                <ActivityIndicator size="small" color={PINK_COLOR} />
              ) : (
                <Text style={[styles.postButtonText, { color: PINK_COLOR }]}>POST</Text>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView style={{ padding: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}>
              <Image
                source={{
                  uri:
                    currentUserProfile?.avatar_url ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserProfile?.full_name || 'User')}&background=EB4FA3&color=fff`,
                }}
                style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12 }}
              />
              <View>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>
                  {currentUserProfile?.full_name || 'User'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                  <Ionicons name="earth" size={13} color={colors.textMuted || '#65676B'} />
                  <Text style={{ fontSize: 12, color: colors.textMuted || '#65676B', marginLeft: 4 }}>Public</Text>
                </View>
              </View>
            </View>

            <TextInput
              placeholder="What's on your mind?"
              placeholderTextColor={colors.textMuted || '#65676B'}
              value={postCaption}
              onChangeText={setPostCaption}
              multiline
              style={[styles.createTextInput, { color: colors.text }]}
              autoFocus
            />

            {postImage && (
              <View style={styles.imagePreviewWrapper}>
                <Image source={{ uri: postImage.uri }} style={styles.imagePreview} />
                <TouchableOpacity style={styles.removeImageButton} onPress={() => setPostImage(null)}>
                  <Ionicons name="close" size={18} color="#FFF" />
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity style={styles.addPhotoBar} onPress={pickImage}>
              <Ionicons name="images" size={24} color="#45BD62" />
              <Text style={[styles.addPhotoText, { color: colors.text }]}>Photo/video</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ==================== COMMENTS MODAL ==================== */}
      <Modal 
        visible={showCommentsModal} 
        animationType="slide" 
        transparent={false}
        onRequestClose={handleCloseCommentsModal}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}
          >
            <View style={[styles.modalHeader, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
              <TouchableOpacity onPress={handleCloseCommentsModal} style={{ padding: 4 }}>
                <Ionicons name="arrow-back" size={24} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.modalHeaderTitle, { color: colors.text }]}>Comments</Text>
              <View style={{ width: 28 }} />
            </View>

            {isCommentsLoading && comments.length === 0 ? (
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                <ActivityIndicator size="large" color={PINK_COLOR} />
              </View>
            ) : (
              <FlatList
                ref={commentsFlatListRef}
                data={visibleComments}
                keyExtractor={(item) => String(item.id)}
                showsVerticalScrollIndicator={false}
                initialNumToRender={8}
                maxToRenderPerBatch={10}
                windowSize={5}
                removeClippedSubviews={Platform.OS === 'android'}
                contentContainerStyle={{ paddingBottom: 20 }}
                ListHeaderComponent={
                  selectedPost ? (
                    <View style={[styles.modalPostOnTopCard, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
                      <View style={styles.fbHeader}>
                        <View style={styles.fbHeaderLeft}>
                          <Image
                            source={{
                              uri:
                                selectedPost.profile?.avatar_url ||
                                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                  selectedPost.profile?.full_name || 'User'
                                )}&background=EB4FA3&color=fff`,
                            }}
                            style={styles.fbAvatar}
                          />
                          <View style={styles.fbHeaderInfo}>
                            <View style={styles.fbNameRow}>
                              <Text style={[styles.fbName, { color: colors.text }]}>
                                {selectedPost.profile?.full_name || 'User'}
                              </Text>
                              {selectedPost.profile?.is_verified && (
                                <VerifiedBadge isVerified badgeSize={14} style={{ marginLeft: 4 }} />
                              )}
                            </View>
                            <View style={styles.fbMetaRow}>
                              <Text style={[styles.fbMetaText, { color: colors.textMuted || '#65676B' }]}>
                                Recommended post · {selectedPost.profile?.is_verified ? 'Nationwide' : selectedPost.profile?.local_government_area || 'Local'} · {formatTime(selectedPost.created_at)}
                              </Text>
                              <Ionicons name="globe-outline" size={12} color={colors.textMuted || '#65676B'} style={{ marginLeft: 4 }} />
                            </View>
                          </View>
                        </View>
                      </View>

                      {selectedPost.caption ? (
                        <View style={styles.fbCaptionWrapper}>
                          <FormattedText
                            text={selectedPost.caption}
                            limit={400}
                            textStyle={[styles.fbCaption, { color: colors.text }]}
                          />
                        </View>
                      ) : null}

                      {selectedPost.image_url ? (
                        <TouchableOpacity
                          activeOpacity={0.95}
                          onPress={() => {
                            setGalleryPhotos([selectedPost.image_url]);
                            setShowGallery(true);
                          }}
                        >
                          <Image
                            source={{ uri: selectedPost.image_url }}
                            style={styles.modalPostTopImage}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      ) : null}

                      <View style={styles.fbStatsRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <View style={styles.likeIconBadge}>
                            <Ionicons name="thumbs-up" size={10} color="#FFF" />
                          </View>
                          <Text style={[styles.statText, { color: colors.textMuted || '#65676B' }]}>
                            {selectedPost.likesCount || 0}
                          </Text>
                        </View>
                        <Text style={[styles.statText, { color: colors.textMuted || '#65676B' }]}>
                          {selectedPost.commentsCount || comments.length || 0} comments
                        </Text>
                      </View>

                      <View style={[styles.fbActionsBar, { borderTopColor: colors.border || '#E4E6EB' }]}>
                        <TouchableOpacity
                          style={styles.fbActionBtn}
                          onPress={handleLikePostInModal}
                        >
                          <Ionicons
                            name={selectedPost.isLiked ? 'thumbs-up' : 'thumbs-up-outline'}
                            size={18}
                            color={selectedPost.isLiked ? PINK_COLOR : colors.textMuted || '#65676B'}
                          />
                          <Text style={[styles.fbActionLabel, { color: selectedPost.isLiked ? PINK_COLOR : colors.textMuted || '#65676B' }]}>
                            Like
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity style={styles.fbActionBtn} onPress={() => handleSharePost(selectedPost)}>
                          <MaterialCommunityIcons name="share-outline" size={22} color={colors.textMuted || '#65676B'} />
                          <Text style={[styles.fbActionLabel, { color: colors.textMuted || '#65676B' }]}>
                            Share
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View style={[styles.commentsSectionDivider, { backgroundColor: colors.surfaceSecondary || '#F0F2F5' }]}>
                        <Text style={[styles.commentsSectionTitle, { color: colors.textMuted || '#65676B' }]}>
                          COMMENTS
                        </Text>
                      </View>
                    </View>
                  ) : null
                }
                renderItem={({ item: comment }) => (
                  <CommentItem
                    comment={comment}
                    postId={selectedPost?.id}
                    currentUserId={currentUser?.id}
                    currentUserProfile={currentUserProfile}
                    onReplyPress={handleStartReply}
                    onCommentPress={(c) => setActiveCommentMenu(c)}
                    onPressProfile={navigateToUserProfile}
                    replies={comment.replies || []}
                    formatTime={formatTime}
                    colors={colors}
                  />
                )}
                ListEmptyComponent={
                  <View style={{ alignItems: 'center', paddingVertical: 28 }}>
                    <Text style={{ color: colors.textMuted || '#65676B', fontSize: 14 }}>
                      No comments yet. Be the first to comment!
                    </Text>
                  </View>
                }
              />
            )}

            {/* REPLY BANNER */}
            {replyingTo && (
              <View style={[styles.replyBanner, { backgroundColor: colors.surfaceSecondary || '#F0F2F5', borderTopColor: colors.border }]}>
                <Text style={[styles.replyBannerText, { color: colors.text }]}>
                  Replying to{' '}
                  <Text style={{ fontWeight: '700', color: PINK_COLOR }}>
                    {replyingTo.profile?.full_name || replyingTo.profiles?.full_name || 'User'}
                  </Text>
                </Text>
                <TouchableOpacity onPress={() => setReplyingTo(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close-circle" size={18} color={colors.textMuted || '#65676B'} />
                </TouchableOpacity>
              </View>
            )}

            {/* SINGLE BOTTOM COMMENT INPUT */}
            <View style={[styles.commentInputBox, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
              <TextInput
                ref={commentInputRef}
                style={[
                  styles.commentTextInput,
                  { backgroundColor: colors.surfaceSecondary || '#F0F2F5', color: colors.text },
                ]}
                placeholder={
                  replyingTo
                    ? `Reply to ${replyingTo.profile?.full_name || replyingTo.profiles?.full_name || 'user'}...`
                    : 'Write a comment...'
                }
                placeholderTextColor={colors.textMuted || '#65676B'}
                value={commentText}
                onChangeText={setCommentText}
                editable={!postingComment}
              />
              <TouchableOpacity
                style={[styles.sendCommentBtn, { backgroundColor: PINK_COLOR }]}
                onPress={async () => {
                  const textToSend = commentText.trim();
                  if (!textToSend || !selectedPost?.id || !currentUser?.id) return;
                  
                  setCommentText('');
                  const targetParentId = replyingTo ? (replyingTo.parent_id || replyingTo.id) : null;
                  const targetRecipient = replyingTo ? (replyingTo.user_id || replyingTo.profile?.id) : selectedPost.user_id;

                  if (replyingTo) {
                    const mentionText = `@${replyingTo.profile?.full_name || replyingTo.profiles?.full_name || ''}`.trim();
                    const replyContent = `${mentionText} ${textToSend}`.trim();

                    const { data: insertedReply, error: replyErr } = await supabase
                      .from('post_comments')
                      .insert({
                        post_id: selectedPost.id,
                        user_id: currentUser.id,
                        comment: replyContent,
                        parent_id: targetParentId,
                      })
                      .select()
                      .single();

                    if (replyErr) {
                      Alert.alert('Error', 'Failed to send reply.');
                      setCommentText(textToSend);
                      return;
                    }

                    setReplyingTo(null);
                    await loadComments(selectedPost.id, currentUser.id);

                    if (targetRecipient && String(targetRecipient) !== String(currentUser.id)) {
                      sendPostNotification({
                        type: 'reply',
                        recipientId: targetRecipient,
                        actorId: currentUser.id,
                        postId: selectedPost.id,
                        commentId: insertedReply?.id || targetParentId,
                        message: textToSend,
                      }).catch((err) => console.warn('Reply notification failed:', err));
                    }
                  } else {
                    const createdComment = await postComment(selectedPost.id, currentUser.id, textToSend, currentUserProfile);
                    await loadComments(selectedPost.id, currentUser.id);

                    if (selectedPost.user_id && String(selectedPost.user_id) !== String(currentUser.id)) {
                      sendPostNotification({
                        type: 'comment',
                        recipientId: selectedPost.user_id,
                        actorId: currentUser.id,
                        postId: selectedPost.id,
                        commentId: createdComment?.id || null,
                        message: textToSend,
                      }).catch((err) => console.warn('Comment notification failed:', err));
                    }
                  }

                  setTimeout(() => {
                    commentsFlatListRef.current?.scrollToEnd({ animated: true });
                  }, 100);
                }}
                disabled={postingComment || !commentText.trim()}
              >
                {postingComment ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="send" size={15} color="#fff" />
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* ==================== COMMENT OPTIONS MODAL ==================== */}
      <Modal
        visible={Boolean(activeCommentMenu)}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveCommentMenu(null)}
      >
        <TouchableWithoutFeedback onPress={() => setActiveCommentMenu(null)}>
          <View style={styles.sheetOverlay}>
            <TouchableWithoutFeedback>
              <View style={[styles.sheetContainer, { backgroundColor: colors.surface }]}>
                <View style={styles.sheetHandle} />

                {/* COPY */}
                <TouchableOpacity
                  style={styles.sheetOption}
                  onPress={() => handleCopyComment(activeCommentMenu?.comment)}
                >
                  <Ionicons name="copy-outline" size={20} color={colors.text} />
                  <Text style={[styles.sheetOptionText, { color: colors.text }]}>Copy</Text>
                </TouchableOpacity>

                {activeCommentMenu?.user_id === currentUser?.id ? (
                  <>
                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => handleEditComment(activeCommentMenu)}
                    >
                      <Ionicons name="create-outline" size={20} color={colors.text} />
                      <Text style={[styles.sheetOptionText, { color: colors.text }]}>Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => handleDeleteComment(activeCommentMenu?.id)}
                    >
                      <Ionicons name="trash-outline" size={20} color="#EF4444" />
                      <Text style={[styles.sheetOptionText, { color: '#EF4444' }]}>Delete</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => handleHideComment(activeCommentMenu?.id)}
                    >
                      <Ionicons name="eye-off-outline" size={20} color={colors.text} />
                      <Text style={[styles.sheetOptionText, { color: colors.text }]}>Hide comment</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={handleReportComment}
                    >
                      <Ionicons name="flag-outline" size={20} color="#EF4444" />
                      <Text style={[styles.sheetOptionText, { color: '#EF4444' }]}>Report</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* POST 3-DOT MENU */}
      <Modal
        visible={Boolean(activeMenuPost)}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveMenuPost(null)}
      >
        <TouchableWithoutFeedback onPress={() => setActiveMenuPost(null)}>
          <View style={styles.sheetOverlay}>
            <TouchableWithoutFeedback>
              <View style={[styles.sheetContainer, { backgroundColor: colors.surface }]}>
                <View style={styles.sheetHandle} />

                {menuIsOwner ? (
                  <>
                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => {
                        const target = activeMenuPost;
                        setActiveMenuPost(null);
                        setEditingPost(target);
                        setEditCaption(target.caption || '');
                        setShowEditModal(true);
                      }}
                    >
                      <Ionicons name="pencil-outline" size={20} color={colors.text} />
                      <Text style={[styles.sheetOptionText, { color: colors.text }]}>Edit Post</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => {
                        const target = activeMenuPost;
                        setActiveMenuPost(null);
                        Alert.alert('Delete post', 'This cannot be undone. Delete this post?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: () => deletePost(target.id, currentUser?.id).catch(() => {}),
                          },
                        ]);
                      }}
                    >
                      <Ionicons name="trash-outline" size={20} color="#EF4444" />
                      <Text style={[styles.sheetOptionText, { color: '#EF4444' }]}>Delete</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => {
                        const target = activeMenuPost;
                        setActiveMenuPost(null);
                        savePost(target.id, target.isSaved, currentUser?.id);
                      }}
                    >
                      <Ionicons
                        name={activeMenuPost?.isSaved ? 'bookmark' : 'bookmark-outline'}
                        size={20}
                        color={activeMenuPost?.isSaved ? PINK_COLOR : colors.text}
                      />
                      <Text
                        style={[
                          styles.sheetOptionText,
                          { color: activeMenuPost?.isSaved ? PINK_COLOR : colors.text },
                        ]}
                      >
                        {activeMenuPost?.isSaved ? 'Saved' : 'Save post'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => {
                        setActiveMenuPost(null);
                        Alert.alert('Interested', 'We will show you more posts like this.');
                      }}
                    >
                      <Ionicons name="thumbs-up-outline" size={20} color={colors.text} />
                      <Text style={[styles.sheetOptionText, { color: colors.text }]}>Interested</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => {
                        setActiveMenuPost(null);
                        Alert.alert('Reported', 'Thank you for reporting this post.');
                      }}
                    >
                      <Ionicons name="flag-outline" size={20} color="#EF4444" />
                      <Text style={[styles.sheetOptionText, { color: '#EF4444' }]}>Report Post</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* EDIT POST MODAL */}
      <Modal
        visible={showEditModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.editModalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.editModalContent, { backgroundColor: colors.surface }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.text }]}>Edit post</Text>
              <TouchableOpacity onPress={() => setShowEditModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[
                styles.editModalInput,
                { backgroundColor: colors.surfaceSecondary || '#F0F2F5', color: colors.text },
              ]}
              value={editCaption}
              onChangeText={setEditCaption}
              placeholder="Write a caption..."
              placeholderTextColor={colors.textMuted || '#9CA3AF'}
              multiline
              autoFocus
            />

            <View style={styles.editModalFooter}>
              <TouchableOpacity style={styles.editModalCancelBtn} onPress={() => setShowEditModal(false)}>
                <Text style={{ color: colors.textMuted || '#65676B', fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editModalSaveBtn, { backgroundColor: PINK_COLOR }]}
                disabled={savingEdit}
                onPress={async () => {
                  try {
                    await updatePost(editingPost?.id, currentUser?.id, editCaption);
                    setShowEditModal(false);
                    setEditingPost(null);
                  } catch (e) {
                    Alert.alert('Error', e?.message || 'Could not update post');
                  }
                }}
              >
                {savingEdit ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* EDIT COMMENT MODAL */}
      <Modal
        visible={editCommentModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEditCommentModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.editModalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.editModalContent, { backgroundColor: colors.surface }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.text }]}>Edit comment</Text>
              <TouchableOpacity onPress={() => setEditCommentModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[
                styles.editModalInput,
                { backgroundColor: colors.surfaceSecondary || '#F0F2F5', color: colors.text },
              ]}
              value={editingCommentText}
              onChangeText={setEditingCommentText}
              multiline
              autoFocus
            />

            <View style={styles.editModalFooter}>
              <TouchableOpacity
                style={styles.editModalCancelBtn}
                onPress={() => setEditCommentModalVisible(false)}
              >
                <Text style={{ color: colors.textMuted || '#65676B', fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.editModalSaveBtn, { backgroundColor: PINK_COLOR }]}
                onPress={handleSaveEditedComment}
                disabled={updatingComment || !editingCommentText.trim()}
              >
                {updatingComment ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 54,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  headerIcons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F0F2F5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#EF4444',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  headerBadgeText: { color: '#FFF', fontSize: 9, fontWeight: '800' },
  fbWhatOnYourMindCard: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  fbWhatOnYourMindRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fbCreateAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  fbPillInput: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  fbPillText: {
    fontSize: 14,
  },
  fbSeparator: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  fbCard: {
    paddingVertical: 10,
  },
  fbHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  fbHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  fbAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
  },
  fbHeaderInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  fbNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
  },
  fbName: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  fbFollowText: {
    fontSize: 14,
    fontWeight: '700',
  },
  fbMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  fbMetaText: {
    fontSize: 12,
    fontWeight: '400',
  },
  fbHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 4,
  },
  headerActionBtn: {
    padding: 4,
  },
  fbCaptionWrapper: {
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  fbCaption: {
    fontSize: 15,
    lineHeight: 21,
  },
  fbImage: {
    width: '100%',
    height: 360,
    backgroundColor: '#E4E6EB',
  },
  fbStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  likeIconBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: PINK_COLOR,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
  },
  statText: {
    fontSize: 13,
  },
  fbActionsBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
    paddingTop: 6,
  },
  fbActionBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  fbActionLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  inlineCommentSection: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  inlineCommentAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 8,
  },
  inlineBubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignSelf: 'flex-start',
    maxWidth: '92%',
  },
  inlineAuthor: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  inlineCommentBody: {
    fontSize: 13,
    lineHeight: 18,
  },
  inlineActionsRow: {
    flexDirection: 'row',
    marginLeft: 8,
    marginTop: 2,
  },
  inlineActionLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalHeaderTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  postButtonText: {
    fontSize: 15,
    fontWeight: '800',
  },
  createTextInput: {
    fontSize: 18,
    minHeight: 120,
    textAlignVertical: 'top',
  },
  imagePreviewWrapper: {
    position: 'relative',
    marginVertical: 12,
    borderRadius: 8,
    overflow: 'hidden',
  },
  imagePreview: {
    width: '100%',
    height: 240,
  },
  removeImageButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 12,
    padding: 4,
  },
  addPhotoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#CED0D4',
  },
  addPhotoText: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalPostOnTopCard: {
    paddingTop: 12,
    borderBottomWidth: 1,
    marginBottom: 8,
  },
  modalPostTopImage: {
    width: '100%',
    height: 320,
    backgroundColor: '#E4E6EB',
  },
  commentsSectionDivider: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#CED0D4',
  },
  commentsSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  replyBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyBannerText: {
    fontSize: 13,
  },
  commentInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  commentTextInput: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 14,
    maxHeight: 80,
  },
  sendCommentBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
    height: 38,
    borderRadius: 19,
    paddingHorizontal: 12,
    gap: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  searchSection: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  searchSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  searchProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  searchAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  searchProfileName: {
    fontSize: 15,
    fontWeight: '700',
  },
  searchPostRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  notificationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  notificationAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  notificationText: {
    fontSize: 14,
    lineHeight: 19,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
  },
  sheetOptionText: {
    fontSize: 16,
    fontWeight: '600',
  },
  editModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  editModalContent: {
    borderRadius: 16,
    padding: 16,
    elevation: 8,
  },
  editModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  editModalTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  editModalInput: {
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  editModalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
  },
  editModalCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  editModalSaveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 18,
  },
});

const commentStyles = StyleSheet.create({
  container: {
    marginVertical: 4,
    paddingHorizontal: 12,
  },
  commentItem: {
    flexDirection: 'row',
  },
  commentAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginRight: 8,
    backgroundColor: '#E5E7EB',
  },
  replyAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  commentContent: {
    flex: 1,
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignSelf: 'flex-start',
    maxWidth: '92%',
  },
  commentUser: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  commentText: {
    fontSize: 13,
    lineHeight: 18,
  },
  commentTime: {
    fontSize: 11,
    fontWeight: '500',
  },
  commentActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 4,
    marginLeft: 8,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  likeCounterTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PINK_COLOR,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 8,
    gap: 2,
  },
  likeCounterText: {
    fontSize: 10,
    color: '#FFF',
    fontWeight: '700',
  },
  nestedSection: {
    position: 'relative',
    paddingLeft: 18,
    marginTop: 2,
  },
  verticalThreadLine: {
    position: 'absolute',
    left: 18,
    top: 0,
    bottom: 20,
    width: 2,
  },
  repliesList: {
    paddingLeft: 8,
  },
  replyWrapper: {
    flexDirection: 'row',
    position: 'relative',
    marginTop: 6,
  },
  horizontalConnectorLine: {
    position: 'absolute',
    left: -8,
    top: 18,
    width: 16,
    height: 2,
  },
  toggleRepliesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 16,
    marginTop: 6,
  },
  toggleLine: {
    width: 14,
    height: 1.5,
    marginRight: 6,
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
});