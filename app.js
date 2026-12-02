// Rigid Heddle Visualizer
// On a rigid heddle, threads alternate slot / hole: ends 0, 2, 4… (counting
// from the left, from 0) are in slots and ends 1, 3, 5… are in holes. Raising
// the heddle lifts the hole threads; lowering it lifts the slot threads. A
// pick-up stick sits behind the heddle under some of the slot threads, so it
// can lift those too. Each pick is woven in one shed (see SHEDS); wherever a
// warp end is lifted the warp shows, otherwise the weft shows.

const STORAGE_KEY = 'rhv-design-v1';

// The sheds you can make with a rigid heddle and one pick-up stick. (Heddle
// down with the stick isn't one: the stick has to be pushed back for that.)
const SHEDS = {
  up: 'Heddle up',
  down: 'Heddle down',
  upStick: 'Up + stick',        // stick flat, slid forward to the heddle
  stick: 'Neutral + stick',     // heddle in neutral, stick turned on edge
};

// Without a pick-up stick the cloth is plain weave: down, up, down, up…
const PLAIN_WEAVE = ['down', 'up'];

const LIFT_PRESETS = {
  'warp-floats': ['up', 'down', 'upStick', 'down'],
  'weft-floats': ['up', 'down', 'stick', 'down'],
  'plain': PLAIN_WEAVE,
};

const MAX_LIFT_STEPS = 48;
const MAX_GROUP_REPEATS = 100;
const MIN_ZOOM = 1;
const MAX_ZOOM = 30;
const FLOAT_WARNING = 5;   // floats longer than this many threads tend to snag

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
  highlightFloats: false,
  pickup: {
    enabled: false,
    // The stick goes under `up` slot threads, then skips `skip`, repeating,
    // starting at slot thread number `start` (1-based).
    stick: { up: 1, skip: 1, start: 1 },
    sequence: [...LIFT_PRESETS['warp-floats']],
  },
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
  // The warp can also hold repeat groups (one level deep).
  const items = (list) => (Array.isArray(list) ? list : [])
    .map((s) => (isGroup(s)
      ? { repeats: clampInt(s.repeats, 1, MAX_GROUP_REPEATS, 2), stripes: stripes(s.stripes) }
      : s))
    .filter((s) => s && (isGroup(s) || ids.has(s.colorId)))
    .map((s) => (isGroup(s) ? s : { colorId: s.colorId, count: clampInt(s.count, 1, 500, 1) }));

  return {
    colors,
    warp: items(data.warp),
    warpRepeats: clampInt(data.warpRepeats, 1, 20, d.warpRepeats),
    weftSame: typeof data.weftSame === 'boolean' ? data.weftSame : d.weftSame,
    weft: stripes(data.weft),
    picks: clampInt(data.picks, 2, 1000, d.picks),
    zoom: clampInt(data.zoom, MIN_ZOOM, MAX_ZOOM, d.zoom),
    showCounts: typeof data.showCounts === 'boolean' ? data.showCounts : d.showCounts,
    highlightFloats: typeof data.highlightFloats === 'boolean' ? data.highlightFloats : d.highlightFloats,
    pickup: normalizePickup(data.pickup, d.pickup),
  };
}

// Designs saved before pick-up sticks existed have no `pickup`; they get the
// default (turned off), so they look the same as before.
function normalizePickup(p, d) {
  if (!p || typeof p !== 'object') return d;
  const s = p.stick && typeof p.stick === 'object' ? p.stick : {};
  const up = clampInt(s.up, 1, 50, d.stick.up);
  const skip = clampInt(s.skip, 1, 50, d.stick.skip);
  const sequence = (Array.isArray(p.sequence) ? p.sequence : [])
    .filter((shed) => Object.hasOwn(SHEDS, shed))
    .slice(0, MAX_LIFT_STEPS);
  return {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : d.enabled,
    stick: { up, skip, start: clampInt(s.start, 1, up + skip, d.stick.start) },
    sequence: sequence.length ? sequence : d.sequence,
  };
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  noteChange();
}

// ---------- undo / redo ----------
// History holds snapshots of the design (as JSON). View settings (zoom and the
// two preview switches) aren't part of it, so undo never just moves the zoom.
// Edits that come in quick succession, like typing a number or dragging a
// slider, are merged into one step.

const VIEW_KEYS = ['zoom', 'showCounts', 'highlightFloats'];
const MAX_HISTORY = 100;
const MERGE_MS = 600;

const edits = { past: [], future: [], current: null, base: null, timer: null };

function snapshot(from = state) {
  const design = { ...from };
  for (const k of VIEW_KEYS) delete design[k];
  return JSON.stringify(design);
}

function noteChange() {
  if (edits.current === null) return; // still booting
  if (edits.base === null) edits.base = edits.current;
  clearTimeout(edits.timer);
  edits.timer = setTimeout(commitChange, MERGE_MS);
  renderHistoryButtons();
}

function commitChange() {
  clearTimeout(edits.timer);
  edits.timer = null;
  if (edits.base === null) return;
  const now = snapshot();
  if (now !== edits.base) {
    edits.past.push(edits.base);
    if (edits.past.length > MAX_HISTORY) edits.past.shift();
    edits.future = [];
  }
  edits.current = now;
  edits.base = null;
  renderHistoryButtons();
}

// Replace the whole design (loading a file, a shared link, resetting) as one
// undoable step.
function replaceDesign(next) {
  commitChange();
  state = next;
  update();
  commitChange();
}

function restore(snap) {
  const view = Object.fromEntries(VIEW_KEYS.map((k) => [k, state[k]]));
  state = { ...normalize(JSON.parse(snap)), ...view };
  edits.current = snap;
  update();
  edits.base = null; // update() saved, but that wasn't a new edit
  clearTimeout(edits.timer);
  renderHistoryButtons();
}

function undo() {
  commitChange();
  if (!edits.past.length) return;
  edits.future.push(edits.current);
  restore(edits.past.pop());
}

function redo() {
  commitChange();
  if (!edits.future.length) return;
  edits.past.push(edits.current);
  restore(edits.future.pop());
}

function renderHistoryButtons() {
  const pending = edits.base !== null && snapshot() !== edits.base;
  $('#undo').disabled = !edits.past.length && !pending;
  $('#redo').disabled = !edits.future.length || pending;
}

// Save and re-render everything. Rebuilding the lists destroys the focused
// element, so afterwards focus goes to `focusKeys` (the first one that exists
// and is enabled), or else back to the control with the same data-key.
function update(...focusKeys) {
  const active = document.activeElement;
  const activeKey = active?.dataset?.key;
  save();
  renderAll();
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

// ---------- stripe lists ----------
// A stripe list holds stripes { colorId, count } and, in the warp, repeat
// groups { repeats, stripes: [stripe…] }. Groups don't nest.

function isGroup(item) {
  return !!item && Array.isArray(item.stripes);
}

// The stripes in thread order, with each group written out `repeats` times.
function flatten(list) {
  const out = [];
  for (const item of list) {
    if (!isGroup(item)) out.push(item);
    else for (let r = 0; r < item.repeats; r++) out.push(...item.stripes);
  }
  return out;
}

const threadCount = (list) => flatten(list).reduce((n, s) => n + s.count, 0);

// Remove every stripe of one color, including those inside groups.
function withoutColor(list, colorId) {
  return list
    .filter((item) => isGroup(item) || item.colorId !== colorId)
    .map((item) => (isGroup(item) ? { ...item, stripes: item.stripes.filter((s) => s.colorId !== colorId) } : item));
}

// Expand a stripe list into one hex color per thread.
function expand(list, repeats = 1) {
  const stripes = flatten(list);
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
function stripeSegments(list, repeats, limit) {
  const counts = flatten(list).filter((s) => colorById(s.colorId)).map((s) => s.count);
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

// ---------- weave structure ----------

const isSlot = (end) => end % 2 === 0;

// Whether the pick-up stick goes under this end. Only slot threads can be on
// the stick, counted 1, 2, 3… from the left among the slot threads.
function onStick(end, stick) {
  if (!isSlot(end)) return false;
  const slot = end / 2;
  const period = stick.up + stick.skip;
  return (((slot - (stick.start - 1)) % period) + period) % period < stick.up;
}

// Which ends a shed lifts, as one boolean per warp end.
function liftedEnds(shed, ends, stick) {
  const lifted = new Array(ends);
  for (let e = 0; e < ends; e++) {
    const hole = !isSlot(e);
    lifted[e] = shed === 'up' ? hole
      : shed === 'down' ? !hole
      : shed === 'upStick' ? hole || onStick(e, stick)
      : onStick(e, stick);   // 'stick'
  }
  return lifted;
}

// The repeating shed sequence actually used for the cloth.
function liftPlan() {
  const p = state.pickup;
  return p.enabled && p.sequence.length ? p.sequence : PLAIN_WEAVE;
}

// The longest run of warp over consecutive picks, or weft over consecutive
// ends. `warpUp[p][e]` says whether end e shows on pick p.
function longestFloat(warpUp) {
  let longest = 0;
  const picks = warpUp.length;
  const ends = picks ? warpUp[0].length : 0;
  for (let p = 0; p < picks; p++) {
    let run = 0;
    for (let e = 0; e < ends; e++) {
      run = warpUp[p][e] ? 0 : run + 1;
      longest = Math.max(longest, run);
    }
  }
  for (let e = 0; e < ends; e++) {
    let run = 0;
    for (let p = 0; p < picks; p++) {
      run = warpUp[p][e] ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
  }
  return longest;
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
      const inUse = [...state.warp.flatMap((s) => (isGroup(s) ? s.stripes : [s])), ...state.weft]
        .some((s) => s.colorId === color.id);
      if (inUse && !confirm(`"${colorLabel(color)}" is used in your warp or weft. Remove it and those stripes?`)) return;
      // Focus goes to the delete button that takes this one's place (or the
      // one above, if this was last). If that's disabled because only one
      // color is left, fall back to that color's name.
      const neighbor = state.colors[i + 1] || state.colors[i - 1];
      state.colors = state.colors.filter((c) => c.id !== color.id);
      state.warp = withoutColor(state.warp, color.id);
      state.weft = withoutColor(state.weft, color.id);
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

// `kind` is 'warp' or 'weft'. `opts` is for a list inside a repeat group:
//   prefix  – start of every control's focus key (default: kind)
//   label   – how a stripe is named for screen readers (default: "warp stripe")
//   addKey  – focus key of the list's "add" button, for after the last delete
//   onCount – called after a thread count changes
// Items that are repeat groups are drawn by renderGroup.
function renderStripeList(listEl, stripes, kind, opts = {}) {
  const tpl = $('#stripe-row');
  const prefix = opts.prefix ?? kind;
  const label = opts.label ?? `${kind} stripe`;
  const Label = label[0].toUpperCase() + label.slice(1);
  const addKey = opts.addKey ?? `add-${kind}`;
  listEl.replaceChildren();

  let groupNumber = 0;
  stripes.forEach((stripe, index) => {
    const n = index + 1;
    const key = (part) => `${prefix}-${index}-${part}`;

    let row;
    if (isGroup(stripe)) {
      row = renderGroup(stripe, index, stripes, kind, ++groupNumber);
    } else {
      row = tpl.content.firstElementChild.cloneNode(true);
      const swatches = row.querySelector('.swatches');
      const count = row.querySelector('.count');
      swatches.setAttribute('aria-label', `${Label} ${n} color`);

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
        b.setAttribute('aria-label', `${colorLabel(color)}, ${label} ${n}`);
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
      count.setAttribute('aria-label', `${Label} ${n} threads`);
      count.addEventListener('input', () => {
        stripe.count = clampInt(count.value, 1, 500, stripe.count);
        save();
        renderSummary();
        renderCloth();
        opts.onCount?.();
      });
      // Once you leave the field, show the value actually being used (e.g. 0 → 1).
      count.addEventListener('change', () => { count.value = stripe.count; });
    }

    const what = isGroup(stripe) ? `${kind} repeat group ${groupNumber}` : `${label} ${n}`;
    const up = row.querySelector('.up');
    const down = row.querySelector('.down');
    const remove = row.querySelector('.remove');
    up.dataset.key = key('up');
    down.dataset.key = key('down');
    remove.dataset.key = key('delete');
    setName(up, `Move ${what} up`);
    setName(down, `Move ${what} down`);
    setName(remove, `Delete ${what}`);
    up.disabled = index === 0;
    down.disabled = index === stripes.length - 1;

    // After a move, keep focus on the same arrow of the moved stripe so you can
    // keep nudging it; at the end of the list, switch to the other arrow.
    const move = (to, button, other) => {
      [stripes[to], stripes[index]] = [stripes[index], stripes[to]];
      pendingMove = { stripes, from: index, to };
      update(`${prefix}-${to}-${button}`, `${prefix}-${to}-${other}`);
    };
    up.addEventListener('click', () => move(index - 1, 'up', 'down'));
    down.addEventListener('click', () => move(index + 1, 'down', 'up'));

    // After deleting, focus the delete button that took this one's place (or
    // the one above if this was last), or the add button if the list is empty.
    remove.addEventListener('click', () => {
      if (isGroup(stripe) && stripe.stripes.length
        && !confirm(`Delete ${what} and the ${stripe.stripes.length === 1 ? 'stripe' : `${stripe.stripes.length} stripes`} in it?`)) return;
      stripes.splice(index, 1);
      update(`${prefix}-${index}-delete`, `${prefix}-${index - 1}-delete`, addKey);
    });

    listEl.appendChild(row);
  });

  if (pendingMove && pendingMove.stripes === stripes) {
    animateMove(listEl, pendingMove);
    pendingMove = null;
  }
}

// A repeat group: "Repeat × N" with its own stripe list inside. `list` is the
// warp list it sits in, at `index`.
function renderGroup(group, index, list, kind, number) {
  const row = $('#group-row').content.firstElementChild.cloneNode(true);
  const key = (part) => `${kind}-${index}-${part}`;
  const name = `${kind} repeat group ${number}`;
  const repeats = row.querySelector('.repeats');
  const note = row.querySelector('.group-note');
  const add = row.querySelector('.group-add');
  const ungroup = row.querySelector('.ungroup');

  row.querySelector('.stripe-group').setAttribute('aria-label', name[0].toUpperCase() + name.slice(1));
  const refresh = () => {
    const per = threadCount(group.stripes);
    note.textContent = per
      ? `${per} threads per repeat, ${per * group.repeats} in all.`
      : 'Add stripes to repeat.';
  };
  refresh();

  repeats.value = group.repeats;
  repeats.max = MAX_GROUP_REPEATS;
  repeats.dataset.key = key('repeats');
  repeats.setAttribute('aria-label', `Times to repeat ${name}`);
  repeats.addEventListener('input', () => {
    group.repeats = clampInt(repeats.value, 1, MAX_GROUP_REPEATS, group.repeats);
    save();
    refresh();
    renderSummary();
    renderCloth();
  });
  repeats.addEventListener('change', () => { repeats.value = group.repeats; });

  const inner = row.querySelector('.stripes');
  renderStripeList(inner, group.stripes, kind, {
    prefix: key('s'),
    label: `${name} stripe`,
    addKey: key('add'),
    onCount: refresh,
  });

  add.dataset.key = key('add');
  setName(add, `Add a stripe to ${name}`);
  add.addEventListener('click', () => addStripe(group.stripes, key('s')));

  // Write the group out in full in its place, so the cloth doesn't change.
  ungroup.dataset.key = key('ungroup');
  setName(ungroup, `Ungroup ${name}, writing out all ${group.repeats} repeats`);
  ungroup.addEventListener('click', () => {
    const copies = flatten([group]).map((s) => ({ ...s }));
    list.splice(index, 1, ...copies);
    update(`${kind}-${index}-count`, `add-${kind}`);
  });

  return row;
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
// `prefix` is the list's focus key prefix ('warp', 'weft', or a group's).
function addStripe(stripes, prefix) {
  const stripe = nextStripe(stripes);
  stripes.push(stripe);
  update(`${prefix}-${stripes.length - 1}-swatch-${stripe.colorId}`);
}

// A new stripe to follow the list's last one: a different color, so it stands
// out, and the same thread count.
function nextStripe(list) {
  const last = flatten(list).at(-1);
  const lastIdx = last ? state.colors.findIndex((c) => c.id === last.colorId) : -1;
  const color = state.colors[(lastIdx + 1) % state.colors.length];
  return { colorId: color.id, count: last ? last.count : 4 };
}

$('#add-warp').addEventListener('click', () => addStripe(state.warp, 'warp'));
// A new group starts with one stripe and focus on how many times to repeat it.
$('#add-warp-group').addEventListener('click', () => {
  state.warp.push({ repeats: 2, stripes: [nextStripe(state.warp)] });
  update(`warp-${state.warp.length - 1}-repeats`);
  $(`[data-key="warp-${state.warp.length - 1}-repeats"]`)?.select();
});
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
  state.zoom = clampInt(e.target.value, MIN_ZOOM, MAX_ZOOM, state.zoom);
  setZoomText();
  save();
  renderCloth();
});

$('#show-counts').addEventListener('change', (e) => {
  state.showCounts = e.target.checked;
  save();
  renderCloth();
});

$('#highlight-floats').addEventListener('change', (e) => {
  state.highlightFloats = e.target.checked;
  save();
  renderCloth();
});

// A bare "8" means nothing when read aloud; say what the number is.
function setZoomText() {
  $('#zoom').setAttribute('aria-valuetext', `${state.zoom} pixels per thread`);
}

// The width the cloth (with its weft bar) can use without scrolling sideways.
function previewWidth() {
  const inner = getComputedStyle($('.canvas-inner'));
  return $('.canvas-scroll').clientWidth - parseFloat(inner.paddingLeft) - parseFloat(inner.paddingRight);
}

// The width taken by everything right of the cloth: the gap, weft bar and labels.
const clothExtraWidth = () => GAP + BAR + (state.showCounts ? LABEL_RIGHT : 0);

// ---------- pinch to zoom ----------
// Trackpad pinches arrive as wheel events with ctrlKey set (Chrome, Firefox,
// Edge; also Ctrl + mouse wheel), or as gesture events in Safari. Over the
// cloth they change the preview's zoom instead of the whole page's, keeping
// the spot under the pointer in place.

let renderedCell = 0;      // pixels per thread in the last drawing (may be less than state.zoom)
let pinchZoom = null;      // fractional zoom while pinching; state.zoom is whole numbers
let pinchAnchor = null;    // { clientX, clientY, tx, ty }: the thread position under the pointer
let pinchFrame = 0;
let pinchLast = 0;         // when the last pinch event arrived

function clothTopOffset() {
  return (state.showCounts ? LABEL_TOP : 0) + BAR + GAP;
}

function pinchTo(zoom, clientX, clientY) {
  const canvas = $('#cloth');
  if (canvas.hidden || !renderedCell) return;
  pinchZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  // Where the pointer is on the cloth, in threads, from before this pinch step.
  const rect = canvas.getBoundingClientRect();
  pinchAnchor = {
    clientX, clientY,
    tx: (clientX - rect.left) / renderedCell,
    ty: (clientY - rect.top - clothTopOffset()) / renderedCell,
  };
  // Redraw at most once per frame; pinches fire many events.
  if (!pinchFrame) pinchFrame = requestAnimationFrame(applyPinch);
}

function applyPinch() {
  pinchFrame = 0;
  const next = Math.round(pinchZoom);
  if (next === state.zoom) return;
  state.zoom = next;
  $('#zoom').value = next;
  setZoomText();
  save();
  renderCloth();
  // Scroll so the same thread is back under the pointer (unless there's no
  // cloth to show, e.g. it got too large to draw).
  if ($('#cloth').hidden) return;
  const { clientX, clientY, tx, ty } = pinchAnchor;
  const rect = $('#cloth').getBoundingClientRect();
  const scroller = $('.canvas-scroll');
  scroller.scrollLeft += rect.left + tx * renderedCell - clientX;
  scroller.scrollTop += rect.top + clothTopOffset() + ty * renderedCell - clientY;
}

$('.canvas-scroll').addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;   // plain scrolling still scrolls
  e.preventDefault();        // don't zoom the whole page
  // A new pinch (after a pause) starts from the current zoom; within a pinch,
  // keep the fractional zoom so many small steps add up.
  if (e.timeStamp - pinchLast > 300 || pinchZoom === null) pinchZoom = state.zoom;
  pinchLast = e.timeStamp;
  // Firefox mouse wheels count in lines (deltaMode 1) or pages (2), not pixels.
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  const delta = Math.max(-30, Math.min(30, px));
  pinchTo(pinchZoom * Math.exp(-delta * 0.01), e.clientX, e.clientY);
}, { passive: false });

$('#zoom').addEventListener('input', () => { pinchZoom = null; });

// Safari: gesturechange's `scale` is relative to where the pinch started.
let gestureStart = null;
$('.canvas-scroll').addEventListener('gesturestart', (e) => {
  e.preventDefault();
  gestureStart = state.zoom;
});
$('.canvas-scroll').addEventListener('gesturechange', (e) => {
  e.preventDefault();
  if (gestureStart !== null) pinchTo(gestureStart * e.scale, e.clientX, e.clientY);
});
$('.canvas-scroll').addEventListener('gestureend', (e) => {
  e.preventDefault();
  gestureStart = null;
});

// The "wider than the preview" note depends on the preview's size, so redraw
// (once things settle) when it changes.
let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderCloth, 200);
}).observe($('.canvas-scroll'));

// When the top-right switches wrap onto a second row, push the cloth down so
// they don't cover it (see .canvas-inner in style.css).
new ResizeObserver(() => {
  const pills = $('.top-pills');
  $('.canvas-area').style.setProperty('--pills-bottom', `${pills.offsetTop + pills.offsetHeight}px`);
}).observe($('.top-pills'));

// Zoom so the whole width of the cloth fits in the preview.
$('#zoom-fit').addEventListener('click', () => {
  const ends = expand(state.warp, state.warpRepeats).length;
  if (!ends) return;
  const cell = Math.floor((previewWidth() - clothExtraWidth()) / ends);
  state.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cell));
  $('#zoom').value = state.zoom;
  setZoomText();
  save();
  renderCloth();
});

function renderStripes() {
  renderStripeList($('#warp-stripes'), state.warp, 'warp');
  renderStripeList($('#weft-stripes'), state.weft, 'weft');
}

function renderSummary() {
  const perRepeat = threadCount(state.warp);
  const total = perRepeat * state.warpRepeats;
  const slots = Math.ceil(total / 2);
  const holes = Math.floor(total / 2);
  $('#warp-summary').textContent = total
    ? `${total} warp ends (${perRepeat} per repeat) — ${slots} in slots, ${holes} in holes.`
    : 'No warp yet.';
  renderStickSummary();   // the number of slot threads changes with the warp
}

// ---------- pick-up stick ----------

function renderPickup() {
  const p = state.pickup;
  $('#pickup-enabled').checked = p.enabled;
  $('#pickup-editor').hidden = !p.enabled;
  $('#stick-up').value = p.stick.up;
  $('#stick-skip').value = p.stick.skip;
  $('#stick-start').value = p.stick.start;
  $('#stick-start').max = p.stick.up + p.stick.skip;
  $('#add-lift').disabled = p.sequence.length >= MAX_LIFT_STEPS;
  renderStickSummary();
  renderLiftPlan();
}

function renderStickSummary() {
  const ends = threadCount(state.warp) * state.warpRepeats;
  let slots = 0;
  let picked = 0;
  for (let e = 0; e < ends; e += 2) {
    slots++;
    if (onStick(e, state.pickup.stick)) picked++;
  }
  $('#stick-summary').textContent = slots
    ? `The stick goes under ${picked} of the ${slots} slot threads.`
    : '';
}

function renderLiftPlan() {
  const listEl = $('#lift-plan');
  const tpl = $('#lift-row');
  const sequence = state.pickup.sequence;
  listEl.replaceChildren();

  sequence.forEach((shed, index) => {
    const n = index + 1;
    const key = (part) => `lift-${index}-${part}`;
    const row = tpl.content.firstElementChild.cloneNode(true);
    const select = row.querySelector('.shed');
    const up = row.querySelector('.up');
    const down = row.querySelector('.down');
    const remove = row.querySelector('.remove');

    row.querySelector('.pick-num').textContent = n;
    for (const [value, label] of Object.entries(SHEDS)) {
      select.add(new Option(label, value, false, value === shed));
    }
    select.dataset.key = key('shed');
    select.setAttribute('aria-label', `Pick ${n} shed`);
    select.addEventListener('change', () => {
      sequence[index] = select.value;
      save();
      renderCloth();
    });

    up.dataset.key = key('up');
    down.dataset.key = key('down');
    remove.dataset.key = key('delete');
    setName(up, `Move pick ${n} up`);
    setName(down, `Move pick ${n} down`);
    setName(remove, `Delete pick ${n}`);
    up.disabled = index === 0;
    down.disabled = index === sequence.length - 1;
    remove.disabled = sequence.length <= 1;

    const move = (to, button, other) => {
      [sequence[to], sequence[index]] = [sequence[index], sequence[to]];
      pendingMove = { stripes: sequence, from: index, to };
      update(`lift-${to}-${button}`, `lift-${to}-${other}`);
    };
    up.addEventListener('click', () => move(index - 1, 'up', 'down'));
    down.addEventListener('click', () => move(index + 1, 'down', 'up'));

    remove.addEventListener('click', () => {
      sequence.splice(index, 1);
      update(`lift-${index}-delete`, `lift-${index - 1}-delete`, 'add-lift');
    });

    listEl.appendChild(row);
  });

  if (pendingMove && pendingMove.stripes === sequence) {
    animateMove(listEl, pendingMove);
    pendingMove = null;
  }
}

$('#pickup-enabled').addEventListener('change', (e) => {
  state.pickup.enabled = e.target.checked;
  update();
});

// Typing in the stick fields redraws without rebuilding the panel, so focus stays put.
for (const field of ['up', 'skip', 'start']) {
  const input = $(`#stick-${field}`);
  input.addEventListener('input', () => {
    const stick = state.pickup.stick;
    stick[field] = clampInt(input.value, 1, field === 'start' ? stick.up + stick.skip : 50, stick[field]);
    stick.start = Math.min(stick.start, stick.up + stick.skip);
    $('#stick-start').max = stick.up + stick.skip;
    save();
    renderStickSummary();
    renderCloth();
  });
  input.addEventListener('change', () => {
    $('#stick-up').value = state.pickup.stick.up;
    $('#stick-skip').value = state.pickup.stick.skip;
    $('#stick-start').value = state.pickup.stick.start;
  });
}

// A new pick defaults to the opposite heddle position from the last one.
$('#add-lift').addEventListener('click', () => {
  const sequence = state.pickup.sequence;
  const last = sequence[sequence.length - 1];
  sequence.push(last === 'down' ? 'up' : 'down');
  update(`lift-${sequence.length - 1}-shed`);
});

for (const button of document.querySelectorAll('[data-preset]')) {
  button.addEventListener('click', () => {
    state.pickup.sequence = [...LIFT_PRESETS[button.dataset.preset]];
    update();
  });
}

// ---------- cloth preview ----------

// Small overlay tiles that give each visible thread a rounded, yarn-like shading.
const shadeCache = new Map();

// `vertical` is a warp thread, otherwise weft. `caps` says which ends of the
// cell are darkened where the thread dives under a crossing thread: 'both',
// 'start' (top / left), 'end' (bottom / right) or 'none'. A float spans several
// cells, and only its first and last are capped, so it reads as one strand.
function shadeTile(size, vertical, caps = 'both') {
  const key = `${size}-${vertical}-${caps}`;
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
  if (caps !== 'none') {
    const start = caps === 'both' || caps === 'start' ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0)';
    const finish = caps === 'both' || caps === 'end' ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0)';
    const end = vertical ? g.createLinearGradient(0, 0, 0, size) : g.createLinearGradient(0, 0, size, 0);
    end.addColorStop(0, start);
    end.addColorStop(0.2, 'rgba(0,0,0,0)');
    end.addColorStop(0.8, 'rgba(0,0,0,0)');
    end.addColorStop(1, finish);
    g.fillStyle = end;
    g.fillRect(0, 0, size, size);
  }
  shadeCache.set(key, c);
  return c;
}

const capsFor = (atStart, atEnd) => (atStart && atEnd ? 'both' : atStart ? 'start' : atEnd ? 'end' : 'none');

// Browsers refuse to draw on canvases past a certain size and just show nothing.
// Stay under the strictest common limits (iOS Safari: ~16.7M pixels in total).
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = 16777216;
const BAR = 16;   // thickness of the warp / weft color bars
const GAP = 24;   // space between the bars and the cloth

// Thread-count labels: one row above the warp bar, one column right of the
// weft bar. A stripe only gets a label if the number fits within the stripe.
const LABEL_FONT = '600 11px "DM Sans", Helvetica, Arial, sans-serif';
const LABEL_TOP = 18;        // space above the warp bar
const LABEL_RIGHT = 6 + 24;  // space right of the weft bar
const LABEL_HEIGHT = 12;     // a weft stripe must be at least this tall to be labelled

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

// Write each stripe's thread count next to the color bars, centred on the
// stripe. Stripes too narrow (warp) or too short (weft) for their number are
// left unlabelled rather than crowding their neighbours. Returns how many.
function drawCountLabels(ctx, warpSegments, weftSegments, { cell, labelTop, barX, clothTop, picks }) {
  ctx.save();
  ctx.font = LABEL_FONT;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  let skipped = 0;

  ctx.textAlign = 'center';
  for (const seg of warpSegments) {
    const text = String(seg.count);
    if (seg.shown * cell < ctx.measureText(text).width + 4) { skipped++; continue; }
    ctx.fillText(text, (seg.start + seg.shown / 2) * cell, labelTop - 4 - 6);
  }

  ctx.textAlign = 'left';
  for (const seg of weftSegments) {
    if (seg.shown * cell < LABEL_HEIGHT) { skipped++; continue; }
    ctx.fillText(String(seg.count), barX, clothTop + (picks - seg.start - seg.shown / 2) * cell);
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
  const plan = liftPlan();
  const weave = state.pickup.enabled ? 'pick-up' : 'plain weave';
  canvas.setAttribute('aria-label', `Woven cloth preview, ${weave}, ${warp.length} warp ends by ${state.picks} picks`);

  const weft = [];
  for (let i = 0; i < state.picks; i++) weft.push(weftOne[i % weftOne.length]);

  // Which ends show on each pick: work out each shed once, then repeat the plan.
  const sheds = new Map(plan.map((shed) => [shed, liftedEnds(shed, warp.length, state.pickup.stick)]));
  const warpUp = weft.map((_, p) => sheds.get(plan[p % plan.length]));

  const cell = fit.cell;
  renderedCell = cell;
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
  // Changes at the right-hand side are easy to miss if it's scrolled out of view.
  else if (warp.length * cell + clothExtraWidth() > previewWidth() + 1) {
    notes.push('The cloth is wider than the preview: scroll sideways to see the rest, or press Fit width.');
  }
  if (skipped) notes.push(`${skipped} thread ${skipped === 1 ? 'count is' : 'counts are'} hidden because the stripes are too narrow. Zoom in to see them.`);
  const float = state.pickup.enabled ? longestFloat(warpUp) : 0;
  if (float > FLOAT_WARNING) notes.push(`The longest float crosses ${float} threads. Floats longer than about ${FLOAT_WARNING} can snag.`);
  setStatus($('#fit-note'), notes.join(' '));

  // Shift the origin so the cloth drawing below starts under the warp bar.
  ctx.translate(0, clothTop);

  const tileSize = Math.max(2, Math.round(cell * dpr));
  const shaded = cell >= 5;
  const highlight = state.pickup.enabled && state.highlightFloats;
  const picks = weft.length;
  const ends = warp.length;
  // Whether the warp shows at (pick, end); off the edge of the cloth counts as
  // "different", so threads are capped at the edges.
  const at = (p, e) => (p < 0 || p >= picks || e < 0 || e >= ends ? null : warpUp[p][e]);

  for (let p = 0; p < picks; p++) {
    // Pick 1 sits at the bottom, like cloth building up on the loom.
    const y = (picks - 1 - p) * cell;
    for (let e = 0; e < ends; e++) {
      const up = warpUp[p][e];
      ctx.fillStyle = up ? warp[e] : weft[p];
      const x = e * cell;
      ctx.fillRect(x, y, cell, cell);

      // A warp thread continues into the picks above and below while it stays
      // up; a weft thread continues left and right while it stays on top.
      const before = up ? at(p + 1, e) === true : at(p, e - 1) === false;   // above / left
      const after = up ? at(p - 1, e) === true : at(p, e + 1) === false;    // below / right
      if (shaded) ctx.drawImage(shadeTile(tileSize, up, capsFor(!before, !after)), x, y, cell, cell);

      // Fade every crossing that isn't part of a float, towards the preview's
      // gray background (not white, or white floats would vanish into it).
      if (highlight && !before && !after) {
        ctx.fillStyle = 'rgba(160,160,160,0.75)';
        ctx.fillRect(x, y, cell, cell);
      }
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
    replaceDesign(normalize(JSON.parse(await file.text())));
  } catch (err) {
    alert(`Couldn't load that file. ${err instanceof SyntaxError ? 'It is not valid JSON.' : err.message}`);
  }
});

$('#reset').addEventListener('click', () => {
  if (!confirm('Reset to the default design? Your current colors, warp and weft will be replaced. (You can undo this.)')) return;
  replaceDesign(structuredClone(DEFAULT_STATE));
});

// ---------- share by link ----------
// The design goes in the URL hash (never sent to a server), compressed when
// the browser can: #design=z.<base64url deflate> or #design=j.<base64url JSON>.

function toBase64Url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

async function encodeDesign(design) {
  const bytes = new TextEncoder().encode(JSON.stringify(design));
  if (typeof CompressionStream === 'function') {
    return 'z.' + toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')));
  }
  return 'j.' + toBase64Url(bytes);
}

async function decodeDesign(code) {
  const [kind, data] = [code.slice(0, 2), code.slice(2)];
  let bytes = fromBase64Url(data);
  if (kind === 'z.') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (kind !== 'j.') throw new Error('Unknown link format.');
  return normalize(JSON.parse(new TextDecoder().decode(bytes)));
}

async function shareUrl() {
  const url = new URL(location.href);
  url.hash = 'design=' + await encodeDesign(state);
  return url.href;
}

// Safari only lets a page write to the clipboard right after a click, and
// building the link is async. A ClipboardItem can take a promise of its
// contents, so the write starts during the click and the link fills in after.
async function copyText(textPromise) {
  if (window.ClipboardItem && navigator.clipboard?.write) {
    try {
      const blob = textPromise.then((text) => new Blob([text], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return;
    } catch (e) { /* fall through to writeText */ }
  }
  await navigator.clipboard.writeText(await textPromise);
}

let shareLabelTimer = null;

$('#share-link').addEventListener('click', async () => {
  const button = $('#share-link');
  const link = shareUrl();
  try {
    await copyText(link);
  } catch (e) {
    prompt('Copy this link to share your design:', await link);
    return;
  }
  button.textContent = 'Link copied!';
  $('#share-status').textContent = 'Share link copied to the clipboard.';
  clearTimeout(shareLabelTimer);
  shareLabelTimer = setTimeout(() => {
    button.textContent = 'Copy Share Link';
    $('#share-status').textContent = '';
  }, 2000);
});

// Open a shared design from the hash. The hash is cleared first so reloading
// doesn't load it again over later edits. Undo history only lasts while the
// tab is open, so if the shared design would replace a design of the user's
// own (not the default), ask first.
async function loadFromHash() {
  const match = location.hash.match(/^#design=(.+)$/);
  if (!match) return;
  history.replaceState(null, '', location.pathname + location.search);
  let shared;
  try {
    shared = await decodeDesign(match[1]);
  } catch (err) {
    alert(`Couldn't open that shared design. The link may be incomplete. ${err.message ?? ''}`);
    return;
  }
  const mine = snapshot();
  const isOwnDesign = mine !== snapshot(shared) && mine !== snapshot(DEFAULT_STATE);
  if (isOwnDesign && !confirm(
    'Open the shared design? It will replace the design you have open now.\n\n'
    + 'You can undo this until you close the tab. To keep your design for later, '
    + 'choose Cancel, use Save JSON, then open the link again.')) return;
  replaceDesign(shared);
}
window.addEventListener('hashchange', loadFromHash);

// ---------- undo / redo controls ----------

$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);

// Fields you type into keep the browser's own undo, so ⌘Z fixes a typo there
// rather than undoing a whole design step. The Undo button still works.
function isTextEntry(el) {
  if (el?.isContentEditable || el?.tagName === 'TEXTAREA') return true;
  return el?.tagName === 'INPUT' && ['text', 'number', 'search'].includes(el.type);
}

document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || isTextEntry(e.target)) return;
  // Go by the letter typed, so it works on any Latin layout (Z is elsewhere on
  // AZERTY or QWERTZ); on other scripts, fall back to the key's position.
  let key = e.key.toLowerCase();
  if (!/^[a-z]$/.test(key)) key = { KeyZ: 'z', KeyY: 'y' }[e.code] ?? key;
  const isUndo = key === 'z' && !e.shiftKey;
  const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
  if (!isUndo && !isRedo) return;
  e.preventDefault();
  if (isUndo) undo(); else redo();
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
  $('#highlight-floats').checked = state.highlightFloats;
  // Plain weave has no floats, so the switch only shows with a pick-up stick.
  $('#highlight-floats').closest('.pill').hidden = !state.pickup.enabled;
  setZoomText();
  renderPalette();
  renderStripes();
  renderSummary();
  renderPickup();
  renderCloth();
}

renderAll();
edits.current = snapshot();
renderHistoryButtons();
loadFromHash();
// Canvas text can't use DM Sans until it has loaded; redraw once it has.
document.fonts?.ready.then(() => renderCloth());
