<h1 align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/readme/fleckwork-mobile-dark.png">
    <source media="(max-width: 600px)" srcset="docs/readme/fleckwork-mobile-light.png">
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/fleckwork-dark.png">
    <img src="docs/readme/fleckwork-light.png" width="100%" alt="fleckwork">
  </picture>
</h1>

<p align="center"><strong>Turn a picture into character art in your browser.</strong></p>
<p align="center">
  <a href="https://unset-sh.github.io/fleckwork/">Open fleckwork</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#understand-the-renderer">How it works</a>
</p>

Make a drawing with Braille dots, ASCII, blocks or your own characters. Your picture stays on your device.

## Make an image

1. Select **Open image** or drag a PNG, JPEG or WebP onto the preview.
2. Choose **Art** for a dot drawing. Adjust the character grid, then use **Compare** to see the drawing alongside the original.
3. Choose **Transparent**, **Light** or **Dark** for the background, select PNG or SVG, then choose **Download**.

For a drawing you can paste as text, switch to **Adaptive**, try **256 columns** for fine detail and select **Copy text** or **Download TXT**.

> Braille symbols form a visual pattern here. The artwork does not translate the image into readable Braille.

**Image size** controls PNG and SVG dimensions in pixels. **Character grid** sets the columns and rows.
Use **More options** for character size, dot weight, spacing and colour, or **Image** to adjust the photo.
Each tab has its own **Reset** button. Switch between **Art**, **Adjusted** and **Original** to compare the results.

## Adaptive drawings

Open a picture and choose **Adaptive**. Set the width up to 256 columns. Automatic rows match the source proportions using 4 × 7 samples per character, capped at 256 rows. Enter a row count to frame the drawing manually. Choose the background where the text will be pasted. **Copy text** and **Download TXT** both use the displayed grid.

The default Unicode alphabet uses 746 measured JuliaMono glyphs. Select **ASCII only** for printable ASCII and spaces. The browser worker uses the bundled [recovery, shape and glyph models](src/lib/recovery.json) to estimate local strokes and fit characters in context. The recovery model was trained on degraded patches from Cleveland Museum of Art Open Access works. The browser version samples corrections more sparsely on large grids and runs without semantic masks or personal voting data.

**Optional vision models** load from this site only after selection. Depth Anything V2 Small (26 MiB) emphasizes depth boundaries. The CLIP ViT-B/32 image encoder (85 MiB) compares the source with up to three different contrast variants and keeps the closest embedding. They share an 11 MiB WebAssembly runtime. The browser checks each model against a pinned SHA-256 digest. Downloads may be cached. If a model fails, the drawing continues with the available models. Disable these options on memory-constrained devices.

## Colour character art

Choose **Colour text** and select your text characters below the preview. The colour of each character comes from the adjusted picture under its measured strokes. Transparent pixels do not contribute. The background, colour strength, saturation, contrast, shadow recovery and depth controls affect only this view and its exports.

- **Save SVG** keeps the character positions and background for a README. The viewer’s fonts affect glyph shapes.
- **Copy rich text** supplies HTML and plain text together. The destination chooses which to accept. **Save HTML** downloads the styled text.
- **Save ANSI** downloads terminal colour codes. Choose a supported colour depth and allow enough columns to prevent wrapping. The terminal controls indexed colours and line spacing.
- **Copy text** copies the grid currently shown, without colours. The separate export panel retains the existing art and plain-text formats.

The colour preview and SVG give adjacent block and shade characters a small overlap to reduce seams at fractional zoom. HTML uses inline styles for the same effect. Editors may strip these styles. Plain text and terminal output use the destination’s line spacing.

In Hybrid and Extended Unicode plain text, **Texture** appears when the preview font supports the double vertical stroke. **Smooth** (default) uses local brightness differences to bring out contours in Hybrid plain text with Auto contrast. The effect is strongest at 80 columns and below and fades out at 108 columns. At smaller widths, Smooth averages weak variations in flat areas and checks both sides of a narrow line for continuity before strengthening it. Row joining also checks which edges of partial blocks meet. With **Reduce row gaps** enabled, adjacent shaded cells use combining overlines and low lines to soften horizontal gaps. For **GitHub README**, supported fonts use extra marks between dense fills and staggered marks in lighter shades. These marks count toward character and byte limits. Turn the option off for the original Smooth text if the destination font adds spacing or shows boxes. **Brick** adds staggered vertical strokes inside broad shaded areas to break up the gaps between rows. Both keep the same grid and work with Copy text and TXT downloads. ASCII stays printable ASCII. Truecolour ANSI shares the ink between the foreground and background of adjoining shaded cells. Indexed ANSI joins only solid blocks. No extra rows or cursor commands are added. For the smallest gaps, use a monospace font and reduce line spacing in the destination.

On dark backgrounds, **Auto contrast** puts denser characters in brighter areas and keeps shadows dark. This can change the characters while keeping the same row and column counts. Manual ink selections still control which areas get characters.

## Copy character art

Choose **Plain text** beside **Art**. Set **Paste background** to **Light** or **Dark** to match the destination. **Auto** follows your system theme. With **Auto contrast**, the preview, clipboard and TXT file use dense characters for shadows on light paper and highlights on dark paper. Plain text cannot change when the reader switches themes.

For a single README code block, enable **Universal** in **Plain text** with Auto contrast and ASCII, Extended Unicode or Hybrid selected. **Engraving** is the default Universal texture. It strengthens fine edges and uses single strokes for midtones and sparse crosshatching for deep shadows. Flat areas stay open on both backgrounds. It uses only marks supported by the preview font and falls back to ASCII strokes when needed. Choose **Smooth** for the previous shaded rendering. **Preview background** changes only the colours. Copy once for both themes. The drawing trades some photographic shading for legibility on either background.

Manual character placement takes priority. With Braille selected in the image controls, use **Text characters** below the preview to choose the output for **Copy text** and TXT downloads. The PNG and SVG keep their own character set. If you select ASCII, Blocks or Custom in the image controls, the text follows that character set.

- **ASCII** is the default for compatibility. It uses printable ASCII, spaces and line breaks.
- **Extended Unicode** adds lines, partial blocks, shading and geometric symbols. It checks the local preview font for width and missing glyphs. Switch to ASCII if a destination shows boxes or misaligned rows.
- **Hybrid** matches lines, partial blocks and geometric edges to local contrast. Smooth areas use a smaller shading palette. Braille patterns add fine detail where the preview font supports them at the same width. Font fallback can differ after pasting.
- **Blocks** keeps the previous high-contrast quadrant mapping. **Braille** uses the original dot patterns.

ASCII and Extended Unicode compare the shape and darkness of each glyph with eight continuous brightness samples per cell. Small grids can use up to four times the source sampling resolution per axis. **Balanced** weighs tone and shape together. **Photographic** favours smooth tones. **Illustrative** gives edges more weight. **Preview font** changes which glyphs are measured. Missing fonts fall back to the system monospace font.

In **Plain text**, choose **Paste destination**. **GitHub README** uses 13.6 px text with 1.45× spacing for fenced code blocks. At 80 columns a square image in Menlo uses about 33 rows on GitHub and 42 in **Terminal**. Copy again after switching destinations.

For **Terminal** or **Browser** (pixel widths), set **Plain text line height** to match the destination. Automatic compensation defaults to 1.0× and calculates rows from the frame, column count and measured monospace width. For terminals, the multiplier applies to the normal cell height at 14 px. For pixel destinations it applies to the selected CSS font size. **Use grid rows** restores the original row count. Unlocking proportions lets you edit rows manually. A TXT file carries the new grid, but the receiving app controls the font and spacing.

Use **Destination width** below **Character grid** to cap the shared grid. Choose **Columns** for a terminal or **Pixels** for a browser. For pixels, enter the usable width excluding padding, select the matching preview font and enter the destination font size. The pixel estimate depends on font availability and spacing. Double-width symbols may use extra columns. Fleckwork reduces oversized grids proportionally and leaves smaller grids alone. **No limit** restores the requested grid.

Set **Columns** to the available width. Uncheck **Keep proportions** under **Character grid** to set **Rows** independently. For example, 50 columns and 100 rows contain 5,000 cells plus 99 line breaks. Use a monospaced code block with wrapping off. Pasting carries the characters and spaces. The destination determines font, weight and line height. If clipboard access is unavailable, use your device’s Copy command on the selected text.

You can also paste an image with **⌘V** on macOS or **Ctrl+V** on Windows and Linux when your browser supplies an image file. Pasting text or an image address does not import a picture. Use **Open image** with a keyboard or touch when image paste is unavailable.

Files can be up to 10 MB and 40 megapixels. The browser checks the pixel limit after decoding, then reduces the working image to a maximum edge of 768 pixels. Character sizes range from 4 to 12 pixels; shade choices range from 4 to 256, plus continuous shading.

Choose a geometric **Dot shape** in **Characters** to control dot diameter and vary it with source brightness. For custom text enter up to 32 visible symbols from sparse to dense. The renderer uses eight nonblank density steps.

**Image** includes exposure, levels, gamma, colour, edge enhancement, noise reduction and five-point luminance and RGB curves. **Rendering** sets the density curve, dot probability limits, grid offsets and dithering. Adaptive detail reduces dots in smooth regions and boosts local contrast along edges. It uses nearby pixels and does not identify people or objects.

**Background** controls the base colour, ink opacity, blending and two-colour gradients. Limited palettes quantise the gradient to 2–16 colours. Choose PNG for geometric dots, softness and blending. The circular previews show the centre crop. Select the 460 px preview to expand it.

Black and white Braille uses 240% dot weight with the Font shape. Choose 100% for the original stroke width. Auto contrast also increases midtone density in the copied characters. Pasted text uses the destination font and weight.

Dot weight controls ink opacity below 100% and adds stroke above 100%. Spacing changes the grid pitch by −1 to +6 pixels without stretching the glyphs. Uncheck **Link horizontal and vertical spacing** to tune columns and rows separately. Linking again copies the horizontal value to both axes. Tight spacing can clip the outer edges of dots. Dithering strength controls how much rounding error carries to nearby dots.

**Fixed visual density** keeps character spacing proportional to image width. At the default character size, automatic grids use 58 columns and adjust rows to the aspect ratio. Very tall images may use fewer columns to stay within the working limit. For the previous behaviour, choose **More options → Characters → Automatic grid → Fixed character size**.

**Black and white** uses solid black characters on white by default. Choose a dark background for white characters on black. Changing the ink palette leaves the text grid intact.

**Auto contrast** measures the brightness distribution of visible pixels and chooses whether to draw shadows or highlights. It combines broad shading, smaller contours, colour boundaries and fine lines. On high-contrast images, local tone mapping adjusts dot density using nearby brightness and contrast to reveal detail in shadows and highlights. In deep shadows it checks for detail across several scales before lifting faint shapes. This limits the effect of grain in otherwise flat areas. Transparent margins do not affect the brightness distribution. Very faint details can still disappear at small grid sizes. Under **More options → Rendering → Character placement**, select **Dark areas** or **Light areas** to override the choice. **Original density** uses the brightest RGB channel. The source photo appears only in reference previews. Artwork and exports contain the character pattern and the chosen background.

**Image size** updates the character grid automatically, up to 4096 px per side. Unlock proportions to change the aspect ratio. **Fit** shows the entire photo and uses the selected background for extra space. **Fill** crops from the centre to cover the frame. Both preserve proportions. Manual grid edits override the automatic counts until you resize again. Avatar PNG uses a single square size. **Auto** restores the automatic grid or the default double-resolution PNG. The grid accounts for character spacing and is bounded by a working size of 1024 pixels per side.

SVG exports contain editable text whose appearance depends on the viewer’s symbol font. Plain text keeps the characters and line breaks without colour. Transparent, dark and light backgrounds are available for image exports; transparent output uses ink suited to the current system theme.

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

The Pages job stages two optional ONNX files from the [pinned manifest](src/lib/models.json). To include them in a local production preview after building, run the following from the project root with curl, jq and shasum installed.

```sh
cd dist/models
for key in depth vision; do
  url=$(jq -er --arg key "$key" '.[$key].url' manifest.json)
  hash=$(jq -er --arg key "$key" '.[$key].sha256' manifest.json)
  curl --fail --location --proto '=https' "$url" -o "$key.onnx" && echo "$hash  $key.onnx" | shasum -a 256 --check || exit 1
done
cd ../..
bun run preview
```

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

[JuliaMono](public/JuliaMono-LICENSE) ships under the SIL Open Font License. [Optional model and runtime notices](public/models/NOTICE.txt) accompany the site.
