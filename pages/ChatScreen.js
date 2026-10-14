// screens/ChatScreen.js
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ImageBackground,
  StyleSheet,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
  ScrollView,
  Dimensions,
  InteractionManager,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAudioRecorder, AudioModule, RecordingPresets, setAudioModeAsync } from 'expo-audio';
import { setCurrentOpenChat, clearCurrentOpenChat } from '../utils/chatState';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { supabase } from '../confi/supabase';
import { sendChatNotification } from '../services/chatNotification';

import { useTheme } from '../context/ThemeContext';
import VerifiedBadge from '../components/VerifiedBadge';

import { useChatStore } from '../zustand/chatZustand';
import { initChatDb, getCachedMessages, cacheMessages, deleteCachedThread } from '../Sqlite/chatSqlite';
import { setMessagesForOther, getMessagesForOther } from '../ChatlocalCache';
import MessageList from '../FlashList/chatFlashList';
import { removeMediaFromStorage, removeLocalMedia } from '../utils/chatMedia';

const PROFILE_ROUTE_NAME = 'UserProfile';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const EMOJI_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥'];
const INPUT_EMOJIS = ['😊', '😂', '❤️', '🔥', '👍', '😍', '🎉', '🙌', '😎', '✨', '🙏', '😭'];

const MEDIA_EXPIRY_DAYS = 5;
const MEDIA_EXPIRY_MS = MEDIA_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
const CHAT_HORIZONTAL_PADDING = 10;
const BRAND_PINK = '#e546b3';

const getInitials = (name) => {
  if (!name || typeof name !== 'string') return 'U';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

function SecurityNoticeBanner({ isDark, isCentered = false }) {
  return (
    <View style={[styles.securityNoticeWrapper, isCentered && styles.securityNoticeCentered]}>
      <View
        style={[
          styles.securityNoticeCard,
          {
            backgroundColor: isDark ? 'rgba(255, 235, 183, 0.12)' : '#FFEBB7',
            borderColor: isDark ? 'rgba(255, 204, 0, 0.25)' : '#F3DA8C',
          },
        ]}
      >
        <Ionicons
          name="lock-closed"
          size={12}
          color={isDark ? '#F5D061' : '#735700'}
          style={styles.securityLockIcon}
        />
        <Text style={[styles.securityNoticeText, { color: isDark ? '#EAD9A6' : '#5C4400' }]}>
          Messages are end-to-end encrypted, but can be monitored or viewed by admin if there are illegal activities.
        </Text>
      </View>
    </View>
  );
}

const INITIAL_RENDER_COUNT = 30;
const CACHE_LIMIT = 60;

// Module-level (stable identity) so the memoised message list is not re-rendered because of it.
const formatClockTime = (timestamp) => {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
};

// What an unsent message looks like. The row is kept (so the other person is told it was unsent,
// even if they were offline) but nothing of the original content survives.
const toTombstone = (m) => ({
  ...m,
  is_deleted: true,
  text: '',
  image_url: null,
  voice_url: null,
  reactions: null,
  reply_to: null,
  _optimistic: false,
  _justArrived: false,
});

// UI-only flags must never be written to the cache (a cached `_justArrived` would replay the
// entrance animation every time the chat is opened).
const stripTransient = (m) => {
  const { _optimistic, _justArrived, ...rest } = m;
  return { ...rest, id: String(m.id) };
};

const sameMessages = (a = [], b = []) => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      String(x.id) !== String(y.id) ||
      x.is_read !== y.is_read ||
      x.is_deleted !== y.is_deleted ||
      x.text !== y.text ||
      x.image_url !== y.image_url ||
      x.voice_url !== y.voice_url ||
      x.is_system !== y.is_system ||
      JSON.stringify(x.reactions || null) !== JSON.stringify(y.reactions || null)
    ) {
      return false;
    }
  }
  return true;
};

const ChatScreen = ({ route }) => {
  const { with: toUserId, name: toUserName, initialMessages = [] } = route.params || {};

  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors, isDark, themeBackground, backgroundOverlay } = useTheme();

  const [currentUserId, setCurrentUserId] = useState(null);
  const [seedMessages] = useState(() => {
    if (Array.isArray(initialMessages) && initialMessages.length > 0) {
      return initialMessages.slice(-INITIAL_RENDER_COUNT);
    }
    const mem = toUserId ? getMessagesForOther(toUserId) : null;
    return Array.isArray(mem) ? mem.slice(-INITIAL_RENDER_COUNT) : [];
  });
  const [messages, setMessages] = useState(seedMessages);
  const messagesRef = useRef(seedMessages);
  messagesRef.current = messages;

  // Refs (not state) for things async code needs the *current* value of. initChat() and the
  // callbacks created on the first render only ever saw `currentUserId === null`, which silently
  // disabled the message cache on a cold open.
  const currentUserIdRef = useRef(null);
  const serverLoadedRef = useRef(false);
  const persistTimerRef = useRef(null);
  const clearingRef = useRef(false);
  const unmountedRef = useRef(false);

  const [userProfiles, setUserProfiles] = useState({});
  const [otherUserProfile, setOtherUserProfile] = useState(null);

  const [loading, setLoading] = useState(seedMessages.length === 0);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  const [isOtherUserTyping, setIsOtherUserTyping] = useState(false);
  const typingTimeoutRef = useRef(null);

  // Privacy & Menu States
  const [menuModalVisible, setMenuModalVisible] = useState(false);
  const [disappearingModalVisible, setDisappearingModalVisible] = useState(false);
  const [isUserBlocked, setIsUserBlocked] = useState(false);
  const [isUserLocked, setIsUserLocked] = useState(false);
  const [disappearingDuration, setDisappearingDuration] = useState('off');

  const input = useChatStore((s) => s.input);
  const setInput = useChatStore((s) => s.setInput);
  const selectedImage = useChatStore((s) => s.selectedImage);
  const setSelectedImage = useChatStore((s) => s.setSelectedImage);
  const isSending = useChatStore((s) => s.isSending);
  const setIsSending = useChatStore((s) => s.setIsSending);
  const inputHeight = useChatStore((s) => s.inputHeight);
  const setInputHeight = useChatStore((s) => s.setInputHeight);
  const hasMoreHistory = useChatStore((s) => s.hasMoreHistory);
  const setHasMoreHistory = useChatStore((s) => s.setHasMoreHistory);
  const loadingOlder = useChatStore((s) => s.loadingOlder);
  const setLoadingOlder = useChatStore((s) => s.setLoadingOlder);

  const [replyTo, setReplyTo] = useState(null);
  const [actionModalVisible, setActionModalVisible] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [fullScreenImageUri, setFullScreenImageUri] = useState(null);

  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recordingTimerRef = useRef(null);
  const voiceActionBusyRef = useRef(false);

  const flatListRef = useRef(null);
  const isFetchingMessages = useRef(false);
  const realtimeChannelRef = useRef(null);
  const presenceIntervalRef = useRef(null);

  const chatIdRef = useRef(null);
  const oldestLoadedAtRef = useRef(seedMessages[0]?.created_at || null);
  const loadingOlderRef = useRef(false);

  const isInitialLoad = useRef(true);
  const lastMessageIdRef = useRef(null);

  const MESSAGE_PAGE_SIZE = 30;

  useEffect(() => {
    (async () => {
      if (!toUserId) return;
      try {
        const rawBlocked = await AsyncStorage.getItem('fastme_blocked_chats');
        if (rawBlocked) {
          const list = JSON.parse(rawBlocked);
          setIsUserBlocked(list.some((u) => String(u.id) === String(toUserId)));
        }

        const rawLocked = await AsyncStorage.getItem(`chat_locked_${toUserId}`);
        setIsUserLocked(rawLocked === 'true');

        const rawDisappear = await AsyncStorage.getItem(`chat_disappear_${toUserId}`);
        if (rawDisappear) setDisappearingDuration(rawDisappear);
      } catch (e) {}
    })();
  }, [toUserId]);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setIsKeyboardVisible(true);
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 60);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardVisible(false)
    );

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const messagesMap = useMemo(() => {
    const m = {};
    if (Array.isArray(messages)) {
      messages.forEach((msg) => {
        if (msg && msg.id != null) m[String(msg.id)] = msg;
      });
    }
    return m;
  }, [messages]);

  // Writes the current thread to the local cache (memory + SQLite). It reads the latest messages
  // from the ref, so it can be called from any closure.
  const persistMessagesNow = async () => {
    const uid = currentUserIdRef.current;
    if (!uid || !toUserId) return;
    try {
      const list = (messagesRef.current || [])
        .filter((m) => m && m.id != null && !String(m.id).startsWith('temp-'))
        .slice(-CACHE_LIMIT)
        .map(stripTransient);
      setMessagesForOther(toUserId, list);
      await cacheMessages(uid, toUserId, list);
    } catch (err) {
      console.warn('Failed saving messages to cache', err);
    }
  };

  // Debounced: call it after any change. (It used to rewrite the whole thread — one SQLite
  // statement per message plus an AsyncStorage JSON blob — on every single state change.)
  const saveMessagesToCache = () => {
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persistMessagesNow();
    }, 350);
    return Promise.resolve();
  };

  // Wipes this conversation from the screen and from every local cache + cached media file.
  const clearLocalThread = () => {
    const urls = (messagesRef.current || [])
      .flatMap((m) => [m?.image_url, m?.voice_url])
      .filter(Boolean);
    if (urls.length > 0) removeLocalMedia(urls).catch(() => {});

    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    setMessages([]);
    oldestLoadedAtRef.current = null;
    setHasMoreHistory(false);
    setMessagesForOther(toUserId, []);
    AsyncStorage.removeItem(`chat_messages:${toUserId}`).catch(() => {});
    const uid = currentUserIdRef.current;
    if (uid) deleteCachedThread(uid, toUserId).catch(() => {});
  };

  const loadCachedMessages = async () => {
    try {
      const uid = currentUserIdRef.current;
      if (!uid || !toUserId) return [];

      const mem = getMessagesForOther(toUserId);
      if (Array.isArray(mem) && mem.length > 0) return mem;

      await initChatDb();
      const cached = await getCachedMessages(uid, toUserId, INITIAL_RENDER_COUNT);
      if (cached.length > 0) setMessagesForOther(toUserId, cached);
      return cached;
    } catch (err) {
      console.warn('Failed loading cached messages', err);
      return [];
    }
  };

  const mergeAndSaveMessages = async (incoming) => {
    try {
      const incomingArr = Array.isArray(incoming) ? incoming : [incoming];
      setMessages((prev) => {
        const map = {};
        prev.forEach((m) => {
          if (m?.id != null) map[String(m.id)] = m;
        });
        incomingArr.forEach((inc) => {
          if (!inc?.id) return;
          const normalized = { ...inc, id: String(inc.id) };
          const existing = map[String(normalized.id)];
          map[String(normalized.id)] = normalized.is_deleted
            ? toTombstone({ ...existing, ...normalized })
            : { ...existing, ...normalized };
        });
        const finalMessages = Object.values(map).sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        saveMessagesToCache(finalMessages).catch(() => {});
        return finalMessages;
      });
    } catch (err) {
      console.warn('mergeAndSaveMessages error:', err);
    }
  };

  const sendTypingStatus = (isTyping) => {
    if (realtimeChannelRef.current && currentUserId) {
      realtimeChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: { sender_id: currentUserId, isTyping },
      });
    }
  };

  const handleInputChange = (text) => {
    setInput(text);

    if (!text.trim()) {
      sendTypingStatus(false);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      return;
    }

    sendTypingStatus(true);

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      sendTypingStatus(false);
    }, 2500);
  };

  useEffect(() => {
    if (toUserId) setCurrentOpenChat(toUserId);
    chatIdRef.current = null;
    oldestLoadedAtRef.current = null;
    setHasMoreHistory(true);
    return () => clearCurrentOpenChat();
  }, [toUserId, setHasMoreHistory]);

  useEffect(() => {
    if (!toUserId || !currentUserId) return;

    if (realtimeChannelRef.current) {
      supabase.removeChannel(realtimeChannelRef.current).catch(() => {});
      realtimeChannelRef.current = null;
    }

    const channelId = [currentUserId, toUserId].sort().join('-');

    // New message from the other person
    const handleIncomingInsert = async (payload) => {
      const newMsg = payload?.new;
      if (!newMsg || newMsg.is_deleted) return;
      if (String(newMsg.sender_id) !== String(toUserId)) return;
      if (String(newMsg.recipient_id) !== String(currentUserId)) return;

      setIsOtherUserTyping(false);

      setMessages((prev) => {
        const exists = prev.some((msg) => String(msg.id) === String(newMsg.id));
        if (exists) {
          return prev.map((msg) => (String(msg.id) === String(newMsg.id) ? { ...msg, ...newMsg } : msg));
        }
        return [...prev, { ...newMsg, id: String(newMsg.id), _justArrived: true }];
      });
      saveMessagesToCache();

      await supabase.from('chat_messages').update({ is_read: true }).eq('id', newMsg.id);
    };

    // Edits, read ticks, reactions and UNSEND
    const handleUpdate = async (payload) => {
      const updated = payload?.new;
      if (!updated) return;

      const isFromMe =
        String(updated.sender_id) === String(currentUserId) &&
        String(updated.recipient_id) === String(toUserId);
      const isToMe =
        String(updated.sender_id) === String(toUserId) &&
        String(updated.recipient_id) === String(currentUserId);
      if (!isFromMe && !isToMe) return;

      if (updated.is_deleted) {
        // The other person unsent a message: swap it for the "unsent" placeholder and drop any
        // copy of its picture / voice note that is still on this device.
        const existing = messagesRef.current.find((m) => String(m.id) === String(updated.id));
        if (!existing) return;
        setMessages((prev) =>
          prev.map((m) => (String(m.id) === String(updated.id) ? toTombstone(m) : m))
        );
        const urls = [existing.image_url, existing.voice_url].filter(Boolean);
        if (urls.length > 0) removeLocalMedia(urls).catch(() => {});
        saveMessagesToCache();
        return;
      }

      await mergeAndSaveMessages({ ...updated, id: String(updated.id) });
    };

    // Row removed (e.g. expired media). Supabase cannot filter DELETE events, so only react to ids
    // that are actually on this screen.
    const handleDelete = (payload) => {
      const deletedId = payload?.old?.id != null ? String(payload.old.id) : null;
      if (!deletedId) return;
      if (!messagesRef.current.some((m) => String(m.id) === deletedId)) return;
      setMessages((prev) => prev.filter((m) => String(m.id) !== deletedId));
      saveMessagesToCache();
    };

    const table = { schema: 'public', table: 'chat_messages' };
    const channel = supabase
      .channel(`chat-room-${channelId}`)
      .on('postgres_changes', { event: 'INSERT', ...table, filter: `recipient_id=eq.${currentUserId}` }, handleIncomingInsert)
      .on('postgres_changes', { event: 'UPDATE', ...table, filter: `recipient_id=eq.${currentUserId}` }, handleUpdate)
      .on('postgres_changes', { event: 'UPDATE', ...table, filter: `sender_id=eq.${currentUserId}` }, handleUpdate)
      .on('postgres_changes', { event: 'DELETE', ...table }, handleDelete)
      .on('broadcast', { event: 'typing' }, (payload) => {
        if (String(payload?.payload?.sender_id) === String(toUserId)) {
          setIsOtherUserTyping(Boolean(payload.payload.isTyping));
        }
      })
      .on('broadcast', { event: 'reaction' }, (payload) => {
        const { msgId, reactions: updatedReactions } = payload?.payload || {};
        if (msgId && updatedReactions) {
          setMessages((prev) =>
            prev.map((m) => (String(m.id) === String(msgId) ? { ...m, reactions: updatedReactions } : m))
          );
          saveMessagesToCache();
        }
      })
      .on('broadcast', { event: 'chat_cleared' }, (payload) => {
        if (String(payload?.payload?.cleared_by) === String(toUserId)) {
          clearLocalThread();
        }
      })
      .subscribe();

    realtimeChannelRef.current = channel;

    return () => {
      if (realtimeChannelRef.current) {
        supabase
          .removeChannel(realtimeChannelRef.current)
          .catch((err) => console.warn('Error removing chat channel', err?.message));
        realtimeChannelRef.current = null;
      }
      if (presenceIntervalRef.current) {
        clearInterval(presenceIntervalRef.current);
        presenceIntervalRef.current = null;
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, [toUserId, currentUserId]);

  const initChat = async () => {
    try {
      setLoading(messagesRef.current.length === 0);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        Alert.alert('Error', 'User not authenticated');
        return;
      }
      const userId = session.user.id;
      currentUserIdRef.current = userId;
      setCurrentUserId(userId);

      const resolveChatId = (async () => {
        try {
          const { data: chat, error: chatError } = await supabase
            .from('chats')
            .select('id')
            .or(`and(user_one.eq.${userId},user_two.eq.${toUserId}),and(user_one.eq.${toUserId},user_two.eq.${userId})`)
            .maybeSingle();

          if (chatError) {
            console.warn('chat lookup error', chatError);
          } else if (chat && chat.id) {
            chatIdRef.current = chat.id;
          } else {
            chatIdRef.current = null;
          }
        } catch (e) {
          console.warn('resolve chat id error', e);
        }
      })();

      // The network request starts immediately. The local cache is read next to it, not in front
      // of it, and is only used if it wins the race and the server has not answered yet.
      const network = Promise.all([
        resolveChatId,
        fetchMessagesOnce(userId, toUserId),
        loadChatProfiles(userId, toUserId),
      ]);

      if (messagesRef.current.length === 0) {
        loadCachedMessages()
          .then((cached) => {
            if (unmountedRef.current || serverLoadedRef.current) return;
            if (!cached || cached.length === 0) return;
            const recent = cached.slice(-INITIAL_RENDER_COUNT);
            setMessages((prev) => (prev.length > 0 ? prev : recent));
            oldestLoadedAtRef.current = oldestLoadedAtRef.current || recent[0]?.created_at || null;
            setLoading(false);
          })
          .catch(() => {});
      }

      await network;

      // Not needed to show the chat, so it waits until the screen has finished animating in.
      InteractionManager.runAfterInteractions(() => {
        if (unmountedRef.current) return;
        updateMyPresence(userId).catch(() => {});
        startPresencePings(userId);
        cleanupExpiredMedia(userId, toUserId).catch(() => {});
      });
    } catch (err) {
      console.error('❌ initChat error:', err);
      Alert.alert('Error', 'Failed to initialize chat');
    } finally {
      setLoading(false);
    }
  };

  const updateMyPresence = async (userId) => {
    try {
      await supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', userId);
    } catch (err) {
      console.warn('Failed updating presence', err);
    }
  };

  const startPresencePings = (userId) => {
    if (presenceIntervalRef.current) return;
    presenceIntervalRef.current = setInterval(() => updateMyPresence(userId), 30000);
  };

  // One query for both people (header info + avatars) instead of two separate ones.
  const loadChatProfiles = async (userId, otherUserId) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, avatar_url, full_name, last_seen, is_verified')
        .in('id', [userId, otherUserId]);
      if (error || !data) return;

      const profilesMap = {};
      data.forEach((profile) => {
        profilesMap[profile.id] = { avatar_url: profile.avatar_url, full_name: profile.full_name };
      });
      setUserProfiles((prev) => ({ ...prev, ...profilesMap }));

      const other = data.find((profile) => String(profile.id) === String(otherUserId));
      if (other) setOtherUserProfile(other);
    } catch (err) {
      console.error('❌ Load profiles exception:', err);
    }
  };

  const fetchMessagesOnce = useCallback(async (userId, otherUserId) => {
    if (!userId || !otherUserId || isFetchingMessages.current) return;
    isFetchingMessages.current = true;
    try {
      await loadMessages(userId, otherUserId);
    } catch (err) {
      console.error('fetchMessagesOnce error:', err);
    } finally {
      isFetchingMessages.current = false;
    }
  }, []);

  const loadMessages = async (userId, otherUserId) => {
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .or(`and(sender_id.eq.${userId},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${userId})`)
        .order('created_at', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (error) return;
      serverLoadedRef.current = true;
      const normalized = (data || [])
        .map((m) => ({ ...m, id: String(m.id) }))
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

      setMessages((prev) => (sameMessages(prev, normalized) ? prev : normalized));
      oldestLoadedAtRef.current = normalized[0]?.created_at || null;
      setHasMoreHistory(normalized.length === MESSAGE_PAGE_SIZE);
      saveMessagesToCache(normalized).catch(() => {});
      await markMessagesAsRead(userId, otherUserId);
    } catch (err) {
      console.error('❌ Load messages exception:', err);
    }
  };

  const loadOlderMessages = async () => {
    if (!currentUserId || !toUserId) return;
    if (loadingOlder || loadingOlderRef.current || !hasMoreHistory) return;
    if (!oldestLoadedAtRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .or(`and(sender_id.eq.${currentUserId},recipient_id.eq.${toUserId}),and(sender_id.eq.${toUserId},recipient_id.eq.${currentUserId})`)
        .lt('created_at', oldestLoadedAtRef.current)
        .order('created_at', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (error) return;
      const older = (data || [])
        .map((m) => ({ ...m, id: String(m.id) }))
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      if (older.length > 0) {
        oldestLoadedAtRef.current = older[0].created_at;
        const seen = new Set();
        const merged = [...older, ...messagesRef.current].filter((m) => {
          const id = String(m.id);
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        setMessages(merged);
        saveMessagesToCache(merged).catch(() => {});
      }
      setHasMoreHistory(older.length === MESSAGE_PAGE_SIZE);
    } catch (err) {
      console.warn('loadOlderMessages error:', err);
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };

  const markMessagesAsRead = async (currentId, otherId) => {
    try {
      const { error, data } = await supabase
        .from('chat_messages')
        .update({ is_read: true })
        .eq('recipient_id', currentId)
        .eq('sender_id', otherId)
        .eq('is_read', false)
        .select();
      if (error) return;
      if (data && data.length > 0) await mergeAndSaveMessages(data);
    } catch (err) {
      console.error('❌ Mark as read exception:', err);
    }
  };

  const extractStoragePath = (publicUrl, bucket) => {
    if (!publicUrl) return null;
    const marker = `/storage/v1/object/public/${bucket}/`;
    const idx = publicUrl.indexOf(marker);
    if (idx === -1) return null;
    return publicUrl.substring(idx + marker.length);
  };

  const cleanupExpiredMedia = async (userId, otherUserId) => {
    try {
      if (!userId || !otherUserId) return;
      const cutoffIso = new Date(Date.now() - MEDIA_EXPIRY_MS).toISOString();

      const { data: expired, error } = await supabase
        .from('chat_messages')
        .select('id, image_url, voice_url')
        .or(`and(sender_id.eq.${userId},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${userId})`)
        .lt('created_at', cutoffIso)
        .or('image_url.not.is.null,voice_url.not.is.null');

      if (error || !expired || expired.length === 0) return;

      const expiredIds = [];
      for (const row of expired) {
        const imagePath = extractStoragePath(row.image_url, 'message_image');
        const voicePath = extractStoragePath(row.voice_url, 'message_voice');

        if (imagePath) {
          await supabase.storage.from('message_image').remove([imagePath]).catch(() => {});
        }
        if (voicePath) {
          await supabase.storage.from('message_voice').remove([voicePath]).catch(() => {});
        }
        if (imagePath || voicePath) expiredIds.push(String(row.id));
      }

      if (expiredIds.length === 0) return;

      await supabase.from('chat_messages').delete().in('id', expiredIds);

      setMessages((prev) => {
        const filtered = prev.filter((m) => !expiredIds.includes(String(m.id)));
        saveMessagesToCache(filtered).catch(() => {});
        return filtered;
      });
    } catch (err) {
      console.warn('cleanupExpiredMedia error:', err);
    }
  };

  const formatTime = formatClockTime;

  const isUserOnline = (profile) => {
    if (!profile?.last_seen) return false;
    const then = new Date(profile.last_seen).getTime();
    return Date.now() - then <= 60000;
  };

  // UNSEND: the content is erased for good (text, picture, voice note, reactions, reply link, and
  // the files in storage). A placeholder row stays so the other person sees "This message was
  // unsent" — even if they were offline when it happened.
  const deleteMessage = async (message) => {
    const id = String(message.id);
    const myId = currentUserIdRef.current;
    if (!myId || String(message.sender_id) !== String(myId)) return;

    // Not sent yet: nothing exists on the server, just drop it.
    if (id.startsWith('temp-')) {
      setMessages((prev) => prev.filter((m) => String(m.id) !== id));
      return;
    }

    const mediaUrls = [message.image_url, message.voice_url].filter(Boolean);

    // instant feedback
    setMessages((prev) => prev.map((m) => (String(m.id) === id ? toTombstone(m) : m)));

    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .update({
          is_deleted: true,
          text: '',
          image_url: null,
          voice_url: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('sender_id', myId)
        .select('id');

      // supabase-js does not throw: a blocked or failed update has to be detected here, otherwise
      // the message looks deleted now and comes back on the next load.
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Not allowed to unsend this message.');

      if (mediaUrls.length > 0) {
        removeMediaFromStorage(mediaUrls).catch(() => {});
        removeLocalMedia(mediaUrls).catch(() => {});
      }
      saveMessagesToCache();
    } catch (err) {
      console.error('deleteMessage error', err);
      // put the message back: it was NOT unsent
      setMessages((prev) => prev.map((m) => (String(m.id) === id ? message : m)));
      Alert.alert('Could not unsend', 'The message was not unsent. Please try again.');
    }
  };

  const handlePickAndUploadImage = async () => {
    if (isUserBlocked) {
      Alert.alert('User Blocked', 'Unblock this user to send images.');
      return;
    }
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert('Permission Denied', 'Permission to access gallery is required!');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 1,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const asset = result.assets[0];
      setUploadingImage(true);

      const manipulatedImage = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: 1024 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG }
      );

      const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;
      const filePath = `${currentUserId}/${fileName}`;

      const formData = new FormData();
      formData.append('file', {
        uri: Platform.OS === 'android' ? manipulatedImage.uri : manipulatedImage.uri.replace('file://', ''),
        name: fileName,
        type: 'image/jpeg',
      });

      const { error: uploadError } = await supabase.storage
        .from('message_image')
        .upload(filePath, formData, {
          contentType: 'image/jpeg',
          upsert: true,
        });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage.from('message_image').getPublicUrl(filePath);

      if (urlData?.publicUrl) {
        setSelectedImage({ uri: urlData.publicUrl });
      }
    } catch (err) {
      console.error('Image upload failed:', err);
      Alert.alert('Upload Failed', err?.message || 'Could not upload image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const sendMessage = async (overrideText = null, isSystemMessage = false) => {
    if (isUserBlocked && !isSystemMessage) {
      Alert.alert('User Blocked', 'You cannot send messages to a blocked user.');
      return;
    }
    if (isSending) return;
    const textToSend = overrideText !== null ? overrideText : input;
    const text = textToSend.trim();
    if (!text && !selectedImage) {
      Alert.alert('Error', 'Cannot send an empty message.');
      return;
    }
    if (!toUserId) {
      Alert.alert('Error', 'Recipient not selected.');
      return;
    }

    sendTypingStatus(false);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    setIsSending(true);

    if (editingMessageId) {
      const editId = editingMessageId;
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();
        if (sessionError || !session?.user?.id) throw new Error('User session not available.');
        const { error } = await supabase
          .from('chat_messages')
          .update({ text, updated_at: new Date().toISOString() })
          .eq('id', editId);
        if (error) throw error;

        const updated = messages.map((m) => (String(m.id) === String(editId) ? { ...m, text } : m));
        setMessages(updated);
        await saveMessagesToCache(updated);

        setEditingMessageId(null);
        setInput('');
      } catch (err) {
        console.error('Edit message error', err);
        Alert.alert('Error', 'Failed to edit message.');
      } finally {
        setIsSending(false);
      }
      return;
    }

    const tempId = `temp-${Date.now()}-${Math.random()}`;
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError || !session?.user?.id) throw new Error('User session not available.');
      const userId = session.user.id;

      const optimisticMessage = {
        id: tempId,
        chat_id: chatIdRef.current,
        sender_id: userId,
        recipient_id: toUserId,
        text,
        image_url: selectedImage ? selectedImage.uri : null,
        is_read: false,
        is_deleted: false,
        is_system: isSystemMessage,
        created_at: new Date().toISOString(),
        _optimistic: true,
        reply_to: replyTo ? replyTo.id : null,
      };

      setMessages((prev) => [...prev, optimisticMessage]);

      if (!isSystemMessage) {
        setInput('');
        setSelectedImage(null);
        setReplyTo(null);
      }

      let chatId = chatIdRef.current;
      if (!chatId) {
        let { data: chat, error: chatError } = await supabase
          .from('chats')
          .select('id')
          .or(`and(user_one.eq.${userId},user_two.eq.${toUserId}),and(user_one.eq.${toUserId},user_two.eq.${userId})`)
          .maybeSingle();
        if (chatError) throw chatError;
        if (!chat) {
          const { data: newChat, error: createError } = await supabase
            .from('chats')
            .insert({ user_one: userId, user_two: toUserId })
            .select('id')
            .single();
          if (createError) throw createError;
          chat = newChat;
        }
        chatId = chat.id;
        chatIdRef.current = chatId;
      }

      const insertPayload = {
        chat_id: chatId,
        sender_id: userId,
        recipient_id: toUserId,
        text,
        image_url: optimisticMessage.image_url,
        is_read: false,
        is_deleted: false,
      };
      if (replyTo && replyTo.id) insertPayload.reply_to = replyTo.id;

      const { data: newMsgData, error: messageError } = await supabase
        .from('chat_messages')
        .insert(insertPayload)
        .select()
        .single();
      if (messageError) throw messageError;

      const messageId = newMsgData?.id ? String(newMsgData.id) : null;
      if (messageId && !isSystemMessage) {
        sendChatNotification({
          recipientId: toUserId,
          senderId: userId,
          message: text || '[image]',
          messageId,
        }).catch((error) => console.warn('⚠️ Chat notification failed:', error));
      }

      const realMessage = { ...newMsgData, id: String(newMsgData.id), _optimistic: false };
      setMessages((prev) => {
        const updated = prev.map((message) => (String(message.id) === String(tempId) ? realMessage : message));
        saveMessagesToCache(updated).catch(() => {});
        return updated;
      });
    } catch (error) {
      console.error('❌ Send message error:', error);
      setMessages((prev) => prev.filter((message) => !String(message.id).startsWith('temp-')));
      Alert.alert('Send Failed', error?.message || 'Failed to send message.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSelectEmoji = (emoji) => {
    const updated = input + emoji;
    setInput(updated);
    setShowEmojiPicker(false);
    sendMessage(updated);
  };

  const formatRecordingDuration = (totalSeconds) => {
    const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const s = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const startVoiceRecording = async () => {
    if (isUserBlocked) {
      Alert.alert('User Blocked', 'Unblock this user to record voice notes.');
      return;
    }
    if (voiceActionBusyRef.current || audioRecorder.isRecording) return;
    voiceActionBusyRef.current = true;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission Denied', 'Microphone access is required to record a voice note.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();

      setIsRecordingVoice(true);
      setRecordingDuration(0);

      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.error('startVoiceRecording error:', err);
      setIsRecordingVoice(false);
      setRecordingDuration(0);
      Alert.alert('Error', 'Could not start recording. Please try again.');
    } finally {
      voiceActionBusyRef.current = false;
    }
  };

  const cancelVoiceRecording = async () => {
    if (voiceActionBusyRef.current) return;
    voiceActionBusyRef.current = true;
    try {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setIsRecordingVoice(false);
      setRecordingDuration(0);
      try {
        if (audioRecorder.isRecording) {
          await audioRecorder.stop().catch(() => {});
        }
      } catch (e) {}
    } catch (err) {
      console.warn('cancelVoiceRecording error:', err);
    } finally {
      voiceActionBusyRef.current = false;
    }
  };

  const sendVoiceMessage = async (uri, durationSeconds) => {
    if (!toUserId) {
      Alert.alert('Error', 'Recipient not selected.');
      return;
    }
    setIsSending(true);
    const tempId = `temp-${Date.now()}-${Math.random()}`;
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError || !session?.user?.id) throw new Error('User session not available.');
      const userId = session.user.id;

      const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.m4a`;
      const filePath = `${userId}/${fileName}`;

      const formData = new FormData();
      formData.append('file', {
        uri: Platform.OS === 'android' ? uri : uri.replace('file://', ''),
        name: fileName,
        type: 'audio/m4a',
      });

      const { error: uploadError } = await supabase.storage
        .from('message_voice')
        .upload(filePath, formData, {
          contentType: 'audio/m4a',
          upsert: true,
        });
      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage.from('message_voice').getPublicUrl(filePath);
      const voiceUrl = urlData?.publicUrl;
      if (!voiceUrl) throw new Error('Failed to get voice note URL.');

      const optimisticMessage = {
        id: tempId,
        chat_id: chatIdRef.current,
        sender_id: userId,
        recipient_id: toUserId,
        text: '',
        voice_url: voiceUrl,
        voice_duration: durationSeconds,
        is_read: false,
        is_deleted: false,
        created_at: new Date().toISOString(),
        _optimistic: true,
        reply_to: replyTo ? replyTo.id : null,
      };

      setMessages((prev) => [...prev, optimisticMessage]);
      setReplyTo(null);

      let chatId = chatIdRef.current;
      if (!chatId) {
        let { data: chat, error: chatError } = await supabase
          .from('chats')
          .select('id')
          .or(`and(user_one.eq.${userId},user_two.eq.${toUserId}),and(user_one.eq.${toUserId},user_two.eq.${userId})`)
          .maybeSingle();
        if (chatError) throw chatError;
        if (!chat) {
          const { data: newChat, error: createError } = await supabase
            .from('chats')
            .insert({ user_one: userId, user_two: toUserId })
            .select('id')
            .single();
          if (createError) throw createError;
          chat = newChat;
        }
        chatId = chat.id;
        chatIdRef.current = chatId;
      }

      const insertPayload = {
        chat_id: chatId,
        sender_id: userId,
        recipient_id: toUserId,
        text: '',
        voice_url: voiceUrl,
        voice_duration: durationSeconds,
        is_read: false,
        is_deleted: false,
      };
      if (replyTo && replyTo.id) insertPayload.reply_to = replyTo.id;

      const { data: newMsgData, error: messageError } = await supabase
        .from('chat_messages')
        .insert(insertPayload)
        .select()
        .single();
      if (messageError) throw messageError;

      const messageId = newMsgData?.id ? String(newMsgData.id) : null;
      if (messageId) {
        sendChatNotification({
          recipientId: toUserId,
          senderId: userId,
          message: '🎤 Voice note',
          messageId,
        }).catch((error) => console.warn('⚠️ Chat notification failed:', error));
      }

      const realMessage = { ...newMsgData, id: String(newMsgData.id), _optimistic: false };
      setMessages((prev) => {
        const updated = prev.map((message) => (String(message.id) === String(tempId) ? realMessage : message));
        saveMessagesToCache(updated).catch(() => {});
        return updated;
      });
    } catch (error) {
      console.error('❌ Send voice message error:', error);
      setMessages((prev) => prev.filter((message) => !String(message.id).startsWith('temp-')));
      Alert.alert('Send Failed', error?.message || 'Failed to send voice note.');
    } finally {
      setIsSending(false);
    }
  };

  const stopAndSendVoiceRecording = async () => {
    let recorderIsRecording = false;
    try {
      recorderIsRecording = audioRecorder.isRecording;
    } catch (e) {
      return;
    }
    if (voiceActionBusyRef.current || !recorderIsRecording) return;
    voiceActionBusyRef.current = true;

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    const finalDuration = recordingDuration;
    setIsRecordingVoice(false);
    setRecordingDuration(0);

    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      if (!uri || finalDuration < 1) return;
      await sendVoiceMessage(uri, finalDuration);
    } catch (err) {
      const alreadyReleased = /already released|shared object/i.test(String(err?.message || err));
      console.error('stopAndSendVoiceRecording error:', err);
      if (!alreadyReleased) {
        Alert.alert('Error', 'Could not finish recording.');
      }
    } finally {
      voiceActionBusyRef.current = false;
    }
  };

  const handleVoicePress = () => {
    if (isRecordingVoice) {
      stopAndSendVoiceRecording();
    } else {
      startVoiceRecording();
    }
  };

  const handleToggleReaction = async (emoji) => {
    if (!actionMessage || !currentUserId) return;
    const msgId = actionMessage.id;
    setActionModalVisible(false);

    const currentReactions = actionMessage.reactions || {};
    const updatedReactions = { ...currentReactions };
    updatedReactions[emoji] = (updatedReactions[emoji] || 0) + 1;

    setMessages((prev) => {
      const updated = prev.map((m) => (String(m.id) === String(msgId) ? { ...m, reactions: updatedReactions } : m));
      saveMessagesToCache(updated).catch(() => {});
      return updated;
    });

    if (realtimeChannelRef.current) {
      realtimeChannelRef.current.send({
        type: 'broadcast',
        event: 'reaction',
        payload: { msgId, reactions: updatedReactions },
      });
    }

    try {
      await supabase.from('chat_messages').update({ reactions: updatedReactions }).eq('id', msgId);
    } catch (err) {
      console.warn('Failed updating reactions on server', err);
    }
  };

  const openActionModalFor = (message) => {
    if (message.is_deleted || message.is_system) return;
    setActionMessage(message);
    setActionModalVisible(true);
  };

  const handleCopyAction = async () => {
    if (!actionMessage) return;
    await Clipboard.setStringAsync(actionMessage.text || '');
    setActionModalVisible(false);
  };

  const handleEditAction = () => {
    if (!actionMessage) return;
    setEditingMessageId(actionMessage.id);
    setInput(actionMessage.text || '');
    setActionModalVisible(false);
  };

  const handleDeleteAction = async () => {
    if (!actionMessage) return;
    setActionModalVisible(false);
    deleteMessage(actionMessage);
  };

  const handleMessageReply = (message) => {
    if (message.is_deleted || message.is_system) return;
    setReplyTo({
      id: message.id,
      text: message.text || (message.image_url ? '[image]' : ''),
      sender:
        userProfiles?.[message.sender_id]?.full_name ||
        (String(message.sender_id) === String(currentUserId) ? 'You' : 'Them'),
    });
  };

  // ==================== VERT MORE HANDLERS ====================
  const handleToggleBlockUser = async () => {
    setMenuModalVisible(false);
    const targetName = displayName;

    if (isUserBlocked) {
      try {
        const raw = await AsyncStorage.getItem('fastme_blocked_chats');
        let list = raw ? JSON.parse(raw) : [];
        list = list.filter((u) => String(u.id) !== String(toUserId));
        await AsyncStorage.setItem('fastme_blocked_chats', JSON.stringify(list));
        setIsUserBlocked(false);
        Alert.alert('Unblocked', `${targetName} has been unblocked.`);
      } catch (e) {
        Alert.alert('Error', 'Could not unblock user.');
      }
      return;
    }

    Alert.alert(
      `Block ${targetName}?`,
      'Blocked contacts will no longer be able to message or call you.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: async () => {
            try {
              const raw = await AsyncStorage.getItem('fastme_blocked_chats');
              let list = raw ? JSON.parse(raw) : [];
              if (!list.some((u) => String(u.id) === String(toUserId))) {
                list.push({ id: toUserId, full_name: targetName });
              }
              await AsyncStorage.setItem('fastme_blocked_chats', JSON.stringify(list));
              setIsUserBlocked(true);
              Alert.alert('Blocked', `${targetName} has been blocked.`);
            } catch (e) {
              Alert.alert('Error', 'Could not block user.');
            }
          },
        },
      ]
    );
  };

  const handleToggleChatLock = async () => {
    setMenuModalVisible(false);
    const nextVal = !isUserLocked;
    setIsUserLocked(nextVal);
    await AsyncStorage.setItem(`chat_locked_${toUserId}`, String(nextVal));
    Alert.alert(
      nextVal ? 'Chat Locked' : 'Chat Unlocked',
      nextVal
        ? `This conversation with ${displayName} is locked and will require Face ID / Passcode to open.`
        : `Chat lock for ${displayName} has been turned off.`
    );
  };

  const handleSelectDisappearingDuration = async (val) => {
    setDisappearingDuration(val);
    await AsyncStorage.setItem(`chat_disappear_${toUserId}`, val);
    setDisappearingModalVisible(false);

    const noticeText =
      val === 'off'
        ? `turned off disappearing messages`
        : `turned on disappearing messages. New messages will disappear after ${val}.`;

    await sendMessage(`⏱️ You ${noticeText}`, true);
  };

  const handleClearChatHistory = () => {
    setMenuModalVisible(false);
    Alert.alert(
      'Clear Chat',
      `Clear all messages in this conversation with ${displayName}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            if (clearingRef.current) return;
            clearingRef.current = true;
            try {
              const myId = currentUserIdRef.current || currentUserId;
              const pair = `and(sender_id.eq.${myId},recipient_id.eq.${toUserId}),and(sender_id.eq.${toUserId},recipient_id.eq.${myId})`;

              // remember the uploaded files first, so they can be removed from storage afterwards
              const { data: mediaRows } = await supabase
                .from('chat_messages')
                .select('image_url, voice_url')
                .or(pair)
                .or('image_url.not.is.null,voice_url.not.is.null');

              // 1) delete on the server FIRST. supabase-js does not throw on failure, so the error
              //    must be checked, and the result verified, before anything is cleared locally.
              const { error: deleteError } = await supabase.from('chat_messages').delete().or(pair);
              if (deleteError) throw deleteError;

              const { data: remaining, error: verifyError } = await supabase
                .from('chat_messages')
                .select('id')
                .or(pair)
                .limit(1);
              if (!verifyError && remaining && remaining.length > 0) {
                throw new Error(
                  'Some messages could not be deleted (the database refused it). Nothing was cleared.'
                );
              }

              // 2) storage + this device
              const urls = (mediaRows || [])
                .flatMap((r) => [r.image_url, r.voice_url])
                .filter(Boolean);
              if (urls.length > 0) {
                removeMediaFromStorage(urls).catch(() => {});
                removeLocalMedia(urls).catch(() => {});
              }
              clearLocalThread();

              // 3) tell the other person's open chat screen
              if (realtimeChannelRef.current) {
                realtimeChannelRef.current.send({
                  type: 'broadcast',
                  event: 'chat_cleared',
                  payload: { cleared_by: myId },
                });
              }
            } catch (err) {
              console.error('Failed to clear chat:', err);
              Alert.alert('Could not clear chat', err?.message || 'Please try again.');
            } finally {
              clearingRef.current = false;
            }
          },
        },
      ]
    );
  };

  const showComingSoon = () => {
    Alert.alert('Coming Soon', 'This feature will be available in an upcoming update.');
  };

  useEffect(() => {
    initChat();
  }, []);

  useEffect(() => {
    return () => {
      unmountedRef.current = true;
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
        persistMessagesNow();
      }
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      try {
        if (audioRecorder.isRecording) {
          audioRecorder.stop().catch(() => {});
        }
      } catch (e) {}
    };
  }, []);

  useEffect(() => {
    if (!messages || messages.length === 0) return;

    const newestId = messages[messages.length - 1]?.id;

    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      lastMessageIdRef.current = newestId;
      flatListRef.current?.scrollToEnd({ animated: false });
      return;
    }

    if (newestId !== lastMessageIdRef.current) {
      lastMessageIdRef.current = newestId;
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [messages]);

  // Stable callbacks: the message list is memoised, so typing in the input box no longer
  // re-renders every bubble.
  const loadOlderRef = useRef(null);
  loadOlderRef.current = loadOlderMessages;
  const stableLoadOlder = useCallback(() => loadOlderRef.current?.(), []);

  const replyRef = useRef(null);
  replyRef.current = handleMessageReply;
  const stableReply = useCallback((msg) => replyRef.current?.(msg), []);

  const stableLongPress = useCallback((msg) => openActionModalFor(msg), []);
  const stableImagePress = useCallback((uri) => setFullScreenImageUri(uri), []);
  const stableAvatarPress = useCallback(
    (senderId) => {
      if (senderId) navigation.push(PROFILE_ROUTE_NAME, { userId: senderId });
    },
    [navigation]
  );
  const handleListContentSizeChange = useCallback(() => {
    if (isInitialLoad.current) {
      flatListRef.current?.scrollToEnd({ animated: false });
    }
  }, []);

  const isMyMessage = actionMessage && String(actionMessage.sender_id) === String(currentUserId);
  const inputContainerBg = isDark ? 'rgba(30, 30, 30, 0.88)' : 'rgba(241, 241, 241, 0.94)';
  const iconColor = colors.textSecondary || (isDark ? '#aaa' : '#666');
  const headerTopPadding = Math.max(insets.top, 10);
  const dynamicBottomPadding = isKeyboardVisible ? 6 : Math.max(insets.bottom + 4, 10);

  const displayName = otherUserProfile?.full_name || toUserName || 'Chat';
  const displayInitials = getInitials(displayName);

  return (
    <ImageBackground
      source={themeBackground}
      style={styles.backgroundImage}
      resizeMode="cover"
    >
      {/* Dynamic Overlay: transparent in light mode, dimmed in dark mode */}
      <View style={[StyleSheet.absoluteFillObject, { backgroundColor: backgroundOverlay }]} />

      <View style={styles.container}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
        >
          {/* Header */}
          <View
            style={[
              styles.headerBar,
              {
                paddingTop: headerTopPadding,
                backgroundColor: isDark ? 'rgba(10, 10, 10, 0.78)' : 'rgba(255, 255, 255, 0.88)',
                borderBottomColor: colors.border,
              },
            ]}
          >
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.headerContent}
              activeOpacity={0.7}
              onPress={() => toUserId && navigation.push(PROFILE_ROUTE_NAME, { userId: toUserId })}
            >
              {otherUserProfile?.avatar_url ? (
                <Image source={{ uri: otherUserProfile.avatar_url }} style={styles.headerAvatar} />
              ) : (
                <View style={[styles.headerAvatar, styles.avatarFallback, { backgroundColor: BRAND_PINK }]}>
                  <Text style={styles.avatarInitialsText}>{displayInitials}</Text>
                </View>
              )}

              <View style={styles.headerInfo}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={[styles.headerName, { color: colors.text }]} numberOfLines={1}>
                    {displayName}
                  </Text>
                  {otherUserProfile?.is_verified === true && (
                    <VerifiedBadge isVerified badgeSize={14} style={{ marginLeft: 4 }} />
                  )}
                  {isUserLocked && (
                    <Ionicons name="lock-closed" size={13} color={BRAND_PINK} style={{ marginLeft: 4 }} />
                  )}
                </View>

                <Text
                  style={[
                    styles.headerOnline,
                    { color: isOtherUserTyping ? BRAND_PINK : colors.textMuted },
                  ]}
                >
                  {isUserBlocked
                    ? 'Blocked'
                    : isOtherUserTyping
                    ? 'typing...'
                    : isUserOnline(otherUserProfile)
                    ? 'online'
                    : otherUserProfile?.last_seen
                    ? `last seen ${formatTime(otherUserProfile.last_seen)}`
                    : 'offline'}
                </Text>
              </View>
            </TouchableOpacity>

            <View style={styles.headerIconsGroup}>
              <TouchableOpacity onPress={showComingSoon} style={styles.headerIconButton}>
                <Ionicons name="videocam-outline" size={23} color={colors.text} />
              </TouchableOpacity>

              <TouchableOpacity onPress={showComingSoon} style={styles.headerIconButton}>
                <Ionicons name="call-outline" size={21} color={colors.text} />
              </TouchableOpacity>

              <TouchableOpacity onPress={() => setMenuModalVisible(true)} style={styles.headerIconButton}>
                <MaterialIcons name="more-vert" size={23} color={colors.text} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Messages Canvas */}
          <View style={styles.messagesWrapper}>
            <SecurityNoticeBanner isDark={isDark} />

            {loading && (!messages || messages.length === 0) ? (
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                <ActivityIndicator size="small" color={BRAND_PINK} />
              </View>
            ) : (
              <MessageList
                ref={flatListRef}
                messages={messages}
                currentUserId={currentUserId}
                userProfiles={userProfiles}
                colors={colors}
                formatTime={formatTime}
                hasMoreHistory={hasMoreHistory}
                loadingOlder={loadingOlder}
                onLoadOlder={stableLoadOlder}
                onContentSizeChange={handleListContentSizeChange}
                onMessageLongPress={stableLongPress}
                onMessageReply={stableReply}
                onImagePress={stableImagePress}
                onAvatarPress={stableAvatarPress}
                messagesMap={messagesMap}
              />
            )}
          </View>

          {replyTo && (
            <View
              style={[
                styles.replyPreviewBar,
                {
                  backgroundColor: isDark ? 'rgba(26, 26, 26, 0.92)' : 'rgba(255, 255, 255, 0.92)',
                  borderLeftColor: BRAND_PINK,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 12, color: BRAND_PINK, fontWeight: '700' }}>
                  {`Replying to ${replyTo.sender || ''}`}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 13, color: colors.text, marginTop: 2 }}>
                  {replyTo.text}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setReplyTo(null)} style={{ padding: 6 }}>
                <Ionicons name="close" size={18} color={colors.text} />
              </TouchableOpacity>
            </View>
          )}

          {selectedImage && (
            <View style={styles.previewWrapper}>
              <TouchableOpacity activeOpacity={0.9} onPress={() => setFullScreenImageUri(selectedImage.uri)}>
                <Image source={{ uri: selectedImage.uri }} style={styles.widePreviewImage} resizeMode="cover" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSelectedImage(null)} style={styles.removePreviewBtn}>
                <Ionicons name="close-circle" size={24} color="#ff3b30" />
              </TouchableOpacity>
            </View>
          )}

          {showEmojiPicker && (
            <View style={[styles.emojiPickerContainer, { backgroundColor: inputContainerBg }]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.emojiPickerScroll}>
                {INPUT_EMOJIS.map((emoji, index) => (
                  <TouchableOpacity key={index} style={styles.emojiPickerItem} onPress={() => handleSelectEmoji(emoji)}>
                    <Text style={{ fontSize: 20 }}>{emoji}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Input Bar */}
          <View style={[styles.inputOuterWrapper, { paddingBottom: dynamicBottomPadding }]}>
            <View style={[styles.inputContainer, { backgroundColor: inputContainerBg }]}>
              {isRecordingVoice ? (
                <>
                  <TouchableOpacity style={styles.iconButton} onPress={cancelVoiceRecording}>
                    <Ionicons name="trash-outline" size={20} color="#ff3b30" />
                  </TouchableOpacity>

                  <View style={styles.recordingRow}>
                    <View style={styles.recordingDot} />
                    <Text style={[styles.recordingText, { color: colors.text }]}>
                      Recording {formatRecordingDuration(recordingDuration)}
                    </Text>
                  </View>

                  <TouchableOpacity onPress={stopAndSendVoiceRecording} style={styles.actionButton} disabled={isSending}>
                    {isSending ? (
                      <ActivityIndicator size="small" color={BRAND_PINK} />
                    ) : (
                      <Ionicons name="send" size={18} color={BRAND_PINK} />
                    )}
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <TouchableOpacity style={styles.iconButton} onPress={() => setShowEmojiPicker((prev) => !prev)}>
                    <Ionicons name="happy-outline" size={22} color={iconColor} />
                  </TouchableOpacity>

                  <TextInput
                    style={[
                      styles.input,
                      {
                        height: Math.min(84, Math.max(36, inputHeight)),
                        color: colors.text,
                      },
                    ]}
                    value={input}
                    onChangeText={handleInputChange}
                    placeholder={editingMessageId ? 'Edit message...' : isUserBlocked ? 'Unblock user to send message' : 'Message'}
                    placeholderTextColor={colors.textMuted || iconColor}
                    editable={!isUserBlocked}
                    multiline
                    maxHeight={84}
                    textAlignVertical="center"
                    onContentSizeChange={(e) => {
                      const h = e.nativeEvent.contentSize.height;
                      setInputHeight(Math.min(84, Math.max(36, h)));
                    }}
                  />

                  <TouchableOpacity
                    style={styles.iconButton}
                    onPress={handlePickAndUploadImage}
                    disabled={uploadingImage || isUserBlocked}
                  >
                    {uploadingImage ? (
                      <ActivityIndicator size="small" color={BRAND_PINK} />
                    ) : (
                      <Ionicons
                        name="attach-outline"
                        size={24}
                        color={iconColor}
                        style={{ transform: [{ rotate: '45deg' }] }}
                      />
                    )}
                  </TouchableOpacity>
                </>
              )}
            </View>

            {!isRecordingVoice && (
              <TouchableOpacity
                onPress={input.trim().length > 0 || selectedImage ? () => sendMessage() : handleVoicePress}
                style={[styles.floatingActionBtn, { backgroundColor: BRAND_PINK }]}
                disabled={isSending || isUserBlocked}
              >
                {isSending ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : input.trim().length > 0 || selectedImage ? (
                  <Ionicons name="send" size={18} color="#fff" style={{ marginLeft: 2 }} />
                ) : (
                  <Ionicons name="mic" size={21} color="#fff" />
                )}
              </TouchableOpacity>
            )}
          </View>

          {/* 1. VERT_MORE DROPDOWN MENU */}
          <Modal
            visible={menuModalVisible}
            transparent
            animationType="fade"
            onRequestClose={() => setMenuModalVisible(false)}
          >
            <TouchableOpacity
              style={styles.menuBackdrop}
              activeOpacity={1}
              onPress={() => setMenuModalVisible(false)}
            >
              <View style={[styles.menuDropdown, { backgroundColor: colors.surface }]}>
                {/* View Profile */}
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    setMenuModalVisible(false);
                    if (toUserId) navigation.push(PROFILE_ROUTE_NAME, { userId: toUserId });
                  }}
                >
                  <Ionicons name="person-circle-outline" size={20} color={colors.text} style={styles.menuItemIcon} />
                  <Text style={[styles.menuItemText, { color: colors.text }]}>View Profile</Text>
                </TouchableOpacity>

                {/* Lock Chat / User */}
                <TouchableOpacity style={styles.menuItem} onPress={handleToggleChatLock}>
                  <Ionicons
                    name={isUserLocked ? 'lock-open-outline' : 'lock-closed-outline'}
                    size={20}
                    color={colors.text}
                    style={styles.menuItemIcon}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuItemText, { color: colors.text }]}>
                      {isUserLocked ? 'Unlock Chat' : 'Lock Chat'}
                    </Text>
                    <Text style={[styles.menuItemSubText, { color: colors.textSecondary }]}>
                      {isUserLocked ? 'Protected' : 'Protect with Face ID'}
                    </Text>
                  </View>
                </TouchableOpacity>

                {/* Disappearing Messages */}
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    setMenuModalVisible(false);
                    setDisappearingModalVisible(true);
                  }}
                >
                  <Ionicons name="timer-outline" size={20} color={colors.text} style={styles.menuItemIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuItemText, { color: colors.text }]}>Disappearing Messages</Text>
                    <Text style={[styles.menuItemSubText, { color: colors.textSecondary }]}>
                      {disappearingDuration === 'off' ? 'Off' : disappearingDuration}
                    </Text>
                  </View>
                </TouchableOpacity>

                {/* Clear Chat */}
                <TouchableOpacity style={styles.menuItem} onPress={handleClearChatHistory}>
                  <Ionicons name="trash-bin-outline" size={20} color={colors.text} style={styles.menuItemIcon} />
                  <Text style={[styles.menuItemText, { color: colors.text }]}>Clear Chat</Text>
                </TouchableOpacity>

                {/* Block User */}
                <TouchableOpacity
                  style={[styles.menuItem, { borderBottomWidth: 0 }]}
                  onPress={handleToggleBlockUser}
                >
                  <Ionicons
                    name="ban-outline"
                    size={20}
                    color={isUserBlocked ? '#10B981' : '#EF4444'}
                    style={styles.menuItemIcon}
                  />
                  <Text style={[styles.menuItemText, { color: isUserBlocked ? '#10B981' : '#EF4444' }]}>
                    {isUserBlocked ? `Unblock ${displayName}` : `Block ${displayName}`}
                  </Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>

          {/* 2. DISAPPEARING MESSAGES MODAL */}
          <Modal
            visible={disappearingModalVisible}
            transparent
            animationType="slide"
            onRequestClose={() => setDisappearingModalVisible(false)}
          >
            <View style={styles.sheetOverlay}>
              <View style={[styles.sheetContainer, { backgroundColor: colors.surface }]}>
                <View style={styles.sheetHeader}>
                  <Text style={[styles.sheetTitle, { color: colors.text }]}>Disappearing Messages</Text>
                  <TouchableOpacity onPress={() => setDisappearingModalVisible(false)}>
                    <Ionicons name="close" size={24} color={colors.text} />
                  </TouchableOpacity>
                </View>

                <Text style={[styles.sheetDesc, { color: colors.textSecondary }]}>
                  For added privacy, new messages will disappear from this chat for everyone after the chosen period.
                </Text>

                {['off', '24h', '7d', '90d'].map((dur) => (
                  <TouchableOpacity
                    key={dur}
                    style={[
                      styles.optionRow,
                      { borderColor: colors.border },
                      disappearingDuration === dur && {
                        borderColor: BRAND_PINK,
                        backgroundColor: isDark ? '#2E1529' : '#FDF2F8',
                      },
                    ]}
                    onPress={() => handleSelectDisappearingDuration(dur)}
                  >
                    <Text style={[styles.optionLabel, { color: colors.text }]}>
                      {dur === 'off' ? 'Off' : `${dur} timer`}
                    </Text>
                    {disappearingDuration === dur && (
                      <Ionicons name="checkmark-circle" size={22} color={BRAND_PINK} />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </Modal>

          {/* Message Action Sheet */}
          <Modal visible={actionModalVisible} transparent animationType="slide" onRequestClose={() => setActionModalVisible(false)}>
            <TouchableOpacity style={modalStyles.overlay} activeOpacity={1} onPress={() => setActionModalVisible(false)}>
              <TouchableOpacity activeOpacity={1} style={[modalStyles.sheet, { backgroundColor: colors.surface }]}>
                <View style={[modalStyles.reactionBar, { backgroundColor: colors.surfaceSecondary || '#f8f9fa' }]}>
                  {EMOJI_REACTIONS.map((emoji) => (
                    <TouchableOpacity key={emoji} style={modalStyles.emojiButton} onPress={() => handleToggleReaction(emoji)}>
                      <Text style={{ fontSize: 24 }}>{emoji}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={[modalStyles.optionsCard, { backgroundColor: colors.surfaceSecondary || '#f8f9fa' }]}>
                  <TouchableOpacity style={modalStyles.row} onPress={handleCopyAction}>
                    <Text style={[modalStyles.rowText, { color: colors.text }]}>Copy</Text>
                    <Ionicons name="copy-outline" size={20} color={colors.text} />
                  </TouchableOpacity>

                  {isMyMessage && (
                    <>
                      <View style={[modalStyles.divider, { backgroundColor: colors.border || '#eee' }]} />
                      <TouchableOpacity style={modalStyles.row} onPress={handleEditAction}>
                        <Text style={[modalStyles.rowText, { color: colors.text }]}>Edit Message</Text>
                        <Ionicons name="create-outline" size={20} color={colors.text} />
                      </TouchableOpacity>
                    </>
                  )}

                  {isMyMessage && (
                    <>
                      <View style={[modalStyles.divider, { backgroundColor: colors.border || '#eee' }]} />
                      <TouchableOpacity style={modalStyles.row} onPress={handleDeleteAction}>
                        <Text style={[modalStyles.rowText, { color: '#ff3b30' }]}>Delete Message (Unsend)</Text>
                        <Ionicons name="trash-outline" size={20} color="#ff3b30" />
                      </TouchableOpacity>
                    </>
                  )}
                </View>

                <TouchableOpacity style={[modalStyles.cancelButton, { backgroundColor: colors.surfaceSecondary || '#f8f9fa' }]} onPress={() => setActionModalVisible(false)}>
                  <Text style={[modalStyles.cancelText, { color: colors.text }]}>Cancel</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            </TouchableOpacity>
          </Modal>

          {/* Fullscreen Image View */}
          <Modal
            visible={Boolean(fullScreenImageUri)}
            transparent={true}
            animationType="fade"
            onRequestClose={() => setFullScreenImageUri(null)}
          >
            <View style={styles.fullScreenOverlay}>
              <TouchableOpacity style={styles.fullScreenCloseBtn} onPress={() => setFullScreenImageUri(null)}>
                <Ionicons name="close" size={30} color="#fff" />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={1}
                style={styles.fullScreenBackdropTouch}
                onPress={() => setFullScreenImageUri(null)}
              >
                {fullScreenImageUri && (
                  <Image
                    source={{ uri: fullScreenImageUri }}
                    style={styles.fullScreenImage}
                    resizeMode="contain"
                  />
                )}
              </TouchableOpacity>
            </View>
          </Modal>
        </KeyboardAvoidingView>
      </View>
    </ImageBackground>
  );
};

const modalStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { paddingHorizontal: 16, paddingBottom: 24, paddingTop: 12, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  reactionBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 10,
    borderRadius: 20,
    marginBottom: 12,
  },
  emojiButton: { padding: 6 },
  optionsCard: { borderRadius: 16, overflow: 'hidden', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 16 },
  rowText: { fontSize: 16, fontWeight: '500' },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
  cancelButton: { borderRadius: 16, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 16, fontWeight: '700' },
});

const styles = StyleSheet.create({
  backgroundImage: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    padding: 6,
    marginRight: 4,
  },
  headerContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginRight: 10,
  },
  avatarFallback: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarInitialsText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  headerInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  headerName: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerOnline: {
    fontSize: 12,
    marginTop: 1,
  },
  headerIconsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerIconButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  messagesWrapper: {
    flex: 1,
    paddingHorizontal: CHAT_HORIZONTAL_PADDING,
  },
  messagesContent: {
    paddingTop: 6,
    paddingBottom: 10,
  },
  securityNoticeWrapper: {
    width: '100%',
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 12,
    zIndex: 10,
  },
  securityNoticeCentered: {
    marginVertical: 0,
  },
  securityNoticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 0.5,
    maxWidth: '92%',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
  },
  securityLockIcon: {
    marginRight: 6,
    alignSelf: 'center',
  },
  securityNoticeText: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    flexShrink: 1,
    fontWeight: '500',
  },
  loadEarlierButton: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  loadEarlierText: {
    fontSize: 12,
    fontWeight: '600',
  },
  recordingRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ff3b30',
    marginRight: 6,
  },
  recordingText: {
    fontSize: 14,
    fontWeight: '600',
  },
  previewWrapper: {
    position: 'relative',
    marginHorizontal: 12,
    marginVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
  },
  widePreviewImage: {
    width: SCREEN_WIDTH - 24,
    height: 180,
    borderRadius: 12,
  },
  removePreviewBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 12,
  },
  emojiPickerContainer: {
    marginHorizontal: 10,
    borderRadius: 14,
    paddingVertical: 4,
    marginBottom: 4,
  },
  emojiPickerScroll: { paddingHorizontal: 6, alignItems: 'center' },
  emojiPickerItem: { paddingHorizontal: 6, paddingVertical: 4 },
  inputOuterWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 6,
    paddingTop: 4,
  },
  inputContainer: {
    flex: 1,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 44,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    fontSize: 16,
    lineHeight: 20,
    paddingHorizontal: 8,
    paddingTop: Platform.OS === 'ios' ? 8 : 4,
    paddingBottom: Platform.OS === 'ios' ? 8 : 4,
  },
  iconButton: {
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionButton: {
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  floatingActionBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
    marginBottom: 2,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  replyPreviewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderLeftWidth: 4,
    marginHorizontal: 8,
    marginBottom: 4,
    borderRadius: 4,
  },
  fullScreenOverlay: {
    flex: 1,
    backgroundColor: 'black',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullScreenCloseBtn: {
    position: 'absolute',
    top: 45,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  fullScreenBackdropTouch: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullScreenImage: {
    width: SCREEN_WIDTH,
    height: '100%',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.15)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: Platform.OS === 'ios' ? 52 : 36,
    paddingRight: 12,
  },
  menuDropdown: {
    width: 230,
    borderRadius: 14,
    paddingVertical: 6,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
  },
  menuItemIcon: {
    marginRight: 12,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '600',
  },
  menuItemSubText: {
    fontSize: 11,
    marginTop: 2,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 36,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  sheetDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 20,
  },
  optionRow: {
    flexDirection: 'row',
    width: '100%',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  optionLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
});

export default ChatScreen;