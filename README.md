# TRCKR

All-year personal planner built with Next.js App Router, React, TypeScript (strict), Tailwind CSS, and Supabase.

## Project Structure

- `docs/` — Source-of-truth project documents (`plan.txt`, `schema.sql`, `spec.txt` — treat Version 1.0 as authoritative)
- `public/` — Static assets (`icons/`, `images/`)
- `src/app/` — Next.js App Router routes and layouts
- `src/components/` — Reusable UI, layout, and shared components
- `src/config/` — Typed public environment configuration
- `src/hooks/` — Reusable React hooks
- `src/lib/data/` — Supabase clients, health checks, and data-access functions
- `src/lib/dates/` — Date utilities
- `src/lib/priority/` — Priority utilities
- `src/lib/utils/` — Shared utilities
- `src/lib/validations/` — Input validation schemas
- `src/types/` — Shared TypeScript types
- `supabase/` — Migrations, edge functions, and supplemental SQL (`extra.sql`)
- `tests/` — Unit and integration tests

## Environment Setup

1. Copy `.env.example` to `.env.local` (or `.env`).
2. Fill in your existing Supabase project's public values:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (optional until Phase 5 notifications)
3. Never commit `.env` or `.env.local`, and never put `service_role` or private VAPID keys in browser code or `NEXT_PUBLIC_*` variables.

## Database Setup (Existing Supabase Project)

- Do **not** rerun `docs/schema.sql` against an already-initialized project.
- Manually run `supabase/extra.sql` in the Supabase SQL Editor once (if `public.habits_due(date)` does not already exist).

## Commands

```bash
npm install
npm run dev          # Start local dev server at http://localhost:3000
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint check
npm test             # Run unit tests with Vitest
npm run build        # Production build
npm start            # Serve production build locally
```

## Status Route

- Visit `/status` to verify Supabase reachability and authentication session state (displays no keys, URLs, emails, or secrets).

## Deployment (Vercel)

1. Push the repository to a private GitHub repo.
2. Import the repo in Vercel.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (and `NEXT_PUBLIC_VAPID_PUBLIC_KEY` when ready) in Vercel Project Settings → Environment Variables.
4. Deploy.
5. In Supabase Dashboard → Authentication → URL Configuration, set:
   - **Site URL:** your live Vercel URL
   - **Redirect URLs:** your live Vercel callback URL and `http://localhost:3000/**`
