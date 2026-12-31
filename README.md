# Stillpoint Labs — Marketing Site

The parent-company marketing site for Stillpoint Labs. Astro static site deployed to Cloudflare Pages.

## Scripts

```
npm install      Install dependencies
npm run dev      Local dev server (http://localhost:4321)
npm run build    Production build → dist/
npm run preview  Preview the production build locally
npm run check    TypeScript + Astro type checking
```

## Deploy

Every push to `main` publishes the site: `.github/workflows/ci.yml` builds and checks, then uploads `dist/client` to the Cloudflare Pages project `stillpointlabs-site` with wrangler, and `scripts/post-deploy-check.sh` fails the run unless the deployed pages answer 200. Pull requests build and check only; they never deploy. Jobs run on the self-hosted runner (`[self-hosted, ARM64]`).

Manual redeploy or rollback: run the workflow on any ref, which rebuilds and publishes that commit.

```
gh workflow run ci.yml --ref <ref>
```

Repository secrets the deploy job needs:

- `CLOUDFLARE_API_TOKEN`: token with Cloudflare Pages edit permission
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account id

## Deploy target

- Production: `https://stillpointlabs.dev` (custom domain, pending DNS wiring)
- Pages preview: `https://stillpointlabs-site.pages.dev`

## Stack

- [Astro](https://astro.build) — static site framework
- [Cloudflare Pages](https://pages.cloudflare.com) — hosting + CDN
- Cormorant Garamond + Inter — self-hosted from `public/fonts/`

## License

Private — Stillpoint Labs LLC
