import React, { useState, useEffect, useRef } from 'react';

import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Image,
} from 'react-native';

import {
  navigate as navNavigate,
  replace as navReplace,
} from '../navigatorBar/navBar';

// =====================================================
// EDGE FUNCTIONS
// =====================================================

const RESET_SEND_URL =
  'https://bwugvwbkuynncfdgwqyg.supabase.co/functions/v1/reset-password-send';

const RESET_VERIFY_URL =
  'https://bwugvwbkuynncfdgwqyg.supabase.co/functions/v1/reset-password-verify';

const RESET_UPDATE_URL =
  'https://bwugvwbkuynncfdgwqyg.supabase.co/functions/v1/reset-password-update';

// =====================================================
// PASSWORD VALIDATION
// =====================================================

const validatePassword = (password) => {
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumbers = /\d/.test(password);
  const isLongEnough = password.length >= 8;

  return {
    isValid:
      hasUpperCase &&
      hasLowerCase &&
      hasNumbers &&
      isLongEnough,

    hasUpperCase,
    hasLowerCase,
    hasNumbers,
    isLongEnough,

    strength:
      password.length === 0
        ? 0
        : hasUpperCase &&
          hasLowerCase &&
          hasNumbers &&
          isLongEnough
        ? 4
        : (hasUpperCase &&
            hasLowerCase &&
            hasNumbers) ||
          (hasNumbers && isLongEnough)
        ? 3
        : hasUpperCase && hasLowerCase
        ? 2
        : 1,
  };
};

// =====================================================
// SCREEN
// =====================================================

const ResetPasswordScreen = ({ navigation, route }) => {
  const passedEmail = route?.params?.email || '';

  // ===================================================
  // STEPS
  //
  // 1 = Email
  // 2 = OTP
  // 3 = New Password
  // ===================================================

  const [currentStep, setCurrentStep] = useState(
    passedEmail ? 1 : 1
  );

  const [email, setEmail] = useState(passedEmail);

  const [otp, setOtp] = useState([
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const [newPassword, setNewPassword] =
    useState('');

  const [confirmPassword, setConfirmPassword] =
    useState('');

  const [showPassword, setShowPassword] =
    useState(false);

  const [showConfirmPassword, setShowConfirmPassword] =
    useState(false);

  const [passwordStrength, setPasswordStrength] =
    useState(null);

  const [resendCooldown, setResendCooldown] =
    useState(0);

  const [loading, setLoading] =
    useState(false);

  // ===================================================
  // NEW RESET TOKEN
  //
  // Returned by reset-password-verify
  // ===================================================

  const [resetToken, setResetToken] =
    useState(null);

  const otpRefs = useRef([]);

  const verifyingRef = useRef(false);

  const autoSendAttempted =
    useRef(false);

  // ===================================================
  // RESEND COUNTDOWN
  // ===================================================

  useEffect(() => {
    let timer;

    if (resendCooldown > 0) {
      timer = setTimeout(() => {
        setResendCooldown(
          (prev) => prev - 1
        );
      }, 1000);
    }

    return () => {
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [resendCooldown]);

  // ===================================================
  // AUTO SEND OTP WHEN EMAIL WAS PASSED
  // ===================================================

  useEffect(() => {
    if (
      passedEmail &&
      !autoSendAttempted.current
    ) {
      autoSendAttempted.current = true;

      sendOTP();
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passedEmail]);

  // ===================================================
  // SEND PASSWORD RESET OTP
  //
  // Request:
  //
  // {
  //   email: "user@email.com"
  // }
  //
  // The Edge Function generates the OTP.
  // ===================================================

  const sendOTP = async () => {
    const cleanEmail =
      email.trim().toLowerCase();

    if (
      !cleanEmail ||
      !cleanEmail.includes('@')
    ) {
      Alert.alert(
        'Error',
        'Please enter a valid email address.'
      );

      return false;
    }

    setLoading(true);

    try {
      console.log(
        'Sending password reset OTP to:',
        cleanEmail
      );

      const response = await fetch(
        RESET_SEND_URL,
        {
          method: 'POST',

          headers: {
            'Content-Type':
              'application/json',
          },

          body: JSON.stringify({
            email: cleanEmail,
          }),
        }
      );

      const result =
        await response.json();

      console.log(
        'Reset OTP response:',
        result
      );

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.error ||
            'Failed to send password reset OTP'
        );
      }

      // Save normalized email
      setEmail(cleanEmail);

      // Clear old OTP
      setOtp([
        '',
        '',
        '',
        '',
        '',
        '',
      ]);

      // New reset session starts here
      setResetToken(null);

      // 60 second resend cooldown
      setResendCooldown(60);

      // Go to OTP step
      setCurrentStep(2);

      // Focus first OTP box
      setTimeout(() => {
        otpRefs.current[0]?.focus?.();
      }, 100);

      Alert.alert(
        'OTP Sent',
        `A 6-digit password reset code has been sent to ${cleanEmail}.`
      );

      return true;

    } catch (error) {
      console.error(
        'Send reset OTP error:',
        error
      );

      Alert.alert(
        'Unable to Send OTP',
        error?.message ||
          'Failed to send password reset OTP.'
      );

      return false;

    } finally {
      setLoading(false);
    }
  };

  // ===================================================
  // OTP INPUT
  // ===================================================

  const handleOtpChange = (
    text,
    index
  ) => {

    // -------------------------------------------------
    // Handle pasted OTP
    // -------------------------------------------------

    if (text.length > 1) {
      const digits =
        text
          .replace(/\D/g, '')
          .slice(0, 6)
          .split('');

      const newOtp = [...otp];

      for (
        let i = 0;
        i < digits.length &&
        index + i < 6;
        i++
      ) {
        newOtp[index + i] =
          digits[i];
      }

      setOtp(newOtp);

      const nextEmptyIndex =
        newOtp.findIndex(
          (digit, i) =>
            i >= index &&
            digit === ''
        );

      if (
        nextEmptyIndex !== -1 &&
        nextEmptyIndex < 6
      ) {
        otpRefs.current[
          nextEmptyIndex
        ]?.focus();

      } else if (
        newOtp.every(
          (digit) => digit !== ''
        )
      ) {
        const completedCode =
          newOtp.join('');

        setTimeout(() => {
          verifyOTP(
            completedCode
          );
        }, 100);
      }

      return;
    }

    // -------------------------------------------------
    // Normal single digit input
    // -------------------------------------------------

    const sanitized =
      text.replace(/\D/g, '');

    const newOtp = [...otp];

    newOtp[index] =
      sanitized;

    setOtp(newOtp);

    // Move to next box
    if (
      sanitized.length === 1 &&
      index < 5
    ) {
      otpRefs.current[
        index + 1
      ]?.focus();
    }

    // Automatically verify when complete
    if (
      index === 5 &&
      sanitized.length === 1 &&
      newOtp.every(
        (digit) => digit !== ''
      )
    ) {
      const completedCode =
        newOtp.join('');

      setTimeout(() => {
        verifyOTP(
          completedCode
        );
      }, 100);
    }
  };

  // ===================================================
  // VERIFY PASSWORD RESET OTP
  //
  // Request:
  //
  // {
  //   email,
  //   code
  // }
  //
  // Response:
  //
  // {
  //   success: true,
  //   reset_token: "..."
  // }
  // ===================================================

  const verifyOTP = async (
    otpOverride
  ) => {

    const enteredOTP =
      otpOverride ??
      otp.join('');

    if (
      enteredOTP.length !== 6
    ) {
      Alert.alert(
        'Invalid OTP',
        'Please enter all 6 digits.'
      );

      return;
    }

    if (
      verifyingRef.current
    ) {
      return;
    }

    verifyingRef.current = true;

    setLoading(true);

    try {
      const cleanEmail =
        email.trim().toLowerCase();

      console.log(
        'Verifying password reset OTP for:',
        cleanEmail
      );

      const response =
        await fetch(
          RESET_VERIFY_URL,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',
            },

            body: JSON.stringify({
              email: cleanEmail,
              code: enteredOTP,
            }),
          }
        );

      const result =
        await response.json();

      console.log(
        'Reset OTP verification response:',
        result
      );

      if (
        !response.ok ||
        !result.success
      ) {
        setOtp([
          '',
          '',
          '',
          '',
          '',
          '',
        ]);

        setResetToken(null);

        setTimeout(() => {
          otpRefs.current[0]?.focus?.();
        }, 100);

        Alert.alert(
          'Invalid OTP',
          result.error ||
            'The verification code is invalid or expired.'
        );

        return;
      }

      // =================================================
      // GET RESET TOKEN
      // =================================================

      const token =
        result.reset_token ||
        result.resetToken ||
        result.token ||
        null;

      console.log(
        'Reset token received:',
        token
          ? 'YES'
          : 'NO'
      );

      if (!token) {
        console.error(
          'OTP verification succeeded but no reset token was returned:',
          result
        );

        Alert.alert(
          'Verification Error',
          'The OTP was verified, but no password reset session was created. Please request a new OTP.'
        );

        return;
      }

      // =================================================
      // SAVE RESET TOKEN
      // =================================================

      setResetToken(token);

      // Keep OTP for current screen/session
      setOtp(
        enteredOTP.split('')
      );

      // Move to new password
      setCurrentStep(3);

      Alert.alert(
        'Email Verified',
        'Your email has been verified. Please create your new password.'
      );

    } catch (error) {
      console.error(
        'Verify reset OTP error:',
        error
      );

      Alert.alert(
        'Verification Failed',
        error?.message ||
          'Failed to verify the reset code.'
      );

    } finally {
      setLoading(false);

      verifyingRef.current =
        false;
    }
  };

  // ===================================================
  // RESEND OTP
  // ===================================================

  const handleResend = async () => {
    if (
      resendCooldown > 0 ||
      loading
    ) {
      return;
    }

    await sendOTP();
  };

  // ===================================================
  // PASSWORD CHANGE
  // ===================================================

  const handlePasswordChange = (
    value
  ) => {
    setNewPassword(value);

    setPasswordStrength(
      validatePassword(value)
    );
  };

  // ===================================================
  // CHANGE PASSWORD
  //
  // Request:
  //
  // {
  //   email,
  //   reset_token,
  //   new_password
  // }
  // ===================================================

  const changePassword = async () => {

    // -------------------------------------------------
    // Validate password
    // -------------------------------------------------

    const passwordCheck =
      validatePassword(
        newPassword
      );

    if (
      !passwordCheck.isValid
    ) {
      Alert.alert(
        'Invalid Password',
        'Password must contain at least 8 characters, one uppercase letter, one lowercase letter, and one number.'
      );

      return;
    }

    // -------------------------------------------------
    // Confirm password
    // -------------------------------------------------

    if (
      newPassword !==
      confirmPassword
    ) {
      Alert.alert(
        'Passwords Do Not Match',
        'Please make sure both passwords are the same.'
      );

      return;
    }

    // -------------------------------------------------
    // RESET TOKEN REQUIRED
    // -------------------------------------------------

    if (!resetToken) {
      Alert.alert(
        'Reset Session Expired',
        'Your password reset session has expired. Please request a new OTP.'
      );

      setCurrentStep(2);

      setOtp([
        '',
        '',
        '',
        '',
        '',
        '',
      ]);

      return;
    }

    setLoading(true);

    try {
      const cleanEmail =
        email.trim().toLowerCase();

      // =================================================
      // EXACT PAYLOAD EXPECTED BY
      // reset-password-update
      // =================================================

      const payload = {
        email: cleanEmail,

        reset_token:
          resetToken,

        new_password:
          newPassword,
      };

      console.log(
        'Changing password for:',
        cleanEmail
      );

      console.log(
        'Reset token available:',
        !!resetToken
      );

      const response =
        await fetch(
          RESET_UPDATE_URL,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',
            },

            body: JSON.stringify(
              payload
            ),
          }
        );

      const result =
        await response.json();

      console.log(
        'Password reset response:',
        result
      );

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.error ||
            'Failed to change password'
        );
      }

      // =================================================
      // PASSWORD SUCCESSFULLY CHANGED
      // =================================================

      setResetToken(null);

      setNewPassword('');

      setConfirmPassword('');

      Alert.alert(
        'Password Changed',
        'Your password has been changed successfully. You can now sign in with your new password.',
        [
          {
            text: 'Sign In',

            onPress: () => {
              if (
                navigation &&
                typeof navigation.replace ===
                  'function'
              ) {
                navigation.replace(
                  'Login',
                  {
                    email:
                      cleanEmail,
                  }
                );
              } else {
                navReplace(
                  'Login',
                  {
                    email:
                      cleanEmail,
                  }
                );
              }
            },
          },
        ]
      );

    } catch (error) {
      console.error(
        'Password change error:',
        error
      );

      Alert.alert(
        'Password Reset Failed',
        error?.message ||
          'Failed to change your password.'
      );

    } finally {
      setLoading(false);
    }
  };

  // ===================================================
  // PASSWORD STRENGTH TEXT
  // ===================================================

  const getStrengthText = () => {
    if (!passwordStrength) {
      return '';
    }

    switch (
      passwordStrength.strength
    ) {
      case 1:
        return 'Weak';

      case 2:
        return 'Fair';

      case 3:
        return 'Good';

      case 4:
        return 'Strong';

      default:
        return '';
    }
  };

  // ===================================================
  // PASSWORD STRENGTH STYLE
  // ===================================================

  const getStrengthStyle = () => {
    if (!passwordStrength) {
      return null;
    }

    if (
      passwordStrength.strength === 1
    ) {
      return styles.strengthWeak;
    }

    if (
      passwordStrength.strength === 2
    ) {
      return styles.strengthFair;
    }

    if (
      passwordStrength.strength === 3
    ) {
      return styles.strengthGood;
    }

    if (
      passwordStrength.strength === 4
    ) {
      return styles.strengthStrong;
    }

    return null;
  };

  // ===================================================
  // RENDER
  // ===================================================

  return (
    <KeyboardAvoidingView
      behavior={
        Platform.OS === 'ios'
          ? 'padding'
          : 'height'
      }
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={
          styles.scrollContainer
        }
        showsVerticalScrollIndicator={
          false
        }
      >

        {/* LOGO */}
        <View
          style={
            styles.logoContainer
          }
        >
          <Image
            source={require(
              '../assets/logo.jpg'
            )}
            style={
              styles.logoImage
            }
            resizeMode="contain"
          />
        </View>

        {/* TITLE */}
        <Text
          style={styles.title}
        >
          Reset Password
        </Text>

        {/* SUBTITLE */}
        <Text
          style={styles.subtitle}
        >
          {currentStep === 1 &&
            'Enter your email to receive OTP'}

          {currentStep === 2 &&
            'Enter the 6-digit verification code'}

          {currentStep === 3 &&
            'Create your new password'}
        </Text>

        {/* STEPS */}
        <View
          style={
            styles.stepLabelRow
          }
        >
          <Text
            style={[
              styles.stepLabel,
              currentStep === 1 &&
                styles.stepLabelActive,
            ]}
          >
            1. Email
          </Text>

          <Text
            style={[
              styles.stepLabel,
              currentStep === 2 &&
                styles.stepLabelActive,
            ]}
          >
            2. Verify
          </Text>

          <Text
            style={[
              styles.stepLabel,
              currentStep === 3 &&
                styles.stepLabelActive,
            ]}
          >
            3. Password
          </Text>
        </View>

        {/* =================================================
            STEP 1 — EMAIL
        ================================================= */}

        {currentStep === 1 && (
          <View
            style={
              styles.inputContainer
            }
          >
            <TextInput
              style={styles.input}
              placeholder="Email Address"
              placeholderTextColor="#9CA3AF"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={setEmail}
              editable={!loading}
            />

            <TouchableOpacity
              style={[
                styles.actionButton,
                loading &&
                  styles.disabledButton,
              ]}
              onPress={sendOTP}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator
                  color="#fff"
                  size="small"
                />
              ) : (
                <Text
                  style={
                    styles.actionText
                  }
                >
                  Send OTP
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* =================================================
            STEP 2 — OTP
        ================================================= */}

        {currentStep === 2 && (
          <View
            style={
              styles.inputContainer
            }
          >
            <Text
              style={styles.infoText}
            >
              Code sent to:
              {'\n'}
              {email}
            </Text>

            {/* OTP BOXES */}

            <View
              style={
                styles.otpContainer
              }
            >
              {otp.map(
                (digit, index) => (
                  <TextInput
                    key={index}
                    ref={(ref) =>
                      (otpRefs.current[
                        index
                      ] = ref)
                    }
                    style={
                      styles.otpInput
                    }
                    maxLength={1}
                    keyboardType="numeric"
                    value={digit}
                    editable={!loading}
                    onChangeText={(
                      text
                    ) =>
                      handleOtpChange(
                        text,
                        index
                      )
                    }
                    onKeyPress={({
                      nativeEvent,
                    }) => {
                      if (
                        nativeEvent.key ===
                          'Backspace' &&
                        digit === '' &&
                        index > 0
                      ) {
                        otpRefs.current[
                          index - 1
                        ]?.focus();
                      }
                    }}
                  />
                )
              )}
            </View>

            {/* VERIFY */}

            <TouchableOpacity
              style={[
                styles.actionButton,
                loading &&
                  styles.disabledButton,
              ]}
              onPress={() =>
                verifyOTP()
              }
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator
                  color="#fff"
                  size="small"
                />
              ) : (
                <Text
                  style={
                    styles.actionText
                  }
                >
                  Verify OTP
                </Text>
              )}
            </TouchableOpacity>

            {/* RESEND */}

            <TouchableOpacity
              style={
                styles.linkButton
              }
              onPress={
                handleResend
              }
              disabled={
                resendCooldown > 0 ||
                loading
              }
            >
              <Text
                style={[
                  styles.linkText,
                  resendCooldown >
                    0 &&
                    styles.linkDisabled,
                ]}
              >
                {resendCooldown >
                0
                  ? `Resend OTP in ${resendCooldown}s`
                  : 'Resend OTP'}
              </Text>
            </TouchableOpacity>

            {/* CHANGE EMAIL */}

            <TouchableOpacity
              style={
                styles.linkButton
              }
              onPress={() => {
                setCurrentStep(1);

                setOtp([
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                ]);

                setResetToken(
                  null
                );
              }}
            >
              <Text
                style={
                  styles.linkText
                }
              >
                Change email address
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* =================================================
            STEP 3 — NEW PASSWORD
        ================================================= */}

        {currentStep === 3 && (
          <View
            style={
              styles.inputContainer
            }
          >

            {/* NEW PASSWORD */}

            <View
              style={
                styles.passwordWrapper
              }
            >
              <TextInput
                style={
                  styles.passwordInput
                }
                placeholder="New Password"
                placeholderTextColor="#9CA3AF"
                secureTextEntry={
                  !showPassword
                }
                value={
                  newPassword
                }
                onChangeText={
                  handlePasswordChange
                }
                editable={!loading}
              />

              <TouchableOpacity
                style={
                  styles.toggleButton
                }
                onPress={() =>
                  setShowPassword(
                    !showPassword
                  )
                }
              >
                <Text
                  style={
                    styles.toggleText
                  }
                >
                  {showPassword
                    ? 'Hide'
                    : 'Show'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* PASSWORD STRENGTH */}

            {passwordStrength && (
              <View
                style={
                  styles.strengthContainer
                }
              >
                <View
                  style={
                    styles.strengthTrack
                  }
                >
                  <View
                    style={[
                      styles.strengthFill,
                      getStrengthStyle(),
                    ]}
                  />
                </View>

                <Text
                  style={
                    styles.strengthText
                  }
                >
                  {getStrengthText()}
                </Text>
              </View>
            )}

            <Text
              style={
                styles.hintText
              }
            >
              Must contain at least 8
              characters, uppercase,
              lowercase and a number.
            </Text>

            {/* CONFIRM PASSWORD */}

            <View
              style={
                styles.passwordWrapper
              }
            >
              <TextInput
                style={
                  styles.passwordInput
                }
                placeholder="Confirm New Password"
                placeholderTextColor="#9CA3AF"
                secureTextEntry={
                  !showConfirmPassword
                }
                value={
                  confirmPassword
                }
                onChangeText={
                  setConfirmPassword
                }
                editable={!loading}
              />

              <TouchableOpacity
                style={
                  styles.toggleButton
                }
                onPress={() =>
                  setShowConfirmPassword(
                    !showConfirmPassword
                  )
                }
              >
                <Text
                  style={
                    styles.toggleText
                  }
                >
                  {showConfirmPassword
                    ? 'Hide'
                    : 'Show'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* CHANGE PASSWORD */}

            <TouchableOpacity
              style={[
                styles.actionButton,
                loading &&
                  styles.disabledButton,
              ]}
              onPress={
                changePassword
              }
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator
                  color="#fff"
                  size="small"
                />
              ) : (
                <Text
                  style={
                    styles.actionText
                  }
                >
                  Change Password
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* BACK TO LOGIN */}

        <TouchableOpacity
          onPress={() => {
            if (
              navigation &&
              typeof navigation.navigate ===
                'function'
            ) {
              navigation.navigate(
                'Login',
                { email }
              );
            } else {
              navNavigate(
                'Login',
                { email }
              );
            }
          }}
          activeOpacity={0.7}
          style={
            styles.backButton
          }
        >
          <Text
            style={
              styles.backText
            }
          >
            ← Back to Sign in
          </Text>
        </TouchableOpacity>

      </ScrollView>
    </KeyboardAvoidingView>
  );
};

// =====================================================
// STYLES
// =====================================================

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
    marginBottom: 20,
  },

  stepLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 22,
    paddingHorizontal: 4,
  },

  stepLabel: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '600',
  },

  stepLabelActive: {
    color: '#FF1493',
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

  infoText: {
    color: '#374151',
    fontSize: 14,
    marginBottom: 14,
    textAlign: 'center',
    fontWeight: '500',
    lineHeight: 22,
  },

  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 18,
  },

  otpInput: {
    width: 46,
    height: 54,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '700',
    color: '#1F2937',
    backgroundColor: '#F9FAFB',
  },

  passwordWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    marginBottom: 10,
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

  hintText: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 14,
    marginTop: 2,
    lineHeight: 18,
  },

  strengthContainer: {
    marginBottom: 8,
  },

  strengthTrack: {
    height: 6,
    backgroundColor: '#E5E7EB',
    borderRadius: 99,
    overflow: 'hidden',
  },

  strengthFill: {
    height: 6,
    width: '25%',
    borderRadius: 99,
  },

  strengthWeak: {
    width: '25%',
    backgroundColor: '#ef4444',
  },

  strengthFair: {
    width: '50%',
    backgroundColor: '#f59e0b',
  },

  strengthGood: {
    width: '75%',
    backgroundColor: '#10b981',
  },

  strengthStrong: {
    width: '100%',
    backgroundColor: '#059669',
  },

  strengthText: {
    marginTop: 5,
    color: '#6B7280',
    fontSize: 12,
    fontWeight: '600',
  },

  actionButton: {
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
    marginTop: 2,
  },

  disabledButton: {
    opacity: 0.7,
  },

  actionText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 16,
  },

  linkButton: {
    marginTop: 14,
    alignItems: 'center',
  },

  linkText: {
    color: '#FF1493',
    fontWeight: '600',
    fontSize: 14,
  },
  linkDisabled: {
    color: '#9CA3AF',
  },

  backButton: {
    marginTop: 10,
    paddingVertical: 8,
  },
  backText: {
    textAlign: 'center',
    color: '#6B7280',
    fontSize: 15,
    fontWeight: '600',
  },
});

export default ResetPasswordScreen;