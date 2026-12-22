# Dot portraits experiment

Draws a portrait photo with Braille characters at 8 to 256 columns. This is an
offline Python prototype. The app does not import it.

Use Python 3.12. From the repository root:

```sh
python3.12 -m venv .portraits-dots.local
source .portraits-dots.local/bin/activate
python -m pip install -r scripts/portraits/dots/requirements.txt
python scripts/portraits/dots/draw.py --models
python scripts/portraits/dots/draw.py photo.jpg --columns 8 16 48 --png .portraits-dots.local/drawing.png
```

`--models` downloads about 30 MB to `~/.cache/fleckwork/portraits` (or
`PORTRAIT_MODELS`) and verifies SHA-256 hashes. Nothing else uses the network.
On a Linux machine without a display, MediaPipe also needs `libegl1` and `libgles2`.

The text goes to stdout. Show it in JuliaMono with a line height of about 1.175.
Other fonts or line heights change the proportions.

## How it works

1. `semantics.py` finds the face landmarks, the hair, skin and clothes, and the whole
   sitter. The sitter comes from a click-prompted segmenter, prompted with the face.
2. `plan.py` decides how dark each point should be. Face, hair, skin and clothes are
   exposed separately. Small faces get marks on bare skin and large faces get shading.
   Features are only strengthened where the photo shows them. Heads grow by at most 1.4×.
3. `fit.py` picks characters by comparing JuliaMono's real glyph shapes with the plan.
   Up to 32 columns, `draw.py` tries 24 positions so that eyes and mouth land on the grid.

Solid block characters were tried and removed. They made faces easier to match to their
photos, but read as masks and sunglasses.

## Known limits

- At 8 columns small faces have few or no features.
- Clothing can look speckled at 16 columns.
- Parts of oval frames can survive, and props beside the sitter are lost.
- A photo without a detectable face is refused.
- Different model or library versions can change individual dots.

## Browser study

This separate local page runs all three MediaPipe models in the browser.
Follow the Python setup above first, including the verified model and font
downloads. Use the repository's pinned Bun version. From the repository root,
with the Python environment active, run

```sh
bun scripts/portraits/dots/browser/setup.ts
node_modules/.bin/tsc -p scripts/portraits/dots/browser/tsconfig.json
python -m http.server 4174 --bind 127.0.0.1 --directory scripts/portraits/dots/browser/runtime.local/site
```

Open http://127.0.0.1:4174/. The first build downloads the pinned MediaPipe
Tasks Vision archive and checks its SHA-512 digest. Later builds reuse the
archive. Set `PORTRAIT_PYTHON` to an absolute Python executable path if
needed. The build uses the Python font measurements to produce a local glyph
atlas. The page loads these assets from the local server and keeps the photo
in browser memory. No image is sent to the server.

* Automatic framing crops around the detected head at 8 columns. The crop
  fades out by 16 columns. Select Full portrait to keep the composition
  after photographic border removal. A crop can cut off hair and clothing.
* `vision.mts` runs the landmark and class models and calls Interactive
  Segmenter twice, with a face point and a face-to-chest scribble. The
  prompts and resized input differ from the Python tensor implementation.
* `worker.mts` runs the drawing plan and fit. Model inference runs on the
  page and can briefly pause interaction. The worker reuses the analysis
  when changing the width. `plan.mts` approximates the offline plan with
  sliding-window blurs, regional exposure, and contrast measured around
  landmarks. The browser version has different edge cleanup and feature masks.
* `fit.mts` compares measured glyphs at 6 × 12 samples per character. It
  searches 15 shifts and 256 patterns through 32 columns. Larger grids
  use single-dot changes with no shift search. From 12 to 24 columns,
  one pass removes isolated marks and holes inside confident clothing regions.
  This can erase buttons and small folds. Dots remain copyable Unicode text.
* At 8 and 16 columns, `detail.mts` revisits dots inside the face outline
  using local shadows and landmark evidence. It skips likely hair. Uncheck
  **Face detail** to compare with the original fit at the same framing.
  Choose full framing to retain the whole portrait at 8 columns.
* The page uses JuliaMono at line height 1.175. The font is distributed
  under the included SIL Open Font License. MediaPipe Tasks Vision is
  Apache-2.0. Model and font sources are listed in `models.py`.

Run `bun test tests/dots.test.ts` for synthetic geometry and fitting tests.
Run `bun run check` for the app suite. The browser build and its type check
are separate because they use the locally cached MediaPipe declarations.

### Optional head proportions experiment

For an 8- or 16-column study, use the same plan for both fits. The last
argument to the fitter is optional. The study page omits it by default.

```ts
import { proportions } from './browser/proportions.mts';

const p = plan(photo, cols, false, true);
const warp = proportions(cols * 6, p.rows * 12, p.headBox, 0.1);
const before = fit(p.ink, p.face, cols, p.rows, p.fabricMask, p.evidence);
const trial = fit(p.ink, p.face, cols, p.rows, p.fabricMask, p.evidence, warp.project);
```

The warp estimates the crown and neck from face landmarks, widens the
head region and tapers through the shoulders. It keeps the baseline grid
shift and compresses the area below the neck by at most 30%. The actual
fractional enlargement is `warp.amount`. Hats and long hair can extend
outside the estimated region. Enlargement can erase small features during
refitting. There is no automatic selection of a winning size.
