let currentOpenChat = null;
const listeners = new Set();

export function setCurrentOpenChat(id) {
  currentOpenChat = id ?? null;
  listeners.forEach((cb) => {
    try { cb(currentOpenChat); } catch (e) { /* swallow listener errors */ }
  });
}

export function clearCurrentOpenChat() {
  currentOpenChat = null;
  listeners.forEach((cb) => {
    try { cb(currentOpenChat); } catch (e) { /* swallow listener errors */ }
  });
}

export function getCurrentOpenChat() {
  return currentOpenChat;
}

// Subscribe to changes. Immediately calls the callback with current value.
// Returns an unsubscribe function.
export function subscribeCurrentOpenChat(cb) {
  if (typeof cb !== 'function') {
    throw new Error('subscribeCurrentOpenChat requires a function');
  }
  listeners.add(cb);
  try { cb(currentOpenChat); } catch (e) { /* swallow */ }
  return () => listeners.delete(cb);
}