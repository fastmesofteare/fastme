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
      onRequestClose={onDecline} // Hardware back button / navigation away acts as decline
    >
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.surface }]}>
          {/* Icon */}
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: isDark ? '#37203A' : '#FCE7F3' },
            ]}
          >
            <Icon name="contacts" size={32} color={colors.primary || '#FF1493'} />
          </View>

          {/* Title */}
          <Text style={[styles.title, { color: colors.text }]}>
            Contact Information Disclosure
          </Text>

          {/* Disclosure Content */}
          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
              Before you continue, please review how this app handles your contacts.
            </Text>

            <Text style={[styles.policyHighlight, { color: colors.text }]}>
              This app accesses your device's contact list and transmits contact phone numbers to our Supabase backend at <Text style={{ fontWeight: '700' }}>bwugvwbkuynncfdgwqyg.supabase.co</Text> to check which of your contacts are already registered on FastMe and display them in your Contacts tab.
            </Text>

            <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
              This information will be used only for that purpose and handled according to our Privacy Policy.
            </Text>

            <Text style={[styles.guaranteeText, { color: colors.textSecondary }]}>
              Your contacts will not be accessed or uploaded unless you agree.
            </Text>

            <Text style={[styles.consentQuestion, { color: colors.text }]}>
              Do you consent to this collection and transmission of your contact information?
            </Text>
          </ScrollView>

          {/* Action Buttons */}
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: colors.primary || '#FF1493' }]}
              onPress={onAgree}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Agree and Continue</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.secondaryBtn,
                { backgroundColor: colors.surfaceSecondary || (isDark ? '#1E293B' : '#F1F5F9') },
              ]}
              onPress={onDecline}
              activeOpacity={0.8}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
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
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 24,
    padding: 24,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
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
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 14,
  },
  scrollArea: {
    maxHeight: 280,
    marginBottom: 20,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 10,
    textAlign: 'center',
  },
  policyHighlight: {
    fontSize: 14,
    lineHeight: 21,
    marginVertical: 10,
    textAlign: 'center',
  },
  guaranteeText: {
    fontSize: 13,
    lineHeight: 18,
    marginVertical: 8,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  consentQuestion: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    marginTop: 10,
    textAlign: 'center',
  },
  buttonContainer: {
    width: '100%',
    gap: 10,
  },
  primaryBtn: {
    width: '100%',
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});