import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';

import AsyncStorage from '@react-native-async-storage/async-storage';


import { supabase } from '../confi/supabase';
import { NotificationService } from '../services/notificationService';
import * as Notifications from 'expo-notifications';

// IMPORTANT:
// is located somewhere else.

const LOCK_STORAGE_KEY = 'login_lock';
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export default function Login({ navigation }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [secureText, setSecureText] = useState(true);
  const [loading, setLoading] = useState(false);

  // New states for tracking failed attempts and locking the password field
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [isLocked, setIsLocked] = useState(false);
  const [lockExpiresAt, setLockExpiresAt] = useState(null); // timestamp in ms
  const [remainingMs, setRemainingMs] = useState(0);

  const intervalRef = useRef(null);

  // Load persisted lock state on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(LOCK_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.locked && parsed.lockedAt) {
          const expiresAt = parsed.lockedAt + LOCK_DURATION_MS;
          const now = Date.now();
          if (expiresAt > now && mounted) {
            setIsLocked(true);
            setLockExpiresAt(expiresAt);
            setRemainingMs(expiresAt - now);
            startCountdown(expiresAt - now);
          } else if (mounted) {
            // lock expired; clean up storage
            await AsyncStorage.removeItem(LOCK_STORAGE_KEY);
          }
        }
      } catch (err) {
        console.warn('Failed to read lock state', err);
      }
    })();

    return () => {
      mounted = false;
      clearCountdown();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isLocked && lockExpiresAt) {
      const now = Date.now();
      const remaining = Math.max(0, lockExpiresAt - now);
      setRemainingMs(remaining);
      startCountdown(remaining);
    } else {
      // ensure cleanup if unlocked
      clearCountdown();
      setRemainingMs(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocked, lockExpiresAt]);

  const startCountdown = (initialMs) => {
    clearCountdown();
    setRemainingMs(initialMs);
    intervalRef.current = setInterval(() => {
      const now = Date.now();
      const remaining = lockExpiresAt ? Math.max(0, lockExpiresAt - now) : 0;
      setRemainingMs(remaining);
      if (remaining <= 0) {
        unlockPasswordField();
      }
    }, 1000);
  };

  const clearCountdown = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const persistLockState = async (lockedAt) => {
    try {
      const payload = { locked: true, lockedAt };
      await AsyncStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      console.warn('Failed to persist lock state', err);
    }
  };

  const clearPersistedLock = async () => {
    try {
      await AsyncStorage.removeItem(LOCK_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to clear persisted lock', err);
    }
  };

  const lockPasswordField = async () => {
    const lockedAt = Date.now();
    const expiresAt = lockedAt + LOCK_DURATION_MS;
    setIsLocked(true);
    setLockExpiresAt(expiresAt);
    setRemainingMs(LOCK_DURATION_MS);
    await persistLockState(lockedAt);

    // show popup prompting reset; when they press Reset Password -> navigate to reset
    Alert.alert(
      'Too Many Attempts',
      'You have entered the wrong password 3 times. For your security the password field has been disabled for 15 minutes. You can reset your password now.',
      [
        {
          text: 'Reset Password',
          onPress: () => {
            clearPersistedLock();
            unlockPasswordField(); // clear local lock before navigating
            navigation.navigate('ResetPassword', {
              email: email?.trim()?.toLowerCase() || '',
            });
          },
        },
        {
          text: 'OK',
        },
      ]
    );

    // start countdown
    startCountdown(LOCK_DURATION_MS);
  };

  const unlockPasswordField = async () => {
    setIsLocked(false);
    setFailedAttempts(0);
    setLockExpiresAt(null);
    setRemainingMs(0);
    clearCountdown();
    await clearPersistedLock();
  };

  const formatRemaining = (ms) => {
    if (!ms || ms <= 0) return '00:00';
    const totalSeconds = Math.ceil(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  };

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter email and password');
      return;
    }

    if (isLocked) {
      Alert.alert(
        'Account Locked',
        `Too many failed attempts. Try again in ${formatRemaining(remainingMs)} or reset your password.`,
        [
          {
            text: 'Reset Password',
            onPress: () =>
              navigation.navigate('ResetPassword', {
                email: email?.trim()?.toLowerCase() || '',
              }),
          },
          { text: 'OK' },
        ]
      );
      return;
    }

    setLoading(true);

    try {
      // =====================================================
      // LOGIN USER
      // =====================================================
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        // increment failed attempts on authentication error
        setFailedAttempts((prev) => {
          const next = prev + 1;
          if (next >= 3) {
            lockPasswordField();
          } else {
            const remaining = 3 - next;
            Alert.alert(
              'Login Failed',
              `${error.message || 'Unable to login'}. You have ${remaining} attempt(s) left before lockout.`
            );
          }
          return next;
        });

        throw error;
      }

      // =====================================================
      // GET LOGGED-IN USER
      // =====================================================
      const user = data?.user;

      if (!user?.id) {
        throw new Error('Login succeeded, but user information was not found.');
      }

      console.log('✅ User logged in:', user.id);

      // reset failed attempts and lock on success
      await clearPersistedLock();
      setFailedAttempts(0);
      setIsLocked(false);
      setLockExpiresAt(null);
      setRemainingMs(0);
      clearCountdown();

      // =====================================================
      // INITIALIZE PUSH NOTIFICATIONS
      // =====================================================
try {
  await NotificationService.initialize(user.id);

  console.log('✅ Push notification setup completed');


  // ==============================
  // TEST LOCAL NOTIFICATION
  // REMOVE AFTER TESTING
  // ==============================

  await Notifications.scheduleNotificationAsync({
    content: {
      title: '🔔 Fastme Test',
      body: 'Local notification is working',
      sound: 'default',
      data: {
        type: 'booking_request',
      },
    },
    trigger: {
      type: 'timeInterval',
      seconds: 3,
    },
  });

  console.log('✅ Local notification scheduled');


} catch (notificationError) {
  console.warn(
    '⚠️ Push notification setup failed:',
    notificationError?.message || notificationError
  );
}

      // =====================================================
      // LOGIN SUCCESS
      // =====================================================
      Alert.alert('Success', 'Login successful');
    } catch (error) {
      console.error('❌ Login error:', error);

      // If error thrown above already alerted, avoid double alerting with same message.
      if (!isLocked) {
        Alert.alert('Login Failed', error?.message || 'Unable to login');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        showsVerticalScrollIndicator={false}
      >
        {/* Logo Section */}
        <View style={styles.logoContainer}>
          <Image
            source={require('../assets/logo.jpg')}
            style={styles.logoImage}
            resizeMode="contain"
          />
        </View>

        <Text style={styles.title}>Welcome Back</Text>
        <Text style={styles.subtitle}>Sign in to continue to Fastme</Text>

        {/* Input Fields */}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.input}
            placeholder="Email Address"
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
          />

          {/* Password Input */}
          <View
            style={[
              styles.passwordWrapper,
              isLocked ? styles.lockedInputWrapper : null,
            ]}
          >
            <TextInput
              style={[styles.passwordInput, isLocked ? styles.disabledInput : null]}
              placeholder="Password"
              placeholderTextColor="#9CA3AF"
              secureTextEntry={secureText}
              textContentType="password"
              autoComplete="password"
              value={password}
              onChangeText={setPassword}
              editable={!isLocked}
            />

            <TouchableOpacity
              style={styles.toggleButton}
              onPress={() => setSecureText(!secureText)}
              activeOpacity={0.6}
            >
              <Text style={styles.toggleText}>
                {secureText ? 'Show' : 'Hide'}
              </Text>
            </TouchableOpacity>
          </View>

          {isLocked && (
            <Text style={styles.lockedMessage}>
              Too many failed attempts. Password field disabled. Try again in {formatRemaining(remainingMs)} or reset your password.
            </Text>
          )}

          {/* ✅ Forgot Password Button */}
          <TouchableOpacity
            style={styles.forgotPasswordButton}
            onPress={() => {
              clearPersistedLock(); // optionally clear lock if user goes to reset now
              navigation.navigate('ResetPassword', {
                email: email?.trim()?.toLowerCase() || '',
              });
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
          </TouchableOpacity>
        </View>

        {/* Login Button */}
        <TouchableOpacity
          style={[styles.loginButton, (loading || isLocked) && styles.disabledButton]}
          onPress={handleLogin}
          disabled={loading || isLocked}
          activeOpacity={0.8}
        >
          {loading ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.loginText}>Sign In</Text>
          )}
        </TouchableOpacity>

        {/* Signup Link */}
        <TouchableOpacity
          onPress={() => navigation.navigate('Signup')}
          activeOpacity={0.7}
          style={styles.signupButton}
        >
          <Text style={styles.footerText}>
            Don't have an account?{' '}
            <Text style={styles.signupText}>Create Account</Text>
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
  },

  logoContainer: {
    alignItems: 'center',
    marginBottom: 16,
  },

  logoImage: {
    width: 100,
    height: 100,
  },

  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'center',
    marginBottom: 6,
  },

  subtitle: {
    fontSize: 15,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 32,
  },

  inputContainer: {
    marginBottom: 20,
  },

  input: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    fontSize: 16,
    color: '#1F2937',
  },

  passwordWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    marginBottom: 8,
  },

  passwordInput: {
    flex: 1,
    padding: 16,
    fontSize: 16,
    color: '#1F2937',
  },

  toggleButton: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    justifyContent: 'center',
  },

  toggleText: {
    color: '#FF1493',
    fontWeight: '600',
    fontSize: 14,
  },

  forgotPasswordButton: {
    alignSelf: 'flex-end',
    marginTop: 4,
    marginBottom: 8,
  },

  forgotPasswordText: {
    color: '#FF1493',
    fontWeight: '600',
    fontSize: 14,
  },

  loginButton: {
    backgroundColor: '#FF1493',
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF1493',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
    height: 56,
  },

  disabledButton: {
    opacity: 0.7,
  },

  loginText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 16,
  },

  signupButton: {
    marginTop: 28,
    paddingVertical: 8,
  },

  footerText: {
    textAlign: 'center',
    color: '#6B7280',
    fontSize: 15,
  },

  signupText: {
    color: '#FF1493',
    fontWeight: '600',
  },

  // new styles for locked/disabled password input
  disabledInput: {
    color: '#9CA3AF',
    backgroundColor: '#F3F4F6',
  },
  lockedMessage: {
    color: '#ef4444',
    fontSize: 13,
    marginTop: 6,
    marginBottom: 6,
    textAlign: 'right',
  },
  lockedInputWrapper: {
    borderColor: '#ef4444',
  },
});