// components/FastmeAIChatModal.js
import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  Image,
  Alert,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { sendFastmeAiMessage } from "../services/fastmeAi";
import { useTheme } from "../context/ThemeContext";

const extractTradeProfession = (rawText) => {
  if (!rawText || typeof rawText !== "string") return null;

  const match = rawText.match(/\[\[TRADE:\s*([^\]]+)\]\]/i);
  if (match && match[1]) {
    return match[1].trim();
  }

  const lower = rawText.toLowerCase();
  if (lower.includes("electrician") || lower.includes("electrical") || lower.includes("wiring")) return "Electrician";
  if (lower.includes("plumber") || lower.includes("pipe") || lower.includes("leak") || lower.includes("tap")) return "Plumber";
  if (lower.includes("ac technician") || lower.includes("air conditioner")) return "AC Technician";
  if (lower.includes("carpenter") || lower.includes("furniture") || lower.includes("wood")) return "Carpenter";
  if (lower.includes("painter") || lower.includes("painting")) return "Painter";
  if (lower.includes("cleaner") || lower.includes("cleaning")) return "Cleaner";
  if (lower.includes("mechanic") || lower.includes("engine") || lower.includes("car")) return "Mechanic";
  if (lower.includes("welder") || lower.includes("iron")) return "Welder";
  if (lower.includes("nurse") || lower.includes("health") || lower.includes("caregiver")) return "Nurse";

  return "Technician";
};

/**
 * Parses markdown **bold** text and dash bullets into native React Native Text components with real bolding.
 */
const renderFormattedText = (rawText, baseStyle, boldStyle) => {
  if (!rawText || typeof rawText !== "string") return null;

  // 1. Convert leading markdown list dashes or stars into clean bullet points, strip header hashes
  const cleanedText = rawText
    .replace(/^[\s]*[-*]\s+/gm, "• ")
    .replace(/^#{1,6}\s+/gm, "");

  // 2. Split string using ** as the delimiter
  const segments = cleanedText.split(/(\*\*.*?\*\*)/g);

  return (
    <Text style={baseStyle}>
      {segments.map((segment, index) => {
        if (segment.startsWith("**") && segment.endsWith("**")) {
          const boldContent = segment.slice(2, -2);
          return (
            <Text key={index} style={[baseStyle, boldStyle]}>
              {boldContent}
            </Text>
          );
        }
        return segment;
      })}
    </Text>
  );
};

export default function FastmeAIChatModal({
  visible,
  onClose,
  availableProviders = [],
  onSelectProvider,
  onSearchTrade,
  navigation,
}) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();

  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hello! I'm Fastme AI 🤖. Take or choose a photo of what needs fixing, or describe what's wrong here!",
    },
  ]);

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [selectedImage, setSelectedImage] = useState(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);

  // Message Action Menu & Toast
  const [activeActionItem, setActiveActionItem] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  const flatListRef = useRef(null);

  useEffect(() => {
    if (messages.length > 0) {
      const timer = setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [messages.length]);

  const showToast = (text) => {
    setToastMessage(text);
    setTimeout(() => {
      setToastMessage(null);
    }, 2000);
  };

  const processImageSafely = async (rawUri) => {
    if (!rawUri) return;
    setProcessingImage(true);
    try {
      const manipResult = await manipulateAsync(
        rawUri,
        [{ resize: { width: 640 } }],
        {
          compress: 0.5,
          format: SaveFormat.JPEG,
          base64: true,
        }
      );

      if (!manipResult?.base64) {
        throw new Error("Base64 string was not generated.");
      }

      setSelectedImage({
        uri: manipResult.uri,
        base64: manipResult.base64,
        mimeType: "image/jpeg",
      });
    } catch (err) {
      console.error("processImageSafely error:", err);
      Alert.alert("Image Error", "Could not prepare photo. Please try again.");
    } finally {
      setProcessingImage(false);
    }
  };

  const handleTakePhoto = async () => {
    setShowAttachMenu(false);
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission Denied", "Camera permission is required to photograph items.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.7,
        base64: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        await processImageSafely(result.assets[0].uri);
      }
    } catch (err) {
      console.error("handleTakePhoto error:", err);
    }
  };

  const handlePickImage = async () => {
    setShowAttachMenu(false);
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission Denied", "Photo library access is required.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.7,
        base64: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        await processImageSafely(result.assets[0].uri);
      }
    } catch (err) {
      console.error("handlePickImage error:", err);
    }
  };

  const handleOpenActionMenu = (item) => {
    Keyboard.dismiss();
    setActiveActionItem(item);
  };

  const handleCopyMessage = async () => {
    if (activeActionItem?.content) {
      const plainText = (activeActionItem.content || "")
        .replace(/\*\*(.*?)\*\*/g, "$1")
        .replace(/^[\s]*[-*]\s+/gm, "• ");
      await Clipboard.setStringAsync(plainText);
      setActiveActionItem(null);
      showToast("Copied to clipboard");
    }
  };

  const handleDeleteMessage = () => {
    if (!activeActionItem) return;
    const targetId = activeActionItem.id;
    setActiveActionItem(null);
    setMessages((prev) => prev.filter((m) => m.id !== targetId));
    showToast("Message deleted");
  };

  // Triggers navigation back to home.js and broadcasts the request immediately
  const handleNavigateHomeAndSearch = (trade, description) => {
    if (typeof onClose === "function") {
      onClose();
    }

    if (typeof onSearchTrade === "function") {
      onSearchTrade({ profession: trade, description });
      return;
    }

    if (navigation?.navigate) {
      navigation.navigate("Home", {
        autoBroadcastTrade: trade,
        description: description,
      });
    }
  };

  const handleSend = async (customText = null) => {
    const userText = typeof customText === "string" ? customText.trim() : input.trim();
    if ((!userText && !selectedImage) || loading || processingImage) return;

    const currentImg = selectedImage;
    setInput("");
    setSelectedImage(null);

    const userMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: userText || "Please inspect this photo and identify what is faulty.",
      imageUri: currentImg ? currentImg.uri : null,
    };

    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);

    try {
      const conversationPayload = (messages || []).map((m) => ({
        role: m?.role || "user",
        content: m?.content || "",
      }));

      // Map current online providers to send to the AI
      const providersSummary = (availableProviders || []).map((p) => ({
        full_name: p.full_name,
        profession: p.profession,
        jobs_completed: p.jobs_completed || 0,
        rating_avg: p.rating_avg || p.rating || 0,
      }));

      const reply = await sendFastmeAiMessage({
        message: userText,
        conversation: conversationPayload,
        imageData: currentImg ? currentImg.base64 : null,
        imageMimeType: currentImg ? currentImg.mimeType : "image/jpeg",
        activeProviders: providersSummary,
      });

      const replyStr = typeof reply === "string" ? reply : String(reply || "");
      const detectedTrade = extractTradeProfession(replyStr);
      const cleanedReply = replyStr.replace(/\[\[TRADE:\s*[^\]]+\]\]/gi, "").trim();

      const assistantMessage = {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: cleanedReply || "I have analyzed your fault request.",
        suggestedTrade: detectedTrade,
        userIssuePrompt: userText || "Fault diagnosed via Fastme AI",
        promptDecision: Boolean(detectedTrade),
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      console.error("Fastme AI error:", error);
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: "Sorry, I couldn't reach the server. Please check your connection and try again.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Immediate dispatch when the user confirms the identified trade
  const handleUserConfirmedTrade = (trade, originalIssue) => {
    handleNavigateHomeAndSearch(trade, originalIssue);
  };

  const handleUserDeclinedTrade = () => {
    const userMsg = {
      id: `user-${Date.now()}`,
      role: "user",
      content: "No, I don't need it for now.",
    };

    const aiMsg = {
      id: `assistant-${Date.now() + 1}`,
      role: "assistant",
      content: "No problem! Let me know whenever you need assistance with anything else.",
    };

    setMessages((prev) => [...prev, userMsg, aiMsg]);
  };

  const renderMessage = ({ item }) => {
    if (!item) return null;
    const isUser = item.role === "user";

    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.userRow : styles.assistantRow,
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.88}
          onLongPress={() => handleOpenActionMenu(item)}
          delayLongPress={300}
          style={[
            styles.messageBubble,
            isUser
              ? { backgroundColor: colors?.primary || "#EB4FA3" }
              : { backgroundColor: isDark ? "#292929" : "#F1F1F1" },
          ]}
        >
          {Boolean(item.imageUri) && (
            <Image
              source={{ uri: item.imageUri }}
              style={styles.chatBubbleImage}
              resizeMode="cover"
            />
          )}

          {/* Formatted Text rendering bold tags cleanly */}
          {renderFormattedText(
            item.content || "",
            [
              styles.messageText,
              { color: isUser ? "#FFFFFF" : isDark ? "#FFFFFF" : "#222222" },
            ],
            {
              fontWeight: "800",
              color: isUser ? "#FFFFFF" : isDark ? "#FFFFFF" : "#111111",
            }
          )}

          {/* Quick Confirmation Options */}
          {!isUser && item.promptDecision && item.suggestedTrade && !item.readyToConnect && (
            <View style={styles.decisionBlock}>
              <TouchableOpacity
                style={[styles.decisionBtnYes, { backgroundColor: colors?.primary || "#EB4FA3" }]}
                activeOpacity={0.8}
                onPress={() => handleUserConfirmedTrade(item.suggestedTrade, item.userIssuePrompt)}
              >
                <Ionicons name="checkmark-circle-outline" size={17} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={styles.decisionBtnText}>
                  Yes, I need {item.suggestedTrade === "Electrician" ? "an" : "a"} {item.suggestedTrade}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.decisionBtnNo, { borderColor: isDark ? "#555" : "#CCC" }]}
                activeOpacity={0.8}
                onPress={handleUserDeclinedTrade}
              >
                <Ionicons name="close-circle-outline" size={17} color={isDark ? "#AAA" : "#666"} style={{ marginRight: 6 }} />
                <Text style={[styles.decisionBtnNoText, { color: isDark ? "#AAA" : "#666" }]}>
                  No, I don't need it for now
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Active Providers Mini List (Shows all matching users in custom order) */}
          {!isUser && item.readyToConnect && (
            <View style={styles.connectBlock}>
              {Array.isArray(item.matchingProviders) && item.matchingProviders.length > 0 && (
                <View style={styles.providersMiniList}>
                  {item.matchingProviders.map((provider) => {
                    const ratingScore = provider.rating_avg || provider.rating || 5.0;
                    const jobsCount = provider.jobs_completed || 0;

                    return (
                      <TouchableOpacity
                        key={provider.id}
                        style={[styles.providerMiniCard, { backgroundColor: isDark ? "#1C1C1E" : "#FFFFFF" }]}
                        activeOpacity={0.8}
                        onPress={() => {
                          if (typeof onClose === "function") onClose();
                          if (typeof onSelectProvider === "function") {
                            onSelectProvider(provider, item.userIssuePrompt);
                          }
                        }}
                      >
                        <Image
                          source={{
                            uri:
                              provider.avatar_url ||
                              `https://ui-avatars.com/api/?name=${encodeURIComponent(provider.full_name || "Artisan")}`,
                          }}
                          style={styles.providerMiniAvatar}
                        />

                        {/* Provider Detail Structure */}
                        <View style={styles.providerDetailsCol}>
                          {/* 1. Name */}
                          <Text
                            style={[
                              styles.providerMiniName,
                              { color: isDark ? "#FFFFFF" : "#111827" },
                            ]}
                            numberOfLines={1}
                          >
                            {provider.full_name || "Artisan"}
                          </Text>

                          {/* 2. Profession */}
                          <Text
                            style={[
                              styles.providerProfessionText,
                              { color: colors?.primary || "#EB4FA3" },
                            ]}
                            numberOfLines={1}
                          >
                            {provider.profession || item.suggestedTrade || "Specialist"}
                          </Text>

                          {/* 3. Rating Stars */}
                          <View style={styles.ratingRow}>
                            <Ionicons name="star" size={13} color="#F59E0B" />
                            <Text style={styles.ratingScoreText}>
                              {Number(ratingScore).toFixed(1)}
                            </Text>
                          </View>

                          {/* 4. Job Completion & Active Status */}
                          <View style={styles.otherMetaRow}>
                            <Text
                              style={[
                                styles.jobCompletionText,
                                { color: isDark ? "#9CA3AF" : "#4B5563" },
                              ]}
                            >
                              Job completion:{" "}
                              <Text style={{ fontWeight: "700", color: isDark ? "#FFFFFF" : "#111827" }}>
                                {jobsCount}
                              </Text>
                            </Text>
                            <Text style={styles.onlineBadgeText}>● Active</Text>
                          </View>
                        </View>

                        {/* Connect Button */}
                        <View
                          style={[
                            styles.hireChip,
                            { backgroundColor: colors?.primary || "#EB4FA3" },
                          ]}
                        >
                          <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                            Connect
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Broadcast Search */}
              <TouchableOpacity
                style={[styles.broadcastSearchBtn, { backgroundColor: colors?.primary || "#EB4FA3" }]}
                activeOpacity={0.85}
                onPress={() => handleNavigateHomeAndSearch(item.suggestedTrade, item.userIssuePrompt)}
              >
                <Ionicons name="search" size={16} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={styles.broadcastSearchBtnText}>
                  Find Available {item.suggestedTrade}s
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.overlayContent}>
            <View
              style={[
                styles.modalContainer,
                {
                  backgroundColor: isDark ? "#151515" : "#FFFFFF",
                  paddingBottom: Math.max(insets?.bottom || 0, 8),
                },
              ]}
            >
              {/* Header */}
              <View
                style={[
                  styles.header,
                  { borderBottomColor: isDark ? "#333333" : "#EEEEEE" },
                ]}
              >
                <View style={styles.headerLeft}>
                  <View
                    style={[
                      styles.aiIcon,
                      { backgroundColor: colors?.primary || "#EB4FA3" },
                    ]}
                  >
                    <Ionicons name="sparkles" size={19} color="#FFFFFF" />
                  </View>

                  <View>
                    <Text
                      style={[
                        styles.title,
                        { color: isDark ? "#FFFFFF" : "#111111" },
                      ]}
                    >
                      Fastme AI
                    </Text>
                    <Text
                      style={[
                        styles.subtitle,
                        { color: isDark ? "#AAAAAA" : "#777777" },
                      ]}
                    >
                      Instant Fault Diagnosis
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeButton}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="close"
                    size={25}
                    color={isDark ? "#FFFFFF" : "#222222"}
                  />
                </TouchableOpacity>
              </View>

              {/* Chat Area */}
              <View style={styles.chatArea}>
                <FlatList
                  ref={flatListRef}
                  data={messages}
                  keyExtractor={(item) => String(item.id)}
                  renderItem={renderMessage}
                  style={styles.flatList}
                  contentContainerStyle={styles.messagesContent}
                  showsVerticalScrollIndicator={true}
                  keyboardShouldPersistTaps="handled"
                />

                {(loading || processingImage) && (
                  <View
                    style={[
                      styles.thinkingContainer,
                      { backgroundColor: isDark ? "#292929" : "#F1F1F1" },
                    ]}
                  >
                    <ActivityIndicator
                      size="small"
                      color={colors?.primary || "#EB4FA3"}
                    />
                    <Text
                      style={[
                        styles.thinkingText,
                        { color: isDark ? "#BBBBBB" : "#777777" },
                      ]}
                    >
                      {processingImage
                        ? "Preparing photo..."
                        : "Fastme AI is analyzing..."}
                    </Text>
                  </View>
                )}
              </View>

              {/* Toast Feedback */}
              {Boolean(toastMessage) && (
                <View style={styles.toastContainer}>
                  <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                  <Text style={styles.toastText}>{toastMessage}</Text>
                </View>
              )}

              {/* Image Preview */}
              {selectedImage && (
                <View
                  style={[
                    styles.previewContainer,
                    { borderTopColor: isDark ? "#292929" : "#F0F0F0" },
                  ]}
                >
                  <View style={styles.previewCard}>
                    <Image
                      source={{ uri: selectedImage.uri }}
                      style={styles.previewImage}
                    />
                    <TouchableOpacity
                      onPress={() => setSelectedImage(null)}
                      style={styles.removeImageBtn}
                    >
                      <Ionicons name="close-circle" size={20} color="#EB4FA3" />
                    </TouchableOpacity>
                  </View>
                  <Text
                    style={[
                      styles.previewLabel,
                      { color: isDark ? "#AAA" : "#666" },
                    ]}
                  >
                    Photo attached. Ready for analysis.
                  </Text>
                </View>
              )}

              {/* Attachment Picker */}
              {showAttachMenu && (
                <View
                  style={[
                    styles.attachMenu,
                    {
                      backgroundColor: isDark ? "#222222" : "#F9F9F9",
                      borderColor: isDark ? "#333333" : "#E2E2E2",
                    },
                  ]}
                >
                  <TouchableOpacity
                    style={styles.attachOption}
                    onPress={handleTakePhoto}
                  >
                    <Ionicons
                      name="camera"
                      size={22}
                      color={colors?.primary || "#EB4FA3"}
                    />
                    <Text
                      style={[
                        styles.attachText,
                        { color: isDark ? "#FFF" : "#222", marginLeft: 8 },
                      ]}
                    >
                      📷 Take photo
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.attachOption}
                    onPress={handlePickImage}
                  >
                    <Ionicons
                      name="images"
                      size={22}
                      color={colors?.primary || "#EB4FA3"}
                    />
                    <Text
                      style={[
                        styles.attachText,
                        { color: isDark ? "#FFF" : "#222", marginLeft: 8 },
                      ]}
                    >
                      🖼️ Choose photo
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Input Bar */}
              <View
                style={[
                  styles.inputContainer,
                  {
                    backgroundColor: isDark ? "#1B1B1B" : "#FFFFFF",
                    borderTopColor: isDark ? "#333333" : "#EEEEEE",
                  },
                ]}
              >
                <View
                  style={[
                    styles.inputWrapper,
                    { backgroundColor: isDark ? "#292929" : "#F5F5F5" },
                  ]}
                >
                  <TouchableOpacity
                    onPress={() => setShowAttachMenu((prev) => !prev)}
                    style={styles.mediaButton}
                    activeOpacity={0.7}
                    disabled={loading || processingImage}
                  >
                    <Ionicons
                      name="camera-outline"
                      size={24}
                      color={
                        showAttachMenu || selectedImage
                          ? colors?.primary || "#EB4FA3"
                          : isDark
                          ? "#888888"
                          : "#666666"
                      }
                    />
                  </TouchableOpacity>

                  <TextInput
                    value={input}
                    onChangeText={setInput}
                    placeholder={
                      selectedImage
                        ? "Add note or send for analysis..."
                        : "Describe the issue or attach a photo..."
                    }
                    placeholderTextColor={isDark ? "#888888" : "#999999"}
                    style={[
                      styles.input,
                      { color: isDark ? "#FFFFFF" : "#222222" },
                    ]}
                    editable={!loading && !processingImage}
                    multiline={false}
                    returnKeyType="send"
                    onSubmitEditing={() => handleSend()}
                  />

                  <TouchableOpacity
                    onPress={() => handleSend()}
                    disabled={
                      (!input.trim() && !selectedImage) ||
                      loading ||
                      processingImage
                    }
                    style={[
                      styles.sendButton,
                      {
                        backgroundColor:
                          (input.trim() || selectedImage) &&
                          !loading &&
                          !processingImage
                            ? colors?.primary || "#EB4FA3"
                            : isDark
                            ? "#444444"
                            : "#DDDDDD",
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="arrow-up" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>

      {/* Pop-over Bottom Action Sheet */}
      <Modal
        visible={Boolean(activeActionItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveActionItem(null)}
      >
        <TouchableOpacity
          style={styles.actionSheetBackdrop}
          activeOpacity={1}
          onPress={() => setActiveActionItem(null)}
        >
          <View
            style={[
              styles.actionSheetContainer,
              { backgroundColor: isDark ? "#222226" : "#FFFFFF" },
            ]}
          >
            <View style={styles.sheetHandle} />

            <View style={styles.previewSnippetContainer}>
              {renderFormattedText(
                activeActionItem?.content ? `“${activeActionItem.content}”` : "",
                [
                  styles.previewSnippetText,
                  { color: isDark ? "#9CA3AF" : "#6B7280" },
                ],
                { fontWeight: "700" }
              )}
            </View>

            {/* Copy Button */}
            <TouchableOpacity
              style={[
                styles.actionSheetRow,
                { borderBottomColor: isDark ? "#2E2E33" : "#F3F4F6" },
              ]}
              onPress={handleCopyMessage}
              activeOpacity={0.7}
            >
              <View style={[styles.actionIconBox, { backgroundColor: isDark ? "#2E2E34" : "#F3F4F6" }]}>
                <Ionicons name="copy-outline" size={19} color={isDark ? "#E5E7EB" : "#374151"} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionRowTitle, { color: isDark ? "#F9FAFB" : "#111827" }]}>
                  Copy Message
                </Text>
                <Text style={[styles.actionRowSub, { color: isDark ? "#9CA3AF" : "#6B7280" }]}>
                  Copy content to clipboard
                </Text>
              </View>
            </TouchableOpacity>

            {/* Delete Button */}
            <TouchableOpacity
              style={styles.actionSheetRow}
              onPress={handleDeleteMessage}
              activeOpacity={0.7}
            >
              <View style={[styles.actionIconBox, { backgroundColor: "#FEE2E2" }]}>
                <Ionicons name="trash-outline" size={19} color="#DC2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionRowTitle, { color: "#DC2626" }]}>
                  Delete Message
                </Text>
                <Text style={[styles.actionRowSub, { color: "#EF4444" }]}>
                  Remove from this conversation
                </Text>
              </View>
            </TouchableOpacity>

            {/* Cancel Button */}
            <TouchableOpacity
              style={[
                styles.actionCancelBtn,
                { backgroundColor: isDark ? "#2E2E33" : "#F3F4F6" },
              ]}
              onPress={() => setActiveActionItem(null)}
              activeOpacity={0.8}
            >
              <Text style={[styles.actionCancelText, { color: isDark ? "#FFFFFF" : "#111827" }]}>
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  overlayContent: { flex: 1, justifyContent: "flex-end" },
  modalContainer: {
    height: "85%",
    maxHeight: "92%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  header: {
    height: 70,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  aiIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
  },
  title: { fontSize: 17, fontWeight: "700" },
  subtitle: { fontSize: 12, marginTop: 2 },
  closeButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  chatArea: { flex: 1, minHeight: 0, position: "relative" },
  flatList: { flex: 1 },
  messagesContent: {
    paddingHorizontal: 15,
    paddingTop: 15,
    paddingBottom: 20,
    flexGrow: 1,
  },
  messageRow: { width: "100%", marginBottom: 12 },
  userRow: { alignItems: "flex-end" },
  assistantRow: { alignItems: "flex-start" },
  messageBubble: {
    maxWidth: "88%",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  chatBubbleImage: {
    width: 200,
    height: 140,
    borderRadius: 10,
    marginBottom: 8,
  },
  messageText: { fontSize: 15, lineHeight: 21 },
  decisionBlock: { marginTop: 12, borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.06)", paddingTop: 10 },
  decisionBtnYes: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    marginBottom: 8,
  },
  decisionBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  decisionBtnNo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  decisionBtnNoText: { fontSize: 12, fontWeight: "600" },
  connectBlock: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.06)" },
  providersMiniList: { marginBottom: 10 },
  providerMiniCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    elevation: 2,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  providerMiniAvatar: { width: 44, height: 44, borderRadius: 22 },
  providerDetailsCol: {
    flex: 1,
    marginLeft: 10,
    justifyContent: "center",
  },
  providerMiniName: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 1,
  },
  providerProfessionText: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 2,
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 2,
  },
  ratingScoreText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#F59E0B",
    marginLeft: 3,
  },
  otherMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  jobCompletionText: {
    fontSize: 11,
  },
  onlineBadgeText: {
    fontSize: 11,
    color: "#10B981",
    fontWeight: "600",
  },
  hireChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    marginLeft: 8,
  },
  broadcastSearchBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: 12,
  },
  broadcastSearchBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  thinkingContainer: {
    position: "absolute",
    left: 15,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 15,
  },
  thinkingText: { fontSize: 12, marginLeft: 7 },
  previewContainer: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  previewCard: { position: "relative", marginRight: 10 },
  previewImage: { width: 50, height: 50, borderRadius: 8 },
  removeImageBtn: {
    position: "absolute",
    top: -6,
    right: -6,
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
  },
  previewLabel: { fontSize: 12, fontStyle: "italic" },
  attachMenu: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: 12,
    marginHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 6,
  },
  attachOption: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6 },
  attachText: { fontSize: 14, fontWeight: "600" },
  inputContainer: { borderTopWidth: 1, paddingHorizontal: 12, paddingTop: 10 },
  inputWrapper: {
    minHeight: 50,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 10,
    paddingRight: 5,
  },
  mediaButton: { padding: 6, marginRight: 4 },
  input: { flex: 1, fontSize: 15, paddingVertical: 10, paddingRight: 8 },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  toastContainer: {
    position: "absolute",
    top: 15,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#111827",
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
    zIndex: 999,
  },
  toastText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  actionSheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  actionSheetContainer: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 36 : 24,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 8,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#9CA3AF44",
    alignSelf: "center",
    marginBottom: 14,
  },
  previewSnippetContainer: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "rgba(156, 163, 175, 0.1)",
    marginBottom: 14,
  },
  previewSnippetText: {
    fontSize: 13,
    fontStyle: "italic",
    lineHeight: 18,
  },
  actionSheetRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  actionRowTitle: { fontSize: 15, fontWeight: "700" },
  actionRowSub: { fontSize: 12, marginTop: 2 },
  actionCancelBtn: {
    marginTop: 16,
    paddingVertical: 13,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  actionCancelText: { fontSize: 15, fontWeight: "700" },
});