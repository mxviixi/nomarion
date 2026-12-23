# Nomarion

This repository contains the web release served on December 23, 2026. The original production snapshot is tracked in `dist/` at commit `3a45268`. The source import preserves that tree.

## Local verification

Use Node.js 24 and npm 11. Run `npm ci`, then `npm run check` for Vitest, isolated PGlite database security tests, TypeScript and the Vite build. No hosted database is needed for these checks.

The default build rewrites `dist/`. To keep the snapshot untouched, run `npm test`, `npm run test:db` and `npm run build -- --outDir work/build` instead. Compare a configured build with the snapshot using `diff -qr dist work/build` from a clean checkout.

## Configuration

Copy `.env.example` to an ignored `.env.local` and supply your Supabase project URL and public client key for connected development. Start with `npm run dev`. The production snapshot used the production public client settings, Health enabled and Travel disabled. Never put server credentials in Vite variables.

The Cloudflare Worker in `worker/` uses `wrangler.jsonc` and server-side bindings listed in `.dev.vars.example`. Supply account selection and secrets separately. Supabase migrations are in `supabase/migrations/`. Hosted authentication requires the invitation hook. Infrastructure, release and live verification scripts can modify real services and are unnecessary for local checks.

The Capacitor project in `ios/` requires separate signing configuration. Private account records, signing identities, operational files, local feature board and unreleased experiments are excluded. The snapshot covers static web assets only. It cannot establish the deployed Worker version or hosted database state.
