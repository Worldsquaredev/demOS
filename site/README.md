# demOS public site

A static Next.js site for learning about demOS, reading the Charter,
downloading the Windows and Android beta, reading what changed in each version
(`/changelog`, generated from the repository's `CHANGELOG.md`), and preparing a problem report.
There is no account or write access. Reports are downloaded or copied locally,
not sent by the site. The public build does not include network-browsing pages.

Live at https://demos.us.com (custom domain, HTTPS) and
https://demos-8av.pages.dev (Cloudflare Pages project `demos`). The Download Beta
buttons follow the latest GitHub release on `Worldsquaredev/demOS-releases`, so they need no
change for a new app release. The release's changelog entry does change the site: every release
needs a site build, its checks, an authorized deploy and the live check below. Changelog wording
follows `../docs/WEBSITE_EDITORIAL_GUIDE.md`, the authoritative editorial policy.

## What is on the site

The homepage (hero, What's possible, How it works, Built to earn trust with the network
illustration, demOS in action, Try it now, From one group to many, Bring your group in),
`/technology/` (Explore the technology), `/changelog/` (release history), `/download/` and
`/report/`. Release wording, the hero's "What's new" panel and the history page all come from the
repository's `CHANGELOG.md`; the rules are in `../docs/WEBSITE_EDITORIAL_GUIDE.md`.

- A draft changelog entry is never in a public build. To review one, build with
  `DEMOS_SITE_PREVIEW_DRAFTS=1 npm run build`; `deploy-check` refuses that build.
- Wording that depends on outside facts (public source, team-only testing, the scanner-free
  release) is switched in `src/lib/publication.ts` and `src/lib/site-facts.ts`.
- The site contacts no third party. Fonts are in `public/fonts` (see its README), the QR code is
  drawn in the browser, and the voting example and the introduction panel send nothing.
- `public/demOS-introduction.pdf` is rendered from `print/introduction.html` by
  `node scripts/render-intro.mjs` (headless Edge). Re-render and proof it when its wording changes.

## Build and verify

Install the repository dependencies first. From `site/` run:

```sh
npm run build
npm run typecheck
npm run deploy-check
npm test
```

The export is written to `out/`. The build uses the repository's Next.js and
React dependencies and selected shared code from `demos/`. CI runs the same four commands on
every pull request (`site` job). After an authorized deploy, `npm run live-check` compares the
live hero and `/changelog/` with `CHANGELOG.md`.

## Link preview image

`app/layout.tsx` declares Open Graph and Twitter metadata (`metadataBase`
`https://demos.us.com`) with `public/og-image-square.png` (1200x1200 square with the slogan,
ADR 062/063; `public/og-image.png` keeps the same bytes for links cached under the old
address, and `deploy-check` fails if the two differ) and `public/apple-touch-icon.png` (180x180).
The image is rendered from `og/og-image.html` by `node scripts/render-og.mjs
--out <dir>` (headless Edge with a throwaway profile; fonts and the pillar are
inlined; the script checks 1200x1200 and <= 300 KB and palette-encodes with
`sharp` when needed). `src/og-image.test.ts` and `deploy-check` guard the image,
the icon and the absolute meta tags. Texting apps build a preview when a message
is sent and cache it, so test a change with a new message. Platforms such as Facebook cache the
preview per image address: when the image changes, give it a new file name (as on 2026-12-16)
and use Facebook's Sharing Debugger ("Scrape Again") to refresh.

## Deploy

Deployment requires owner approval. Since 2026-12-07 it uses Wrangler without adding it to the
project: `npx wrangler@4.169.1 pages deploy out --project-name demos --branch main` (`main` is the
production branch; the first `wrangler login` opens a Cloudflare OAuth page the owner approves). The
dashboard alternative is to upload the `out/` **folder** itself (a ZIP upload hung). After
upload, verify that the homepage, `/download/`, `/technology/` and `/report/` load, that
`/changelog/` loads and shows no draft, `/og-image-square.png` is served and the homepage carries the `og:image` tag, and that the
former browsing routes return 404.
