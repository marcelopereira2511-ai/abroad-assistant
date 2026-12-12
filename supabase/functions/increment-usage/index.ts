import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";
import { sanitizeString, parseJsonBody, badRequest, validateEnum } from "../_shared/validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Rate limit: 30 increments per minute per IP
const RATE_LIMIT = { maxRequests: 30, windowSeconds: 60 };

const ALLOWED_FEATURES = ["chat", "tax", "itinerary"] as const;
const FEATURE_LIMITS: Record<string, number> = { chat: 10, tax: 2, itinerary: 3 };

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Rate limiting ---
  const ip = getClientIp(req);
  const rl = checkRateLimit(`increment:ip:${ip}`, RATE_LIMIT);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds, corsHeaders);

  try {
    // --- Authenticate user ---
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify user identity via direct GoTrue REST call (same approach as chat).
    const token = authHeader.slice(7).trim();
    const goTrueRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        "Authorization": `Bearer ${token}`,
        "apikey": anonKey,
      },
    });
    if (!goTrueRes.ok) {
      const errText = await goTrueRes.text();
      console.error("increment-usage: GoTrue auth failed:", goTrueRes.status, errText);
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const user = await goTrueRes.json();
    if (!user?.id) {
      console.error("increment-usage: GoTrue returned no user id");
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- Parse and validate body ---
    const body = await parseJsonBody(req);
    if (!body) return badRequest("Invalid request body.", corsHeaders);

    const feature = validateEnum(body.feature, ALLOWED_FEATURES);
    if (!feature) return badRequest("feature must be one of: chat, tax, itinerary.", corsHeaders);

    // Use service role to write (RLS only allows service_role writes)
    const adminClient = createClient(supabaseUrl, serviceKey);

    // Check current usage
    const { data: existing } = await adminClient
      .from("feature_usage")
      .select("id, count")
      .eq("user_id", user.id)
      .eq("feature", feature)
      .maybeSingle();

    const currentCount = existing?.count ?? 0;
    const limit = FEATURE_LIMITS[feature] ?? Infinity;

    // SECURITY: Server-side limit enforcement — don't trust client
    if (currentCount >= limit) {
      return new Response(JSON.stringify({
        error: "Usage limit reached.",
        count: currentCount,
        limit,
      }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let newCount: number;
    if (existing) {
      newCount = currentCount + 1;
      await adminClient
        .from("feature_usage")
        .update({ count: newCount })
        .eq("id", existing.id);
    } else {
      newCount = 1;
      await adminClient
        .from("feature_usage")
        .insert({ user_id: user.id, feature, count: 1 });
    }

    return new Response(JSON.stringify({ count: newCount, limit }), {
      headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) },
    });
  } catch (e) {
    console.error("increment-usage error:", e);
    return new Response(
      JSON.stringify({ error: "Failed to update usage." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
