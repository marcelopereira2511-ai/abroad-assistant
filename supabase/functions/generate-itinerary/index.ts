import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";
import { sanitizeString, sanitizeForPrompt, parseJsonBody, badRequest, validateEnum, parseInteger, validateDateString } from "../_shared/validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Rate limit: 5 requests per minute per IP (AI-heavy endpoint)
const RATE_LIMIT = { maxRequests: 5, windowSeconds: 60 };

const ALLOWED_MODES = ["relocate", "visit"] as const;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Rate limiting ---
  const ip = getClientIp(req);
  const rl = checkRateLimit(`itinerary:ip:${ip}`, RATE_LIMIT);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds, corsHeaders);

  try {
    // --- Parse and validate body ---
    const body = await parseJsonBody(req);
    if (!body) return badRequest("Invalid request body.", corsHeaders);

    const mode = validateEnum(body.mode, ALLOWED_MODES);
    if (!mode) return badRequest("mode must be 'relocate' or 'visit'.", corsHeaders);

    // SECURITY — Prompt Injection (OWASP LLM01): city and interests are
    // embedded directly into the AI prompt, so sanitizeForPrompt is applied
    // in addition to the standard length cap. sanitizeString handles null
    // bytes and control chars; sanitizeForPrompt additionally collapses
    // repeated newlines that could be used to inject new instructions.
    const city = sanitizeForPrompt(sanitizeString(body.city, 200), 200);
    if (!city || city.length < 2) return badRequest("city is required (2-200 characters).", corsHeaders);

    const moveDate = body.moveDate ? validateDateString(body.moveDate) : undefined;
    const numDays = body.numDays ? parseInteger(body.numDays, 1, 30) : 3;
    const interests = body.interests ? sanitizeForPrompt(sanitizeString(body.interests, 500), 500) : undefined;

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("AI service is not configured");

    let prompt = "";
    if (mode === "relocate") {
      prompt = `I am relocating to ${city}${moveDate ? ` around ${moveDate}` : ""}. Generate a week-by-week relocation checklist (4 weeks) with essential places I need to visit. For each place, include its name, a brief description, approximate latitude and longitude, and the category (e.g., government, banking, healthcare, shopping).

Return a JSON object with this structure:
{
  "summary": "Brief overview of the relocation plan",
  "weeks": [
    {
      "week": 1,
      "title": "Week title",
      "tasks": ["task1", "task2"],
      "places": [
        { "name": "Place name", "description": "Brief description", "lat": 52.52, "lon": 13.405, "type": "category" }
      ]
    }
  ]
}

Only return valid JSON, no markdown.`;
    } else {
      prompt = `I am visiting ${city} for ${numDays} days${interests ? `. My interests: ${interests}` : ""}. Generate a day-by-day itinerary with specific places to visit. For each place, include its name, a brief description, approximate latitude and longitude, and the type of place.

Return a JSON object with this structure:
{
  "summary": "Brief overview of the trip",
  "days": [
    {
      "day": 1,
      "title": "Day title",
      "places": [
        { "name": "Place name", "description": "Brief description", "lat": 41.39, "lon": 2.17, "type": "category" }
      ]
    }
  ]
}

Only return valid JSON, no markdown.`;
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: "You are a travel and relocation expert. You help expats plan relocations and visits to new cities. Always provide real, accurate place names and realistic coordinates. Return only valid JSON.",
          },
          { role: "user", content: prompt },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: mode === "relocate" ? "relocation_plan" : "visit_itinerary",
              description: mode === "relocate"
                ? "Return a week-by-week relocation plan with places"
                : "Return a day-by-day visit itinerary with places",
              parameters: mode === "relocate"
                ? {
                    type: "object",
                    properties: {
                      summary: { type: "string" },
                      weeks: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            week: { type: "number" },
                            title: { type: "string" },
                            tasks: { type: "array", items: { type: "string" } },
                            places: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: {
                                  name: { type: "string" },
                                  description: { type: "string" },
                                  lat: { type: "number" },
                                  lon: { type: "number" },
                                  type: { type: "string" },
                                },
                                required: ["name", "lat", "lon"],
                                additionalProperties: false,
                              },
                            },
                          },
                          required: ["week", "title", "tasks", "places"],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ["summary", "weeks"],
                    additionalProperties: false,
                  }
                : {
                    type: "object",
                    properties: {
                      summary: { type: "string" },
                      days: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            day: { type: "number" },
                            title: { type: "string" },
                            places: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: {
                                  name: { type: "string" },
                                  description: { type: "string" },
                                  lat: { type: "number" },
                                  lon: { type: "number" },
                                  type: { type: "string" },
                                },
                                required: ["name", "lat", "lon"],
                                additionalProperties: false,
                              },
                            },
                          },
                          required: ["day", "title", "places"],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ["summary", "days"],
                    additionalProperties: false,
                  },
            },
          },
        ],
        tool_choice: {
          type: "function",
          function: { name: mode === "relocate" ? "relocation_plan" : "visit_itinerary" },
        },
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded. Try again shortly." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted. Please add funds." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      throw new Error("AI service error");
    }

    const data = await response.json();
    
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    let parsed;
    
    if (toolCall) {
      try {
        parsed = JSON.parse(toolCall.function.arguments);
      } catch {
        console.error("Failed to parse tool call arguments:", toolCall.function.arguments);
        throw new Error("Failed to parse itinerary");
      }
    } else {
      const content = data.choices?.[0]?.message?.content || "";
      try {
        parsed = JSON.parse(content);
      } catch {
        console.error("Failed to parse AI response:", content);
        return new Response(JSON.stringify({ error: "Failed to parse itinerary. Please try again." }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Include rate limit headers so clients can back off before hitting 429
    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) },
    });
  } catch (e) {
    console.error("itinerary error:", e);
    return new Response(
      JSON.stringify({ error: "Failed to generate itinerary. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
