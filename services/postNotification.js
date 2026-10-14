import { supabase } from "../confi/supabase";

export const sendPostNotification = async ({
  type, // 'pal' | 'like' | 'comment' | 'comment_like' | 'reply' | 'reply_like' | 'share' | 'save'
  recipientId,
  actorId,
  postId,
  commentId,
  message,
}) => {
  try {
    // Validation
    // 'pal' notifications are not tied to a post
    const needsPost = type !== "pal";
    if (!type || !recipientId || !actorId || (needsPost && !postId)) {
      console.warn("postNotification: missing required fields", {
        type,
        recipientId,
        actorId,
        postId,
      });
      return;
    }

    // Don't notify on own actions (except new_post — we handle that separately)
    if (String(recipientId) === String(actorId) && type !== "new_post") {
      console.log("postNotification: skipping self-notification");
      return;
    }

    console.log("📱 Sending post notification:", {
      type,
      actorId,
      recipientId,
      postId,
    });

    const { data, error } = await supabase.functions.invoke(
      "send-post-notification",
      {
        body: {
          type,
          recipientId,
          actorId,
          postId,
          commentId,
          message,
        },
      }
    );

    if (error) {
      console.error("❌ Post notification failed:", error.message);
      if (error.context) {
        try {
          const errorBody = await error.context.json();
          console.error("❌ Edge Function response:", errorBody);
        } catch (e) {
          console.error("❌ Could not read Edge Function response");
        }
      }
      throw error;
    }

    console.log("✅ Post notification response:", data);
    return data;
  } catch (error) {
    console.error("❌ sendPostNotification error:", error);
    throw error;
  }
};

/**
 * Send new post notification to multiple users
 * Called when a user creates a new post
 */
export const broadcastNewPostNotification = async ({
  postId,
  posterUserId,
  posterName,
  posterAvatar,
  postCaption,
  postImage,
}) => {
  try {
    if (!postId || !posterUserId) {
      console.warn("broadcastNewPostNotification: missing required fields");
      return;
    }

    console.log("📱 Broadcasting new post notification:", {
      postId,
      posterUserId,
      posterName,
    });

    // Call Edge Function to handle broadcast
    const { data, error } = await supabase.functions.invoke(
      "broadcast-new-post",
      {
        body: {
          postId,
          posterUserId,
          posterName,
          posterAvatar,
          postCaption,
          postImage,
        },
      }
    );

    if (error) {
      console.error("❌ Broadcast notification failed:", error.message);
      // Don't throw — broadcasting failing shouldn't break post creation
      return false;
    }

    console.log("✅ Broadcast notification sent:", data);
    return true;
  } catch (error) {
    console.error("❌ broadcastNewPostNotification error:", error);
    // Don't throw — broadcasting failing shouldn't break post creation
    return false;
  }
};