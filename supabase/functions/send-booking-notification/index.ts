import { serve } from "https://deno.land/std@0.224.0/http/server.ts"; 
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"; 
const SUPABASE_URL = Deno.env.get("SUPABASE_URL"); 
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"); 
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("Missing Supabase credentials"); 
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY); 
serve(async (req) => { 
  try { 
    const payload = await req.json(); 
    const booking = payload?.record; 
    if (!booking || !booking.provider_id) return new Response(JSON.stringify({ error: "Invalid booking" }), { status: 400 }); 
    const { data: provider } = await supabase.from("profiles").select("expo_push_token").eq("id", booking.provider_id).single(); 
    if (!provider?.expo_push_token) return new Response(JSON.stringify({ skipped: true }), { status: 200 }); 
    const res = await fetch("https://exp.host/--/api/v2/push/send", { 
      method: "POST", 
      headers: { "Content-Type": "application/json" }, 
      body: JSON.stringify({ 
        to: provider.expo_push_token, 
        sound: "booking_request.mp3", 
        title: "New Booking Request!", 
        channelId: "booking", 
        priority: "high" 
      }) 
    }); 
    return new Response(JSON.stringify(await res.json()), { status: 200 }); 
  } catch (e) { 
    return new Response(JSON.stringify({ error: e.message }), { status: 500 }); 
  } 
}); 
