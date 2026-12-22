# packages/

`packages/mobile` is the Android app (Expo 53 / RN 0.79) on the shared demOS core. See the
Mobile section of `AGENTS.md` for its build and release notes.

The old reference packages that used to sit here (`web`, `desktop`, `ui`, `shared`) were removed
on 2026-12-22: nothing used them, and they carried most of the outdated, vulnerable dependencies.
They remain in git history.
