import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export default function CompletionRequestModal({
  visible,
  providerName,
  avatarUrl,
  service,
  colors = {},
  processing = false,
  // 'request' = this user is the one initiating the completion.
  // 'confirm'  = the OTHER party already marked it complete; this user must confirm or decline.
  mode = 'request',
  onComplete,
  onNotComplete,
}) {
  const name = providerName || 'Provider';
  const serviceTitle = service || 'Service';
  const fallbackAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}`;
  const isConfirm = mode === 'confirm';

  const title = isConfirm ? 'Confirm Completion?' : 'Mark as Completed?';
  const description = isConfirm
    ? `${name} says this booking is complete. Confirm it if that's right, or decline if it isn't finished yet.`
    : `This will send a completion request to ${name}. Once they confirm, the booking will be marked as completed.`;
  const cancelLabel = isConfirm ? 'Not Yet' : 'Cancel';
  const completeLabel = isConfirm ? 'Yes, Confirm' : 'Yes, Mark Completed';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onNotComplete}
    >
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.surface || '#FFFFFF' }]}>
          <View style={styles.iconContainer}>
            <Ionicons
              name={isConfirm ? 'help-circle-outline' : 'checkmark-circle-outline'}
              size={48}
              color={colors.primary || '#007AFF'}
            />
          </View>

          <Text style={[styles.title, { color: colors.textPrimary || '#000000' }]}>
            {title}
          </Text>

          <View style={styles.profileRow}>
            <Image
              source={{ uri: avatarUrl || fallbackAvatar }}
              style={[styles.avatar, { backgroundColor: colors.surfaceSecondary || '#F0F0F0' }]}
            />
            <View style={styles.profileInfo}>
              <Text style={[styles.providerName, { color: colors.textPrimary || '#000000' }]}>
                {name}
              </Text>
              <Text style={[styles.serviceText, { color: colors.textSecondary || '#666666' }]}>
                {serviceTitle}
              </Text>
            </View>
          </View>

          <Text style={[styles.description, { color: colors.text || '#333333' }]}>
            {description}
          </Text>

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.notCompleteButton,
                { backgroundColor: colors.card || '#FEF2F2', borderColor: colors.danger || '#FF3B30' },
              ]}
              disabled={processing}
              onPress={onNotComplete}
            >
              <Text style={[styles.buttonText, { color: colors.danger || '#FF3B30' }]}>
                {cancelLabel}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.completeButton,
                { backgroundColor: colors.primary || '#007AFF' },
              ]}
              disabled={processing}
              onPress={onComplete}
            >
              {processing ? (
                <ActivityIndicator size="small" color={colors.textInverse || '#FFFFFF'} />
              ) : (
                <Text style={[styles.buttonText, { color: colors.textInverse || '#FFFFFF' }]}>
                  {completeLabel}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  card: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 10,
  },
  iconContainer: {
    marginBottom: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 16,
    textAlign: 'center',
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  profileInfo: {
    marginLeft: 12,
    flex: 1,
  },
  providerName: {
    fontSize: 16,
    fontWeight: '700',
  },
  serviceText: {
    fontSize: 13,
    marginTop: 2,
  },
  description: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  actionRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  button: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  notCompleteButton: {
    borderWidth: 1,
  },
  completeButton: {},
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});