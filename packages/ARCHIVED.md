# packages/ — mostly ARCHIVED (reference only)

`packages/mobile` is **live**: it is the Android node client (Expo 53 / RN 0.79) on the
shared demOS core. See the Mobile section of `AGENTS.md` for its build and release notes.

The rest of this directory is **kept as design reference, not maintained code**. Nothing in
`demos/` imports it, and these packages don't build standalone:

- `packages/web` — stale SOCRA marketing scaffold with mock auth
- `packages/desktop` — incomplete Tauri starter; the Windows app lives in `demos/app/src-tauri/`
- `packages/ui`, `packages/shared` — orphaned component/type stubs

Do not add code to the archived packages.
