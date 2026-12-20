<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project conventions

- This is a Next.js App Router application. Keep routes, layouts, and route handlers under `src/app`; shared UI belongs in `src/components`, icons in `src/icons`, and reusable services, libraries, validators, and database schema in their matching `src/` directories.
- Use the `@/*` TypeScript alias for imports from `src/`. Follow the existing PascalCase component filenames and colocate component styles in CSS Modules. Keep global styles in `src/app/globals.css`.
- Pages and layouts are Server Components by default. Add `'use client'` only to components that need browser APIs, state, effects, or event handlers; keep data access and secrets on the server, and pass serializable data across the client boundary.
- Put form mutations in server actions under `src/actions` and validate submitted input with the Zod schemas in `src/validators`. Keep authentication configuration in `src/lib` and its API route under `src/app/api/auth`.
- Keep third-party API integration code in `src/services`; components should consume those services rather than duplicate client setup. Handle external API data as potentially missing or malformed before rendering it.
- Database schema definitions live in `src/db/schema`, with Drizzle configuration in `drizzle.config.ts` and generated migration artifacts in `drizzle/`. Follow the repository's Drizzle workflow and inspect the existing schema and migration history before changing database structure; do not hand-edit generated snapshots.
- Use the repository's package manager, pnpm (`pnpm-lock.yaml` and `packageManager` specify it). Available project checks are `pnpm lint` and `pnpm build`; run the relevant check after code changes and report any failures.
- Preserve strict TypeScript settings. Prefer explicit types for component props, action results, and external data over `any`.
- components should be in the src/components directory
- all zod schema should be in src/validators directory
- Always commit after you make a change, once the relevant checks have run. Do not push unless the user asks.

