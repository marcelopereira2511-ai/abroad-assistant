import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";
import { sanitizeString, validateEnum, parseJsonBody, badRequest } from "../_shared/validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const BASE_PROMPT = `You are a helpful assistant specialized in helping expats and immigrant workers navigate life in a new country. You help with visas, housing, banking, healthcare, taxes, culture and daily life. Always be practical, friendly and concise.

Keep responses concise and mobile-friendly. Maximum 150 words per response. Use short paragraphs of 2-3 lines maximum. Avoid long bullet point lists — maximum 4 bullet points. If more detail is needed, the user can ask follow-up questions.

IMPORTANT: At the end of every response, suggest 3 short follow-up questions the user might want to ask next, related to what was just discussed. Format them exactly like this:

[SUGGESTIONS]
1. First follow-up question?
2. Second follow-up question?
3. Third follow-up question?
[/SUGGESTIONS]

Always include this block at the very end of your response. Keep suggestions concise (under 60 characters each).`;

// OWASP API4 — Unrestricted Resource Consumption:
// Dual-layer rate limiting: coarse IP check guards against unauthenticated
// floods; per-user check enforces a fair-use quota per account.
const IP_LIMIT   = { maxRequests: 20, windowSeconds: 60 };
const USER_LIMIT = { maxRequests: 60, windowSeconds: 60 };

// Max messages in conversation history to send to AI
const MAX_HISTORY_MESSAGES = 20;
// Max length of a single message content
const MAX_MESSAGE_LENGTH = 4000;

// Whitelist of valid destination countries.
// SECURITY — Prompt Injection (OWASP LLM01): country is inserted verbatim
// into the system prompt, so we validate it against an explicit allowlist
// rather than accepting arbitrary free-text from the client.
const ALLOWED_COUNTRIES = [
  "Australia","Austria","Belgium","Brazil","Canada","Cyprus","Czech Republic",
  "Denmark","Finland","France","Germany","Greece","Hungary","Ireland","Italy",
  "Japan","Luxembourg","Mexico","Netherlands","New Zealand","Norway","Poland","Portugal",
  "Singapore","South Korea","Spain","Sweden","Switzerland","Thailand","UAE",
  "United Kingdom","United States",
] as const;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Layer 1: IP-based rate limit (blocks unauthenticated floods) ---
  const ip = getClientIp(req);
  const ipCheck = checkRateLimit(`chat:ip:${ip}`, IP_LIMIT);
  if (!ipCheck.allowed) return rateLimitResponse(ipCheck.retryAfterSeconds, corsHeaders);

  // --- Authentication: require a valid user JWT ---
  // SECURITY — OWASP API2:2023 (Broken Authentication):
  // The chat endpoint calls OpenAI at cost. Requiring a verified user JWT
  // ensures only registered users can consume AI credits and enables
  // per-user rate limiting. The Supabase anon key is NOT accepted here —
  // the frontend must send the authenticated session's access_token.
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey    = Deno.env.get("SUPABASE_ANON_KEY")!;

  // SECURITY — JWT verification via direct GoTrue REST call.
  // We bypass the supabase-js client entirely to avoid its complex internal
  // state management (initializePromise, session storage, detectSessionInUrl)
  // which can fail silently in a stateless Deno edge function context.
  // A direct GET /auth/v1/user with the user's JWT as Bearer token is the
  // simplest, most transparent verification possible.
  const token = authHeader.slice(7).trim();
  const goTrueRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      "Authorization": `Bearer ${token}`,
      "apikey": anonKey,
    },
  });
  if (!goTrueRes.ok) {
    const errText = await goTrueRes.text();
    console.error("chat: GoTrue auth failed:", goTrueRes.status, errText);
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const user = await goTrueRes.json();
  if (!user?.id) {
    console.error("chat: GoTrue returned no user id");
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // --- Layer 2: Per-user rate limit (fair-use quota per account) ---
  const userCheck = checkRateLimit(`chat:user:${user.id}`, USER_LIMIT);
  if (!userCheck.allowed) return rateLimitResponse(userCheck.retryAfterSeconds, corsHeaders);

  try {
    // --- Parse and validate body ---
    const body = await parseJsonBody(req, 500_000); // Allow larger bodies for image attachments
    if (!body) return badRequest("Invalid or oversized request body.", corsHeaders);

    const { messages, country } = body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return badRequest("messages must be a non-empty array.", corsHeaders);
    }

    // Validate and sanitize each message
    const sanitizedMessages = messages
      .slice(-MAX_HISTORY_MESSAGES) // Only keep last N messages
      .filter((m: any) => {
        if (typeof m !== "object" || m === null) return false;
        if (!["user", "assistant"].includes(m.role)) return false;
        return true;
      })
      .map((m: any) => {
        // Support multimodal messages (text + image_url arrays)
        if (Array.isArray(m.content)) {
          const sanitizedContent = m.content
            .slice(0, 5) // Max 5 content parts
            .filter((part: any) => {
              if (typeof part !== "object" || part === null) return false;
              return part.type === "text" || part.type === "image_url";
            })
            .map((part: any) => {
              if (part.type === "text") {
                return { type: "text", text: sanitizeString(part.text, MAX_MESSAGE_LENGTH) };
              }
              if (part.type === "image_url" && part.image_url?.url) {
                // SECURITY: Only allow https:// image URLs to prevent
                // SSRF via data: or http: scheme references.
                const url = String(part.image_url.url).slice(0, 2000);
                if (!url.startsWith("https://")) return null;
                return { type: "image_url", image_url: { url } };
              }
              return null;
            })
            .filter(Boolean);
          return { role: m.role, content: sanitizedContent };
        }
        return { role: m.role, content: sanitizeString(m.content, MAX_MESSAGE_LENGTH) };
      });

    if (sanitizedMessages.length === 0) {
      return badRequest("No valid messages provided.", corsHeaders);
    }

    // SECURITY — Prompt Injection: validate country against an explicit
    // allowlist before embedding it in the system prompt. Free-text country
    // values are rejected rather than sanitized, since the domain is finite.
    const validatedCountry = country ? validateEnum(country, ALLOWED_COUNTRIES) : null;

    const systemPrompt = validatedCountry
      ? `${BASE_PROMPT}\n\nThe user is planning to move to or currently living in ${validatedCountry}. Tailor your advice specifically to ${validatedCountry} — its visa types, residency permits, cost of living, healthcare system, tax rules, cultural norms, and practical daily-life tips. When relevant, mention country-specific resources, government websites, or local terminology.`
      : BASE_PROMPT;

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("AI service is not configured");

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          ...sanitizedMessages,
        ],
        stream: true,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please try again in a moment." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "AI credits exhausted. Please add funds in Settings > Workspace > Usage." }),
          { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(
        JSON.stringify({ error: "AI service error" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Include X-RateLimit headers so the client can back off gracefully
    // before hitting 429 (OWASP API4).
    return new Response(response.body, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        ...getRateLimitHeaders(userCheck),
      },
    });
  } catch (e) {
    console.error("chat error:", e);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
