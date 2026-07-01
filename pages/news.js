import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../confi/supabase';
import * as FileSystem from 'expo-file-system/legacy';

// Import Zustand Stores
import { useAuthStore } from '../store/useAuthStore';
import { usePostStore } from '../store/usePostStore';
import { useCommentStore } from '../store/useCommentStore';
import { useUIStore } from '../store/useUIStore';

const { width, height } = Dimensions.get('window');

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
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={28} color="#fff" />
        </TouchableOpacity>
        <View style={galleryStyles.counter}>
          <Ionicons name="image" size={18} color="#fff" />
        </View>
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
            <Image
              source={{ uri: photo }}
              style={galleryStyles.image}
              resizeMode="contain"
            />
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
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  counter: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 16,
  },
  scrollView: {
    flex: 1,
  },
  slide: {
    width: width,
    height: height,
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: width,
    height: '100%',
  },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
  },
  pageCounter: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

// ==================== AVATAR ACTION MENU ====================
function AvatarActionMenu({ userName, avatarUrl, userId, onViewProfile, onViewImage, onClose }) {
  return (
    <Modal visible={true} animationType="fade" transparent>
      <TouchableOpacity 
        style={menuStyles.overlay} 
        activeOpacity={1}
        onPress={onClose}
      >
        <View style={menuStyles.menu}>
          <View style={menuStyles.header}>
            <Image
              source={{ uri: avatarUrl }}
              style={menuStyles.avatar}
            />
            <Text style={menuStyles.name}>{userName}</Text>
          </View>

          <TouchableOpacity 
            style={menuStyles.option}
            onPress={() => {
              onViewProfile();
              onClose();
            }}
          >
            <Ionicons name="person" size={20} color="#3B82F6" />
            <Text style={menuStyles.optionText}>View Profile</Text>
          </TouchableOpacity>

          <View style={menuStyles.divider} />

          <TouchableOpacity 
            style={menuStyles.option}
            onPress={() => {
              onViewImage();
              onClose();
            }}
          >
            <Ionicons name="image" size={20} color="#3B82F6" />
            <Text style={menuStyles.optionText}>View Avatar</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={menuStyles.cancelBtn}
            onPress={onClose}
          >
            <Text style={menuStyles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const menuStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  menu: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginBottom: 12,
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  optionText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
  },
  divider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 8,
  },
  cancelBtn: {
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#EF4444',
  },
});

// ==================== COMMENT ITEM COMPONENT ====================
function CommentItem({
  comment,
  postId,
  currentUserId,
  onReplySuccess,
  replies = [],
  formatTime,
  isReply = false,
  onAvatarPress,
}) {
  const [showReplies, setShowReplies] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [postingReply, setPostingReply] = useState(false);
  const [commentLiked, setCommentLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);

  const getMentionColor = (text) => {
    const parts = [];
    const mentionRegex = /(@[\w\s]+)\s/g;
    let lastIndex = 0;
    let match;

    while ((match = mentionRegex.exec(text)) !== null) {
      if (lastIndex < match.index) {
        parts.push({ text: text.slice(lastIndex, match.index), isMention: false });
      }
      parts.push({ text: match[1], isMention: true });
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
      parts.push({ text: text.slice(lastIndex), isMention: false });
    }

    return parts.length > 0 ? parts : [{ text, isMention: false }];
  };

  const handleLikeComment = async () => {
    try {
      if (commentLiked) {
        setCommentLiked(false);
        setLikeCount(prev => Math.max(0, prev - 1));
        await supabase
          .from('comment_likes')
          .delete()
          .eq('comment_id', comment.id)
          .eq('user_id', currentUserId);
      } else {
        setCommentLiked(true);
        setLikeCount(prev => prev + 1);
        await supabase.from('comment_likes').insert({
          comment_id: comment.id,
          user_id: currentUserId,
        });
      }
    } catch (error) {
      console.error('Error liking comment:', error);
    }
  };

  const handleReplyComment = async () => {
    if (!replyText.trim()) return;

    setPostingReply(true);
    try {
      const replyContent = `@${comment.profile?.full_name} ${replyText}`;
      const { error } = await supabase.from('post_comments').insert({
        post_id: postId,
        user_id: currentUserId,
        comment: replyContent,
      });

      if (error) throw error;

      setReplyText('');
      setReplyingTo(null);
      onReplySuccess?.();
      Alert.alert('Success', 'Reply posted!');
    } catch (error) {
      console.error('Error posting reply:', error);
      Alert.alert('Error', 'Failed to post reply');
    } finally {
      setPostingReply(false);
    }
  };

  const textParts = getMentionColor(comment.comment);

  return (
    <View style={[commentStyles.container, isReply && commentStyles.replyItemContainer]}>
      <View style={commentStyles.commentItem}>
        <TouchableOpacity onPress={() => onAvatarPress?.(comment)}>
          <Image
            source={{
              uri:
                comment.profile?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  comment.profile?.full_name || 'User'
                )}&background=3B82F6&color=fff`,
            }}
            style={[commentStyles.commentAvatar, isReply && commentStyles.replyAvatar]}
          />
        </TouchableOpacity>

        <View style={commentStyles.commentContent}>
          <Text style={commentStyles.commentUser}>
            {comment.profile?.full_name || 'Unknown User'}
          </Text>
          
          <View style={commentStyles.commentTextContainer}>
            {textParts.map((part, index) => (
              <Text
                key={index}
                style={[
                  commentStyles.commentText,
                  part.isMention && commentStyles.mentionText,
                ]}
              >
                {part.text}
              </Text>
            ))}
          </View>

          <Text style={commentStyles.commentTime}>{formatTime(comment.created_at)}</Text>

          {!isReply && (
            <View style={commentStyles.commentActions}>
              <TouchableOpacity
                style={commentStyles.actionItem}
                onPress={() => setReplyingTo(comment.id)}
              >
                <Ionicons name="chatbubble-outline" size={14} color="#6B7280" />
                <Text style={commentStyles.actionText}>Reply</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={commentStyles.actionItem}
                onPress={handleLikeComment}
              >
                <Ionicons
                  name={commentLiked ? 'heart' : 'heart-outline'}
                  size={14}
                  color={commentLiked ? '#EF4444' : '#6B7280'}
                />
                <Text style={[commentStyles.actionText, { color: commentLiked ? '#EF4444' : '#6B7280' }]}>
                  {likeCount > 0 ? likeCount : 'Like'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      {replyingTo === comment.id && !isReply && (
        <View style={commentStyles.replyInputContainer}>
          <Image
            source={{
              uri: `https://ui-avatars.com/api/?name=You&background=3B82F6&color=fff`,
            }}
            style={commentStyles.replyInputAvatar}
          />
          <View style={commentStyles.replyInput}>
            <TextInput
              style={commentStyles.replyTextInput}
              placeholder={`Reply to ${comment.profile?.full_name}...`}
              placeholderTextColor="#9CA3AF"
              value={replyText}
              onChangeText={setReplyText}
              multiline
            />
            <TouchableOpacity
              style={commentStyles.replySubmitBtn}
              onPress={handleReplyComment}
              disabled={postingReply || !replyText.trim()}
            >
              {postingReply ? (
                <ActivityIndicator size="small" color="#3B82F6" />
              ) : (
                <Ionicons name="send" size={16} color="#3B82F6" />
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {replies.length > 0 && !isReply && (
        <View style={commentStyles.repliesContainer}>
          <TouchableOpacity
            style={commentStyles.showRepliesBtn}
            onPress={() => setShowReplies(!showReplies)}
          >
            <Ionicons
              name={showReplies ? 'chevron-up' : 'chevron-down'}
              size={16}
              color="#3B82F6"
            />
            <Text style={commentStyles.showRepliesText}>
              {showReplies ? 'Hide' : 'Show'} {replies.length} repl{replies.length !== 1 ? 'ies' : 'y'}
            </Text>
          </TouchableOpacity>

          {showReplies &&
            replies.map((reply) => (
              <CommentItem
                key={reply.id}
                comment={reply}
                postId={postId}
                currentUserId={currentUserId}
                formatTime={formatTime}
                isReply={true}
                onAvatarPress={onAvatarPress}
              />
            ))}
        </View>
      )}
    </View>
  );
}

const commentStyles = StyleSheet.create({
  container: {
    marginBottom: 12,
  },
  replyItemContainer: {
    marginLeft: 20,
    marginBottom: 8,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#E5E7EB',
  },
  commentItem: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  commentAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 12,
    backgroundColor: '#E5E7EB',
  },
  replyAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  commentContent: {
    flex: 1,
  },
  commentUser: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1F2937',
  },
  commentTextContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
  },
  commentText: {
    fontSize: 13,
    color: '#4B5563',
    lineHeight: 18,
    fontWeight: '500',
  },
  mentionText: {
    color: '#EC4899',
    fontWeight: '700',
  },
  commentTime: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 6,
    fontWeight: '500',
  },
  commentActions: {
    flexDirection: 'row',
    marginTop: 8,
    gap: 16,
  },
  actionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionText: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '600',
  },
  replyInputContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginLeft: 40,
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    gap: 8,
  },
  replyInputAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E5E7EB',
  },
  replyInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  replyTextInput: {
    flex: 1,
    fontSize: 13,
    color: '#1F2937',
    maxHeight: 80,
    fontWeight: '500',
  },
  replySubmitBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  repliesContainer: {
    marginTop: 8,
  },
  showRepliesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 8,
    gap: 6,
  },
  showRepliesText: {
    fontSize: 12,
    color: '#3B82F6',
    fontWeight: '600',
  },
});

// ==================== MAIN POSTS SCREEN ====================
export default function PostsScreen({ navigation }) {
  // Zustand Stores
  const { currentUser, currentUserProfile, initializeAuth } = useAuthStore();
  const {
    posts,
    loading,
    refreshing,
    postCaption,
    postImage,
    uploadingPost,
    menuPostId,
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
    setPostCaption,
    setPostImage,
    setUploadingPost,
    setMenuPostId,
    setShowEditModal,
    setEditingPost,
    setEditCaption,
    setSavingEdit,
    setShowGallery,
    setGalleryPhotos,
    setPosts,
  } = usePostStore();

  const {
    showCommentsModal,
    selectedPost,
    comments,
    commentText,
    loadingComments,
    postingComment,
    setShowCommentsModal,
    setSelectedPost,
    setComments,
    setCommentText,
    loadComments,
    postComment,
  } = useCommentStore();

  const {
    showAvatarMenu,
    selectedAvatar,
    showCreatePost,
    setShowAvatarMenu,
    setSelectedAvatar,
    setShowCreatePost,
  } = useUIStore();

  useEffect(() => {
    initializeAuth();
  }, []);

  useEffect(() => {
    if (currentUser?.id) {
      loadPosts(currentUser.id);
    }
  }, [currentUser]);

  async function pickImage() {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Please allow access to your photo library.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
      });
      if (!result.canceled) {
        setPostImage(result.assets[0]);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to pick image');
    }
  }

  async function uploadImageToSupabase(imageUri) {
    try {
      const fileName = `posts/${currentUser.id}-${Date.now()}.jpg`;
      const base64 = await FileSystem.readAsStringAsync(imageUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const binaryString = atob(base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const { data, error } = await supabase.storage
        .from('stories')
        .upload(fileName, bytes, { contentType: 'image/jpeg', upsert: false });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage
        .from('stories')
        .getPublicUrl(fileName);
      return publicUrl;
    } catch (error) {
      console.error('Upload error:', JSON.stringify(error, null, 2));
      throw error;
    }
  }

  async function handleCreatePost() {
    if (!postCaption.trim() && !postImage) {
      Alert.alert('Error', 'Please add a caption or image');
      return;
    }
    if (!currentUser?.id) {
      Alert.alert('Error', 'User not authenticated');
      return;
    }
    setUploadingPost(true);
    try {
      let imageUrl = null;
      if (postImage) {
        imageUrl = await uploadImageToSupabase(postImage.uri);
      }
      const { error } = await supabase.from('posts').insert([{
        user_id: currentUser.id,
        caption: postCaption.trim() || null,
        image_url: imageUrl,
      }]);
      if (error) throw error;
      Alert.alert('Success', 'Post created successfully! 🎉');
      setPostCaption('');
      setPostImage(null);
      setShowCreatePost(false);
      await loadPosts(currentUser.id);
    } catch (error) {
      console.error('Error creating post:', error);
      Alert.alert('Error', error.message || 'Failed to create post');
    } finally {
      setUploadingPost(false);
    }
  }

  async function handleLikePost(postId, isLiked) {
    try {
      await likePost(postId, isLiked, currentUser.id);
    } catch (error) {
      Alert.alert('Error', `Failed to like post: ${error.message}`);
    }
  }

  async function handleSavePost(postId, isSaved) {
    try {
      await savePost(postId, isSaved, currentUser.id);
    } catch (error) {
      Alert.alert('Error', `Failed to save post: ${error.message}`);
    }
  }

  async function handleOpenComments(post) {
    setSelectedPost(post);
    setComments([]);
    setShowCommentsModal(true);
    await loadComments(post.id);
  }

  async function handlePostComment() {
    if (!commentText.trim()) return;
    if (!selectedPost?.id || !currentUser?.id) {
      Alert.alert('Error', 'Missing post or user info');
      return;
    }
    try {
      await postComment(selectedPost.id, currentUser.id, commentText);
      await loadComments(selectedPost.id);
      setPosts(
        posts.map(p =>
          p.id === selectedPost.id
            ? { ...p, commentsCount: p.commentsCount + 1 }
            : p
        )
      );
    } catch (error) {
      Alert.alert('Error', `Failed to post comment: ${error.message}`);
    }
  }

  function handleMenuPress(postId) {
    setMenuPostId(menuPostId === postId ? null : postId);
  }

  function handleEditPost(post) {
    setMenuPostId(null);
    setEditingPost(post);
    setEditCaption(post.caption || '');
    setShowEditModal(true);
  }

  async function handleSaveEdit() {
    if (!editingPost) return;
    setSavingEdit(true);
    try {
      const { error } = await supabase
        .from('posts')
        .update({ caption: editCaption.trim() })
        .eq('id', editingPost.id)
        .eq('user_id', currentUser.id);
      if (error) throw error;
      setPosts(
        posts.map(p =>
          p.id === editingPost.id ? { ...p, caption: editCaption.trim() } : p
        )
      );
      setShowEditModal(false);
      setEditingPost(null);
    } catch (error) {
      console.error('Error editing post:', error);
      Alert.alert('Error', `Failed to edit post: ${error.message}`);
    } finally {
      setSavingEdit(false);
    }
  }

  function handleDeletePost(postId) {
    setMenuPostId(null);
    Alert.alert(
      'Delete Post',
      'Are you sure you want to delete this post?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deletePost(postId, currentUser.id);
            } catch (error) {
              console.error('Error deleting post:', error);
              Alert.alert('Error', `Failed to delete post: ${error.message}`);
            }
          },
        },
      ]
    );
  }

  const onRefresh = useCallback(async () => {
    await loadPosts(currentUser.id);
  }, [currentUser, loadPosts]);

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const isOwner = (post) => post.user_id === currentUser?.id;

  const handleAvatarPress = (commentData) => {
    setSelectedAvatar({
      avatarUrl: commentData.profile?.avatar_url ||
        `https://ui-avatars.com/api/?name=${encodeURIComponent(
          commentData.profile?.full_name || 'User'
        )}&background=3B82F6&color=fff`,
      userName: commentData.profile?.full_name || 'User',
      userId: commentData.user_id,
    });
    setShowAvatarMenu(true);
  };

  const renderPost = ({ item: post }) => (
    <TouchableWithoutFeedback onPress={() => menuPostId && setMenuPostId(null)}>
      <View style={styles.postCard}>
        <View style={styles.postHeader}>
          <TouchableOpacity 
            style={styles.userInfo}
            onPress={() => handleAvatarPress({
              profile: post.profile,
              user_id: post.user_id,
            })}
          >
            <Image
              source={{
                uri:
                  post.profile?.avatar_url ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(
                    post.profile?.full_name || 'User'
                  )}&background=3B82F6&color=fff`,
              }}
              style={styles.avatar}
            />
            <View>
              <Text style={styles.name}>
                {post.profile?.full_name || 'Unknown User'}
              </Text>
              <Text style={styles.time}>{formatTime(post.created_at)}</Text>
            </View>
          </TouchableOpacity>

          <View style={styles.menuWrapper}>
            <TouchableOpacity onPress={() => handleMenuPress(post.id)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="ellipsis-horizontal" size={22} color="#6B7280" />
            </TouchableOpacity>

            {menuPostId === post.id && (
              <View style={styles.menuDropdown}>
                {isOwner(post) ? (
                  <>
                    <TouchableOpacity
                      style={styles.menuItem}
                      onPress={() => handleEditPost(post)}
                    >
                      <Ionicons name="pencil-outline" size={16} color="#1F2937" />
                      <Text style={styles.menuItemText}>Edit Post</Text>
                    </TouchableOpacity>
                    <View style={styles.menuDivider} />
                    <TouchableOpacity
                      style={styles.menuItem}
                      onPress={() => handleDeletePost(post.id)}
                    >
                      <Ionicons name="trash-outline" size={16} color="#EF4444" />
                      <Text style={[styles.menuItemText, { color: '#EF4444' }]}>Delete</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.menuItem}
                    onPress={() => {
                      setMenuPostId(null);
                      Alert.alert('Report', 'Post reported.');
                    }}
                  >
                    <Ionicons name="flag-outline" size={16} color="#EF4444" />
                    <Text style={[styles.menuItemText, { color: '#EF4444' }]}>Report</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        </View>

        {post.caption ? <Text style={styles.caption}>{post.caption}</Text> : null}

        {post.image_url ? (
          <TouchableOpacity 
            onPress={() => {
              setGalleryPhotos([post.image_url]);
              setShowGallery(true);
            }}
          >
            <Image source={{ uri: post.image_url }} style={styles.postImage} resizeMode="cover" />
          </TouchableOpacity>
        ) : null}

        <View style={styles.actions}>
          <View style={styles.leftActions}>
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => handleLikePost(post.id, post.isLiked)}
            >
              <Ionicons
                name={post.isLiked ? 'heart' : 'heart-outline'}
                size={22}
                color={post.isLiked ? '#EF4444' : '#6B7280'}
              />
              <Text style={styles.actionText}>{post.likesCount}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => handleOpenComments(post)}
            >
              <Ionicons name="chatbubble-outline" size={20} color="#6B7280" />
              <Text style={styles.actionText}>{post.commentsCount}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionBtn}>
              <Ionicons name="paper-plane-outline" size={20} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity onPress={() => handleSavePost(post.id, post.isSaved)}>
            <Ionicons
              name={post.isSaved ? 'bookmark' : 'bookmark-outline'}
              size={22}
              color={post.isSaved ? '#3B82F6' : '#6B7280'}
            />
          </TouchableOpacity>
        </View>
      </View>
    </TouchableWithoutFeedback>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Feed</Text>
          <View style={styles.headerIcons}>
            <TouchableOpacity onPress={() => navigation?.navigate('Search')} style={styles.headerIconBtn}>
              <Ionicons name="search" size={24} color="#1F2937" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => navigation?.navigate('Earning')} style={styles.headerIconBtn}>
              <Ionicons name="trending-up" size={24} color="#1F2937" />
            </TouchableOpacity>
          </View>
        </View>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#3B82F6" />
          <Text style={styles.loadingText}>Loading posts...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Feed</Text>
        <View style={styles.headerIcons}>
          <TouchableOpacity onPress={() => navigation?.navigate('Search')} style={styles.headerIconBtn}>
            <Ionicons name="search" size={24} color="#1F2937" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation?.navigate('Earning')} style={styles.headerIconBtn}>
            <Ionicons name="trending-up" size={24} color="#1F2937" />
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={posts}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => setMenuPostId(null)}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#3B82F6" />
        }
        ListHeaderComponent={
          <TouchableOpacity
            style={styles.createPost}
            onPress={() => setShowCreatePost(true)}
            activeOpacity={0.85}
          >
            <Image
              source={{
                uri:
                  currentUserProfile?.avatar_url ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserProfile?.full_name || 'User')}&background=3B82F6&color=fff`,
              }}
              style={styles.createAvatar}
            />
            <View style={styles.inputBox}>
              <Text style={styles.inputPlaceholder}>Share your thoughts...</Text>
            </View>
            <Ionicons name="image-outline" size={28} color="#3B82F6" />
          </TouchableOpacity>
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="document-text-outline" size={64} color="#E5E7EB" />
            <Text style={styles.emptyText}>No posts yet</Text>
            <Text style={styles.emptySubtext}>Be the first to share something!</Text>
          </View>
        }
        renderItem={renderPost}
        contentContainerStyle={{ paddingBottom: 20 }}
      />

      {/* Gallery Modal */}
      <Modal visible={showGallery} animationType="fade" transparent>
        <FullScreenGallery 
          photos={galleryPhotos} 
          initialIndex={0}
          onClose={() => setShowGallery(false)}
        />
      </Modal>

      {/* Avatar Action Menu */}
      {showAvatarMenu && selectedAvatar && (
        <AvatarActionMenu
          avatarUrl={selectedAvatar.avatarUrl}
          userName={selectedAvatar.userName}
          userId={selectedAvatar.userId}
          onViewProfile={() => {
            navigation?.navigate('Profile', { userId: selectedAvatar.userId });
          }}
          onViewImage={() => {
            setGalleryPhotos([selectedAvatar.avatarUrl]);
            setShowGallery(true);
          }}
          onClose={() => setShowAvatarMenu(false)}
        />
      )}

      {/* Create Post Modal */}
      <Modal visible={showCreatePost} animationType="slide" transparent>
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.createPostHeader}>
            <TouchableOpacity onPress={() => setShowCreatePost(false)}>
              <Ionicons name="close" size={26} color="#6B7280" />
            </TouchableOpacity>
            <Text style={styles.createPostTitle}>Create Post</Text>
            <TouchableOpacity onPress={handleCreatePost} disabled={uploadingPost}>
              {uploadingPost ? (
                <ActivityIndicator size="small" color="#3B82F6" />
              ) : (
                <Text style={styles.postBtn}>Post</Text>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.createPostContent}>
            <View style={styles.userInfoSection}>
              <Image
                source={{
                  uri:
                    currentUserProfile?.avatar_url ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserProfile?.full_name || 'User')}&background=3B82F6&color=fff`,
                }}
                style={styles.createModalAvatar}
              />
              <View>
                <Text style={styles.createUserName}>{currentUserProfile?.full_name || 'User'}</Text>
                <Text style={styles.userStatus}>Public</Text>
              </View>
            </View>

            <TextInput
              style={styles.captionInput}
              placeholder="What's on your mind?"
              placeholderTextColor="#9CA3AF"
              value={postCaption}
              onChangeText={setPostCaption}
              multiline
              maxLength={500}
            />

            {postImage && (
              <View style={styles.imagePreviewContainer}>
                <Image source={{ uri: postImage.uri }} style={styles.imagePreview} />
                <TouchableOpacity style={styles.removeImageBtn} onPress={() => setPostImage(null)}>
                  <Ionicons name="close" size={18} color="#fff" />
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity style={styles.pickImageBtn} onPress={pickImage}>
              <Ionicons name="image-outline" size={22} color="#3B82F6" />
              <Text style={styles.pickImageText}>Add Photo</Text>
            </TouchableOpacity>

            <Text style={styles.charCount}>{postCaption.length}/500</Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Edit Post Modal */}
      <Modal visible={showEditModal} animationType="slide" transparent>
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.createPostHeader}>
            <TouchableOpacity onPress={() => setShowEditModal(false)}>
              <Ionicons name="close" size={26} color="#6B7280" />
            </TouchableOpacity>
            <Text style={styles.createPostTitle}>Edit Post</Text>
            <TouchableOpacity onPress={handleSaveEdit} disabled={savingEdit}>
              {savingEdit ? (
                <ActivityIndicator size="small" color="#3B82F6" />
              ) : (
                <Text style={styles.postBtn}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.createPostContent}>
            <TextInput
              style={styles.captionInput}
              placeholder="What's on your mind?"
              placeholderTextColor="#9CA3AF"
              value={editCaption}
              onChangeText={setEditCaption}
              multiline
              maxLength={500}
              autoFocus
            />
            <Text style={styles.charCount}>{editCaption.length}/500</Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Comments Modal */}
      <Modal visible={showCommentsModal} animationType="slide">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.commentsHeader}>
            <TouchableOpacity onPress={() => setShowCommentsModal(false)}>
              <Ionicons name="close" size={26} color="#6B7280" />
            </TouchableOpacity>
            <Text style={styles.commentsTitle}>Comments</Text>
            <View style={{ width: 26 }} />
          </View>

          {loadingComments ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color="#3B82F6" />
            </View>
          ) : (
            <View style={styles.commentsContent}>
              <FlatList
                data={comments}
                keyExtractor={(item) => item.id}
                renderItem={({ item: comment }) => (
                  <CommentItem
                    comment={comment}
                    postId={selectedPost.id}
                    currentUserId={currentUser.id}
                    currentUserProfile={currentUserProfile}
                    replies={comment.replies || []}
                    formatTime={formatTime}
                    onCommentUpdate={() => loadComments(selectedPost.id)}
                    onAvatarPress={handleAvatarPress}
                  />
                )}
                contentContainerStyle={styles.commentsList}
                ListEmptyComponent={
                  <View style={styles.emptyComments}>
                    <Text style={styles.emptyCommentsText}>No comments yet. Be the first!</Text>
                  </View>
                }
              />

              <View style={styles.commentInputContainer}>
                <Image
                  source={{
                    uri:
                      currentUserProfile?.avatar_url ||
                      `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserProfile?.full_name || 'You')}&background=3B82F6&color=fff`,
                  }}
                  style={styles.commentInputAvatar}
                />
                <TextInput
                  style={styles.commentInput}
                  placeholder="Write a comment..."
                  placeholderTextColor="#9CA3AF"
                  value={commentText}
                  onChangeText={setCommentText}
                  editable={!postingComment}
                  returnKeyType="send"
                  onSubmitEditing={handlePostComment}
                />
                <TouchableOpacity
                  style={styles.sendCommentBtn}
                  onPress={handlePostComment}
                  disabled={postingComment || !commentText.trim()}
                >
                  {postingComment ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Ionicons name="send" size={18} color="#fff" />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: '#F9FAFB' 
  },
  centerContainer: { 
    flex: 1, 
    justifyContent: 'center', 
    alignItems: 'center' 
  },
  header: {
    height: 64,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  headerTitle: { 
    color: '#1F2937', 
    fontSize: 28, 
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  headerIcons: {
    flexDirection: 'row',
    gap: 16,
  },
  headerIconBtn: {
    padding: 8,
  },
  createPost: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginVertical: 12,
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  createAvatar: { 
    width: 44, 
    height: 44, 
    borderRadius: 22,
    backgroundColor: '#E5E7EB',
  },
  inputBox: {
    flex: 1,
    height: 40,
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  inputPlaceholder: { 
    color: '#9CA3AF', 
    fontSize: 14,
    fontWeight: '500',
  },
  postCard: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 12,
    marginBottom: 12,
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  postHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  userInfo: { 
    flexDirection: 'row', 
    alignItems: 'center',
    flex: 1,
  },
  avatar: { 
    width: 48, 
    height: 48, 
    borderRadius: 24, 
    marginRight: 12,
    backgroundColor: '#E5E7EB',
  },
  name: { 
    fontSize: 15, 
    fontWeight: '700', 
    color: '#1F2937' 
  },
  time: { 
    color: '#6B7280', 
    fontSize: 12, 
    fontWeight: '500',
    marginTop: 4,
  },
  menuWrapper: { position: 'relative' },
  menuDropdown: {
    position: 'absolute',
    top: 28,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingVertical: 6,
    minWidth: 140,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 8,
    zIndex: 999,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  menuItemText: { 
    fontSize: 13, 
    color: '#1F2937', 
    fontWeight: '500' 
  },
  menuDivider: { 
    height: 1, 
    backgroundColor: '#F3F4F6', 
    marginHorizontal: 8 
  },
  caption: { 
    fontSize: 15, 
    color: '#1F2937', 
    lineHeight: 22, 
    marginBottom: 12,
    fontWeight: '500',
  },
  postImage: { 
    width: '100%', 
    height: 220, 
    borderRadius: 10,
    marginBottom: 12,
    backgroundColor: '#E5E7EB',
  },
  actions: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  leftActions: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 20 
  },
  actionBtn: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 6 
  },
  actionText: { 
    fontSize: 13, 
    color: '#6B7280', 
    fontWeight: '600' 
  },
  emptyContainer: { 
    alignItems: 'center', 
    paddingVertical: 80 
  },
  emptyText: { 
    fontSize: 18, 
    fontWeight: '700', 
    color: '#9CA3AF', 
    marginTop: 16 
  },
  emptySubtext: { 
    fontSize: 14, 
    color: '#D1D5DB', 
    marginTop: 8 
  },
  loadingText: { 
    marginTop: 12, 
    color: '#6B7280', 
    fontSize: 14,
    fontWeight: '500',
  },
  modalContainer: { 
    flex: 1, 
    backgroundColor: '#F9FAFB' 
  },
  createPostHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  createPostTitle: { 
    fontSize: 18, 
    fontWeight: '700', 
    color: '#1F2937' 
  },
  postBtn: { 
    fontSize: 15, 
    fontWeight: '700', 
    color: '#3B82F6' 
  },
  createPostContent: { 
    flex: 1, 
    paddingHorizontal: 16, 
    paddingTop: 16 
  },
  userInfoSection: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    marginBottom: 16 
  },
  createModalAvatar: { 
    width: 44, 
    height: 44, 
    borderRadius: 22, 
    marginRight: 12,
    backgroundColor: '#E5E7EB',
  },
  createUserName: { 
    fontSize: 15, 
    fontWeight: '600', 
    color: '#1F2937' 
  },
  userStatus: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
    fontWeight: '500',
  },
  captionInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 15,
    color: '#1F2937',
    textAlignVertical: 'top',
    minHeight: 120,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    fontWeight: '500',
  },
  imagePreviewContainer: { 
    position: 'relative', 
    marginBottom: 16, 
    borderRadius: 10, 
    overflow: 'hidden' 
  },
  imagePreview: { 
    width: '100%', 
    height: 240, 
    borderRadius: 10,
    backgroundColor: '#E5E7EB',
  },
  removeImageBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickImageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E0E7FF',
    marginBottom: 16,
    gap: 8,
    backgroundColor: '#F0F4FF',
  },
  pickImageText: { 
    fontSize: 14, 
    fontWeight: '600', 
    color: '#3B82F6' 
  },
  charCount: { 
    fontSize: 12, 
    color: '#9CA3AF', 
    textAlign: 'right', 
    marginBottom: 20,
    fontWeight: '500',
  },
  commentsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  commentsTitle: { 
    fontSize: 18, 
    fontWeight: '700', 
    color: '#1F2937' 
  },
  commentsList: { 
    paddingVertical: 8 
  },
  commentInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  commentInput: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1F2937',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    fontWeight: '500',
  },
  sendCommentBtn: {
    backgroundColor: '#3B82F6',
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyComments: { 
    paddingVertical: 40, 
    alignItems: 'center' 
  },
  emptyCommentsText: { 
    fontSize: 14, 
    color: '#9CA3AF',
    fontWeight: '500',
  },
  commentsContent: {
    flex: 1,
  },
});