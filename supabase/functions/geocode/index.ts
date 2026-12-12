import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";
import { sanitizeString, parseJsonBody, badRequest } from "../_shared/validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Rate limit: 30 requests per minute per IP (geocode is lightweight)
const RATE_LIMIT = { maxRequests: 30, windowSeconds: 60 };

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Rate limiting ---
  const ip = getClientIp(req);
  const rl = checkRateLimit(`geocode:ip:${ip}`, RATE_LIMIT);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds, corsHeaders);

  try {
    // --- Parse and validate body ---
    const body = await parseJsonBody(req);
    if (!body) return badRequest("Invalid request body.", corsHeaders);

    const query = sanitizeString(body.query, 200);
    if (!query || query.length < 2) {
      return badRequest("Query must be at least 2 characters.", corsHeaders);
    }

    const GEOAPIFY_API_KEY = Deno.env.get("GEOAPIFY_API_KEY");
    if (!GEOAPIFY_API_KEY) throw new Error("Geocoding service is not configured");

    const url = `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(query)}&limit=5&apiKey=${GEOAPIFY_API_KEY}`;
    const response = await fetch(url);
    if (!response.ok) {
      const t = await response.text();
      console.error("Geoapify error:", response.status, t);
      throw new Error("Geocoding error");
    }
    const data = await response.json();

    const results = (data.features || []).slice(0, 5).map((f: any) => ({
      name: String(f.properties?.formatted || "").slice(0, 300),
      lat: typeof f.properties?.lat === "number" ? f.properties.lat : 0,
      lon: typeof f.properties?.lon === "number" ? f.properties.lon : 0,
      city: String(f.properties?.city || "").slice(0, 100),
      country: String(f.properties?.country || "").slice(0, 100),
    }));

    return new Response(JSON.stringify(results), {
      headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) },
    });
  } catch (e) {
    console.error("geocode error:", e);
    return new Response(
      JSON.stringify({ error: "Geocoding failed. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
