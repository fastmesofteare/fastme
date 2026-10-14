import { supabase } from "../confi/supabase";

export const sendChatNotification = async ({
  recipientId,
  senderId,
  message,
  messageId,
}) => {
  try {
    if (!recipientId) {
      console.warn("chatNotification: missing recipientId");
      return;
    }

    if (!senderId) {
      console.warn("chatNotification: missing senderId");
      return;
    }

    if (!messageId) {
      console.warn("chatNotification: missing messageId");
      return;
    }

    console.log("💬 Sending chat notification:", {
      recipientId,
      senderId,
      message,
      messageId,
    });

    const { data, error } = await supabase.functions.invoke(
      "send-chat-notification",
      {
        body: {
          recipientId,
          senderId,
          message,
          messageId: String(messageId),
        },
      }
    );

    if (error) {
      console.error(
        "❌ Chat notification failed:",
        error.message
      );

      if (error.context) {
        try {
          const errorBody = await error.context.json();

          console.error(
            "❌ Edge Function response:",
            errorBody
          );
        } catch (e) {
          console.error(
            "❌ Could not read Edge Function response"
          );
        }
      }

      throw error;
    }

    console.log(
      "✅ Chat notification response:",
      data
    );

    return data;
  } catch (error) {
    console.error(
      "❌ sendChatNotification error:",
      error
    );

    throw error;
  }
};