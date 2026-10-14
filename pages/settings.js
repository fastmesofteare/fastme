import React, { useState, useEffect } from 'react';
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
import { useTheme } from '../context/ThemeContext';

const PRIVACY_POLICY_URL = 'https://fastme.online/policy.html';
const TERMS_OF_SERVICE_URL = 'https://fastme.online/terms.html';
const APP_VERSION = '1.1.0';
const PINK = '#e546b3';

// Official Contact & Social Links
const CONTACT_EMAIL_SECURITY = 'security.alert@fastme.online';
const CONTACT_EMAIL_FRAUD = 'report.fraud@fastme.online';
const CONTACT_EMAIL_SUPPORT = 'support@fastme.online';

const SOCIAL_LINKS = {
  facebook: 'https://www.facebook.com/share/19F75E2V6H/',
  tiktok: 'https://www.tiktok.com/@fastmeapp?_r=1&_t=ZS-99Nmllc5lgL',
  whatsapp: 'https://wa.me/2348021311782',
  instagram: 'https://www.instagram.com/fastmeapp?utm_source=qr&igsi=aGFtYzBjYzV0ZnVl',
  threads: 'https://www.threads.com/@fastmeapp',
};

// ============================================================
// SETTINGS SCREEN
// ============================================================

export default function Settings({ navigation }) {
  const { currentUser, logout } = useAuthStore();
  const { isDark, toggleTheme, colors } = useTheme();

  // ----------------------------------------------------------
  // GENERAL SETTINGS
  // ----------------------------------------------------------

  const [loadingReset, setLoadingReset] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmPassword, setDeleteConfirmPassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [activeDeviceCount, setActiveDeviceCount] = useState(1);

  // ----------------------------------------------------------
  // PREFERENCES
  // ----------------------------------------------------------

  const [preferences, setPreferences] = useState({
    isAvailable: true,
    allowRatings: true,
    pushNotifications: true,
  });

  // ==========================================================
  // INITIAL LOAD
  // ==========================================================

  useEffect(() => {
    fetchActiveDevices();
  }, []);

  // ==========================================================
  // ACTIVE DEVICES
  // ==========================================================

  const fetchActiveDevices = async () => {
    try {
      const {
        data,
        error,
      } = await supabase.auth.getSession();

      if (!error && data?.session) {
        setActiveDeviceCount(1);
      }
    } catch (e) {
      console.warn(
        'Failed to fetch session info:',
        e
      );
    }
  };

  // ==========================================================
  // PREFERENCES
  // ==========================================================

  const handleTogglePreference = (key) => {
    setPreferences((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  // ==========================================================
  // OPEN LINKS
  // ==========================================================

  const handleOpenLink = async (url) => {
    try {
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert(
        'Error',
        'Could not open link'
      );
    }
  };

  // ==========================================================
  // PASSWORD RESET
  // ==========================================================

  const handlePasswordReset = async () => {
    if (!currentUser?.email) {
      Alert.alert(
        'Error',
        'User email not found. Please log in again.'
      );

      return;
    }

    Alert.alert(
      'Reset Password',
      `Send password reset link to ${currentUser.email}?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Send Link',
          onPress: async () => {
            setLoadingReset(true);

            try {
              const {
                error,
              } =
                await supabase.auth.resetPasswordForEmail(
                  currentUser.email,
                  {
                    redirectTo:
                      'https://fastme.online/reset-password',
                  }
                );

              if (error) {
                throw error;
              }

              Alert.alert(
                'Email Sent',
                'A password reset link has been sent to your email address.'
              );
            } catch (err) {
              Alert.alert(
                'Error',
                err?.message ||
                  'Failed to send password reset email'
              );
            } finally {
              setLoadingReset(false);
            }
          },
        },
      ]
    );
  };

  // ==========================================================
  // NAVIGATE TO LOGIN
  // ==========================================================

  function safeNavigateToLogin() {
    try {
      const parent =
        navigation.getParent
          ? navigation.getParent()
          : null;

      if (
        parent &&
        parent.navigate
      ) {
        parent.navigate('Login');
        return;
      }

      navigation.navigate('Login');
    } catch (e) {
      Alert.alert(
        'Sign in',
        'Please navigate to the Sign In screen manually.'
      );
    }
  }

  // ==========================================================
  // LOGOUT
  // ==========================================================

  const handleLogout = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              await logout();
              safeNavigateToLogin();
            } catch (error) {
              Alert.alert(
                'Error',
                'Failed to logout'
              );
            }
          },
        },
      ]
    );
  };

  // ==========================================================
  // DELETE ACCOUNT
  // ==========================================================

  const confirmDeleteAccount = async () => {
    if (!deleteConfirmPassword) {
      Alert.alert(
        'Error',
        'Please enter your password to confirm'
      );

      return;
    }

    if (!currentUser?.id) {
      Alert.alert(
        'Error',
        'User session not found.'
      );

      return;
    }

    setDeleting(true);

    try {
      const {
        error: signInError,
      } =
        await supabase.auth.signInWithPassword({
          email: currentUser?.email,
          password: deleteConfirmPassword,
        });

      if (signInError) {
        Alert.alert(
          'Error',
          'Incorrect password'
        );

        setDeleting(false);
        return;
      }

      const {
        error: profileError,
      } = await supabase
        .from('profiles')
        .delete()
        .eq(
          'id',
          currentUser.id
        );

      if (profileError) {
        throw profileError;
      }

      Alert.alert(
        'Success',
        'Your account has been deleted',
        [
          {
            text: 'OK',
            onPress: () => {
              setShowDeleteConfirm(false);
              safeNavigateToLogin();
            },
          },
        ]
      );
    } catch (error) {
      Alert.alert(
        'Error',
        error?.message ||
          'Failed to delete account'
      );
    } finally {
      setDeleting(false);
    }
  };

  // ==========================================================
  // THEMED SETTING ITEM
  // ==========================================================

  const ThemedSettingItem = ({
    children,
    style,
  }) => (
    <View
      style={[
        styles.settingItem,
        {
          backgroundColor:
            colors.surface,
          borderColor:
            colors.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <SafeAreaView
      style={[
        styles.container,
        {
          backgroundColor:
            colors.background,
        },
      ]}
    >
      {/* HEADER */}

      <View
        style={[
          styles.header,
          {
            backgroundColor:
              colors.surface,
            borderBottomColor:
              colors.border,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() =>
            navigation.goBack()
          }
        >
          <Ionicons
            name="arrow-back"
            size={24}
            color={colors.text}
          />
        </TouchableOpacity>

        <Text
          style={[
            styles.headerTitle,
            {
              color: colors.text,
            },
          ]}
        >
          Settings
        </Text>

        <View
          style={{
            width: 24,
          }}
        />
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* ==================================================
            ACCOUNT & SECURITY
        ================================================== */}

        <View style={styles.section}>
          <Text
            style={[
              styles.sectionTitle,
              {
                color: colors.text,
              },
            ]}
          >
            Account & Security
          </Text>

          {/* RESET PASSWORD */}

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={
              handlePasswordReset
            }
            disabled={loadingReset}
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="key"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Reset Password
                </Text>

                <Text
                  style={[
                    styles.settingDescription,
                    {
                      color:
                        colors.textMuted,
                    },
                  ]}
                >
                  Send password reset link to{' '}
                  {currentUser?.email ||
                    'your email'}
                </Text>
              </View>
            </View>

            {loadingReset ? (
              <ActivityIndicator
                size="small"
                color={PINK}
              />
            ) : (
              <Ionicons
                name="chevron-forward"
                size={20}
                color={
                  colors.textMuted
                }
              />
            )}
          </TouchableOpacity>

          {/* DEVICE COUNT */}

          <ThemedSettingItem>
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="hardware-chip-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Logged-in Devices
                </Text>

                <Text
                  style={[
                    styles.settingDescription,
                    {
                      color:
                        colors.textMuted,
                    },
                  ]}
                >
                  {activeDeviceCount}{' '}
                  active device session
                </Text>
              </View>
            </View>
          </ThemedSettingItem>
        </View>

        {/* ==================================================
            PREFERENCES
        ================================================== */}

        <View style={styles.section}>
          <Text
            style={[
              styles.sectionTitle,
              {
                color: colors.text,
              },
            ]}
          >
            Preferences
          </Text>

          {/* AVAILABLE */}

          <ThemedSettingItem>
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="checkmark-circle-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Available for Services
                </Text>
              </View>
            </View>

            <Switch
              value={
                preferences.isAvailable
              }
              onValueChange={() =>
                handleTogglePreference(
                  'isAvailable'
                )
              }
              trackColor={{
                false:
                  colors.borderLight ||
                  '#D1D5DB',
                true: PINK,
              }}
              thumbColor={
                colors.textInverse
              }
            />
          </ThemedSettingItem>

          {/* RATINGS */}

          <ThemedSettingItem>
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="star-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Allow Ratings & Reviews
                </Text>
              </View>
            </View>

            <Switch
              value={
                preferences.allowRatings
              }
              onValueChange={() =>
                handleTogglePreference(
                  'allowRatings'
                )
              }
              trackColor={{
                false:
                  colors.borderLight ||
                  '#D1D5DB',
                true: PINK,
              }}
              thumbColor={
                colors.textInverse
              }
            />
          </ThemedSettingItem>

          {/* NOTIFICATIONS */}

          <ThemedSettingItem>
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="notifications-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Push Notifications
                </Text>
              </View>
            </View>

            <Switch
              value={
                preferences.pushNotifications
              }
              onValueChange={() =>
                handleTogglePreference(
                  'pushNotifications'
                )
              }
              trackColor={{
                false:
                  colors.borderLight ||
                  '#D1D5DB',
                true: PINK,
              }}
              thumbColor={
                colors.textInverse
              }
            />
          </ThemedSettingItem>

          {/* DARK MODE */}

          <View
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name={
                  isDark
                    ? 'moon'
                    : 'moon-outline'
                }
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Dark Mode
                </Text>
              </View>
            </View>

            <Switch
              value={isDark}
              onValueChange={
                toggleTheme
              }
              trackColor={{
                false:
                  colors.borderLight ||
                  '#f1f6ff',
                true: PINK,
              }}
              thumbColor={
                colors.textInverse
              }
            />
          </View>
        </View>

        {/* ==================================================
            OFFICIAL CONTACTS
        ================================================== */}

        <View style={styles.section}>
          <Text
            style={[
              styles.sectionTitle,
              {
                color: colors.text,
              },
            ]}
          >
            Official Contacts
          </Text>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                `mailto:${CONTACT_EMAIL_SECURITY}`
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="shield-alert-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Security Alert
                </Text>

                <Text
                  style={[
                    styles.settingDescription,
                    {
                      color:
                        colors.textMuted,
                    },
                  ]}
                >
                  {CONTACT_EMAIL_SECURITY}
                </Text>
              </View>
            </View>

            <Ionicons
              name="mail-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                `mailto:${CONTACT_EMAIL_FRAUD}`
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="warning-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Report Fraud
                </Text>

                <Text
                  style={[
                    styles.settingDescription,
                    {
                      color:
                        colors.textMuted,
                    },
                  ]}
                >
                  {CONTACT_EMAIL_FRAUD}
                </Text>
              </View>
            </View>

            <Ionicons
              name="mail-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                `mailto:${CONTACT_EMAIL_SUPPORT}`
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="headset-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  Support Email
                </Text>

                <Text
                  style={[
                    styles.settingDescription,
                    {
                      color:
                        colors.textMuted,
                    },
                  ]}
                >
                  {CONTACT_EMAIL_SUPPORT}
                </Text>
              </View>
            </View>

            <Ionicons
              name="mail-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>
        </View>

        {/* ==================================================
            SOCIAL LINKS
        ================================================== */}

        <View style={styles.section}>
          <Text
            style={[
              styles.sectionTitle,
              {
                color: colors.text,
              },
            ]}
          >
            Connect With Us
          </Text>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                SOCIAL_LINKS.facebook
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="logo-facebook"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                Facebook
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                SOCIAL_LINKS.tiktok
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="logo-tiktok"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                TikTok
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                SOCIAL_LINKS.whatsapp
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="logo-whatsapp"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                WhatsApp
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                SOCIAL_LINKS.instagram
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="logo-instagram"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                Instagram
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                SOCIAL_LINKS.threads
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="at-outline"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                Threads
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>
        </View>

        {/* ==================================================
            ABOUT
        ================================================== */}

        <View style={styles.section}>
          <Text
            style={[
              styles.sectionTitle,
              {
                color: colors.text,
              },
            ]}
          >
            About
          </Text>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                PRIVACY_POLICY_URL
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="shield-checkmark-outline"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                Privacy Policy
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.settingItem,
              {
                backgroundColor:
                  colors.surface,
                borderColor:
                  colors.border,
              },
            ]}
            onPress={() =>
              handleOpenLink(
                TERMS_OF_SERVICE_URL
              )
            }
          >
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="document-text-outline"
                size={20}
                color={PINK}
              />

              <Text
                style={[
                  styles.settingLabel,
                  {
                    color:
                      colors.text,
                    marginLeft: 12,
                  },
                ]}
              >
                Terms of Service
              </Text>
            </View>

            <Ionicons
              name="open-outline"
              size={20}
              color={
                colors.textMuted
              }
            />
          </TouchableOpacity>

          <ThemedSettingItem>
            <View
              style={
                styles.settingLeft
              }
            >
              <Ionicons
                name="information-circle-outline"
                size={20}
                color={PINK}
              />

              <View
                style={{
                  marginLeft: 12,
                }}
              >
                <Text
                  style={[
                    styles.settingLabel,
                    {
                      color:
                        colors.text,
                    },
                  ]}
                >
                  App Version
                </Text>

                <Text
                  style={[
                    styles.settingDescription,
                    {
                      color:
                        colors.textMuted,
                    },
                  ]}
                >
                  v{APP_VERSION}
                </Text>
              </View>
            </View>
          </ThemedSettingItem>
        </View>

        {/* ==================================================
            ACTIONS
        ================================================== */}

        <View style={styles.section}>
          <TouchableOpacity
            style={[
              styles.logoutButton,
              {
                backgroundColor:
                  colors.success,
              },
            ]}
            onPress={
              handleLogout
            }
          >
            <Ionicons
              name="log-out-outline"
              size={20}
              color={
                colors.textInverse
              }
            />

            <Text
              style={[
                styles.logoutButtonText,
                {
                  color:
                    colors.textInverse,
                },
              ]}
            >
              Logout
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.deleteButton,
              {
                backgroundColor:
                  colors.danger,
              },
            ]}
            onPress={() =>
              setShowDeleteConfirm(
                true
              )
            }
          >
            <Ionicons
              name="trash-outline"
              size={20}
              color={
                colors.textInverse
              }
            />

            <Text
              style={[
                styles.deleteButtonText,
                {
                  color:
                    colors.textInverse,
                },
              ]}
            >
              Delete Account
            </Text>
          </TouchableOpacity>
        </View>

        {/* ==================================================
            DELETE ACCOUNT MODAL
        ================================================== */}

        <Modal
          visible={
            showDeleteConfirm
          }
          animationType="fade"
          transparent
        >
          <View
            style={[
              styles.modalOverlay,
              {
                backgroundColor:
                  colors.overlay,
              },
            ]}
          >
            <View
              style={[
                styles.modalContent,
                {
                  backgroundColor:
                    colors.surface,
                  borderColor:
                    colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.modalTitle,
                  {
                    color:
                      colors.text,
                  },
                ]}
              >
                Delete Account
              </Text>

              <Text
                style={[
                  styles.modalDescription,
                  {
                    color:
                      colors.textMuted,
                  },
                ]}
              >
                This action cannot be
                undone. All your data will
                be permanently deleted.
              </Text>

              <TextInput
                style={[
                  styles.passwordInput,
                  {
                    backgroundColor:
                      colors.inputBackground,
                    borderColor:
                      colors.border,
                    color:
                      colors.inputText,
                  },
                ]}
                placeholder="Enter password to confirm"
                placeholderTextColor={
                  colors.inputPlaceholder
                }
                secureTextEntry
                value={
                  deleteConfirmPassword
                }
                onChangeText={
                  setDeleteConfirmPassword
                }
              />

              <View
                style={
                  styles.modalButtons
                }
              >
                <TouchableOpacity
                  style={[
                    styles.cancelButton,
                    {
                      backgroundColor:
                        colors.surface,
                      borderColor:
                        colors.border,
                    },
                  ]}
                  onPress={() => {
                    setShowDeleteConfirm(
                      false
                    );
                    setDeleteConfirmPassword(
                      ''
                    );
                  }}
                >
                  <Text
                    style={[
                      styles.cancelButtonText,
                      {
                        color:
                          colors.text,
                      },
                    ]}
                  >
                    Cancel
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.confirmDeleteButton,
                    {
                      backgroundColor:
                        colors.danger,
                    },
                  ]}
                  onPress={
                    confirmDeleteAccount
                  }
                  disabled={
                    deleting
                  }
                >
                  {deleting ? (
                    <ActivityIndicator
                      size="small"
                      color={
                        colors.textInverse
                      }
                    />
                  ) : (
                    <Text
                      style={
                        styles.confirmDeleteButtonText
                      }
                    >
                      Delete
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

      </ScrollView>
    </SafeAreaView>
  );
}

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },

  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },

  content: {
    flex: 1,
    paddingTop: 16,
  },

  section: {
    marginBottom: 20,
    paddingHorizontal: 16,
  },

  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 10,
    marginTop: 4,
  },

  settingItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
  },

  settingLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },

  settingLabel: {
    fontSize: 15,
    fontWeight: '600',
  },

  settingDescription: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },

  logoutButton: {
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },

  logoutButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },

  deleteButton: {
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    marginBottom: 40,
  },

  deleteButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },

  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalContent: {
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 24,
    width: '85%',
    maxWidth: 320,
    borderWidth: 1,
  },

  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 12,
  },

  modalDescription: {
    fontSize: 14,
    marginBottom: 16,
    fontWeight: '500',
    lineHeight: 20,
  },

  passwordInput: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    borderWidth: 1,
    marginBottom: 16,
  },

  modalButtons: {
    flexDirection: 'row',
    gap: 10,
  },

  cancelButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
  },

  cancelButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },

  confirmDeleteButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },

  confirmDeleteButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});