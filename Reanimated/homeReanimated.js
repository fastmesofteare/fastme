// Reanimated/homeReanimated.js
//
// Reusable react-native-reanimated (v3) hooks for the Home screen.
// These replace the handful of things Home was doing with plain
// Animated.Value / setInterval (promo dot indicator tracking, card
// entrance, the online-status pulse) with worklet-driven animations
// that run on the UI thread instead of the JS thread.
//
// Install:
//   npm install react-native-reanimated
//   (then add the babel plugin — see react-native-reanimated docs —
//    and rebuild the native app, it's not a JS-only package)
//
// Nothing in here talks to Supabase, Zustand, or SQLite — these are
// pure UI hooks so they're easy to reuse outside Home too (the
// pulse/press-scale hooks are generic enough for ProviderSearchSheet's
// cards as well, if you want to migrate that file's Animated.* calls
// later).

import { useEffect, useRef } from 'react';
import {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedScrollHandler,
  withTiming,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  interpolate,
  interpolateColor,
  Extrapolation,
  runOnJS,
} from 'react-native-reanimated';

// ============================================================
// PROMO CAROUSEL
// ============================================================
//
// Drives the dot indicators off real scroll position instead of
// waiting for onMomentumScrollEnd, and reports the settled index back
// to JS (e.g. to write into useHomeStore's activePromoIndex) via
// runOnJS — without that, an onMomentumScrollEnd-only rewrite would
// lose the update-the-store-during-scroll behavior.
//
// itemWidth: width of one promo slide (PROMO_ITEM_WIDTH in home.js)
// onIndexChange: optional JS callback, called when the settled page
//   index changes (wire this to useHomeStore's setActivePromoIndex)
export function usePromoScrollAnimation(itemWidth, onIndexChange) {
  const scrollX = useSharedValue(0);
  const lastReportedIndex = useRef(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollX.value = event.contentOffset.x;
    },
    onMomentumEnd: (event) => {
      const index = Math.round(event.contentOffset.x / itemWidth);
      if (index !== lastReportedIndex.current) {
        lastReportedIndex.current = index;
        if (onIndexChange) runOnJS(onIndexChange)(index);
      }
    },
  });

  return { scrollHandler, scrollX };
}

// Animated style for a single promo dot: widens and brightens as the
// carousel scrolls past it, rather than snapping instantly at the
// index boundary.
export function usePromoDotStyle(scrollX, index, itemWidth) {
  return useAnimatedStyle(() => {
    const inputRange = [
      (index - 1) * itemWidth,
      index * itemWidth,
      (index + 1) * itemWidth,
    ];

    const width = interpolate(
      scrollX.value,
      inputRange,
      [6, 18, 6],
      Extrapolation.CLAMP
    );

    const opacity = interpolate(
      scrollX.value,
      inputRange,
      [0.4, 1, 0.4],
      Extrapolation.CLAMP
    );

    return { width, opacity };
  });
}

// ============================================================
// PROVIDER CARD ENTRANCE
// ============================================================
//
// Small staggered fade + rise on mount for provider cards, so a fresh
// page of results (e.g. after "Show me more") doesn't just pop in.
// `index` should be the item's position within the *newly appended*
// page, not its absolute index — otherwise item 40 would wait through
// 40 * staggerMs before appearing.
export function useCardEntranceStyle(index = 0, staggerMs = 40) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(
      Math.min(index, 12) * staggerMs, // cap the stagger so long lists don't crawl in
      withTiming(1, { duration: 240 })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      {
        translateY: interpolate(progress.value, [0, 1], [12, 0]),
      },
    ],
  }));
}

// ============================================================
// PRESS FEEDBACK
// ============================================================
//
// Replaces TouchableOpacity's activeOpacity with a slight scale-down,
// meant to pair with Pressable so onPressIn/onPressOut drive it.
export function useCardPressScale() {
  const scale = useSharedValue(1);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const onPressIn = () => {
    scale.value = withTiming(0.97, { duration: 100 });
  };
  const onPressOut = () => {
    scale.value = withSpring(1, { damping: 14, stiffness: 180 });
  };

  return { style, onPressIn, onPressOut };
}

// ============================================================
// ONLINE STATUS PULSE
// ============================================================
//
// The small white dot inside the availability badge — a gentle,
// looping pulse for "online" providers only. Pass `active` so the
// pulse only runs (and only pays its animation cost) for cards that
// are actually online; busy/offline cards get a static dot.
export function useOnlinePulse(active) {
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (active) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.4, { duration: 700 }),
          withTiming(1, { duration: 700 })
        ),
        -1,
        false
      );
    } else {
      pulse.value = withTiming(1, { duration: 150 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: interpolate(pulse.value, [1, 1.4], [1, 0.5]),
  }));
}

// ============================================================
// LOCATION / NEARBY-TAB TOGGLE
// ============================================================
//
// Animated color cross-fade for the Active/Online tab pills, replacing
// a hard style swap with a short transition when nearbyTab changes.
export function useTabActiveColor(isActive, activeColor, inactiveColor) {
  const progress = useSharedValue(isActive ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(isActive ? 1 : 0, { duration: 180 });
  }, [isActive, progress]);

  return useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.value,
      [0, 1],
      [inactiveColor, activeColor]
    ),
  }));
}