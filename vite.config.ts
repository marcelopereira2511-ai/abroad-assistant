import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
    // SECURITY: HTTP security headers for the Vite dev server.
    // Production deployments (Netlify/Vercel/Cloudflare Pages) should set
    // these headers at the CDN/hosting layer for better performance and
    // correctness. These mirror the meta-tag equivalents in index.html.
    headers: {
      // Prevent MIME-type sniffing (OWASP A05 — Security Misconfiguration)
      "X-Content-Type-Options": "nosniff",
      // Block the page from being embedded in iframes (clickjacking defence)
      "X-Frame-Options": "DENY",
      // Restrict the Referer header to same-origin requests only
      "Referrer-Policy": "strict-origin-when-cross-origin",
      // Disable browser features the app does not use
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=()",
      // Content Security Policy (OWASP A03 — XSS defence):
      // - default-src 'self': blocks all unrecognised origins by default
      // - script-src: allow only same-origin + Vite HMR websocket inline
      // - style-src 'unsafe-inline': required by Tailwind/shadcn CSS-in-JS
      // - img-src: allow same-origin, data: URIs, and external HTTPS images
      //   (chat attachments are hosted on Supabase Storage)
      // - connect-src: Supabase API, OpenAI stream, PostHog analytics,
      //   HaveIBeenPwned k-anonymity API
      // - frame-ancestors 'none': redundant with X-Frame-Options but required
      //   by CSP Level 3-aware browsers
      "Content-Security-Policy": [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",   // 'unsafe-inline' needed for Vite HMR in dev
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "img-src 'self' data: https:",
        "font-src 'self' data: https://fonts.gstatic.com",
        "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.openai.com https://app.posthog.com https://api.pwnedpasswords.com https://abroad-assistant.com",
        "media-src 'none'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    },
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
