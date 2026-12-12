import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { initAnalytics, trackPageView, identifyUser, resetAnalytics } from "@/lib/analytics";

/**
 * Handles PostHog init, page view tracking, and user identification.
 * Place inside BrowserRouter + AuthProvider.
 */
const AnalyticsProvider = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const { user } = useAuth();

  // Init on mount (respects consent check inside initAnalytics)
  useEffect(() => {
    initAnalytics();
  }, []);

  // Track page views on route change
  useEffect(() => {
    trackPageView(location.pathname);
  }, [location.pathname]);

  // Identify / reset on auth change
  useEffect(() => {
    if (user) {
      identifyUser(user.id, { email: user.email });
    } else {
      resetAnalytics();
    }
  }, [user]);

  return <>{children}</>;
};

export default AnalyticsProvider;
