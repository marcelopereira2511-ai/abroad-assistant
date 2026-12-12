import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Rate limit: 3 requests per hour per IP (destructive operation)
const RATE_LIMIT = { maxRequests: 3, windowSeconds: 3600 };

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Rate limiting ---
  const ip = getClientIp(req);
  const rl = checkRateLimit(`delete-account:ip:${ip}`, RATE_LIMIT);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds, corsHeaders);

  try {
    // --- Authentication: require valid JWT ---
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify the user. See chat/index.ts for why getUser(token) is used
    // instead of the global.headers + no-arg getUser() pattern.
    const token = authHeader.slice(7);
    const anonClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { data: { user }, error: authError } = await anonClient.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const userId = user.id;

    // Delete user data in order (respecting foreign keys)
    await adminClient.from("itinerary_places").delete().in(
      "itinerary_id",
      (await adminClient.from("itineraries").select("id").eq("user_id", userId)).data?.map((i: any) => i.id) || []
    );
    await adminClient.from("chat_messages").delete().in(
      "conversation_id",
      (await adminClient.from("conversations").select("id").eq("user_id", userId)).data?.map((c: any) => c.id) || []
    );
    await adminClient.from("itineraries").delete().eq("user_id", userId);
    await adminClient.from("conversations").delete().eq("user_id", userId);
    await adminClient.from("budgets").delete().eq("user_id", userId);
    await adminClient.from("feature_usage").delete().eq("user_id", userId);
    await adminClient.from("daily_message_usage").delete().eq("user_id", userId);
    await adminClient.from("profiles").delete().eq("id", userId);

    // Delete storage files
    const { data: files } = await adminClient.storage.from("chat-attachments").list(userId);
    if (files && files.length > 0) {
      await adminClient.storage.from("chat-attachments").remove(files.map((f: any) => `${userId}/${f.name}`));
    }
    const { data: avatarFiles } = await adminClient.storage.from("avatars").list(userId);
    if (avatarFiles && avatarFiles.length > 0) {
      await adminClient.storage.from("avatars").remove(avatarFiles.map((f: any) => `${userId}/${f.name}`));
    }

    // Delete the auth user
    await adminClient.auth.admin.deleteUser(userId);

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) },
    });
  } catch (error) {
    console.error("delete-account error:", error);
    return new Response(JSON.stringify({ error: "Failed to delete account. Please try again." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
