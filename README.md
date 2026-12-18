# Fleckwork

Fleckwork turns a local picture into coloured Unicode Braille character art. Open an image, adjust the character size and colour strength, then download the result. This creates visual artwork with Braille symbols; it does not translate images into readable Braille. Source code lives in [`unset-sh/fleckwork`](https://github.com/unset-sh/fleckwork).

## Make an image

1. Choose **Open image**, or drag one PNG, JPEG or WebP onto the image preview.
2. Adjust **Character size** and **Colour strength**. Open **More options** to change the shade levels.
3. Compare **Braille** with **Original**, choose the export background and format, then select **Download**.

You can also paste an image with **⌘V** on macOS or **Ctrl+V** on Windows and Linux when your browser supplies an image file. Pasting text or an image address does not import a picture. Use **Open image** with a keyboard or touch when image paste is unavailable.

Files can be up to 10 MB and 40 megapixels. The browser checks the pixel limit after decoding, then reduces the working image to a maximum edge of 768 pixels. Character sizes range from 4 to 12 pixels; shade choices range from 4 to 256, plus continuous shading.

PNG exports preserve the rendered appearance at twice the working resolution. SVG exports contain editable text whose appearance depends on the viewer’s symbol font. Plain text keeps the characters and line breaks without colour. Transparent, dark and light backgrounds are available for image exports; transparent output uses ink suited to the current system theme.

The app processes image pixels in browser memory. It has no accounts, image-upload endpoint, analytics or saved image library. A browser worker performs conversion, and newer requests replace older work. The site’s hosting provider may still record ordinary website requests.

## Run locally

Use Bun 1.4.5, recorded in [`.bun-version`](.bun-version). From this directory, install the dependencies and start the development server:

```sh
bun install --frozen-lockfile --ignore-scripts --minimum-release-age=259200
bun run dev
```

Open the local address printed by Vite.

To check the app and preview its static production build:

```sh
bun run check
bun run preview
```

[Project configuration](bunfig.toml) runs scripts with Bun. `bun run check` runs explicit Svelte and TypeScript checks, Bun’s tests and the production build. Run `bun run typecheck` to check the interface, browser modules, worker, tooling and tests without building. Run `bun run build` to build only.

The build writes `dist/`. Serve the build over HTTP rather than opening `index.html` directly, because conversion uses a browser module worker.

Shared compiler options live in [`tsconfig.json`](tsconfig.json). The separate browser, worker and Bun tooling configurations live in [`config/`](config/).

## Understand the renderer

[The renderer](src/lib/renderer.ts) samples the original image into an eight-dot character grid, diffuses quantisation error across that grid, and fits source-dependent colour to each chosen character. [Font calibration](src/lib/font.ts) measures the actual browser font before rendering, so character shapes and shading can vary between platforms. System fonts are not redistributed.

[Image decoding](src/lib/image.ts), [shared types](src/lib/types.ts) and [exports](src/lib/export.ts) live beside the renderer in `src/lib/`; the [module worker](src/workers/render.worker.ts) runs separately. The interface, entry point and stylesheet stay in `src/App.svelte`, `src/main.ts` and `src/app.css`.

Run `bun test` for the `tests/*.test.ts` checks. Synthetic reference data lives in [`tests/fixtures/`](tests/fixtures/), with test utilities in [`tests/helpers/`](tests/helpers/).

## Publish the static build

The [CI workflow](.github/workflows/ci.yml) uses the shared Bun check for dependency installation, strict type checking, tests and the production build. A push to `main`, or a manual run on `main`, publishes that checked `dist/` artifact to Pages. Pull requests and `staging` do not deploy.

In the repository’s **Settings → Pages**, select **GitHub Actions** as the publishing source. The deployment uses the `github-pages` environment; its successful run reports the site URL. Follow [GitHub’s Pages publishing-source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) for account and repository requirements.

## Licence

Copyright (c) 2026 Alex (Undefined6799). Released under the [GNU Affero General Public License, version 3 only](LICENSE).
