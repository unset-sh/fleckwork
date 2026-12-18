# Fleckwork

Fleckwork converts local pictures into Unicode Braille character art. It is a static,
browser-only Svelte and Vite application, licensed AGPL-3.0-only.

## Change the app

- Keep authored code in strict TypeScript, including Svelte scripts, tests and configuration.
  Narrow unknown inputs and fix types rather than adding `any`, suppressions or disabled checks.
- Use Svelte and native browser APIs for presentation, workers, Canvas and files. Keep conversion,
  decoding, font calibration and export responsibilities separate.
- Keep source images and filenames in browser memory. Preserve local processing without accounts,
  image uploads or analytics. Use synthetic pictures in tests.
- Preserve the accepted density and colour formulas and their reference fixture. Rendering changes
  need visual review and tests. Measure actual font masks for geometry and glyph fitting.
- Bound file sizes, decoded pixels and working dimensions; dispose of abandoned decoding resources
  and discard obsolete worker results. Export only the current completed conversion.
- Preserve PNG appearance and the documented font dependence of SVG and text exports. This is
  visual character art, not a translation into readable Braille.
- Preserve pinned dependencies and Bun, the root lockfile, scripts-disabled installs and
  the 72-hour third-party release-age cutoff. Preserve licence and third-party notices.
- Keep tool-specific agent configuration, generated reports and working notes out of the repository.

## Verify

Use the Bun version in `.bun-version`. Scripts and tests run with Bun.

```sh
bun install --frozen-lockfile --ignore-scripts --minimum-release-age=259200
bun run check
```

Run `bun run typecheck` while editing. For UI or export changes, inspect the built page in both
themes, with keyboard controls and a narrow layout. Report checks that could not run.

## Git

Work on a task branch and land changes through reviewed pull requests. Keep commits short and
capitalised, preserve Alex's author identity, and omit assistant attribution or co-author trailers.
