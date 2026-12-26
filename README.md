# Dieline3D

Convert flat 2D box dielines (PNG, JPG, or SVG) into an interactive, staged 3D folding carton directly in the browser using React, TypeScript, Tailwind CSS, and pure Three.js.

No backend or API keys are required—all image parsing, UV mapping, texture generation, and 3D folding run client-side.

## Local Development

**Prerequisites:** Node.js `>= 20.19.0` and npm (or Bun).

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite development server on port `3000` |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run build` | Build the optimized static bundle into `dist/` |
| `npm run preview` | Preview `dist/` locally via Vite on port `3000` |
| `npm start` | Serve `dist/` with the zero-dependency production server (`server.mjs`) |

## Deployment

### Vercel
Push this repository and import it into Vercel. `vercel.json` is pre-configured with the build command (`npm run build`), output directory (`dist`), SPA fallback, and immutable asset caching.

### Netlify
Import the repository into Netlify. `netlify.toml` is pre-configured with the build command, `dist` publish directory, and SPA redirect.

### Docker / Cloud Run / Fly.io / Railway
A multi-stage `Dockerfile` builds the static assets and serves them from a minimal Node 22 Alpine runtime using `server.mjs` (exposes `$PORT`, defaults to `3000`, includes `/healthz`).

```bash
docker build -t dieline3d .
docker run -p 3000:3000 dieline3d
```

### Static Hosting (GitHub Pages, S3, Cloudflare Pages)
Run `npm run build` and upload the contents of `dist/`. Relative asset paths (`base: './'`) are enabled in `vite.config.ts` so the app works from both root domains and subpaths.
