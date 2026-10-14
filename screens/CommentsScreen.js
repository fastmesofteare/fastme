// screens/CommentsScreen.js

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Modal,
  TouchableWithoutFeedback,
  Alert,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sendPostNotification } from '../services/postNotification';
import { supabase } from '../confi/supabase';
import { CommentItem } from '../components/CommentItem';
import { useTheme } from '../context/ThemeContext';

const PINK_COLOR = '#EB4FA3';

// Helper to assemble raw rows into top-level comments with replies
function nestComments(rawList = []) {
  const byId = {};
  rawList.forEach((c) => {
    if (!c) return;
    byId[c.id] = { ...c, replies: [] };
  });

  const roots = [];
  rawList.forEach((c) => {
    if (!c) return;
    const node = byId[c.id];
    if (c.parent_id && byId[c.parent_id]) {
      byId[c.parent_id].replies.push(node);
    } else {
      roots.push(node);
    }
  });

  const byDate = (a, b) => new Date(a.created_at) - new Date(b.created_at);
  roots.forEach((r) => r.replies.sort(byDate));
  roots.sort(byDate);
  return roots;
}

export const CommentsScreen = ({ postId, currentUserId, postOwnerId, navigation }) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();

  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);

  // Single TextInput reference to auto-focus on Reply tap
  const inputRef = useRef(null);
  const flatListRef = useRef(null);

  // Single-tap comment options menu
  const [activeCommentMenu, setActiveCommentMenu] = useState(null);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editText, setEditText] = useState('');
  const [updatingComment, setUpdatingComment] = useState(false);

  const loadComments = useCallback(async () => {
    if (!postId) return;
    try {
      setLoading(true);

      const { data: rawComments, error: commentErr } = await supabase
        .from('post_comments')
        .select('id, post_id, user_id, parent_id, comment, created_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      if (commentErr) throw commentErr;

      const list = rawComments || [];
      if (list.length === 0) {
        setComments([]);
        return;
      }

      const userIds = [...new Set(list.map((c) => c.user_id).filter(Boolean))];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, is_verified')
        .in('id', userIds);

      const profileMap = {};
      (profiles || []).forEach((p) => {
        profileMap[p.id] = p;
      });

      const commentIds = list.map((c) => c.id);
      const { data: allLikes } = await supabase
        .from('comment_likes')
        .select('comment_id, user_id')
        .in('comment_id', commentIds);

      const likesCountMap = {};
      const userLikedSet = new Set();

      (allLikes || []).forEach((l) => {
        likesCountMap[l.comment_id] = (likesCountMap[l.comment_id] || 0) + 1;
        if (currentUserId && String(l.user_id) === String(currentUserId)) {
          userLikedSet.add(l.comment_id);
        }
      });

      const formatted = list.map((c) => ({
        ...c,
        profiles: profileMap[c.user_id] || null,
        profile: profileMap[c.user_id] || null,
        like_count: likesCountMap[c.id] || 0,
        liked_by_me: userLikedSet.has(c.id),
      }));

      setComments(nestComments(formatted));
    } catch (err) {
      console.error('Error loading comments:', err);
    } finally {
      setLoading(false);
    }
  }, [postId, currentUserId]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  // When Reply is pressed: update placeholder and focus the SINGLE bottom input
  const handleReplyPress = (comment) => {
    setReplyingTo(comment);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
  };

  const handleCancelReply = () => {
    setReplyingTo(null);
  };

  const handleProfilePress = (userId) => {
    if (!userId) {
      Alert.alert('Notice', 'Unable to find user profile.');
      return;
    }

    setActiveCommentMenu(null);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (navigation?.push) {
          navigation.push('UserProfile', { userId });
        } else if (navigation?.navigate) {
          navigation.navigate('UserProfile', { userId });
        }
      });
    });
  };

  const handleSubmit = async () => {
    if (!text.trim() || submitting || !postId || !currentUserId) return;

    try {
      setSubmitting(true);

      const parentId = replyingTo
        ? replyingTo.parent_id || replyingTo.id
        : null;

      const recipientId = replyingTo
        ? replyingTo.user_id || replyingTo.profiles?.id || replyingTo.profile?.id
        : postOwnerId;

      let commentToSend = text.trim();
      if (replyingTo) {
        const mention = `@${replyingTo.profiles?.full_name || replyingTo.profile?.full_name || ''}`.trim();
        commentToSend = `${mention} ${commentToSend}`.trim();
      }

      const { data: inserted, error: insertErr } = await supabase
        .from('post_comments')
        .insert({
          post_id: postId,
          user_id: currentUserId,
          comment: commentToSend,
          parent_id: parentId,
        })
        .select()
        .maybeSingle();

      if (insertErr) throw insertErr;

      setText('');
      setReplyingTo(null);

      await loadComments();

      if (recipientId && String(recipientId) !== String(currentUserId)) {
        sendPostNotification({
          type: replyingTo ? 'reply' : 'comment',
          recipientId,
          actorId: currentUserId,
          postId,
          commentId: inserted?.id || parentId,
          message: text.trim(),
        }).catch((err) => console.warn('Notification failed:', err));
      }

      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    } catch (error) {
      console.error('Error submitting comment:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLikeComment = async (commentId) => {
    if (!currentUserId) return;

    let targetOwnerId = null;
    let isReply = false;
    let alreadyLiked = false;

    for (const c of comments) {
      if (c.id === commentId) {
        targetOwnerId = c.user_id;
        alreadyLiked = Boolean(c.liked_by_me);
        break;
      }
      const match = (c.replies || []).find((r) => r.id === commentId);
      if (match) {
        targetOwnerId = match.user_id;
        alreadyLiked = Boolean(match.liked_by_me);
        isReply = true;
        break;
      }
    }

    setComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          return {
            ...c,
            liked_by_me: !alreadyLiked,
            like_count: Math.max(0, (c.like_count || 0) + (alreadyLiked ? -1 : 1)),
          };
        }
        return {
          ...c,
          replies: (c.replies || []).map((r) =>
            r.id === commentId
              ? {
                  ...r,
                  liked_by_me: !alreadyLiked,
                  like_count: Math.max(0, (r.like_count || 0) + (alreadyLiked ? -1 : 1)),
                }
              : r
          ),
        };
      })
    );

    try {
      if (alreadyLiked) {
        await supabase
          .from('comment_likes')
          .delete()
          .match({ comment_id: commentId, user_id: currentUserId });
      } else {
        await supabase
          .from('comment_likes')
          .insert({ comment_id: commentId, user_id: currentUserId });

        if (targetOwnerId && String(targetOwnerId) !== String(currentUserId)) {
          sendPostNotification({
            type: isReply ? 'reply_like' : 'like',
            recipientId: targetOwnerId,
            actorId: currentUserId,
            postId,
            commentId,
          }).catch((err) => console.warn('Like notification failed:', err));
        }
      }
    } catch (err) {
      console.error('Error toggling comment like:', err);
      await loadComments();
    }
  };

  const handleCopyComment = async (content) => {
    if (content) {
      await Clipboard.setStringAsync(content);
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
            await loadComments();
          } catch (err) {
            Alert.alert('Error', 'Failed to delete comment.');
          }
        },
      },
    ]);
  };

  const handleSaveEdit = async () => {
    if (!editText.trim() || !activeCommentMenu?.id) return;
    setUpdatingComment(true);
    try {
      await supabase
        .from('post_comments')
        .update({ comment: editText.trim() })
        .eq('id', activeCommentMenu.id);
      setEditModalVisible(false);
      setEditText('');
      setActiveCommentMenu(null);
      await loadComments();
    } catch (err) {
      Alert.alert('Error', 'Failed to update comment');
    } finally {
      setUpdatingComment(false);
    }
  };

  const targetReplyName =
    replyingTo?.profiles?.full_name || replyingTo?.profile?.full_name || 'User';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
    >
      {loading ? (
        <ActivityIndicator style={styles.loader} size="large" color={PINK_COLOR} />
      ) : (
        <FlatList
          ref={flatListRef}
          data={comments}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => (
            <CommentItem
              comment={item}
              onReplyPress={handleReplyPress}
              onLikePress={handleLikeComment}
              onPressProfile={handleProfilePress}
              onCommentPress={(c) => setActiveCommentMenu(c)}
            />
          )}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={[styles.emptyText, { color: colors.textMuted || '#65676B' }]}>
              No comments yet. Be the first to comment!
            </Text>
          }
        />
      )}

      {/* Cancelable chip above the input when replying */}
      {replyingTo && (
        <View
          style={[
            styles.replyBanner,
            {
              backgroundColor: isDark ? '#1F2937' : '#FDF2F8',
              borderTopColor: PINK_COLOR,
            },
          ]}
        >
          <Text style={[styles.replyBannerText, { color: colors.text }]}>
            Replying to <Text style={[styles.replyBannerName, { color: PINK_COLOR }]}>{targetReplyName}</Text>
          </Text>
          <TouchableOpacity onPress={handleCancelReply} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={18} color={colors.textMuted || '#65676B'} />
          </TouchableOpacity>
        </View>
      )}

      {/* THE ONLY BOTTOM INPUT TEXT */}
      <View
        style={[
          styles.inputContainer,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border || '#E4E6EB',
          },
        ]}
      >
        <TextInput
          ref={inputRef}
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceSecondary || (isDark ? '#2D3748' : '#F0F2F5'),
              color: colors.text,
            },
          ]}
          placeholder={replyingTo ? `Reply to ${targetReplyName}...` : 'Write a comment...'}
          placeholderTextColor={colors.textMuted || '#9CA3AF'}
          value={text}
          onChangeText={setText}
          multiline
        />
        <TouchableOpacity
          style={[styles.sendButton, (!text.trim() || submitting) && styles.disabledButton]}
          onPress={handleSubmit}
          disabled={!text.trim() || submitting}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <Text style={styles.sendButtonText}>Post</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Single Tap Action Modal */}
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
                <View style={[styles.sheetHandle, { backgroundColor: isDark ? '#4B5563' : '#D1D5DB' }]} />

                {/* View profile */}
                <TouchableOpacity
                  style={styles.sheetOption}
                  onPress={() => {
                    const targetAuthorId =
                      activeCommentMenu?.user_id ||
                      activeCommentMenu?.profile?.id ||
                      activeCommentMenu?.profiles?.id;
                    handleProfilePress(targetAuthorId);
                  }}
                >
                  <Ionicons name="person-outline" size={20} color={colors.text} />
                  <Text style={[styles.sheetOptionText, { color: colors.text }]}>View profile</Text>
                </TouchableOpacity>

                {/* Copy */}
                <TouchableOpacity
                  style={styles.sheetOption}
                  onPress={() => handleCopyComment(activeCommentMenu?.comment || activeCommentMenu?.content)}
                >
                  <Ionicons name="copy-outline" size={20} color={colors.text} />
                  <Text style={[styles.sheetOptionText, { color: colors.text }]}>Copy</Text>
                </TouchableOpacity>

                {activeCommentMenu?.user_id === currentUserId ? (
                  <>
                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => {
                        setEditText(activeCommentMenu.comment || activeCommentMenu.content || '');
                        setEditModalVisible(true);
                      }}
                    >
                      <Ionicons name="create-outline" size={20} color={colors.text} />
                      <Text style={[styles.sheetOptionText, { color: colors.text }]}>Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sheetOption}
                      onPress={() => handleDeleteComment(activeCommentMenu.id)}
                    >
                      <Ionicons name="trash-outline" size={20} color="#EF4444" />
                      <Text style={[styles.sheetOptionText, { color: '#EF4444' }]}>Delete</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.sheetOption}
                    onPress={() => {
                      setActiveCommentMenu(null);
                      Alert.alert('Reported', 'Thank you for reporting this comment.');
                    }}
                  >
                    <Ionicons name="flag-outline" size={20} color="#EF4444" />
                    <Text style={[styles.sheetOptionText, { color: '#EF4444' }]}>Report</Text>
                  </TouchableOpacity>
                )}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Edit Modal */}
      <Modal
        visible={editModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.editModalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.editModalContent, { backgroundColor: colors.surface }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.text }]}>Edit comment</Text>
              <TouchableOpacity onPress={() => setEditModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[
                styles.editModalInput,
                {
                  backgroundColor: colors.surfaceSecondary || (isDark ? '#2D3748' : '#F0F2F5'),
                  color: colors.text,
                },
              ]}
              value={editText}
              onChangeText={setEditText}
              multiline
              autoFocus
            />

            <View style={styles.editModalFooter}>
              <TouchableOpacity
                style={styles.editModalCancelBtn}
                onPress={() => setEditModalVisible(false)}
              >
                <Text style={{ color: colors.textMuted || '#65676B', fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.editModalSaveBtn, { backgroundColor: PINK_COLOR }]}
                onPress={handleSaveEdit}
                disabled={updatingComment || !editText.trim()}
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
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    justifyContent: 'center',
  },
  listContent: {
    paddingVertical: 12,
  },
  emptyText: {
    textAlign: 'center',
    marginTop: 20,
  },
  replyBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  replyBannerText: {
    fontSize: 12,
  },
  replyBannerName: {
    fontWeight: 'bold',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    maxHeight: 100,
    fontSize: 14,
  },
  sendButton: {
    backgroundColor: PINK_COLOR,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginLeft: 8,
  },
  disabledButton: {
    backgroundColor: '#F9A8D4',
  },
  sendButtonText: {
    color: '#FFF',
    fontWeight: 'bold',
    fontSize: 14,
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