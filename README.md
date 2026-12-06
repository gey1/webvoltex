# Cloud SDVX

Can you build a webapp that takes the project in found in https://github.com/Drewol/unnamed-sdvx-clone

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://webvoltex.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/bc2dfc65-cd50-4ca5-9d12-7942e40a616a).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## GitHub Pages

The static front end deploys to [https://gey1.github.io/webvoltex/](https://gey1.github.io/webvoltex/). Database, storage, and edge functions stay on the Lovable Cloud Supabase project (`https://xnshkcppprzikozlveil.supabase.co`). Only the built Vite site moves to Pages.

[`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) runs on every push to `main` (and from the Actions tab via **Run workflow**). It installs dependencies, builds with `VITE_BASE=/webvoltex/`, and publishes `dist/` with `actions/deploy-pages`. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are the public anon key already committed in `.env`. Vite loads that file during the build. Do not put a service-role key in the client or in this workflow.

`VITE_BASE` is unset in `.env`, so a Lovable (or local) production build still uses base `/`. To reproduce the Pages build locally:

```sh
VITE_BASE=/webvoltex/ npm run build
VITE_BASE=/webvoltex/ npm run preview
```

Open `http://localhost:4173/webvoltex/`. Client routes use that base. GitHub Pages has no rewrite rule, so the build also copies `index.html` to `404.html`. A refresh on `/webvoltex/auth` still loads the app. `lovable-tagger` is registered only for `vite` dev, not for this production build.

### One-time setup

1. **Repository → Settings → Pages → Build and deployment → Source: GitHub Actions.** The first successful workflow run usually selects this, but set it by hand if the environment is missing.
2. **This repository is private.** GitHub Free only serves Pages from public repositories. Publishing from a private personal repository needs **GitHub Pro** (GitHub Team for an organization). A Pro Pages site is still public on the internet unless the org is on Enterprise Cloud with Pages access control. Making the repository public is the Free-plan option. The anon key in `.env` is already a public client key.
3. **Supabase auth redirect URLs.** Sign-up confirmation uses the Pages origin plus the base path (`https://gey1.github.io/webvoltex/`). In the Lovable Cloud auth settings (or the linked Supabase dashboard: Authentication → URL Configuration), add these Redirect URLs and keep the existing Lovable ones:
   - `https://gey1.github.io/webvoltex/**`
   - `https://webvoltex.lovable.app/**` (already used by the Lovable site)
   - `http://localhost:8080/**` if you confirm accounts from local dev

   This project is Lovable-managed (Lovable Cloud), not a Supabase project you host yourself. The dashboard path may be the Cloud panel inside the [Lovable project](https://lovable.dev/projects/bc2dfc65-cd50-4ca5-9d12-7942e40a616a) rather than a personal supabase.com org. Email links to the Pages URL fail until that allow-list entry exists. Schema, storage, and the `ksm-proxy` edge function still deploy through Lovable; this workflow does not publish them. If the Lovable Cloud project is paused or removed, the Pages site loses its backend.
