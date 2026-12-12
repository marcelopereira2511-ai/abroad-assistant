import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";
import { sanitizeString, parseJsonBody, badRequest, validateEnum } from "../_shared/validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Allowed currencies whitelist
const ALLOWED_CURRENCIES = [
  "EUR","USD","GBP","CHF","SEK","NOK","DKK","PLN","CZK","HUF",
  "RON","BGN","TRY","JPY","CNY","INR","BRL","AUD","CAD","MXN",
  "ZAR","KRW","SGD","THB","PHP","IDR","MYR","NZD","AED","SAR",
] as const;

// Rate limit: 10 requests per minute per IP
const RATE_LIMIT = { maxRequests: 10, windowSeconds: 60 };

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Rate limiting ---
  const ip = getClientIp(req);
  const rl = checkRateLimit(`exchange:ip:${ip}`, RATE_LIMIT);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds, corsHeaders);

  try {
    // --- Parse and validate body ---
    const body = await parseJsonBody(req);
    if (!body) return badRequest("Invalid request body.", corsHeaders);

    const base = validateEnum(body.base, ALLOWED_CURRENCIES) || "EUR";

    const API_KEY = Deno.env.get("EXCHANGERATE_API_KEY");
    if (!API_KEY) throw new Error("Exchange rate service is not configured");

    const response = await fetch(
      `https://v6.exchangerate-api.com/v6/${API_KEY}/latest/${base}`
    );

    if (!response.ok) {
      const text = await response.text();
      console.error("ExchangeRate API error:", response.status, text);
      throw new Error("Failed to fetch exchange rates");
    }

    const data = await response.json();

    return new Response(
      JSON.stringify({
        base: data.base_code,
        rates: data.conversion_rates,
        updated: data.time_last_update_utc,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) } }
    );
  } catch (e) {
    console.error("exchange-rates error:", e);
    return new Response(
      JSON.stringify({ error: "Failed to fetch exchange rates. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
