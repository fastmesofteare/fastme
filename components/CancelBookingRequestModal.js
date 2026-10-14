import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../context/ThemeContext';

export default function CancelBookingRequestModal({
  visible,
  booking,
  isSearchCancellation = false,
  loading = false,
  onCancel,
  onConfirm,
}) {
  const { colors, isDark } = useTheme();

  const providerName =
    booking?.provider_name ||
    booking?.full_name ||
    'this provider';

  const modalTitle = isSearchCancellation
    ? 'Cancel Search?'
    : 'Cancel Booking Request?';

  const modalQuestion = isSearchCancellation
    ? `Are you sure you want to stop connecting with ${providerName}?`
    : `Are you sure you want to cancel your booking request${
        providerName ? ` with ${providerName}` : ''
      }?`;

  const modalNotice = isSearchCancellation
    ? 'The search will end and the provider will be notified.'
    : 'The provider will be notified that you cancelled the request.';

  const confirmLabel = isSearchCancellation
    ? 'Yes, Cancel Search'
    : 'Yes, Cancel Request';

  const keepLabel = isSearchCancellation
    ? 'Keep Searching'
    : 'Keep Booking Request';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={loading ? undefined : onCancel}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: 24,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 420,
            backgroundColor: colors.surface,
            borderRadius: 24,
            padding: 24,
            elevation: 10,
            shadowColor: '#000',
            shadowOpacity: 0.2,
            shadowRadius: 15,
            shadowOffset: {
              width: 0,
              height: 8,
            },
          }}
        >
          {/* ICON */}
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              alignSelf: 'center',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: isDark ? '#3B1D1D' : '#FEE2E2',
              marginBottom: 18,
            }}
          >
            <Icon
              name={isSearchCancellation ? 'search-off' : 'event-busy'}
              size={32}
              color="#DC2626"
            />
          </View>

          {/* TITLE */}
          <Text
            style={{
              color: colors.text,
              fontSize: 21,
              fontWeight: '800',
              textAlign: 'center',
              marginBottom: 10,
            }}
          >
            {modalTitle}
          </Text>

          {/* MESSAGE */}
          <Text
            style={{
              color: colors.textSecondary,
              fontSize: 15,
              lineHeight: 22,
              textAlign: 'center',
              marginBottom: 8,
            }}
          >
            {modalQuestion}
          </Text>

          <Text
            style={{
              color: colors.textMuted || colors.textSecondary,
              fontSize: 13,
              lineHeight: 20,
              textAlign: 'center',
              marginBottom: 24,
            }}
          >
            {modalNotice}
          </Text>

          {/* CONFIRM */}
          <TouchableOpacity
            disabled={loading}
            onPress={onConfirm}
            activeOpacity={0.85}
            style={{
              height: 52,
              borderRadius: 14,
              backgroundColor: '#DC2626',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 10,
            }}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text
                style={{
                  color: '#FFFFFF',
                  fontSize: 15,
                  fontWeight: '800',
                }}
              >
                {confirmLabel}
              </Text>
            )}
          </TouchableOpacity>

          {/* KEEP */}
          <TouchableOpacity
            disabled={loading}
            onPress={onCancel}
            activeOpacity={0.8}
            style={{
              height: 52,
              borderRadius: 14,
              backgroundColor:
                colors.surfaceSecondary || (isDark ? '#1E293B' : '#F1F5F9'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              style={{
                color: colors.text,
                fontSize: 15,
                fontWeight: '700',
              }}
            >
              {keepLabel}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}