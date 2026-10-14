// Reanimated/chatReanimated.js
//
// Reusable react-native-reanimated (v3) hooks for Chat, following the
// same pattern as Reanimated/homeReanimated.js: pure UI hooks with no
// Supabase/Zustand/SQLite calls inside them.
//
// IMPORTANT — FlashList recycling:
// FlashList (like the RecyclerListView it's built on) reuses the same
// underlying component instance across different data items as you
// scroll — it doesn't mount/unmount a fresh <ChatMessageBubble> per
// message. That means a `useEffect(() => {...}, [])` inside a
// per-message hook only fires once for the *view slot*, not once per
// *message* — so an entrance animation keyed that way would only ever
// play for whichever message happened to be rendered first in that
// slot, not for the message that's actually new. Every hook below
// that needs to re-arm per-item takes that item's stable id and keys
// its effect on it (`[itemId]`) instead of `[]`, so recycling a view
// into a different message correctly re-evaluates whether *that*
// message should animate in.

import { useEffect } from 'react';
import {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  withSpring,
} from 'react-native-reanimated';

// ============================================================
// MESSAGE ENTRANCE
// ============================================================
//
// A quick fade + rise + slight scale-in for a message bubble.
// `isNew` should be true only for a message that was just sent
// (optimistic) or just arrived over realtime — not for the initial
// page of history loaded when the screen opens, which would otherwise
// animate 40 bubbles in at once. ChatScreen marks messages this way:
// optimistic sends already carry `_optimistic: true`, and the
// realtime INSERT handler should stamp incoming messages with
// `_justArrived: true` before merging them in (see chatFlashList.js's
// integration notes).
export function useMessageEntranceStyle(itemId, isNew) {
  const progress = useSharedValue(isNew ? 0 : 1);

  useEffect(() => {
    if (isNew) {
      progress.value = 0;
      progress.value = withTiming(1, { duration: 220 });
    } else {
      // Recycled into an already-settled (history) message — snap to
      // fully visible instead of animating, so scrolling back through
      // old messages never re-triggers the entrance effect.
      progress.value = 1;
    }
    // Re-run whenever the *message* this view is showing changes, not
    // just on mount — see the recycling note above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [10, 0]) },
      { scale: interpolate(progress.value, [0, 1], [0.96, 1]) },
    ],
  }));
}

// ============================================================
// SEND BUTTON / BUBBLE PRESS FEEDBACK
// ============================================================
//
// Same shape as homeReanimated's useCardPressScale — a slight
// scale-down on press, meant to pair with Pressable's
// onPressIn/onPressOut.
export function usePressScale() {
  const scale = useSharedValue(1);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const onPressIn = () => {
    scale.value = withTiming(0.96, { duration: 90 });
  };
  const onPressOut = () => {
    scale.value = withSpring(1, { damping: 14, stiffness: 200 });
  };

  return { style, onPressIn, onPressOut };
}