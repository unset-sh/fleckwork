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
