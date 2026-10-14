
import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../context/ThemeContext';

export default function ContactDisclosureModal({
  visible,
  onAgree,
  onDecline,
}) {
  const { colors, isDark } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDecline}
    >
      <View style={styles.overlay}>
        <View
          style={[
            styles.container,
            { backgroundColor: colors.surface },
          ]}
        >
          {/* Privacy Icon */}
          <View
            style={[
              styles.iconCircle,
              {
                backgroundColor: isDark
                  ? '#37203A'
                  : '#FCE7F3',
              },
            ]}
          >
            <Icon
              name="verified-user"
              size={32}
              color={colors.primary || '#FF1493'}
            />
          </View>

          {/* Title */}
          <Text
            style={[
              styles.title,
              { color: colors.text },
            ]}
          >
            Contact Access & Privacy Notice
          </Text>

          {/* Disclosure */}
          <ScrollView
            style={styles.scrollArea}
            showsVerticalScrollIndicator
          >
            <Text
              style={[
                styles.subHeading,
                { color: colors.textSecondary },
              ]}
            >
              Please read how FastMe uses your contacts before
              choosing whether to continue.
            </Text>

            <Text
              style={[
                styles.sectionHeading,
                { color: colors.text },
              ]}
            >
              What information do we access?
            </Text>

            <Text
              style={[
                styles.bodyText,
                { color: colors.text },
              ]}
            >
              With your consent and device permission, FastMe
              accesses phone numbers saved in your device's
              contacts.
            </Text>

            <Text
              style={[
                styles.sectionHeading,
                { color: colors.text },
              ]}
            >
              Why do we use your contacts?
            </Text>

            <Text
              style={[
                styles.bodyText,
                { color: colors.text },
              ]}
            >
              FastMe sends these phone numbers to our Supabase
              backend at{' '}
              <Text style={styles.boldText}>
                bwugvwbkuynncfdgwqyg.supabase.co
              </Text>{' '}
              to check which contacts are registered on FastMe
              and help display matching users in the app.
            </Text>

            <Text
              style={[
                styles.sectionHeading,
                { color: colors.text },
              ]}
            >
              Your choice and privacy
            </Text>

            <Text
              style={[
                styles.securityHighlight,
                { color: colors.textSecondary },
              ]}
            >
              Contact access and syncing for this feature will
              take place only after you agree to this notice
              and grant your device's contacts permission.
              You may decline and continue using other FastMe
              features without connecting your contacts.
              Please refer to FastMe's Privacy Policy for
              further information about how your data is
              handled.
            </Text>

            <Text
              style={[
                styles.questionText,
                { color: colors.text },
              ]}
            >
              Do you agree to allow FastMe to use your contact
              phone numbers for this purpose?
            </Text>
          </ScrollView>

          {/* Action Buttons */}
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[
                styles.agreeButton,
                {
                  backgroundColor:
                    colors.primary || '#FF1493',
                },
              ]}
              onPress={onAgree}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Agree and continue"
            >
              <Text style={styles.agreeButtonText}>
                Agree and Continue
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.declineButton,
                {
                  backgroundColor:
                    colors.surfaceSecondary ||
                    (isDark ? '#1E293B' : '#F1F5F9'),
                },
              ]}
              onPress={onDecline}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Decline contact access"
            >
              <Text
                style={[
                  styles.declineButtonText,
                  { color: colors.text },
                ]}
              >
                Decline
              </Text>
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
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    borderRadius: 24,
    padding: 24,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 12,
  },
  scrollArea: {
    flexShrink: 1,
    marginBottom: 20,
  },
  subHeading: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
    textAlign: 'center',
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    marginBottom: 5,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 14,
  },
  boldText: {
    fontWeight: '700',
  },
  securityHighlight: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  questionText: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 4,
  },
  buttonContainer: {
    width: '100%',
    gap: 10,
  },
  agreeButton: {
    width: '100%',
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  agreeButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  declineButton: {
    width: '100%',
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  declineButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
