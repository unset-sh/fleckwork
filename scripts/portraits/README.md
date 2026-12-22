# Miniature portrait experiment

Run `bun scripts/portraits/replay.ts` for the 15 portraits at 8 and 16 columns.
Pass a museum ID such as `172504` or `522618` to display just one pair of sizes.
Use a monospace font with Braille coverage and close line spacing. The command
compares all 30 results with the saved text and exits nonzero on a mismatch.

This is a standalone refinement step. The app does not import it.
Each entry in `examples.json` links to the museum record and supplies the previous
full-frame drawing, normalized face box and feature centers, a sampled shadow
guide and the expected result. The original photos are excluded.

## Where to experiment

Start with `refinePortrait` in `portrait.ts`. Each character encodes two columns
and four rows of dots. The renderer reserves space around the eyes and mouth,
adds a nose when the vertical gap allows, and restores the shaded jaw. Changes
are restricted to an ellipse so a character shared with hair can retain its
outer dots. Faces narrower than 4.1 dots keep the previous text. This leaves
eight 8-column examples unchanged. At 16 columns all 15 change.

The offline preparation stage is outside this module. A new portrait needs
a full-frame Braille drawing, face landmarks and an ink guide at dot resolution.
The supplied guides already include local shadow enhancement and a 1.09×
magnification near the face center. The landmark transform must use the same
scale. The guide is row-major, with higher values indicating darker shadows.

The replay checks reproducibility. It does not score likeness. Compare eye
separation, expression and jaw shape against the linked portraits, especially
under side lighting. Watch for details merging with the hair or collar.
