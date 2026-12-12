import { useState, useEffect, useCallback } from "react";
import { ArrowDownUp, Save, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import TaxCalculator from "@/components/budget/TaxCalculator";
import { trackEvent } from "@/lib/analytics";

const CATEGORIES = ["Housing", "Food", "Transport", "Healthcare", "Entertainment", "Other"] as const;
type Category = (typeof CATEGORIES)[number];
const COLORS = [
  "#2B7FE8",
  "#00D4AA",
  "hsl(38, 92%, 50%)",
  "hsl(0, 72%, 51%)",
  "#1A8FE3",
  "#00B894",
];

const CURRENCIES = [
  "EUR","USD","GBP","CHF","SEK","NOK","DKK","PLN","CZK","HUF",
  "RON","BGN","TRY","JPY","CNY","INR","BRL","AUD","CAD","MXN",
  "ZAR","KRW","SGD","THB","PHP","IDR","MYR","NZD","AED","SAR",
];

const RATE_CACHE_KEY = "abroad_exchange_rates";
const RATE_CACHE_TTL = 1000 * 60 * 60; // 1 hour

function getCachedRates(): { rates: Record<string, number>; base: string; ts: number } | null {
  try {
    const raw = localStorage.getItem(RATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.ts < RATE_CACHE_TTL) return parsed;
  } catch {}
  return null;
}

function setCachedRates(base: string, rates: Record<string, number>) {
  localStorage.setItem(RATE_CACHE_KEY, JSON.stringify({ base, rates, ts: Date.now() }));
}

const BudgetPage = () => {
  const [activeTab, setActiveTab] = useState<"budget" | "converter" | "tax">("budget");

  return (
    <div className="page-content">
      <div className="flex gap-1 p-1 bg-muted rounded-lg mb-6 section-fade-in">
        {([
          { key: "budget" as const, label: "Budget" },
          { key: "converter" as const, label: "Currency" },
          { key: "tax" as const, label: "Tax" },
        ]).map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`relative flex-1 py-2 text-sm font-medium rounded-md transition-all duration-150 active:scale-[0.97] ${
              activeTab === tab.key ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"
            }`}
          >
            {tab.label}
            {activeTab === tab.key && (
              <span className="absolute bottom-0 left-1/4 right-1/4 h-0.5 rounded-full gradient-bg" />
            )}
          </button>
        ))}
      </div>

      {activeTab === "budget" && <BudgetCalculator />}
      {activeTab === "converter" && <CurrencyConverter />}
      {activeTab === "tax" && <TaxCalculator />}
    </div>
  );
};

/* ────────────────── BUDGET CALCULATOR ────────────────── */


const BudgetCalculator = () => {
  const { user } = useAuth();
  const [amounts, setAmounts] = useState<Record<Category, number>>({
    Housing: 850, Food: 350, Transport: 120, Healthcare: 80, Entertainment: 150, Other: 100,
  });
  const [saving, setSaving] = useState(false);
  const [budgetCount, setBudgetCount] = useState<number | null>(null);
  const [profile, setProfile] = useState<{ preferred_currency: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    // Load profile + budget count
    const load = async () => {
      const [profRes, countRes, latestRes] = await Promise.all([
        supabase.from("profiles").select("preferred_currency").eq("id", user.id).single(),
        supabase.from("budgets").select("id", { count: "exact", head: true }).eq("user_id", user.id),
        supabase.from("budgets").select("*").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(1),
      ]);
      if (profRes.data) setProfile(profRes.data);
      if (countRes.count !== null) setBudgetCount(countRes.count);
      if (latestRes.data && latestRes.data.length > 0) {
        const b = latestRes.data[0];
        setAmounts({
          Housing: Number(b.housing), Food: Number(b.food), Transport: Number(b.transport),
          Healthcare: Number(b.healthcare), Entertainment: Number(b.entertainment), Other: Number(b.other),
        });
      }
    };
    load();
  }, [user]);

  const total = Object.values(amounts).reduce((a, b) => a + b, 0);
  const currSymbol = profile?.preferred_currency === "USD" ? "$" : profile?.preferred_currency === "GBP" ? "£" : "€";
  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    const payload = {
      user_id: user.id,
      housing: amounts.Housing,
      food: amounts.Food,
      transport: amounts.Transport,
      healthcare: amounts.Healthcare,
      entertainment: amounts.Entertainment,
      other: amounts.Other,
      currency: profile?.preferred_currency || "EUR",
      updated_at: new Date().toISOString(),
    };

    // Upsert: if they already have a budget, update it
    if (budgetCount && budgetCount > 0) {
      const { data: existing } = await supabase.from("budgets").select("id").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(1);
      if (existing && existing[0]) {
        const { error } = await supabase.from("budgets").update(payload).eq("id", existing[0].id);
        if (error) { toast.error(error.message); } else { toast.success("Budget updated!"); trackEvent("budget_saved"); }
      }
    } else {
      const { error } = await supabase.from("budgets").insert(payload);
      if (error) { toast.error(error.message); } else { toast.success("Budget saved!"); setBudgetCount((c) => (c ?? 0) + 1); trackEvent("budget_saved"); }
    }
    setSaving(false);
  };

  return (
    <div className="space-y-4 section-fade-in">
      <h2 className="text-lg font-semibold">Monthly Budget</h2>

      {/* Bar chart */}
      <div className="card-surface p-4 md:p-6">
        <div className="flex items-end gap-2 md:gap-3 h-32 md:h-40 mb-3">
          {CATEGORIES.map((cat, i) => {
            const pct = total > 0 ? (amounts[cat] / total) * 100 : 0;
            return (
              <div key={cat} className="flex-1 flex flex-col items-center gap-1">
                <span className="text-[0.6rem] text-muted-foreground font-medium tabular-nums">{Math.round(pct)}%</span>
                <div
                  className="w-full rounded-t-md transition-all duration-300"
                  style={{ height: `${pct}%`, backgroundColor: COLORS[i], minHeight: 4 }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 flex-wrap">
          {CATEGORIES.map((cat, i) => (
            <span key={cat} className="flex items-center gap-1 text-[0.6rem] text-muted-foreground">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[i] }} />
              {cat}
            </span>
          ))}
        </div>
      </div>

      {/* Total */}
      <div className="card-surface p-4 text-center">
        <p className="text-sm text-muted-foreground">Total Monthly</p>
        <p className="text-2xl font-bold text-foreground tabular-nums">{currSymbol}{total.toLocaleString()}</p>
      </div>

      {/* Category inputs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {CATEGORIES.map((cat) => (
          <div key={cat} className="card-surface p-3 flex items-center gap-3">
            <span className="text-sm font-medium flex-1">{cat}</span>
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground text-sm">{currSymbol}</span>
              <input
                type="number"
                value={amounts[cat]}
                onChange={(e) => setAmounts((prev) => ({ ...prev, [cat]: Number(e.target.value) || 0 }))}
                className="w-20 text-right bg-transparent text-sm font-medium outline-none tabular-nums"
                min={0}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Save button */}
      <button onClick={handleSave} disabled={saving} className="btn-primary w-full gap-2">
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        {saving ? "Saving…" : "Save Budget"}
      </button>

    </div>
  );
};

/* ────────────────── CURRENCY CONVERTER ────────────────── */

const CurrencyConverter = () => {
  const [amount, setAmount] = useState("1000");
  const [from, setFrom] = useState("EUR");
  const [to, setTo] = useState("USD");
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [rateBase, setRateBase] = useState("EUR");
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const fetchRates = useCallback(async (base: string) => {
    // Check cache first
    const cached = getCachedRates();
    if (cached && cached.base === base) {
      setRates(cached.rates);
      setRateBase(cached.base);
      setLastUpdated(new Date(cached.ts).toLocaleString());
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("exchange-rates", {
        body: { base },
        headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
      });
      if (error) throw error;
      if (data?.rates) {
        setRates(data.rates);
        setRateBase(data.base);
        setCachedRates(data.base, data.rates);
        setLastUpdated(data.updated || new Date().toLocaleString());
      }
    } catch (err) {
      // Fallback to cache even if expired
      const stale = getCachedRates();
      if (stale) {
        setRates(stale.rates);
        setRateBase(stale.base);
        setLastUpdated("Cached (offline)");
        toast.info("Using cached exchange rates (offline mode)");
      } else {
        toast.error("Failed to fetch exchange rates");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRates(from);
  }, [from, fetchRates]);

  const swap = () => {
    trackEvent("currency_converted", { from_currency: from, to_currency: to });
    setFrom(to);
    setTo(from);
  };

  const getRate = (): number => {
    if (!rates) return 0;
    if (rateBase === from) return rates[to] || 0;
    // If base doesn't match, cross-calculate
    const fromRate = rates[from] || 1;
    const toRate = rates[to] || 1;
    return toRate / fromRate;
  };

  const rate = getRate();
  const converted = parseFloat(amount || "0") * rate;

  return (
    <div className="space-y-4 section-fade-in">
      <h2 className="text-lg font-semibold">Currency Converter</h2>

      <div className="card-surface p-4 space-y-4">
        <div>
          <label className="text-xs text-muted-foreground font-medium mb-1 block">Amount</label>
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="input-field text-lg font-semibold tabular-nums"
            min={0}
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="flex-1">
            <label className="text-xs text-muted-foreground font-medium mb-1 block">From</label>
            <select value={from} onChange={(e) => setFrom(e.target.value)} className="input-field">
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <button onClick={swap} className="btn-ghost p-2 rounded-full mt-5">
            <ArrowDownUp className="w-5 h-5" />
          </button>
          <div className="flex-1">
            <label className="text-xs text-muted-foreground font-medium mb-1 block">To</label>
            <select value={to} onChange={(e) => setTo(e.target.value)} className="input-field">
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <div className="text-center pt-2 border-t">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-3">
              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              <span className="text-sm text-muted-foreground">Fetching live rates…</span>
            </div>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Converted amount</p>
              <p className="text-2xl font-bold text-foreground tabular-nums">
                {converted.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {to}
              </p>
              {rate > 0 && (
                <p className="text-xs text-muted-foreground mt-1">1 {from} = {rate.toFixed(4)} {to}</p>
              )}
            </>
          )}
        </div>
      </div>

      {lastUpdated && (
        <p className="text-xs text-muted-foreground text-center">Last updated: {lastUpdated}</p>
      )}
    </div>
  );
};

export default BudgetPage;
