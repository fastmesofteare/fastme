import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const VERIFIED_BLUE = '#00A3EE';

export default function VerifiedBadge({
  isVerified,
  showGetVerified = false,
  onPressGetVerified,
  badgeSize = 28,
  style,
}) {
  // =====================================================
  // VERIFIED
  // =====================================================

  if (isVerified) {
    return (
      <Image
        source={require('../assets/verification_badge.png')}
        resizeMode="contain"
        style={[
          styles.badge,
          {
            width: badgeSize,
            height: badgeSize,
          },
          style,
        ]}
      />
    );
  }

  // =====================================================
  // NOT VERIFIED
  // =====================================================

  if (!showGetVerified) {
    return null;
  }

  // =====================================================
  // GET VERIFIED BUTTON
  // =====================================================

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPressGetVerified}
      style={[
        styles.verifyButton,
        style,
      ]}
    >
      <Ionicons
        name="shield-checkmark"
        size={17}
        color={VERIFIED_BLUE}
      />

      <Text style={styles.verifyText}>
        Get Verified
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  badge: {
    marginLeft: 6,
  },

  verifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: 'transparent',
  },

  verifyText: {
    marginLeft: 8,
    fontSize: 14,
    fontWeight: '700',
    color: VERIFIED_BLUE,
  },
});
