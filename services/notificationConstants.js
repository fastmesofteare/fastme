// services/notificationConstants.js
export const ACTIONS = {
  ACCEPT: 'accept_booking_action',
  REJECT: 'reject_booking_action',
  REPLY: 'inline_reply_action',
};

export const CHAT_CATEGORY_ID = 'chat_message_reply';
export const BOOKING_CATEGORY_ID = 'booking_request_actions';

// New channel ids: Android can't change sound/importance of an existing channel,
// so the old 'booking' channel is abandoned on purpose.
export const BOOKING_CHANNEL_ID = 'booking_call';
export const MISSED_CHANNEL_ID = 'booking_missed';

// Must match the edge function (it uses bookings.expires_at, default 25s)
export const TIMEOUT_SECONDS = 25;