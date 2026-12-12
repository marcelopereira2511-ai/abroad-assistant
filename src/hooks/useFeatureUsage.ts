import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { trackEvent } from "@/lib/analytics";

const LIMITS: Record<string, number> = {
  chat: 10,
  tax: 2,
  itinerary: 3,
};

export function useFeatureUsage(feature: string) {
  const { user } = useAuth();
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const limit = LIMITS[feature] ?? Infinity;

  const load = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    const { data } = await supabase
      .from("feature_usage" as any)
      .select("count")
      .eq("user_id", user.id)
      .eq("feature", feature)
      .maybeSingle();
    setCount((data as any)?.count ?? 0);
    setLoading(false);
  }, [user, feature]);

  useEffect(() => { load(); }, [load]);

  // SECURITY: Increment usage via server-side edge function
  // This prevents client-side manipulation of usage counters
  const increment = useCallback(async () => {
    if (!user) return false;
    try {
      // Always fetch a fresh (possibly refreshed) token — the context session
      // may hold an expired access_token if TOKEN_REFRESHED hasn't fired yet.
      const { data: { session: freshSession } } = await supabase.auth.getSession();
      if (!freshSession?.access_token) return false;
      const { data, error } = await supabase.functions.invoke("increment-usage", {
        body: { feature },
        headers: { Authorization: `Bearer ${freshSession.access_token}` },
      });
      if (error) throw error;
      if (data?.count !== undefined) setCount(data.count);
      return true;
    } catch {
      // Fallback: reload from DB
      await load();
      return false;
    }
  }, [user, feature, load]);

  return {
    count,
    limit,
    remaining: Math.max(0, limit - count),
    isLimitReached: count >= limit,
    increment: async () => {
      const result = await increment();
      if (count + 1 >= limit) {
        trackEvent("feature_limit_reached", { feature });
      }
      return result;
    },
    loading,
  };
}

export function useAllFeatureUsage() {
  const { user } = useAuth();
  const [usage, setUsage] = useState<Record<string, number>>({ chat: 0, tax: 0, itinerary: 0 });

  useEffect(() => {
    if (!user) return;
    supabase
      .from("feature_usage" as any)
      .select("feature, count")
      .eq("user_id", user.id)
      .then(({ data }) => {
        if (data) {
          const map: Record<string, number> = { chat: 0, tax: 0, itinerary: 0 };
          (data as any[]).forEach((r) => { map[r.feature] = r.count; });
          setUsage(map);
        }
      });
  }, [user]);

  return { usage, limits: LIMITS };
}
