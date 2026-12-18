# Where this repository fits

This is `unset-sh/fleckwork`: a static, browser-only tool that converts local pictures into Unicode Braille character art.

- **Belongs here:** the conversion algorithm, browser font calibration, local image decoding, editor interface and PNG, SVG and text exports.
- **Other owners:** Unset's social application, accounts and stored pictures belong in `unset-sh/unset`. Fleckwork does not provide an image-upload service or generate source images with AI.
- **Uses:** Svelte and Vite at the exact versions in the manifest, and the pinned organisation rules from `unset-sh/agent-kit`. No running Unset service is required.
- **Licence:** AGPL-3.0-only; preserve third-party notices.

`AGENTS.md` is the instruction source; `CLAUDE.md` imports it. Read the installed [organisation rules](.claude/rules/org/org.md), [working rules](.claude/rules/org/working.md) and [principles](.claude/rules/org/principles.md) before work. Read the matching `.claude/skills/org-*/SKILL.md` for recurring organisation jobs.

The [organisation map](https://github.com/unset-sh/.github/blob/main/MAP.md) records repository ownership. Changes to what Fleckwork owns, uses or ships need a corresponding `unset-sh/.github` map update.

## Local rules

- Keep source pixels and filenames in browser memory. File opening, conversion and export work without an account or image-upload endpoint; use synthetic pictures in committed tests.
- Preserve the accepted density and colour formulas through the reference fixtures. Measure actual font masks for geometry and glyph fitting; intentional rendering changes need visual review as well as tests.
- Use Svelte for reactive presentation and native browser controls, module workers, Canvas and Blob APIs for their existing responsibilities. Keep conversion independent of the browser, and decoding, font calibration and exports separate from the interface.
- Keep authored code in strict TypeScript, including Svelte scripts, configuration and tests. Narrow unknown inputs and fix diagnostics with precise types; do not introduce `any`, type-check suppressions or disabled library checking. Preserve the separate browser, worker and Node checking environments.
- Bound decoded and working images, dispose of abandoned decoding resources and discard obsolete worker results. An export must represent the current completed conversion.
- PNG preserves the rendered appearance; SVG and text depend on the viewer's fonts. This is visual character art, not a translation into readable Braille.
- Retain the owner's 72-hour third-party release-age cutoff in `bunfig.toml` and scripts-disabled installs. This app follows that explicit choice instead of the seven-day default in the copied organisation rule.

## Verify changes

Run `bun run typecheck` while editing and the repository's full `check` script before handoff, plus `bun .claude/agent-kit/sync.mjs --check`. For UI or export changes, also inspect the built page in both themes, with keyboard controls and a narrow layout; report any browser checks that could not run.

Managed files under `.claude/rules/org/`, `.claude/skills/org-*/`, `.claude/agents/org-*` and `.claude/agent-kit/` must match their lock byte for byte. Keep formatters off those paths; use [org-kit-update](.claude/skills/org-kit-update/SKILL.md) for an authorised update.
