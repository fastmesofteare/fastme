// services/notificationService.js
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform, AppState } from 'react-native';
import { supabase } from '../confi/supabase';
import {
  ACTIONS,
  BOOKING_CHANNEL_ID,
  BOOKING_CATEGORY_ID,
  MISSED_CHANNEL_ID,
} from './notificationConstants';
import { dismissBookingNotifications } from './notificationActions';
import { getCurrentOpenChat } from '../utils/chatState';

const NOTIFICATION_DEDUP_MAP = new Map();
const DEDUP_WINDOW_MS = 10 * 1000;

// Single place where the foreground handler is defined


export async function dismissRingingNotification(bookingId) {
  if (!bookingId) return;
  try {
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
  } catch (_) {}
}

export function clearBookingTimer(_bookingId) {}

export const NotificationService = {
  _tokenRefreshInterval: null,
  _appStateSubscription: null,
  _notificationReceivedListener: null,
  _notificationResponseListener: null,
  _realtimeSubscription: null,
  _currentUserId: null,
  _isInitializing: false,

  isDuplicateNotification(dedupKey) {
    if (!dedupKey) return false;
    const lastShownTime = NOTIFICATION_DEDUP_MAP.get(dedupKey);
    const now = Date.now();

    if (lastShownTime && now - lastShownTime < DEDUP_WINDOW_MS) {
      return true;
    }
    NOTIFICATION_DEDUP_MAP.set(dedupKey, now);
    return false;
  },

  cleanupOldDedupEntries() {
    const now = Date.now();
    for (const [id, timestamp] of NOTIFICATION_DEDUP_MAP.entries()) {
      if (now - timestamp > DEDUP_WINDOW_MS) {
        NOTIFICATION_DEDUP_MAP.delete(id);
      }
    }
  },

  async setupNotificationCategories() {
    try {
      await Notifications.setNotificationCategoryAsync(BOOKING_CATEGORY_ID, [
        {
          identifier: ACTIONS.ACCEPT,
          buttonTitle: 'Accept',
          options: {
            opensAppToForeground: true,
          },
        },
        {
          identifier: ACTIONS.REJECT,
          buttonTitle: 'Reject',
          options: {
            opensAppToForeground: false,
            isDestructive: true,
          },
        },
      ]);
    } catch (e) {
      console.warn('Failed to configure notification categories:', e);
    }
  },

  async createBookingChannel() {
    if (Platform.OS !== 'android') return;

    try {
      await Notifications.setNotificationChannelAsync(BOOKING_CHANNEL_ID, {
        name: 'Booking Requests',
        description: 'Incoming booking request call alerts',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'booking_request',
        vibrationPattern: [0, 500, 250, 500, 250, 500],
        enableVibrate: true,
        enableLights: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true,
        showBadge: true,
      });

      await Notifications.setNotificationChannelAsync(MISSED_CHANNEL_ID, {
        name: 'Missed Bookings',
        description: 'Booking requests you did not respond to in time',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: true,
      });
    } catch (error) {
      console.error('❌ Failed to create notification channel:', error);
    }
  },

  async requestPermission() {
    try {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      return finalStatus === 'granted';
    } catch (error) {
      console.error('❌ Permission request error:', error);
      return false;
    }
  },

  async getExpoPushToken() {
    try {
      if (!Device.isDevice) {
        console.warn('⚠️ Push notifications require a physical device');
        return null;
      }

      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ||
        Constants.easConfig?.projectId;

      if (!projectId) {
        console.error('❌ EAS Project ID missing in app.json/app.config.js');
        return null;
      }

      const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
      return tokenResponse.data;
    } catch (error) {
      console.error('❌ Failed to get Expo Push Token:', error);
      return null;
    }
  },

  async saveToken(userId, token) {
    try {
      if (!userId || !token) return false;

      const { error } = await supabase
        .from('profiles')
        .update({ expo_push_token: token })
        .eq('id', userId);

      return !error;
    } catch (error) {
      console.error('❌ Error saving token:', error);
      return false;
    }
  },

  async refreshToken(userId) {
    try {
      if (!userId) return false;
      const newToken = await this.getExpoPushToken();
      if (!newToken) return false;

      const { data: profile, error } = await supabase
        .from('profiles')
        .select('expo_push_token')
        .eq('id', userId)
        .single();

      if (error) return false;

      if (profile?.expo_push_token !== newToken) {
        return await this.saveToken(userId, newToken);
      }
      return true;
    } catch (error) {
      return false;
    }
  },

  startTokenRefresh(userId) {
    if (!userId) return;
    if (this._tokenRefreshInterval) clearInterval(this._tokenRefreshInterval);

    this.refreshToken(userId);
    this._tokenRefreshInterval = setInterval(() => {
      this.refreshToken(userId);
    }, 12 * 60 * 60 * 1000);
  },

  stopTokenRefresh() {
    if (this._tokenRefreshInterval) {
      clearInterval(this._tokenRefreshInterval);
      this._tokenRefreshInterval = null;
    }
  },

  watchAppState(userId) {
    if (!userId) return;
    if (this._appStateSubscription) {
      this._appStateSubscription.remove();
      this._appStateSubscription = null;
    }

    this._appStateSubscription = AppState.addEventListener('change', async (state) => {
      if (state === 'active') {
        await this.refreshToken(userId);
        this.cleanupOldDedupEntries();
      }
    });
  },

  async handleBookingCancelled(bookingId) {
    await dismissRingingNotification(bookingId);
  },

  async subscribeToBookingChanges(userId) {
    if (this._realtimeSubscription) {
      const oldChannel = this._realtimeSubscription;
      this._realtimeSubscription = null;
      try {
        await supabase.removeChannel(oldChannel);
      } catch (_) {}
    }

    const uniqueChannelName = `provider-bookings-${userId}-${Date.now()}`;

    this._realtimeSubscription = supabase
      .channel(uniqueChannelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bookings',
          filter: `provider_id=eq.${userId}`,
        },
        (payload) => {
          const updated = payload.new;
          if (!updated) return;

          if (updated.status === 'cancelled') {
            this.handleBookingCancelled(updated.id);
          } else if (['accepted', 'rejected'].includes(updated.status)) {
            dismissBookingNotifications(updated.id);
          }
        }
      )
      .subscribe();
  },

  setupNotificationListeners() {
    this.removeNotificationListeners();

    this._notificationReceivedListener = Notifications.addNotificationReceivedListener(
      async (notification) => {
        const content = notification.request.content;
        let data = content.data || {};

        if (!data.booking_id && content.dataString) {
          try {
            data = JSON.parse(content.dataString);
          } catch (_) {}
        }

        const bookingId = data.booking_id || data.bookingId;
        const type = data.type;
        if (!bookingId) return;

        if (['missed_booking', 'booking_cancelled', 'booking_taken', 'cancelled'].includes(type)) {
          await dismissRingingNotification(bookingId);
        }
      }
    );

    this._notificationResponseListener = Notifications.addNotificationResponseReceivedListener(
      () => {}
    );
  },

  removeNotificationListeners() {
    if (this._notificationReceivedListener) {
      this._notificationReceivedListener.remove();
      this._notificationReceivedListener = null;
    }

    if (this._notificationResponseListener) {
      this._notificationResponseListener.remove();
      this._notificationResponseListener = null;
    }

    if (this._realtimeSubscription) {
      const channel = this._realtimeSubscription;
      this._realtimeSubscription = null;
      supabase.removeChannel(channel).catch(() => {});
    }
  },

  async initialize(userId) {
    if (!userId) return null;

    if (this._currentUserId === userId && this._realtimeSubscription) {
      return null;
    }

    if (this._isInitializing) return null;
    this._isInitializing = true;

    try {
      this._currentUserId = userId;
      await this.setupNotificationCategories();
      await this.createBookingChannel();

      const permissionGranted = await this.requestPermission();
      if (!permissionGranted) {
        this._isInitializing = false;
        return null;
      }

      const token = await this.getExpoPushToken();
      if (token) {
        await this.saveToken(userId, token);
      }

      this.setupNotificationListeners();
      await this.subscribeToBookingChanges(userId);
      this.startTokenRefresh(userId);
      this.watchAppState(userId);

      return token;
    } catch (error) {
      console.error('❌ NotificationService initialization error:', error);
      return null;
    } finally {
      this._isInitializing = false;
    }
  },

  cleanup() {
    this.stopTokenRefresh();
    this.removeNotificationListeners();

    if (this._appStateSubscription) {
      this._appStateSubscription.remove();
      this._appStateSubscription = null;
    }

    this._currentUserId = null;
    this._isInitializing = false;
    NOTIFICATION_DEDUP_MAP.clear();
  },
};

export default NotificationService;