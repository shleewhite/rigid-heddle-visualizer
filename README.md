# Rigid Heddle Visualizer

A simple website for previewing what a weaving pattern will look like on a rigid heddle loom.

**Live site:** https://shleewhite.github.io/rigid-heddle-visualizer/

Inspired by [abconnell.github.io](https://abconnell.github.io) ([source](https://github.com/abconnell/abconnell.github.io)), which does this for floor looms. The visual design follows that site.

## How to use it

1. **Colors** — add the yarn colors you'll use. Click a chip to change its color and give each one a name.
2. **Warp** — build the warp as a list of stripes, left to right. Each stripe is a color and a number of threads. Use ↑ / ↓ to reorder. **Add repeat group** brackets a run of stripes to repeat, like the “× 14” over a pattern's warp chart; **Ungroup** writes it back out in full. **Repeats** repeats the whole sequence. The summary shows the total warp ends and how many go in slots vs. holes.
3. **Weft** — tick **Same as warp?** for a plaid, or build a separate weft stripe sequence. **Picks to show** sets how tall the preview is.
4. **Pick-up stick** — tick **Use a pick-up stick?** to weave pick-up patterns. Set which slot threads the stick goes under (pick up *N*, skip *M*, starting at a given slot thread), then build the **lift plan**: one shed per pick, repeating. Each pick can be heddle up, heddle down, up + stick (heddle up, stick flat and slid forward: warp floats), or neutral + stick (heddle in neutral, stick on edge: weft floats). The presets fill in the usual warp-float and weft-float sequences. The preview warns you about floats long enough to snag.
5. **Zoom** — the slider at the bottom of the preview. Very wide warps are zoomed out automatically so they still fit.
6. **Undo / Redo** — the buttons in the top-left corner of the preview, or ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y on Windows). Zoom and the preview switches aren't part of the history. While you're typing in a field, ⌘Z undoes your typing instead; the Undo button still undoes the design.
7. **Save** — download the preview as a PNG, copy a share link, save the design as JSON to load later, or reset to the default design. A share link holds the whole design in the URL, so anyone who opens it sees your design (if they have a design of their own open, they're asked before it's replaced).

Your current design is also kept in your browser between visits.

Without a pick-up stick the preview shows plain weave: on a rigid heddle, warp threads alternate slot, hole, slot, hole, so the warp and weft take turns showing at each crossing. One pick-up stick is supported; heddle rods aren't yet.

## Running locally

It's plain HTML, CSS and JavaScript with no build step. Serve the folder with any static server, for example:

```bash
python3 -m http.server 8765
```

then open http://localhost:8765.
