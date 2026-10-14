// File: screens/profile.js
import React, { useState, useEffect, useRef, useCallback, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  Dimensions,
  Animated,
  TextInput,
  Linking,
  FlatList,
  Share,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '../confi/supabase';
import { getPalCount, getPalsList, togglePalConnection, getUserPalsSet } from '../services/palCount';
import { sendPostNotification } from '../services/postNotification';

import { useAuthStore } from '../store/useAuthStore';
import { useRatingStore } from '../store/useRatingStore';
import { useCommentStore } from '../store/useCommentStore';
import { usePostStore } from '../store/usePostStore';
import { useProfileStore, profileCacheKey } from '../store/useProfileStore';

import { useTheme } from '../context/ThemeContext';
import VerifiedBadge from '../components/VerifiedBadge';

const { width, height } = Dimensions.get('window');
const PINK_COLOR = '#FF1493';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const PROFILE_FRESH_MS = 20 * 1000; // don't re-download a profile that was loaded less than 20s ago
const POSTS_PAGE_SIZE = 6;
const PHOTOS_PAGE_SIZE = 9;

function calculateAge(dateString) {
  if (!dateString) return null;
  const birthDate = new Date(dateString);
  if (isNaN(birthDate.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

function getDaysRemaining(updatedAtString) {
  if (!updatedAtString) return 0;
  const lastUpdate = new Date(updatedAtString).getTime();
  if (isNaN(lastUpdate)) return 0;
  const diffMs = Date.now() - lastUpdate;
  if (diffMs >= THIRTY_DAYS_MS) return 0;
  return Math.ceil((THIRTY_DAYS_MS - diffMs) / (1000 * 60 * 60 * 24));
}

function formatTime(dateString) {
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
}

function formatJoinedDate(dateString) {
  if (!dateString) return null;
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatGender(gender) {
  if (!gender) return 'Not specified';
  if (gender === 'prefer_not_to_say') return 'Prefer not to say';
  return gender.charAt(0).toUpperCase() + gender.slice(1);
}

// What do we already know about this profile? (read synchronously, so the first paint is instant)
function readProfileSeed(viewerId, targetId, authProfile) {
  if (!targetId) return null;
  const entry = useProfileStore.getState().entries[profileCacheKey(viewerId, targetId)];
  if (entry?.profile) return entry;
  // Own profile: the auth store usually already has it
  if (viewerId && String(viewerId) === String(targetId) && authProfile) return { profile: authProfile };
  return null;
}

// Returns a copy of a profile that is safe to show to someone VIEWING it.
// Phone and date of birth are removed whenever the owner has hidden them,
// for every viewer (premium or not). Phone is also removed for non-premium viewers.
function sanitizeProfileForViewer(profile, { isOwn = false, viewerPremium = false } = {}) {
  if (!profile || isOwn) return profile;
  const phoneHidden = Boolean(profile.hide_phone);
  const dobHidden = Boolean(profile.hide_dob);
  return {
    ...profile,
    phone: !phoneHidden && viewerPremium ? profile.phone : null,
    date_of_birth: dobHidden ? null : profile.date_of_birth,
  };
}

// ==================== FULL SCREEN GALLERY COMPONENT ====================
function FullScreenGallery({ photos, initialIndex = 0, onClose }) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const scrollX = useRef(new Animated.Value(0)).current;

  const handleScroll = Animated.event(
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

      <Animated.ScrollView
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
      </Animated.ScrollView>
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
  slide: { width: width, height: height, justifyContent: 'center', alignItems: 'center' },
  image: { width: width, height: '100%' },
});

// ==================== FORMATTED TEXT COMPONENT ====================
function FormattedText({ text = '', limit = 140, textStyle = {}, linkStyle = {}, hashtagStyle = {}, onHashtagPress }) {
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

// ==================== NESTED COMMENT ITEM COMPONENT ====================
const ProfileCommentItem = memo(function ProfileCommentItem({
  comment,
  postId,
  currentUserId,
  currentUserProfile,
  onReplySuccess,
  onCommentPress,
  onPressProfile,
  replies = [],
  formatTime,
  isReply = false,
  colors,
}) {
  const [showReplies, setShowReplies] = useState(true);
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [postingReply, setPostingReply] = useState(false);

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
    } catch (err) {
      setIsLiked(!nextLiked);
      setLikeCount((c) => Math.max(0, c + (nextLiked ? -1 : 1)));
    } finally {
      isLikingRef.current = false;
    }
  };

  const handleReplyComment = async () => {
    if (!replyText.trim() || !currentUserId) return;
    setPostingReply(true);
    try {
      const mentionText = `@${comment.profile?.full_name || ''}`.trim();
      const replyContent = `${mentionText} ${replyText}`.trim();

      await supabase.from('post_comments').insert({
        post_id: postId,
        user_id: currentUserId,
        comment: replyContent,
        parent_id: comment.id,
      });

      setReplyText('');
      setReplyingTo(null);
      onReplySuccess?.();
    } catch (err) {
      Alert.alert('Error', 'Failed to post reply');
    } finally {
      setPostingReply(false);
    }
  };

  return (
    <View style={[commentStyles.container, isReply && { marginTop: 6 }]}>
      <View style={commentStyles.commentItem}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => onPressProfile?.(authorId)}
          disabled={!authorId}
        >
          <Image
            source={{
              uri:
                comment.profile?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  comment.profile?.full_name || 'User'
                )}&background=FF1493&color=fff`,
            }}
            style={[commentStyles.commentAvatar, isReply && commentStyles.replyAvatar]}
          />
        </TouchableOpacity>

        <View style={commentStyles.commentContent}>
          <TouchableOpacity activeOpacity={0.85} onPress={() => onCommentPress?.(comment)}>
            <View style={[commentStyles.bubble, { backgroundColor: colors?.surfaceSecondary || '#F0F2F5' }]}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => onPressProfile?.(authorId)}
                disabled={!authorId}
              >
                <Text style={[commentStyles.commentUser, { color: colors?.text || '#050505' }]}>
                  {comment.profile?.full_name || 'User'}
                </Text>
              </TouchableOpacity>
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
            <TouchableOpacity onPress={() => setReplyingTo(comment.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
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

      {replyingTo === comment.id && (
        <View style={[commentStyles.replyInputContainer, { backgroundColor: colors?.surfaceSecondary || '#F0F2F5' }]}>
          <TextInput
            style={[commentStyles.replyTextInput, { color: colors?.text }]}
            placeholder={`Reply to ${comment.profile?.full_name || 'user'}...`}
            placeholderTextColor={colors?.textMuted || '#9CA3AF'}
            value={replyText}
            onChangeText={setReplyText}
            multiline
            autoFocus
          />
          <TouchableOpacity
            style={commentStyles.replySubmitBtn}
            onPress={handleReplyComment}
            disabled={postingReply || !replyText.trim()}
          >
            {postingReply ? (
              <ActivityIndicator size="small" color={PINK_COLOR} />
            ) : (
              <Ionicons name="send" size={15} color={PINK_COLOR} />
            )}
          </TouchableOpacity>
        </View>
      )}

      {replies.length > 0 && (
        <View style={commentStyles.nestedSection}>
          {showReplies && <View style={[commentStyles.verticalThreadLine, { backgroundColor: '#CCD0D5' }]} />}
          {showReplies && (
            <View style={commentStyles.repliesList}>
              {replies.map((r) => (
                <View key={r.id} style={commentStyles.replyWrapper}>
                  <View style={[commentStyles.horizontalConnectorLine, { backgroundColor: '#CCD0D5' }]} />
                  <View style={{ flex: 1 }}>
                    <ProfileCommentItem
                      comment={r}
                      postId={postId}
                      currentUserId={currentUserId}
                      currentUserProfile={currentUserProfile}
                      onReplySuccess={onReplySuccess}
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
    </View>
  );
});

// ==================== MAIN PROFILE COMPONENT ====================
export default function Profile({ route, navigation }) {
  const { colors } = useTheme();

  const { currentUser, currentUserProfile } = useAuthStore();
  const { ratings, averageRating, ratingsCount, loadRatings } = useRatingStore();
  const { likePost } = usePostStore();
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

  // ---- Instant first paint: start from what the zustand profile store already has ----
  const initialTargetId = route?.params?.userId || currentUser?.id || null;
  const initialIsOwn =
    !route?.params?.userId ||
    (Boolean(currentUser?.id) && String(route.params.userId) === String(currentUser.id));
  const [seed] = useState(() => readProfileSeed(currentUser?.id || null, initialTargetId, currentUserProfile));
  const seedProfile = seed?.profile || null;

  const [profileData, setProfileData] = useState(seedProfile);
  const [loading, setLoading] = useState(!seedProfile); // no spinner when we already have something to show
  const [uploading, setUploading] = useState(false);
  const [postsCount, setPostsCount] = useState(String(seed?.photos?.length ?? 0));
  const [coverImageUri, setCoverImageUri] = useState(seedProfile?.cover_url || 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f');
  const [avatarImageUri, setAvatarImageUri] = useState(seedProfile?.avatar_url || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330');

  const [recentPhotos, setRecentPhotos] = useState(seed?.photos || []);
  const [visiblePhotosCount, setVisiblePhotosCount] = useState(PHOTOS_PAGE_SIZE);
  const [userPosts, setUserPosts] = useState(seed?.posts || []);
  const [visiblePostsCount, setVisiblePostsCount] = useState(POSTS_PAGE_SIZE);

  const [isOwnProfile, setIsOwnProfile] = useState(initialIsOwn);
  const [viewingUserId, setViewingUserId] = useState(initialTargetId);
  const [viewerIsPremium, setViewerIsPremium] = useState(Boolean(seed?.viewerPremium));
  const [showGallery, setShowGallery] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState(seed?.photos || []);
  const [galleryInitialIndex, setGalleryInitialIndex] = useState(0);

  const [activeTab, setActiveTab] = useState('posts');

  const [palsCount, setPalsCount] = useState(seed?.palsCount ?? 0);
  const [palsList, setPalsList] = useState([]);
  const [showPalsModal, setShowPalsModal] = useState(false);
  const [loadingPals, setLoadingPals] = useState(false);
  const [isPal, setIsPal] = useState(null);
  const [togglingPal, setTogglingPal] = useState(false);

  // Dedicated Persistence State for Privacy Toggles (true = hide with ••••••••)
  const [hidePhone, setHidePhone] = useState(Boolean(seedProfile?.hide_phone));
  const [hideDob, setHideDob] = useState(Boolean(seedProfile?.hide_dob));
  const [hideEmail, setHideEmail] = useState(
    seedProfile && seedProfile.hide_email !== undefined ? Boolean(seedProfile.hide_email) : true
  );

  // Edit Modal State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editProfession, setEditProfession] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editGender, setEditGender] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Hide-phone warning dialog
  const [showHidePhoneWarning, setShowHidePhoneWarning] = useState(false);

  // Bio Modal State
  const [showBioModal, setShowBioModal] = useState(false);
  const [bioInput, setBioInput] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  // Comment Actions Menu state
  const [activeCommentMenu, setActiveCommentMenu] = useState(null);
  const [hiddenCommentIds, setHiddenCommentIds] = useState(new Set());
  const [editCommentModalVisible, setEditCommentModalVisible] = useState(false);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [updatingComment, setUpdatingComment] = useState(false);
  const commentsFlatListRef = useRef(null);

  const profileRequestIdRef = useRef(0);
  const isUploadingRef = useRef(false);
  const lastLoadRef = useRef({ key: null, at: 0 }); // which profile was loaded last, and when
  const forceRefreshRef = useRef(false); // set when we leave to edit the profile, so we reload on return
  const viewerIdRef = useRef(currentUser?.id || null);

  // Save a piece of this profile (profile / photos / posts / palsCount ...) in the zustand store
  const storeSet = (targetId, patch) => {
    if (!targetId) return;
    useProfileStore.getState().setEntry(profileCacheKey(viewerIdRef.current, targetId), patch);
  };

  // ---- Privacy toggle bookkeeping (phone / date of birth / email visibility) ----
  // privacyRef      = the owner's latest choice (always up to date, even between renders)
  // privacyEpochRef = bumped on every toggle so in-flight fetches can't overwrite it
  // privacyQueueRef = saves run one after another so quick taps are stored in order
  const privacyRef = useRef({
    hide_phone: initialIsOwn && Boolean(seedProfile?.hide_phone),
    hide_dob: initialIsOwn && Boolean(seedProfile?.hide_dob),
    hide_email: initialIsOwn && seedProfile && seedProfile.hide_email !== undefined ? Boolean(seedProfile.hide_email) : true,
  });
  const privacyEpochRef = useRef(0);
  const privacyQueueRef = useRef(Promise.resolve());

  const applyOwnPrivacy = (next) => {
    privacyRef.current = { ...privacyRef.current, ...next };
    if ('hide_phone' in next) setHidePhone(Boolean(next.hide_phone));
    if ('hide_dob' in next) setHideDob(Boolean(next.hide_dob));
    if ('hide_email' in next) setHideEmail(Boolean(next.hide_email));
  };

  const patchCachedProfile = async (userId, patch) => {
    useProfileStore.getState().patchProfile(profileCacheKey(viewerIdRef.current, userId), patch);
    try {
      const raw = await AsyncStorage.getItem(`cached_profile_${userId}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed?.profile) return;
      await AsyncStorage.setItem(
        `cached_profile_${userId}`,
        JSON.stringify({ ...parsed, profile: { ...parsed.profile, ...patch }, timestamp: Date.now() })
      );
    } catch (err) {
      console.warn('Cache patch error:', err);
    }
  };

  useEffect(() => {
    requestPermissions();
    initializeProfile();
  }, [route?.params, currentUser?.id]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      initializeProfile();
    });
    return unsubscribe;
  }, [navigation, route?.params, currentUser?.id]);

  // onlyPals = the zustand store already filled the screen, so only read the "is this my pal" flag
  const loadCachedProfile = async (targetUserId, currentUserId, { onlyPals = false } = {}) => {
    try {
      const [cachedData, cachedPalsRaw, cachedPostsRaw, cachedPalCountRaw] = await Promise.all([
        onlyPals ? Promise.resolve(null) : AsyncStorage.getItem(`cached_profile_${targetUserId}`),
        currentUserId ? AsyncStorage.getItem(`cached_my_pals_${currentUserId}`) : Promise.resolve(null),
        onlyPals ? Promise.resolve(null) : AsyncStorage.getItem(`cached_posts_${targetUserId}_${currentUserId || 'anon'}`),
        onlyPals ? Promise.resolve(null) : AsyncStorage.getItem(`cached_pals_count_${targetUserId}`),
      ]);

      // Posts and pals count come from the device first, so the screen is filled instantly
      if (cachedPostsRaw) {
        try {
          const cachedPosts = JSON.parse(cachedPostsRaw);
          if (Array.isArray(cachedPosts)) setUserPosts(cachedPosts);
        } catch (_) {}
      }
      if (cachedPalCountRaw !== null && cachedPalCountRaw !== undefined) {
        const n = Number(cachedPalCountRaw);
        if (!Number.isNaN(n)) setPalsCount(n);
      }

      if (cachedPalsRaw) {
        try {
          const parsedPals = JSON.parse(cachedPalsRaw);
          if (Array.isArray(parsedPals)) {
            setIsPal(parsedPals.includes(String(targetUserId)));
          }
        } catch (_) {}
      }

      if (cachedData) {
        const parsed = JSON.parse(cachedData);
        const isOwnTarget = Boolean(currentUserId) && String(currentUserId) === String(targetUserId);

        if (isOwnTarget) {
          // Owner: if they already toggled during this session keep that choice, otherwise use the cached one
          const cachedPrivacy = {
            hide_phone: Boolean(parsed.profile?.hide_phone),
            hide_dob: Boolean(parsed.profile?.hide_dob),
            hide_email: parsed.profile?.hide_email !== undefined ? Boolean(parsed.profile?.hide_email) : true,
          };
          const privacy = privacyEpochRef.current > 0 ? privacyRef.current : cachedPrivacy;
          applyOwnPrivacy(privacy);
          setProfileData({ ...parsed.profile, ...privacy });
        } else {
          // Visitor: never trust cached phone / DOB. Stay hidden until fresh data from the server confirms.
          setProfileData({
            ...sanitizeProfileForViewer(parsed.profile, { isOwn: false, viewerPremium: false }),
            phone: null,
            date_of_birth: null,
          });
          setHidePhone(true);
          setHideDob(true);
          setHideEmail(parsed.profile?.hide_email !== undefined ? Boolean(parsed.profile?.hide_email) : true);
        }

        if (parsed.profile?.cover_url) setCoverImageUri(parsed.profile.cover_url);
        if (parsed.profile?.avatar_url) setAvatarImageUri(parsed.profile.avatar_url);
        if (parsed.photos) {
          setRecentPhotos(parsed.photos);
          setGalleryPhotos(parsed.photos);
          setPostsCount(String(parsed.photos.length));
        }
        setLoading(false);
      }
    } catch (err) {
      console.warn('Cache reading error:', err);
    }
  };

  const cacheProfileData = async (targetUserId, profile, photos, isOwnTarget = false) => {
    try {
      // Never store another person's phone number or date of birth on this device
      const profileToStore = isOwnTarget ? profile : { ...profile, phone: null, date_of_birth: null };
      storeSet(targetUserId, { profile, photos });
      await AsyncStorage.setItem(
        `cached_profile_${targetUserId}`,
        JSON.stringify({ profile: profileToStore, photos, timestamp: Date.now() })
      );
    } catch (err) {
      console.warn('Cache writing error:', err);
    }
  };

  const initializeProfile = async () => {
    // Skip a reload when this same profile was loaded a moment ago. This also removes the
    // duplicate load that used to happen when the screen mounted and got focus together.
    const quickTarget = route?.params?.userId || currentUser?.id || null;
    const quickKey = quickTarget ? `${quickTarget}|${currentUser?.id || ''}` : null;
    if (
      quickKey &&
      !forceRefreshRef.current &&
      lastLoadRef.current.key === quickKey &&
      Date.now() - lastLoadRef.current.at < PROFILE_FRESH_MS
    ) {
      return;
    }
    forceRefreshRef.current = false;
    if (quickKey) lastLoadRef.current = { key: quickKey, at: Date.now() };

    const requestId = ++profileRequestIdRef.current;

    try {
      let user = currentUser || null;
      if (!user) {
        try {
          const { data } = await supabase.auth.getUser();
          user = data?.user || null;
        } catch (err) {
          console.warn('Fallback supabase.auth.getUser() failed:', err);
        }
      }

      if (requestId !== profileRequestIdRef.current) return;

      viewerIdRef.current = user?.id || null;

      const routeUserId = route?.params?.userId;
      const targetUserId = routeUserId || user?.id || null;
      const own = !routeUserId || (user && String(routeUserId) === String(user.id));

      setViewingUserId(targetUserId);
      setIsOwnProfile(own);

      if (!targetUserId) {
        setLoading(false);
        return;
      }

      // If the zustand store already has this profile the screen is filled, skip the slower disk read
      const hasStoreEntry = Boolean(
        useProfileStore.getState().entries[profileCacheKey(user?.id || null, targetUserId)]?.profile
      );
      await loadCachedProfile(targetUserId, user?.id, { onlyPals: hasStoreEntry });

      lastLoadRef.current = { key: `${targetUserId}|${user?.id || ''}`, at: Date.now() };

      // Check the viewer's premium status IN PARALLEL with loading the profile (saves one round trip)
      const viewerPremiumPromise = (async () => {
        if (!user?.id) return false;
        try {
          const { data: viewerProfile } = await supabase
            .from('profiles')
            .select('is_verified')
            .eq('id', user.id)
            .single();
          return viewerProfile?.is_verified === true;
        } catch (err) {
          console.warn('Error checking viewer verification status:', err);
          return false;
        }
      })();

      const [fetchedProfile, fetchedPhotos, , count, , viewerPremium] = await Promise.all([
        fetchProfileData(targetUserId, user?.id, viewerPremiumPromise),
        fetchPhotosOnce(targetUserId),
        fetchUserFeedPosts(targetUserId, user?.id),
        getPalCount(targetUserId),
        loadRatings(targetUserId),
        viewerPremiumPromise,
      ]);

      if (requestId !== profileRequestIdRef.current) return;
      setViewerIsPremium(viewerPremium);
      setPalsCount(count);
      AsyncStorage.setItem(`cached_pals_count_${targetUserId}`, String(count ?? 0)).catch(() => {});
      storeSet(targetUserId, { palsCount: count });

      if (user?.id && !own) {
        getUserPalsSet(user.id).then((set) => {
          if (requestId === profileRequestIdRef.current) {
            const isUserPal = set.has(String(targetUserId));
            setIsPal(isUserPal);
            AsyncStorage.setItem(`cached_my_pals_${user.id}`, JSON.stringify(Array.from(set))).catch(() => {});
          }
        });
      }

      if (fetchedProfile) {
        await cacheProfileData(targetUserId, fetchedProfile, fetchedPhotos || [], own);
      } else {
        lastLoadRef.current.at = 0; // load failed, allow an immediate retry
      }
    } catch (error) {
      lastLoadRef.current.at = 0;
      console.error('Error initializing profile:', error);
    } finally {
      if (requestId === profileRequestIdRef.current) setLoading(false);
    }
  };

  const requestPermissions = async () => {
    try {
      await ImagePicker.requestMediaLibraryPermissionsAsync();
    } catch (error) {
      console.error('Permission error:', error);
    }
  };

  async function fetchProfileData(userId, currentUserId = null, viewerPremium = false) {
    if (!userId) return null;
    try {
      // Let any in-flight privacy save finish first, so we never read a stale value
      await privacyQueueRef.current;
      const epochAtStart = privacyEpochRef.current;

      const { data: fetched, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
      if (error || !fetched) return null;

      // viewerPremium may be a boolean or a promise that is still resolving
      const premium = (await viewerPremium) === true;
      setViewerIsPremium(premium);

      const isOwn = currentUserId && String(currentUserId) === String(userId);

      // If the owner toggled something while this request was running, keep their latest choice
      const data = isOwn && privacyEpochRef.current !== epochAtStart
        ? { ...fetched, ...privacyRef.current }
        : fetched;

      const isPhoneHidden = Boolean(data.hide_phone);
      const isDobHidden = Boolean(data.hide_dob);
      const isEmailHidden = data.hide_email !== undefined ? Boolean(data.hide_email) : true;

      if (isOwn) {
        applyOwnPrivacy({ hide_phone: isPhoneHidden, hide_dob: isDobHidden, hide_email: isEmailHidden });
      } else {
        setHidePhone(isPhoneHidden);
        setHideDob(isDobHidden);
        setHideEmail(isEmailHidden);
      }

      // Owner sees everything. Everyone else (premium included) gets phone / DOB
      // only when the owner has NOT hidden them. Hidden values are removed, not just masked.
      const safeData = isOwn
        ? data
        : sanitizeProfileForViewer(
            { ...data, hide_phone: isPhoneHidden, hide_dob: isDobHidden, hide_email: isEmailHidden },
            { isOwn: false, viewerPremium: premium }
          );

      setProfileData(safeData);
      if (data.cover_url) setCoverImageUri(data.cover_url);
      if (data.avatar_url) setAvatarImageUri(data.avatar_url);
      storeSet(userId, { profile: safeData, viewerPremium: premium });

      return safeData;
    } catch (error) {
      console.error('Error fetching profile:', error);
      return null;
    }
  }

  const fetchUserFeedPosts = async (userId, currentUserId = null) => {
    if (!userId) return;
    try {
      const { data: posts, error } = await supabase
        .from('posts')
        .select(`
          id,
          caption,
          image_url,
          created_at,
          user_id
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      if (!posts || posts.length === 0) {
        setUserPosts([]);
        AsyncStorage.setItem(`cached_posts_${userId}_${currentUserId || 'anon'}`, '[]').catch(() => {});
        storeSet(userId, { posts: [] });
        return;
      }

      const postIds = posts.map((p) => p.id);

      const [{ data: likes }, { data: commentsData }] = await Promise.all([
        supabase.from('post_likes').select('post_id, user_id').in('post_id', postIds),
        supabase.from('post_comments').select('post_id').in('post_id', postIds),
      ]);

      const formatted = posts.map((p) => {
        const postLikes = (likes || []).filter((l) => l.post_id === p.id);
        const postComments = (commentsData || []).filter((c) => c.post_id === p.id);
        const isLiked = currentUserId
          ? postLikes.some((l) => String(l.user_id) === String(currentUserId))
          : false;

        return {
          ...p,
          likesCount: postLikes.length,
          commentsCount: postComments.length,
          isLiked,
        };
      });

      setUserPosts(formatted);
      storeSet(userId, { posts: formatted.slice(0, 30) });
      // Keep the newest posts on the device so the next visit shows them instantly
      AsyncStorage.setItem(
        `cached_posts_${userId}_${currentUserId || 'anon'}`,
        JSON.stringify(formatted.slice(0, 30))
      ).catch(() => {});
    } catch (err) {
      console.warn('Error loading user posts on profile:', err?.message || err);
    }
  };

  const handleTogglePal = async () => {
    if (!currentUser?.id || !viewingUserId || togglingPal) return;
    setTogglingPal(true);

    const nextPalState = !isPal;
    setIsPal(nextPalState);
    setPalsCount((prev) => Math.max(0, prev + (nextPalState ? 1 : -1)));

    try {
      const cached = await AsyncStorage.getItem(`cached_my_pals_${currentUser.id}`);
      let palsArray = cached ? JSON.parse(cached) : [];
      if (nextPalState) {
        palsArray = [...new Set([...palsArray, String(viewingUserId)])];
      } else {
        palsArray = palsArray.filter((id) => id !== String(viewingUserId));
      }
      await AsyncStorage.setItem(`cached_my_pals_${currentUser.id}`, JSON.stringify(palsArray));
    } catch (_) {}

    try {
      const { success } = await togglePalConnection(currentUser.id, viewingUserId);
      if (!success) {
        setIsPal(!nextPalState);
        setPalsCount((prev) => Math.max(0, prev + (nextPalState ? -1 : 1)));
        return;
      }

      if (nextPalState) {
        sendPostNotification({
          type: 'pal',
          recipientId: viewingUserId,
          actorId: currentUser.id,
        }).catch((err) => console.warn('Pal notification failed:', err));
      }
    } catch (e) {
      setIsPal(!nextPalState);
      setPalsCount((prev) => Math.max(0, prev + (nextPalState ? -1 : 1)));
    } finally {
      setTogglingPal(false);
    }
  };

  const handleOpenPalsModal = async () => {
    setShowPalsModal(true);
    setLoadingPals(true);
    try {
      const profiles = await getPalsList(viewingUserId);
      setPalsList(profiles);
    } catch (e) {
      console.warn('Failed loading pals list:', e);
    } finally {
      setLoadingPals(false);
    }
  };

  // ==================== PERSISTENT PRIVACY TOGGLES ====================
  // The choice is saved to the database (source of truth) and to the local cache.
  // It stays exactly as the owner set it until the owner changes it again.
  const togglePrivacyField = (field) => {
    if (!isOwnProfile || !profileData?.id) return;

    const ownerId = profileData.id;
    const prevVal = Boolean(privacyRef.current[field]);
    const nextVal = !prevVal;

    // 1. Instant UI update
    privacyEpochRef.current += 1;
    applyOwnPrivacy({ [field]: nextVal });
    setProfileData((p) => (p ? { ...p, [field]: nextVal } : p));

    // 2. Cache + database save, queued so quick taps are applied in order
    privacyQueueRef.current = privacyQueueRef.current
      .then(async () => {
        await patchCachedProfile(ownerId, { [field]: nextVal });
        try {
          const { data, error } = await supabase
            .from('profiles')
            .update({ [field]: nextVal })
            .eq('id', ownerId)
            .select('id');
          if (error) throw error;
          if (!data || data.length === 0) throw new Error('No row was updated (check the column exists and RLS allows the update)');
        } catch (err) {
          console.warn(`Failed saving ${field}:`, err?.message || err);
          // Roll back, but only if the owner hasn't changed it again since
          if (privacyRef.current[field] === nextVal) {
            privacyEpochRef.current += 1;
            applyOwnPrivacy({ [field]: prevVal });
            setProfileData((p) => (p ? { ...p, [field]: prevVal } : p));
            await patchCachedProfile(ownerId, { [field]: prevVal });
            Alert.alert('Not saved', 'We could not save your privacy setting, so it was put back. Please check your connection and try again.');
          }
        }
      })
      .catch(() => {});

    return privacyQueueRef.current;
  };

  // Turning the hide switch ON asks for confirmation first (people can't call in an emergency).
  // Turning it back OFF (showing the number again) needs no warning.
  const handleToggleHidePhone = () => {
    if (!isOwnProfile || !profileData?.id) return;
    if (!privacyRef.current.hide_phone) {
      setShowHidePhoneWarning(true);
      return;
    }
    togglePrivacyField('hide_phone');
  };

  const confirmHidePhone = () => {
    setShowHidePhoneWarning(false);
    togglePrivacyField('hide_phone');
  };
  const handleToggleHideDob = () => togglePrivacyField('hide_dob');
  const handleToggleHideEmail = () => togglePrivacyField('hide_email');

  const handleLikePostOnProfile = async (post) => {
    if (!currentUser?.id) return;
    const nextLiked = !post.isLiked;
    const nextCount = Math.max(0, (post.likesCount || 0) + (nextLiked ? 1 : -1));

    setUserPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, isLiked: nextLiked, likesCount: nextCount } : p))
    );

    await likePost(post.id, post.isLiked, currentUser.id);
  };

  const handleOpenCommentsFromProfile = async (post) => {
    const completePost = {
      ...post,
      profile: profileData || currentUserProfile,
    };
    setSelectedPost(completePost);
    setShowCommentsModal(true);

    if (typeof hydrateCommentsFromCache === 'function') {
      hydrateCommentsFromCache(post.id, currentUser?.id);
    }
    await loadComments(post.id, currentUser?.id);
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

    setUserPosts((prev) =>
      prev.map((p) => (p.id === selectedPost.id ? { ...p, isLiked: nextLiked, likesCount: nextCount } : p))
    );

    await likePost(selectedPost.id, selectedPost.isLiked, currentUser.id);
  };

  const handleSharePostFromProfile = async (post) => {
    try {
      const parts = [];
      if (post.caption) parts.push(post.caption);
      if (post.image_url) parts.push(post.image_url);
      await Share.share({ message: parts.join('\n\n') || 'Check out this post' });
    } catch (err) {}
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

  const handlePushUserProfile = useCallback((targetUserId) => {
    if (!targetUserId) {
      Alert.alert('Notice', 'Unable to find this user profile.');
    }

    setActiveCommentMenu(null);
    setShowCommentsModal(false);

    setTimeout(() => {
      navigation?.navigate('UserProfile', { userId: targetUserId });
    }, 80);
  }, [navigation, setShowCommentsModal]);

  const fetchPhotosOnce = async (userId) => {
    if (!userId) return [];
    try {
      const { data: photos } = await supabase
        .from('posts')
        .select('image_url')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100);

      const photoUrls = photos?.map((p) => p.image_url).filter(Boolean) || [];
      setRecentPhotos(photoUrls);
      setGalleryPhotos(photoUrls);
      setPostsCount(String(photoUrls.length));
      storeSet(userId, { photos: photoUrls });
      return photoUrls;
    } catch (error) {
      console.error('Error loading photos:', error);
      return [];
    }
  };

  const makePhoneCall = (phoneNumber) => {
    if (!phoneNumber) return;
    Linking.openURL(`tel:${phoneNumber}`).catch(() => {
      Alert.alert('Error', 'Unable to make phone call');
    });
  };

  const openDirectChat = (targetUser = null) => {
    const userToChat = targetUser || profileData;
    if (!userToChat || !userToChat.id) return;

    const chatParams = {
      with: userToChat.id,
      name: userToChat.full_name || 'Pal',
      initialMessages: [],
    };

    try {
      navigation.navigate('Chat', {
        screen: 'ChatScreen',
        params: chatParams,
      });
    } catch (err) {
      navigation.navigate('ChatScreen', chatParams);
    }
  };

  // Opens the "Complete Profile" screen from whichever stack this profile is shown in.
  const openCompleteProfile = () => {
    forceRefreshRef.current = true; // reload the profile when the user comes back
    const params = { fromProfile: true };
    const routeNames = navigation?.getState?.()?.routeNames || [];
    if (routeNames.includes('CompleteProfile')) {
      navigation.navigate('CompleteProfile', params);
    } else {
      // This stack doesn't contain the screen, so open it through the Home tab
      navigation.navigate('Home', { screen: 'CompleteProfile', params });
    }
  };

  const pickImage = async (bucketName) => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: bucketName === 'covers' ? [16, 9] : [1, 1],
        quality: 0.7,
      });

      if (!result.canceled && result.assets?.length > 0) {
        await uploadImage(result.assets[0].uri, bucketName);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to pick image');
    }
  };

  const uploadImage = async (imageUri, bucketName) => {
    if (isUploadingRef.current) return;
    isUploadingRef.current = true;
    setUploading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const fileExtension = imageUri.split('.').pop()?.toLowerCase() || 'jpg';
      const fileName = `${user.id}-${Date.now()}.${fileExtension}`;
      const filePath = `${user.id}/${fileName}`;

      const base64 = await FileSystem.readAsStringAsync(imageUri, { encoding: FileSystem.EncodingType.Base64 });
      const arrayBuffer = decode(base64);

      const { error: uploadError } = await supabase.storage
        .from(bucketName)
        .upload(filePath, arrayBuffer, { contentType: `image/${fileExtension}`, upsert: true });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage.from(bucketName).getPublicUrl(filePath);
      const publicUrl = publicUrlData.publicUrl;

      if (bucketName === 'covers') {
        const { error } = await supabase.from('profiles').update({ cover_url: publicUrl }).eq('id', user.id);
        if (error) throw error;
        setCoverImageUri(publicUrl);
      } else {
        const { error } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', user.id);
        if (error) throw error;
        setAvatarImageUri(publicUrl);
        await supabase.from('posts').insert({ user_id: user.id, image_url: publicUrl, caption: 'Avatar' });
        await fetchPhotosOnce(user.id);
        await fetchUserFeedPosts(user.id, user.id);
      }
      Alert.alert('Success', `${bucketName === 'covers' ? 'Cover' : 'Avatar'} updated!`);
    } catch (error) {
      Alert.alert('Error', error.message || 'Upload failed');
    } finally {
      setUploading(false);
      isUploadingRef.current = false;
    }
  };

  const openEditModal = () => {
    const daysLeft = getDaysRemaining(profileData?.updated_at);
    if (daysLeft > 0) {
      Alert.alert(
        'Profile Locked',
        `To prevent fake profiles, details can only be changed once every 30 days. You can edit your profile again in ${daysLeft} day${daysLeft > 1 ? 's' : ''}.`
      );
      return;
    }

    setEditFullName(profileData?.full_name || '');
    setEditPhone(profileData?.phone || '');
    setEditProfession(profileData?.profession || '');
    setEditDob(profileData?.date_of_birth || '');
    setEditGender(profileData?.gender || '');
    setShowEditModal(true);
  };

  const saveProfileEdits = async () => {
    if (!editFullName.trim()) {
      Alert.alert('Validation', 'Name cannot be empty');
      return;
    }

    const daysLeft = getDaysRemaining(profileData?.updated_at);
    if (daysLeft > 0) {
      Alert.alert(
        'Profile Locked',
        `You cannot edit your profile yet. Please wait ${daysLeft} more day${daysLeft > 1 ? 's' : ''}.`
      );
      setShowEditModal(false);
      return;
    }

    setSavingProfile(true);
    try {
      const nowIso = new Date().toISOString();
      const updates = {
        full_name: editFullName.trim(),
        phone: editPhone.trim() || null,
        profession: editProfession.trim() || null,
        date_of_birth: editDob.trim() || null,
        gender: editGender.trim() || null,
        updated_at: nowIso,
      };

      const { error } = await supabase.from('profiles').update(updates).eq('id', profileData.id);
      if (error) throw error;

      const newProfile = { ...(profileData || {}), ...updates };
      setProfileData(newProfile);
      await cacheProfileData(profileData.id, newProfile, recentPhotos, true);
      Alert.alert('Success', 'Profile updated successfully! It is now locked for 30 days.');
      setShowEditModal(false);
    } catch (err) {
      console.error('Error saving profile:', err);
      Alert.alert('Error', 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const openBioModal = () => {
    setBioInput(profileData?.bio || '');
    setShowBioModal(true);
  };

  const saveBioEdit = async () => {
    setSavingBio(true);
    try {
      const trimmed = bioInput.trim();
      const { error } = await supabase
        .from('profiles')
        .update({ bio: trimmed || null, updated_at: new Date().toISOString() })
        .eq('id', profileData.id);
      if (error) throw error;

      const newProfile = { ...(profileData || {}), bio: trimmed || null };
      setProfileData(newProfile);
      await cacheProfileData(profileData.id, newProfile, recentPhotos, true);
      setShowBioModal(false);
    } catch (err) {
      console.error('Error saving bio:', err);
      Alert.alert('Error', 'Failed to update bio');
    } finally {
      setSavingBio(false);
    }
  };

  if (loading && !profileData) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!profileData) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.textSecondary }]}>Unable to load profile</Text>
      </View>
    );
  }

  const age = calculateAge(profileData?.date_of_birth);
  const editDaysRemaining = getDaysRemaining(profileData?.updated_at);
  const isProfileLocked = editDaysRemaining > 0;
  const visibleComments = comments.filter((c) => !hiddenCommentIds.has(c.id));

  const displayedPosts = userPosts.slice(0, visiblePostsCount);
  const displayedPhotos = recentPhotos.slice(0, visiblePhotosCount);

  // Consolidated Signup & Profile Information
  const isProviderAccount = Boolean(profileData.is_provider);
  const fullAddress = profileData.address || '';
  const lgaDisplay = profileData.local_government_area || profileData.lga || '';
  const stateDisplay = profileData.state || '';
  const countryDisplay = profileData.country || '';
  const joinedDateDisplay = formatJoinedDate(profileData.created_at || profileData.updated_at);

  // ==================== FLATLIST (posts / photos / reviews are list items, so only what is on screen is rendered) ====================
  const photoRows = [];
  for (let i = 0; i < displayedPhotos.length; i += 3) {
    photoRows.push({ id: `row-${i}`, start: i, items: displayedPhotos.slice(i, i + 3) });
  }
  const listData =
    activeTab === 'posts' ? displayedPosts : activeTab === 'photos' ? photoRows : (Array.isArray(ratings) ? ratings : []);

  const renderPostCard = (post) => (
                    <View key={post.id} style={[styles.userPostCard, { backgroundColor: colors.surfaceSecondary || '#F0F2F5', borderColor: colors.borderLight }]}>
                      <View style={styles.userPostHeader}>
                        <Image source={{ uri: avatarImageUri }} style={styles.postAvatarSmall} />
                        <View>
                          <Text style={[styles.postAuthorName, { color: colors.textPrimary }]}>{profileData.full_name}</Text>
                          <Text style={[styles.postDateText, { color: colors.textMuted }]}>
                            {formatTime(post.created_at)}
                          </Text>
                        </View>
                      </View>

                      {post.caption ? (
                        <Text style={[styles.postCaptionText, { color: colors.textPrimary }]}>{post.caption}</Text>
                      ) : null}

                      {post.image_url ? (
                        <TouchableOpacity activeOpacity={0.95} onPress={() => handleOpenCommentsFromProfile(post)}>
                          <Image source={{ uri: post.image_url }} style={styles.postImageFull} resizeMode="cover" />
                        </TouchableOpacity>
                      ) : null}

                      <View style={styles.postStatsFooter}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Ionicons name="thumbs-up" size={14} color={PINK_COLOR} />
                          <Text style={[styles.statFooterText, { color: colors.textMuted }]}>{post.likesCount || 0}</Text>
                        </View>
                        <TouchableOpacity onPress={() => handleOpenCommentsFromProfile(post)}>
                          <Text style={[styles.statFooterText, { color: colors.textMuted }]}>
                            {post.commentsCount || 0} comments
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View style={[styles.postActionsBar, { borderTopColor: colors.borderLight }]}>
                        <TouchableOpacity style={styles.postActionBtn} onPress={() => handleLikePostOnProfile(post)}>
                          <Ionicons
                            name={post.isLiked ? 'thumbs-up' : 'thumbs-up-outline'}
                            size={18}
                            color={post.isLiked ? PINK_COLOR : colors.textMuted}
                          />
                          <Text style={[styles.postActionBtnText, { color: post.isLiked ? PINK_COLOR : colors.textMuted }]}>
                            Like
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity style={styles.postActionBtn} onPress={() => handleOpenCommentsFromProfile(post)}>
                          <Ionicons name="chatbubble-outline" size={17} color={colors.textMuted} />
                          <Text style={[styles.postActionBtnText, { color: colors.textMuted }]}>Comment</Text>
                        </TouchableOpacity>

                        <TouchableOpacity style={styles.postActionBtn} onPress={() => handleSharePostFromProfile(post)}>
                          <MaterialCommunityIcons name="share-outline" size={20} color={colors.textMuted} />
                          <Text style={[styles.postActionBtnText, { color: colors.textMuted }]}>Share</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
  );

  const renderReviewCard = (item, idx) => (
                  <View key={item.id || idx} style={[styles.reviewCard, { backgroundColor: colors.surfaceSecondary, borderColor: colors.borderLight }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Image source={{ uri: item.profile?.avatar_url || 'https://via.placeholder.com/40' }} style={styles.reviewerAvatar} />
                        <Text style={[styles.reviewerName, { color: colors.textPrimary }]}>{item.profile?.full_name || 'Anonymous User'}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Ionicons name="star" size={14} color="#FFD700" />
                        <Text style={[styles.reviewRating, { color: colors.textPrimary, marginLeft: 4 }]}>{item.rating}</Text>
                      </View>
                    </View>
                    {item.comment ? <Text style={[styles.reviewComment, { color: colors.textSecondary }]}>{item.comment}</Text> : null}
                  </View>
  );

  const renderPhotoRow = (row) => (
    <View style={styles.photoRow}>
      {row.items.map((photo, i) => (
        <TouchableOpacity
          key={row.start + i}
          style={styles.gridImageWrapper}
          onPress={() => {
            setGalleryPhotos(recentPhotos);
            setGalleryInitialIndex(row.start + i);
            setShowGallery(true);
          }}
        >
          <Image source={{ uri: photo }} style={styles.gridImage} />
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderListItem = ({ item, index }) => (
    <View style={styles.listItemWrap}>
      {activeTab === 'posts'
        ? renderPostCard(item)
        : activeTab === 'photos'
        ? renderPhotoRow(item)
        : renderReviewCard(item, index)}
    </View>
  );

  const listKeyExtractor = (item, index) =>
    activeTab === 'photos' ? `photos-${item.id}` : `${activeTab}-${item.id ?? index}`;

  const hasMoreItems =
    (activeTab === 'posts' && visiblePostsCount < userPosts.length) ||
    (activeTab === 'photos' && visiblePhotosCount < recentPhotos.length);

  const loadMoreItems = () => {
    if (activeTab === 'posts' && visiblePostsCount < userPosts.length) {
      setVisiblePostsCount((prev) => Math.min(prev + POSTS_PAGE_SIZE, userPosts.length));
    } else if (activeTab === 'photos' && visiblePhotosCount < recentPhotos.length) {
      setVisiblePhotosCount((prev) => Math.min(prev + PHOTOS_PAGE_SIZE, recentPhotos.length));
    }
  };

  const emptyText =
    activeTab === 'posts' ? 'No posts published yet' : activeTab === 'photos' ? 'No photos uploaded yet' : 'No reviews yet';

  // Everything above the list: cover, profile card, details and the tab bar
  const listHeader = (
    <>
        {/* Cover Photo */}
        <View style={styles.coverContainer}>
          <Image source={{ uri: coverImageUri }} style={styles.coverPhoto} />
          {isOwnProfile && (
            <TouchableOpacity style={[styles.coverUploadBtn, { backgroundColor: colors.primary }]} onPress={() => pickImage('covers')} disabled={uploading}>
              {uploading ? <ActivityIndicator size={24} color={colors.textInverse} /> : <Ionicons name="camera" size={24} color={colors.textInverse} />}
            </TouchableOpacity>
          )}

          <View style={styles.topIcons}>
            <TouchableOpacity
              onPress={() => {
                if (navigation && typeof navigation.canGoBack === 'function' && navigation.canGoBack()) {
                  navigation.goBack();
                } else if (navigation && typeof navigation.goBack === 'function') {
                  navigation.goBack();
                }
              }}
              style={{ padding: 6 }}
            >
              <Ionicons name="arrow-back" size={24} color={colors.textInverse} />
            </TouchableOpacity>

            {isOwnProfile && (
              <TouchableOpacity
                style={[styles.settingsIconBtn, { backgroundColor: colors.primary }]}
                onPress={openEditModal}
              >
                <Ionicons name={isProfileLocked ? 'lock-closed' : 'pencil'} size={18} color={colors.textInverse} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Profile Card Header */}
        <View style={styles.profileSection}>
          <Image source={{ uri: avatarImageUri }} style={[styles.profileImage, { borderColor: colors.primary }]} />
          {isOwnProfile && (
            <TouchableOpacity style={[styles.cameraBtn, { backgroundColor: colors.primary }]} onPress={() => pickImage('avatars')} disabled={uploading}>
              {uploading ? <ActivityIndicator size={22} color={colors.textInverse} /> : <Ionicons name="camera" size={22} color={colors.textInverse} />}
            </TouchableOpacity>
          )}

          <View style={{ width: '100%', marginTop: 15, alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 6 }}>
              <Text style={[styles.name, { color: colors.textPrimary }]}>{profileData.full_name || 'User'}</Text>
              <VerifiedBadge
                isVerified={profileData?.is_verified}
                showGetVerified={isOwnProfile}
                onPressGetVerified={() => navigation.navigate('Profile', { screen: 'Verification' })}
                accentColor={colors.primary}
              />

              {!isOwnProfile && isPal !== null && (
                <TouchableOpacity
                  style={[
                    styles.namePalBtn,
                    isPal
                      ? [styles.namePalBtnActive, { borderColor: colors.borderLight }]
                      : { backgroundColor: colors.primary },
                  ]}
                  onPress={handleTogglePal}
                  disabled={togglingPal}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={isPal ? 'checkmark' : 'person-add'}
                    size={13}
                    color={isPal ? colors.textPrimary : colors.textInverse}
                  />
                  <Text
                    style={[
                      styles.namePalBtnText,
                      { color: isPal ? colors.textPrimary : colors.textInverse },
                    ]}
                  >
                    {isPal ? 'Pal' : 'Add Pal'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Account Role Badge (Provider vs Customer) */}
            <View style={[styles.accountTypeBadge, { backgroundColor: isProviderAccount ? '#FDF2F8' : '#F0FDF4', borderColor: isProviderAccount ? '#FCE7F3' : '#DCFCE7' }]}>
              <Ionicons
                name={isProviderAccount ? 'construct-outline' : 'person-outline'}
                size={14}
                color={isProviderAccount ? colors.primary : '#16A34A'}
              />
              <Text style={[styles.accountTypeText, { color: isProviderAccount ? colors.primary : '#16A34A' }]}>
                {isProviderAccount ? 'Service Provider' : 'Customer Account'}
              </Text>
            </View>

            <Text style={[styles.username, { color: colors.primary, marginTop: 4 }]}>
              @{profileData.full_name?.toLowerCase().replace(/\s+/g, '_') || 'user'}
            </Text>

            {/* Bio Row */}
            <View style={[styles.bioRow, { justifyContent: 'center', paddingHorizontal: 14, marginTop: 10 }]}>
              {profileData?.bio ? (
                <Text style={[styles.bioText, { color: colors.text, textAlign: 'center' }]}>{profileData.bio}</Text>
              ) : (
                <Text style={[styles.bioText, { color: colors.textMuted, textAlign: 'center' }]}>No bio yet</Text>
              )}
              {isOwnProfile && (
                <TouchableOpacity onPress={openBioModal} style={[styles.bioEditBtn, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="pencil" size={16} color={colors.primary} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Pals & Counter Bar */}
          <View style={[styles.statsRow, { borderColor: colors.borderLight }]}>
            <TouchableOpacity style={styles.statBox} onPress={handleOpenPalsModal} activeOpacity={0.7}>
              <Text style={[styles.statNumber, { color: colors.textPrimary }]}>{palsCount}</Text>
              <Text style={[styles.statLabel, { color: colors.primary, fontWeight: '700' }]}>Pals</Text>
            </TouchableOpacity>

            <View style={[styles.statDivider, { backgroundColor: colors.borderLight }]} />

            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: colors.textPrimary }]}>{postsCount}</Text>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Photos</Text>
            </View>

            <View style={[styles.statDivider, { backgroundColor: colors.borderLight }]} />

            <View style={styles.statBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="star" size={16} color="#FFD700" style={{ marginRight: 4 }} />
                <Text style={[styles.statNumber, { color: colors.textPrimary }]}>
                  {averageRating ? Number(averageRating).toFixed(1) : '0.0'}
                </Text>
              </View>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>{ratingsCount} Ratings</Text>
            </View>
          </View>

          {/* ========================================================================= */}
          {/* ALL SIGNUP INFORMATION SECTION (ACCOUNT & CONTACT DETAILS) */}
          {/* ========================================================================= */}
          <View style={[styles.infoCardWrapper, { backgroundColor: colors.surfaceSecondary || '#F8FAFC', borderColor: colors.borderLight }]}>
            <View style={styles.infoCardHeader}>
              <Text style={[styles.infoCardTitle, { color: colors.textPrimary }]}>Account & Details</Text>
              {isOwnProfile && (
                <TouchableOpacity
                  style={styles.infoEditBtn}
                  onPress={openEditModal}
                >
                  <Ionicons name="create-outline" size={15} color={colors.primary} />
                  <Text style={[styles.infoEditBtnText, { color: colors.primary }]}>Edit</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* 1. Email (Owner can toggle mask; visitors see •••••••• by default unless owner unmasked) */}
            <View style={styles.detailRow}>
              <Ionicons name="mail-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Email:</Text>
              {isOwnProfile ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={handleToggleHideEmail}
                  style={styles.phoneActionContainer}
                >
                  <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                    {hideEmail ? '••••••••' : (profileData?.email || 'Not provided')}
                  </Text>
                  <View style={{ padding: 4 }}>
                    <Ionicons
                      name={hideEmail ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={hideEmail ? '#EF4444' : colors.primary}
                    />
                  </View>
                </TouchableOpacity>
              ) : hideEmail ? (
                <Text style={[styles.detailValue, { color: colors.textMuted, flex: 1, letterSpacing: 2 }]}>
                  ••••••••
                </Text>
              ) : (
                <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]} numberOfLines={1}>
                  {profileData?.email || 'Not provided'}
                </Text>
              )}
            </View>

            {/* 2. Phone (Click to toggle mask ••••••••) */}
            <View style={styles.detailRow}>
              <Ionicons name="call-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Phone:</Text>
              {isOwnProfile ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={handleToggleHidePhone}
                  style={styles.phoneActionContainer}
                >
                  <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                    {hidePhone
                      ? '••••••••'
                      : (profileData?.phone || 'Not specified')}
                  </Text>
                  <View style={{ padding: 4 }}>
                    <Ionicons
                      name={hidePhone ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={hidePhone ? '#EF4444' : colors.primary}
                    />
                  </View>
                </TouchableOpacity>
              ) : hidePhone ? (
                <Text style={[styles.detailValue, { color: colors.textMuted, flex: 1, letterSpacing: 2 }]}>
                  ••••••••
                </Text>
              ) : viewerIsPremium ? (
                profileData?.phone ? (
                  <View style={styles.phoneActionContainer}>
                    <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                      {profileData.phone}
                    </Text>
                    <View style={styles.actionButtonsRow}>
                      <TouchableOpacity
                        style={[styles.contactIconBtn, { backgroundColor: colors.primary }]}
                        onPress={() => makePhoneCall(profileData.phone)}
                      >
                        <Ionicons name="call" size={16} color={colors.textInverse} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.contactIconBtn, { backgroundColor: colors.primary, marginLeft: 8 }]}
                        onPress={() => openDirectChat()}
                      >
                        <Ionicons name="chatbubble-ellipses" size={16} color={colors.textInverse} />
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <Text style={[styles.detailValue, { color: colors.textMuted, flex: 1 }]}>Not specified</Text>
                )
              ) : (
                <TouchableOpacity style={{ flex: 1 }} onPress={() => navigation.navigate('Profile', { screen: 'Verification' })}>
                  <Text style={[styles.subscribeText, { color: colors.primary }]}>Subscribe to view contact number</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* 3. Date of Birth & Age (Click to toggle mask ••••••••) */}
            <View style={styles.detailRow}>
              <Ionicons name="calendar-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Born:</Text>
              {isOwnProfile ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={handleToggleHideDob}
                  style={styles.phoneActionContainer}
                >
                  <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                    {hideDob
                      ? '••••••••'
                      : (profileData?.date_of_birth
                          ? `${profileData.date_of_birth} ${age !== null ? `(${age} yrs)` : ''}`
                          : 'Not set')}
                  </Text>
                  <View style={{ padding: 4 }}>
                    <Ionicons
                      name={hideDob ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={hideDob ? '#EF4444' : colors.primary}
                    />
                  </View>
                </TouchableOpacity>
              ) : hideDob ? (
                <Text style={[styles.detailValue, { color: colors.textMuted, flex: 1, letterSpacing: 2 }]}>
                  ••••••••
                </Text>
              ) : (
                <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                  {profileData?.date_of_birth
                    ? `${profileData.date_of_birth} ${age !== null ? `(${age} yrs)` : ''}`
                    : 'Not set'}
                </Text>
              )}
            </View>

            {/* 4. Gender */}
            <View style={styles.detailRow}>
              <Ionicons name="transgender-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Gender:</Text>
              <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                {formatGender(profileData?.gender)}
              </Text>
            </View>

            {/* 5. Profession & Trade */}
            {isProviderAccount && (
              <View style={styles.detailRow}>
                <Ionicons name="hammer-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
                <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Profession:</Text>
                <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1, fontWeight: '700' }]}>
                  {profileData?.profession || 'Artisan / Provider'}
                </Text>
              </View>
            )}

            {/* 6. Location / LGA / State / Country */}
            <View style={styles.detailRow}>
              <Ionicons name="location-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Location:</Text>
              <View style={{ flex: 1 }}>
                {lgaDisplay || stateDisplay || countryDisplay ? (
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]} numberOfLines={2}>
                    {[lgaDisplay, stateDisplay, countryDisplay].filter(Boolean).join(', ')}
                  </Text>
                ) : (
                  <Text style={[styles.detailValue, { color: colors.textMuted }]}>Not set</Text>
                )}
              </View>
            </View>

            {/* 7. Exact Address */}
            <View style={styles.detailRow}>
              <Ionicons name="home-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Address:</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.detailValue, { color: fullAddress ? colors.textPrimary : colors.textMuted }]} numberOfLines={2}>
                  {fullAddress || 'No address set yet'}
                </Text>
                {isOwnProfile && (
                  <TouchableOpacity
                    style={{ marginTop: 4 }}
                    onPress={openCompleteProfile}
                  >
                    <Text style={{ fontSize: 12, color: colors.primary, fontWeight: '700' }}>
                      {fullAddress ? 'Update location & address' : '+ Add your location'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* 8. Joined / Registered Date */}
            {joinedDateDisplay && (
              <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} style={{ marginRight: 10 }} />
                <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Joined:</Text>
                <Text style={[styles.detailValue, { color: colors.textPrimary, flex: 1 }]}>
                  {joinedDateDisplay}
                </Text>
              </View>
            )}
          </View>

          {/* Navigation Tabs */}
          <View style={[styles.tabBar, { borderBottomColor: colors.borderLight }]}>
            <TouchableOpacity
              style={[styles.tabItem, activeTab === 'posts' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
              onPress={() => setActiveTab('posts')}
            >
              <Ionicons name="newspaper-outline" size={18} color={activeTab === 'posts' ? colors.primary : colors.textMuted} />
              <Text style={[styles.tabText, { color: activeTab === 'posts' ? colors.primary : colors.textMuted }]}>Posts</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabItem, activeTab === 'photos' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
              onPress={() => setActiveTab('photos')}
            >
              <Ionicons name="images-outline" size={18} color={activeTab === 'photos' ? colors.primary : colors.textMuted} />
              <Text style={[styles.tabText, { color: activeTab === 'photos' ? colors.primary : colors.textMuted }]}>Photos</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabItem, activeTab === 'reviews' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
              onPress={() => setActiveTab('reviews')}
            >
              <Ionicons name="star-outline" size={18} color={activeTab === 'reviews' ? colors.primary : colors.textMuted} />
              <Text style={[styles.tabText, { color: activeTab === 'reviews' ? colors.primary : colors.textMuted }]}>Reviews</Text>
            </TouchableOpacity>
          </View>

        </View>
        <View style={{ height: 14 }} />
    </>
  );

  return (
    <>
      <FlatList
        style={[styles.container, { backgroundColor: colors.background }]}
        data={listData}
        keyExtractor={listKeyExtractor}
        renderItem={renderListItem}
        extraData={[colors, avatarImageUri, profileData?.full_name]}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={<Text style={[styles.noContentText, { color: colors.textMuted }]}>{emptyText}</Text>}
        ListFooterComponent={
          <View>
            {hasMoreItems && <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 14 }} />}
            <View style={{ height: 60 }} />
          </View>
        }
        onEndReached={loadMoreItems}
        onEndReachedThreshold={0.6}
        showsVerticalScrollIndicator={false}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={7}
      />

      {/* ==================== HIDE PHONE WARNING MODAL ==================== */}
      <Modal
        visible={showHidePhoneWarning}
        transparent
        animationType="fade"
        onRequestClose={() => setShowHidePhoneWarning(false)}
      >
        <View style={styles.warnOverlay}>
          <View style={[styles.warnCard, { backgroundColor: colors.surface }]}>
            <View style={styles.warnIconCircle}>
              <Ionicons name="eye-off-outline" size={30} color="#D97706" />
            </View>

            <Text style={[styles.warnTitle, { color: colors.textPrimary }]}>Hide your phone number?</Text>
            <Text style={[styles.warnMessage, { color: colors.textMuted }]}>
              Turning this on will hide your number from everyone, including premium members.
            </Text>

            <View style={styles.warnNotice}>
              <Ionicons name="warning-outline" size={18} color="#B45309" style={{ marginTop: 1 }} />
              <Text style={styles.warnNoticeText}>
                People will not be able to call you, even in an emergency.
              </Text>
            </View>

            <Text style={[styles.warnFootnote, { color: colors.textMuted }]}>
              You can show your number again at any time by tapping the eye icon.
            </Text>

            <View style={styles.warnButtonsRow}>
              <TouchableOpacity
                style={[styles.warnBtn, { backgroundColor: colors.surfaceSecondary || '#F1F5F9', borderColor: colors.borderLight || '#E2E8F0', borderWidth: 1 }]}
                onPress={() => setShowHidePhoneWarning(false)}
                activeOpacity={0.8}
              >
                <Text style={[styles.warnBtnText, { color: colors.textPrimary }]}>Keep Visible</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.warnBtn, { backgroundColor: colors.primary }]}
                onPress={confirmHidePhone}
                activeOpacity={0.8}
              >
                <Text style={[styles.warnBtnText, { color: colors.textInverse || '#fff' }]}>Hide Number</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ==================== PALS MODAL ==================== */}
      <Modal visible={showPalsModal} animationType="slide" transparent onRequestClose={() => setShowPalsModal(false)}>
        <View style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
          <View style={[styles.palsModalContent, { backgroundColor: colors.surface }]}>
            <View style={styles.palsModalHeader}>
              <Text style={[styles.palsModalTitle, { color: colors.textPrimary }]}>Pals ({palsCount})</Text>
              <TouchableOpacity onPress={() => setShowPalsModal(false)}>
                <Ionicons name="close" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {loadingPals ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 30 }} />
            ) : (
              <FlatList
                data={palsList}
                keyExtractor={(item) => String(item.id)}
                showsVerticalScrollIndicator={false}
                renderItem={({ item }) => (
                  <View style={[styles.palRow, { borderBottomColor: colors.borderLight }]}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                      onPress={() => {
                        setShowPalsModal(false);
                        handlePushUserProfile(item.id);
                      }}
                    >
                      <Image
                        source={{
                          uri:
                            item.avatar_url ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name || 'U')}&background=FF1493&color=fff`,
                        }}
                        style={styles.palAvatar}
                      />
                      <View style={{ marginLeft: 10, flex: 1 }}>
                        <Text style={[styles.palName, { color: colors.textPrimary }]} numberOfLines={1}>
                          {item.full_name}
                        </Text>
                        <Text style={[styles.palProfession, { color: colors.textMuted }]} numberOfLines={1}>
                          {item.profession || 'Fastme Member'}
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.palActionBtn, { backgroundColor: colors.primary }]}
                      onPress={() => {
                        setShowPalsModal(false);
                        openDirectChat(item);
                      }}
                    >
                      <Ionicons name="chatbubble-ellipses" size={15} color="#fff" />
                      <Text style={styles.palActionBtnText}>Message</Text>
                    </TouchableOpacity>
                  </View>
                )}
                ListEmptyComponent={
                  <Text style={[styles.noContentText, { color: colors.textMuted, paddingVertical: 30 }]}>
                    No pals added yet
                  </Text>
                }
              />
            )}
          </View>
        </View>
      </Modal>

      {/* ==================== COMMENTS MODAL ==================== */}
      <Modal visible={showCommentsModal} animationType="slide" transparent={false}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}
          >
            <View style={[styles.modalHeader, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
              <TouchableOpacity onPress={() => setShowCommentsModal(false)} style={{ padding: 4 }}>
                <Ionicons name="arrow-back" size={24} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.modalHeaderTitle, { color: colors.text }]}>Comments</Text>
              <View style={{ width: 28 }} />
            </View>

            <FlatList
              ref={commentsFlatListRef}
              data={visibleComments}
              keyExtractor={(item) => String(item.id)}
              showsVerticalScrollIndicator={false}
              initialNumToRender={8}
              maxToRenderPerBatch={10}
              windowSize={5}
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
                              avatarImageUri ||
                              `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                selectedPost.profile?.full_name || 'User'
                              )}&background=FF1493&color=fff`,
                          }}
                          style={styles.fbAvatar}
                        />
                        <View style={styles.fbHeaderInfo}>
                          <View style={styles.fbNameRow}>
                            <Text style={[styles.fbName, { color: colors.text }]}>
                              {selectedPost.profile?.full_name || profileData?.full_name || 'User'}
                            </Text>
                            {(selectedPost.profile?.is_verified || profileData?.is_verified) && (
                              <VerifiedBadge isVerified badgeSize={14} style={{ marginLeft: 4 }} />
                            )}
                          </View>
                          <View style={styles.fbMetaRow}>
                            <Text style={[styles.fbMetaText, { color: colors.textMuted || '#65676B' }]}>
                              Recommended post · {formatTime(selectedPost.created_at)}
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
                      <TouchableOpacity style={styles.fbActionBtn} onPress={handleLikePostInModal}>
                        <Ionicons
                          name={selectedPost.isLiked ? 'thumbs-up' : 'thumbs-up-outline'}
                          size={18}
                          color={selectedPost.isLiked ? PINK_COLOR : colors.textMuted || '#65676B'}
                        />
                        <Text style={[styles.fbActionLabel, { color: selectedPost.isLiked ? PINK_COLOR : colors.textMuted || '#65676B' }]}>
                          Like
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity style={styles.fbActionBtn} onPress={() => handleSharePostFromProfile(selectedPost)}>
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
                <ProfileCommentItem
                  comment={comment}
                  postId={selectedPost?.id}
                  currentUserId={currentUser?.id}
                  currentUserProfile={currentUserProfile}
                  onReplySuccess={() => loadComments(selectedPost.id, currentUser?.id)}
                  onCommentPress={(c) => setActiveCommentMenu(c)}
                  onPressProfile={handlePushUserProfile}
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

            <View style={[styles.commentInputBox, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
              <TextInput
                style={[
                  styles.commentTextInput,
                  { backgroundColor: colors.surfaceSecondary || '#F0F2F5', color: colors.text },
                ]}
                placeholder="Write a comment..."
                placeholderTextColor={colors.textMuted || '#65676B'}
                value={commentText}
                onChangeText={setCommentText}
                editable={!postingComment}
              />
              <TouchableOpacity
                style={[styles.sendCommentBtn, { backgroundColor: PINK_COLOR }]}
                onPress={async () => {
                  if (!commentText.trim() || !selectedPost?.id || !currentUser?.id) return;
                  await postComment(selectedPost.id, currentUser.id, commentText, currentUserProfile);
                  await loadComments(selectedPost.id, currentUser.id);
                  setCommentText('');
                  setTimeout(() => {
                    commentsFlatListRef.current?.scrollToEnd({ animated: true });
                  }, 200);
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

                <TouchableOpacity
                  style={styles.sheetOption}
                  onPress={() => {
                    const authorId =
                      activeCommentMenu?.user_id ||
                      activeCommentMenu?.profile?.id ||
                      activeCommentMenu?.author_id ||
                      activeCommentMenu?.user?.id;

                    handlePushUserProfile(authorId);
                  }}
                >
                  <Ionicons name="person-outline" size={20} color={colors.text} />
                  <Text style={[styles.sheetOptionText, { color: colors.text }]}>View profile</Text>
                </TouchableOpacity>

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

                    <TouchableOpacity style={styles.sheetOption} onPress={handleReportComment}>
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

      {/* ==================== EDIT COMMENT MODAL ==================== */}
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

      {/* ==================== EDIT PROFILE INFO MODAL ==================== */}
      <Modal visible={showEditModal} animationType="slide" transparent onRequestClose={() => setShowEditModal(false)}>
        <TouchableOpacity style={[styles.modalOverlay, { backgroundColor: colors.overlay }]} activeOpacity={1} onPress={() => setShowEditModal(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.bottomSheetContainer, { backgroundColor: colors.surface }]}>
            <View style={styles.bottomSheetHeader}>
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginTop: 8 }}>
                <Text style={[styles.editTitle, { color: colors.textPrimary }]}>Edit Profile Info</Text>
                <TouchableOpacity onPress={() => setShowEditModal(false)}>
                  <Ionicons name="close" size={24} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
                Profile info can only be updated once every 30 days.
              </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ width: '100%' }}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>Full name</Text>
              <TextInput
                value={editFullName}
                onChangeText={setEditFullName}
                style={[styles.input, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, color: colors.text }]}
              />

              <Text style={[styles.label, { color: colors.textPrimary }]}>Phone</Text>
              <TextInput
                value={editPhone}
                onChangeText={setEditPhone}
                style={[styles.input, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, color: colors.text }]}
                keyboardType="phone-pad"
              />

              <Text style={[styles.label, { color: colors.textPrimary }]}>Profession</Text>
              <TextInput
                value={editProfession}
                onChangeText={setEditProfession}
                style={[styles.input, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, color: colors.text }]}
              />

              <Text style={[styles.label, { color: colors.textPrimary }]}>Date of Birth</Text>
              <TextInput
                value={editDob}
                onChangeText={setEditDob}
                style={[styles.input, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, color: colors.text }]}
                placeholder="YYYY-MM-DD"
              />

              <Text style={[styles.label, { color: colors.textPrimary }]}>Gender</Text>
              <TextInput
                value={editGender}
                onChangeText={setEditGender}
                style={[styles.input, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, color: colors.text }]}
                placeholder="Male, Female, Non-binary..."
              />

              <View style={{ height: 20 }} />

              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 20 }}>
                <TouchableOpacity style={[styles.btn, styles.cancelBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]} onPress={() => setShowEditModal(false)}>
                  <Text style={[styles.cancelBtnText, { color: colors.textPrimary }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.saveBtn, { backgroundColor: colors.primary }]} onPress={saveProfileEdits} disabled={savingProfile}>
                  {savingProfile ? <ActivityIndicator color={colors.textInverse} /> : <Text style={[styles.saveBtnText, { color: colors.textInverse }]}>Save Changes</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ==================== EDIT BIO MODAL ==================== */}
{/* ==================== EDIT BIO MODAL ==================== */}
<Modal visible={showBioModal} animationType="slide" transparent onRequestClose={() => setShowBioModal(false)}>
  <KeyboardAvoidingView
    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    style={{ flex: 1 }}
  >
    <TouchableOpacity
      style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}
      activeOpacity={1}
      onPress={() => setShowBioModal(false)}
    >
      <TouchableOpacity activeOpacity={1} style={[styles.bottomSheetContainer, { backgroundColor: colors.surface }]}>
        <View style={styles.bottomSheetHeader}>
          <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginTop: 8 }}>
            <Text style={[styles.editTitle, { color: colors.textPrimary }]}>Edit Bio</Text>
            <TouchableOpacity onPress={() => setShowBioModal(false)}>
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
        </View>

        <TextInput
          value={bioInput}
          onChangeText={setBioInput}
          style={[
            styles.input,
            {
              height: 100,
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.border,
              color: colors.text,
              textAlignVertical: 'top',
            },
          ]}
          placeholder="Write a short bio..."
          multiline
          maxLength={200}
        />

        <View style={{ height: 20 }} />

        <View style={{ flexDirection: 'row', gap: 12, marginBottom: 20 }}>
          <TouchableOpacity
            style={[styles.btn, styles.cancelBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
            onPress={() => setShowBioModal(false)}
          >
            <Text style={[styles.cancelBtnText, { color: colors.textPrimary }]}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, styles.saveBtn, { backgroundColor: colors.primary }]}
            onPress={saveBioEdit}
            disabled={savingBio}
          >
            {savingBio ? (
              <ActivityIndicator color={colors.textInverse} />
            ) : (
              <Text style={[styles.saveBtnText, { color: colors.textInverse }]}>Save Bio</Text>
            )}
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </TouchableOpacity>
  </KeyboardAvoidingView>
</Modal>

      {/* Photo Gallery Modal */}
      <Modal visible={showGallery} transparent animationType="fade">
        <FullScreenGallery
          photos={galleryPhotos}
          initialIndex={galleryInitialIndex}
          onClose={() => setShowGallery(false)}
        />
      </Modal>
    </>
  );
}

// ==================== STYLES ====================
const styles = StyleSheet.create({
  container: { flex: 1 },
  listItemWrap: { paddingHorizontal: 20 },
  photoRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },

  // Hide-phone warning dialog
  warnOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  warnCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
    alignItems: 'center',
    elevation: 10,
  },
  warnIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEF3C7',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  warnTitle: { fontSize: 19, fontWeight: '800', textAlign: 'center', letterSpacing: -0.2 },
  warnMessage: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  warnNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 16,
    width: '100%',
  },
  warnNoticeText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#92400E', fontWeight: '600' },
  warnFootnote: { fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 12 },
  warnButtonsRow: { flexDirection: 'row', gap: 10, marginTop: 20, width: '100%' },
  warnBtn: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  warnBtnText: { fontSize: 14, fontWeight: '700' },
  coverContainer: { position: 'relative' },
  coverPhoto: { width: '100%', height: 260 },
  coverUploadBtn: {
    position: 'absolute',
    bottom: 15,
    right: 20,
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topIcons: {
    position: 'absolute',
    top: 55,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  settingsIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileSection: {
    alignItems: 'center',
    marginTop: -70,
    paddingHorizontal: 20,
  },
  profileImage: {
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 5,
  },
  cameraBtn: {
    position: 'absolute',
    top: 95,
    right: 125,
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  name: { fontSize: 24, fontWeight: 'bold' },
  username: { fontSize: 15 },
  namePalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    marginLeft: 6,
    gap: 4,
  },
  namePalBtnActive: {
    backgroundColor: 'transparent',
    borderWidth: 1,
  },
  namePalBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  accountTypeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 6,
  },
  accountTypeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  bioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    paddingHorizontal: 14,
    width: '100%',
  },
  bioText: { flexShrink: 1, textAlign: 'center', fontSize: 14, lineHeight: 19 },
  bioEditBtn: { marginLeft: 8, padding: 6, borderRadius: 12 },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    width: '100%',
    marginVertical: 18,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  statBox: { alignItems: 'center', flex: 1 },
  statNumber: { fontSize: 18, fontWeight: '700' },
  statLabel: { fontSize: 13, marginTop: 2 },
  statDivider: { width: 1, height: 32, marginHorizontal: 8 },

  // Details Info Card
  infoCardWrapper: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 6,
  },
  infoCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  infoCardTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  infoEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  infoEditBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F1F5F9',
  },
  detailLabel: {
    width: 82,
    fontWeight: '600',
    fontSize: 13,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '500',
  },
  phoneActionContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionButtonsRow: { flexDirection: 'row', alignItems: 'center' },
  contactIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  subscribeText: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },

  tabBar: {
    flexDirection: 'row',
    width: '100%',
    marginTop: 22,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    gap: 6,
  },
  tabText: { fontSize: 14, fontWeight: '700' },
  userPostCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginBottom: 14,
  },
  userPostHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  postAvatarSmall: { width: 34, height: 34, borderRadius: 17, marginRight: 8 },
  postAuthorName: { fontSize: 14, fontWeight: '700' },
  postDateText: { fontSize: 11 },
  postCaptionText: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  postImageFull: { width: '100%', height: 220, borderRadius: 10, marginBottom: 8 },
  postStatsFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingBottom: 6,
  },
  statFooterText: { fontSize: 12, marginLeft: 4 },
  postActionsBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    marginTop: 4,
  },
  postActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  postActionBtnText: { fontSize: 13, fontWeight: '600' },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridImageWrapper: {
    width: (width - 56) / 3,
    height: (width - 56) / 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  gridImage: { width: '100%', height: '100%' },
  noContentText: { fontSize: 14, textAlign: 'center', marginVertical: 20 },
  reviewCard: { padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 6 },
  reviewerAvatar: { width: 32, height: 32, borderRadius: 16, marginRight: 8 },
  reviewerName: { fontSize: 14, fontWeight: '600' },
  reviewRating: { fontSize: 14, fontWeight: '700' },
  reviewComment: { fontSize: 13, marginTop: 6 },
  errorText: { fontSize: 16 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  bottomSheetContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 20,
    maxHeight: height * 0.82,
    alignItems: 'center',
  },
  bottomSheetHeader: { width: '100%', alignItems: 'center', paddingVertical: 12 },
  sheetHandle: { width: 40, height: 5, borderRadius: 3, marginBottom: 8 },
  editTitle: { fontSize: 18, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', marginTop: 10 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 6 },
  btn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  cancelBtn: { marginRight: 8, borderWidth: 1 },
  cancelBtnText: {},
  saveBtn: {},
  saveBtnText: { fontWeight: '700' },
  palsModalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 30,
    maxHeight: height * 0.75,
  },
  palsModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  palsModalTitle: { fontSize: 18, fontWeight: '800' },
  palRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  palAvatar: { width: 44, height: 44, borderRadius: 22 },
  palName: { fontSize: 15, fontWeight: '700' },
  palProfession: { fontSize: 12, marginTop: 2 },
  palActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  palActionBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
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
  fbMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  fbMetaText: {
    fontSize: 12,
    fontWeight: '400',
  },
  fbCaptionWrapper: {
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  fbCaption: {
    fontSize: 15,
    lineHeight: 21,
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
  replyInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginLeft: 44,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  replyTextInput: {
    flex: 1,
    fontSize: 13,
    maxHeight: 60,
  },
  replySubmitBtn: {
    padding: 6,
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