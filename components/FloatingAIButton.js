// components/FloatingAIButton.js

import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  Dimensions,
} from 'react-native';

import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';

import {
  Gesture,
  GestureDetector,
} from 'react-native-gesture-handler';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } =
  Dimensions.get('window');

const BUTTON_SIZE = 60;
const EDGE_MARGIN = 15;

export default function FloatingAIButton({ onPress }) {
  const startX =
    SCREEN_WIDTH - BUTTON_SIZE - EDGE_MARGIN;

  const startY = SCREEN_HEIGHT * 0.45;

  const translateX = useSharedValue(startX);
  const translateY = useSharedValue(startY);

  const contextX = useSharedValue(0);
  const contextY = useSharedValue(0);

  const triggerOpen = () => {
    if (typeof onPress === 'function') {
      onPress();
    }
  };

  // 1. Separate Tap gesture that always works cleanly on clicks
  const tapGesture = Gesture.Tap()
    .maxDuration(250)
    .onEnd(() => {
      runOnJS(triggerOpen)();
    });

  // 2. Drag/Pan gesture for repositioning
  const panGesture = Gesture.Pan()
    .onBegin(() => {
      contextX.value = translateX.value;
      contextY.value = translateY.value;
    })
    .onUpdate((event) => {
      let newX = contextX.value + event.translationX;
      let newY = contextY.value + event.translationY;

      // Keep inside screen boundaries horizontally
      newX = Math.max(
        EDGE_MARGIN,
        Math.min(SCREEN_WIDTH - BUTTON_SIZE - EDGE_MARGIN, newX)
      );

      // Keep inside screen boundaries vertically
      newY = Math.max(
        50,
        Math.min(SCREEN_HEIGHT - BUTTON_SIZE - 100, newY)
      );

      translateX.value = newX;
      translateY.value = newY;
    })
    .onEnd(() => {
      const distanceToLeft = translateX.value;
      const distanceToRight =
        SCREEN_WIDTH - BUTTON_SIZE - translateX.value;

      const finalX =
        distanceToLeft < distanceToRight
          ? EDGE_MARGIN
          : SCREEN_WIDTH - BUTTON_SIZE - EDGE_MARGIN;

      translateX.value = withSpring(finalX, {
        damping: 18,
        stiffness: 180,
        mass: 0.7,
      });

      translateY.value = withSpring(translateY.value, {
        damping: 18,
        stiffness: 180,
        mass: 0.7,
      });
    });

  // Combine them: Pan takes precedence if dragging starts; otherwise Tap executes
  const combinedGesture = Gesture.Exclusive(panGesture, tapGesture);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          translateX: translateX.value,
        },
        {
          translateY: translateY.value,
        },
      ],
    };
  });

  return (
    <GestureDetector gesture={combinedGesture}>
      <Animated.View style={[styles.container, animatedStyle]}>
        <View style={styles.button}>
          <Text style={styles.robot}>🤖</Text>
          <Text style={styles.aiText}>AI</Text>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    zIndex: 99999,
    elevation: 99999,
  },

  button: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    backgroundColor: '#EB4FA3',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 10,
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.25,
    shadowRadius: 5,
  },

  robot: {
    fontSize: 25,
  },

  aiText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: 'bold',
    marginTop: -3,
  },
});