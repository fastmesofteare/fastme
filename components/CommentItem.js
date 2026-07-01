import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../confi/supabase';

export default function CommentItem({
  comment,
  postId,
  currentUserId,
  currentUserProfile,
  onReplySuccess,
  replies = [],
  formatTime,
  onAvatarPress,
}) {
  const [showReplies, setShowReplies] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [postingReply, setPostingReply] = useState(false);
  const [commentLiked, setCommentLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);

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
      const mentionText = `@${comment.profile?.full_name}`;
      const replyContent = `${mentionText} ${replyText}`;
      
      const { error } = await supabase.from('post_comments').insert({
        post_id: postId,
        user_id: currentUserId,
        comment: replyContent,
      });

      if (error) throw error;

      setReplyText('');
      setReplyingTo(null);
      onReplySuccess?.();
    } catch (error) {
      console.error('Error posting reply:', error);
      Alert.alert('Error', 'Failed to post reply');
    } finally {
      setPostingReply(false);
    }
  };

  // Parse comment to highlight mentions
  const renderCommentText = (text) => {
    const parts = text.split(/(@\w+)/g);
    return parts.map((part, index) => {
      if (part.startsWith('@')) {
        return (
          <Text key={index} style={[commentStyles.commentText, { color: '#EB4FA3', fontWeight: '600' }]}>
            {part}
          </Text>
        );
      }
      return <Text key={index} style={commentStyles.commentText}>{part}</Text>;
    });
  };

  return (
    <View style={commentStyles.container}>
      <View style={commentStyles.commentItem}>
        <TouchableOpacity onPress={() => onAvatarPress?.(comment.user_id, comment.profile?.avatar_url, comment.profile?.full_name)}>
          <Image
            source={{
              uri:
                comment.profile?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  comment.profile?.full_name || 'User'
                )}&background=3B82F6&color=fff`,
            }}
            style={commentStyles.commentAvatar}
          />
        </TouchableOpacity>

        <View style={commentStyles.commentContent}>
          <Text style={commentStyles.commentUser}>
            {comment.profile?.full_name || 'Unknown User'}
          </Text>
          <View>{renderCommentText(comment.comment)}</View>
          <Text style={commentStyles.commentTime}>{formatTime(comment.created_at)}</Text>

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
        </View>
      </View>

      {replyingTo === comment.id && (
        <View style={commentStyles.replyInputContainer}>
          <Image
            source={{
              uri:
                currentUserProfile?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserProfile?.full_name || 'You')}&background=3B82F6&color=fff`,
            }}
            style={commentStyles.replyAvatar}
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

      {replies.length > 0 && (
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
              <View key={reply.id} style={commentStyles.replyItem}>
                <TouchableOpacity onPress={() => onAvatarPress?.(reply.user_id, reply.profile?.avatar_url, reply.profile?.full_name)}>
                  <Image
                    source={{
                      uri:
                        reply.profile?.avatar_url ||
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(
                          reply.profile?.full_name || 'User'
                        )}&background=3B82F6&color=fff`,
                    }}
                    style={commentStyles.replyUserAvatar}
                  />
                </TouchableOpacity>
                <View style={commentStyles.replyContent}>
                  <Text style={commentStyles.replyUser}>
                    {reply.profile?.full_name || 'Unknown User'}
                  </Text>
                  <View>{renderCommentText(reply.comment)}</View>
                  <Text style={commentStyles.replyTime}>{formatTime(reply.created_at)}</Text>
                </View>
              </View>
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
  commentContent: {
    flex: 1,
  },
  commentUser: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1F2937',
  },
  commentText: {
    fontSize: 13,
    color: '#4B5563',
    marginTop: 4,
    lineHeight: 18,
    fontWeight: '500',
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
  replyAvatar: {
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
    marginLeft: 40,
    marginTop: 8,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#E5E7EB',
  },
  showRepliesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
  },
  showRepliesText: {
    fontSize: 12,
    color: '#3B82F6',
    fontWeight: '600',
  },
  replyItem: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  replyUserAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 8,
    backgroundColor: '#E5E7EB',
  },
  replyContent: {
    flex: 1,
  },
  replyUser: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1F2937',
  },
  replyText: {
    fontSize: 12,
    color: '#4B5563',
    marginTop: 2,
    lineHeight: 16,
  },
  replyTime: {
    fontSize: 10,
    color: '#9CA3AF',
    marginTop: 4,
  },
});
