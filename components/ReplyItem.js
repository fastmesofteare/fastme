// components/ReplyItem.js
import React, { useEffect } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
} from 'react-native-reanimated';

export const ReplyItem = ({
  reply,
  parentAuthorName,
  onReplyPress,
  onLikePress,
  onPressProfile,
  onCommentPress,
}) => {
  const isLiked = Boolean(reply?.liked_by_me || reply?.is_liked);
  const likesCount = Number(reply?.like_count || reply?.likes_count || 0);

  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, { duration: 200 });
  }, [reply.id]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [6, 0]) },
      { scale: interpolate(progress.value, [0, 1], [0.98, 1]) },
    ],
  }));

  const authorId = reply.user_id || reply.profile?.id || reply.profiles?.id;

  const handleProfilePress = () => {
    if (authorId && typeof onPressProfile === 'function') {
      onPressProfile(authorId);
    }
  };

  // Immediate single tap triggers action menu - does not navigate to profile
  const handleSingleTap = () => {
    if (typeof onCommentPress === 'function') {
      onCommentPress(reply);
    }
  };

  return (
    <Animated.View style={[styles.container, animatedStyle]}>
      <View style={styles.horizontalConnector} />

      {/* ONLY AVATAR LEADS TO PROFILE */}
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={handleProfilePress}
        disabled={!authorId || !onPressProfile}
      >
        <Image
          source={{
            uri:
              reply.profiles?.avatar_url ||
              reply.profile?.avatar_url ||
              `https://ui-avatars.com/api/?name=${encodeURIComponent(
                reply.profiles?.full_name || reply.profile?.full_name || 'User'
              )}&background=EB4FA3&color=fff`,
          }}
          style={styles.avatar}
        />
      </TouchableOpacity>

      <View style={styles.contentContainer}>
        {/* SINGLE TAP OPENS ACTION SHEET - DOES NOT NAVIGATE TO PROFILE */}
        <TouchableOpacity activeOpacity={0.7} onPress={handleSingleTap}>
          <View style={styles.bubble}>
            <Text style={styles.author}>
              {reply.profiles?.full_name || reply.profile?.full_name || 'Anonymous'}
            </Text>

            <Text style={styles.text}>
              {parentAuthorName ? (
                <Text style={styles.mention}>@{parentAuthorName} </Text>
              ) : null}
              {reply.content || reply.comment}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.actionRow}>
          <TouchableOpacity onPress={() => onLikePress?.(reply.id)} style={styles.actionBtn}>
            <Text style={[styles.actionText, isLiked && styles.likedText]}>
              {likesCount > 0 ? `${likesCount} Like` : 'Like'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => onReplyPress?.(reply)} style={styles.actionBtn}>
            <Text style={styles.actionText}>Reply</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    marginTop: 8,
    position: 'relative',
  },
  horizontalConnector: {
    position: 'absolute',
    left: -12,
    top: 14,
    width: 12,
    height: 2,
    backgroundColor: '#CCD0D5',
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    marginRight: 8,
    backgroundColor: '#E5E7EB',
  },
  contentContainer: {
    flex: 1,
  },
  bubble: {
    backgroundColor: '#F0F2F5',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignSelf: 'flex-start',
    maxWidth: '92%',
  },
  author: {
    fontWeight: '700',
    fontSize: 12,
    color: '#050505',
    marginBottom: 2,
  },
  mention: {
    color: '#EB4FA3',
    fontWeight: '700',
  },
  text: {
    fontSize: 13,
    color: '#1F2937',
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    marginTop: 3,
    marginLeft: 6,
  },
  actionBtn: {
    marginRight: 12,
  },
  actionText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#65676B',
  },
  likedText: {
    color: '#EB4FA3',
  },
});