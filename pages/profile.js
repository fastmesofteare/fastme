import React, { useState, useEffect } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';

import { supabase } from '../confi/supabase';

// Import Zustand Stores
import { useAuthStore } from '../store/useAuthStore';
import { useRatingStore } from '../store/useRatingStore';

const INTENT_OPTIONS = [
  { display: 'Dating 💕', value: 'dating' },
  { display: 'Friendship 🤝', value: 'friendship' },
  { display: 'Networking 💼', value: 'networking' },
  { display: 'Casual Chat 💬', value: 'casual_chat' },
];

const GENDER_OPTIONS = [
  { display: 'Male', value: 'male' },
  { display: 'Female', value: 'female' },
  { display: 'Non-binary', value: 'non-binary' },
  { display: 'Prefer not to say', value: 'prefer_not_to_say' },
];

const { width, height } = Dimensions.get('window');

// ==================== FULL SCREEN GALLERY ====================
function FullScreenGallery({ photos, initialIndex = 0, onClose }) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const scrollX = React.useRef(new Animated.Value(0)).current;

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
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={28} color="#fff" />
        </TouchableOpacity>
      </View>

      <Animated.ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        onScrollEndDrag={onScrollEnd}
        scrollEventThrottle={16}
        style={galleryStyles.scrollView}
      >
        {photos.map((photo, index) => (
          <View key={index} style={galleryStyles.slide}>
            <Image source={{ uri: photo }} style={galleryStyles.image} resizeMode="contain" />
          </View>
        ))}
      </Animated.ScrollView>

      <View style={galleryStyles.footer}>
        <Text style={galleryStyles.pageCounter}>
          {currentIndex + 1} / {photos.length}
        </Text>
      </View>
    </View>
  );
}

const galleryStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.7)' },
  scrollView: { flex: 1 },
  slide: { width, height, justifyContent: 'center', alignItems: 'center' },
  image: { width, height: '100%' },
  footer: { padding: 16, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center' },
  pageCounter: { color: '#fff', fontSize: 14, fontWeight: '600' },
});

// ==================== RATING MODAL COMPONENT ====================
function RatingModal({ visible, onClose, onSubmit, isSubmitting, currentRating }) {
  const [rating, setRating] = useState(currentRating?.rating || 0);
  const [comment, setComment] = useState(currentRating?.comment || '');

  useEffect(() => {
    if (currentRating) {
      setRating(currentRating.rating);
      setComment(currentRating.comment || '');
    } else {
      setRating(0);
      setComment('');
    }
  }, [currentRating, visible]);

  const handleSubmit = () => {
    if (rating === 0) {
      Alert.alert('Error', 'Please select a rating');
      return;
    }
    onSubmit(rating, comment);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={ratingStyles.overlay}>
        <View style={ratingStyles.container}>
          <View style={ratingStyles.header}>
            <Text style={ratingStyles.title}>
              {currentRating ? 'Update Rating' : 'Rate This User'}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={24} color="#1F2937" />
            </TouchableOpacity>
          </View>

          {/* Star Rating */}
          <View style={ratingStyles.starContainer}>
            <Text style={ratingStyles.ratingLabel}>How would you rate this user?</Text>
            <View style={ratingStyles.stars}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setRating(star)}
                  style={ratingStyles.starWrapper}
                >
                  <Ionicons
                    name={star <= rating ? 'star' : 'star-outline'}
                    size={40}
                    color={star <= rating ? '#EB4FA3' : '#D1D5DB'}
                  />
                </TouchableOpacity>
              ))}
            </View>
            {rating > 0 && (
              <Text style={ratingStyles.ratingValue}>
                {rating} / 5 Stars
              </Text>
            )}
          </View>

          {/* Comment */}
          <View style={ratingStyles.commentSection}>
            <Text style={ratingStyles.commentLabel}>Add a comment (optional)</Text>
            <TextInput
              style={ratingStyles.commentInput}
              placeholder="Share your experience..."
              placeholderTextColor="#9CA3AF"
              value={comment}
              onChangeText={setComment}
              multiline
              maxLength={500}
            />
            <Text style={ratingStyles.charCount}>{comment.length}/500</Text>
          </View>

          {/* Buttons */}
          <View style={ratingStyles.buttonRow}>
            <TouchableOpacity
              style={[ratingStyles.button, ratingStyles.cancelBtn]}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Text style={ratingStyles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[ratingStyles.button, ratingStyles.submitBtn]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={ratingStyles.submitBtnText}>
                  {currentRating ? 'Update' : 'Submit'} Rating
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ratingStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
  },
  starContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  ratingLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B5563',
    marginBottom: 12,
  },
  stars: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  starWrapper: {
    padding: 8,
  },
  ratingValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#EB4FA3',
  },
  commentSection: {
    marginBottom: 20,
  },
  commentLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B5563',
    marginBottom: 8,
  },
  commentInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: '#1F2937',
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 8,
  },
  charCount: {
    fontSize: 12,
    color: '#9CA3AF',
    textAlign: 'right',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelBtn: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  cancelBtnText: {
    color: '#1F2937',
    fontWeight: '600',
    fontSize: 14,
  },
  submitBtn: {
    backgroundColor: '#EB4FA3',
  },
  submitBtnText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
});

// ==================== REVIEWS MODAL COMPONENT ====================
function ReviewsModal({ visible, onClose, reviews }) {
  return (
    <Modal visible={visible} animationType="slide">
      <SafeAreaView style={reviewModalStyles.container}>
        <View style={reviewModalStyles.header}>
          <TouchableOpacity onPress={onClose}>
            <Ionicons name="arrow-back" size={24} color="#1F2937" />
          </TouchableOpacity>
          <Text style={reviewModalStyles.title}>All Reviews</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView style={reviewModalStyles.content} showsVerticalScrollIndicator={false}>
          {reviews.length > 0 ? (
            reviews.map((review) => (
              <View key={review.id} style={reviewModalStyles.reviewCard}>
                <View style={reviewModalStyles.reviewHeader}>
                  <Image
                    source={{ uri: review.profile?.avatar_url || 'https://via.placeholder.com/50' }}
                    style={reviewModalStyles.reviewAvatar}
                  />
                  <View style={reviewModalStyles.reviewMeta}>
                    <Text style={reviewModalStyles.reviewerName}>
                      {review.profile?.full_name || 'User'}
                    </Text>
                    <View style={reviewModalStyles.reviewStars}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Ionicons
                          key={star}
                          name={star <= review.rating ? 'star' : 'star-outline'}
                          size={14}
                          color={star <= review.rating ? '#EB4FA3' : '#D1D5DB'}
                        />
                      ))}
                    </View>
                  </View>
                  <Text style={reviewModalStyles.reviewDate}>
                    {new Date(review.created_at).toLocaleDateString()}
                  </Text>
                </View>
                {review.comment && (
                  <Text style={reviewModalStyles.reviewComment}>{review.comment}</Text>
                )}
              </View>
            ))
          ) : (
            <View style={reviewModalStyles.emptyContainer}>
              <Ionicons name="star-outline" size={48} color="#D1D5DB" />
              <Text style={reviewModalStyles.emptyText}>No reviews yet</Text>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const reviewModalStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF5F8',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3E4EC',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  reviewCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#F3E4EC',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  reviewAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    marginRight: 12,
    backgroundColor: '#E5E7EB',
  },
  reviewMeta: {
    flex: 1,
  },
  reviewerName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 4,
  },
  reviewStars: {
    flexDirection: 'row',
    gap: 3,
  },
  reviewDate: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  reviewComment: {
    fontSize: 14,
    color: '#4B5563',
    lineHeight: 20,
    marginLeft: 62,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#9CA3AF',
    marginTop: 12,
  },
});

// ==================== MENU MODAL COMPONENT ====================
function MenuModal({ visible, onClose, onEditProfile, onSettings }) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <TouchableOpacity
        style={menuStyles.overlay}
        activeOpacity={1}
        onPress={onClose}
      >
        <View style={menuStyles.menu}>
          <TouchableOpacity
            style={menuStyles.menuItem}
            onPress={() => {
              onEditProfile();
              onClose();
            }}
          >
            <Ionicons name="create-outline" size={20} color="#EB4FA3" />
            <Text style={menuStyles.menuItemText}>Edit Profile</Text>
          </TouchableOpacity>

          <View style={menuStyles.divider} />

          <TouchableOpacity
            style={menuStyles.menuItem}
            onPress={() => {
              onSettings();
              onClose();
            }}
          >
            <Ionicons name="settings-outline" size={20} color="#EB4FA3" />
            <Text style={menuStyles.menuItemText}>Settings</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const menuStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'flex-start',
    paddingTop: 120,
    paddingRight: 16,
  },
  menu: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    overflow: 'hidden',
    alignSelf: 'flex-end',
    minWidth: 150,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1F2937',
  },
  divider: {
    height: 1,
    backgroundColor: '#F3E4EC',
  },
});

// ==================== MAIN PROFILE COMPONENT ====================
export default function Profile({ route, navigation }) {
  // Zustand Stores
  const { currentUser } = useAuthStore();
  const {
    ratings,
    userRating,
    averageRating,
    loading: ratingsLoading,
    submitting,
    loadRatings,
    loadUserRating,
    submitRating,
  } = useRatingStore();

  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [posts, setPosts] = useState('0');
  const [coverImageUri, setCoverImageUri] = useState('https://images.unsplash.com/photo-1515886657613-9f3515b0c78f');
  const [avatarImageUri, setAvatarImageUri] = useState('https://images.unsplash.com/photo-1494790108377-be9c29b29330');
  const [recentPhotos, setRecentPhotos] = useState([]);
  const [isOwnProfile, setIsOwnProfile] = useState(true);
  const [viewingUserId, setViewingUserId] = useState(null);
  const [showGallery, setShowGallery] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState([]);
  const [galleryInitialIndex, setGalleryInitialIndex] = useState(0);
  const [startingChat, setStartingChat] = useState(false);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  useEffect(() => {
    requestPermissions();
    initializeProfile();
  }, [route?.params?.userId]);

  const initializeProfile = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // FIXED: Always show current user's profile when accessed from navbar tab
      // Only use route.params.userId if explicitly passed (e.g., from viewing another user's profile)
      const isViewingOtherProfile = route?.params?.userId && route?.params?.userId !== user.id;
      const profileUserId = isViewingOtherProfile ? route.params.userId : user.id;

      setViewingUserId(profileUserId);
      setIsOwnProfile(profileUserId === user.id);

      await fetchProfileData(profileUserId);

      // Load ratings
      await loadRatings(profileUserId);
      if (!isOwnProfile) {
        await loadUserRating(user.id, profileUserId);
      }
    } catch (error) {
      console.error('Error initializing profile:', error);
    } finally {
      setLoading(false);
    }
  };

  const requestPermissions = async () => {
    try {
      await ImagePicker.requestMediaLibraryPermissionsAsync();
    } catch (error) {
      console.error('Permission error:', error);
    }
  };

  async function fetchProfileData(userId) {
    try {
      const { data } = await supabase.from('profiles').select('*').eq('id', userId).single();
      if (!data) return;

      setProfileData(data);
      if (data.cover_url) setCoverImageUri(data.cover_url);
      if (data.avatar_url) setAvatarImageUri(data.avatar_url);
      await loadUserPhotos(userId);
    } catch (error) {
      console.error('Error fetching profile:', error);
    }
  }

  async function loadUserPhotos(userId) {
    try {
      const { data: photos } = await supabase
        .from('posts')
        .select('image_url')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100);

      const photoUrls = photos?.map(p => p.image_url).filter(Boolean) || [];
      setRecentPhotos(photoUrls);
      setGalleryPhotos(photoUrls);
      setPosts(photoUrls.length.toString());
    } catch (error) {
      console.error('Error loading photos:', error);
    }
  }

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
        await supabase.from('profiles').update({ cover_url: publicUrl }).eq('id', user.id);
        setCoverImageUri(publicUrl);
      } else {
        await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', user.id);
        setAvatarImageUri(publicUrl);
        await supabase.from('posts').insert({ user_id: user.id, image_url: publicUrl, caption: 'Avatar' });
        await loadUserPhotos(user.id);
      }
      Alert.alert('Success', `${bucketName === 'covers' ? 'Cover' : 'Avatar'} updated!`);
    } catch (error) {
      Alert.alert('Error', error.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const getIntentDisplay = (value) => INTENT_OPTIONS.find(i => i.value === value)?.display || '';
  const getGenderDisplay = (value) => GENDER_OPTIONS.find(g => g.value === value)?.display || '';

  const buildBio = () => {
    const parts = [];
    if (profileData?.gender) parts.push(getGenderDisplay(profileData.gender));
    if (profileData?.intent) parts.push(getIntentDisplay(profileData.intent));
    if (isOwnProfile) {
      if (profileData?.email) parts.push(`✉️ ${profileData.email}`);
      if (profileData?.phone) parts.push(`📱 ${profileData.phone}`);
    }
    return parts.filter(Boolean).join(' | ');
  };

  const handleImagePress = (index) => {
    setGalleryInitialIndex(index);
    setShowGallery(true);
  };

  const handleStartChat = async () => {
    if (isOwnProfile || !viewingUserId || startingChat) return;

    setStartingChat(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const currentUserId = user.id;

      let { data: conv } = await supabase
        .from('conversations')
        .select('id')
        .or(`and(user1_id.eq.${currentUserId},user2_id.eq.${viewingUserId}),and(user1_id.eq.${viewingUserId},user2_id.eq.${currentUserId})`)
        .maybeSingle();

      if (!conv) {
        const { data: newConv, error } = await supabase
          .from('conversations')
          .insert({ user1_id: currentUserId, user2_id: viewingUserId })
          .select()
          .single();

        if (error) throw error;
        conv = newConv;
      }

      const { data: otherUser } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url')
        .eq('id', viewingUserId)
        .single();

      navigation.navigate('Chat', {
        conversationId: conv.id,
        otherUser: otherUser,
        otherUserId: viewingUserId,
      });
    } catch (error) {
      console.error('Error starting chat:', error);
      Alert.alert('Error', 'Could not open chat. Please try again.');
    } finally {
      setStartingChat(false);
    }
  };

  const handleSubmitRating = async (rating, comment) => {
    const success = await submitRating(currentUser.id, viewingUserId, rating, comment);
    if (success) {
      Alert.alert('Success', userRating ? 'Rating updated!' : 'Thank you for rating!');
      setShowRatingModal(false);
    } else {
      Alert.alert('Error', 'Failed to submit rating');
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#EB4FA3" />
      </View>
    );
  }

  if (!profileData) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={styles.errorText}>Unable to load profile</Text>
      </View>
    );
  }

  return (
    <>
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
        {/* Cover Photo */}
        <View style={styles.coverContainer}>
          <Image source={{ uri: coverImageUri }} style={styles.coverPhoto} />
          {isOwnProfile && (
            <TouchableOpacity style={styles.coverUploadBtn} onPress={() => pickImage('covers')} disabled={uploading}>
              {uploading ? <ActivityIndicator size={24} color="white" /> : <Ionicons name="cloud-upload" size={24} color="white" />}
            </TouchableOpacity>
          )}

          <View style={styles.topIcons}>
            <TouchableOpacity onPress={() => navigation.goBack()}>
              <Ionicons name="arrow-back" size={24} color="white" />
            </TouchableOpacity>
            {isOwnProfile && (
              <TouchableOpacity onPress={() => setShowMenu(true)}>
                <Ionicons name="ellipsis-vertical" size={24} color="white" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Profile Section */}
        <View style={styles.profileSection}>
          <Image source={{ uri: avatarImageUri }} style={styles.profileImage} />
          {isOwnProfile && (
            <TouchableOpacity style={styles.cameraBtn} onPress={() => pickImage('avatars')} disabled={uploading}>
              {uploading ? <ActivityIndicator size={22} color="white" /> : <Ionicons name="camera" size={22} color="white" />}
            </TouchableOpacity>
          )}

          <Text style={styles.name}>{profileData.full_name || 'User'}</Text>
          <Text style={styles.username}>
            @{profileData.full_name?.toLowerCase().replace(/\s+/g, '_') || 'user'}
          </Text>
          <Text style={styles.bio}>{buildBio()}</Text>

          {/* Rating Section */}
          {!isOwnProfile && (
            <View style={styles.ratingSection}>
              <View style={styles.ratingHeader}>
                <Text style={styles.ratingTitle}>Rating</Text>
                <View style={styles.stars}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Ionicons
                      key={star}
                      name={star <= Math.round(averageRating) ? 'star' : 'star-outline'}
                      size={16}
                      color={star <= Math.round(averageRating) ? '#EB4FA3' : '#D1D5DB'}
                    />
                  ))}
                </View>
              </View>
              <Text style={styles.ratingValue}>{averageRating.toFixed(1)} / 5.0</Text>
              <Text style={styles.ratingCount}>({ratings.length} {ratings.length === 1 ? 'rating' : 'ratings'})</Text>
              <TouchableOpacity
                style={styles.rateBtn}
                onPress={() => setShowRatingModal(true)}
              >
                <Ionicons name={userRating ? 'create' : 'add'} size={16} color="#fff" />
                <Text style={styles.rateBtnText}>
                  {userRating ? 'Update Rating' : 'Rate User'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.followRow}>
            <View style={styles.followBox}>
              <Text style={styles.followNumber}>{posts}</Text>
              <Text style={styles.followText}>Posts</Text>
            </View>
          </View>

          {!isOwnProfile && (
            <TouchableOpacity
              style={styles.messageBtn}
              onPress={handleStartChat}
              disabled={startingChat}
            >
              {startingChat ? (
                <ActivityIndicator size="small" color="#EB4FA3" />
              ) : (
                <>
                  <Ionicons name="chatbubble-outline" size={18} color="#EB4FA3" />
                  <Text style={styles.messageBtnText}>Message</Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>

        {/* Reviews Section - 3 Column Grid */}
        {!isOwnProfile && ratings.length > 0 && (
          <View style={styles.reviewsSection}>
            <View style={styles.reviewsHeader}>
              <Text style={styles.reviewsTitle}>Reviews ({ratings.length})</Text>
              {ratings.length > 3 && (
                <TouchableOpacity onPress={() => setShowAllReviews(true)}>
                  <Text style={styles.viewMoreText}>View All</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.reviewsGrid}>
              {ratings.slice(0, 3).map((review) => (
                <View key={review.id} style={styles.reviewCardSmall}>
                  <View style={styles.reviewHeaderSmall}>
                    <Image
                      source={{ uri: review.profile?.avatar_url || 'https://via.placeholder.com/40' }}
                      style={styles.reviewAvatarSmall}
                    />
                    <View style={styles.reviewMetaSmall}>
                      <Text style={styles.reviewerNameSmall} numberOfLines={1}>
                        {review.profile?.full_name || 'User'}
                      </Text>
                      <View style={styles.reviewStarsSmall}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Ionicons
                            key={star}
                            name={star <= review.rating ? 'star' : 'star-outline'}
                            size={12}
                            color={star <= review.rating ? '#EB4FA3' : '#D1D5DB'}
                          />
                        ))}
                      </View>
                    </View>
                  </View>
                  {review.comment && (
                    <Text style={styles.reviewCommentSmall} numberOfLines={2}>
                      {review.comment}
                    </Text>
                  )}
                </View>
              ))}
            </View>

            {ratings.length > 3 && (
              <TouchableOpacity
                style={styles.viewMoreBtn}
                onPress={() => setShowAllReviews(true)}
              >
                <Text style={styles.viewMoreBtnText}>
                  View All {ratings.length} Reviews
                </Text>
                <Ionicons name="chevron-forward" size={18} color="#EB4FA3" />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Posts Section */}
        <View style={styles.postSection}>
          <Text style={styles.postTitle}>All Photos</Text>
          {recentPhotos.length > 0 ? (
            <View style={styles.grid}>
              {recentPhotos.map((photoUrl, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.gridImageWrapper}
                  onPress={() => handleImagePress(index)}
                >
                  <Image source={{ uri: photoUrl }} style={styles.gridImage} />
                  <View style={styles.gridImageOverlay}>
                    <Ionicons name="expand" size={24} color="#fff" />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <View style={styles.emptyPhotos}>
              <Ionicons name="image-outline" size={48} color="#ddd" />
              <Text style={styles.emptyPhotosText}>No photos yet</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Full Screen Gallery Modal */}
      <Modal visible={showGallery} animationType="fade" transparent>
        <FullScreenGallery
          photos={galleryPhotos}
          initialIndex={galleryInitialIndex}
          onClose={() => setShowGallery(false)}
        />
      </Modal>

      {/* Rating Modal */}
      <RatingModal
        visible={showRatingModal}
        onClose={() => setShowRatingModal(false)}
        onSubmit={handleSubmitRating}
        isSubmitting={submitting}
        currentRating={userRating}
      />

      {/* All Reviews Modal */}
      <ReviewsModal
        visible={showAllReviews}
        onClose={() => setShowAllReviews(false)}
        reviews={ratings}
      />

      {/* Menu Modal */}
      <MenuModal
        visible={showMenu}
        onClose={() => setShowMenu(false)}
        onEditProfile={() => navigation.navigate('EditProfile')}
        onSettings={() => navigation.navigate('Settings')}
      />
    </>
  );
}

// ==================== STYLES ====================
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF5F8' },
  
  // Cover Section
  coverContainer: { position: 'relative' },
  coverPhoto: { width: '100%', height: 260 },
  coverUploadBtn: {
    position: 'absolute',
    bottom: 15,
    right: 20,
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#EB4FA3',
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

  // Profile Section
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
    borderColor: 'white',
  },
  cameraBtn: {
    position: 'absolute',
    top: 95,
    right: 125,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EB4FA3',
    justifyContent: 'center',
    alignItems: 'center',
  },
  name: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#111',
    marginTop: 15,
  },
  username: {
    fontSize: 18,
    color: '#EB4FA3',
    marginTop: 5,
  },
  bio: {
    textAlign: 'center',
    fontSize: 16,
    color: '#555',
    marginTop: 14,
    lineHeight: 26,
  },

  // Rating Section
  ratingSection: {
    marginTop: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFF',
    borderRadius: 16,
    width: '100%',
    marginHorizontal: -20,
  },
  ratingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  ratingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
  },
  stars: {
    flexDirection: 'row',
    gap: 4,
  },
  ratingValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#EB4FA3',
  },
  ratingCount: {
    fontSize: 12,
    color: '#9CA3AF',
    marginBottom: 12,
  },
  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#EB4FA3',
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 10,
  },
  rateBtnText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },

  // Follow Stats
  followRow: {
    flexDirection: 'row',
    marginTop: 20,
  },
  followBox: {
    alignItems: 'center',
    marginHorizontal: 20,
  },
  followNumber: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#111',
  },
  followText: {
    marginTop: 5,
    color: '#888',
    fontSize: 16,
  },

  // Message Button
  messageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
    backgroundColor: '#F3E4EC',
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 30,
    width: '80%',
  },
  messageBtnText: {
    color: '#EB4FA3',
    fontWeight: 'bold',
    fontSize: 16,
  },

  // Reviews Section - 3 Column Grid
  reviewsSection: {
    marginTop: 28,
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  reviewsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  reviewsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111',
  },
  viewMoreText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#EB4FA3',
  },

  // 3 Column Grid
  reviewsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },
  reviewCardSmall: {
    width: '31.5%',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#F3E4EC',
  },
  reviewHeaderSmall: {
    marginBottom: 10,
  },
  reviewAvatarSmall: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginBottom: 8,
    backgroundColor: '#E5E7EB',
  },
  reviewMetaSmall: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 6,
  },
  reviewerNameSmall: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1F2937',
    flex: 1,
  },
  reviewStarsSmall: {
    flexDirection: 'row',
    gap: 2,
  },
  reviewCommentSmall: {
    fontSize: 12,
    color: '#4B5563',
    lineHeight: 16,
  },

  viewMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#FFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#EB4FA3',
  },
  viewMoreBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#EB4FA3',
  },

  // Post Section
  postSection: {
    marginTop: 35,
    paddingHorizontal: 16,
    paddingBottom: 30,
  },
  postTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#111',
    marginBottom: 20,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  gridImageWrapper: {
    width: '48%',
    marginBottom: 15,
    borderRadius: 20,
    overflow: 'hidden',
    position: 'relative',
  },
  gridImage: {
    width: '100%',
    height: 180,
    borderRadius: 20,
    backgroundColor: '#E5E7EB',
  },
  gridImageOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyPhotos: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyPhotosText: {
    marginTop: 12,
    color: '#999',
    fontSize: 14,
  },
  errorText: {
    fontSize: 16,
    color: '#666',
  },
});
