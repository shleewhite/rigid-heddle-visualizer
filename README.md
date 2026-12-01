# Rigid Heddle Visualizer

A simple website for previewing what a weaving pattern will look like on a rigid heddle loom.

**Live site:** https://shleewhite.github.io/rigid-heddle-visualizer/

Inspired by [abconnell.github.io](https://abconnell.github.io) ([source](https://github.com/abconnell/abconnell.github.io)), which does this for floor looms. The visual design follows that site.

## How to use it

1. **Colors** — add the yarn colors you'll use. Click a chip to change its color and give each one a name.
2. **Warp** — build the warp as a list of stripes, left to right. Each stripe is a color and a number of threads. Use ↑ / ↓ to reorder, and **Repeats** to repeat the whole sequence. The summary shows the total warp ends and how many go in slots vs. holes.
3. **Weft** — tick **Same as warp?** for a plaid, or build a separate weft stripe sequence. **Picks to show** sets how tall the preview is.
4. **Zoom** — the slider at the bottom of the preview. Very wide warps are zoomed out automatically so they still fit.
5. **Save** — download the preview as a PNG, save the design as JSON to load later, or reset to the default design.

Your current design is also kept in your browser between visits.

The preview shows plain weave: on a rigid heddle, warp threads alternate slot, hole, slot, hole, so the warp and weft take turns showing at each crossing. Pick-up sticks and heddle rods aren't supported yet.

## Running locally

It's plain HTML, CSS and JavaScript with no build step. Serve the folder with any static server, for example:

```bash
python3 -m http.server 8765
```

then open http://localhost:8765.
