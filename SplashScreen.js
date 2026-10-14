// SplashScreen.js
import React, { useEffect } from 'react';
import { StyleSheet, View, Text, StatusBar, Dimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSequence,
  withRepeat,
  Easing,
} from 'react-native-reanimated';

const { width } = Dimensions.get('window');
const PRIMARY_PINK = '#E60067';
const ACCENT_GLOW = 'rgba(230, 0, 103, 0.08)';

export default function SplashScreen() {
  // Animation Shared Values
  const logoScale = useSharedValue(0.92);
  const logoOpacity = useSharedValue(0);

  const glowScale = useSharedValue(0.8);
  const glowOpacity = useSharedValue(0);

  const textOpacity = useSharedValue(0);
  const textTranslateY = useSharedValue(12);

  const footerOpacity = useSharedValue(0);

  useEffect(() => {
    // 1. Ambient Background Glow entry
    glowOpacity.value = withTiming(1, { duration: 800 });
    glowScale.value = withTiming(1.15, {
      duration: 1200,
      easing: Easing.out(Easing.cubic),
    });

    // 2. Logo soft zoom & reveal
    logoOpacity.value = withTiming(1, { duration: 700 });
    logoScale.value = withTiming(1, {
      duration: 800,
      easing: Easing.out(Easing.back(1.2)),
    });

    // 3. Typography gentle slide up & fade in
    textOpacity.value = withDelay(400, withTiming(1, { duration: 600 }));
    textTranslateY.value = withDelay(
      400,
      withTiming(0, { duration: 600, easing: Easing.out(Easing.cubic) })
    );

    // 4. Subtle breathing effect on the logo
    logoScale.value = withDelay(
      900,
      withRepeat(
        withSequence(
          withTiming(1.02, { duration: 1400, easing: Easing.inOut(Easing.quad) }),
          withTiming(1.0, { duration: 1400, easing: Easing.inOut(Easing.quad) })
        ),
        -1,
        true
      )
    );

    // 5. Footer fade
    footerOpacity.value = withDelay(700, withTiming(1, { duration: 500 }));
  }, []);

  const animatedGlowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: glowScale.value }],
  }));

  const animatedLogoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const animatedTextStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: textTranslateY.value }],
  }));

  const animatedFooterStyle = useAnimatedStyle(() => ({
    opacity: footerOpacity.value,
  }));

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" translucent />

      {/* Ambient background accent light */}
      <Animated.View style={[styles.ambientGlow, animatedGlowStyle]} />

      {/* Main Center Branding */}
      <View style={styles.centerContent}>
        <Animated.View style={[styles.logoCard, animatedLogoStyle]}>
          <Animated.Image
            source={require('./assets/logo.jpg')}
            style={styles.logoImage}
          />
        </Animated.View>

        <Animated.View style={[styles.textBlock, animatedTextStyle]}>
          <Text style={styles.brandTitle}>Fastme</Text>
          <View style={styles.taglineWrapper}>
            <Text style={styles.taglineWord}>FIND</Text>
            <View style={styles.taglineDot} />
            <Text style={styles.taglineWord}>BOOK</Text>
            <View style={styles.taglineDot} />
            <Text style={styles.taglineWord}>RELAX</Text>
          </View>
        </Animated.View>
      </View>

      {/* Polished Bottom Meta Tag */}
      <Animated.View style={[styles.footerContainer, animatedFooterStyle]}>
        <View style={styles.loaderBarContainer}>
          <View style={styles.loaderBarFill} />
        </View>
        <Text style={styles.footerText}>FASTME SERVICES</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  ambientGlow: {
    position: 'absolute',
    width: width * 0.9,
    height: width * 0.9,
    borderRadius: (width * 0.9) / 2,
    backgroundColor: ACCENT_GLOW,
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoCard: {
    width: 110,
    height: 110,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: PRIMARY_PINK,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(230, 0, 103, 0.08)',
  },
  logoImage: {
    width: 78,
    height: 78,
    borderRadius: 18,
    resizeMode: 'contain',
  },
  textBlock: {
    alignItems: 'center',
    marginTop: 22,
  },
  brandTitle: {
    fontSize: 34,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.6,
  },
  taglineWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  taglineWord: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    color: PRIMARY_PINK,
  },
  taglineDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: PRIMARY_PINK,
    marginHorizontal: 8,
    opacity: 0.6,
  },
  footerContainer: {
    position: 'absolute',
    bottom: 40,
    alignItems: 'center',
  },
  loaderBarContainer: {
    width: 48,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
    overflow: 'hidden',
    marginBottom: 12,
  },
  loaderBarFill: {
    width: '45%',
    height: '100%',
    backgroundColor: PRIMARY_PINK,
    borderRadius: 2,
  },
  footerText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.8,
    color: '#9CA3AF',
  },
});