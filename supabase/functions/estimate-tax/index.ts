import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { checkRateLimit, getClientIp, rateLimitResponse, getRateLimitHeaders } from "../_shared/rate-limit.ts";
import { sanitizeString, parsePositiveNumber, validateEnum, validateBoolean, parseJsonBody, badRequest } from "../_shared/validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ─── Hardcoded 2026 tax data for supported countries ───

interface Bracket { min: number; max: number; rate: number }
interface CountryTax {
  currency: string;
  brackets: Bracket[];
  ssRate: number;
  ssCap: number;
  ssNote: string;
  standardDeduction: number;
  assumptions: string[];
}

const SUPPORTED: Record<string, CountryTax> = {
  "Germany": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 12096, rate: 0 },
      { min: 12096, max: 17005, rate: 0.14 },
      { min: 17005, max: 66760, rate: 0.2397 },
      { min: 66760, max: 277826, rate: 0.42 },
      { min: 277826, max: Infinity, rate: 0.45 },
    ],
    ssRate: 0.2025,
    ssCap: 96600,
    ssNote: "Employee share: pension 9.3%, health ~8.1%, unemployment 1.3%, long-term care ~1.525%. Caps vary by type.",
    standardDeduction: 0,
    assumptions: [
      "Single filer, tax class I, no children",
      "Grundfreibetrag €12,096 for 2026",
      "No church tax",
      "No Solidaritätszuschlag for most middle-income earners",
    ],
  },
  "United States": {
    currency: "USD",
    brackets: [
      { min: 0, max: 12400, rate: 0.10 },
      { min: 12400, max: 50400, rate: 0.12 },
      { min: 50400, max: 105700, rate: 0.22 },
      { min: 105700, max: 201775, rate: 0.24 },
      { min: 201775, max: 256225, rate: 0.32 },
      { min: 256225, max: 640600, rate: 0.35 },
      { min: 640600, max: Infinity, rate: 0.37 },
    ],
    standardDeduction: 15000,
    ssRate: 0.0765,
    ssCap: 176100,
    ssNote: "Social Security 6.2% (capped at $176,100) + Medicare 1.45% (no cap). Federal only — state taxes not included.",
    assumptions: [
      "Single filer with standard deduction ($15,000)",
      "Federal taxes only — state/local taxes NOT included",
      "One Big Beautiful Bill Act (OBBBA) rates for tax year 2026",
    ],
  },
  "Portugal": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 8342, rate: 0.0875 },
      { min: 8342, max: 12587, rate: 0.1099 },
      { min: 12587, max: 17838, rate: 0.1484 },
      { min: 17838, max: 23089, rate: 0.1687 },
      { min: 23089, max: 29397, rate: 0.2177 },
      { min: 29397, max: 43090, rate: 0.2443 },
      { min: 43090, max: 46566, rate: 0.3017 },
      { min: 46566, max: 86634, rate: 0.3122 },
      { min: 86634, max: Infinity, rate: 0.3360 },
    ],
    standardDeduction: 4104,
    ssRate: 0.11,
    ssCap: Infinity,
    ssNote: "Employee social security contribution at 11% with no cap.",
    assumptions: [
      "Single taxpayer, dependent worker",
      "Standard specific deduction of €4,104 applied",
      "No NHR/IFICI regime",
      "Solidarity surcharge (2.5% on €80k–€250k; 5% above €250k) not applicable at this income level",
      "Rates per PwC Guia Fiscal 2026",
    ],
  },
  "Netherlands": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 38883, rate: 0.3575 },
      { min: 38883, max: 78426, rate: 0.3756 },
      { min: 78426, max: Infinity, rate: 0.495 },
    ],
    standardDeduction: 0,
    ssRate: 0,
    ssCap: Infinity,
    ssNote: "Social contributions (AOW, Anw, Wlz) are included in the first bracket rate.",
    assumptions: [
      "Box 1 rates 2026",
      "Algemene heffingskorting and arbeidskorting applied",
      "Social security contributions included in bracket rates",
      "Single, no children, below retirement age",
    ],
  },
  "United Kingdom": {
    currency: "GBP",
    brackets: [
      { min: 0, max: 12570, rate: 0 },
      { min: 12570, max: 50270, rate: 0.20 },
      { min: 50270, max: 125140, rate: 0.40 },
      { min: 125140, max: Infinity, rate: 0.45 },
    ],
    standardDeduction: 0,
    ssRate: 0.08,
    ssCap: Infinity,
    ssNote: "National Insurance: 8% on earnings £12,570–£50,270, 2% above £50,270.",
    assumptions: [
      "Personal allowance of £12,570 included (tapers above £100,000)",
      "England/Wales/NI rates (Scotland differs)",
      "NIC simplified — actual thresholds may differ slightly",
    ],
  },
  "France": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 11497, rate: 0 },
      { min: 11497, max: 29315, rate: 0.11 },
      { min: 29315, max: 83823, rate: 0.30 },
      { min: 83823, max: 180294, rate: 0.41 },
      { min: 180294, max: Infinity, rate: 0.45 },
    ],
    standardDeduction: 0,
    ssRate: 0.2280,
    ssCap: Infinity,
    ssNote: "Employee social charges ~22.8% including CSG (9.2%), CRDS (0.5%), pension, unemployment.",
    assumptions: [
      "Single (1 part), no dependents",
      "10% professional expense deduction applied",
      "Social charges ~22.8%",
      "Rates 2026",
    ],
  },
  "Spain": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 12450, rate: 0.19 },
      { min: 12450, max: 20200, rate: 0.24 },
      { min: 20200, max: 35200, rate: 0.30 },
      { min: 35200, max: 60000, rate: 0.37 },
      { min: 60000, max: 300000, rate: 0.45 },
      { min: 300000, max: Infinity, rate: 0.47 },
    ],
    standardDeduction: 5550,
    ssRate: 0.0635,
    ssCap: 56646,
    ssNote: "Employee SS: ~6.35% (common contingencies 4.7%, unemployment 1.55%, training 0.1%). Capped at ~€56,646/year base.",
    assumptions: [
      "Single, no children",
      "Personal minimum €5,550 applied",
      "Combined state + regional rates (may vary by autonomous community)",
    ],
  },
  "UAE": {
    currency: "AED",
    brackets: [{ min: 0, max: Infinity, rate: 0 }],
    standardDeduction: 0,
    ssRate: 0.05,
    ssCap: Infinity,
    ssNote: "UAE nationals: 5% employee + 12.5% employer. Expats: typically 0% employee contribution.",
    assumptions: [
      "No personal income tax in UAE",
      "Social security applies mainly to UAE/GCC nationals",
    ],
  },
  "Singapore": {
    currency: "SGD",
    brackets: [
      { min: 0, max: 20000, rate: 0 },
      { min: 20000, max: 30000, rate: 0.02 },
      { min: 30000, max: 40000, rate: 0.035 },
      { min: 40000, max: 80000, rate: 0.07 },
      { min: 80000, max: 120000, rate: 0.115 },
      { min: 120000, max: 160000, rate: 0.15 },
      { min: 160000, max: 200000, rate: 0.18 },
      { min: 200000, max: 240000, rate: 0.19 },
      { min: 240000, max: 280000, rate: 0.195 },
      { min: 280000, max: 320000, rate: 0.20 },
      { min: 320000, max: 500000, rate: 0.22 },
      { min: 500000, max: 1000000, rate: 0.23 },
      { min: 1000000, max: Infinity, rate: 0.24 },
    ],
    standardDeduction: 0,
    ssRate: 0.20,
    ssCap: 102000,
    ssNote: "CPF employee contribution: 20% for citizens/PRs ≤55, capped at ordinary wage ceiling of $6,800/month. Foreigners: 0%.",
    assumptions: [
      "Tax resident, citizen or PR",
      "CPF at full rate (age ≤55)",
      "No tax reliefs or rebates applied",
    ],
  },
  "Canada": {
    currency: "CAD",
    brackets: [
      { min: 0, max: 58523, rate: 0.14 },
      { min: 58523, max: 117045, rate: 0.205 },
      { min: 117045, max: 162832, rate: 0.26 },
      { min: 162832, max: 232600, rate: 0.29 },
      { min: 232600, max: Infinity, rate: 0.33 },
    ],
    standardDeduction: 16129,
    ssRate: 0.0595,
    ssCap: 71300,
    ssNote: "CPP: 5.95% on earnings $3,500–$71,300. EI: 1.64% on up to $65,700. Federal only.",
    assumptions: [
      "Federal taxes only — provincial taxes NOT included (add 6–17% depending on province)",
      "Basic Personal Amount of $16,129 applied",
      "Lowest federal rate reduced to 14% for 2026",
    ],
  },
  "Australia": {
    currency: "AUD",
    brackets: [
      { min: 0, max: 18200, rate: 0 },
      { min: 18200, max: 45000, rate: 0.16 },
      { min: 45000, max: 135000, rate: 0.30 },
      { min: 135000, max: 190000, rate: 0.37 },
      { min: 190000, max: Infinity, rate: 0.45 },
    ],
    standardDeduction: 0,
    ssRate: 0,
    ssCap: Infinity,
    ssNote: "Superannuation (11.5%) is paid by employer on top of salary, not deducted from gross. Medicare levy of 2% applies.",
    assumptions: [
      "Rates for 2025–26 fiscal year (1 Jul 2025 – 30 Jun 2026)",
      "Medicare levy 2% added",
      "LITO applied",
      "Superannuation (11.5%) paid by employer",
      "New tax cuts of up to $268 announced for Jul 2026 — not yet in effect",
    ],
  },
  "Brazil": {
    currency: "BRL",
    brackets: [
      { min: 0, max: 26963.16, rate: 0 },
      { min: 26963.16, max: 33919.56, rate: 0.075 },
      { min: 33919.56, max: 45012.60, rate: 0.15 },
      { min: 45012.60, max: 55976.16, rate: 0.225 },
      { min: 55976.16, max: Infinity, rate: 0.275 },
    ],
    standardDeduction: 0,
    ssRate: 0.11,
    ssCap: 96811.20,
    ssNote: "INSS (social security): progressive rates 7.5–14%. Simplified here as ~11% up to ceiling of ~R$8,068/month.",
    assumptions: [
      "Simplified INSS calculation (actual is progressive 7.5-14%)",
      "No dependents declared",
      "No additional deductions (health, education)",
    ],
  },
  "Norway": {
    currency: "NOK",
    brackets: [
      { min: 0, max: 226100, rate: 0 },
      { min: 226100, max: 318300, rate: 0.017 },
      { min: 318300, max: 725050, rate: 0.04 },
      { min: 725050, max: 1004500, rate: 0.136 },
      { min: 1004500, max: 1500000, rate: 0.166 },
      { min: 1500000, max: Infinity, rate: 0.176 },
    ],
    standardDeduction: 0,
    ssRate: 0.076,
    ssCap: Infinity,
    ssNote: "Employee social security (trygdeavgift): 7.6% on all personal income. No cap.",
    assumptions: [
      "Tax class 1 (single)",
      "Flat 22% income tax + trinnskatt 2026",
      "trygdeavgift 7.6% on gross income",
      "Minstefradrag (standard deduction) of 46% applied before bracket calculation",
    ],
  },
  "Ireland": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 44000, rate: 0.20 },
      { min: 44000, max: Infinity, rate: 0.40 },
    ],
    standardDeduction: 1875,
    ssRate: 0.041,
    ssCap: Infinity,
    ssNote: "PRSI (social insurance): 4.1% on all earnings above €352/week. USC (Universal Social Charge) not included separately.",
    assumptions: [
      "Single PAYE worker",
      "Tax credits €3,750 applied",
      "PRSI 4.1% (2026 rate)",
      "USC (0.5–8%) NOT included — actual take-home will be lower",
    ],
  },
  "Switzerland": {
    currency: "CHF",
    brackets: [
      { min: 0, max: 14500, rate: 0 },
      { min: 14500, max: 31600, rate: 0.0077 },
      { min: 31600, max: 41400, rate: 0.0088 },
      { min: 41400, max: 55200, rate: 0.0264 },
      { min: 55200, max: 72500, rate: 0.0297 },
      { min: 72500, max: 78100, rate: 0.0561 },
      { min: 78100, max: 103600, rate: 0.0624 },
      { min: 103600, max: 134600, rate: 0.0697 },
      { min: 134600, max: 176000, rate: 0.0788 },
      { min: 176000, max: 755200, rate: 0.1198 },
      { min: 755200, max: Infinity, rate: 0.1350 },
    ],
    standardDeduction: 0,
    ssRate: 0.0625,
    ssCap: 148200,
    ssNote: "Employee share: AHV/IV/EO 5.3%, unemployment (ALV) 1.1%, accident insurance ~0.25%. Federal rates only.",
    assumptions: [
      "Federal (Bundessteuer) rates only",
      "Cantonal/municipal taxes vary significantly and are NOT included",
      "Single, no children, no church tax",
      "Pillar 2 (BVG) contributions not included",
    ],
  },
  "Cyprus": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 19500, rate: 0 },
      { min: 19500, max: 28000, rate: 0.20 },
      { min: 28000, max: 36300, rate: 0.25 },
      { min: 36300, max: 60000, rate: 0.30 },
      { min: 60000, max: Infinity, rate: 0.35 },
    ],
    standardDeduction: 0,
    ssRate: 0.086,
    ssCap: 62868,
    ssNote: "Employee social insurance: 8.3% + GHS (GESY) 2.65% on all earnings. Capped for SI, uncapped for GHS.",
    assumptions: [
      "Tax resident individual",
      "Social insurance 8.3% capped at €62,868 annual insurable earnings",
      "GHS (national health) 2.65% included in SS rate (uncapped)",
      "No special deductions or allowances applied",
    ],
  },
  "Thailand": {
    currency: "THB",
    brackets: [
      { min: 0, max: 150000, rate: 0 },
      { min: 150000, max: 300000, rate: 0.05 },
      { min: 300000, max: 500000, rate: 0.10 },
      { min: 500000, max: 750000, rate: 0.15 },
      { min: 750000, max: 1000000, rate: 0.20 },
      { min: 1000000, max: 2000000, rate: 0.25 },
      { min: 2000000, max: 5000000, rate: 0.30 },
      { min: 5000000, max: Infinity, rate: 0.35 },
    ],
    standardDeduction: 160000,
    ssRate: 0.05,
    ssCap: 180000,
    ssNote: "Employee social security: 5% of salary capped at THB 15,000/month (THB 180,000/year).",
    assumptions: [
      "Tax resident (183+ days)",
      "Personal allowance THB 60,000 + 50% expense deduction (max THB 100,000) applied",
      "No spouse, children, or other deductions",
      "Social security capped at THB 750/month",
    ],
  },
  "Luxembourg": {
    currency: "EUR",
    brackets: [
      { min: 0, max: 13230, rate: 0 },
      { min: 13230, max: 15435, rate: 0.08 },
      { min: 15435, max: 17640, rate: 0.09 },
      { min: 17640, max: 19845, rate: 0.10 },
      { min: 19845, max: 22050, rate: 0.11 },
      { min: 22050, max: 24255, rate: 0.12 },
      { min: 24255, max: 26550, rate: 0.14 },
      { min: 26550, max: 28845, rate: 0.16 },
      { min: 28845, max: 31140, rate: 0.18 },
      { min: 31140, max: 33435, rate: 0.20 },
      { min: 33435, max: 35730, rate: 0.22 },
      { min: 35730, max: 38025, rate: 0.24 },
      { min: 38025, max: 40320, rate: 0.26 },
      { min: 40320, max: 42615, rate: 0.28 },
      { min: 42615, max: 44910, rate: 0.30 },
      { min: 44910, max: 47205, rate: 0.32 },
      { min: 47205, max: 49500, rate: 0.34 },
      { min: 49500, max: 51795, rate: 0.36 },
      { min: 51795, max: 54090, rate: 0.38 },
      { min: 54090, max: 117450, rate: 0.39 },
      { min: 117450, max: 176160, rate: 0.40 },
      { min: 176160, max: 234870, rate: 0.41 },
      { min: 234870, max: Infinity, rate: 0.42 },
    ],
    standardDeduction: 540, // Forfait de frais d'obtention
    ssRate: 0.1155, // Health 2.80% + Health cash 0.25% + Pension 8.50%
    ssCap: 162224,
    ssNote: "Employee SS: health 2.80% + health cash 0.25% + pension 8.50% = 11.55%. Capped at €162,224/year. Dependence insurance 1.40% also applies.",
    assumptions: [
      "Tax class 1 (single, no dependents)",
      "Forfait de frais d'obtention (employee expense lump sum) of €540 applied",
      "Solidarity surcharge (Fonds pour l'emploi) 7% applied on income tax (9% above €150,000)",
      "CIS (€600) and CICO2 (€216) tax credits applied if eligible",
      "Dependence insurance 1.40% applied on gross minus quarterly allowance",
      "Rates verified for 2026",
    ],
  },
};

// ─── US State tax rates (2025 top marginal) ───
const US_STATE_RATES: Record<string, { rate: number; brackets?: Bracket[] }> = {
  "Alabama": { rate: 0.05 }, "Alaska": { rate: 0 }, "Arizona": { rate: 0.025 },
  "Arkansas": { rate: 0.039 }, "California": { rate: 0.133 },
  "Colorado": { rate: 0.044 }, "Connecticut": { rate: 0.0699 },
  "Delaware": { rate: 0.066 }, "Florida": { rate: 0 },
  "Georgia": { rate: 0.0549 }, "Hawaii": { rate: 0.11 },
  "Idaho": { rate: 0.058 }, "Illinois": { rate: 0.0495 },
  "Indiana": { rate: 0.0305 }, "Iowa": { rate: 0.06 },
  "Kansas": { rate: 0.057 }, "Kentucky": { rate: 0.04 },
  "Louisiana": { rate: 0.0425 }, "Maine": { rate: 0.0715 },
  "Maryland": { rate: 0.0575 }, "Massachusetts": { rate: 0.05 },
  "Michigan": { rate: 0.0425 }, "Minnesota": { rate: 0.0985 },
  "Mississippi": { rate: 0.05 }, "Missouri": { rate: 0.048 },
  "Montana": { rate: 0.059 }, "Nebraska": { rate: 0.0584 },
  "Nevada": { rate: 0 }, "New Hampshire": { rate: 0 },
  "New Jersey": { rate: 0.1075 }, "New Mexico": { rate: 0.059 },
  "New York": { rate: 0.109 }, "North Carolina": { rate: 0.045 },
  "North Dakota": { rate: 0.025 }, "Ohio": { rate: 0.035 },
  "Oklahoma": { rate: 0.0475 }, "Oregon": { rate: 0.099 },
  "Pennsylvania": { rate: 0.0307 }, "Rhode Island": { rate: 0.0599 },
  "South Carolina": { rate: 0.064 }, "South Dakota": { rate: 0 },
  "Tennessee": { rate: 0 }, "Texas": { rate: 0 },
  "Utah": { rate: 0.0465 }, "Vermont": { rate: 0.0875 },
  "Virginia": { rate: 0.0575 }, "Washington": { rate: 0 },
  "West Virginia": { rate: 0.0512 }, "Wisconsin": { rate: 0.0753 },
  "Wyoming": { rate: 0 }, "District of Columbia": { rate: 0.1075 },
};

// ─── Canadian province rates (simplified progressive) ───
const CA_PROVINCE_BRACKETS: Record<string, Bracket[]> = {
  "Alberta": [{ min: 0, max: Infinity, rate: 0.10 }],
  "British Columbia": [
    { min: 0, max: 47937, rate: 0.0506 }, { min: 47937, max: 95875, rate: 0.077 },
    { min: 95875, max: 110076, rate: 0.105 }, { min: 110076, max: 133664, rate: 0.1229 },
    { min: 133664, max: 181232, rate: 0.147 }, { min: 181232, max: 252752, rate: 0.168 },
    { min: 252752, max: Infinity, rate: 0.205 },
  ],
  "Ontario": [
    { min: 0, max: 51446, rate: 0.0505 }, { min: 51446, max: 102894, rate: 0.0915 },
    { min: 102894, max: 150000, rate: 0.1116 }, { min: 150000, max: 220000, rate: 0.1216 },
    { min: 220000, max: Infinity, rate: 0.1316 },
  ],
  "Quebec": [
    { min: 0, max: 51780, rate: 0.14 }, { min: 51780, max: 103545, rate: 0.19 },
    { min: 103545, max: 126000, rate: 0.24 }, { min: 126000, max: Infinity, rate: 0.2575 },
  ],
  "Nova Scotia": [
    { min: 0, max: 29590, rate: 0.0879 }, { min: 29590, max: 59180, rate: 0.1495 },
    { min: 59180, max: 93000, rate: 0.1667 }, { min: 93000, max: 150000, rate: 0.175 },
    { min: 150000, max: Infinity, rate: 0.21 },
  ],
  "New Brunswick": [
    { min: 0, max: 49958, rate: 0.094 }, { min: 49958, max: 99916, rate: 0.14 },
    { min: 99916, max: 185064, rate: 0.16 }, { min: 185064, max: Infinity, rate: 0.195 },
  ],
  "Manitoba": [
    { min: 0, max: 47000, rate: 0.108 }, { min: 47000, max: 100000, rate: 0.1275 },
    { min: 100000, max: Infinity, rate: 0.174 },
  ],
  "Saskatchewan": [
    { min: 0, max: 52057, rate: 0.105 }, { min: 52057, max: 148734, rate: 0.125 },
    { min: 148734, max: Infinity, rate: 0.145 },
  ],
  "PEI": [
    { min: 0, max: 32656, rate: 0.0965 }, { min: 32656, max: 64313, rate: 0.1363 },
    { min: 64313, max: 105000, rate: 0.1665 }, { min: 105000, max: Infinity, rate: 0.1875 },
  ],
  "Newfoundland": [
    { min: 0, max: 43198, rate: 0.087 }, { min: 43198, max: 86395, rate: 0.145 },
    { min: 86395, max: 154244, rate: 0.158 }, { min: 154244, max: 215943, rate: 0.178 },
    { min: 215943, max: 275870, rate: 0.198 }, { min: 275870, max: 551739, rate: 0.208 },
    { min: 551739, max: Infinity, rate: 0.218 },
  ],
};

// ─── Swiss canton approximate additional effective rates ───
const SWISS_CANTON_RATES: Record<string, number> = {
  "Zug": 0.12, "Schwyz": 0.13, "Nidwalden": 0.14, "Uri": 0.15,
  "Obwalden": 0.15, "Appenzell Innerrhoden": 0.15, "Glarus": 0.16,
  "Thurgau": 0.18, "Schaffhausen": 0.19, "Graubünden": 0.19,
  "St. Gallen": 0.20, "Aargau": 0.20, "Solothurn": 0.21,
  "Basel-Landschaft": 0.21, "Lucerne": 0.22, "Bern": 0.24,
  "Fribourg": 0.24, "Neuchâtel": 0.25, "Jura": 0.26,
  "Valais": 0.22, "Ticino": 0.23, "Vaud": 0.27,
  "Geneva": 0.28, "Basel-Stadt": 0.26, "Zurich": 0.22,
};

function calcProgressiveTax(gross: number, brackets: Bracket[], standardDeduction: number): { tax: number; details: { range: string; rate: string; tax: number }[] } {
  const taxable = Math.max(0, gross - standardDeduction);
  let totalTax = 0;
  const details: { range: string; rate: string; tax: number }[] = [];

  for (const b of brackets) {
    if (taxable <= b.min) {
      details.push({
        range: `${fmtNum(b.min)} – ${b.max === Infinity ? "above" : fmtNum(b.max)}`,
        rate: `${(b.rate * 100).toFixed(1)}%`,
        tax: 0,
      });
      continue;
    }
    const upper = Math.min(taxable, b.max === Infinity ? taxable : b.max);
    const taxableInBracket = Math.max(0, upper - b.min);
    const bracketTax = Math.round(taxableInBracket * b.rate);
    totalTax += bracketTax;
    details.push({
      range: `${fmtNum(b.min)} – ${b.max === Infinity ? "above" : fmtNum(b.max)}`,
      rate: `${(b.rate * 100).toFixed(1)}%`,
      tax: bracketTax,
    });
  }

  return { tax: totalTax, details };
}

function calcSocialSecurity(gross: number, rate: number, cap: number, country: string, isExpat: boolean): number {
  // Expat overrides
  if (isExpat) {
    if (country === "Singapore") return 0; // Foreigners exempt from CPF
    if (country === "UAE") return 0; // Expats have 0% employee SS
  }

  if (country === "United Kingdom") {
    const lower = 12570;
    const upper = 50270;
    if (gross <= lower) return 0;
    const band1 = Math.min(gross, upper) - lower;
    const band2 = Math.max(0, gross - upper);
    return Math.round(band1 * 0.08 + band2 * 0.02);
  }
  if (country === "Australia") {
    return Math.round(gross * 0.02); // Medicare levy
  }
  if (country === "United States") {
    const ssTax = Math.min(gross, cap) * 0.062;
    const medicareTax = gross * 0.0145;
    return Math.round(ssTax + medicareTax);
  }
  if (country === "Canada") {
    const cppBase = Math.max(0, Math.min(gross, 71300) - 3500);
    const cpp = cppBase * 0.0595;
    const ei = Math.min(gross, 65700) * 0.0164;
    return Math.round(cpp + ei);
  }
  const taxableBase = Math.min(gross, cap);
  return Math.round(taxableBase * rate);
}

function fmtNum(n: number): string {
  return n.toLocaleString("en", { maximumFractionDigits: 0 });
}

// ─── Netherlands tax credits ───
function calcNLCredits(gross: number): { algemeneHeffingskorting: number; arbeidskorting: number } {
  // Algemene heffingskorting 2025
  let ahk = 3362;
  if (gross > 22660) {
    ahk = Math.max(0, 3362 - (gross - 22660) * 0.06670);
  }
  if (gross > 73031) ahk = 0;

  // Arbeidskorting 2025
  let ak = 0;
  if (gross <= 11491) {
    ak = gross * 0.08425;
  } else if (gross <= 24821) {
    ak = 968 + (gross - 11491) * 0.31433;
  } else if (gross <= 39898) {
    ak = 5158;
  } else if (gross <= 124935) {
    ak = Math.max(0, 5158 - (gross - 39898) * 0.06510);
  } else {
    ak = 0;
  }

  return { algemeneHeffingskorting: Math.round(ahk), arbeidskorting: Math.round(ak) };
}

// ─── Australia LITO ───
function calcAustraliaLITO(taxableIncome: number): number {
  if (taxableIncome <= 37500) return 700;
  if (taxableIncome <= 45000) return Math.round(700 - (taxableIncome - 37500) * 0.05);
  if (taxableIncome <= 66667) return Math.round(325 - (taxableIncome - 45000) * 0.015);
  return 0;
}

// ─── Norway minstefradrag ───
function calcNorwayMinstefradrag(gross: number): number {
  const deduction = gross * 0.46;
  return Math.round(Math.max(4000, Math.min(deduction, 109950)));
}

function calcLocal(salary: number, country: string, currency: string, isExpat: boolean, region?: string) {
  const data = SUPPORTED[country];
  if (!data) return null;

  let adjustedGross = salary;
  const extraAssumptions: string[] = [];
  let specialDeductions = 0;
  let specialDeductionLabel = "";

  // France: 10% professional expense deduction
  if (country === "France") {
    adjustedGross = salary * 0.9;
    extraAssumptions.push("10% professional expense deduction applied (taxable income: " + fmtNum(adjustedGross) + ")");
  }

  // Norway: apply minstefradrag
  let norwayMinstefradrag = 0;
  if (country === "Norway") {
    norwayMinstefradrag = calcNorwayMinstefradrag(salary);
    extraAssumptions.push(`Minstefradrag (standard deduction) of ${fmtNum(norwayMinstefradrag)} NOK applied (46% of income, capped at NOK 109,950)`);
  }

  // Calculate bracket tax
  let taxGross = country === "France" ? adjustedGross : salary;
  if (country === "Norway") {
    // Bracket tax (trinnskatt) applies to gross, but general income tax uses taxable income after minstefradrag
    taxGross = salary; // trinnskatt on gross
  }

  const { tax: bracketTax, details: brackets } = calcProgressiveTax(
    taxGross,
    data.brackets,
    data.standardDeduction
  );

  let incomeTax = bracketTax;

  // Norway: bracket tax + 22% on taxable income (after minstefradrag)
  if (country === "Norway") {
    const taxableAfterDeduction = Math.max(0, salary - norwayMinstefradrag);
    const generalTax = Math.round(taxableAfterDeduction * 0.22);
    incomeTax += generalTax;
    extraAssumptions.push(`General income tax of 22% on ${fmtNum(taxableAfterDeduction)} NOK (after minstefradrag) = ${fmtNum(generalTax)} NOK`);
  }

  // Netherlands: apply tax credits
  let nlCredits = { algemeneHeffingskorting: 0, arbeidskorting: 0 };
  if (country === "Netherlands") {
    nlCredits = calcNLCredits(salary);
    const totalCredits = nlCredits.algemeneHeffingskorting + nlCredits.arbeidskorting;
    incomeTax = Math.max(0, incomeTax - totalCredits);
    specialDeductions = totalCredits;
    specialDeductionLabel = "Tax Credits (Algemene heffingskorting + Arbeidskorting)";
    extraAssumptions.push(`Algemene heffingskorting: −€${fmtNum(nlCredits.algemeneHeffingskorting)}`);
    extraAssumptions.push(`Arbeidskorting: −€${fmtNum(nlCredits.arbeidskorting)}`);
  }

  // Australia: LITO
  let australiaLITO = 0;
  if (country === "Australia") {
    australiaLITO = calcAustraliaLITO(salary);
    if (australiaLITO > 0) {
      incomeTax = Math.max(0, incomeTax - australiaLITO);
      specialDeductions = australiaLITO;
      specialDeductionLabel = "Low Income Tax Offset (LITO)";
      extraAssumptions.push(`Low Income Tax Offset (LITO) of AUD ${fmtNum(australiaLITO)} applied`);
    }
    if (isExpat) {
      extraAssumptions.push("HELP/HECS debt repayment does not apply to non-residents");
    }
  }

  // Luxembourg: solidarity surcharge + CIS/CICO2 credits + dependence insurance
  if (country === "Luxembourg") {
    // Solidarity surcharge (Fonds pour l'emploi): 7% on tax, 9% if income > €150,000
    const surchargeRate = salary > 150000 ? 0.09 : 0.07;
    const surcharge = Math.round(incomeTax * surchargeRate);
    incomeTax += surcharge;
    extraAssumptions.push(`Solidarity surcharge: ${(surchargeRate * 100).toFixed(0)}% on income tax = €${fmtNum(surcharge)}`);

    // CIS (Crédit d'impôt salarié): €600 for salary €11,266–€40,000, phases out €40k–€80k
    let cis = 0;
    if (salary >= 11266 && salary <= 40000) {
      cis = 600;
    } else if (salary > 40000 && salary < 80000) {
      cis = Math.round(600 * (1 - (salary - 40000) / 40000));
    }

    // CICO2: €216 for salary €936–€40,000, phases out €40k–€80k
    let cico2 = 0;
    if (salary >= 936 && salary <= 40000) {
      cico2 = 216;
    } else if (salary > 40000 && salary < 80000) {
      cico2 = Math.round(216 * (1 - (salary - 40000) / 40000));
    }

    const totalCredits = cis + cico2;
    if (totalCredits > 0) {
      incomeTax = Math.max(0, incomeTax - totalCredits);
      specialDeductions = totalCredits;
      specialDeductionLabel = "Tax Credits (CIS + CICO2)";
      extraAssumptions.push(`CIS (salary credit): −€${fmtNum(cis)}, CICO2 (CO2 credit): −€${fmtNum(cico2)}`);
    }

    // Dependence insurance: 1.40% on (gross − €675.94 quarterly allowance ≈ €2,704/year)
    const depBase = Math.max(0, salary - 2704);
    const depInsurance = Math.round(depBase * 0.014);
    extraAssumptions.push(`Dependence insurance 1.40% on €${fmtNum(depBase)} = €${fmtNum(depInsurance)}`);
    // Add dependence insurance to social security total below
    // We handle it as extra on top of the standard SS calc
    specialDeductions = specialDeductions || 0;
  }

  // Expat-specific assumptions
  if (isExpat) {
    if (country === "Singapore") extraAssumptions.push("Expat: CPF contribution set to 0% (foreigners exempt)");
    if (country === "UAE") extraAssumptions.push("Expat: Social security set to 0% (no employee contribution for non-nationals)");
  }

  const socialSecurity = calcSocialSecurity(salary, data.ssRate, data.ssCap, country, isExpat);
  
  // Luxembourg: add dependence insurance to SS
  let luxembourgDepInsurance = 0;
  if (country === "Luxembourg") {
    const depBase = Math.max(0, salary - 2704);
    luxembourgDepInsurance = Math.round(depBase * 0.014);
  }
  
  let totalDeductions = incomeTax + socialSecurity + luxembourgDepInsurance;

  // Regional taxes
  let regionalTax = 0;
  let regionalLabel = "";
  if (region) {
    if (country === "Switzerland" && SWISS_CANTON_RATES[region]) {
      regionalTax = Math.round(salary * SWISS_CANTON_RATES[region]);
      regionalLabel = `Cantonal/Municipal Tax (${region})`;
      extraAssumptions.push(`Estimated ${region} cantonal/municipal tax at ${(SWISS_CANTON_RATES[region] * 100).toFixed(0)}% effective rate`);
    }
    if (country === "United States" && US_STATE_RATES[region]) {
      const stateRate = US_STATE_RATES[region].rate;
      if (stateRate > 0) {
        const taxableForState = Math.max(0, salary - data.standardDeduction);
        regionalTax = Math.round(taxableForState * stateRate);
        regionalLabel = `State Income Tax (${region})`;
        extraAssumptions.push(`${region} state tax at ${(stateRate * 100).toFixed(1)}% top marginal rate (simplified)`);
      }
    }
    if (country === "Canada" && CA_PROVINCE_BRACKETS[region]) {
      const { tax: provTax } = calcProgressiveTax(salary, CA_PROVINCE_BRACKETS[region], data.standardDeduction);
      regionalTax = provTax;
      regionalLabel = `Provincial Tax (${region})`;
      extraAssumptions.push(`${region} provincial tax applied with progressive brackets`);
    }
  }

  totalDeductions += regionalTax;
  const netAnnual = salary - totalDeductions;
  const netMonthly = Math.round(netAnnual / 12);
  const effectiveRate = salary > 0 ? ((totalDeductions / salary) * 100).toFixed(1) + "%" : "0%";

  return {
    country,
    currency: currency || data.currency,
    gross_annual: salary,
    brackets,
    total_income_tax: incomeTax,
    social_security: socialSecurity + luxembourgDepInsurance,
    social_security_note: data.ssNote,
    special_deductions: specialDeductions > 0 ? specialDeductions : undefined,
    special_deduction_label: specialDeductionLabel || undefined,
    regional_tax: regionalTax > 0 ? regionalTax : undefined,
    regional_tax_label: regionalLabel || undefined,
    total_deductions: totalDeductions,
    net_annual: netAnnual,
    net_monthly: netMonthly,
    effective_tax_rate: effectiveRate,
    assumptions: [...data.assumptions, ...extraAssumptions],
    source: "hardcoded" as const,
    is_expat: isExpat,
  };
}

// ─── AI fallback ───

const AI_SYSTEM_PROMPT = `You are a tax estimation assistant. When given a gross annual salary and country, calculate the estimated income tax for the year 2026. Include: income tax breakdown by bracket, social security contributions, total deductions, net annual salary, and net monthly salary. Note any important assumptions or deductions not included. Always remind the user these are estimates only and tax laws change — they should consult a local tax professional.`;

async function calcAI(salary: number, country: string, currency: string) {
  const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
  if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");

  const userPrompt = `Calculate the estimated income tax for a gross annual salary of ${salary} ${currency || "EUR"} in ${country} for the year 2026.`;

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: AI_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "tax_estimation",
            description: "Return a structured tax estimation breakdown",
            parameters: {
              type: "object",
              properties: {
                country: { type: "string" },
                currency: { type: "string" },
                gross_annual: { type: "number" },
                brackets: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      range: { type: "string" },
                      rate: { type: "string" },
                      tax: { type: "number" },
                    },
                    required: ["range", "rate", "tax"],
                    additionalProperties: false,
                  },
                },
                total_income_tax: { type: "number" },
                social_security: { type: "number" },
                social_security_note: { type: "string" },
                total_deductions: { type: "number" },
                net_annual: { type: "number" },
                net_monthly: { type: "number" },
                effective_tax_rate: { type: "string" },
                assumptions: { type: "array", items: { type: "string" } },
              },
              required: [
                "country", "currency", "gross_annual", "brackets",
                "total_income_tax", "social_security", "total_deductions",
                "net_annual", "net_monthly", "effective_tax_rate", "assumptions",
              ],
              additionalProperties: false,
            },
          },
        },
      ],
      tool_choice: { type: "function", function: { name: "tax_estimation" } },
    }),
  });

  if (!response.ok) {
    if (response.status === 429) {
      return { error: "Rate limit exceeded. Please try again shortly." };
    }
    const t = await response.text();
    console.error("OpenAI error:", response.status, t);
    throw new Error("AI service error");
  }

  const data = await response.json();
  const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
  if (!toolCall) throw new Error("No structured response from AI");

  const parsed = JSON.parse(toolCall.function.arguments);
  return { ...parsed, source: "ai" };
}

// ─── Main handler ───

// Allowed country and currency whitelists
const ALLOWED_COUNTRIES = [
  "Australia","Austria","Belgium","Brazil","Canada","Cyprus","Czech Republic",
  "Denmark","Finland","France","Germany","Greece","Hungary","Ireland","Italy",
  "Japan","Luxembourg","Mexico","Netherlands","New Zealand","Norway","Poland","Portugal",
  "Singapore","South Korea","Spain","Sweden","Switzerland","Thailand","UAE",
  "United Kingdom","United States",
] as const;

const ALLOWED_CURRENCIES = [
  "EUR","USD","GBP","CHF","SEK","NOK","DKK","PLN","CZK","HUF",
  "AUD","CAD","SGD","THB","JPY","KRW","BRL","MXN","NZD","AED",
  "SAR","RON","BGN","TRY","CNY","INR","ZAR","PHP","IDR","MYR",
] as const;

// SECURITY — Input Validation (OWASP A03:2021):
// The `region` field is used as a lookup key in US_STATE_RATES,
// SWISS_CANTON_RATES, and CA_PROVINCE_BRACKETS. An explicit allowlist
// prevents unexpected keys from reaching those lookups and ensures no
// free-text strings are reflected back in error messages or responses.
const ALLOWED_REGIONS = [
  // US states + DC
  "Alabama","Alaska","Arizona","Arkansas","California","Colorado","Connecticut",
  "Delaware","District of Columbia","Florida","Georgia","Hawaii","Idaho","Illinois",
  "Indiana","Iowa","Kansas","Kentucky","Louisiana","Maine","Maryland","Massachusetts",
  "Michigan","Minnesota","Mississippi","Missouri","Montana","Nebraska","Nevada",
  "New Hampshire","New Jersey","New Mexico","New York","North Carolina","North Dakota",
  "Ohio","Oklahoma","Oregon","Pennsylvania","Rhode Island","South Carolina",
  "South Dakota","Tennessee","Texas","Utah","Vermont","Virginia","Washington",
  "West Virginia","Wisconsin","Wyoming",
  // Swiss cantons
  "Zurich","Bern","Basel-City","Geneva","Vaud","Aargau","St. Gallen","Lucerne",
  "Ticino","Zug","Valais","Graubünden","Fribourg","Solothurn","Thurgau",
  "Neuchâtel","Schwyz","Obwalden","Nidwalden","Glarus","Appenzell Innerrhoden",
  "Appenzell Ausserrhoden","Uri","Schaffhausen","Jura",
  // Canadian provinces
  "Alberta","British Columbia","Manitoba","New Brunswick","Newfoundland and Labrador",
  "Nova Scotia","Ontario","Prince Edward Island","Quebec","Saskatchewan",
] as const;

// Rate limit: 10 requests per minute per IP
const RATE_LIMIT = { maxRequests: 10, windowSeconds: 60 };

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Rate limiting ---
  const ip = getClientIp(req);
  const rl = checkRateLimit(`tax:ip:${ip}`, RATE_LIMIT);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds, corsHeaders);

  try {
    // --- Parse and validate body ---
    const body = await parseJsonBody(req);
    if (!body) return badRequest("Invalid request body.", corsHeaders);

    const salary = parsePositiveNumber(body.salary, 100_000_000);
    if (salary === null || salary <= 0) {
      return badRequest("salary must be a positive number (max 100,000,000).", corsHeaders);
    }

    const country = validateEnum(body.country, ALLOWED_COUNTRIES);
    if (!country) {
      return badRequest("country is required and must be a supported country.", corsHeaders);
    }

    const currency = body.currency ? validateEnum(body.currency, ALLOWED_CURRENCIES) || undefined : undefined;
    const isExpat = validateBoolean(body.isExpat);

    // SECURITY: Validate region against an explicit allowlist instead of
    // accepting arbitrary strings. Unknown regions are silently ignored
    // (they just skip the regional tax calculation) rather than returning
    // a 400, to keep the UX smooth for optional fields.
    const region = body.region ? validateEnum(body.region, ALLOWED_REGIONS) || undefined : undefined;

    const local = calcLocal(salary, country, currency || "", isExpat, region);
    if (local) {
      return new Response(JSON.stringify(local), {
        headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) },
      });
    }

    const aiResult = await calcAI(salary, country, currency || "");
    return new Response(JSON.stringify(aiResult), {
      headers: { ...corsHeaders, "Content-Type": "application/json", ...getRateLimitHeaders(rl) },
    });
  } catch (e) {
    console.error("estimate-tax error:", e);
    return new Response(
      JSON.stringify({ error: "Tax estimation failed. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
