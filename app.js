// Rigid Heddle Visualizer
// Plain weave: on a rigid heddle, threads alternate slot / hole. Raising the
// heddle lifts the hole threads; lowering it lifts the slot threads. So at any
// crossing, the warp shows when (end + pick) is even, otherwise the weft shows.

const STORAGE_KEY = 'rhv-design-v1';

const DEFAULT_STATE = {
  colors: [
    { id: 'c1', name: 'Navy', hex: '#2d3e5e' },
    { id: 'c2', name: 'Cream', hex: '#efe6d2' },
    { id: 'c3', name: 'Rust', hex: '#b5562f' },
  ],
  warp: [
    { colorId: 'c1', count: 8 },
    { colorId: 'c2', count: 4 },
    { colorId: 'c3', count: 2 },
    { colorId: 'c2', count: 4 },
  ],
  warpRepeats: 3,
  weftSame: true,
  weft: [
    { colorId: 'c2', count: 6 },
    { colorId: 'c1', count: 2 },
  ],
  picks: 54,
  zoom: 8,
  showCounts: false,
};

let state = load();

// ---------- persistence ----------

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) { /* storage unavailable or corrupt; fall back to defaults */ }
  return structuredClone(DEFAULT_STATE);
}

// Turn untrusted saved data (localStorage or a loaded JSON file) into a valid
// design. Throws if it doesn't look like a design at all.
function normalize(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.colors)) {
    throw new Error('This file is not a Rigid Heddle Visualizer design.');
  }
  const d = structuredClone(DEFAULT_STATE);

  const colors = data.colors
    .filter((c) => c && typeof c.id === 'string' && /^#[0-9a-f]{6}$/i.test(c.hex))
    .map((c) => ({ id: c.id, name: String(c.name ?? '').slice(0, 30), hex: c.hex.toLowerCase() }));
  if (!colors.length) throw new Error('This design has no colors.');
  const ids = new Set(colors.map((c) => c.id));

  const stripes = (list) => (Array.isArray(list) ? list : [])
    .filter((s) => s && ids.has(s.colorId))
    .map((s) => ({ colorId: s.colorId, count: clampInt(s.count, 1, 500, 1) }));

  return {
    colors,
    warp: stripes(data.warp),
    warpRepeats: clampInt(data.warpRepeats, 1, 20, d.warpRepeats),
    weftSame: typeof data.weftSame === 'boolean' ? data.weftSame : d.weftSame,
    weft: stripes(data.weft),
    picks: clampInt(data.picks, 2, 1000, d.picks),
    zoom: clampInt(data.zoom, 3, 30, d.zoom),
    showCounts: typeof data.showCounts === 'boolean' ? data.showCounts : d.showCounts,
  };
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}

// Save and re-render everything. Rebuilding the lists destroys the focused
// element, so afterwards focus goes to `focusKeys` (the first one that exists
// and is enabled), or else back to the control with the same data-key.
function update(...focusKeys) {
  const active = document.activeElement;
  const activeKey = active?.dataset?.key;
  save();
  renderAll();
// Canvas text can't use DM Sans until it has loaded; redraw once it has.
document.fonts?.ready.then(() => renderCloth());
  if (focusKeys.length) focusByKey(...focusKeys);
  else if (activeKey && !active.isConnected) focusByKey(activeKey);
}

function focusByKey(...keys) {
  for (const key of keys) {
    const el = key && document.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (el && !el.disabled && el.offsetParent !== null) {
      el.focus();
      return el;
    }
  }
  return null;
}

// ---------- helpers ----------

const $ = (sel) => document.querySelector(sel);

function newId() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function colorById(id) {
  return state.colors.find((c) => c.id === id);
}

// A color's name for labels: its own name, or "Color 2" if it has none. If two
// colors share a name, add the number so screen reader names stay unique.
function colorLabel(color) {
  const n = state.colors.indexOf(color) + 1;
  const name = color.name.trim();
  if (!name) return `Color ${n}`;
  const shared = state.colors.filter((c) => c.name.trim().toLowerCase() === name.toLowerCase()).length > 1;
  return shared ? `${name} (color ${n})` : name;
}

function setName(el, name) {
  el.setAttribute('aria-label', name);
  el.title = name;
}

function clampInt(value, min, max, fallback) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Expand a stripe list into one hex color per thread.
function expand(stripes, repeats = 1) {
  const one = [];
  for (const s of stripes) {
    const c = colorById(s.colorId);
    if (!c) continue;
    for (let i = 0; i < s.count; i++) one.push(c.hex);
  }
  const out = [];
  for (let r = 0; r < repeats; r++) out.push(...one);
  return out;
}

// The stripes as drawn: [{ start, count }] in thread order, repeating the
// sequence `repeats` times (or, if repeats is 0, until `limit` threads).
// The last segment is cut short if it runs past `limit`.
function stripeSegments(stripes, repeats, limit) {
  const counts = stripes.filter((s) => colorById(s.colorId)).map((s) => s.count);
  const segments = [];
  if (!counts.length) return segments;
  let start = 0;
  for (let r = 0; start < limit && (!repeats || r < repeats); r++) {
    for (const count of counts) {
      if (start >= limit) break;
      segments.push({ start, count, shown: Math.min(count, limit - start) });
      start += count;
    }
  }
  return segments;
}

// ---------- palette ----------

function renderPalette() {
  const list = $('#palette');
  const tpl = $('#color-row');
  list.replaceChildren();

  state.colors.forEach((color, i) => {
    const n = i + 1;
    const row = tpl.content.firstElementChild.cloneNode(true);
    const hex = row.querySelector('.color-chip');
    const name = row.querySelector('.color-name');
    const remove = row.querySelector('.remove');

    hex.value = color.hex;
    name.value = color.name;
    setName(hex, `Color ${n}`);
    name.setAttribute('aria-label', `Color ${n} name`);
    setName(remove, `Delete color ${n}`);
    hex.dataset.key = `color-${color.id}-chip`;
    name.dataset.key = `color-${color.id}-name`;
    remove.dataset.key = `color-${color.id}-delete`;

    hex.addEventListener('input', () => {
      color.hex = hex.value;
      save();
      renderStripes();
      renderCloth();
    });
    name.addEventListener('input', () => {
      color.name = name.value;
      save();
      renderStripes();
    });

    remove.disabled = state.colors.length <= 1;
    remove.addEventListener('click', () => {
      const inUse = [...state.warp, ...state.weft].some((s) => s.colorId === color.id);
      if (inUse && !confirm(`"${colorLabel(color)}" is used in your warp or weft. Remove it and those stripes?`)) return;
      // Focus goes to the delete button that takes this one's place (or the
      // one above, if this was last). If that's disabled because only one
      // color is left, fall back to that color's name.
      const neighbor = state.colors[i + 1] || state.colors[i - 1];
      state.colors = state.colors.filter((c) => c.id !== color.id);
      state.warp = state.warp.filter((s) => s.colorId !== color.id);
      state.weft = state.weft.filter((s) => s.colorId !== color.id);
      update(`color-${neighbor.id}-delete`, `color-${neighbor.id}-name`, 'add-color');
    });

    list.appendChild(row);
  });
}

$('#add-color').addEventListener('click', () => {
  const hue = Math.floor(Math.random() * 360);
  const color = { id: newId(), name: `Color ${state.colors.length + 1}`, hex: hslToHex(hue, 45, 50) };
  state.colors.push(color);
  // Move to the new color's name, selected so typing replaces the placeholder.
  update(`color-${color.id}-name`);
  $(`[data-key="color-${color.id}-name"]`)?.select();
});

function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

// ---------- stripe editors ----------

// `kind` is 'warp' or 'weft'; it goes into every control's name and focus key.
function renderStripeList(listEl, stripes, kind) {
  const tpl = $('#stripe-row');
  const Kind = kind[0].toUpperCase() + kind.slice(1);
  listEl.replaceChildren();

  stripes.forEach((stripe, index) => {
    const n = index + 1;
    const key = (part) => `${kind}-${index}-${part}`;
    const row = tpl.content.firstElementChild.cloneNode(true);
    const swatches = row.querySelector('.swatches');
    const count = row.querySelector('.count');
    const up = row.querySelector('.up');
    const down = row.querySelector('.down');
    const remove = row.querySelector('.remove');

    swatches.setAttribute('aria-label', `${Kind} stripe ${n} color`);

    // Radio group: one Tab stop per stripe (the selected color); arrow keys
    // pick the previous / next color, like native radio buttons.
    const pick = (colorIndex) => {
      const total = state.colors.length;
      const color = state.colors[((colorIndex % total) + total) % total];
      stripe.colorId = color.id;
      update(key(`swatch-${color.id}`));
    };
    state.colors.forEach((color, colorIndex) => {
      const checked = color.id === stripe.colorId;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = color.hex;
      b.dataset.key = key(`swatch-${color.id}`);
      b.tabIndex = checked ? 0 : -1;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(checked));
      // Unique per stripe, color first so it's what you hear when arrowing.
      b.setAttribute('aria-label', `${colorLabel(color)}, ${kind} stripe ${n}`);
      b.title = colorLabel(color);
      b.addEventListener('click', () => pick(colorIndex));
      b.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        pick(colorIndex + step);
      });
      swatches.appendChild(b);
    });

    count.value = stripe.count;
    count.dataset.key = key('count');
    count.setAttribute('aria-label', `${Kind} stripe ${n} threads`);
    count.addEventListener('input', () => {
      stripe.count = clampInt(count.value, 1, 500, stripe.count);
      save();
      renderSummary();
      renderCloth();
    });
    // Once you leave the field, show the value actually being used (e.g. 0 → 1).
    count.addEventListener('change', () => { count.value = stripe.count; });

    up.dataset.key = key('up');
    down.dataset.key = key('down');
    remove.dataset.key = key('delete');
    setName(up, `Move ${kind} stripe ${n} up`);
    setName(down, `Move ${kind} stripe ${n} down`);
    setName(remove, `Delete ${kind} stripe ${n}`);
    up.disabled = index === 0;
    down.disabled = index === stripes.length - 1;

    // After a move, keep focus on the same arrow of the moved stripe so you can
    // keep nudging it; at the end of the list, switch to the other arrow.
    const move = (to, button, other) => {
      [stripes[to], stripes[index]] = [stripes[index], stripes[to]];
      pendingMove = { stripes, from: index, to };
      update(`${kind}-${to}-${button}`, `${kind}-${to}-${other}`);
    };
    up.addEventListener('click', () => move(index - 1, 'up', 'down'));
    down.addEventListener('click', () => move(index + 1, 'down', 'up'));

    // After deleting, focus the delete button that took this one's place (or
    // the one above if this was last), or the add button if the list is empty.
    remove.addEventListener('click', () => {
      stripes.splice(index, 1);
      update(`${kind}-${index}-delete`, `${kind}-${index - 1}-delete`, `add-${kind}`);
    });

    listEl.appendChild(row);
  });

  if (pendingMove && pendingMove.stripes === stripes) {
    animateMove(listEl, pendingMove);
    pendingMove = null;
  }
}

// After a stripe moves up or down, slide the two swapped rows into their new
// places and flash the moved one, so it's obvious what changed.
let pendingMove = null;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function animateMove(listEl, { from, to }) {
  const rows = listEl.children;
  const moved = rows[to];
  const other = rows[from];
  if (!moved || !other) return;

  moved.classList.add('just-moved');
  setTimeout(() => moved.classList.remove('just-moved'), 1200);

  if (reduceMotion.matches || !moved.animate) return;
  const dy = other.offsetTop - moved.offsetTop;
  const ease = { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
  moved.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], ease);
  other.animate([{ transform: `translateY(${-dy}px)` }, { transform: 'none' }], ease);
}

// Adds a stripe and moves focus to its color choice, the first control in the row.
function addStripe(stripes, kind) {
  const last = stripes[stripes.length - 1];
  // Default to a different color than the previous stripe, so the new one stands out.
  const lastIdx = last ? state.colors.findIndex((c) => c.id === last.colorId) : -1;
  const color = state.colors[(lastIdx + 1) % state.colors.length];
  stripes.push({ colorId: color.id, count: last ? last.count : 4 });
  update(`${kind}-${stripes.length - 1}-swatch-${color.id}`);
}

$('#add-warp').addEventListener('click', () => addStripe(state.warp, 'warp'));
$('#add-weft').addEventListener('click', () => addStripe(state.weft, 'weft'));

$('#warp-repeats').addEventListener('input', (e) => {
  state.warpRepeats = clampInt(e.target.value, 1, 20, state.warpRepeats);
  $('#warp-repeats-label').textContent = state.warpRepeats;
  save();
  renderSummary();
  renderCloth();
});

$('#weft-same').addEventListener('change', (e) => {
  state.weftSame = e.target.checked;
  update();
});

$('#picks').addEventListener('input', (e) => {
  state.picks = clampInt(e.target.value, 2, 1000, state.picks);
  save();
  renderCloth();
});
$('#picks').addEventListener('change', (e) => { e.target.value = state.picks; });

$('#zoom').addEventListener('input', (e) => {
  state.zoom = clampInt(e.target.value, 3, 30, state.zoom);
  setZoomText();
  save();
  renderCloth();
});

$('#show-counts').addEventListener('change', (e) => {
  state.showCounts = e.target.checked;
  save();
  renderCloth();
});

// A bare "8" means nothing when read aloud; say what the number is.
function setZoomText() {
  $('#zoom').setAttribute('aria-valuetext', `${state.zoom} pixels per thread`);
}

function renderStripes() {
  renderStripeList($('#warp-stripes'), state.warp, 'warp');
  renderStripeList($('#weft-stripes'), state.weft, 'weft');
}

function renderSummary() {
  const perRepeat = state.warp.reduce((n, s) => n + s.count, 0);
  const total = perRepeat * state.warpRepeats;
  const slots = Math.ceil(total / 2);
  const holes = Math.floor(total / 2);
  $('#warp-summary').textContent = total
    ? `${total} warp ends (${perRepeat} per repeat) — ${slots} in slots, ${holes} in holes.`
    : 'No warp yet.';
}

// ---------- cloth preview ----------

// Small overlay tiles that give each visible thread a rounded, yarn-like shading.
const shadeCache = new Map();

function shadeTile(size, vertical) {
  const key = `${size}-${vertical}`;
  if (shadeCache.has(key)) return shadeCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = vertical ? g.createLinearGradient(0, 0, size, 0) : g.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(0,0,0,0.35)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // Darken the ends where the thread dives under the crossing thread.
  const end = vertical ? g.createLinearGradient(0, 0, 0, size) : g.createLinearGradient(0, 0, size, 0);
  end.addColorStop(0, 'rgba(0,0,0,0.25)');
  end.addColorStop(0.2, 'rgba(0,0,0,0)');
  end.addColorStop(0.8, 'rgba(0,0,0,0)');
  end.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = end;
  g.fillRect(0, 0, size, size);
  shadeCache.set(key, c);
  return c;
}

// Browsers refuse to draw on canvases past a certain size and just show nothing.
// Stay under the strictest common limits (iOS Safari: ~16.7M pixels in total).
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = 16777216;
const BAR = 16;   // thickness of the warp / weft color bars
const GAP = 24;   // space between the bars and the cloth

// Thread-count labels: two staggered rows above the warp bar and two columns
// right of the weft bar, so narrow neighbouring stripes don't overlap.
const LABEL_FONT = '600 11px "DM Sans", Helvetica, Arial, sans-serif';
const LABEL_ROW = 14;                     // height of one row of warp labels
const LABEL_TOP = LABEL_ROW * 2 + 4;      // space above the warp bar
const LABEL_COL = 28;                     // width of one column of weft labels
const LABEL_RIGHT = 6 + LABEL_COL * 2;    // space right of the weft bar

// Pick the largest thread size (up to the zoom setting) and pixel density that
// fit within the limits. Returns null if even 1px threads won't fit.
function fitCanvas(ends, picks, zoom, dpr, extraW = 0, extraH = 0) {
  const fits = (cell, scale) => {
    const w = (ends * cell + GAP + BAR + extraW) * scale;
    const h = (picks * cell + GAP + BAR + extraH) * scale;
    return w <= MAX_CANVAS_SIDE && h <= MAX_CANVAS_SIDE && w * h <= MAX_CANVAS_AREA;
  };
  // Prefer giving up retina sharpness before shrinking the threads.
  for (const scale of dpr > 1 ? [dpr, 1] : [1]) {
    if (fits(zoom, scale)) return { cell: zoom, scale };
  }
  for (let cell = zoom - 1; cell >= 1; cell--) {
    if (fits(cell, 1)) return { cell, scale: 1 };
  }
  return null;
}

// The fit note and empty message are live regions (role="status"), so screen
// readers announce them. Only touch the text when it changes, so re-rendering
// on every keystroke doesn't repeat the announcement.
function setStatus(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function showClothMessage(text) {
  $('#cloth').hidden = true;
  setStatus($('#fit-note'), '');
  setStatus($('#empty'), text);
}

// Write each stripe's thread count next to the color bars. Labels go in the
// first of two rows (warp) or columns (weft) where they don't overlap the
// previous label. If neither has room the label is skipped, since overlapping
// numbers can't be read anyway. Returns how many were skipped.
function drawCountLabels(ctx, warpSegments, weftSegments, { cell, labelTop, barX, clothTop, picks }) {
  ctx.save();
  ctx.font = LABEL_FONT;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  let skipped = 0;

  ctx.textAlign = 'center';
  const rowY = [labelTop - 4 - LABEL_ROW / 2, labelTop - 4 - LABEL_ROW * 1.5];
  const rowRight = [-Infinity, -Infinity];
  for (const seg of warpSegments) {
    const text = String(seg.count);
    const half = ctx.measureText(text).width / 2;
    const cx = (seg.start + seg.shown / 2) * cell;
    const row = rowRight.findIndex((right) => cx - half >= right + 3);
    if (row === -1) { skipped++; continue; }
    ctx.fillText(text, cx, rowY[row]);
    rowRight[row] = cx + half;
  }

  ctx.textAlign = 'left';
  const colX = [barX, barX + LABEL_COL];
  const colTop = [Infinity, Infinity];   // labels are placed bottom (pick 1) to top
  const half = 6;
  for (const seg of weftSegments) {
    const text = String(seg.count);
    const cy = clothTop + (picks - seg.start - seg.shown / 2) * cell;
    const col = colTop.findIndex((top) => cy + half <= top - 2);
    if (col === -1) { skipped++; continue; }
    ctx.fillText(text, colX[col], cy);
    colTop[col] = cy - half;
  }
  ctx.restore();
  return skipped;
}

function renderCloth() {
  const canvas = $('#cloth');
  const warp = expand(state.warp, state.warpRepeats);
  const weftStripes = state.weftSame ? state.warp : state.weft;
  const weftOne = expand(weftStripes);

  if (!warp.length || !weftOne.length) {
    showClothMessage('Add at least one warp stripe and one weft stripe to see a preview.');
    return;
  }

  const labelTop = state.showCounts ? LABEL_TOP : 0;
  const labelRight = state.showCounts ? LABEL_RIGHT : 0;
  const fit = fitCanvas(warp.length, state.picks, state.zoom, window.devicePixelRatio || 1, labelRight, labelTop);
  if (!fit) {
    showClothMessage(`This design is too large to preview (${warp.length} warp ends × ${state.picks} picks). Try fewer repeats, threads or picks.`);
    return;
  }
  canvas.hidden = false;
  setStatus($('#empty'), '');
  canvas.setAttribute('aria-label', `Woven cloth preview, ${warp.length} warp ends by ${state.picks} picks`);

  const weft = [];
  for (let i = 0; i < state.picks; i++) weft.push(weftOne[i % weftOne.length]);

  const cell = fit.cell;
  const dpr = fit.scale;
  const clothW = warp.length * cell;
  const clothH = weft.length * cell;
  const bar = BAR;
  const gap = GAP;
  const w = clothW + gap + bar + labelRight;
  const h = labelTop + bar + gap + clothH;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const warpSegments = stripeSegments(state.warp, state.warpRepeats, warp.length);
  const weftSegments = stripeSegments(weftStripes, 0, weft.length);
  const breakGap = Math.min(2, cell / 3);
  const clothTop = labelTop + bar + gap;

  // Warp color bar across the top, with a thin gap between stripes.
  const warpBreaks = new Set(warpSegments.map((s) => s.start).filter((i) => i > 0));
  for (let e = 0; e < warp.length; e++) {
    ctx.fillStyle = warp[e];
    const x = e * cell;
    const inset = warpBreaks.has(e) ? breakGap : 0;
    ctx.fillRect(x + inset, labelTop, cell - inset, bar);
  }

  // Weft color bar down the right side (pick 1 at the bottom).
  const weftBreaks = new Set(weftSegments.map((s) => s.start).filter((i) => i > 0));
  const barX = clothW + gap;
  for (let p = 0; p < weft.length; p++) {
    ctx.fillStyle = weft[p];
    const y = clothTop + (weft.length - 1 - p) * cell;
    const inset = weftBreaks.has(p) ? breakGap : 0;
    ctx.fillRect(barX, y, bar, cell - inset);
  }

  const skipped = state.showCounts ? drawCountLabels(ctx, warpSegments, weftSegments, {
    cell, labelTop, barX: barX + bar + 6, clothTop, picks: weft.length,
  }) : 0;
  const notes = [];
  if (fit.cell !== state.zoom) notes.push('Zoomed out to fit: at this size the warp is too wide to draw at your zoom setting.');
  if (skipped) notes.push(`${skipped} thread ${skipped === 1 ? 'count is' : 'counts are'} hidden because the stripes are too narrow. Zoom in to see them.`);
  setStatus($('#fit-note'), notes.join(' '));

  // Shift the origin so the cloth drawing below starts under the warp bar.
  ctx.translate(0, clothTop);

  const tileSize = Math.max(2, Math.round(cell * dpr));
  const vTile = shadeTile(tileSize, true);
  const hTile = shadeTile(tileSize, false);
  const shaded = cell >= 5;

  for (let p = 0; p < weft.length; p++) {
    // Pick 1 sits at the bottom, like cloth building up on the loom.
    const y = (weft.length - 1 - p) * cell;
    for (let e = 0; e < warp.length; e++) {
      const warpUp = (e + p) % 2 === 0;
      ctx.fillStyle = warpUp ? warp[e] : weft[p];
      const x = e * cell;
      ctx.fillRect(x, y, cell, cell);
      if (shaded) ctx.drawImage(warpUp ? vTile : hTile, x, y, cell, cell);
    }
  }
}

// ---------- save / load ----------

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#download-image').addEventListener('click', () => {
  const canvas = $('#cloth');
  if (canvas.hidden) {
    alert('Add at least one warp stripe and one weft stripe first.');
    return;
  }
  // Put the preview on a white background with a margin, so the image doesn't
  // look odd in viewers that show transparency as black or a checkerboard.
  const pad = 24 * (canvas.width / parseFloat(canvas.style.width));
  const out = document.createElement('canvas');
  out.width = canvas.width + pad * 2;
  out.height = canvas.height + pad * 2;
  const g = out.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(canvas, pad, pad);
  out.toBlob((blob) => blob && downloadBlob(blob, 'rigid-heddle-pattern.png'), 'image/png');
});

$('#save-json').addEventListener('click', () => {
  const json = JSON.stringify(state, null, 2);
  downloadBlob(new Blob([json], { type: 'application/json' }), 'rigid-heddle-pattern.json');
});

$('#load-json').addEventListener('click', () => $('#load-json-file').click());

$('#load-json-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // so choosing the same file again still fires "change"
  if (!file) return;
  try {
    state = normalize(JSON.parse(await file.text()));
    update();
  } catch (err) {
    alert(`Couldn't load that file. ${err instanceof SyntaxError ? 'It is not valid JSON.' : err.message}`);
  }
});

$('#reset').addEventListener('click', () => {
  if (!confirm('Reset to the default design? Your current colors, warp and weft will be replaced.')) return;
  state = structuredClone(DEFAULT_STATE);
  update();
});

// ---------- boot ----------

function renderAll() {
  $('#warp-repeats').value = state.warpRepeats;
  $('#warp-repeats-label').textContent = state.warpRepeats;
  $('#weft-same').checked = state.weftSame;
  $('#weft-editor').hidden = state.weftSame;
  $('#picks').value = state.picks;
  $('#zoom').value = state.zoom;
  $('#show-counts').checked = state.showCounts;
  setZoomText();
  renderPalette();
  renderStripes();
  renderSummary();
  renderCloth();
}

renderAll();
// Canvas text can't use DM Sans until it has loaded; redraw once it has.
document.fonts?.ready.then(() => renderCloth());
