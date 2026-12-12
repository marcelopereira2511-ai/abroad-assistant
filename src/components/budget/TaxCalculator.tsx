import { useState, useEffect } from "react";
import { AlertTriangle, Calculator, Loader2, ChevronDown, ChevronUp, CalendarDays, Info } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useFeatureUsage } from "@/hooks/useFeatureUsage";
import { trackEvent } from "@/lib/analytics";

const TAX_COUNTRIES = [
  "Australia","Brazil","Canada","Cyprus","France","Germany","Ireland",
  "Luxembourg","Netherlands","Norway","Portugal","Singapore","Spain","Switzerland",
  "Thailand","UAE","United Kingdom","United States",
];

const COUNTRY_CURRENCY: Record<string, string> = {
  Australia: "AUD", Brazil: "BRL", Canada: "CAD", Cyprus: "EUR",
  France: "EUR", Germany: "EUR", Ireland: "EUR", Luxembourg: "EUR",
  Netherlands: "EUR", Norway: "NOK", Portugal: "EUR", Singapore: "SGD",
  Spain: "EUR", Switzerland: "CHF", Thailand: "THB", UAE: "AED",
  "United Kingdom": "GBP", "United States": "USD",
};

const SWISS_CANTONS = [
  "Zug","Schwyz","Nidwalden","Uri","Obwalden","Appenzell Innerrhoden","Glarus",
  "Thurgau","Schaffhausen","Graubünden","St. Gallen","Aargau","Solothurn",
  "Basel-Landschaft","Lucerne","Bern","Fribourg","Neuchâtel","Jura",
  "Valais","Ticino","Vaud","Geneva","Basel-Stadt","Zurich",
];

const US_STATES = [
  "Alabama","Alaska","Arizona","Arkansas","California","Colorado","Connecticut",
  "Delaware","Florida","Georgia","Hawaii","Idaho","Illinois","Indiana","Iowa",
  "Kansas","Kentucky","Louisiana","Maine","Maryland","Massachusetts","Michigan",
  "Minnesota","Mississippi","Missouri","Montana","Nebraska","Nevada","New Hampshire",
  "New Jersey","New Mexico","New York","North Carolina","North Dakota","Ohio",
  "Oklahoma","Oregon","Pennsylvania","Rhode Island","South Carolina","South Dakota",
  "Tennessee","Texas","Utah","Vermont","Virginia","Washington","West Virginia",
  "Wisconsin","Wyoming","District of Columbia",
];

const CA_PROVINCES = [
  "Alberta","British Columbia","Ontario","Quebec","Nova Scotia","New Brunswick",
  "Manitoba","Saskatchewan","PEI","Newfoundland",
];

const TAX_CACHE_KEY = "abroad_tax_result";

interface TaxResult {
  country: string;
  currency: string;
  gross_annual: number;
  brackets: { range: string; rate: string; tax: number }[];
  total_income_tax: number;
  social_security: number;
  social_security_note?: string;
  special_deductions?: number;
  special_deduction_label?: string;
  regional_tax?: number;
  regional_tax_label?: string;
  total_deductions: number;
  net_annual: number;
  net_monthly: number;
  effective_tax_rate: string;
  assumptions: string[];
  source?: "hardcoded" | "ai";
  is_expat?: boolean;
}

function getCachedTax(key: string): TaxResult | null {
  try {
    const raw = localStorage.getItem(TAX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.key === key) return parsed.result;
  } catch {}
  return null;
}

function setCachedTax(key: string, result: TaxResult) {
  localStorage.setItem(TAX_CACHE_KEY, JSON.stringify({ key, result }));
}

const fmt = (n: number | undefined) => (n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 });

// ─── Expat Special Regime Calculator ───
function calcSpecialRegime(result: TaxResult, regime: string): TaxResult | null {
  const salary = result.gross_annual;
  const ss = result.social_security;

  if (regime === "nhr" && result.country === "Portugal") {
    const flatTax = Math.round(salary * 0.20);
    const totalDeductions = flatTax + ss;
    return {
      ...result,
      total_income_tax: flatTax,
      brackets: [{ range: "All income", rate: "20.0%", tax: flatTax }],
      total_deductions: totalDeductions,
      net_annual: salary - totalDeductions,
      net_monthly: Math.round((salary - totalDeductions) / 12),
      effective_tax_rate: salary > 0 ? ((totalDeductions / salary) * 100).toFixed(1) + "%" : "0%",
      assumptions: ["NHR/IFICI regime: flat 20% on employment income", "Social security at 11% still applies"],
    };
  }

  if (regime === "30ruling" && result.country === "Netherlands") {
    const taxableIncome = Math.round(salary * 0.70);
    // Recalculate brackets on 70% income (2026 rates)
    const brackets = [
      { min: 0, max: 38883, rate: 0.3575 },
      { min: 38883, max: 78426, rate: 0.3756 },
      { min: 78426, max: Infinity, rate: 0.495 },
    ];
    let incomeTax = 0;
    const details: { range: string; rate: string; tax: number }[] = [];
    for (const b of brackets) {
      if (taxableIncome <= b.min) {
        details.push({ range: `${fmt(b.min)} – ${b.max === Infinity ? "above" : fmt(b.max)}`, rate: `${(b.rate * 100).toFixed(1)}%`, tax: 0 });
        continue;
      }
      const upper = Math.min(taxableIncome, b.max === Infinity ? taxableIncome : b.max);
      const taxableInBracket = Math.max(0, upper - b.min);
      const bracketTax = Math.round(taxableInBracket * b.rate);
      incomeTax += bracketTax;
      details.push({ range: `${fmt(b.min)} – ${b.max === Infinity ? "above" : fmt(b.max)}`, rate: `${(b.rate * 100).toFixed(1)}%`, tax: bracketTax });
    }
    // Apply NL credits on reduced income
    let ahk = 3362;
    if (taxableIncome > 22660) ahk = Math.max(0, 3362 - (taxableIncome - 22660) * 0.06670);
    if (taxableIncome > 73031) ahk = 0;
    let ak = 0;
    if (taxableIncome <= 11491) ak = taxableIncome * 0.08425;
    else if (taxableIncome <= 24821) ak = 968 + (taxableIncome - 11491) * 0.31433;
    else if (taxableIncome <= 39898) ak = 5158;
    else if (taxableIncome <= 124935) ak = Math.max(0, 5158 - (taxableIncome - 39898) * 0.06510);
    const totalCredits = Math.round(ahk) + Math.round(ak);
    incomeTax = Math.max(0, incomeTax - totalCredits);

    const totalDeductions = incomeTax;
    return {
      ...result,
      total_income_tax: incomeTax,
      brackets: details,
      social_security: 0,
      social_security_note: "SS included in bracket rates",
      total_deductions: totalDeductions,
      net_annual: salary - totalDeductions,
      net_monthly: Math.round((salary - totalDeductions) / 12),
      effective_tax_rate: salary > 0 ? ((totalDeductions / salary) * 100).toFixed(1) + "%" : "0%",
      assumptions: [
        "30% Ruling: 30% of gross salary is tax-free",
        `Taxable income: €${fmt(taxableIncome)} (70% of gross)`,
        "Tax credits applied on reduced income",
      ],
    };
  }

  if (regime === "beckham" && result.country === "Spain") {
    let flatTax: number;
    if (salary <= 600000) {
      flatTax = Math.round(salary * 0.24);
    } else {
      flatTax = Math.round(600000 * 0.24 + (salary - 600000) * 0.47);
    }
    const totalDeductions = flatTax + ss;
    return {
      ...result,
      total_income_tax: flatTax,
      brackets: [
        { range: `0 – 600,000`, rate: "24.0%", tax: Math.round(Math.min(salary, 600000) * 0.24) },
        ...(salary > 600000 ? [{ range: "600,000 – above", rate: "47.0%", tax: Math.round((salary - 600000) * 0.47) }] : []),
      ],
      total_deductions: totalDeductions,
      net_annual: salary - totalDeductions,
      net_monthly: Math.round((salary - totalDeductions) / 12),
      effective_tax_rate: salary > 0 ? ((totalDeductions / salary) * 100).toFixed(1) + "%" : "0%",
      assumptions: ["Beckham Law: flat 24% on income up to €600,000, 47% above", "Social security still applies"],
    };
  }

  return null;
}

// ─── Expandable Row ───
const ExpandableRow = ({ label, value, negative = false, children }: {
  label: string; value: number; negative?: boolean; children?: React.ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const hasChildren = !!children;

  return (
    <div>
      <button
        onClick={() => hasChildren && setOpen(!open)}
        className={`w-full flex justify-between items-center text-sm py-1 ${hasChildren ? "cursor-pointer hover:bg-muted/50 -mx-1 px-1 rounded" : ""}`}
      >
        <span className="text-muted-foreground flex items-center gap-1">
          {label}
          {hasChildren && (open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
        </span>
        <span className={`font-medium tabular-nums ${negative ? "text-destructive" : ""}`}>
          {negative ? "−" : ""}{fmt(Math.abs(value))}
        </span>
      </button>
      {hasChildren && open && (
        <div className="ml-3 pl-2 border-l border-border/50 mb-1 space-y-0.5">
          {children}
        </div>
      )}
    </div>
  );
};

// ─── Regional Warning Banner ───
const RegionalWarning = ({ country, region, setRegion }: {
  country: string; region: string; setRegion: (r: string) => void;
}) => {
  if (country === "Switzerland") {
    return (
      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 space-y-2">
        <div className="flex gap-2 items-start">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-800 dark:text-amber-300">
            <strong>Federal tax only.</strong> Cantonal and municipal taxes typically add 15–35% effective rate on top.
            Total effective rate is usually 20–40% depending on canton. Zug and Schwyz are lowest; Geneva and Vaud are highest.
          </p>
        </div>
        <select
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          className="input-field text-sm"
        >
          <option value="">Select Canton (optional)</option>
          {SWISS_CANTONS.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
    );
  }

  if (country === "United States") {
    return (
      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 space-y-2">
        <div className="flex gap-2 items-start">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-800 dark:text-amber-300">
            <strong>Federal tax only.</strong> State income taxes are NOT included. They range from 0% (Texas, Florida, Nevada, Washington, Wyoming, South Dakota, Alaska) to 13.3% (California).
          </p>
        </div>
        <select
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          className="input-field text-sm"
        >
          <option value="">Select State (optional)</option>
          {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
    );
  }

  if (country === "Canada") {
    return (
      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 space-y-2">
        <div className="flex gap-2 items-start">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-800 dark:text-amber-300">
            <strong>Federal tax only.</strong> Provincial income taxes are NOT included. They add approximately 6–17% depending on province.
          </p>
        </div>
        <select
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          className="input-field text-sm"
        >
          <option value="">Select Province (optional)</option>
          {CA_PROVINCES.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
    );
  }

  return null;
};

// ─── Special Regime Card ───
const SpecialRegimeCard = ({ result, regime, title, description, note }: {
  result: TaxResult; regime: string; title: string; description: string; note: string;
}) => {
  const [open, setOpen] = useState(false);
  const specialResult = calcSpecialRegime(result, regime);
  if (!specialResult) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full card-surface p-3 flex items-center justify-between hover:bg-muted/30 transition-colors active:scale-[0.98]">
        <div className="text-left">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {open ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="card-surface border-t-0 rounded-t-none p-3 space-y-3">
          {/* Side-by-side comparison */}
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="p-2 bg-muted/40 rounded-md">
              <p className="text-[0.65rem] text-muted-foreground font-medium mb-1">Standard</p>
              <p className="text-sm font-bold tabular-nums">{result.currency} {fmt(result.net_annual)}</p>
              <p className="text-[0.6rem] text-muted-foreground">{result.effective_tax_rate} effective</p>
            </div>
            <div className="p-2 bg-primary/5 border border-primary/20 rounded-md">
              <p className="text-[0.65rem] text-primary font-medium mb-1">{title.split("(")[0].trim()}</p>
              <p className="text-sm font-bold tabular-nums text-primary">{specialResult.currency} {fmt(specialResult.net_annual)}</p>
              <p className="text-[0.6rem] text-muted-foreground">{specialResult.effective_tax_rate} effective</p>
            </div>
          </div>
          <div className="text-center">
            <p className="text-xs font-medium" style={{ color: "hsl(var(--success))" }}>
              You save {result.currency} {fmt(specialResult.net_annual - result.net_annual)}/year with this regime
            </p>
          </div>
          <p className="text-[0.65rem] text-muted-foreground bg-muted/30 rounded p-2">{note}</p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};

// ─── Main TaxCalculator ───
const TaxCalculator = () => {
  const { count: taxUsed, limit: TAX_LIMIT, isLimitReached: taxLimitReached, increment: incrementTax } = useFeatureUsage("tax");
  const [salary, setSalary] = useState("45000");
  const [country, setCountry] = useState("Germany");
  const [isExpat, setIsExpat] = useState(false);
  const [region, setRegion] = useState("");
  const currency = COUNTRY_CURRENCY[country] || "EUR";
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TaxResult | null>(null);

  const cacheKey = `${salary}|${country}|${isExpat}|${region}`;

  useEffect(() => {
    const cached = getCachedTax(cacheKey);
    if (cached) setResult(cached);
  }, []);

  const handleCountryChange = (c: string) => {
    setCountry(c);
    setResult(null);
    setRegion("");
  };

  const handleCalculate = async () => {
    const cached = getCachedTax(cacheKey);
    if (cached) { setResult(cached); return; }

    if (taxLimitReached) {
      toast.error("You've reached the free limit for tax calculations.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("estimate-tax", {
        body: { salary: parseFloat(salary), country, currency, isExpat, region: region || undefined },
        headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setResult(data as TaxResult);
      setCachedTax(cacheKey, data as TaxResult);
      await incrementTax();
      trackEvent("tax_calculated", { country });
    } catch (err) {
      const stale = getCachedTax(cacheKey);
      if (stale) {
        setResult(stale);
        toast.info("Using cached tax estimate (offline mode)");
      } else {
        toast.error(err instanceof Error ? err.message : "Failed to estimate taxes");
      }
    } finally {
      setLoading(false);
    }
  };

  const showRegionalWarning = ["Switzerland", "United States", "Canada"].includes(country);
  const hasSpecialRegimes = ["Portugal", "Netherlands", "Spain"].includes(country);

  return (
    <div className="space-y-4 section-fade-in">
      <h2 className="text-lg font-semibold">Tax Estimator</h2>

      {/* 2026 info banner */}
      <div className="rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-3 flex gap-2 items-start">
        <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
        <p className="text-xs text-blue-800 dark:text-blue-300">
          All rates updated for 2026. Portugal underwent a major tax reform — significantly lower rates than 2025.
        </p>
      </div>

      <div className="card-surface p-4 space-y-4">
        {/* Expat Toggle */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <label htmlFor="expat-toggle" className="text-sm font-medium">
              {isExpat ? "I am an Expat" : "I am a Local Resident"}
            </label>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="w-3.5 h-3.5 text-muted-foreground cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-[240px] text-xs">
                  Expats often have different social security obligations. Toggle to see your estimated take-home based on your residency status.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <Switch
            id="expat-toggle"
            checked={isExpat}
            onCheckedChange={(v) => { setIsExpat(v); setResult(null); }}
          />
        </div>

        <div>
          <label className="text-xs text-muted-foreground font-medium mb-1 block">Country</label>
          <select value={country} onChange={(e) => handleCountryChange(e.target.value)} className="input-field">
            {TAX_COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-muted-foreground font-medium mb-1 block">Currency</label>
          <p className="input-field bg-muted/50 text-sm">{currency}</p>
        </div>

        {/* Regional selector inline */}
        {showRegionalWarning && (
          <RegionalWarning country={country} region={region} setRegion={(r) => { setRegion(r); setResult(null); }} />
        )}

        <div>
          <label className="text-xs text-muted-foreground font-medium mb-1 block">Gross Annual Salary</label>
          <input
            type="number"
            value={salary}
            onChange={(e) => { setSalary(e.target.value); setResult(null); }}
            className="input-field text-lg font-semibold tabular-nums"
            min={0}
          />
        </div>
        <button onClick={handleCalculate} disabled={loading || !salary || taxLimitReached} className="btn-primary w-full gap-2">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calculator className="w-4 h-4" />}
          {loading ? "Calculating…" : "Calculate Tax"}
        </button>
        <p className="text-xs text-muted-foreground text-center">
          {taxLimitReached
            ? "You've reached the free limit for tax calculations. More options coming soon!"
            : `${taxUsed} of ${TAX_LIMIT} free calculations used`}
        </p>
      </div>

      {/* ─── Results ─── */}
      {result && (
        <div className="card-surface p-4 space-y-3 section-fade-in">
          {/* Header with badge */}
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              {result.country} — {result.currency} {fmt(result.gross_annual)}
            </h3>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  {result.source === "hardcoded" ? (
                    <span className="flex items-center gap-1 text-[0.6rem] font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 cursor-help">
                      <CalendarDays className="w-3 h-3" />
                      Verified 2026
                    </span>
                  ) : (
                    <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                      AI Estimate
                    </span>
                  )}
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-[220px] text-xs">
                  {result.source === "hardcoded"
                    ? "Tax rates verified for fiscal year 2026. Rates are updated annually."
                    : "This estimate was generated by AI and may not be fully accurate."}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {/* ─── Structured Breakdown ─── */}
          <div className="space-y-1">
            {/* Gross */}
            <div className="flex justify-between text-sm py-1">
              <span className="font-medium">Gross Annual Income</span>
              <span className="font-semibold tabular-nums text-foreground">+{fmt(result.gross_annual)}</span>
            </div>

            <div className="border-t border-border/50" />

            {/* Income Tax — expandable */}
            <ExpandableRow label="Income Tax" value={result.total_income_tax} negative>
              {result.brackets?.map((b, i) => (
                <div key={i} className="flex justify-between text-xs py-0.5">
                  <span className="text-muted-foreground">{b.range} @ {b.rate}</span>
                  <span className="tabular-nums text-destructive">{b.tax > 0 ? `−${fmt(b.tax)}` : "0"}</span>
                </div>
              ))}
            </ExpandableRow>

            {/* Social Security — expandable */}
            <ExpandableRow label="Social Security" value={result.social_security} negative>
              {result.social_security_note && (
                <p className="text-xs text-muted-foreground py-0.5">{result.social_security_note}</p>
              )}
              {isExpat && result.social_security === 0 && (
                <p className="text-xs text-primary py-0.5">Expat: exempt from employee contributions</p>
              )}
            </ExpandableRow>

            {/* Special Deductions (NL credits, AU LITO, etc.) */}
            {result.special_deductions && result.special_deductions > 0 && (
              <div className="flex justify-between text-sm py-1">
                <span className="text-muted-foreground text-xs">{result.special_deduction_label || "Special Deductions"}</span>
                <span className="font-medium tabular-nums" style={{ color: "hsl(var(--success))" }}>+{fmt(result.special_deductions)}</span>
              </div>
            )}

            {/* Regional Tax */}
            {result.regional_tax && result.regional_tax > 0 && (
              <div className="flex justify-between text-sm py-1">
                <span className="text-muted-foreground text-xs">{result.regional_tax_label || "Regional Tax"}</span>
                <span className="font-medium tabular-nums text-destructive">−{fmt(result.regional_tax)}</span>
              </div>
            )}

            <div className="border-t border-border/50" />

            {/* Total Deductions */}
            <div className="flex justify-between text-sm py-1">
              <span className="font-semibold text-muted-foreground">Total Deductions</span>
              <span className="font-bold tabular-nums text-destructive">−{fmt(result.total_deductions)}</span>
            </div>

            <div className="border-t border-border" />

            {/* Net */}
            <div className="pt-1 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-sm font-bold">Net Annual Income</span>
                <span className="text-xl font-bold tabular-nums" style={{ color: "hsl(var(--success))" }}>
                  {fmt(result.net_annual)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Net Monthly Income</span>
                <span className="text-base font-semibold tabular-nums" style={{ color: "hsl(var(--success))" }}>
                  {fmt(result.net_monthly)}
                </span>
              </div>
              <div className="flex justify-end">
                <span className="text-[0.65rem] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                  Effective Rate: {result.effective_tax_rate}
                </span>
              </div>
            </div>
          </div>

          {/* Assumptions */}
          {result.assumptions && result.assumptions.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground font-medium hover:text-foreground transition-colors">
                <ChevronDown className="w-3 h-3" />
                Assumptions ({result.assumptions.length})
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="space-y-0.5 mt-1">
                  {result.assumptions.map((a, i) => (
                    <li key={i} className="text-xs text-muted-foreground">• {a}</li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          )}

          {/* Disclaimer */}
          <p className="text-[0.6rem] text-muted-foreground/70 leading-relaxed pt-2 border-t border-border/30">
            These are estimates only. Tax laws change frequently and individual circumstances vary.
            This calculator does not account for all possible deductions, credits, or special regimes.
            Consult a qualified local tax professional for accurate advice.
          </p>
        </div>
      )}

      {/* ─── Special Expat Regimes ─── */}
      {result && hasSpecialRegimes && (
        <div className="space-y-2 section-fade-in">
          <h3 className="text-sm font-semibold text-foreground">Special Expat Regimes</h3>

          {country === "Portugal" && (
            <SpecialRegimeCard
              result={result}
              regime="nhr"
              title="NHR / IFICI Regime (New Residents)"
              description="Flat 20% on employment income for 10 years"
              note="Available to new tax residents who haven't lived in Portugal in the last 5 years. Apply within the year of becoming tax resident."
            />
          )}

          {country === "Netherlands" && (
            <SpecialRegimeCard
              result={result}
              regime="30ruling"
              title="30% Ruling (Expat Ruling)"
              description="30% of gross salary is tax-free for up to 5 years"
              note="Available to employees recruited from abroad with specific expertise. Must be applied for within 4 months of starting employment."
            />
          )}

          {country === "Spain" && (
            <SpecialRegimeCard
              result={result}
              regime="beckham"
              title="Beckham Law (Régimen de Impatriados)"
              description="Flat 24% on income up to €600,000"
              note="Available to workers who move to Spain for employment and haven't been tax resident in Spain for the past 5 years."
            />
          )}
        </div>
      )}

      {/* General disclaimer */}
      <div className="card-surface p-3 flex gap-2 items-start">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "hsl(var(--warning))" }} />
        <p className="text-xs text-muted-foreground">
          These are estimates only. Tax laws change frequently. Consult a local tax professional for accurate advice.
        </p>
      </div>
    </div>
  );
};

export default TaxCalculator;
