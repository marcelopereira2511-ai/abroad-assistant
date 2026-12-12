/**
 * Shared input validation utilities for edge functions.
 *
 * SECURITY: All user input must pass through these validators before
 * being used in any logic, API calls, or database operations.
 *
 * OWASP A03:2021 — Injection: sanitize every untrusted value; use
 * whitelists (validateEnum) where the domain is finite, and length-cap
 * + character-strip everywhere else.
 */

/**
 * Sanitize a string: trim whitespace, remove null bytes, limit length.
 */
export function sanitizeString(input: unknown, maxLength = 500): string {
  if (typeof input !== "string") return "";
  return input
    .trim()
    .replace(/\0/g, "")       // Remove null bytes
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "") // Remove control chars (keep \n, \r, \t)
    .slice(0, maxLength);
}

/**
 * Validate and parse a positive number.
 * Returns null if invalid.
 */
export function parsePositiveNumber(input: unknown, max = 1_000_000_000): number | null {
  if (typeof input === "string") {
    const parsed = parseFloat(input);
    if (isNaN(parsed) || parsed < 0 || parsed > max) return null;
    return parsed;
  }
  if (typeof input === "number") {
    if (isNaN(input) || input < 0 || input > max) return null;
    return input;
  }
  return null;
}

/**
 * Validate and parse an integer within range.
 */
export function parseInteger(input: unknown, min = 0, max = 10000): number | null {
  const num = parsePositiveNumber(input, max);
  if (num === null) return null;
  const int = Math.floor(num);
  if (int < min || int > max) return null;
  return int;
}

/**
 * Validate that a value is one of allowed options (whitelist).
 */
export function validateEnum<T extends string>(input: unknown, allowed: readonly T[]): T | null {
  if (typeof input !== "string") return null;
  const cleaned = input.trim();
  return allowed.includes(cleaned as T) ? (cleaned as T) : null;
}

/**
 * Validate a date string in YYYY-MM-DD format.
 */
export function validateDateString(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const cleaned = input.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return null;
  const date = new Date(cleaned);
  if (isNaN(date.getTime())) return null;
  return cleaned;
}

/**
 * Validate a boolean value.
 */
export function validateBoolean(input: unknown): boolean {
  return input === true;
}

/**
 * Sanitize a string that will be embedded inside an LLM prompt.
 *
 * SECURITY — Prompt Injection (OWASP LLM01):
 * User-supplied text inserted into system/user prompts can contain
 * instructions that attempt to override the model's behaviour
 * (e.g. "Ignore previous instructions…"). This function:
 *   1. Strips leading/trailing whitespace and control characters.
 *   2. Removes null bytes and non-printable ASCII.
 *   3. Collapses repeated newlines to prevent multi-line instruction injection.
 *   4. Limits length so the prompt cannot be padded with hidden instructions.
 *
 * Note: this is a defence-in-depth measure. The primary protection is
 * structural prompt design (clearly-delimited user data, constrained output
 * schemas via tool-calling). Do not rely on this filter alone.
 */
export function sanitizeForPrompt(input: unknown, maxLength = 300): string {
  if (typeof input !== "string") return "";
  return input
    .trim()
    .replace(/\0/g, "")                         // Remove null bytes
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "") // Remove control chars (keep \n, \r, \t)
    .replace(/\n{3,}/g, "\n\n")                 // Collapse 3+ consecutive newlines → 2
    .slice(0, maxLength);
}

/**
 * Build a 400 Bad Request response.
 */
export function badRequest(message: string, corsHeaders: Record<string, string>): Response {
  return new Response(
    JSON.stringify({ error: message }),
    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/**
 * Validate that request body is valid JSON and not too large.
 * Returns parsed body or null.
 */
export async function parseJsonBody(req: Request, maxBytes = 100_000): Promise<Record<string, unknown> | null> {
  // Check content-length if available
  const contentLength = req.headers.get("content-length");
  if (contentLength && parseInt(contentLength) > maxBytes) return null;
  
  try {
    const text = await req.text();
    if (text.length > maxBytes) return null;
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}
