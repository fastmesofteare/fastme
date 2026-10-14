// navigatorBar/navigationRef.js

import { createNavigationContainerRef } from "@react-navigation/native";

export const navigationRef = createNavigationContainerRef();

let pendingNavigation = null;

// ==========================================================
// CHECK NAVIGATION
// ==========================================================

function isAppNavigatorReady() {
  return navigationRef.isReady();
}

// ==========================================================
// NAVIGATE TO POST
// ==========================================================

export function navigateToPost(postId, commentId = null) {
  if (!postId) return;

  if (isAppNavigatorReady()) {
    navigationRef.navigate("NavBar", {
      screen: "Home",
      params: {
        screen: "SinglePostScreen",
        params: {
          postId: String(postId),
          commentId: commentId ? String(commentId) : null,
        },
      },
    });

    pendingNavigation = null;
    return;
  }

  pendingNavigation = {
    type: "POST",
    postId: String(postId),
    commentId: commentId ? String(commentId) : null,
  };
}

// ==========================================================
// RECEIVED REQUESTS
// ==========================================================

export function navigateToReceivedRequests() {
  if (isAppNavigatorReady()) {
    navigationRef.navigate("NavBar", {
      screen: "Home",
      params: {
        screen: "ReceivedRequests",
      },
    });

    pendingNavigation = null;
    return;
  }

  pendingNavigation = {
    type: "RECEIVED_REQUESTS",
  };
}

// ==========================================================
// CHAT
// ==========================================================

export function navigateToChat(senderId, senderName) {
  if (!senderId) {
    console.warn("❌ navigateToChat: senderId missing");
    return;
  }

  console.log("📲 Opening chat:", {
    senderId,
    senderName,
    ready: navigationRef.isReady(),
  });

  if (navigationRef.isReady()) {
    navigationRef.navigate("NavBar", {
      screen: "Chat",
      params: {
        screen: "ChatScreen",
        params: {
          with: String(senderId),
          name: senderName || "Chat",
          initialMessages: [],
        },
      },
    });

    pendingNavigation = null;
    return;
  }

  console.log("⏳ Navigation not ready, queueing chat");

  pendingNavigation = {
    type: "CHAT",
    senderId: String(senderId),
    senderName: senderName || "Chat",
  };
}

// ==========================================================
// FLUSH PENDING NAVIGATION
// ==========================================================

export function flushPendingNavigation() {
  if (!pendingNavigation) return;

  if (!navigationRef.isReady()) {
    console.log("⏳ Navigation still not ready");
    return;
  }

  const navigation = pendingNavigation;

  console.log("🚀 Flushing pending navigation:", navigation);

  if (navigation.type === "CHAT") {
    navigationRef.navigate("NavBar", {
      screen: "Chat",
      params: {
        screen: "ChatScreen",
        params: {
          with: String(navigation.senderId),
          name: navigation.senderName || "Chat",
          initialMessages: [],
        },
      },
    });
  }

  if (navigation.type === "POST") {
    navigationRef.navigate("NavBar", {
      screen: "Home",
      params: {
        screen: "SinglePostScreen",
        params: {
          postId: navigation.postId,
          commentId: navigation.commentId,
        },
      },
    });
  }

  if (navigation.type === "RECEIVED_REQUESTS") {
    navigationRef.navigate("NavBar", {
      screen: "Home",
      params: {
        screen: "ReceivedRequests",
      },
    });
  }

  pendingNavigation = null;
}