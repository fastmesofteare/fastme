// services/fastmeAi.js

import { supabase } from '../confi/supabase';

export async function sendFastmeAiMessage({
  message,
  conversation = [],
}) {
  try {
    // Get the current authenticated session
    const { data: sessionData } =
      await supabase.auth.getSession();

    const token =
      sessionData?.session?.access_token ||
      supabase.supabaseKey ||
      '';

    // Call Fastme AI Edge Function
    const response = await fetch(
      AI_EDGE_FUNCTION_URL,
      {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',

          Authorization:
            `Bearer ${token}`,

          apikey:
            supabase.supabaseKey || '',
        },

        body: JSON.stringify({
          message,
          conversation,
        }),
      }
    );

    // Read response safely
    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data?.error ||
        `Server responded with status ${response.status}`
      );
    }

    return data.message;

  } catch (error) {
    console.error(
      'Fastme AI client error:',
      error
    );

    throw error;
  }
}