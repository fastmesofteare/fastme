// services/completeNotification.js
import { supabase } from "../confi/supabase";

export async function sendCompletionNotification({
  receiverId,
  senderName,
  bookingId,
  service,
  action,
}) {
  console.log("--> Calling sendCompletionNotification with:", {
    receiverId,
    senderName,
    bookingId,
    service,
    action,
  });

  if (!receiverId) {
    console.warn("sendCompletionNotification skipped: receiverId is missing.");
    return;
  }

  try {
   const { data, error } = await supabase.functions.invoke(
  "completeNotification",
      {
        body: {
          receiver_id: receiverId,
          sender_name: senderName,
          booking_id: bookingId,
          service,
          action,
        },
      }
    );

    if (error) {
      console.error("Supabase invoke returned an error:", error);
      // Read the response message from the Edge Function
      if (error.context) {
        try {
          const errorBody = await error.context.json();
          console.error("Edge Function Error Details:", errorBody);
        } catch {
          const text = await error.context.text();
          console.error("Edge Function Raw Error:", text);
        }
      }
      return;
    }

    console.log("Notification Sent Successfully:", data);
  } catch (err) {
    console.error("Notification Exception:", err);
  }
}