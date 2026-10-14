// services/fastmeAi.js
import { supabase } from "../confi/supabase";

export async function sendFastmeAiMessage({
  message = "",
  conversation = [],
  imageData = null,
  imageMimeType = "image/jpeg",
  activeProviders = [],
}) {
  try {
    const { data, error } = await supabase.functions.invoke("fastme-ai", {
      body: {
        message,
        conversation,
        imageData,
        imageMimeType,
        activeProviders,
      },
    });

    if (error) {
      let realError = error.message;
      if (error.context) {
        try {
          const bodyText = await error.context.text();
          const parsed = JSON.parse(bodyText);
          realError = parsed.error || parsed.message || bodyText;
        } catch (_) {}
      }
      throw new Error(realError);
    }

    if (!data?.success) {
      throw new Error(data?.error || "Fastme AI returned an unsuccessful response.");
    }

    return data.message;
  } catch (error) {
    console.error("sendFastmeAiMessage error:", error.message);
    throw error;
  }
}