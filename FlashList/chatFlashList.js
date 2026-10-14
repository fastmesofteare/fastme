import React, { forwardRef, memo, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Dimensions,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useMessageEntranceStyle } from '../Reanimated/chatReanimated';
import { localMediaIndex } from '../utils/chatMedia';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SWIPE_THRESHOLD = -50;
const BRAND_PINK = '#e546b3';

// Dynamic sizing: ~72% screen width, with a taller portrait-friendly aspect ratio
const IMAGE_BUBBLE_WIDTH = Math.round(SCREEN_WIDTH * 0.72);
const IMAGE_BUBBLE_HEIGHT = Math.round(IMAGE_BUBBLE_WIDTH * 1.15);

// Resolves a remote media url to a local cached file.
// - Results are remembered for the session, so scrolling back never re-checks the file system.
// - FlashList recycles cells: when the same cell is handed a different url this returns the new
//   url's file (or null) immediately, instead of flashing the previous message's picture/voice note.
function useLocalMedia(uri) {
  const [resolved, setResolved] = useState(() => ({
    uri,
    local: uri ? localMediaIndex.get(uri) || null : null,
  }));

  useEffect(() => {
    if (!uri) return undefined;
    let isMounted = true;

    const known = localMediaIndex.get(uri);
    if (known) {
      setResolved({ uri, local: known });
      return undefined;
    }

    (async () => {
      try {
        const filename = uri.split('/').pop().split('?')[0];
        const path = `${FileSystem.cacheDirectory}${filename}`;
        const info = await FileSystem.getInfoAsync(path);
        let local = info.uri;
        if (!info.exists) {
          const downloadResult = await FileSystem.downloadAsync(uri, path);
          local = downloadResult.uri;
        }
        localMediaIndex.set(uri, local);
        if (isMounted) setResolved({ uri, local });
      } catch (e) {
        if (isMounted) setResolved({ uri, local: uri });
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [uri]);

  if (!uri) return null;
  if (resolved.uri === uri) return resolved.local;
  return localMediaIndex.get(uri) || null;
}

function CachedImage({ uri, style, resizeMode }) {
  const localUri = useLocalMedia(uri);

  if (!localUri) {
    return (
      <View style={[style, styles.imagePlaceholder]}>
        <ActivityIndicator size="small" color="#999" />
      </View>
    );
  }

  return <Image source={{ uri: localUri }} style={style} resizeMode={resizeMode} />;
}

function formatVoiceDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(s / 60).toString().padStart(2, '0');
  const sec = (s % 60).toString().padStart(2, '0');
  return `${m}:${sec}`;
}

function VoiceNotePlayer({ uri, duration, isSent, colors }) {
  const localUri = useLocalMedia(uri);

  const player = useAudioPlayer(localUri || null);
  const status = useAudioPlayerStatus(player);

  const isPlaying = Boolean(status?.playing);
  const currentTime = status?.currentTime || 0;
  const totalDuration = status?.duration || duration || 0;
  const finished =
    Boolean(status?.didJustFinish) ||
    (totalDuration > 0 && currentTime >= totalDuration && !isPlaying && currentTime > 0);

  const togglePlayback = () => {
    if (!player || !localUri) return;
    if (isPlaying) {
      player.pause();
    } else {
      if (finished) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  const progress = totalDuration > 0 ? Math.min(Math.max(currentTime / totalDuration, 0), 1) : 0;
  const displaySeconds = isPlaying || currentTime > 0 ? currentTime : totalDuration;

  const iconColor = isSent ? '#ffffff' : BRAND_PINK;
  const buttonBg = isSent ? 'rgba(255,255,255,0.25)' : 'rgba(229,70,179,0.12)';
  const trackBg = isSent ? 'rgba(255,255,255,0.35)' : colors?.border || '#e0e0e0';
  const progressColor = isSent ? '#ffffff' : BRAND_PINK;
  const textColor = isSent ? 'rgba(255,255,255,0.85)' : colors?.textMuted || '#666';

  return (
    <View style={styles.voiceRow}>
      <TouchableOpacity
        onPress={togglePlayback}
        disabled={!localUri}
        style={[styles.voicePlayButton, { backgroundColor: buttonBg }]}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        {!localUri ? (
          <ActivityIndicator size="small" color={iconColor} />
        ) : (
          <Ionicons
            name={isPlaying ? 'pause' : 'play'}
            size={16}
            color={iconColor}
            style={!isPlaying && { marginLeft: 2 }}
          />
        )}
      </TouchableOpacity>

      <View style={styles.voiceTrack}>
        <View style={[styles.voiceTrackBg, { backgroundColor: trackBg }]} />
        <View style={[styles.voiceTrackFill, { backgroundColor: progressColor, width: `${progress * 100}%` }]} />
      </View>

      <Text style={[styles.voiceDurationText, { color: textColor }]}>
        {formatVoiceDuration(displaySeconds)}
      </Text>
    </View>
  );
}

const MessageBubble = memo(function MessageBubble({
  item,
  currentUserId,
  senderProfile,
  repliedMessage,
  repliedSenderProfile,
  colors,
  formatTime,
  onLongPress,
  onReply,
  onImagePress,
  onAvatarPress,
}) {
  const isSent = String(item.sender_id) === String(currentUserId);
  const isNew = item._optimistic === true || item._justArrived === true;
  const entranceStyle = useMessageEntranceStyle(String(item.id), isNew);
  const isDeleted = Boolean(item.is_deleted);

  const translateX = useSharedValue(0);

  const avatarUrl =
    senderProfile?.avatar_url ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(senderProfile?.full_name || 'User')}`;

  const triggerLongPress = () => {
    if (typeof onLongPress === 'function') {
      onLongPress(item);
    }
  };

  // The gesture is built once per cell (not once per render). Because FlashList recycles cells,
  // it must read the *current* item/callback from refs instead of capturing the first ones.
  const itemRef = useRef(item);
  itemRef.current = item;
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;

  const triggerReply = useCallback(() => {
    if (typeof onReplyRef.current === 'function') onReplyRef.current(itemRef.current);
  }, []);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        .failOffsetY([-15, 15])
        .onUpdate((event) => {
          // Only allow dragging leftward
          if (event.translationX < 0) {
            translateX.value = Math.max(event.translationX, -80);
          }
        })
        .onEnd(() => {
          if (translateX.value < SWIPE_THRESHOLD) {
            runOnJS(triggerReply)();
          }
          translateX.value = withSpring(0, { damping: 20, stiffness: 200 });
        }),
    [translateX, triggerReply]
  );

  const animatedBubbleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  // COMPLETELY HIDE the arrow until translation actively starts
  const animatedIconStyle = useAnimatedStyle(() => {
    const isActivelySwiping = translateX.value < -4;

    const opacity = isActivelySwiping
      ? interpolate(
          translateX.value,
          [-4, -20, SWIPE_THRESHOLD],
          [0, 0.6, 1],
          Extrapolation.CLAMP
        )
      : 0;

    const scale = isActivelySwiping
      ? interpolate(
          translateX.value,
          [-4, SWIPE_THRESHOLD],
          [0.3, 1],
          Extrapolation.CLAMP
        )
      : 0;

    return {
      opacity,
      transform: [{ scale }],
    };
  });

  const replied = repliedMessage || null;
  const repliedSender = replied
    ? repliedSenderProfile?.full_name ||
      (String(replied.sender_id) === String(currentUserId) ? 'You' : 'Them')
    : null;
  const repliedText = replied
    ? replied.is_deleted
      ? 'This message was unsent'
      : replied.text
      ? replied.text
      : replied.image_url
      ? '[image]'
      : ''
    : null;

  const bubbleBackgroundColor = isSent
    ? BRAND_PINK
    : colors.surfaceSecondary || colors.card || '#f1f1f1';

  const textColor = isSent ? '#ffffff' : colors.text || '#000000';
  const subTextColor = isSent ? 'rgba(255,255,255,0.75)' : colors.textMuted || '#888888';
  const hasImage = Boolean(item.image_url);
  const hasVoice = Boolean(item.voice_url);

  // ==========================================
  // "MESSAGE UNSENT" BUBBLE
  // ==========================================
  if (isDeleted) {
    return (
      <View
        style={[
          styles.messageContainer,
          isSent ? styles.sentContainer : styles.receivedContainer,
        ]}
      >
        {!isSent && (
          <Image source={{ uri: avatarUrl }} style={styles.avatar} />
        )}
        <View
          style={[
            styles.deletedBubble,
            {
              backgroundColor: isSent
                ? 'rgba(229,70,179,0.12)'
                : colors.surfaceSecondary || '#efefef',
            },
          ]}
        >
          <Ionicons
            name="ban-outline"
            size={13}
            color={colors.textMuted || '#777'}
            style={{ marginRight: 5 }}
          />
          <Text
            style={[
              styles.deletedText,
              { color: colors.textMuted || '#777' },
            ]}
          >
            {isSent ? 'You unsent this message' : 'This message was unsent'}
          </Text>
          <Text
            style={[
              styles.timeText,
              { color: colors.textMuted || '#999', marginLeft: 8, marginTop: 2 },
            ]}
          >
            {formatTime(item.created_at)}
          </Text>
        </View>
      </View>
    );
  }

  // ==========================================
  // NORMAL MESSAGE BUBBLE
  // ==========================================
  return (
    <View style={styles.swipeWrapper}>
      {/* Hidden arrow: only scales & fades in when swiping left */}
      <Animated.View
        pointerEvents="none"
        style={[styles.replyIconContainer, animatedIconStyle]}
      >
        <View style={[styles.replyIconCircle, { backgroundColor: BRAND_PINK }]}>
          <Ionicons name="arrow-undo" size={14} color="#fff" />
        </View>
      </Animated.View>

      <GestureDetector gesture={panGesture}>
        <Animated.View
          style={[
            styles.messageContainer,
            isSent ? styles.sentContainer : styles.receivedContainer,
            entranceStyle,
            animatedBubbleStyle,
          ]}
        >
          {!isSent && (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => onAvatarPress && onAvatarPress(item.sender_id)}
              hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            >
              <Image source={{ uri: avatarUrl }} style={styles.avatar} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            activeOpacity={0.9}
            onLongPress={triggerLongPress}
            delayLongPress={250}
            style={[
              styles.messageBubble,
              isSent ? styles.sentBubble : styles.receivedBubble,
              { backgroundColor: bubbleBackgroundColor },
              hasImage && styles.imageOnlyBubble,
            ]}
          >
            {replied && (
              <View
                style={[
                  styles.replyPreviewSmall,
                  {
                    backgroundColor: isSent ? 'rgba(0,0,0,0.1)' : 'rgba(0,0,0,0.05)',
                    borderLeftColor: isSent ? '#ffffff' : BRAND_PINK,
                  },
                ]}
              >
                <Text style={[styles.replyPreviewSender, { color: isSent ? '#ffffff' : BRAND_PINK }]} numberOfLines={1}>
                  {repliedSender}
                </Text>
                <Text style={[styles.replyPreviewText, { color: isSent ? '#f0f0f0' : '#555' }]} numberOfLines={1}>
                  {repliedText}
                </Text>
              </View>
            )}

            {hasImage && (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => onImagePress && onImagePress(item.image_url)}
                onLongPress={triggerLongPress}
                delayLongPress={250}
              >
                <CachedImage
                  uri={item.image_url}
                  style={styles.fullWidthMessageImage}
                  resizeMode="cover"
                />
              </TouchableOpacity>
            )}

            {hasVoice && (
              <VoiceNotePlayer
                uri={item.voice_url}
                duration={item.voice_duration}
                isSent={isSent}
                colors={colors}
              />
            )}

            {(Boolean(item.text) || item.created_at) && (
              <View style={[styles.contentRow, hasImage && styles.textPaddingWithImage]}>
                {item.text ? (
                  <Text style={[styles.messageText, { color: textColor }]}>{item.text}</Text>
                ) : null}

                <View style={styles.inlineMeta}>
                  <Text style={[styles.timeText, { color: subTextColor }]}>
                    {formatTime(item.created_at)}
                  </Text>
                  {isSent && (
                    <Ionicons
                      name={item.is_read ? 'checkmark-done' : 'checkmark'}
                      size={13}
                      color={item.is_read ? '#4fc3f7' : subTextColor}
                      style={{ marginLeft: 3 }}
                    />
                  )}
                </View>
              </View>
            )}

            {item.reactions && Object.keys(item.reactions).length > 0 && (
              <View style={[styles.reactionsDisplayRow, hasImage && styles.textPaddingWithImage]}>
                {Object.entries(item.reactions).map(([emoji, count]) =>
                  count > 0 ? (
                    <View
                      key={emoji}
                      style={[
                        styles.reactionBadge,
                        {
                          backgroundColor: colors.surface || '#fff',
                          borderColor: colors.border || '#eee',
                        },
                      ]}
                    >
                      <Text style={styles.reactionBadgeText}>{emoji}</Text>
                      {count > 1 && (
                        <Text style={[styles.reactionCount, { color: colors.text || '#000' }]}>
                          {count}
                        </Text>
                      )}
                    </View>
                  ) : null
                )}
              </View>
            )}
          </TouchableOpacity>
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

export const MessageList = memo(
  forwardRef(function MessageList(
    {
      messages,
      currentUserId,
      userProfiles,
      colors,
      formatTime,
      hasMoreHistory,
      loadingOlder,
      onLoadOlder,
      onContentSizeChange,
      onMessageLongPress,
      onMessageReply,
      onImagePress,
      onAvatarPress,
      messagesMap,
    },
    ref
  ) {
    const renderItem = useCallback(
      ({ item }) => {
        const replied = item.reply_to ? messagesMap?.[String(item.reply_to)] : null;
        return (
          <MessageBubble
            item={item}
            currentUserId={currentUserId}
            senderProfile={userProfiles?.[item.sender_id]}
            repliedMessage={replied}
            repliedSenderProfile={replied ? userProfiles?.[replied.sender_id] : null}
            colors={colors}
            formatTime={formatTime}
            onLongPress={onMessageLongPress}
            onReply={onMessageReply}
            onImagePress={onImagePress}
            onAvatarPress={onAvatarPress}
          />
        );
      },
      [
        messagesMap,
        currentUserId,
        userProfiles,
        colors,
        formatTime,
        onMessageLongPress,
        onMessageReply,
        onImagePress,
        onAvatarPress,
      ]
    );

    // FlashList only re-renders cells when data or extraData change.
    const extraData = useMemo(
      () => ({ currentUserId, userProfiles, colors, messagesMap }),
      [currentUserId, userProfiles, colors, messagesMap]
    );

    const listStyle = useMemo(
      () => [styles.messagesList, { backgroundColor: colors?.background || '#fff' }],
      [colors]
    );

    const header = useMemo(
      () =>
        hasMoreHistory ? (
          <TouchableOpacity
            onPress={onLoadOlder}
            disabled={loadingOlder}
            style={styles.loadEarlierButton}
          >
            {loadingOlder ? (
              <ActivityIndicator size="small" color={BRAND_PINK} />
            ) : (
              <Text style={[styles.loadEarlierText, { color: BRAND_PINK }]}>
                Load earlier messages
              </Text>
            )}
          </TouchableOpacity>
        ) : null,
      [hasMoreHistory, loadingOlder, onLoadOlder]
    );

    return (
      <FlashList
        ref={ref}
        data={messages}
        extraData={extraData}
        keyExtractor={keyExtractor}
        estimatedItemSize={60}
        renderItem={renderItem}
        onContentSizeChange={onContentSizeChange}
        style={listStyle}
        ListHeaderComponent={header}
      />
    );
  })
);

const keyExtractor = (item) => String(item.id);

const styles = StyleSheet.create({
  swipeWrapper: {
    position: 'relative',
    justifyContent: 'center',
    width: '100%',
  },
  replyIconContainer: {
    position: 'absolute',
    right: 8,
    zIndex: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  replyIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  messagesList: { flex: 1, paddingHorizontal: 6 },
  messageContainer: {
    flexDirection: 'row',
    marginVertical: 2.5,
    paddingHorizontal: 4,
    alignItems: 'flex-end',
  },
  sentContainer: { justifyContent: 'flex-end' },
  receivedContainer: { justifyContent: 'flex-start' },
  avatar: { width: 28, height: 28, borderRadius: 14, marginRight: 6, backgroundColor: '#f0f0f0' },
  messageBubble: {
    maxWidth: '82%',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    overflow: 'hidden',
  },
  imageOnlyBubble: { paddingHorizontal: 0, paddingVertical: 0 },
  sentBubble: { borderBottomRightRadius: 3 },
  receivedBubble: { borderBottomLeftRadius: 3 },
  deletedBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    maxWidth: '82%',
  },
  deletedText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  fullWidthMessageImage: {
    width: IMAGE_BUBBLE_WIDTH,
    height: IMAGE_BUBBLE_HEIGHT,
  },
  imagePlaceholder: {
    width: IMAGE_BUBBLE_WIDTH,
    height: IMAGE_BUBBLE_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#e0e0e0',
  },
  voiceRow: { flexDirection: 'row', alignItems: 'center', minWidth: 170, paddingVertical: 4 },
  voicePlayButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  voiceTrack: { flex: 1, height: 3, borderRadius: 2, marginRight: 8, justifyContent: 'center' },
  voiceTrackBg: { position: 'absolute', left: 0, right: 0, height: 3, borderRadius: 2 },
  voiceTrackFill: { height: 3, borderRadius: 2 },
  voiceDurationText: { fontSize: 11, fontWeight: '600', minWidth: 34, textAlign: 'right' },
  textPaddingWithImage: { paddingHorizontal: 10, paddingVertical: 6, maxWidth: IMAGE_BUBBLE_WIDTH },
  contentRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap' },
  replyPreviewSmall: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginVertical: 3,
    borderLeftWidth: 3,
    width: '100%',
  },
  replyPreviewSender: { fontSize: 10, fontWeight: '700' },
  replyPreviewText: { fontSize: 11, marginTop: 1 },
  messageText: { fontSize: 14, lineHeight: 18, marginRight: 6, flexShrink: 1 },
  inlineMeta: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto', paddingTop: 2 },
  timeText: { fontSize: 9, fontWeight: '500' },
  loadEarlierButton: { paddingVertical: 10, alignItems: 'center' },
  loadEarlierText: { fontSize: 12, fontWeight: '600' },
  reactionsDisplayRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4, gap: 4 },
  reactionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 10,
    borderWidth: 1,
  },
  reactionBadgeText: { fontSize: 11 },
  reactionCount: { fontSize: 9, fontWeight: '700', marginLeft: 2 },
});

export default MessageList;