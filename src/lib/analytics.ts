import posthog from "posthog-js";

let initialized = false;

export function initAnalytics() {
  if (initialized) return;
  const consent = localStorage.getItem("analytics_consent");
  if (consent !== "true") return;

  const apiKey = import.meta.env.VITE_POSTHOG_KEY;
  if (!apiKey) return;

  posthog.init(apiKey, {
    api_host: "https://eu.posthog.com",
    capture_pageview: false, // we handle this manually on route changes
    persistence: "localStorage",
  });
  initialized = true;
}

export function trackEvent(event: string, properties?: Record<string, unknown>) {
  if (!initialized) return;
  posthog.capture(event, properties);
}

export function trackPageView(path: string) {
  if (!initialized) return;
  posthog.capture("$pageview", { $current_url: window.location.href, path });
}

export function identifyUser(userId: string, traits?: Record<string, unknown>) {
  if (!initialized) return;
  posthog.identify(userId, traits);
}

export function resetAnalytics() {
  if (!initialized) return;
  posthog.reset();
}

/**
 * Re-check consent and init/shutdown accordingly.
 * Call after user changes cookie preferences.
 */
export function updateConsent() {
  const consent = localStorage.getItem("analytics_consent");
  if (consent === "true" && !initialized) {
    initAnalytics();
  } else if (consent !== "true" && initialized) {
    posthog.opt_out_capturing();
    initialized = false;
  }
}
