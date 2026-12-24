# Nomarion development

Use Node 24 and npm 11 at the repository root. Install from the lockfile with
`npm ci`. Each cloud task is isolated. Use the existing checkout unless the
user explicitly requests a worktree.

## Local checks

- Run `npm test` for Vitest and `npm run test:agent-team` for the Node tests.
- Run `npm run test:db` to exercise migrations and security policies in isolated
  PGlite. Leave NOMARION_EXTRA_MIGRATION_DIR unset for baseline runs.
- Run `npm run build -- --outDir work/build` for TypeScript and Vite.
  The tracked `dist/` directory preserves a release snapshot. Plain
  `npm run build` and `npm run check` overwrite it. Verify with
  `git diff --exit-code HEAD -- dist/`.
- Install browsers with `npx playwright install --with-deps` on a supported
  Linux runner. Run `npm run test:e2e` with port 5197 free. Playwright starts
  its own fixture server for full Chromium and iPhone WebKit in light and
  dark modes. Failure traces are under `.agent-team/web-results/`.
- For manual testing run `npm run dev:ios-demo -- --port 5173 --strictPort`
  and open the local demo at `/`. Check for “Your life today”.

## Operational boundaries

Baseline checks need no secrets or hosted database. Keep private files out of
Git and server credentials out of Vite variables. Provisioning, hosted
migrations, identity seeding, live verification, cleanup and releases can
change remote state. Do not run them as part of local setup or CI.
