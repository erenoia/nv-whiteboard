# NV Whiteboard — Architecture

**NV Whiteboard** is an offline-first, infinite-canvas whiteboard and study workspace built with React, TypeScript, Vite, Tailwind CSS, Zustand, HTML5 2D Canvas, KaTeX, and an integrated multilingual **AI Study Assistant** (`General`, `Math`, `Physics`, `Science`).

This repository is public and read-only (`All Rights Reserved` — see [`LICENSE`](./LICENSE)).

---

## Folder Structure

```text
nvn-whiteboard/
├── ARCHITECTURE.md
├── LICENSE
├── index.html
├── package.json
├── eslint.config.js
├── vercel.json                      # Vercel function limits, CSP, & PWA cache headers
├── vite.config.ts                   # Vite + lazy-chunk Workbox PWA precache config
├── .github/workflows/ci.yml         # CI: typecheck, lint, unit tests, production build
├── api/
│   ├── ai/ask.ts                    # Rate-limited, SSRF-hardened OpenAI-compatible AI proxy
│   └── auth/                        # Google OAuth 2.0 Authorization Code + PKCE & AES-256-GCM cookies
│       ├── _shared.ts               # scrypt KDF, APP_URL validation, cookie & crypto helpers
│       ├── login.ts                 # OAuth redirect + PKCE S256 + state cookie
│       ├── callback.ts              # PKCE verifier & state verification + token exchange
│       ├── token.ts                 # Access token refresh via encrypted HttpOnly refresh cookie
│       └── logout.ts                # POST-only token revocation & cookie clearing
├── tests/                           # Vitest unit tests (mathEvaluator, shapeRecognizer, sync, compression)
└── src/
    ├── main.tsx                     # App entry point
    ├── App.tsx                      # Gallery/Editor shell, PwaUpdateBanner, SelectionContextBar
    ├── i18n/                        # Bilingual EN/AR + multi-locale dynamic dictionary & <html dir/lang>
    ├── engine/                      # Pure TypeScript canvas engine
    │   ├── types.ts                 # Discriminated union CanvasElement & viewport types
    │   ├── zOrder.ts                # Unified ink <-> object z-order run builder
    │   ├── handwritingAlign.ts      # Structure-preserving, idempotent baseline alignment
    │   ├── mathEvaluator.ts         # Safe recursive-descent math evaluator
    │   ├── shapeRecognizer.ts       # Geometric snap recognition (line, arrow, rect, ellipse, triangle)
    │   ├── exportRenderer.ts        # PNG, WebP, SVG & PDF board renderer
    │   ├── elements/                # Stroke, Highlighter, Eraser, Text, Sticky, Shape, Formula, Graph, Image, Frame, Stamp
    │   └── tools/                   # Ink, Eraser, Select, Text, Shape, Stamp, Pan, AI Snip
    ├── storage/
    │   ├── boardDb.ts               # IndexedDB persistence (boards & binary image assets)
    │   ├── aiHistoryDb.ts           # Persistent per-subject AI chat history (IndexedDB)
    │   └── compression.ts           # Gzip `.vn.gz` serialization with strict size & element limits
    ├── sync/
    │   ├── googleDrive.ts           # Drive REST client & session metadata
    │   └── syncManager.ts           # Multi-device conflict detection & resolution
    ├── store/
    │   └── whiteboardStore.ts       # Zustand state, history patches, camera, tools, sync & AI state
    └── components/
        ├── CanvasStage.tsx          # High-DPI Canvas + lazy-loaded optional study panels
        ├── FloatingToolbar.tsx      # Bottom tool dock & customization popover
        ├── SelectionContextBar.tsx  # Contextual formatting & z-order layer controls
        ├── AiAssistantDrawer.tsx    # Subject-isolated AI Study Assistant + direct BYOK/Local client fetch
        ├── ai/RichMathMessage.tsx   # Lazy-loaded Markdown + KaTeX renderer
        ├── CalculatorCard.tsx       # Lazy-loaded floating scientific calculator
        ├── FormulasPanel.tsx        # Lazy-loaded formula search & Graph Plotter
        └── PdfSidebar.tsx           # Lazy-loaded PDF.js page importer
```

---

## Security & Reliability Design

- **AI Proxy (`/api/ai/ask`):**
  - Default server-key mode enforces a strict model allowlist (`AI_ALLOWED_MODELS` + configured env defaults); custom models require a user-supplied BYOK key.
  - BYOK and Local Ollama/LM Studio requests run **directly from the browser**, keeping user API keys off the server.
  - Shared rate limiting supports **Upstash Redis REST** (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) with a global UTC daily cap (`AI_DAILY_MAX_REQUESTS`); in-memory fallback is **for local development only** and does not enforce a unified global cap across multiple serverless instances (set `AI_REQUIRE_SHARED_RATE_LIMIT=true` in public production once Upstash is provisioned). Client IP resolution prioritizes Vercel's trusted edge headers (`x-vercel-forwarded-for`, `x-real-ip`) before `x-forwarded-for`.
  - Custom server-routed endpoints undergo DNS lookup validation (blocking private/loopback/link-local IPv4, IPv6 ULA `fc00::/7`, and IPv4-mapped IPv6 addresses) and `redirect: 'manual'`.
  - A unified **26s total request budget** keeps multi-model fallbacks under Vercel's 30s function limit, and mid-stream failures emit explicit SSE `error` events.
- **OAuth 2.0 + PKCE (`/api/auth/*`):**
  - Authorization Code flow with `S256` PKCE (`code_verifier` / `code_challenge`), strict `APP_URL` requirement in production, `POST`-only logout, `COOKIE_SECRET` length enforcement (`>= 32` chars), and `scrypt`-derived AES-256-GCM cookie encryption.
- **Import & Sync Guardrails:**
  - `decompressBoardFromGzip` enforces streaming limits (`15 MB` compressed, `25 MB` decompressed, `25,000` max elements) across file imports and Google Drive sync downloads.
- **Headers & Accessibility:**
  - `vercel.json` sets a strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
  - `index.html` permits pinch-zoom accessibility (`user-scalable` unrestricted), and `I18nProvider` synchronizes `<html lang>` and `dir`.

---

## KaTeX Upgrade Plan (`0.16.47` → `0.19.x`)

- Root `katex` is currently pinned to `0.16.47` to match `rehype-katex@7.0.1` (whose nested KaTeX CSS class names—such as `.stretchy.fbox` for `\boxed{...}`—conflict with KaTeX `0.19.x`'s renamed `.katex-stretchy` selectors).
- **Upgrade steps when ready:**
  1. Upgrade `rehype-katex` once an official release targets `katex@0.19+` (or replace with a custom `unified` plugin calling `katex@0.19` directly).
  2. Update `katex` + `@types/katex` together and remove any `.fbox` 0.16-specific assumptions if DOM classes change.
  3. Re-verify `\boxed{1 + 2 = 3}`, fractions, matrices, and canvas rasterization (`src/engine/elements/formulaElement.ts`) visually in both AI chat and board export.
