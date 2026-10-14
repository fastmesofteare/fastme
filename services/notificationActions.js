// services/notificationActions.js
import * as Notifications from 'expo-notifications';
import { InteractionManager } from 'react-native';

import { supabase } from '../confi/supabase';
import {
  navigationRef,
  navigateToChat,
  navigateToPost,
  navigateToReceivedRequests,
} from '../navigatorBar/navigationRef';
import { ACTIONS } from './notificationConstants';

// Lazy loaders to break circular evaluation paths
const getSendChatNotification = () => require('./chatNotification').sendChatNotification;
const getProviderStore = () => require('../store/useProviderStore').useProviderStore;
const getNotificationService = () => require('./notificationService');

const POST_TYPES = [
  'like',
  'comment',
  'comment_like',
  'reply',
  'reply_like',
  'share',
  'save',
  'favourite',
  'favorite',
  'pal',
];

const seen = new Map();

function alreadySeen(key, ttlMs) {
  const now = Date.now();
  const at = seen.get(key);
  if (at && now - at < ttlMs) return true;

  seen.set(key, now);
  if (seen.size > 100) {
    seen.delete(seen.keys().next().value);
  }
  return false;
}

function safeParse(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch (_) {
    return null;
  }
}

function extractData(raw) {
  const fromRequest = raw?.notification?.request?.content?.data;
  if (fromRequest && Object.keys(fromRequest).length) return fromRequest;

  const candidates = [
    raw?.data,
    raw?.notification?.data,
    safeParse(raw?.data?.dataString),
    safeParse(raw?.data?.body),
    safeParse(raw?.notification?.request?.trigger?.remoteMessage?.data?.body),
  ];

  for (const c of candidates) {
    if (c && typeof c === 'object' && Object.keys(c).length) return c;
  }
  return {};
}

function normalize(raw) {
  if (!raw) return null;

  return {
    actionIdentifier: raw.actionIdentifier,
    userText: raw.userText ?? raw.user_text ?? '',
    notificationId: raw?.notification?.request?.identifier || null,
    data: extractData(raw),
  };
}

/**
 * Removes every notification in the tray that belongs to this booking
 * (the "ringing" incoming_booking one, or any other with the same booking_id).
 */
export async function dismissBookingNotifications(bookingId) {
  if (!bookingId) return;
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => {
          const d = n?.request?.content?.data || {};
          return String(d.booking_id || d.bookingId) === String(bookingId);
        })
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier))
    );
  } catch (_) {}
}

async function dismiss(notificationId, bookingId) {
  try {
    if (notificationId) {
      await Notifications.dismissNotificationAsync(notificationId);
    }
  } catch (_) {}

  if (bookingId) {
    await dismissBookingNotifications(bookingId);
  }
}

function safeClearBookingTimer(bookingId) {
  try {
    const service = getNotificationService();
    if (typeof service.clearBookingTimer === 'function') {
      service.clearBookingTimer(bookingId);
    }
  } catch (_) {}
}

async function doInlineReply({ data, userText, notificationId }) {
  const text = (userText || '').trim();
  const { senderId, recipientId, chatId } = data;

  await dismiss(notificationId);
  if (!text || !senderId || !recipientId) return;

  try {
    const { data: newMsg, error } = await supabase
      .from('chat_messages')
      .insert({
        chat_id: chatId,
        sender_id: recipientId,
        recipient_id: senderId,
        text,
        is_read: false,
      })
      .select()
      .single();

    if (error) {
      console.error('Inline reply insert failed:', error);
      return;
    }

    if (newMsg) {
      await getSendChatNotification()({
        recipientId: senderId,
        senderId: recipientId,
        message: text,
        messageId: String(newMsg.id),
      });
    }
  } catch (err) {
    console.warn('Inline reply failed:', err);
  }
}

async function doReject({ data, notificationId }) {
  const bookingId = data?.booking_id || data?.bookingId;
  safeClearBookingTimer(bookingId);

  if (bookingId) {
    try {
      const { data: current } = await supabase
        .from('bookings')
        .select('status')
        .eq('id', bookingId)
        .single();

      if (!current || current.status !== 'pending') {
        await dismiss(notificationId, bookingId);
        return;
      }

      await supabase
        .from('bookings')
        .update({ status: 'rejected', updated_at: new Date().toISOString() })
        .eq('id', bookingId)
        .eq('status', 'pending');
    } catch (err) {
      console.error('Reject via notification failed:', err);
    }
  }

  await dismiss(notificationId, bookingId);
}

async function doAccept({ data, notificationId }) {
  const bookingId = data?.booking_id || data?.bookingId;
  safeClearBookingTimer(bookingId);

  if (bookingId) {
    try {
      const { data: current } = await supabase
        .from('bookings')
        .select('status, expires_at')
        .eq('id', bookingId)
        .single();

      const expired =
        current?.expires_at && new Date(current.expires_at).getTime() < Date.now();

      // Already handled, cancelled, or the 25s window is over -> don't accept
      if (!current || current.status !== 'pending' || expired) {
        await dismiss(notificationId, bookingId);
        return;
      }

      let providerId = data?.providerId || data?.provider_id;
      if (!providerId) {
        const { data: sessionData } = await supabase.auth.getSession();
        providerId = sessionData?.session?.user?.id;
      }

      await getProviderStore().getState().acceptBookingRequest(bookingId, providerId);
    } catch (err) {
      console.warn('Accept via notification:', err?.message || err);
    }
  }

  await dismiss(notificationId, bookingId);
  navigateToReceivedRequests();
}

function routeTap(data) {
  const postId = data?.postId || data?.post_id;
  const isPost =
    POST_TYPES.includes(data?.type) ||
    data?.notificationType === 'post_interaction' ||
    Boolean(postId);

  if (isPost && postId) {
    navigateToPost(postId, data?.commentId || data?.comment_id || null);
    return;
  }

  const isChat =
    data?.type === 'chat' || data?.type === 'chat_message' || Boolean(data?.chatId);
  const chatSenderId = data?.senderId || data?.sender_id || data?.with;

  if (isChat && chatSenderId) {
console.log("🔔 Notification chat tap data:", data);

navigateToChat(
  String(chatSenderId),
  data?.senderName || data?.sender_name || "Chat"
);    return;
  }

  if (
    data?.type === 'incoming_booking' ||
    data?.type === 'booking_request' ||
    data?.type === 'booking' ||
    data?.type === 'missed_booking' ||
    data?.type === 'booking_cancelled' ||
    data?.type === 'booking_taken'
  ) {
    navigateToReceivedRequests();
    return;
  }

  const kind = data?.action || data?.type;
  if (
    [
      'booking_update',
      'accepted',
      'cancelled',
      'completed',
      'completion_request',
      'completion_declined',
    ].includes(kind) &&
    navigationRef.isReady()
  ) {
    navigationRef.navigate('NavBar', {
      screen: 'Home',
      params: {
        screen: 'MyRequests',
        params: { bookingId: data?.booking_id || data?.bookingId },
      },
    });
  }
}

export async function handleNotificationAction(
  raw,
  { source = 'listener', bypassSplash } = {}
) {
  try {
    const response = normalize(raw);
    if (!response) return;

    const { actionIdentifier, userText, notificationId, data } = response;
    const isDefaultTap = actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER;

    if (source === 'background' && isDefaultTap) return;

    if (source === 'last' && !isDefaultTap && actionIdentifier !== ACTIONS.ACCEPT) {
      return;
    }

    const key = `${notificationId || data?.messageId || data?.booking_id || 'n'}::${actionIdentifier}::${userText}`;
    if (alreadySeen(key, isDefaultTap ? 3000 : 60 * 60 * 1000)) return;

    if (source !== 'background' && typeof bypassSplash === 'function') {
      bypassSplash();
    }

    const ctx = { data, userText, notificationId };

    if (actionIdentifier === ACTIONS.ACCEPT) {
      await doAccept(ctx);
    } else if (actionIdentifier === ACTIONS.REJECT) {
      await doReject(ctx);
    } else if (actionIdentifier === ACTIONS.REPLY) {
      await doInlineReply(ctx);
    } else {
      InteractionManager.runAfterInteractions(() => routeTap(data));
    }

    if (source === 'last' || source === 'listener') {
      try {
        await Notifications.clearLastNotificationResponseAsync?.();
      } catch (_) {}
    }
  } catch (error) {
    console.error('Notification action error:', error);
  }
}

export { ACTIONS };