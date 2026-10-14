import { supabase } from "../confi/supabase";

let heartbeatInterval = null;
let appStateSubscription = null;

/**
 * Mark the current user online
 */
export async function setUserOnline(userId) {
  if (!userId) return;

  try {
    const { error } = await supabase
      .from("profiles")
      .update({
        is_online: true,
        last_seen: new Date().toISOString(),
      })
      .eq("id", userId);

    if (error) {
      console.error(
        "❌ Failed to set user online:",
        error
      );
      return;
    }

    console.log("🟢 User marked ONLINE:", userId);
  } catch (error) {
    console.error(
      "❌ Online status error:",
      error
    );
  }
}

/**
 * Update last_seen while the app is active
 */
export async function updateLastSeen(userId) {
  if (!userId) return;

  try {
    const { error } = await supabase
      .from("profiles")
      .update({
        is_online: true,
        last_seen: new Date().toISOString(),
      })
      .eq("id", userId);

    if (error) {
      console.error(
        "❌ Failed to update last_seen:",
        error
      );
    }
  } catch (error) {
    console.error(
      "❌ Heartbeat error:",
      error
    );
  }
}

/**
 * Mark user offline
 */
export async function setUserOffline(userId) {
  if (!userId) return;

  try {
    const { error } = await supabase
      .from("profiles")
      .update({
        is_online: false,
        last_seen: new Date().toISOString(),
      })
      .eq("id", userId);

    if (error) {
      console.error(
        "❌ Failed to set user offline:",
        error
      );
      return;
    }

    console.log("⚫ User marked OFFLINE:", userId);
  } catch (error) {
    console.error(
      "❌ Offline status error:",
      error
    );
  }
}

/**
 * Start heartbeat
 *
 * Sends an update every 30 seconds.
 */
export function startPresenceHeartbeat(userId) {
  if (!userId) return;

  // Prevent multiple heartbeat timers
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }

  // Immediately mark online
  setUserOnline(userId);

  heartbeatInterval = setInterval(() => {
    updateLastSeen(userId);
  }, 30000);

  console.log(
    "💓 Presence heartbeat started"
  );
}

/**
 * Stop heartbeat
 */
export function stopPresenceHeartbeat() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }

  console.log(
    "💔 Presence heartbeat stopped"
  );
}