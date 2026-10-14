// components/CommentItem.js
import React, { useState, useEffect } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
} from 'react-native-reanimated';
import { ReplyItem } from './ReplyItem';
import { useTheme } from '../context/ThemeContext';

export const CommentItem = ({
  comment,
  onReplyPress,
  onLikePress,
  onPressProfile,
  onCommentPress,
}) => {
  const { colors, isDark } = useTheme();
  const [showReplies, setShowReplies] = useState(true);
  const replies = comment.replies || [];
  const replyCount = replies.length;

  const isLiked = Boolean(comment?.liked_by_me || comment?.is_liked);
  const likesCount = Number(comment?.like_count || comment?.likes_count || 0);

  // Entrance reanimation
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, { duration: 250 });
  }, [comment.id]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [10, 0]) },
      { scale: interpolate(progress.value, [0, 1], [0.97, 1]) },
    ],
  }));

  const authorId = comment.user_id || comment.profile?.id || comment.profiles?.id;

  const handleProfilePress = () => {
    if (authorId && typeof onPressProfile === 'function') {
      onPressProfile(authorId);
    }
  };

  const handleBubbleSingleTap = () => {
    if (typeof onCommentPress === 'function') {
      onCommentPress(comment);
    }
  };

  // Darkmode removes background; Lightmode keeps #F0F2F5
  const bubbleThemeStyle = isDark
    ? { backgroundColor: 'transparent', paddingHorizontal: 0, paddingVertical: 4 }
    : { backgroundColor: '#F0F2F5' };

  return (
    <Animated.View style={[styles.container, animatedStyle]}>
      <View style={styles.commentRow}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={handleProfilePress}
          disabled={!authorId || !onPressProfile}
        >
          <Image
            source={{
              uri:
                comment.profiles?.avatar_url ||
                comment.profile?.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  comment.profiles?.full_name || comment.profile?.full_name || 'User'
                )}&background=EB4FA3&color=fff`,
            }}
            style={[styles.avatar, isDark && { backgroundColor: '#2D3748' }]}
          />
        </TouchableOpacity>

        <View style={styles.contentContainer}>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={handleBubbleSingleTap}
          >
            <View style={[styles.bubble, bubbleThemeStyle]}>
              <Text style={[styles.author, { color: colors.text }]}>
                {comment.profiles?.full_name || comment.profile?.full_name || 'Anonymous'}
              </Text>
              <Text style={[styles.text, { color: colors.text }]}>
                {comment.content || comment.comment}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Action Row */}
          <View style={styles.actionRow}>
            <TouchableOpacity onPress={() => onLikePress?.(comment.id)} style={styles.actionBtn}>
              <Text
                style={[
                  styles.actionText,
                  { color: colors.textMuted || '#65676B' },
                  isLiked && styles.likedText,
                ]}
              >
                {likesCount > 0 ? `${likesCount} Like` : 'Like'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => onReplyPress?.(comment)} style={styles.actionBtn}>
              <Text style={[styles.actionText, { color: colors.textMuted || '#65676B' }]}>
                Reply
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Nested Tree */}
      {replyCount > 0 && (
        <View style={styles.threadContainer}>
          {showReplies && (
            <View
              style={[
                styles.verticalTrunkLine,
                { backgroundColor: isDark ? '#374151' : '#CCD0D5' },
              ]}
            />
          )}

          {showReplies && (
            <View style={styles.repliesList}>
              {replies.map((reply, index) => (
                <ReplyItem
                  key={reply.id}
                  reply={reply}
                  parentAuthorName={comment.profiles?.full_name || comment.profile?.full_name}
                  onReplyPress={onReplyPress}
                  onLikePress={onLikePress}
                  onPressProfile={onPressProfile}
                  onCommentPress={onCommentPress}
                  isLast={index === replies.length - 1}
                />
              ))}
            </View>
          )}

          <TouchableOpacity
            onPress={() => setShowReplies(!showReplies)}
            style={styles.toggleButton}
          >
            <View
              style={[
                styles.toggleHLine,
                { backgroundColor: isDark ? '#374151' : '#CCD0D5' },
              ]}
            />
            <Text style={[styles.toggleText, { color: colors.textMuted || '#65676B' }]}>
              {showReplies
                ? 'Hide replies'
                : `View ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 4,
    paddingHorizontal: 12,
  },
  commentRow: {
    flexDirection: 'row',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginRight: 10,
    backgroundColor: '#E5E7EB',
  },
  contentContainer: {
    flex: 1,
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignSelf: 'flex-start',
    maxWidth: '92%',
  },
  author: {
    fontWeight: '700',
    fontSize: 13,
    marginBottom: 2,
  },
  text: {
    fontSize: 14,
    lineHeight: 19,
  },
  actionRow: {
    flexDirection: 'row',
    marginTop: 4,
    marginLeft: 4,
  },
  actionBtn: {
    marginRight: 14,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  likedText: {
    color: '#EB4FA3',
    fontWeight: '700',
  },
  threadContainer: {
    position: 'relative',
    marginLeft: 19,
  },
  verticalTrunkLine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 24,
    width: 2,
  },
  repliesList: {
    paddingLeft: 12,
  },
  toggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 12,
    marginTop: 8,
  },
  toggleHLine: {
    width: 14,
    height: 1.5,
    marginRight: 6,
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
});