// ChatListScreen.js
import React, { useEffect, useCallback, useState, useRef, memo, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  RefreshControl,
  Modal,
  Alert,
  InteractionManager,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import Animated from 'react-native-reanimated';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import { usePressScale } from '../Reanimated/chatReanimated';
import { useChatStore } from '../zustand/chatZustand';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../confi/supabase';
import {
  initChatDb,
  getCachedConversations,
  cacheConversations,
  getCachedMessages,
  deleteCachedThread,
} from '../Sqlite/chatSqlite';
import {
  setConversationsForUser,
  getConversationsForUser,
  setMessagesForOther,
  getMessagesForOther,
} from '../ChatlocalCache';
import { getCurrentOpenChat } from '../utils/chatState';
import { removeMediaFromStorage, removeLocalMedia } from '../utils/chatMedia';

const PROFILE_ROUTE_NAME = 'UserProfile';
const BRAND_PINK = '#e546b3';

// How many of the newest messages (across all chats) one request pulls to find each chat's last
// message. Chats that have nothing in this window get a tiny follow-up query.
const RECENT_MESSAGES_WINDOW = 300;
// Only the newest chats get their message cache warmed into memory (instant open).
const HYDRATE_TOP_THREADS = 6;
const LAST_MESSAGE_COLUMNS =
  'id,chat_id,sender_id,recipient_id,text,image_url,voice_url,is_read,is_deleted,created_at';

// Module-level so the list rows receive the same function every render and can stay memoised.
const formatChatTime = (ts) =>
  ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

// ==========================================
// CONVERSATION SKELETON ROW (Prevents Flash)
// ==========================================
function ChatSkeletonRow({ colors }) {
  const shimmerBg = colors.surfaceSecondary || '#E8E8E8';

  return (
    <View style={[styles.chatItem, { borderBottomColor: colors.border }]}>
      <View style={[styles.avatar, { backgroundColor: shimmerBg }]} />
      <View style={styles.chatInfo}>
        <View style={{ height: 16, width: '45%', borderRadius: 4, backgroundColor: shimmerBg, marginBottom: 8 }} />
        <View style={{ height: 13, width: '70%', borderRadius: 4, backgroundColor: shimmerBg }} />
      </View>
      <View style={styles.rightColumn}>
        <View style={{ height: 12, width: 36, borderRadius: 4, backgroundColor: shimmerBg }} />
      </View>
    </View>
  );
}

// ==========================================
// CONVERSATION ITEM ROW (WhatsApp Layout)
// ==========================================
const ConversationRow = memo(function ConversationRow({
  item,
  unreadCount,
  styles,
  colors,
  formatTime,
  onPress,
  onPressAvatar,
  onLongPress,
}) {
  const { style, onPressIn, onPressOut } = usePressScale();

  const renderLastMessageContent = () => {
    if (item.isTyping) {
      return (
        <Text style={[styles.typingText, { color: BRAND_PINK }]} numberOfLines={1}>
          typing...
        </Text>
      );
    }

    if (item.is_deleted) {
      return (
        <View style={styles.lastMsgRow}>
          <Ionicons name="ban-outline" size={13} color={colors.textSecondary || '#888'} style={{ marginRight: 4 }} />
          <Text style={[styles.deletedMsg, { color: colors.textSecondary || '#888' }]} numberOfLines={1}>
            {item.isLastFromMe ? 'You unsent a message' : 'This message was unsent'}
          </Text>
        </View>
      );
    }

    const hasImage = Boolean(item.lastImage);
    const hasVoice = Boolean(item.lastVoice);
    const hasText = Boolean(item.lastMessage && item.lastMessage.trim().length > 0);

    if (!hasImage && !hasVoice && !hasText) {
      return null;
    }

    return (
      <View style={styles.lastMsgRow}>
        {item.isLastFromMe && (
          <Ionicons
            name="checkmark-done"
            size={15}
            color={item.is_read ? '#34B7F1' : colors.textSecondary || '#999'}
            style={{ marginRight: 4 }}
          />
        )}

        {hasImage && (
          <Ionicons
            name="camera"
            size={14}
            color={colors.textSecondary || '#777'}
            style={styles.mediaIcon}
          />
        )}

        {hasVoice && (
          <Ionicons
            name="mic"
            size={14}
            color={colors.textSecondary || '#777'}
            style={styles.mediaIcon}
          />
        )}

        <Text style={[styles.lastMsg, { color: colors.textSecondary || '#666' }]} numberOfLines={1}>
          {hasText
            ? item.lastMessage
            : hasImage
            ? 'Photo'
            : hasVoice
            ? 'Voice message'
            : ''}
        </Text>
      </View>
    );
  };

  return (
    <Animated.View style={style}>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => onPress?.(item.otherId, item.full_name)}
        onLongPress={() => onLongPress?.(item)}
        delayLongPress={350}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={[styles.chatItem, { borderBottomColor: colors.border }]}
      >
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => onPressAvatar?.(item.otherId)}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Image source={{ uri: item.avatar_url }} style={styles.avatar} />
        </TouchableOpacity>

        <View style={styles.chatInfo}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
            {item.full_name}
          </Text>
          {renderLastMessageContent()}
        </View>

        <View style={styles.rightColumn}>
          {formatTime && item.lastTime && (
            <Text
              style={[
                styles.time,
                { color: unreadCount > 0 ? BRAND_PINK : colors.textSecondary || '#999' },
              ]}
            >
              {formatTime(item.lastTime)}
            </Text>
          )}

          {unreadCount > 0 && (
            <View style={[styles.unreadBadge, { backgroundColor: BRAND_PINK }]}>
              <Text style={styles.unreadBadgeText}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
});

// ==========================================
// FLASH LIST WRAPPERS
// ==========================================
export function ConversationList({
  conversations,
  unreadCounts,
  styles,
  colors,
  formatTime,
  onPressConversation,
  onPressAvatar,
  onLongPressConversation,
  refreshControl,
  ListFooterComponent,
}) {
  const renderItem = useCallback(
    ({ item }) => (
      <ConversationRow
        item={item}
        unreadCount={unreadCounts?.[item.id] || 0}
        styles={styles}
        colors={colors}
        formatTime={formatTime}
        onPress={onPressConversation}
        onPressAvatar={onPressAvatar}
        onLongPress={onLongPressConversation}
      />
    ),
    [
      unreadCounts,
      styles,
      colors,
      formatTime,
      onPressConversation,
      onPressAvatar,
      onLongPressConversation,
    ]
  );

  const extraData = useMemo(() => ({ unreadCounts, colors }), [unreadCounts, colors]);

  return (
    <FlashList
      data={conversations || []}
      extraData={extraData}
      keyExtractor={conversationKeyExtractor}
      estimatedItemSize={76}
      renderItem={renderItem}
      refreshControl={refreshControl}
      ListFooterComponent={ListFooterComponent}
    />
  );
}

const conversationKeyExtractor = (item) => String(item.id);

export function SearchResultsList({ results, styles, colors, onPressResult, onPressAvatar }) {
  return (
    <FlashList
      data={results || []}
      keyExtractor={(item) => String(item.id)}
      estimatedItemSize={72}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => (
        <ConversationRow
          item={item}
          unreadCount={0}
          styles={styles}
          colors={colors}
          onPress={onPressResult}
          onPressAvatar={onPressAvatar}
        />
      )}
    />
  );
}

// ==========================================
// TOP HEADER
// ==========================================
function ChatListHeader({
  isSearching,
  isOffline,
  isDark,
  colors,
  searchQuery,
  onChangeSearchQuery,
  onStartSearch,
  onCancelSearch,
  onPressNewChat,
  onPressMenu,
}) {
  if (isSearching) {
    return (
      <View style={[headerStyles.headerContainer, { backgroundColor: colors.surface }]}>
        <TouchableOpacity onPress={onCancelSearch} style={headerStyles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>

        <View style={[headerStyles.searchWrapper, { backgroundColor: colors.surfaceSecondary || '#f1f1f1' }]}>
          <Ionicons name="search" size={18} color={colors.textSecondary} style={{ marginRight: 8 }} />
          <TextInput
            placeholder="Search chats..."
            placeholderTextColor={colors.textSecondary}
            value={searchQuery}
            onChangeText={onChangeSearchQuery}
            autoFocus
            style={[headerStyles.searchInput, { color: colors.text }]}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => onChangeSearchQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={[headerStyles.headerContainer, { backgroundColor: colors.surface }]}>
      {isOffline ? (
        <View style={headerStyles.offlineHeaderTitleContainer}>
          <Text style={[headerStyles.offlineText, { color: isDark ? '#FFFFFF' : '#000000' }]}>
            Waiting for Connection
          </Text>
        </View>
      ) : (
        <Text style={[headerStyles.title, { color: colors.text }]}>Chats</Text>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TouchableOpacity onPress={onStartSearch} style={headerStyles.iconBtn}>
          <Ionicons name="search" size={22} color={colors.text} />
        </TouchableOpacity>

        {onPressNewChat && (
          <TouchableOpacity onPress={onPressNewChat} style={headerStyles.iconBtn}>
            <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.text} />
          </TouchableOpacity>
        )}

        <TouchableOpacity onPress={onPressMenu} style={headerStyles.iconBtn}>
          <MaterialIcons name="more-vert" size={24} color={colors.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ==========================================
// MAIN SCREEN COMPONENT
// ==========================================
export default function ChatListScreen({ navigation }) {
  const { colors, isDark } = useTheme();
  const isSearching = useChatStore((s) => s.isSearching);
  const setIsSearching = useChatStore((s) => s.setIsSearching);
  const searchQuery = useChatStore((s) => s.searchQuery);
  const setSearchQuery = useChatStore((s) => s.setSearchQuery);

  const [conversations, setConversations] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [isInitialCheckDone, setIsInitialCheckDone] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);

  // New Chat modal (Searches users via database only, NO CONTACTS)
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState('');
  const [appUsers, setAppUsers] = useState([]);
  const [appUsersLoading, setAppUsersLoading] = useState(false);

  // Vert Menu & Privacy Settings States
  const [menuModalVisible, setMenuModalVisible] = useState(false);
  const [privacyModalVisible, setPrivacyModalVisible] = useState(false);
  const [activePrivacyTab, setActivePrivacyTab] = useState('lock'); // 'lock' | 'disappearing' | 'blocked'
  const [chatLockEnabled, setChatLockEnabled] = useState(false);
  const [disappearingDuration, setDisappearingDuration] = useState('off'); // 'off' | '24h' | '7d' | '90d'
  const [blockedUsers, setBlockedUsers] = useState([]);

  const typingTimeoutsRef = useRef({});

  useEffect(() => {
    // Load local privacy preferences
    (async () => {
      try {
        const lockVal = await AsyncStorage.getItem('fastme_chat_lock_enabled');
        if (lockVal) setChatLockEnabled(lockVal === 'true');

        const timerVal = await AsyncStorage.getItem('fastme_disappearing_messages');
        if (timerVal) setDisappearingDuration(timerVal);

        const blockedVal = await AsyncStorage.getItem('fastme_blocked_chats');
        if (blockedVal) setBlockedUsers(JSON.parse(blockedVal));
      } catch (e) {}
    })();

    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(!state.isConnected || state.isInternetReachable === false);
    });

    NetInfo.fetch().then((state) => {
      setIsOffline(!state.isConnected || state.isInternetReachable === false);
    });

    return () => unsubscribe();
  }, []);

  const userIdRef = useRef(null);
  const isOfflineRef = useRef(false);
  const conversationsRef = useRef([]);
  conversationsRef.current = conversations;
  const reloadTimerRef = useRef(null);
  const loadSeqRef = useRef(0);
  const hydratedThreadsRef = useRef(new Set());

  useEffect(() => {
    isOfflineRef.current = isOffline;
  }, [isOffline]);

  // Warm the in-memory message cache for the newest chats once per session, after the list has
  // been drawn. Opening one of them then paints instantly. (It used to re-read every thread from
  // SQLite and rewrite AsyncStorage on every single list refresh.)
  const hydrateRecentThreads = useCallback((userId, convos) => {
    InteractionManager.runAfterInteractions(async () => {
      try {
        await initChatDb();
        for (const conv of convos.slice(0, HYDRATE_TOP_THREADS)) {
          const otherId = conv?.otherId;
          if (!otherId || hydratedThreadsRef.current.has(String(otherId))) continue;
          hydratedThreadsRef.current.add(String(otherId));
          const existing = getMessagesForOther(otherId);
          if (Array.isArray(existing) && existing.length > 0) continue;
          const cached = await getCachedMessages(userId, otherId, 30);
          if (cached.length > 0) setMessagesForOther(otherId, cached);
        }
      } catch (e) {}
    });
  }, []);

  // Two round trips total, however many chats there are:
  //   1) chats + recent messages + unread rows, in parallel
  //   2) profiles of the other people (one query)
  // (It used to be 2 queries per chat, plus a network probe, plus a second session lookup.)
  const loadConversations = useCallback(async () => {
    const userId = userIdRef.current;
    if (!userId) return;
    if (isOfflineRef.current) {
      setIsInitialCheckDone(true);
      return;
    }

    const seq = ++loadSeqRef.current;

    try {
      const [chatsRes, recentRes, unreadRes] = await Promise.all([
        supabase
          .from('chats')
          .select('id,user_one,user_two')
          .or(`user_one.eq.${userId},user_two.eq.${userId}`),
        supabase
          .from('chat_messages')
          .select(LAST_MESSAGE_COLUMNS)
          .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
          .order('created_at', { ascending: false })
          .limit(RECENT_MESSAGES_WINDOW),
        supabase
          .from('chat_messages')
          .select('chat_id')
          .eq('recipient_id', userId)
          .eq('is_read', false)
          .eq('is_deleted', false),
      ]);

      if (chatsRes.error) return;

      const myChats = chatsRes.data || [];
      const otherIdOf = (chat) =>
        String(chat.user_one) === String(userId) ? chat.user_two : chat.user_one;

      // newest message per chat (the window is already newest-first)
      const lastByChat = new Map();
      for (const m of recentRes.data || []) {
        const key = String(m.chat_id);
        if (!lastByChat.has(key)) lastByChat.set(key, m);
      }

      // chats with nothing in the window: ask for their last message directly
      const missing = myChats.filter((c) => !lastByChat.has(String(c.id)));
      const emptyOtherIds = [];
      if (missing.length > 0) {
        const extra = await Promise.all(
          missing.map((c) =>
            supabase
              .from('chat_messages')
              .select(LAST_MESSAGE_COLUMNS)
              .eq('chat_id', c.id)
              .order('created_at', { ascending: false })
              .limit(1)
          )
        );
        extra.forEach((res, i) => {
          const m = res.data?.[0];
          if (m) lastByChat.set(String(missing[i].id), m);
          else if (!res.error) emptyOtherIds.push(otherIdOf(missing[i]));
        });
      }

      const otherIds = myChats.map(otherIdOf);
      const profileMap = new Map();
      if (otherIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id,full_name,avatar_url')
          .in('id', otherIds);
        (profiles || []).forEach((p) => profileMap.set(String(p.id), p));
      }

      if (seq !== loadSeqRef.current) return; // a newer refresh already won

      const convoItems = myChats.map((chat) => {
        const otherId = otherIdOf(chat);
        const lastMsg = lastByChat.get(String(chat.id)) || null;
        const profile = profileMap.get(String(otherId));
        const fullName = profile?.full_name || 'User';
        return {
          id: chat.id,
          otherId,
          full_name: fullName,
          avatar_url:
            profile?.avatar_url ||
            `https://ui-avatars.com/api/?name=${encodeURIComponent(fullName)}`,
          lastMessage: lastMsg?.text || '',
          lastImage: lastMsg?.image_url || null,
          lastVoice: lastMsg?.voice_url || null,
          lastTime: lastMsg?.created_at || null,
          lastMessageId: lastMsg ? String(lastMsg.id) : null,
          isLastFromMe: lastMsg ? String(lastMsg.sender_id) === String(userId) : false,
          is_read: lastMsg?.is_read || false,
          is_deleted: lastMsg?.is_deleted || false,
          isTyping: false,
        };
      });

      convoItems.sort((a, b) => {
        const ta = a.lastTime ? new Date(a.lastTime).getTime() : 0;
        const tb = b.lastTime ? new Date(b.lastTime).getTime() : 0;
        return tb - ta;
      });

      const counts = {};
      (unreadRes.data || []).forEach((m) => {
        counts[m.chat_id] = (counts[m.chat_id] || 0) + 1;
      });

      setConversations(convoItems);
      setUnreadCounts(counts);

      // A chat that is empty on the server (e.g. the other person cleared it while we were
      // offline) must not keep old messages on this device.
      emptyOtherIds.forEach((otherId) => {
        setMessagesForOther(otherId, []);
        deleteCachedThread(userId, otherId).catch(() => {});
        AsyncStorage.removeItem(`chat_messages:${otherId}`).catch(() => {});
      });

      hydrateRecentThreads(userId, convoItems);
    } catch (err) {
      // keep whatever is on screen
    } finally {
      setIsInitialCheckDone(true);
    }
  }, [hydrateRecentThreads]);

  const scheduleReload = useCallback(
    (delay = 700) => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = setTimeout(() => {
        reloadTimerRef.current = null;
        loadConversations();
      }, delay);
    },
    [loadConversations]
  );

  // A new message only changes one row: patch it in place instead of re-querying everything.
  const applyIncomingMessage = useCallback(
    (msg) => {
      const userId = userIdRef.current;
      if (!userId || !msg) return;

      const fromMe = String(msg.sender_id) === String(userId);
      const otherId = String(fromMe ? msg.recipient_id : msg.sender_id);
      const known = conversationsRef.current.some((c) => String(c.otherId) === otherId);

      if (!known) {
        scheduleReload(150); // brand-new chat: need its profile
        return;
      }

      setConversations((prev) => {
        const idx = prev.findIndex((c) => String(c.otherId) === otherId);
        if (idx === -1) return prev;
        const updated = {
          ...prev[idx],
          lastMessage: msg.text || '',
          lastImage: msg.image_url || null,
          lastVoice: msg.voice_url || null,
          lastTime: msg.created_at,
          lastMessageId: String(msg.id),
          isLastFromMe: fromMe,
          is_read: Boolean(msg.is_read),
          is_deleted: Boolean(msg.is_deleted),
          isTyping: false,
        };
        return [updated, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });

      const chatIsOpen = String(getCurrentOpenChat()) === otherId;
      if (!fromMe && !msg.is_read && !msg.is_deleted && !chatIsOpen) {
        setUnreadCounts((prev) => ({ ...prev, [msg.chat_id]: (prev[msg.chat_id] || 0) + 1 }));
      }
    },
    [scheduleReload]
  );

  // Read ticks / edits / unsend on a message *I* sent: only matters if it is the preview line.
  const applyOwnMessageUpdate = useCallback((msg) => {
    if (!msg) return;
    const id = String(msg.id);
    if (!conversationsRef.current.some((c) => c.lastMessageId === id)) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.lastMessageId === id
          ? {
              ...c,
              lastMessage: msg.text || '',
              lastImage: msg.image_url || null,
              lastVoice: msg.voice_url || null,
              is_read: Boolean(msg.is_read),
              is_deleted: Boolean(msg.is_deleted),
            }
          : c
      )
    );
  }, []);

  // Single place that persists the list (memory + SQLite), debounced.
  useEffect(() => {
    const userId = userIdRef.current;
    if (!userId || !isInitialCheckDone) return undefined;
    const handle = setTimeout(() => {
      const clean = conversations.map((c) => (c.isTyping ? { ...c, isTyping: false } : c));
      setConversationsForUser(userId, clean);
      cacheConversations(userId, clean).catch(() => {});
    }, 800);
    return () => clearTimeout(handle);
  }, [conversations, isInitialCheckDone]);

  useEffect(() => {
    let cancelled = false;
    let channel = null;

    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const userId = session?.user?.id;
        if (!userId) {
          setIsInitialCheckDone(true);
          return;
        }
        userIdRef.current = userId;

        // 1) paint from cache straight away: memory first, SQLite second
        let cached = getConversationsForUser(userId);
        if (!cached || cached.length === 0) {
          try {
            await initChatDb();
            cached = await getCachedConversations(userId);
          } catch (e) {}
        }
        if (cancelled) return;
        if (Array.isArray(cached) && cached.length > 0) {
          setConversations(cached);
          setConversationsForUser(userId, cached);
        }

        // 2) start listening and fetch at the same time (don't wait for the fetch to subscribe)
        const table = { schema: 'public', table: 'chat_messages' };
        channel = supabase
          .channel(`chatlist-global-${userId}`)
          .on(
            'postgres_changes',
            { event: 'INSERT', ...table, filter: `recipient_id=eq.${userId}` },
            (payload) => applyIncomingMessage(payload.new)
          )
          .on(
            'postgres_changes',
            { event: 'INSERT', ...table, filter: `sender_id=eq.${userId}` },
            (payload) => applyIncomingMessage(payload.new)
          )
          .on(
            'postgres_changes',
            { event: 'UPDATE', ...table, filter: `recipient_id=eq.${userId}` },
            () => scheduleReload(600) // read state / unsend by the other person: recount
          )
          .on(
            'postgres_changes',
            { event: 'UPDATE', ...table, filter: `sender_id=eq.${userId}` },
            (payload) => applyOwnMessageUpdate(payload.new)
          )
          // Clear chat / delete conversation / expired media (Supabase cannot filter DELETE events)
          .on('postgres_changes', { event: 'DELETE', ...table }, () => scheduleReload(900))
          .on('broadcast', { event: 'typing' }, (payload) => {
            const senderId = payload?.payload?.sender_id;
            const isTyping = payload?.payload?.isTyping;
            if (!senderId) return;

            setConversations((prev) =>
              prev.map((c) => (String(c.otherId) === String(senderId) ? { ...c, isTyping } : c))
            );

            if (isTyping) {
              if (typingTimeoutsRef.current[senderId])
                clearTimeout(typingTimeoutsRef.current[senderId]);
              typingTimeoutsRef.current[senderId] = setTimeout(() => {
                setConversations((prev) =>
                  prev.map((c) =>
                    String(c.otherId) === String(senderId) ? { ...c, isTyping: false } : c
                  )
                );
              }, 3000);
            }
          })
          .subscribe();

        loadConversations();
      } catch (e) {
        setIsInitialCheckDone(true);
      }
    })();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel).catch(() => {});
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      Object.values(typingTimeoutsRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadConversations();
    setRefreshing(false);
  }, [loadConversations]);

  const searchRequestIdRef = useRef(0);

  useEffect(() => {
    if (!isSearching) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    const query = searchQuery.trim();
    if (!query) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    setSearchLoading(true);
    const requestId = ++searchRequestIdRef.current;

    const handle = setTimeout(async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const userId = session?.user?.id;

        const { data, error } = await supabase
          .from('profiles')
          .select('id,full_name,avatar_url')
          .ilike('full_name', `%${query}%`)
          .neq('id', userId || '')
          .limit(20);

        if (requestId !== searchRequestIdRef.current) return;
        if (error) {
          setSearchResults([]);
          return;
        }

        setSearchResults(
          (data || []).map((p) => ({
            id: p.id,
            otherId: p.id,
            full_name: p.full_name || 'User',
            avatar_url:
              p.avatar_url ||
              `https://ui-avatars.com/api/?name=${encodeURIComponent(p.full_name || 'User')}`,
          }))
        );
      } catch (e) {
        if (requestId === searchRequestIdRef.current) setSearchResults([]);
      } finally {
        if (requestId === searchRequestIdRef.current) setSearchLoading(false);
      }
    }, 300);

    return () => clearTimeout(handle);
  }, [searchQuery, isSearching]);

  // Load platform users for "New Chat" without requiring device contact permissions
  const loadAppUsers = useCallback(async (query = '') => {
    setAppUsersLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const userId = session?.user?.id;

      let req = supabase
        .from('profiles')
        .select('id,full_name,avatar_url,profession,is_verified')
        .neq('id', userId || '')
        .limit(25);

      if (query.trim()) {
        req = req.ilike('full_name', `%${query.trim()}%`);
      }

      const { data, error } = await req;
      if (error) throw error;
      setAppUsers(data || []);
    } catch (e) {
      setAppUsers([]);
    } finally {
      setAppUsersLoading(false);
    }
  }, []);

  const handleOpenNewChat = () => {
    setNewChatSearch('');
    setShowNewChatModal(true);
    loadAppUsers('');
  };

  const handleToggleChatLock = async () => {
    const nextVal = !chatLockEnabled;
    setChatLockEnabled(nextVal);
    await AsyncStorage.setItem('fastme_chat_lock_enabled', String(nextVal));
    Alert.alert(
      nextVal ? 'Chat Lock Enabled' : 'Chat Lock Disabled',
      nextVal
        ? 'Chats will now require Face ID / Passcode to open.'
        : 'Chat protection has been turned off.'
    );
  };

  const handleSelectDisappearingDuration = async (val) => {
    setDisappearingDuration(val);
    await AsyncStorage.setItem('fastme_disappearing_messages', val);
    Alert.alert(
      'Disappearing Messages',
      val === 'off'
        ? 'Disappearing messages turned off.'
        : `New messages will disappear automatically after ${val}.`
    );
  };

  const handleConversationPress = useCallback(
    (otherId, name) => {
      if (!otherId) return;
      const initialMessages = getMessagesForOther(otherId) || [];
      navigation.navigate('ChatScreen', {
        with: otherId,
        name,
        initialMessages,
      });
    },
    [navigation]
  );

  const handleAvatarPress = useCallback(
    (otherId) => {
      if (!otherId) return;
      navigation.push(PROFILE_ROUTE_NAME, { userId: otherId });
    },
    [navigation]
  );

  const handleDeleteConversation = useCallback(
    (item) => {
      Alert.alert(
        'Delete Conversation',
        `Delete your chat with ${item.full_name}? This cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              const userId = userIdRef.current;
              const chatId = item.id;
              const otherId = item.otherId;
              if (!userId) return;

              // instant feedback
              setConversations((prev) => prev.filter((c) => String(c.id) !== String(chatId)));
              setUnreadCounts((prev) => {
                const updated = { ...prev };
                delete updated[chatId];
                return updated;
              });

              try {
                // remember which files to remove from storage before the rows disappear
                const { data: mediaRows } = await supabase
                  .from('chat_messages')
                  .select('image_url,voice_url')
                  .eq('chat_id', chatId)
                  .or('image_url.not.is.null,voice_url.not.is.null');

                // supabase-js does not throw on failure: the error has to be checked
                const { error: msgErr } = await supabase
                  .from('chat_messages')
                  .delete()
                  .eq('chat_id', chatId);
                if (msgErr) throw msgErr;

                const { error: chatErr } = await supabase.from('chats').delete().eq('id', chatId);
                if (chatErr) throw chatErr;

                const urls = (mediaRows || [])
                  .flatMap((r) => [r.image_url, r.voice_url])
                  .filter(Boolean);
                removeMediaFromStorage(urls).catch(() => {});
                removeLocalMedia(urls).catch(() => {});

                if (otherId) {
                  setMessagesForOther(otherId, []);
                  deleteCachedThread(userId, otherId).catch(() => {});
                  AsyncStorage.removeItem(`chat_messages:${otherId}`).catch(() => {});
                }
              } catch (err) {
                Alert.alert('Error', 'Failed to delete conversation.');
                scheduleReload(0);
              }
            },
          },
        ]
      );
    },
    [scheduleReload]
  );

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <ChatListHeader
        isSearching={isSearching}
        isOffline={isOffline}
        isDark={isDark}
        colors={colors}
        searchQuery={searchQuery}
        onChangeSearchQuery={setSearchQuery}
        onStartSearch={() => setIsSearching(true)}
        onCancelSearch={() => {
          setIsSearching(false);
          setSearchQuery('');
        }}
        onPressNewChat={handleOpenNewChat}
        onPressMenu={() => setMenuModalVisible(true)}
      />

      {isSearching ? (
        searchLoading && searchResults.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={BRAND_PINK} />
          </View>
        ) : searchQuery.trim() && searchResults.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', paddingTop: 40, paddingHorizontal: 20 }}>
            <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
              No users found for "{searchQuery.trim()}"
            </Text>
          </View>
        ) : (
          <SearchResultsList
            results={searchResults}
            styles={styles}
            colors={colors}
            onPressResult={handleConversationPress}
            onPressAvatar={handleAvatarPress}
          />
        )
      ) : !isInitialCheckDone && conversations.length === 0 ? (
        <View style={{ flex: 1, paddingVertical: 6 }}>
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <ChatSkeletonRow key={k} colors={colors} />
          ))}
        </View>
      ) : conversations.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
            You have no conversations yet. Tap the chat button to begin.
          </Text>
        </View>
      ) : (
        <ConversationList
          conversations={conversations}
          unreadCounts={unreadCounts}
          styles={styles}
          colors={colors}
          formatTime={formatChatTime}
          onPressConversation={handleConversationPress}
          onPressAvatar={handleAvatarPress}
          onLongPressConversation={handleDeleteConversation}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={BRAND_PINK}
            />
          }
        />
      )}

      {/* Floating Action Button */}
      {!isSearching && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: BRAND_PINK }]}
          activeOpacity={0.85}
          onPress={handleOpenNewChat}
        >
          <Ionicons name="chatbubble-ellipses" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      )}

      {/* 1. TOP VERT MORE DROPDOWN MENU */}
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
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuModalVisible(false);
                setActivePrivacyTab('lock');
                setPrivacyModalVisible(true);
              }}
            >
              <Ionicons name="finger-print-outline" size={20} color={colors.text} style={styles.menuItemIcon} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.menuItemText, { color: colors.text }]}>Chat Lock</Text>
                <Text style={[styles.menuItemSubText, { color: colors.textSecondary }]}>
                  {chatLockEnabled ? 'On' : 'Off'}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuModalVisible(false);
                setActivePrivacyTab('disappearing');
                setPrivacyModalVisible(true);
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

            <TouchableOpacity
              style={[styles.menuItem, { borderBottomWidth: 0 }]}
              onPress={() => {
                setMenuModalVisible(false);
                setActivePrivacyTab('blocked');
                setPrivacyModalVisible(true);
              }}
            >
              <Ionicons name="ban-outline" size={20} color="#EF4444" style={styles.menuItemIcon} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.menuItemText, { color: '#EF4444' }]}>Blocked Chats</Text>
                <Text style={[styles.menuItemSubText, { color: colors.textSecondary }]}>
                  {blockedUsers.length} blocked
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 2. CHAT PRIVACY & SECURITY SETTINGS BOTTOM SHEET */}
      <Modal
        visible={privacyModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPrivacyModalVisible(false)}
      >
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheetContainer, { backgroundColor: colors.surface }]}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                {activePrivacyTab === 'lock'
                  ? 'Chat Lock'
                  : activePrivacyTab === 'disappearing'
                  ? 'Disappearing Messages'
                  : 'Blocked Contacts'}
              </Text>
              <TouchableOpacity onPress={() => setPrivacyModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            {/* TAB: CHAT LOCK */}
            {activePrivacyTab === 'lock' && (
              <View style={styles.sheetBody}>
                <View style={styles.lockIconContainer}>
                  <Ionicons name="lock-closed" size={54} color={BRAND_PINK} />
                </View>
                <Text style={[styles.sheetDesc, { color: colors.textSecondary }]}>
                  Keep your chats locked and hidden. Use Face ID, Fingerprint, or your device passcode to open chats.
                </Text>
                <TouchableOpacity
                  style={[styles.primaryActionBtn, { backgroundColor: BRAND_PINK }]}
                  onPress={handleToggleChatLock}
                >
                  <Text style={styles.primaryActionBtnText}>
                    {chatLockEnabled ? 'Disable Chat Lock' : 'Enable Face ID / Fingerprint'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* TAB: DISAPPEARING MESSAGES */}
            {activePrivacyTab === 'disappearing' && (
              <View style={styles.sheetBody}>
                <Text style={[styles.sheetDesc, { color: colors.textSecondary }]}>
                  For added privacy, set messages to disappear automatically after a set duration.
                </Text>
                {['off', '24h', '7d', '90d'].map((dur) => (
                  <TouchableOpacity
                    key={dur}
                    style={[
                      styles.optionRow,
                      { borderColor: colors.border },
                      disappearingDuration === dur && { borderColor: BRAND_PINK, backgroundColor: isDark ? '#2E1529' : '#FDF2F8' },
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
            )}

            {/* TAB: BLOCKED CHATS */}
            {activePrivacyTab === 'blocked' && (
              <View style={styles.sheetBody}>
                <Text style={[styles.sheetDesc, { color: colors.textSecondary }]}>
                  Blocked accounts can no longer call or send you messages.
                </Text>
                {blockedUsers.length === 0 ? (
                  <Text style={[styles.emptyBlockedText, { color: colors.textSecondary }]}>
                    No blocked chats yet.
                  </Text>
                ) : (
                  blockedUsers.map((u) => (
                    <View key={u.id} style={styles.blockedUserRow}>
                      <Text style={{ color: colors.text, fontWeight: '600' }}>{u.full_name}</Text>
                      <TouchableOpacity
                        onPress={async () => {
                          const next = blockedUsers.filter((b) => b.id !== u.id);
                          setBlockedUsers(next);
                          await AsyncStorage.setItem('fastme_blocked_chats', JSON.stringify(next));
                        }}
                      >
                        <Text style={{ color: BRAND_PINK, fontWeight: '700' }}>Unblock</Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* 3. NEW CHAT MODAL (DIRECT USER DIRECTORY - NO PHONE CONTACTS) */}
      <Modal
        visible={showNewChatModal}
        animationType="slide"
        onRequestClose={() => setShowNewChatModal(false)}
      >
        <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
          <View style={[headerStyles.headerContainer, { backgroundColor: colors.surface }]}>
            <TouchableOpacity onPress={() => setShowNewChatModal(false)} style={headerStyles.iconBtn}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text style={[headerStyles.title, { color: colors.text }]}>Start Conversation</Text>
            <View style={{ width: 40 }} />
          </View>

          <View style={[headerStyles.searchWrapper, { margin: 16, backgroundColor: colors.surfaceSecondary || '#f1f1f1' }]}>
            <Ionicons name="search" size={18} color={colors.textSecondary} style={{ marginRight: 8 }} />
            <TextInput
              placeholder="Search people on FastMe..."
              placeholderTextColor={colors.textSecondary}
              value={newChatSearch}
              onChangeText={(txt) => {
                setNewChatSearch(txt);
                loadAppUsers(txt);
              }}
              style={[headerStyles.searchInput, { color: colors.text }]}
            />
          </View>

          {appUsersLoading ? (
            <ActivityIndicator size="small" color={BRAND_PINK} style={{ marginTop: 24 }} />
          ) : appUsers.length === 0 ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
              <Text style={{ color: colors.textSecondary }}>No users found.</Text>
            </View>
          ) : (
            <FlashList
              data={appUsers}
              keyExtractor={(item) => String(item.id)}
              estimatedItemSize={68}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.chatItem, { borderBottomColor: colors.border }]}
                  onPress={() => {
                    setShowNewChatModal(false);
                    handleConversationPress(item.id, item.full_name);
                  }}
                >
                  <Image source={{ uri: item.avatar_url }} style={styles.avatar} />
                  <View style={styles.chatInfo}>
                    <Text style={[styles.name, { color: colors.text }]}>{item.full_name}</Text>
                    {item.profession ? (
                      <Text style={{ fontSize: 13, color: colors.textSecondary }}>{item.profession}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              )}
            />
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  chatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    marginRight: 14,
    backgroundColor: '#eee',
  },
  chatInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
    flexShrink: 1,
  },
  lastMsgRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mediaIcon: {
    marginRight: 4,
  },
  lastMsg: {
    fontSize: 14,
    flexShrink: 1,
  },
  deletedMsg: {
    fontSize: 13,
    fontStyle: 'italic',
    flexShrink: 1,
  },
  typingText: {
    fontSize: 14,
    fontWeight: '600',
    fontStyle: 'italic',
  },
  rightColumn: {
    alignItems: 'flex-end',
    marginLeft: 10,
    minWidth: 48,
  },
  time: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 4,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  unreadBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.2)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 56,
    paddingRight: 16,
  },
  menuDropdown: {
    width: 220,
    borderRadius: 14,
    paddingVertical: 6,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.15,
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
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  sheetBody: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  lockIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#FCE7F3',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  sheetDesc: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
    paddingHorizontal: 10,
  },
  primaryActionBtn: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryActionBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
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
  emptyBlockedText: {
    marginVertical: 16,
    fontSize: 14,
  },
  blockedUserRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
});

const headerStyles = StyleSheet.create({
  headerContainer: {
    height: 60,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  offlineHeaderTitleContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineText: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  iconBtn: {
    padding: 6,
    marginLeft: 4,
  },
  searchWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 8,
    borderRadius: 20,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
});