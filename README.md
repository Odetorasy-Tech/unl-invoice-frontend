# Uniterm Invoice — Frontend

Standalone Vite/React app. No workspace/monorepo dependency — the typed
API client (was `@workspace/api-client-react`) now lives locally at
`src/api-client/`.

## Setup

```bash
pnpm install
cp .env.example .env   # only needed if the API is on a different domain
```

## Local dev

```bash
pnpm dev
```

By default `/api` requests are proxied to `http://localhost:3000` in dev
(see `vite.config.ts`) — point that at your local backend, or set
`VITE_API_URL`.

## Deploy to Cloudflare

```bash
pnpm build
pnpm exec wrangler deploy
```

Uses the existing `wrangler.toml` (Workers static assets — the current
recommended way to deploy a SPA on Cloudflare; functionally the same as
what people usually mean by "Cloudflare Pages"). Or connect this folder
in the Cloudflare dashboard under Workers & Pages, with root directory
set to this folder and build output `dist`.

Set `VITE_API_URL` to your deployed backend's URL as a build-time env var
before running `pnpm build`, unless frontend and backend will share a
custom domain.
