import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs';

/* ── DOM refs ─────────────────────────────────────────────────── */
const $ = (id) => document.getElementById(id);
const viewer = $('viewer');
const pagesEl = $('pages');
const emptyState = $('emptyState');
const dropCard = $('dropCard');
const fileInput = $('fileInput');
const hintText = $('hintText');
const fileNameEl = $('fileName');
const pageIndicator = $('pageIndicator');
const downloadBtn = $('downloadBtn');
const saveProjectBtn = $('saveProjectBtn');
const zoomGroup = $('zoomGroup');
const zoomPct = $('zoomPct');
const panelContent = $('panelContent');
const toastEl = $('toast');
const entriesBtn = $('entriesBtn');
const entriesCount = $('entriesCount');
const entriesView = $('entriesView');
const entriesList = $('entriesList');

/* ── Constants ────────────────────────────────────────────────── */
const FONT_SCREEN = {
  sans: "Helvetica, Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'Courier New', Courier, monospace",
};
const FONT_LABEL = { sans: 'Sans-serif', serif: 'Serif', mono: 'Mono' };
const TEXT_COLORS = ['#111111', '#1d4ed8', '#b42318', '#0f766e', '#6d28d9', '#475569'];
const MIN_FONT = 6;
const MAX_FONT = 72;

const HINTS = {
  empty: 'Open a PDF or a saved project (.pdfedit.json) to carry on editing, or try the sample form — everything stays in your browser.',
  select: 'Drag elements to move them · Double-click text to edit it · Drag the corners to resize.',
  selectOne: 'Drag to move · Drag corners to resize · Del to delete · Esc to deselect.',
  text: 'Drag on the page to draw a text box the size you want, then type — or just click for a standard box.',
  checkbox: 'Click on the page where the tick should go · Click a placed tick to tick or untick it. Only the tick is added — no box drawn around it.',
  signature: 'Click on the page where your signature should go.',
  editing: 'Editing text — click outside the box, or press Esc, when you\u2019re done.',
  entries: 'Everything you\u2019ve added, in one list — fix text here, toggle ticks, or jump back to the page.',
};

/* ── State ────────────────────────────────────────────────────── */
let pdfJsDoc = null;
let originalBytes = null; // Uint8Array, kept pristine for export
let currentFileName = '';
let pages = []; // { index, widthPt, heightPt, wrapEl, pageEl, canvasEl, overlayEl, rendered, rendering, renderToken }
let annotations = []; // { id, pageIndex, type, x,y,w,h (fractions 0–1), ... }
let selectedId = null;
let editingId = null;
let currentTool = 'select';
let view = 'pages'; // 'pages' | 'entries'
let zoom = 1;
let fitMode = true;
let toastTimer = null;
let uidCounter = 1;

const uid = () => `a${Date.now().toString(36)}${(uidCounter++).toString(36)}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const annoById = (id) => annotations.find((a) => a.id === id) || null;
const selectedAnno = () => (selectedId ? annoById(selectedId) : null);

/* ── Toast & hints ────────────────────────────────────────────── */
function toast(msg, isError = false, durationMs = 3400) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('error', isError);
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, durationMs);
}

function updateHint() {
  if (view === 'entries') { hintText.textContent = HINTS.entries; return; }
  if (!pdfJsDoc) { hintText.textContent = HINTS.empty; return; }
  if (editingId) { hintText.textContent = HINTS.editing; return; }
  if (currentTool === 'text') { hintText.textContent = HINTS.text; return; }
  if (currentTool === 'checkbox') { hintText.textContent = HINTS.checkbox; return; }
  if (currentTool === 'signature') { hintText.textContent = HINTS.signature; return; }
  hintText.textContent = selectedId ? HINTS.selectOne : HINTS.select;
}

/* ── Loading a document ───────────────────────────────────────── */
async function loadDocument(arrayBuffer, filename) {
  try {
    toast('Opening PDF…');
    currentFileName = filename || 'document.pdf';
    originalBytes = new Uint8Array(arrayBuffer.slice(0));
    const pdfjsData = new Uint8Array(arrayBuffer.slice(0));
    pdfJsDoc = await pdfjsLib.getDocument({ data: pdfjsData }).promise;
  } catch (err) {
    console.error(err);
    pdfJsDoc = null;
    originalBytes = null;
    saveProjectBtn.disabled = true;
    toast('That file couldn\u2019t be opened as a PDF. Please try another one.', true);
    return;
  }

  annotations = [];
  selectedId = null;
  editingId = null;
  pages = [];
  pagesEl.innerHTML = '';

  for (let i = 0; i < pdfJsDoc.numPages; i++) {
    const page = await pdfJsDoc.getPage(i + 1);
    const vp1 = page.getViewport({ scale: 1 });
    const wrap = document.createElement('div');
    wrap.className = 'page-wrap';
    wrap.dataset.pageIndex = String(i);
    const pageEl = document.createElement('div');
    pageEl.className = 'page';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `Page ${i + 1}`);
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    pageEl.append(canvas, overlay);
    const label = document.createElement('div');
    label.className = 'page-label';
    label.textContent = `Page ${i + 1} of ${pdfJsDoc.numPages}`;
    wrap.append(pageEl, label);
    pagesEl.appendChild(wrap);
    pages.push({
      index: i, widthPt: vp1.width, heightPt: vp1.height,
      wrapEl: wrap, pageEl, canvasEl: canvas, overlayEl: overlay,
      rendered: false, rendering: false, renderToken: 0,
    });
  }

  view = 'pages';
  emptyState.hidden = true;
  entriesView.hidden = true;
  pagesEl.hidden = false;
  entriesBtn.setAttribute('aria-pressed', 'false');
  fileNameEl.textContent = currentFileName;
  fileNameEl.title = currentFileName;
  downloadBtn.disabled = false;
  saveProjectBtn.disabled = false;
  zoomGroup.hidden = false;
  pageIndicator.textContent = `Page 1 of ${pdfJsDoc.numPages}`;
  observePages();
  fitMode = true;
  requestAnimationFrame(() => {
    applyFitWidth();
    // Land on page 1 immediately — 'instant', not the viewer's smooth scrolling.
    try { viewer.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }
    catch { viewer.scrollTop = 0; }
    viewer.scrollTop = 0;
    if (pages[0]) renderPage(pages[0]);
  });
  renderPanel();
  updateHint();
  updateClearButton();
  toast(`Opened “${currentFileName}” — ${pdfJsDoc.numPages} page${pdfJsDoc.numPages === 1 ? '' : 's'}.`);
}

async function openFile(file) {
  if (!file) return;
  if (/\.pdfedit\.json$/i.test(file.name)) {
    await openProjectFile(file); // saved mid-edit project — reopen and keep editing
    return;
  }
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    toast('Please choose a PDF file, or a saved project (.pdfedit.json) to carry on editing.', true);
    return;
  }
  const buf = await file.arrayBuffer();
  await loadDocument(buf, file.name);
}

/* ── Page rendering (lazy) ────────────────────────────────────── */
let pageObserver = null;
function observePages() {
  if (pageObserver) pageObserver.disconnect();
  pageObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const idx = Number(entry.target.dataset.pageIndex);
      const st = pages[idx];
      if (st && !st.rendered) renderPage(st);
    }
  }, { root: viewer, rootMargin: '320px 0px', threshold: 0.01 });
  pages.forEach((st) => pageObserver.observe(st.wrapEl));
}

async function renderPage(st) {
  if (!pdfJsDoc) return;
  if (st.rendering) {
    // A render is in flight (e.g. zoom just changed): cancel it and
    // re-render at the new size once it settles, via needsRender.
    st.needsRender = true;
    if (st._task) { try { st._task.cancel(); } catch { /* already done */ } }
    return;
  }
  st.rendering = true;
  do {
    st.needsRender = false;
    const token = ++st.renderToken;
    try {
      const page = await pdfJsDoc.getPage(st.index + 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: zoom * dpr });
      const canvas = st.canvasEl;
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      const ctx = canvas.getContext('2d');
      st._task = page.render({ canvasContext: ctx, viewport: vp });
      await st._task.promise;
      st._task = null;
      if (token === st.renderToken) st.rendered = true;
    } catch (err) {
      st._task = null;
      if (err && err.name !== 'RenderingCancelledException') console.error(err);
      // a cancelled render always needs the retry loop below
      if (err && err.name === 'RenderingCancelledException') st.needsRender = true;
    }
  } while (st.needsRender);
  st.rendering = false;
}

function isNearViewport(st) {
  const v = viewer.getBoundingClientRect();
  const r = st.wrapEl.getBoundingClientRect();
  const margin = 600;
  return r.bottom > v.top - margin && r.top < v.bottom + margin;
}

/* ── Zoom ─────────────────────────────────────────────────────── */
function pageDisplaySize(st) {
  return { w: st.widthPt * zoom, h: st.heightPt * zoom };
}

function applyZoom(newZoom, preserveScrollRatio = true) {
  const oldRatio = viewer.scrollHeight > 0 ? viewer.scrollTop / viewer.scrollHeight : 0;
  zoom = clamp(newZoom, 0.25, 4);
  for (const st of pages) {
    const { w, h } = pageDisplaySize(st);
    st.pageEl.style.width = `${w}px`;
    st.pageEl.style.height = `${h}px`;
    st.rendered = false;
    if (isNearViewport(st)) renderPage(st); // off-screen pages re-render lazily via the observer
  }
  zoomPct.textContent = `${Math.round(zoom * 100)}%`;
  renderAllAnnotations();
  if (preserveScrollRatio && oldRatio > 0) {
    requestAnimationFrame(() => { viewer.scrollTop = viewer.scrollHeight * oldRatio; });
  }
}

function applyFitWidth() {
  if (!pages.length) return;
  fitMode = true;
  const avail = viewer.clientWidth - 56; // page padding + scrollbar slack
  const target = clamp(avail / pages[0].widthPt, 0.25, 3);
  applyZoom(target, false);
}

$('zoomInBtn').addEventListener('click', () => { fitMode = false; applyZoom(zoom * 1.2); });
$('zoomOutBtn').addEventListener('click', () => { fitMode = false; applyZoom(zoom / 1.2); });
$('zoomFitBtn').addEventListener('click', () => applyFitWidth());
zoomPct.addEventListener('click', () => { fitMode = false; applyZoom(1); });

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (fitMode && pdfJsDoc) applyFitWidth(); }, 160);
});

// Page indicator from scroll position
viewer.addEventListener('scroll', () => {
  if (!pages.length) return;
  const vRect = viewer.getBoundingClientRect();
  const mid = vRect.top + vRect.height / 2;
  let current = 0;
  pages.forEach((st, i) => {
    const r = st.wrapEl.getBoundingClientRect();
    if (r.top <= mid) current = i; // last page whose top has passed the viewport centre
  });
  pageIndicator.textContent = `Page ${current + 1} of ${pages.length}`;
}, { passive: true });

/* ── Annotations: rendering ───────────────────────────────────── */
function positionEl(el, anno) {
  el.style.left = `${anno.x * 100}%`;
  el.style.top = `${anno.y * 100}%`;
  el.style.width = `${anno.w * 100}%`;
  el.style.height = `${anno.h * 100}%`;
}

function applyTextStyle(inner, anno) {
  inner.style.fontFamily = FONT_SCREEN[anno.fontFamily] || FONT_SCREEN.sans;
  inner.style.fontSize = `${anno.fontSize * zoom}px`;
  inner.style.color = anno.color || '#111111';
  inner.style.fontWeight = anno.bold ? '700' : '400';
  inner.style.fontStyle = anno.italic ? 'italic' : 'normal';
  inner.style.textAlign = anno.align || 'left';
}

function checkboxFontSize(anno) {
  const st = pages[anno.pageIndex];
  if (!st) return 16;
  const hPx = anno.h * st.heightPt * zoom;
  return Math.max(8, hPx * 0.82);
}

function buildAnnoEl(anno) {
  const el = document.createElement('div');
  el.className = `anno anno-${anno.type}` + (anno.id === selectedId ? ' selected' : '');
  el.dataset.id = anno.id;
  positionEl(el, anno);

  if (anno.type === 'text') {
    const inner = document.createElement('div');
    inner.className = 'anno-text-inner';
    inner.textContent = anno.text || '';
    inner.setAttribute('contenteditable', 'false');
    inner.spellcheck = false;
    applyTextStyle(inner, anno);
    el.appendChild(inner);
  } else if (anno.type === 'checkbox') {
    el.classList.add('anno-checkbox');
    el.textContent = anno.checked ? '✓' : '';
    el.style.fontSize = `${checkboxFontSize(anno)}px`;
    el.title = anno.checked ? 'Ticked — click to untick' : 'Click to tick';
  } else if (anno.type === 'signature') {
    const img = document.createElement('img');
    img.src = anno.image;
    img.alt = 'Signature';
    img.draggable = false;
    el.appendChild(img);
  }

  if (anno.id === selectedId && editingId !== anno.id) {
    for (const dir of ['nw', 'ne', 'sw', 'se']) {
      const h = document.createElement('span');
      h.className = `handle ${dir}`;
      h.dataset.handle = dir;
      el.appendChild(h);
    }
  }
  return el;
}

function renderPageAnnotations(pageIndex) {
  const st = pages[pageIndex];
  if (!st) return;
  st.overlayEl.innerHTML = '';
  for (const anno of annotations.filter((a) => a.pageIndex === pageIndex)) {
    st.overlayEl.appendChild(buildAnnoEl(anno));
  }
}

function renderAllAnnotations() {
  pages.forEach((st) => renderPageAnnotations(st.index));
}

function annoElById(id) {
  return pagesEl.querySelector(`.anno[data-id="${id}"]`);
}

function refreshAnnoEl(anno) {
  const st = pages[anno.pageIndex];
  if (!st) return;
  const old = annoElById(anno.id);
  if (old) old.replaceWith(buildAnnoEl(anno));
}

/* ── Selection ────────────────────────────────────────────────── */
function selectAnno(id, { render = true } = {}) {
  if (editingId && editingId !== id) commitEditing();
  if (editingId === id) { selectedId = id; return; } // don't rebuild the box being edited — it holds uncommitted text
  selectedId = id;
  renderAllAnnotations();
  renderPanel();
  updateHint();
}

function deselect() {
  if (!selectedId && !editingId) return;
  if (editingId) commitEditing();
  selectedId = null;
  renderAllAnnotations();
  renderPanel();
  updateHint();
}

function updateClearButton() {
  const btn = $('clearAllBtn');
  if (btn) btn.disabled = !pdfJsDoc || annotations.length === 0;
}

/* ── Tools ────────────────────────────────────────────────────── */
function setTool(tool) {
  currentTool = tool;
  document.body.dataset.tool = tool;
  document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tool === tool);
  });
  if (tool !== 'select' && editingId) commitEditing();
  if (tool !== 'select') deselect();
  updateHint();
}
document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
  b.addEventListener('click', () => setTool(b.dataset.tool));
});

/* ── Creating elements ────────────────────────────────────────── */
function createTextAnno(pageIndex, fx, fy, rect = null, { edit = true } = {}) {
  const st = pages[pageIndex];
  let anno;
  if (rect) {
    // Dragged-out box: use the rect as drawn, with a usable minimum size.
    const w = clamp(rect.w, 0.06, 1);
    const h = clamp(Math.max(rect.h, (2 * 1.22 * 14) / st.heightPt), 0.02, 1);
    anno = {
      id: uid(), pageIndex, type: 'text',
      x: clamp(rect.x, 0, 1 - w), y: clamp(rect.y, 0, 1 - h),
      w, h,
      text: '', fontSize: 14, fontFamily: 'sans',
      color: '#111111', bold: false, italic: false, align: 'left',
    };
  } else {
    const w = Math.min(0.38, 1 - fx);
    anno = {
      id: uid(), pageIndex, type: 'text',
      x: clamp(fx, 0, Math.max(0, 1 - w)), y: clamp(fy, 0, 0.97),
      w: Math.max(w, 0.12), h: clamp((2 * 1.22 * 14) / st.heightPt, 0.02, 0.2),
      text: '', fontSize: 14, fontFamily: 'sans',
      color: '#111111', bold: false, italic: false, align: 'left',
    };
  }
  annotations.push(anno);
  selectedId = anno.id;
  renderPageAnnotations(pageIndex);
  renderPanel();
  updateClearButton();
  updateEntriesCount();
  if (edit) startEditing(anno.id);
  return anno;
}

function createCheckboxAnno(pageIndex, fx, fy) {
  const st = pages[pageIndex];
  const sizePt = 20;
  const w = sizePt / st.widthPt;
  const h = sizePt / st.heightPt;
  const anno = {
    id: uid(), pageIndex, type: 'checkbox',
    x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - h / 2, 0, 1 - h),
    w, h, checked: false,
  };
  annotations.push(anno);
  selectedId = anno.id;
  renderPageAnnotations(pageIndex);
  renderPanel();
  updateClearButton();
  updateHint();
  return anno;
}

/* ── Inline text editing ──────────────────────────────────────── */
function startEditing(id) {
  const anno = annoById(id);
  if (!anno || anno.type !== 'text') return;
  if (editingId === id) return; // already editing this box
  if (editingId && editingId !== id) commitEditing();
  editingId = id;
  selectedId = id;
  renderPageAnnotations(anno.pageIndex);
  const el = annoElById(id);
  const inner = el && el.querySelector('.anno-text-inner');
  if (!inner) return;
  inner.setAttribute('contenteditable', 'true');
  inner.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(inner);
  sel.removeAllRanges();
  sel.addRange(range);
  inner.addEventListener('keydown', onEditKeydown);
  inner.addEventListener('input', onEditInput);
  inner.addEventListener('blur', onEditBlur, { once: true });
  renderPanel();
  updateHint();
}

function onEditKeydown(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); }
  e.stopPropagation();
}

/** Grow (never shrink) the box while typing so text is never clipped. */
function onEditInput(e) {
  const anno = annoById(editingId);
  if (!anno) return;
  const st = pages[anno.pageIndex];
  const inner = e.currentTarget;
  if (!st || !inner.clientHeight) return;
  if (inner.scrollHeight > inner.clientHeight + 2) {
    const addFrac = (inner.scrollHeight - inner.clientHeight) / (st.heightPt * zoom);
    anno.h = clamp(anno.h + addFrac, anno.h, 1 - anno.y);
    const el = annoElById(anno.id);
    if (el) positionEl(el, anno);
  }
}

function onEditBlur(e) {
  e.currentTarget.removeEventListener('keydown', onEditKeydown);
  e.currentTarget.removeEventListener('input', onEditInput);
  commitEditing();
}

function commitEditing() {
  if (!editingId) return;
  const id = editingId;
  editingId = null;
  const anno = annoById(id);
  const el = annoElById(id);
  const inner = el && el.querySelector('.anno-text-inner');
  if (anno && inner) {
    anno.text = inner.innerText.replace(/\u00a0/g, ' ').replace(/\s+$/g, '');
    // grow the box if the text overflowed it
    const st = pages[anno.pageIndex];
    if (st && inner.scrollHeight > inner.clientHeight + 2) {
      const addFrac = (inner.scrollHeight - inner.clientHeight) / (st.heightPt * zoom);
      anno.h = clamp(anno.h + addFrac, anno.h, 1 - anno.y);
    }
    if (!anno.text.trim()) {
      annotations = annotations.filter((a) => a.id !== id);
      if (selectedId === id) selectedId = null;
    }
  }
  if (anno) renderPageAnnotations(anno.pageIndex);
  renderPanel();
  updateClearButton();
  updateHint();
}

/* ── Pointer interactions: drag, resize, place ────────────────── */
let dragSession = null;

function endDragSession() {
  if (!dragSession) return;
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
  const s = dragSession;
  dragSession = null;
  if (s.kind === 'drag' && s.anno.type === 'checkbox' && !s.moved) {
    s.anno.checked = !s.anno.checked;
    refreshAnnoEl(s.anno);
    if (selectedId === s.anno.id) renderPanel();
  }
  if (s.moved || s.kind === 'resize') renderPageAnnotations(s.anno.pageIndex);
}

function onDragMove(e) {
  if (!dragSession) return;
  const s = dragSession;
  const dxF = (e.clientX - s.startX) / s.pageW;
  const dyF = (e.clientY - s.startY) / s.pageH;
  if (Math.abs(e.clientX - s.startX) + Math.abs(e.clientY - s.startY) > 3) s.moved = true;
  const a = s.anno;
  const o = s.orig;

  if (s.kind === 'drag') {
    a.x = clamp(o.x + dxF, 0, 1 - a.w);
    a.y = clamp(o.y + dyF, 0, 1 - a.h);
  } else if (s.kind === 'resize') {
    if (a.type === 'checkbox') {
      const st = pages[a.pageIndex];
      let wF = o.w, hF = o.h;
      if (s.dir.includes('e')) wF = o.w + dxF;
      if (s.dir.includes('w')) wF = o.w - dxF;
      if (s.dir.includes('s')) hF = o.h + dyF;
      if (s.dir.includes('n')) hF = o.h - dyF;
      const sizePt = clamp(Math.max(wF * st.widthPt, hF * st.heightPt), 10, Math.min(st.widthPt, st.heightPt) * 0.9);
      a.w = sizePt / st.widthPt;
      a.h = sizePt / st.heightPt;
      a.x = s.dir.includes('w') ? (o.x + o.w) - a.w : o.x;
      a.y = s.dir.includes('n') ? (o.y + o.h) - a.h : o.y;
      a.x = clamp(a.x, 0, 1 - a.w);
      a.y = clamp(a.y, 0, 1 - a.h);
    } else {
      if (s.dir.includes('e')) a.w = o.w + dxF;
      if (s.dir.includes('w')) { a.x = o.x + dxF; a.w = o.w - dxF; }
      if (s.dir.includes('s')) a.h = o.h + dyF;
      if (s.dir.includes('n')) { a.y = o.y + dyF; a.h = o.h - dyF; }
      a.w = clamp(a.w, 0.04, 1);
      a.h = clamp(a.h, 0.015, 1);
      a.x = clamp(a.x, 0, 1 - a.w);
      a.y = clamp(a.y, 0, 1 - a.h);
      if (s.dir.includes('w') || s.dir.includes('n')) {
        // keep the opposite edge roughly anchored after clamping
        if (s.dir.includes('e') === false && s.dir.includes('w')) a.w = clamp((o.x + o.w) - a.x, 0.04, 1 - a.x);
        if (s.dir.includes('s') === false && s.dir.includes('n')) a.h = clamp((o.y + o.h) - a.y, 0.015, 1 - a.y);
      }
    }
  }

  const el = annoElById(a.id);
  if (el) {
    positionEl(el, a);
    if (a.type === 'checkbox') el.style.fontSize = `${checkboxFontSize(a)}px`;
  }
}

function onDragEnd() { endDragSession(); }

/* ── Text creation by dragging ──────────────────────────────────
   Press = one corner of the new box, drag = opposite corner (live
   dashed preview), release = box created at that rect and put into
   edit mode. Creating on pointerUP (not pointerdown) is also what
   fixes the old bug: focusing a contenteditable during pointerdown
   gets its focus stolen by the browser's mousedown default, firing
   blur and deleting the still-empty box before a real mouse user
   can type. A plain click (no drag) falls back to a standard box. */
let textCreateSession = null;

function pageFractionsAt(pageEl, clientX, clientY) {
  const rect = pageEl.getBoundingClientRect();
  return {
    fx: clamp((clientX - rect.left) / rect.width, 0, 1),
    fy: clamp((clientY - rect.top) / rect.height, 0, 1),
  };
}

function cleanupTextCreate() {
  if (!textCreateSession) return;
  window.removeEventListener('pointermove', onTextCreateMove);
  window.removeEventListener('pointerup', onTextCreateEnd);
  window.removeEventListener('pointercancel', onTextCreateCancel);
  window.removeEventListener('blur', onTextCreateCancel);
  if (textCreateSession.draftEl) textCreateSession.draftEl.remove();
  textCreateSession = null;
}

function onTextCreateMove(e) {
  const s = textCreateSession;
  if (!s) return;
  const { fx, fy } = pageFractionsAt(s.pageEl, e.clientX, e.clientY);
  s.curFx = fx; s.curFy = fy;
  const x = Math.min(s.startFx, fx), y = Math.min(s.startFy, fy);
  s.draftEl.style.left = `${x * 100}%`;
  s.draftEl.style.top = `${y * 100}%`;
  s.draftEl.style.width = `${Math.abs(fx - s.startFx) * 100}%`;
  s.draftEl.style.height = `${Math.abs(fy - s.startFy) * 100}%`;
}

function onTextCreateEnd(e) {
  const s = textCreateSession;
  if (!s) return;
  const { fx, fy } = pageFractionsAt(s.pageEl, e.clientX, e.clientY);
  const pageIndex = s.pageIndex, startFx = s.startFx, startFy = s.startFy;
  const distPx = Math.hypot(e.clientX - s.startClientX, e.clientY - s.startClientY);
  cleanupTextCreate();
  if (!pages[pageIndex]) return;
  const rect = {
    x: Math.min(startFx, fx), y: Math.min(startFy, fy),
    w: Math.abs(fx - startFx), h: Math.abs(fy - startFy),
  };
  let anno;
  if (distPx < 6 || (rect.w < 0.01 && rect.h < 0.01)) {
    anno = createTextAnno(pageIndex, startFx, startFy, null, { edit: false });
  } else {
    anno = createTextAnno(pageIndex, rect.x, rect.y, rect, { edit: false });
  }
  // Focus a tick after pointerup so no mousedown/mouseup default can steal it.
  setTimeout(() => { if (annoById(anno.id)) startEditing(anno.id); }, 0);
}

function onTextCreateCancel() { cleanupTextCreate(); }

function startTextCreate(pageIndex, pageEl, e) {
  const st = pages[pageIndex];
  if (!st) return;
  const { fx, fy } = pageFractionsAt(pageEl, e.clientX, e.clientY);
  const draftEl = document.createElement('div');
  draftEl.className = 'text-draft';
  draftEl.style.left = `${fx * 100}%`;
  draftEl.style.top = `${fy * 100}%`;
  st.overlayEl.appendChild(draftEl);
  textCreateSession = {
    pageIndex, pageEl, draftEl,
    startFx: fx, startFy: fy, curFx: fx, curFy: fy,
    startClientX: e.clientX, startClientY: e.clientY,
  };
  window.addEventListener('pointermove', onTextCreateMove);
  window.addEventListener('pointerup', onTextCreateEnd);
  window.addEventListener('pointercancel', onTextCreateCancel);
  window.addEventListener('blur', onTextCreateCancel);
}

pagesEl.addEventListener('pointerdown', (e) => {
  if (textCreateSession) return;
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  const pageEl = e.target.closest('.page');
  if (!pageEl) return;
  const wrap = e.target.closest('.page-wrap');
  const pageIndex = Number(wrap.dataset.pageIndex);
  const st = pages[pageIndex];
  const rect = pageEl.getBoundingClientRect();
  const fx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
  const fy = clamp((e.clientY - rect.top) / rect.height, 0, 1);

  const handleEl = e.target.closest('.handle');
  const annoEl = e.target.closest('.anno');

  // Resize handles
  if (handleEl && selectedId) {
    const anno = annoById(selectedId);
    if (anno && annoEl && annoEl.dataset.id === anno.id) {
      if (editingId === anno.id) commitEditing();
      e.preventDefault();
      dragSession = {
        kind: 'resize', dir: handleEl.dataset.handle, anno,
        orig: { x: anno.x, y: anno.y, w: anno.w, h: anno.h },
        startX: e.clientX, startY: e.clientY,
        pageW: rect.width, pageH: rect.height, moved: false,
      };
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragEnd);
      window.addEventListener('pointercancel', onDragEnd);
      return;
    }
  }

  // Clicking (or dragging) an existing element
  if (annoEl) {
    const anno = annoById(annoEl.dataset.id);
    if (anno) {
      if (editingId && editingId !== anno.id) commitEditing();
      if (selectedId !== anno.id) selectAnno(anno.id);
      // While editing this very text box, let the caret do its thing.
      if (editingId === anno.id && e.target.closest('.anno-text-inner')) return;
      dragSession = {
        kind: 'drag', anno,
        orig: { x: anno.x, y: anno.y, w: anno.w, h: anno.h },
        startX: e.clientX, startY: e.clientY,
        pageW: rect.width, pageH: rect.height, moved: false,
      };
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragEnd);
      window.addEventListener('pointercancel', onDragEnd);
      return;
    }
  }

  // Click on the page itself
  if (editingId) commitEditing();
  if (currentTool === 'text') {
    e.preventDefault(); // keep the browser from moving focus/selection mid-drag
    startTextCreate(pageIndex, pageEl, e);
  } else if (currentTool === 'checkbox') {
    createCheckboxAnno(pageIndex, fx, fy);
  } else if (currentTool === 'signature') {
    openSignatureDialog({ pageIndex, x: fx, y: fy });
  } else {
    if (selectedId) deselect();
  }
});

pagesEl.addEventListener('dblclick', (e) => {
  const annoEl = e.target.closest('.anno');
  if (!annoEl) return;
  const anno = annoById(annoEl.dataset.id);
  if (!anno) return;
  if (anno.type === 'text') {
    selectAnno(anno.id);
    startEditing(anno.id);
  } else if (anno.type === 'signature') {
    openSignatureDialog({ pageIndex: anno.pageIndex, x: anno.x, y: anno.y }, anno);
  }
});

/* ── Duplicate / delete ───────────────────────────────────────── */
function duplicateAnno(anno) {
  const copy = { ...anno, id: uid() };
  copy.x = clamp(anno.x + 0.025, 0, 1 - copy.w);
  copy.y = clamp(anno.y + 0.025, 0, 1 - copy.h);
  annotations.push(copy);
  selectedId = copy.id;
  renderPageAnnotations(copy.pageIndex);
  renderPanel();
  updateClearButton();
  toast('Copied — drag the new item into place.');
}

function deleteAnno(id) {
  const anno = annoById(id);
  if (!anno) return;
  if (editingId === id) editingId = null;
  annotations = annotations.filter((a) => a.id !== id);
  if (selectedId === id) selectedId = null;
  renderPageAnnotations(anno.pageIndex);
  renderPanel();
  updateClearButton();
  updateHint();
}

document.addEventListener('keydown', (e) => {
  const sigOpen = !$('sigBackdrop').hidden;
  if (sigOpen) {
    if (e.key === 'Escape') closeSignatureDialog();
    return;
  }
  if (editingId) return; // text editing handles its own keys (incl. Esc)
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
    e.preventDefault();
    deleteAnno(selectedId);
    toast('Removed.');
  } else if (e.key === 'Escape') {
    if (selectedId) deselect();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedId) {
    e.preventDefault();
    duplicateAnno(selectedAnno());
  }
});

/* ── Properties panel ─────────────────────────────────────────── */
function panelEmptyHtml() {
  const docInfo = pdfJsDoc
    ? `<dl>
         <div><dt>File</dt><dd>${escapeHtml(currentFileName)}</dd></div>
         <div><dt>Pages</dt><dd>${pages.length}</dd></div>
         <div><dt>Items added</dt><dd>${annotations.length}</dd></div>
       </dl>`
    : `<p class="panel-sub">Open a PDF or a saved project — or try the sample form — then use the tools on the left to fill it in.</p>`;
  return `
    <div class="panel-section">
      <div class="empty-panel-icon">
        <svg viewBox="0 0 24 24" width="34" height="34"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M14 3v5h5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
      </div>
      <h2>${pdfJsDoc ? 'Document' : 'Getting started'}</h2>
      ${docInfo}
    </div>
    <div class="panel-section">
      <span class="panel-label">How it works</span>
      <ul class="tips">
        <li><b>Text</b> — click the page, type, click away.</li>
        <li><b>Tick box</b> — click the page to place; click it to tick.</li>
        <li><b>Sign</b> — draw it, or type your name in handwriting.</li>
        <li><b>Move &amp; resize</b> — drag items and their corners.</li>
        <li><b>Save project</b> — keep edits editable and reopen later.</li>
        <li><b>Download</b> — a finished, filled-in copy when you're done.</li>
      </ul>
    </div>
    <p class="panel-sub">Your file never leaves this tab — everything happens on your device.</p>`;
}

function panelTextHtml(a) {
  const swatches = TEXT_COLORS.map((c) =>
    `<button type="button" class="swatch ${c === a.color ? 'on' : ''}" data-color="${c}" style="background:${c}" title="Text colour ${c}" aria-label="Text colour ${c}"></button>`).join('');
  const alignBtn = (v, label, title) =>
    `<button type="button" class="toggle-btn ${a.align === v ? 'on' : ''}" data-align="${v}" title="${title}" aria-label="${title}">${label}</button>`;
  return `
    <div class="panel-section">
      <h2>Text</h2>
      <p class="panel-sub">Applies to the selected text box.</p>
    </div>
    <div class="panel-section">
      <span class="panel-label" id="fontLabel">Font</span>
      <select id="fontSelect" aria-labelledby="fontLabel">
        ${Object.keys(FONT_SCREEN).map((k) => `<option value="${k}" ${a.fontFamily === k ? 'selected' : ''}>${FONT_LABEL[k]}</option>`).join('')}
      </select>
    </div>
    <div class="panel-section">
      <span class="panel-label">Size</span>
      <div class="stepper">
        <button type="button" id="fontMinus" title="Make text smaller" aria-label="Decrease font size">−</button>
        <span class="step-val" id="fontSizeVal">${a.fontSize} pt</span>
        <button type="button" id="fontPlus" title="Make text bigger" aria-label="Increase font size">+</button>
      </div>
    </div>
    <div class="panel-section">
      <span class="panel-label">Style</span>
      <div class="toggle-row">
        <button type="button" class="toggle-btn ${a.bold ? 'on' : ''}" id="boldBtn" title="Bold" aria-label="Toggle bold">B</button>
        <button type="button" class="toggle-btn ${a.italic ? 'on' : ''}" id="italicBtn" title="Italic" aria-label="Toggle italic"><span class="bi">I</span></button>
      </div>
    </div>
    <div class="panel-section">
      <span class="panel-label">Alignment</span>
      <div class="toggle-row">
        ${alignBtn('left', 'Left', 'Align left')}
        ${alignBtn('center', 'Centre', 'Align centre')}
        ${alignBtn('right', 'Right', 'Align right')}
      </div>
    </div>
    <div class="panel-section">
      <span class="panel-label">Colour</span>
      <div class="swatches">${swatches}</div>
    </div>`;
}

function panelCommonHtml(a) {
  const name = a.type === 'text' ? 'Text box' : a.type === 'checkbox' ? 'Tick box' : 'Signature';
  return `
    <div class="panel-section">
      <span class="panel-label">Selected item</span>
      <div class="row-gap">
        <span style="font-weight:800;font-size:15px">${name}</span>
      </div>
    </div>
    <div class="panel-actions" style="margin-bottom:10px">
      <button type="button" class="secondary-btn" id="dupBtn" title="Duplicate this item (Ctrl+D)">Duplicate</button>
      <button type="button" class="danger-btn" id="delBtn" title="Delete this item (Del)">Delete</button>
    </div>
    <p class="panel-sub">Drag to move it. Drag a corner square to resize it.</p>`;
}

function panelCheckboxHtml(a) {
  return `
    <div class="panel-section">
      <h2>Tick box</h2>
      <p class="panel-sub">${a.checked ? 'This box is ticked.' : 'This box is unticked.'} Click the box on the page to toggle it.</p>
      <button type="button" class="secondary-btn" id="toggleCheckBtn" style="width:100%" title="Toggle this tick box">${a.checked ? 'Untick it' : 'Tick it ✓'}</button>
    </div>`;
}

function panelSignatureHtml() {
  return `
    <div class="panel-section">
      <h2>Signature</h2>
      <p class="panel-sub">Drag the corners to make it bigger or smaller.</p>
      <button type="button" class="secondary-btn" id="changeSigBtn" style="width:100%" title="Draw or type a different signature">Change signature…</button>
    </div>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderPanel() {
  const a = selectedAnno();
  if (!a) {
    panelContent.innerHTML = panelEmptyHtml();
  } else if (a.type === 'text') {
    panelContent.innerHTML = panelTextHtml(a) + panelCommonHtml(a);
    bindTextPanel(a);
  } else if (a.type === 'checkbox') {
    panelContent.innerHTML = panelCheckboxHtml(a) + panelCommonHtml(a);
    $('toggleCheckBtn').addEventListener('click', () => {
      a.checked = !a.checked;
      refreshAnnoEl(a);
      renderPanel();
    });
  } else {
    panelContent.innerHTML = panelSignatureHtml() + panelCommonHtml(a);
    $('changeSigBtn').addEventListener('click', () => {
      openSignatureDialog({ pageIndex: a.pageIndex, x: a.x, y: a.y }, a);
    });
  }
  if (a) {
    $('dupBtn').addEventListener('click', () => duplicateAnno(a));
    $('delBtn').addEventListener('click', () => { deleteAnno(a.id); toast('Removed.'); });
  }
  updateEntriesCount();
  if (view === 'entries') renderEntries();
}

function applyAnnoTextStyleLive(a) {
  const el = annoElById(a.id);
  const inner = el && el.querySelector('.anno-text-inner');
  if (inner) applyTextStyle(inner, a);
}

function bindTextPanel(a) {
  $('fontSelect').addEventListener('change', (e) => {
    a.fontFamily = e.target.value;
    applyAnnoTextStyleLive(a);
  });
  const bump = (d) => {
    a.fontSize = clamp(a.fontSize + d, MIN_FONT, MAX_FONT);
    $('fontSizeVal').textContent = `${a.fontSize} pt`;
    applyAnnoTextStyleLive(a);
  };
  $('fontMinus').addEventListener('click', () => bump(-1));
  $('fontPlus').addEventListener('click', () => bump(1));
  $('boldBtn').addEventListener('click', (e) => {
    a.bold = !a.bold;
    e.currentTarget.classList.toggle('on', a.bold);
    applyAnnoTextStyleLive(a);
  });
  $('italicBtn').addEventListener('click', (e) => {
    a.italic = !a.italic;
    e.currentTarget.classList.toggle('on', a.italic);
    applyAnnoTextStyleLive(a);
  });
  panelContent.querySelectorAll('[data-align]').forEach((btn) => {
    btn.addEventListener('click', () => {
      a.align = btn.dataset.align;
      panelContent.querySelectorAll('[data-align]').forEach((b) =>
        b.classList.toggle('on', b.dataset.align === a.align));
      applyAnnoTextStyleLive(a);
    });
  });
  panelContent.querySelectorAll('.swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      a.color = btn.dataset.color;
      panelContent.querySelectorAll('.swatch').forEach((b) =>
        b.classList.toggle('on', b.dataset.color === a.color));
      applyAnnoTextStyleLive(a);
    });
  });
}

/* ── Entries view ("Your entries") ────────────────────────────── */
function updateEntriesCount() {
  entriesCount.textContent = String(annotations.length);
}

function sortedAnnotations() {
  return [...annotations].sort((a, b) =>
    a.pageIndex - b.pageIndex || a.y - b.y || a.x - b.x);
}

const TYPE_LABELS = { text: 'Text', checkbox: 'Tick box', signature: 'Signature' };

function renderEntries() {
  entriesList.innerHTML = '';
  const empty = document.createElement('div');
  empty.className = 'entries-empty';
  if (!pdfJsDoc) {
    empty.innerHTML = '<b>No document open yet.</b><br>Open a PDF or a saved project (top right, or drag &amp; drop one onto the page) to get started — everything you add to it will show up here.';
    entriesList.appendChild(empty);
    return;
  }
  if (!annotations.length) {
    empty.innerHTML = '<b>Nothing filled in yet.</b><br>Go back to the PDF and use the Text, Tick box or Sign tools on the left. Everything you add will appear in this list, so you can review or fix it here instead of hunting around the pages.';
    entriesList.appendChild(empty);
    return;
  }
  for (const anno of sortedAnnotations()) {
    const card = document.createElement('div');
    card.className = 'entry-card';
    card.dataset.type = anno.type;
    card.dataset.id = anno.id;

    const head = document.createElement('div');
    head.className = 'entry-head';
    const typeSpan = document.createElement('span');
    typeSpan.className = 'entry-type';
    typeSpan.textContent = TYPE_LABELS[anno.type] || anno.type;
    const pageSpan = document.createElement('span');
    pageSpan.className = 'entry-page';
    pageSpan.textContent = `Page ${anno.pageIndex + 1}`;
    const actions = document.createElement('div');
    actions.className = 'entry-actions';
    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.className = 'small-btn';
    showBtn.textContent = 'Show on page';
    showBtn.title = 'Go to the PDF and highlight this item';
    showBtn.addEventListener('click', () => showAnnoOnPage(anno));
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'small-btn small-danger';
    delBtn.textContent = 'Delete';
    delBtn.title = 'Remove this item from the document';
    delBtn.addEventListener('click', () => deleteAnno(anno.id));
    actions.append(showBtn, delBtn);
    head.append(typeSpan, pageSpan, actions);
    card.appendChild(head);

    if (anno.type === 'text') {
      const ta = document.createElement('textarea');
      ta.className = 'entry-textarea';
      ta.value = anno.text || '';
      ta.rows = clamp((anno.text || '').split('\n').length + 1, 2, 6);
      ta.placeholder = 'Type here…';
      ta.setAttribute('aria-label', `Text on page ${anno.pageIndex + 1}`);
      ta.addEventListener('input', () => {
        // Live-update the annotation and its on-page element. The entry is
        // kept even while momentarily empty — no deleting mid-typing.
        anno.text = ta.value;
        const el = annoElById(anno.id);
        const inner = el && el.querySelector('.anno-text-inner');
        if (inner && inner.getAttribute('contenteditable') !== 'true') inner.textContent = ta.value;
      });
      card.appendChild(ta);
    } else if (anno.type === 'checkbox') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'entry-tick-btn' + (anno.checked ? ' on' : '');
      btn.textContent = anno.checked ? '✓ Ticked — click to untick' : 'Not ticked — click to tick';
      btn.title = 'Toggle this tick';
      btn.addEventListener('click', () => {
        anno.checked = !anno.checked;
        refreshAnnoEl(anno);
        renderPanel();
        renderEntries();
      });
      card.appendChild(btn);
    } else if (anno.type === 'signature') {
      const img = document.createElement('img');
      img.className = 'entry-sig-img';
      img.src = anno.image;
      img.alt = `Signature on page ${anno.pageIndex + 1}`;
      card.appendChild(img);
    }
    entriesList.appendChild(card);
  }
}

function showAnnoOnPage(anno) {
  if (editingId) commitEditing();
  setView('pages');
  selectAnno(anno.id);
  const st = pages[anno.pageIndex];
  if (!st) return;
  renderPage(st);
  requestAnimationFrame(() => {
    st.wrapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const el = annoElById(anno.id);
    if (el) {
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1300);
    }
  });
}

function setView(v) {
  if (v === 'entries' && editingId) commitEditing();
  view = v;
  const isEntries = v === 'entries';
  entriesView.hidden = !isEntries;
  entriesBtn.setAttribute('aria-pressed', String(isEntries));
  if (isEntries) {
    pagesEl.hidden = true;
    emptyState.hidden = true;
    renderEntries();
  } else {
    entriesView.hidden = true;
    if (pdfJsDoc) { emptyState.hidden = true; pagesEl.hidden = false; }
    else { pagesEl.hidden = true; emptyState.hidden = false; }
  }
  updateHint();
}

entriesBtn.addEventListener('click', () => setView(view === 'entries' ? 'pages' : 'entries'));
$('backToPdfBtn').addEventListener('click', () => setView('pages'));

/* ── Signature dialog ─────────────────────────────────────────── */
const sigBackdrop = $('sigBackdrop');
const sigCanvas = $('sigCanvas');
const sigCtx = sigCanvas.getContext('2d');
const sigNameInput = $('sigNameInput');
const sigPreview = $('sigPreview');
const sigConfirmBtn = $('sigConfirmBtn');
const sigTitle = $('sigTitle');
let sigMode = 'draw';
let sigPending = null; // { pageIndex, x, y, existingId? }
let sigDrawing = false;
let sigHasDrawing = false;
let sigLast = null;

function setSigTab(mode) {
  sigMode = mode;
  $('sigTabDraw').classList.toggle('active', mode === 'draw');
  $('sigTabType').classList.toggle('active', mode === 'type');
  $('sigTabDraw').setAttribute('aria-selected', String(mode === 'draw'));
  $('sigTabType').setAttribute('aria-selected', String(mode === 'type'));
  $('sigPaneDraw').hidden = mode !== 'draw';
  $('sigPaneType').hidden = mode !== 'type';
  updateSigConfirm();
}

function updateSigConfirm() {
  const ok = sigMode === 'draw' ? sigHasDrawing : sigNameInput.value.trim().length > 0;
  sigConfirmBtn.disabled = !ok;
}

function clearSigCanvas() {
  sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
  sigHasDrawing = false;
  updateSigConfirm();
}

function openSignatureDialog(pending, existing = null) {
  if (editingId) commitEditing();
  sigPending = { pageIndex: pending.pageIndex, x: pending.x, y: pending.y, existingId: existing ? existing.id : null };
  sigTitle.textContent = existing ? 'Change your signature' : 'Add your signature';
  sigConfirmBtn.textContent = existing ? 'Replace signature' : 'Add signature';
  clearSigCanvas();
  sigNameInput.value = '';
  updateSigPreview();
  setSigTab('draw');
  sigBackdrop.hidden = false;
  requestAnimationFrame(() => sigCanvas.focus());
}

function closeSignatureDialog() {
  sigBackdrop.hidden = true;
  sigPending = null;
}

$('sigTabDraw').addEventListener('click', () => setSigTab('draw'));
$('sigTabType').addEventListener('click', () => setSigTab('type'));
$('sigCancelBtn').addEventListener('click', closeSignatureDialog);
$('sigCloseBtn').addEventListener('click', closeSignatureDialog);
sigBackdrop.addEventListener('pointerdown', (e) => {
  if (e.target === sigBackdrop) closeSignatureDialog();
});
$('sigClearBtn').addEventListener('click', clearSigCanvas);

function updateSigPreview() {
  const name = sigNameInput.value.trim();
  if (name) {
    sigPreview.textContent = name;
    sigPreview.classList.remove('placeholder');
  } else {
    sigPreview.textContent = 'Your signature will appear here';
    sigPreview.classList.add('placeholder');
  }
  updateSigConfirm();
}
sigNameInput.addEventListener('input', updateSigPreview);

function sigPoint(e) {
  const r = sigCanvas.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * sigCanvas.width,
    y: ((e.clientY - r.top) / r.height) * sigCanvas.height,
  };
}

sigCanvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sigCanvas.setPointerCapture(e.pointerId);
  sigDrawing = true;
  sigLast = sigPoint(e);
  sigCtx.strokeStyle = '#16324a';
  sigCtx.lineWidth = 3;
  sigCtx.lineCap = 'round';
  sigCtx.lineJoin = 'round';
  sigCtx.beginPath();
  sigCtx.moveTo(sigLast.x, sigLast.y);
  sigCtx.lineTo(sigLast.x + 0.1, sigLast.y + 0.1);
  sigCtx.stroke();
  sigHasDrawing = true;
  updateSigConfirm();
});
sigCanvas.addEventListener('pointermove', (e) => {
  if (!sigDrawing || !sigLast) return;
  const p = sigPoint(e);
  sigCtx.beginPath();
  sigCtx.moveTo(sigLast.x, sigLast.y);
  sigCtx.lineTo(p.x, p.y);
  sigCtx.stroke();
  sigLast = p;
});
const stopSigDraw = () => { sigDrawing = false; sigLast = null; };
sigCanvas.addEventListener('pointerup', stopSigDraw);
sigCanvas.addEventListener('pointercancel', stopSigDraw);

/** Rasterise a typed name in the Caveat handwriting font to a transparent PNG. */
async function rasteriseTypedSignature(name) {
  try { await document.fonts.load('700 84px Caveat'); } catch { /* fallback font */ }
  const meas = document.createElement('canvas').getContext('2d');
  const font = '700 84px Caveat, cursive';
  meas.font = font;
  const textW = Math.ceil(meas.measureText(name).width);
  const w = textW + 56;
  const h = 150;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.font = font;
  ctx.fillStyle = '#16324a';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 28, h / 2 + 6);
  return { dataUrl: c.toDataURL('image/png'), cw: c.width, ch: c.height };
}

sigConfirmBtn.addEventListener('click', async () => {
  if (!sigPending) return;
  let dataUrl, cw, ch;
  if (sigMode === 'draw') {
    dataUrl = sigCanvas.toDataURL('image/png');
    cw = sigCanvas.width; ch = sigCanvas.height;
  } else {
    const r = await rasteriseTypedSignature(sigNameInput.value.trim());
    dataUrl = r.dataUrl; cw = r.cw; ch = r.ch;
  }
  const { pageIndex, x, y, existingId } = sigPending;
  const st = pages[pageIndex];
  if (!st) { closeSignatureDialog(); return; }

  const aspectH = (wFrac) => wFrac * (st.widthPt / st.heightPt) * (ch / cw);

  if (existingId) {
    const anno = annoById(existingId);
    if (anno) {
      anno.image = dataUrl;
      anno.h = clamp(aspectH(anno.w), 0.02, 1 - anno.y);
      renderPageAnnotations(pageIndex);
      renderPanel();
    }
    toast('Signature updated.');
  } else {
    let w = Math.min(0.34, 1 - x);
    w = Math.max(w, 0.16);
    let h = aspectH(w);
    if (h > 0.3) { h = 0.3; w = h / ((st.widthPt / st.heightPt) * (ch / cw)); }
    const anno = {
      id: uid(), pageIndex, type: 'signature',
      x: clamp(x, 0, 1 - w), y: clamp(y - h / 2, 0, 1 - h),
      w, h, image: dataUrl,
    };
    annotations.push(anno);
    selectedId = anno.id;
    renderPageAnnotations(pageIndex);
    renderPanel();
    updateClearButton();
    setTool('select');
    toast('Signature added — drag it into place if needed.');
  }
  closeSignatureDialog();
});

/* ── Clear all ────────────────────────────────────────────────── */
$('clearAllBtn').addEventListener('click', () => {
  if (!annotations.length) return;
  if (!window.confirm(`Remove all ${annotations.length} item${annotations.length === 1 ? '' : 's'} you've added to this document?`)) return;
  if (editingId) editingId = null;
  annotations = [];
  selectedId = null;
  renderAllAnnotations();
  renderPanel();
  updateClearButton();
  updateHint();
  toast('Cleared — the page is blank again.');
});

/* ── Open buttons, drag & drop ────────────────────────────────── */
const openPicker = () => fileInput.click();
$('openBtnTop').addEventListener('click', openPicker);
$('openBtnEmpty').addEventListener('click', openPicker);
fileInput.addEventListener('change', () => {
  openFile(fileInput.files[0]);
  fileInput.value = '';
});

let dragDepth = 0;
function hasFiles(e) { return e.dataTransfer && [...e.dataTransfer.types].includes('Files'); }
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  viewer.classList.add('dragging-file');
  dropCard.classList.add('drag-hover');
});
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    viewer.classList.remove('dragging-file');
    dropCard.classList.remove('drag-hover');
  }
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  viewer.classList.remove('dragging-file');
  dropCard.classList.remove('drag-hover');
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) openFile(file);
});

/* ── Sample form ──────────────────────────────────────────────── */
async function createSampleBytes() {
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.16, 0.22);
  const muted = rgb(0.42, 0.48, 0.56);
  const accent = rgb(0.06, 0.46, 0.43);
  const lineCol = rgb(0.62, 0.68, 0.74);
  const boxBg = rgb(0.97, 0.98, 0.99);

  function field(page, label, x, labelY, w, boxH) {
    page.drawText(label, { x, y: labelY, size: 11, font: helvBold, color: ink });
    page.drawRectangle({
      x, y: labelY - boxH - 8, width: w, height: boxH,
      color: boxBg, borderColor: lineCol, borderWidth: 1,
    });
  }
  function heading(page, text, y) {
    page.drawText(text, { x: 56, y, size: 15, font: helvBold, color: accent });
    page.drawLine({ start: { x: 56, y: y - 8 }, end: { x: 556, y: y - 8 }, color: lineCol, thickness: 1 });
  }

  // ── Page 1 ──
  const p1 = doc.addPage([612, 792]);
  p1.drawText('Application Form', { x: 56, y: 730, size: 26, font: helvBold, color: ink });
  p1.drawText('Please complete all sections. Use the Text tool to type into each box,', { x: 56, y: 706, size: 11, font: helv, color: muted });
  p1.drawText('the Tick box tool for the choices below, and Sign on page 2.', { x: 56, y: 692, size: 11, font: helv, color: muted });

  heading(p1, 'Your details', 660);
  field(p1, 'Full name', 56, 632, 500, 34);
  field(p1, 'Date of birth  (dd / mm / yyyy)', 56, 568, 240, 34);
  field(p1, 'Phone number', 316, 568, 240, 34);
  field(p1, 'Email address', 56, 504, 500, 34);
  field(p1, 'Home address', 56, 440, 500, 62);
  field(p1, 'City', 56, 362, 240, 34);
  field(p1, 'Postcode / ZIP', 316, 362, 110, 34);
  field(p1, 'Country', 446, 362, 110, 34);

  heading(p1, 'Please tick all that apply', 312);
  const options = [
    'I would like to receive updates by email',
    'I have read and agree to the terms and conditions',
    'I confirm the information above is correct',
  ];
  options.forEach((opt, i) => {
    const y = 278 - i * 30;
    p1.drawRectangle({ x: 56, y, width: 15, height: 15, borderColor: ink, borderWidth: 1.2 });
    p1.drawText(opt, { x: 82, y: y + 3, size: 12, font: helv, color: ink });
  });

  field(p1, 'Anything else we should know?  (optional)', 56, 168, 500, 66);
  p1.drawText('Sample form generated in your browser — nothing was downloaded to make it.', { x: 56, y: 36, size: 9, font: helv, color: muted });

  // ── Page 2 ──
  const p2 = doc.addPage([612, 792]);
  p2.drawText('Declaration', { x: 56, y: 730, size: 26, font: helvBold, color: ink });
  heading(p2, 'Please read and sign', 688);
  const para = [
    'By signing below, you confirm that the information you have provided in this',
    'form is accurate and complete to the best of your knowledge. Please let us',
    'know as soon as possible if any of your details change.',
    '',
    'Tip: click the Sign tool, then click in the signature box — draw your',
    'signature, or type your name to have it written in handwriting.',
  ];
  para.forEach((line, i) => {
    p2.drawText(line, { x: 56, y: 656 - i * 20, size: 12, font: helv, color: ink });
  });

  field(p2, 'Signature', 56, 500, 360, 72);
  field(p2, 'Date', 436, 500, 120, 72);
  field(p2, 'Printed name', 56, 392, 500, 34);

  p2.drawText('Thank you!', { x: 56, y: 300, size: 15, font: helvBold, color: accent });
  p2.drawText('When you\u2019re finished, press “Download filled PDF” at the top right.', { x: 56, y: 278, size: 11, font: helv, color: muted });

  return doc.save();
}

$('sampleBtn').addEventListener('click', async () => {
  try {
    toast('Creating your sample form…');
    const bytes = await createSampleBytes();
    await loadDocument(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), 'sample-form.pdf');
  } catch (err) {
    console.error(err);
    toast('The sample form couldn\u2019t be created. Please try opening a PDF instead.', true);
  }
});

/* ── Export ─────────────────────────────────────────────────────
   Coordinate flip (the classic bug, spelled out):
   • The on-screen overlay uses fractions from the TOP-left of the page:
       xFrac: 0 = left edge, 1 = right edge
       yFrac: 0 = top edge,  1 = bottom edge
   • PDF (pdf-lib) uses points from the BOTTOM-left:
       xPdf grows right, yPdf grows up from the bottom.
   So for a box at (x, y) with size (w, h) in fractions on a page of
   W×H points:
       xPdf        = x * W
       widthPt     = w * W
       heightPt    = h * H
       yPdf(bottom) = H − (y * H + heightPt)   ← the flip
   Text is drawn line-by-line from the top of its box downwards,
   converting each line's distance-from-top back into a pdf-lib
   baseline y the same way. Images and tick marks use
   yPdf(bottom) directly as their bottom-left corner.
───────────────────────────────────────────────────────────────── */
function hexToRgbLib(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '#111111');
  const n = m ? parseInt(m[1], 16) : 0x111111;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const PDF_FONT_KEYS = {
  sans: { regular: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold, italic: StandardFonts.HelveticaOblique, boldItalic: StandardFonts.HelveticaBoldOblique },
  serif: { regular: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold, italic: StandardFonts.TimesRomanItalic, boldItalic: StandardFonts.TimesRomanBoldItalic },
  mono: { regular: StandardFonts.Courier, bold: StandardFonts.CourierBold, italic: StandardFonts.CourierOblique, boldItalic: StandardFonts.CourierBoldOblique },
};

const fontCache = new Map();
async function pdfFont(fonts, family, bold, italic) {
  const fam = PDF_FONT_KEYS[family] || PDF_FONT_KEYS.sans;
  const key = bold && italic ? fam.boldItalic : bold ? fam.bold : italic ? fam.italic : fam.regular;
  if (!fontCache.has(key)) fontCache.set(key, await fonts.embedFont(key));
  return fontCache.get(key);
}

/** Greedy word-wrap to a pixel/point width using the real font metrics. */
function wrapTextToWidth(text, font, size, maxWidth) {
  const lines = [];
  const widthOf = (s) => font.widthOfTextAtSize(s, size);
  for (const paragraph of String(text).split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (const word of words) {
      // split words longer than a whole line, character by character
      let rest = word;
      while (widthOf(rest) > maxWidth && rest.length > 1) {
        let cut = rest.length;
        while (cut > 1 && widthOf(rest.slice(0, cut)) > maxWidth) cut--;
        const head = rest.slice(0, cut);
        if (line) { lines.push(line); line = ''; }
        lines.push(head);
        rest = rest.slice(cut);
      }
      const candidate = line ? `${line} ${rest}` : rest;
      if (widthOf(candidate) <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = rest;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

downloadBtn.addEventListener('click', async () => {
  if (!pdfJsDoc || !originalBytes) return;
  if (editingId) commitEditing();
  fontCache.clear(); // embedded fonts belong to a single PDFDocument
  const originalLabel = downloadBtn.innerHTML;
  downloadBtn.disabled = true;
  downloadBtn.textContent = 'Preparing your PDF…';
  try {
    const doc = await PDFDocument.load(originalBytes.slice());
    const black = rgb(0.13, 0.19, 0.25);

    for (let i = 0; i < doc.getPageCount(); i++) {
      const page = doc.getPage(i);
      const { width: W, height: H } = page.getSize(); // points, origin bottom-left
      const pageAnnos = annotations.filter((a) => a.pageIndex === i);
      for (const a of pageAnnos) {
        const xPdf = a.x * W;
        const wPt = a.w * W;
        const hPt = a.h * H;
        const yPdfBottom = H - (a.y * H + hPt); // ← the flip

        if (a.type === 'text') {
          if (!a.text || !a.text.trim()) continue;
          const font = await pdfFont(doc, a.fontFamily, a.bold, a.italic);
          const size = a.fontSize;
          const pad = 2;
          const innerW = Math.max(10, wPt - pad * 2);
          const lines = wrapTextToWidth(a.text, font, size, innerW);
          const lineHeight = size * 1.22;
          const color = hexToRgbLib(a.color);
          lines.forEach((line, li) => {
            const distFromTop = a.y * H + pad + li * lineHeight;
            // baseline sits one ascent below the line's top edge
            const baselineY = H - distFromTop - size * 0.85;
            const lineW = font.widthOfTextAtSize(line, size);
            let lx = xPdf + pad;
            if (a.align === 'center') lx = xPdf + pad + Math.max(0, (innerW - lineW) / 2);
            else if (a.align === 'right') lx = xPdf + pad + Math.max(0, innerW - lineW);
            page.drawText(line, { x: lx, y: baselineY, size, font, color });
          });
        } else if (a.type === 'checkbox') {
          // Just the tick — the form's printed box is already on the page,
          // so no rectangle is drawn here. Unchecked ticks draw nothing.
          // Tick shape in PDF coords (origin bottom-left, yPdfBottom is the
          // box's bottom edge): short arm down-in to the vertex, then a
          // long arm up-and-out — the mirror of the on-screen ✓.
          if (a.checked) {
            const sw = Math.max(1.2, wPt * 0.13);
            const vx = xPdf + wPt * 0.42, vy = yPdfBottom + hPt * 0.22; // vertex (low)
            page.drawLine({ start: { x: xPdf + wPt * 0.20, y: yPdfBottom + hPt * 0.46 }, end: { x: vx, y: vy }, color: black, thickness: sw });
            page.drawLine({ start: { x: vx, y: vy }, end: { x: xPdf + wPt * 0.82, y: yPdfBottom + hPt * 0.80 }, color: black, thickness: sw });
          }
        } else if (a.type === 'signature' && a.image) {
          const imgBytes = dataUrlToBytes(a.image);
          let image;
          try { image = await doc.embedPng(imgBytes); }
          catch { image = await doc.embedJpg(imgBytes); }
          page.drawImage(image, { x: xPdf, y: yPdfBottom, width: wPt, height: hPt });
        }
      }
    }

    const out = await doc.save();
    const blob = new Blob([out], { type: 'application/pdf' });
    const base = currentFileName.replace(/\.pdf$/i, '');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${base}_filled.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(annotations.length
      ? `Downloaded “${base}_filled.pdf” with your entries filled in.`
      : 'Downloaded a clean copy — add some text, ticks or a signature first if you\u2019d like them in there.');
  } catch (err) {
    console.error(err);
    toast('The filled PDF couldn\u2019t be created. Your original is unchanged — please try again.', true);
  } finally {
    downloadBtn.disabled = !pdfJsDoc;
    downloadBtn.innerHTML = originalLabel;
  }
});

/* ── Save / reopen project (.pdfedit.json) ──────────────────────
   A project file is the ORIGINAL PDF (base64) plus your editable
   annotations, in one JSON file — so you can close the tool, reopen
   the project later, and keep fixing typos. This is deliberately
   different from "Download filled PDF", which bakes everything in
   and is the finished copy for sending/printing. */
const PROJECT_APP = 'pdf-form-filler';
const PROJECT_KIND = 'project';
const PROJECT_VERSION = 1;

function originalBaseName() {
  return currentFileName.replace(/\.pdfedit\.json$/i, '').replace(/\.pdf$/i, '') || 'document';
}

/** Chunked encode — never spread a whole file into fromCharCode args. */
function bytesToBase64(bytes) {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(String(b64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function sanitizeAnnotation(raw, pageCount, seenIds) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type;
  if (type !== 'text' && type !== 'checkbox' && type !== 'signature') return null;
  const pageIndex = Number(raw.pageIndex);
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pageCount) return null;
  let { x, y, w, h } = raw;
  if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  w = clamp(w, 0.01, 1);
  h = clamp(h, 0.008, 1);
  x = clamp(x, 0, 1 - w);
  y = clamp(y, 0, 1 - h);
  let id = typeof raw.id === 'string' && raw.id ? raw.id : uid();
  if (seenIds.has(id)) id = uid();
  seenIds.add(id);
  const clean = { id, pageIndex, type, x, y, w, h };
  if (type === 'text') {
    const fs = Number(raw.fontSize);
    clean.text = typeof raw.text === 'string' ? raw.text : '';
    clean.fontSize = Number.isFinite(fs) ? clamp(fs, MIN_FONT, MAX_FONT) : 14;
    clean.fontFamily = FONT_SCREEN[raw.fontFamily] ? raw.fontFamily : 'sans';
    clean.color = typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#111111';
    clean.bold = !!raw.bold;
    clean.italic = !!raw.italic;
    clean.align = ['left', 'center', 'right'].includes(raw.align) ? raw.align : 'left';
  } else if (type === 'checkbox') {
    clean.checked = !!raw.checked;
  } else {
    if (typeof raw.image !== 'string' || !raw.image.startsWith('data:image/')) return null;
    clean.image = raw.image;
  }
  return clean;
}

async function pdfBytesLookValid(bytes) {
  try {
    const tmp = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
    const n = tmp.numPages;
    if (tmp.destroy) { try { await tmp.destroy(); } catch { /* ignore */ } }
    return n > 0;
  } catch {
    return false;
  }
}

saveProjectBtn.addEventListener('click', async () => {
  if (!pdfJsDoc || !originalBytes) return;
  if (editingId) commitEditing(); // make sure the latest typing is in the save
  const base = originalBaseName();
  const label = saveProjectBtn.textContent;
  saveProjectBtn.disabled = true;
  saveProjectBtn.textContent = 'Saving…';
  try {
    const project = {
      app: PROJECT_APP,
      kind: PROJECT_KIND,
      version: PROJECT_VERSION,
      fileName: `${base}.pdf`,
      savedAt: new Date().toISOString(),
      pdfBase64: bytesToBase64(originalBytes),
      annotations,
    };
    const blob = new Blob([JSON.stringify(project)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${base}.pdfedit.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(`Saved “${base}.pdfedit.json” — reopen it any time to keep editing. That file keeps your edits editable; “Download filled PDF” is the finished copy for sending or printing.`, false, 6500);
  } catch (err) {
    console.error(err);
    toast('Your project couldn\u2019t be saved — your work on screen is unchanged. Please try again.', true);
  } finally {
    saveProjectBtn.disabled = !pdfJsDoc;
    saveProjectBtn.textContent = label;
  }
});

async function openProjectFile(file) {
  // Everything is validated and decoded BEFORE the current document is
  // touched, so a bad project file leaves your work exactly as it was.
  let text;
  try {
    text = await file.text();
  } catch {
    toast('That project file couldn\u2019t be read. Your current document is unchanged.', true);
    return;
  }
  let project;
  try {
    project = JSON.parse(text);
  } catch {
    toast('That project file looks damaged — it couldn\u2019t be read. Your current document is unchanged.', true);
    return;
  }
  if (!project || typeof project !== 'object' || project.app !== PROJECT_APP || project.kind !== PROJECT_KIND) {
    toast('That doesn\u2019t look like a saved PDF Form Filler project. Your current document is unchanged.', true);
    return;
  }
  if (typeof project.version !== 'number' || !Number.isFinite(project.version)) {
    toast('That project file looks damaged — it couldn\u2019t be read. Your current document is unchanged.', true);
    return;
  }
  if (project.version > PROJECT_VERSION) {
    toast(`This project was saved by a newer version of PDF Form Filler (version ${project.version}). Please update the tool, then open it again. Your current document is unchanged.`, true, 6500);
    return;
  }
  if (project.version !== PROJECT_VERSION) {
    toast('That project file looks damaged — it couldn\u2019t be read. Your current document is unchanged.', true);
    return;
  }
  if (typeof project.pdfBase64 !== 'string' || !project.pdfBase64.trim()) {
    toast('That project file is missing its PDF — it looks damaged. Your current document is unchanged.', true);
    return;
  }
  if (project.annotations !== undefined && !Array.isArray(project.annotations)) {
    toast('That project file looks damaged — it couldn\u2019t be read. Your current document is unchanged.', true);
    return;
  }
  let pdfBytes;
  try {
    pdfBytes = base64ToBytes(project.pdfBase64);
  } catch {
    toast('That project file looks damaged — its PDF couldn\u2019t be decoded. Your current document is unchanged.', true);
    return;
  }
  if (!pdfBytes.length || !(await pdfBytesLookValid(pdfBytes))) {
    toast('That project file looks damaged — the PDF inside it couldn\u2019t be opened. Your current document is unchanged.', true);
    return;
  }
  let fileName = typeof project.fileName === 'string' ? project.fileName.replace(/[\\/]/g, '').trim() : '';
  fileName = fileName.replace(/\.pdfedit\.json$/i, '');
  if (!fileName) fileName = 'document.pdf';
  else if (!/\.pdf$/i.test(fileName)) fileName = `${fileName}.pdf`;

  const buffer = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength);
  await loadDocument(buffer, fileName);
  if (!pdfJsDoc) {
    toast('That project file couldn\u2019t be opened. Please try again.', true);
    return;
  }
  const seenIds = new Set();
  const restored = [];
  let dropped = 0;
  for (const raw of project.annotations || []) {
    const clean = sanitizeAnnotation(raw, pages.length, seenIds);
    if (clean) restored.push(clean);
    else dropped++;
  }
  annotations = restored;
  selectedId = null;
  editingId = null;
  renderAllAnnotations();
  renderPanel();
  updateClearButton();
  updateEntriesCount();
  updateHint();
  const noun = restored.length === 1 ? 'entry' : 'entries';
  toast(`Project restored — ${restored.length} ${noun} back, keep editing.${dropped ? ` (${dropped} damaged entr${dropped === 1 ? 'y was' : 'ies were'} skipped.)` : ''} When you\u2019re finished, Download filled PDF gives you the finished copy.`, false, 6500);
}

/* ── Init ─────────────────────────────────────────────────────── */
zoomGroup.hidden = true;
document.body.dataset.tool = 'select';
renderPanel();
updateHint();
updateClearButton();
// Warm up the handwriting font so typed signatures render crisply.
if (document.fonts && document.fonts.load) {
  document.fonts.load('700 84px Caveat').catch(() => {});
}
