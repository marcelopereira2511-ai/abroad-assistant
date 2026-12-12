# Abroad Assistant

A web app that helps people planning to live or travel abroad organise the
practical side of a move: budgeting, a tax estimate, an interactive map with
a generated itinerary, and an AI chat assistant — all behind user accounts.

> Portfolio copy of a personal project. Bring your own Supabase project and
> API keys to run it (see `.env.example`).

## Features

- **Budget & tax** — budgeting view with a tax estimator (`estimate-tax`).
- **Map & itinerary** — Leaflet map with geocoding and an AI-generated
  itinerary (`geocode`, `generate-itinerary`).
- **Exchange rates** — live currency conversion (`exchange-rates`).
- **AI chat** — assistant for relocation questions (`chat`).
- **Accounts** — sign up / log in, profile, usage limits and account
  deletion, via Supabase Auth (`increment-usage`, `delete-account`).

## Tech stack

- **Frontend:** Vite, React, TypeScript, Tailwind CSS, shadcn/ui (Radix),
  TanStack Query, React Router, Leaflet.
- **Backend:** Supabase (Postgres, Auth, Edge Functions in TypeScript/Deno).
- **Tests:** Vitest (unit), Playwright (e2e).
- **Deploy:** Vercel.

## Getting started

```bash
npm install
cp .env.example .env        # fill in your own Supabase project values
npm run dev                 # http://localhost:5173
```

Edge functions live in `supabase/functions/`. Their secrets are configured in
the Supabase dashboard, never committed to the repo.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run test` | Run unit tests (Vitest) |
| `npm run lint` | Lint the codebase |

## Notes

This is a cleaned, standalone copy prepared for public viewing: no secrets,
no environment files and no deployment-specific configuration are included.
