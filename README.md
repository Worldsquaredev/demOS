# demOS

**Turn shared ideas into shared decisions.** demOS is free software that helps any group (a
class, a co-op, a neighbourhood association, a team) propose, discuss and decide together, through
a process that is transparent, fair and efficient. It runs on the members' own Windows PCs and
Android phones, which sync with each other. There is no company server in the middle.

> **Status: team alpha (0.1.x).** demOS is early software and is being tested by a small team.
> Elections are labelled "Unverified", and the voting cryptography has had internal review only,
> not an external audit. What works today, and how well, is listed in
> `demos/app/lib/feature-status.ts` (shown on the website), and every release's limitations are in
> `CHANGELOG.md`.

## What a group can do

- Start or join a community, with its own rulebook that members can change together.
- Make proposals, suggest changes, and decide by consent with anonymous objections, or by vote.
  Every decision gets a recorded outcome and can be challenged within 7 days.
- Run polls (single, multiple or ranked choice), fill roles by drawing lots or by rules-run
  elections, and keep meetings and records.
- Five guardrails can't be voted away: equal voice, an open record, rules that stay changeable,
  minimum notice, and anonymity.

The principles behind all of this are in the **demOS Charter 1.2** (`demos/app/lib/charter.ts`,
also shown in the app at `/charter`).

## Get the apps

Windows and Android beta builds are published on the
[releases page](https://github.com/Worldsquaredev/demOS-releases/releases). The installed apps
update themselves through signed updates, and can pass updates to nearby devices.

## Build from source

See `BUILDING.md`. In short, for the web/desktop app, from `demos/app`:

```sh
npm ci
npm run dev                 # local development server
npm run desktop:test        # desktop node checks
```

and the test suite from `demos/`:

```sh
npm ci
node node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand
```

`AGENTS.md` has detailed notes on the layout, commands, desktop, Android and known limitations.

## Repository layout

| Path | What it is |
|---|---|
| `demos/app/` | The Next.js app: the user interface, local API routes, and the Windows desktop shell (`src-tauri/`, `desktop/`) |
| `demos/lib/core/` | The shared core: records, governance engine, identity, voting, sync and release verification. Vendored into Android |
| `packages/mobile/` | The Android app (Expo / React Native) |
| `site/` | The static public website |
| `docs/` | Design documents (`docs/README.md` says which ones are current) |
| `governance/` | Decision log and RFCs |

## License

demOS is free software: **AGPL-3.0-or-later** (`LICENSE`). Documentation is CC BY-SA 4.0. The
Charter text is CC BY-ND 4.0. The demOS name and logo are covered by `TRADEMARKS.md`. Details are
in `COPYRIGHT.md` and `REUSE.toml`. Third-party notices are in `demos/app/public/NOTICE.txt`.

If you run a modified demOS that other people use over a network, the AGPL requires you to offer
them your source. Point `demos/lib/core/source.ts` at your repository.

## Taking part

- How the project is run and how control passes to the community: `GOVERNANCE.md`
- How to contribute (every commit needs a DCO sign-off): `CONTRIBUTING.md`
- Reporting a vulnerability: `SECURITY.md` (please don't open a public issue)
- Code of conduct: `CODE_OF_CONDUCT.md`
- Where the code came from: `PROVENANCE.md`
