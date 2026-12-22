# Miniature portrait experiment

Run `bun scripts/portraits/replay.ts` for the 15 portraits at 8 and 16 columns.
Pass a museum ID such as `172504` or `522618` to display just one pair of sizes.
Use a monospace font with Braille coverage and close line spacing. The command
compares all 30 results with the saved text and exits nonzero on a mismatch.

This is a standalone refinement step. The app does not import it.
Each entry in `examples.json` links to the museum record and supplies the previous
full-frame drawing, normalized face box and feature centers, a sampled shadow
guide and the expected result. The original photos are excluded.

A separate Python prototype in [`dots/`](dots/README.md) draws from the photo at
8 to 256 columns.

## Where to experiment

Start with `refinePortrait` in `portrait.ts`. Each character encodes two columns
and four rows of dots. The renderer reserves space around the eyes and mouth,
adds a nose when the vertical gap allows, and restores the shaded jaw. Changes
are restricted to an ellipse so a character shared with hair can retain its
outer dots. Faces narrower than 4.1 dots keep the previous text. This leaves
eight 8-column examples unchanged. At 16 columns all 15 change.

The offline preparation stage below supplies the renderer with
a full-frame Braille drawing, face landmarks and an ink guide at dot resolution.
The supplied guides already include local shadow enhancement and a 1.09×
magnification near the face center. The landmark transform must use the same
scale. The guide is row-major, with higher values indicating darker shadows.

The replay checks reproducibility. It does not score likeness. Compare eye
separation, expression and jaw shape against the linked portraits, especially
under side lighting. Watch for details merging with the hair or collar.

## Run a new portrait offline

Use Bun from `.bun-version`, Python 3.12 and, for automatic detection, macOS
with Xcode Command Line Tools. From the repository root, install the offline
dependencies and download the two models once.

```sh
python3.12 -m venv .portraits.local
source .portraits.local/bin/activate
python -m pip install -r scripts/portraits/offline/requirements.txt
bun scripts/portraits/prepare.ts --models
```

The downloader verifies the SHA-256 hashes of Depth Anything V2 Small and
[U²-Net portrait foreground weights](https://github.com/danielgatis/rembg/releases/tag/v0.0.0)
and caches them under `~/.cache/fleckwork/portraits`. Set `PORTRAIT_MODELS` to
use another directory containing `depth.onnx` and `u2netp.onnx`. Set
`PORTRAIT_PYTHON` to an absolute interpreter path to skip activation.

```sh
bun scripts/portraits/prepare.ts "/path/to/portrait.jpg" > portrait.local
```

Both widths print to stderr. The JSON on stdout holds the inputs and current
`expected` drawing for each width. To try a change to `portrait.ts` on the same
guides without repeating detection, run the following command.

```sh
bun -e 'import {refinePortrait} from "./scripts/portraits/portrait.ts"; for (const p of await Bun.file("portrait.local").json()) console.log(refinePortrait(p))'
```

Processing runs locally in a temporary directory removed after each run.
Only `--models` makes network requests. Keep personal images and derived data
out of version control. Inputs are limited to 32 MiB and 40 megapixels.
The longest thumbnail edge is 384 pixels. Avoid extreme aspect ratios.
For multiple faces the widest complete detection wins. Its width must be
at least 15% of the image and detection confidence must exceed 0.6.

### Supplying landmarks without Apple Vision

Pass a second argument with a JSON file of normalized landmark arrays,
for example `bun scripts/portraits/prepare.ts photo.jpg points.json`.
Each detection has a box [left, top, width, height, confidence], followed by
four flat arrays of x,y pairs for the image-left eye, image-right eye, nose and
outer lips. Coordinates start at the top left of the oriented photo.
Replace these illustrative values with the coordinates for your photo.

```json
[[[0.25,0.15,0.50,0.60,1],[0.39,0.35],[0.61,0.35],[0.50,0.47],[0.44,0.60,0.56,0.60]]]
```

This mode uses depth and foreground estimation for the silhouette. It can
produce different hair and body shading from Apple's person segmentation.

### Pipeline and verification

The Bun entry point runs the original offline study routines under
`offline/`. They are isolated from the browser build. Apple Vision supplies
landmarks and a person mask. The Python stage combines foreground and depth
at two resolutions, normalizes facial shadows, builds the full-frame
Braille baseline, and samples a separate ink guide for the TypeScript pass.
Change `field` for the silhouette, `guide` for shadow definition and `mini`
for baseline feature placement. The first Swift run can take longer while
the compiler builds its module cache.

To compare from original JPEGs, run
`bun scripts/portraits/compare.ts /path/to/museum-images`.
Name the original files by museum ID, such as `172504.jpg`. The script checks
both text stages for every available reference, skips missing images and
fails on differences or an empty set. The originals are not bundled.
OS detector versions and JPEG re-encoding can affect reproducibility.
