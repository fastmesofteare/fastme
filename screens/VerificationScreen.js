import React, { useState, useEffect } from "react";

import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  Alert,
  ScrollView,
} from "react-native";

import { Ionicons } from "@expo/vector-icons";
import PayWithFlutterwave from "flutterwave-react-native";
import { supabase } from "../confi/supabase";
import { useTheme } from "../context/ThemeContext";

export default function VerificationScreen({ navigation }) {
  const { colors } = useTheme();

  const [selectedPlan, setSelectedPlan] = useState("monthly");
  const [loading, setLoading] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(true);
  const [paymentData, setPaymentData] = useState(null);
  const [isVerified, setIsVerified] = useState(false);

  /**
   * Load the real verification status from Supabase.
   *
   * Supabase is the source of truth.
   */
  const loadVerificationStatus = async () => {
    try {
      setCheckingVerification(true);

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        console.warn("Unable to get current user:", userError);
        setIsVerified(false);
        return;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select("is_verified")
        .eq("id", user.id)
        .single();

      if (error) {
        console.error(
          "Error loading verification status:",
          error
        );
        return;
      }

      setIsVerified(data?.is_verified === true);
    } catch (error) {
      console.error(
        "loadVerificationStatus error:",
        error
      );
    } finally {
      setCheckingVerification(false);
    }
  };

  /**
   * Load verification status whenever this screen opens.
   */
  useEffect(() => {
    loadVerificationStatus();
  }, []);

  /**
   * Flutterwave payment result.
   */
  const handleRedirect = async (response) => {
    setPaymentData(null);

    if (
      response?.status === "successful" ||
      response?.status === "completed"
    ) {
      try {
        setLoading(true);

        /**
         * Get authenticated user.
         */
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          throw new Error(
            "Unable to get user information."
          );
        }

        /**
         * IMPORTANT:
         * The Edge Function must verify the Flutterwave transaction
         * and update profiles.is_verified = true.
         */
        const {
          data: verifyData,
          error: verifyError,
        } = await supabase.functions.invoke(
          "verify-verification-payment",
          {
            body: {
              transaction_id: response.transaction_id,
              tx_ref: response.tx_ref,
              plan: selectedPlan,
            },
          }
        );

        if (
          verifyError ||
          !verifyData?.success
        ) {
          throw new Error(
            verifyError?.message ||
              verifyData?.error ||
              "Verification failed"
          );
        }

        /**
         * Do NOT blindly trust the payment response.
         *
         * Ask Supabase for the actual verification status after
         * the Edge Function finishes.
         */
        const {
          data: profileData,
          error: profileError,
        } = await supabase
          .from("profiles")
          .select("is_verified")
          .eq("id", user.id)
          .single();

        if (profileError) {
          throw new Error(
            profileError.message ||
              "Payment was verified, but verification status could not be confirmed."
          );
        }

        /**
         * Only show Verified if Supabase says the user is verified.
         */
        if (profileData?.is_verified !== true) {
          throw new Error(
            "Payment was received, but your verification badge has not been activated yet. Please refresh and try again."
          );
        }

        /**
         * Update local screen immediately.
         */
        setIsVerified(true);
        setLoading(false);

        Alert.alert(
          "Verification Successful",
          "Your Fastme verification badge has been activated.",
          [
            {
              text: "OK",
              onPress: () => {
                setTimeout(() => {
                  navigation.goBack();
                }, 300);
              },
            },
          ]
        );
      } catch (err) {
        console.error(
          "Verification error:",
          err
        );

        setLoading(false);

        Alert.alert(
          "Verification Error",
          err?.message ||
            "Failed to confirm your payment."
        );
      }
    } else {
      setLoading(false);

      Alert.alert(
        "Payment Cancelled",
        "Payment was not completed. Please try again."
      );
    }
  };

  /**
   * Start verification payment.
   */
  const handleSubscribe = async () => {
    if (loading || checkingVerification) return;

    /**
     * Never allow payment if already verified.
     */
    if (isVerified) {
      Alert.alert(
        "Already Verified",
        "Your Fastme account is already verified."
      );
      return;
    }

    try {
      setLoading(true);

      /**
       * Check current session.
       */
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session) {
        Alert.alert(
          "Login Required",
          "Please log in before subscribing."
        );

        setLoading(false);
        return;
      }

      /**
       * Create Flutterwave payment.
       */
      const {
        data,
        error,
      } = await supabase.functions.invoke(
        "create-verification-payment",
        {
          body: {
            plan: selectedPlan,
          },
        }
      );

      if (
        error ||
        !data?.success ||
        !data?.tx_ref ||
        !data?.public_key
      ) {
        throw new Error(
          error?.message ||
            data?.error ||
            "Invalid payment configuration."
        );
      }

      /**
       * Payment data is now ready for Flutterwave.
       */
      setPaymentData(data);
      setLoading(false);
    } catch (error) {
      console.error(
        "Payment creation error:",
        error
      );

      Alert.alert(
        "Payment Error",
        error?.message ||
          "Unable to start payment."
      );

      setLoading(false);
    }
  };

  /**
   * Still checking Supabase.
   */
  if (checkingVerification) {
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
        <View style={styles.loadingContainer}>
          <ActivityIndicator
            size="large"
            color={colors.primary}
          />

          <Text
            style={[
              styles.loadingText,
              {
                color:
                  colors.textSecondary,
              },
            ]}
          >
            Checking verification status...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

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
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={
          styles.scrollContent
        }
      >
        <View
          style={[
            styles.content,
            {
              paddingHorizontal: 20,
              paddingBottom: 40,
            },
          ]}
        >
          {/* ================================
              BACK BUTTON
          ================================= */}

          <TouchableOpacity
            style={[
              styles.backButton,
              {
                backgroundColor:
                  colors.surfaceSecondary,
              },
            ]}
            onPress={() =>
              navigation?.goBack()
            }
            disabled={loading}
          >
            <Ionicons
              name="arrow-back"
              size={24}
              color={colors.textPrimary}
            />
          </TouchableOpacity>

          {/* ================================
              VERIFICATION ICON
          ================================= */}

          <View
            style={[
              styles.badgeCircle,
              {
                backgroundColor:
                  colors.primary,
              },
            ]}
          >
            <Ionicons
              name="checkmark"
              size={42}
              color="#fff"
            />
          </View>

          {/* ================================
              TITLE
          ================================= */}

          <Text
            style={[
              styles.title,
              {
                color:
                  colors.textPrimary,
              },
            ]}
          >
            {isVerified
              ? "Verified Account"
              : "Get Verified"}
          </Text>

          {/* ================================
              SUBTITLE
          ================================= */}

          <Text
            style={[
              styles.subtitle,
              {
                color:
                  colors.textSecondary,
              },
            ]}
          >
            {isVerified
              ? "Your Fastme account is verified and has the verified badge."
              : "Get the verified badge and show people that your Fastme account is authentic."}
          </Text>

          {/* ================================
              BENEFITS
          ================================= */}

          <View style={styles.benefits}>
            <Benefit
              icon="checkmark-circle"
              text="Verified badge on your profile"
              colors={colors}
            />

            <Benefit
              icon="shield-checkmark"
              text="Build trust with other users"
              colors={colors}
            />

            <Benefit
              icon="star"
              text="Stand out on Fastme"
              colors={colors}
            />
          </View>

          {/* =====================================================
              NEW UI ONLY — PREMIUM PHONE NUMBER BENEFIT
              No function connected yet.
          ====================================================== */}

          <View
            style={[
              styles.infoCard,
              {
                backgroundColor:
                  colors.surfaceSecondary,
                borderColor:
                  colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.infoIcon,
                {
                  backgroundColor:
                    colors.primaryLight,
                },
              ]}
            >
              <Ionicons
                name="call"
                size={20}
                color={colors.primary}
              />
            </View>

            <View
              style={styles.infoContent}
            >
              <Text
                style={[
                  styles.infoTitle,
                  {
                    color:
                      colors.textPrimary,
                  },
                ]}
              >
                Premium Provider Contact
              </Text>

              <Text
                style={[
                  styles.infoDescription,
                  {
                    color:
                      colors.textSecondary,
                  },
                ]}
              >
                Premium members can view
                provider phone numbers
                directly and contact
                providers without restrictions.
              </Text>
            </View>
          </View>

          {/* =====================================================
              NEW UI ONLY — ALL STATES POST BENEFIT
              No function connected yet.
          ====================================================== */}

          <View
            style={[
              styles.infoCard,
              {
                backgroundColor:
                  colors.surfaceSecondary,
                borderColor:
                  colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.infoIcon,
                {
                  backgroundColor:
                    colors.primaryLight,
                },
              ]}
            >
              <Ionicons
                name="globe-outline"
                size={20}
                color={colors.primary}
              />
            </View>

            <View
              style={styles.infoContent}
            >
              <Text
                style={[
                  styles.infoTitle,
                  {
                    color:
                      colors.textPrimary,
                  },
                ]}
              >
                Reach Across All States
              </Text>

              <Text
                style={[
                  styles.infoDescription,
                  {
                    color:
                      colors.textSecondary,
                  },
                ]}
              >
                Your posts can reach users
                and providers across all
                states in Nigeria.
              </Text>
            </View>
          </View>

          {/* ================================
              PLAN SECTION
          ================================= */}

          {!isVerified && (
            <>
              <Text
                style={[
                  styles.sectionTitle,
                  {
                    color:
                      colors.textPrimary,
                  },
                ]}
              >
                Choose your plan
              </Text>

              {/* Monthly Plan */}

              <PlanCard
                selected={
                  selectedPlan ===
                  "monthly"
                }
                onPress={() =>
                  setSelectedPlan(
                    "monthly"
                  )
                }
                title="Monthly"
                price="₦3,000"
                period="/month"
                description="Billed monthly"
                colors={colors}
              />

              {/* Yearly Plan */}

              <PlanCard
                selected={
                  selectedPlan ===
                  "yearly"
                }
                onPress={() =>
                  setSelectedPlan(
                    "yearly"
                  )
                }
                title="Yearly"
                price="₦25,000"
                period="/year"
                description="Billed yearly"
                recommended
                colors={colors}
              />
            </>
          )}

          {/* =====================================================
              VERIFIED STATE
          ===================================================== */}

          {isVerified ? (
            <View
              style={[
                styles.continueButton,
                styles.verifiedButton,
                {
                  backgroundColor:
                    colors.surfaceSecondary,
                  borderColor:
                    colors.success,
                  borderWidth: 1,
                },
              ]}
            >
              <Ionicons
                name="checkmark-circle"
                size={24}
                color={colors.success}
              />

              <Text
                style={[
                  styles.continueText,
                  styles.verifiedText,
                  {
                    color:
                      colors.success,
                  },
                ]}
              >
                Verified
              </Text>
            </View>
          ) : paymentData ? (
            /* =====================================================
               FLUTTERWAVE PAYMENT BUTTON
            ====================================================== */

            <PayWithFlutterwave
              onRedirect={handleRedirect}
              options={{
                tx_ref:
                  paymentData.tx_ref,
                authorization:
                  paymentData.public_key,
                amount:
                  paymentData.amount,
                currency:
                  paymentData.currency,
                payment_options:
                  "card,ussd,banktransfer",

                customer: {
                  email:
                    paymentData
                      .customer?.email,
                  name:
                    paymentData
                      .customer?.name,
                },

                customizations: {
                  title:
                    "Fastme Verification",
                  description:
                    selectedPlan ===
                    "monthly"
                      ? "Fastme Monthly Verification"
                      : "Fastme Yearly Verification",
                },
              }}
              customButton={(props) => (
                <TouchableOpacity
                  style={[
                    styles.continueButton,
                    {
                      backgroundColor:
                        colors.primary,
                    },
                  ]}
                  onPress={
                    props.onPress
                  }
                  activeOpacity={0.85}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator
                      color="#fff"
                    />
                  ) : (
                    <Text
                      style={
                        styles.continueText
                      }
                    >
                      Open Payment Window
                    </Text>
                  )}
                </TouchableOpacity>
              )}
            />
          ) : (
            /* =====================================================
               GET VERIFIED BUTTON
            ====================================================== */

            <TouchableOpacity
              style={[
                styles.continueButton,
                {
                  backgroundColor:
                    colors.primary,
                },
                loading &&
                  styles.disabledButton,
              ]}
              onPress={
                handleSubscribe
              }
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator
                  color="#fff"
                />
              ) : (
                <>
                  <Ionicons
                    name="shield-checkmark"
                    size={20}
                    color="#fff"
                  />

                  <Text
                    style={[
                      styles.continueText,
                      {
                        marginLeft: 8,
                      },
                    ]}
                  >
                    Subscribe & Get
                    Verified
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* ================================
              TERMS
          ================================= */}

          <Text
            style={[
              styles.terms,
              {
                color:
                  colors.textMuted,
              },
            ]}
          >
            {isVerified
              ? "Your Fastme verification is currently active."
              : "Your payment is securely processed by Flutterwave. Your verification becomes active after the payment is successfully verified."}
          </Text>

          {/* ================================
              SECURE PAYMENT
          ================================= */}

          {!isVerified && (
            <View
              style={styles.securePayment}
            >
              <Ionicons
                name="lock-closed"
                size={15}
                color={colors.textMuted}
              />

              <Text
                style={[
                  styles.secureText,
                  {
                    color:
                      colors.textMuted,
                  },
                ]}
              >
                Secure payment powered by
                Flutterwave
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Benefit Component
 */
function Benefit({
  icon,
  text,
  colors,
}) {
  return (
    <View style={styles.benefitRow}>
      <Ionicons
        name={icon}
        size={22}
        color={colors.primary}
      />

      <Text
        style={[
          styles.benefitText,
          {
            color:
              colors.textPrimary,
          },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

/**
 * Plan Card
 */
function PlanCard({
  selected,
  onPress,
  title,
  price,
  period,
  description,
  recommended,
  colors,
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      style={[
        styles.planCard,
        {
          borderColor: selected
            ? colors.primary
            : colors.border,

          backgroundColor: selected
            ? colors.primaryLight
            : colors.surface,
        },
      ]}
    >
      {/* Radio */}

      <View
        style={[
          styles.radio,
          {
            borderColor: selected
              ? colors.primary
              : colors.border,
          },
        ]}
      >
        {selected && (
          <View
            style={[
              styles.radioInner,
              {
                backgroundColor:
                  colors.primary,
              },
            ]}
          />
        )}
      </View>

      {/* Plan Information */}

      <View style={styles.planInfo}>
        <View
          style={styles.planTitleRow}
        >
          <Text
            style={[
              styles.planTitle,
              {
                color:
                  colors.textPrimary,
              },
            ]}
          >
            {title}
          </Text>

          {recommended && (
            <View
              style={[
                styles.recommended,
                {
                  backgroundColor:
                    colors.primary,
                },
              ]}
            >
              <Text
                style={
                  styles.recommendedText
                }
              >
                BEST VALUE
              </Text>
            </View>
          )}
        </View>

        <Text
          style={[
            styles.planDescription,
            {
              color:
                colors.textSecondary,
            },
          ]}
        >
          {description}
        </Text>
      </View>

      {/* Price */}

      <View
        style={styles.priceContainer}
      >
        <Text
          style={[
            styles.price,
            {
              color:
                colors.textPrimary,
            },
          ]}
        >
          {price}
        </Text>

        <Text
          style={[
            styles.period,
            {
              color:
                colors.textSecondary,
            },
          ]}
        >
          {period}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  scrollContent: {
    flexGrow: 1,
  },

  content: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },

  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },

  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },

  badgeCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginTop: 20,
    marginBottom: 18,
  },

  title: {
    fontSize: 30,
    fontWeight: "800",
    textAlign: "center",
  },

  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    marginTop: 10,
    paddingHorizontal: 20,
  },

  benefits: {
    marginTop: 28,
    marginBottom: 20,
  },

  benefitRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 15,
  },

  benefitText: {
    marginLeft: 12,
    fontSize: 15,
    fontWeight: "500",
  },

  /* =========================================
     NEW INFORMATION CARDS
  ========================================== */

  infoCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    marginBottom: 12,
  },

  infoIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },

  infoContent: {
    flex: 1,
  },

  infoTitle: {
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 5,
  },

  infoDescription: {
    fontSize: 13,
    lineHeight: 19,
  },

  /* =========================================
     PLAN SECTION
  ========================================== */

  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    marginTop: 8,
    marginBottom: 12,
  },

  planCard: {
    minHeight: 90,
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },

  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 13,
  },

  radioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },

  planInfo: {
    flex: 1,
  },

  planTitleRow: {
    flexDirection: "row",
    alignItems: "center",
  },

  planTitle: {
    fontSize: 17,
    fontWeight: "700",
  },

  recommended: {
    marginLeft: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },

  recommendedText: {
    color: "#fff",
    fontSize: 9,
    fontWeight: "800",
  },

  planDescription: {
    fontSize: 13,
    marginTop: 5,
  },

  priceContainer: {
    alignItems: "flex-end",
  },

  price: {
    fontSize: 20,
    fontWeight: "800",
  },

  period: {
    fontSize: 12,
  },

  /* =========================================
     BUTTONS
  ========================================== */

  continueButton: {
    minHeight: 54,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
    flexDirection: "row",
    paddingHorizontal: 16,
  },

  disabledButton: {
    opacity: 0.7,
  },

  continueText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "800",
  },

  verifiedButton: {
    flexDirection: "row",
  },

  verifiedText: {
    marginLeft: 8,
  },

  /* =========================================
     TERMS
  ========================================== */

  terms: {
    textAlign: "center",
    fontSize: 11,
    lineHeight: 17,
    marginTop: 14,
    paddingHorizontal: 10,
  },

  /* =========================================
     SECURE PAYMENT
  ========================================== */

  securePayment: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
  },

  secureText: {
    marginLeft: 6,
    fontSize: 12,
  },
});