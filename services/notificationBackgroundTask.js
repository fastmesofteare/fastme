// services/notificationBackgroundTask.js
import * as Notifications from 'expo-notifications';
import { handleNotificationAction } from '../services/notificationActions';

export const NOTIFICATION_ACTION_TASK = 'FASTME_NOTIFICATION_ACTION_TASK';

let TaskManager = null;

function parse(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch (_) {
    return null;
  }
}

// Payload shape differs between iOS / Android, so try every known location.
function extractRemoteData(data) {
  const candidates = [
    data?.data,
    data?.notification?.data,
    data?.notification?.request?.content?.data,
    parse(data?.dataString),
    parse(data?.data?.dataString),
    parse(data?.data?.body),
    parse(data?.notification?.data?.body),
  ];

  for (const c of candidates) {
    if (c && typeof c === 'object' && Object.keys(c).length) return c;
  }
  return {};
}

try {
  // eslint-disable-next-line global-require
  TaskManager = require('expo-task-manager');

  TaskManager.defineTask(NOTIFICATION_ACTION_TASK, async ({ data, error }) => {
    if (error || !data) return;

    // 1) Accept / Reject / Reply button pressed while app is in background
    if ('actionIdentifier' in data) {
      await handleNotificationAction(data, { source: 'background' });
      return;
    }

    // 2) Remote push received in background
    try {
      const payload = extractRemoteData(data);
      const bookingId = payload?.booking_id || payload?.bookingId;

      // The "ringing" notification must disappear when the request is
      // missed or cancelled (the missed/cancelled notification replaces it).
      if (
        bookingId &&
        (payload.type === 'missed_booking' ||
          payload.type === 'cancelled' ||
          payload.type === 'booking_cancelled' ||
          payload.type === 'booking_taken')
      ) {
        // Small delay so the new notification is already in the tray
        // and only the old incoming_booking one is removed below.
        const presented = await Notifications.getPresentedNotificationsAsync();
        await Promise.all(
          presented
            .filter((n) => {
              const d = n?.request?.content?.data || {};
              return (
                String(d.booking_id || d.bookingId) === String(bookingId) &&
                d.type === 'incoming_booking'
              );
            })
            .map((n) => Notifications.dismissNotificationAsync(n.request.identifier))
        );
      }
    } catch (e) {
      console.warn('Background remote handling failed:', e?.message || e);
    }
  });
} catch (err) {
  TaskManager = null;
  console.warn(
    'expo-task-manager native module not available - rebuild the app to enable background Reply/Reject.'
  );
}

export async function registerNotificationActionTask() {
  if (!TaskManager) return;

  try {
    await Notifications.registerTaskAsync(NOTIFICATION_ACTION_TASK);
  } catch (err) {
    console.warn('registerNotificationActionTask failed:', err?.message || err);
  }
}