import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Switch,
  Linking,
  ActivityIndicator,
  Modal,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../confi/supabase';
import { useAuthStore } from '../store/useAuthStore';

const PRIVACY_POLICY_URL = 'https://yourapp.com/privacy-policy';
const TERMS_OF_SERVICE_URL = 'https://yourapp.com/terms-of-service';

export default function Settings({ navigation }) {
  const { currentUser, logout } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmPassword, setDeleteConfirmPassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Privacy settings
  const [privacySettings, setPrivacySettings] = useState({
    profilePrivate: false,
    allowMessages: true,
    showOnlineStatus: true,
    allowRatings: true,
  });

  const handleToggleSetting = (key) => {
    setPrivacySettings({
      ...privacySettings,
      [key]: !privacySettings[key],
    });
    // TODO: Save to database
  };

  const handleOpenLink = async (url) => {
    try {
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Error', 'Could not open link');
    }
  };

  const handleLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          try {
            await logout();
            navigation.navigate('AuthStack', { screen: 'Login' });
          } catch (error) {
            Alert.alert('Error', 'Failed to logout');
          }
        },
      },
    ]);
  };

  const handleDeleteAccount = () => {
    setShowDeleteConfirm(true);
  };

  const confirmDeleteAccount = async () => {
    if (!deleteConfirmPassword) {
      Alert.alert('Error', 'Please enter your password to confirm');
      return;
    }

    setDeleting(true);
    try {
      // First, verify password by attempting to re-authenticate
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: currentUser?.email,
        password: deleteConfirmPassword,
      });

      if (signInError) {
        Alert.alert('Error', 'Incorrect password');
        setDeleting(false);
        return;
      }

      // Delete user profile data
      const { error: profileError } = await supabase
        .from('profiles')
        .delete()
        .eq('id', currentUser?.id);

      if (profileError) throw profileError;

      // Delete user from auth
      const { error: deleteError } = await supabase.auth.admin.deleteUser(
        currentUser?.id
      );

      if (deleteError) throw deleteError;

      Alert.alert('Success', 'Your account has been deleted', [
        {
          text: 'OK',
          onPress: () => {
            setShowDeleteConfirm(false);
            navigation.navigate('AuthStack', { screen: 'Login' });
          },
        },
      ]);
    } catch (error) {
      console.error('Delete account error:', error);
      Alert.alert('Error', error.message || 'Failed to delete account');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#1F2937" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Privacy & Security Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Privacy & Security</Text>

          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <Ionicons name="lock-closed" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Private Profile</Text>
                <Text style={styles.settingDescription}>
                  Only allow approved followers to see your profile
                </Text>
              </View>
            </View>
            <Switch
              value={privacySettings.profilePrivate}
              onValueChange={() => handleToggleSetting('profilePrivate')}
              trackColor={{ false: '#D1D5DB', true: '#EB4FA3' }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <Ionicons name="chatbubble" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Allow Messages</Text>
                <Text style={styles.settingDescription}>
                  Let others send you direct messages
                </Text>
              </View>
            </View>
            <Switch
              value={privacySettings.allowMessages}
              onValueChange={() => handleToggleSetting('allowMessages')}
              trackColor={{ false: '#D1D5DB', true: '#EB4FA3' }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <Ionicons name="radio-button-on" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Show Online Status</Text>
                <Text style={styles.settingDescription}>
                  Let others see when you're online
                </Text>
              </View>
            </View>
            <Switch
              value={privacySettings.showOnlineStatus}
              onValueChange={() => handleToggleSetting('showOnlineStatus')}
              trackColor={{ false: '#D1D5DB', true: '#EB4FA3' }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <Ionicons name="star" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Allow Ratings</Text>
                <Text style={styles.settingDescription}>
                  Let others rate and review your profile
                </Text>
              </View>
            </View>
            <Switch
              value={privacySettings.allowRatings}
              onValueChange={() => handleToggleSetting('allowRatings')}
              trackColor={{ false: '#D1D5DB', true: '#EB4FA3' }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* Notifications Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Notifications</Text>

          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <Ionicons name="notifications" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Push Notifications</Text>
                <Text style={styles.settingDescription}>
                  Receive notifications from the app
                </Text>
              </View>
            </View>
            <Switch
              value={true}
              onValueChange={() => {}}
              trackColor={{ false: '#D1D5DB', true: '#EB4FA3' }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <Ionicons name="mail" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Email Notifications</Text>
                <Text style={styles.settingDescription}>
                  Receive email updates about your account
                </Text>
              </View>
            </View>
            <Switch
              value={true}
              onValueChange={() => {}}
              trackColor={{ false: '#D1D5DB', true: '#EB4FA3' }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* App Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>App</Text>

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => Alert.alert('App Version', 'Fastme v1.0.0')}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="information-circle" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>App Version</Text>
                <Text style={styles.settingDescription}>v1.0.0</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => handleOpenLink(PRIVACY_POLICY_URL)}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="shield-checkmark" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Privacy Policy</Text>
                <Text style={styles.settingDescription}>
                  Read our privacy policy
                </Text>
              </View>
            </View>
            <Ionicons name="open-outline" size={20} color="#9CA3AF" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => handleOpenLink(TERMS_OF_SERVICE_URL)}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="document-text" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Terms of Service</Text>
                <Text style={styles.settingDescription}>
                  Read our terms of service
                </Text>
              </View>
            </View>
            <Ionicons name="open-outline" size={20} color="#9CA3AF" />
          </TouchableOpacity>
        </View>

        {/* Account Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Account</Text>

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => navigation.navigate('EditProfile')}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="create" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Edit Profile</Text>
                <Text style={styles.settingDescription}>
                  Update your profile information
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => Alert.alert('Change Password', 'Coming soon')}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="key" size={20} color="#EB4FA3" />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.settingLabel}>Change Password</Text>
                <Text style={styles.settingDescription}>
                  Update your password
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.settingItem, styles.logoutItem]}
            onPress={handleLogout}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="log-out" size={20} color="#EF4444" />
              <View style={{ marginLeft: 12 }}>
                <Text style={[styles.settingLabel, { color: '#EF4444' }]}>
                  Logout
                </Text>
                <Text style={styles.settingDescription}>
                  Sign out of your account
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.settingItem, styles.deleteItem]}
            onPress={handleDeleteAccount}
          >
            <View style={styles.settingLeft}>
              <Ionicons name="trash" size={20} color="#DC2626" />
              <View style={{ marginLeft: 12 }}>
                <Text style={[styles.settingLabel, { color: '#DC2626' }]}>
                  Delete Account
                </Text>
                <Text style={styles.settingDescription}>
                  Permanently delete your account
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Delete Account Confirmation Modal */}
      <Modal visible={showDeleteConfirm} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Delete Account?</Text>
              <TouchableOpacity onPress={() => setShowDeleteConfirm(false)}>
                <Ionicons name="close" size={24} color="#1F2937" />
              </TouchableOpacity>
            </View>

            <View style={styles.warningBox}>
              <Ionicons name="warning" size={24} color="#DC2626" />
              <Text style={styles.warningText}>
                This action cannot be undone. All your data will be permanently deleted.
              </Text>
            </View>

            <Text style={styles.modalLabel}>
              Enter your password to confirm:
            </Text>
            <View style={styles.passwordInputContainer}>
              <Ionicons name="lock-closed" size={18} color="#9CA3AF" />
              <TextInput
                style={styles.passwordInput}
                placeholder="Password"
                placeholderTextColor="#9CA3AF"
                secureTextEntry
                value={deleteConfirmPassword}
                onChangeText={setDeleteConfirmPassword}
              />
            </View>

            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={[styles.button, styles.cancelButton]}
                onPress={() => setShowDeleteConfirm(false)}
                disabled={deleting}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, styles.deleteButton]}
                onPress={confirmDeleteAccount}
                disabled={deleting}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.deleteButtonText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF5F8',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3E4EC',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },

  // Sections
  section: {
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 12,
    marginLeft: 4,
  },

  // Setting Items
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#F3E4EC',
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  settingLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 2,
  },
  settingDescription: {
    fontSize: 12,
    color: '#9CA3AF',
  },

  // Special Items
  logoutItem: {
    borderColor: '#FEE2E2',
    backgroundColor: '#FEF2F2',
  },
  deleteItem: {
    borderColor: '#FEE2E2',
    backgroundColor: '#FEF2F2',
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 30,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
  },

  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  warningText: {
    fontSize: 13,
    color: '#7F1D1D',
    marginLeft: 12,
    flex: 1,
    lineHeight: 18,
  },

  modalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 10,
  },

  passwordInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 16,
    backgroundColor: '#F8FAFC',
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 12,
    marginLeft: 8,
    fontSize: 14,
    color: '#1F2937',
  },

  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  cancelButtonText: {
    color: '#1F2937',
    fontWeight: '600',
    fontSize: 14,
  },
  deleteButton: {
    backgroundColor: '#DC2626',
  },
  deleteButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
});
