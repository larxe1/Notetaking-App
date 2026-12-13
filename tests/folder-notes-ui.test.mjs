import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// ═══════════════════════════════════════════════════════════════════════════
// Browser-global mock harness (installed BEFORE importing app modules)
// ═══════════════════════════════════════════════════════════════════════════

function createMockLocalStorage() {
  const store = new Map();
  return {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
  };
}

function createMockElement(id = '') {
  const classes = new Set();
  const listeners = new Map();
  const attrs = new Map();
  const styleProps = new Map();
  let _scrollIntoViewCalls = [];

  const el = {
    id,
    tagName: 'DIV',
    innerHTML: '',
    outerHTML: `<div id="${id}"></div>`,
    textContent: '',
    value: '',
    disabled: false,
    hidden: false,
    title: '',
    scrollTop: 0,
    scrollHeight: 800,
    clientHeight: 600,
    offsetTop: 0,
    offsetHeight: 0,
    offsetWidth: 400,
    dataset: {},
    children: [],
    childNodes: [],
    firstChild: null,
    parentNode: null,
    parentElement: null,
    style: {
      display: '',
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      removeProperty(k) { styleProps.delete(k); },
    },
    classList: {
      _set: classes,
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(name) { return classes.has(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name); return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return !!force;
      },
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    removeAttribute(k) { attrs.delete(String(k)); },
    hasAttribute(k) { return attrs.has(String(k)); },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, capture: !!(opts === true || opts?.capture) });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.findIndex(item => item.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    async dispatchEvent(ev) {
      const list = [...(listeners.get(ev?.type) || [])];
      for (const item of list) await item.fn(ev);
      return true;
    },
    scrollTo(arg) {
      if (arg && typeof arg === 'object' && typeof arg.top === 'number') {
        el.scrollTop = arg.top;
      }
    },
    focus() { mockDocument.activeElement = el; },
    blur() { if (mockDocument.activeElement === el) mockDocument.activeElement = null; },
    remove() {},
    appendChild(child) { el.children.push(child); child.parentElement = el; return child; },
    removeChild(child) { return child; },
    insertBefore(node) { return node; },
    replaceWith() {},
    scrollIntoView(opts) { _scrollIntoViewCalls.push(opts); },
    _getScrollIntoViewCalls() { return _scrollIntoViewCalls; },
    _resetScrollIntoViewCalls() { _scrollIntoViewCalls = []; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 }; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains(other) { return other === el || el.children.includes(other); },
    getContext() { return { font: '', measureText: () => ({ width: 50 }) }; },
    _listeners: listeners,
    _styleProps: styleProps,
  };
  return el;
}

const domElements = new Map();
const docListeners = new Map();
const winListeners = new Map();

function getOrCreateEl(id) {
  if (!domElements.has(id)) domElements.set(id, createMockElement(id));
  return domElements.get(id);
}

const mockLocalStorage = createMockLocalStorage();
globalThis.localStorage = mockLocalStorage;

const mockDocument = {
  visibilityState: 'visible',
  activeElement: null,
  documentElement: createMockElement('html'),
  body: createMockElement('body'),
  getElementById(id) { return getOrCreateEl(id); },
  createElement(tag) {
    const el = createMockElement('');
    el.tagName = String(tag || 'DIV').toUpperCase();
    return el;
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener(type, fn, opts) {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push({ fn, capture: !!(opts === true || opts?.capture) });
  },
  removeEventListener(type, fn) {
    const list = docListeners.get(type);
    if (!list) return;
    const idx = list.findIndex(item => item.fn === fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  async _dispatch(type, ev = {}) {
    const eventObj = {
      type,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      defaultPrevented: false,
      propagationStopped: false,
      ...ev,
    };
    const list = [...(docListeners.get(type) || [])];
    for (const item of list) await item.fn(eventObj);
    return eventObj;
  },
};
globalThis.document = mockDocument;

const mockWindow = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_KEY: 'mock-anon-key',
    GOOGLE_CLIENT_ID: '',
  },
  innerWidth: 1280,
  innerHeight: 800,
  location: { search: '', href: 'http://localhost/' },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = winListeners.get(type);
    if (!list) return;
    const idx = list.findIndex(item => item.fn === fn || item === fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  async dispatchEvent(ev) {
    const list = [...(winListeners.get(ev?.type) || [])];
    for (const fn of list) await (typeof fn === 'function' ? fn(ev) : fn.fn(ev));
    return true;
  },
  getSelection() {
    return { isCollapsed: true, toString: () => '', removeAllRanges() {}, addRange() {} };
  },
};
globalThis.window = mockWindow;
globalThis.location = mockWindow.location;

Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true, userAgent: 'node-test' },
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'crypto', {
  value: webcrypto,
  writable: true,
  configurable: true,
});

globalThis.BroadcastChannel = class MockBroadcastChannel {
  constructor(name) { this.name = name; }
  postMessage() {}
  close() {}
};
globalThis.fetch = async () => ({ ok: true, status: 204, async json() { return {}; } });
if (typeof globalThis.Event === 'undefined') {
  globalThis.Event = class MockEvent { constructor(type) { this.type = type; } };
}
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  };
}
if (typeof globalThis.MutationObserver === 'undefined') {
  globalThis.MutationObserver = class MockMutationObserver {
    observe() {}
    disconnect() {}
    takeRecords() { return []; }
  };
}
if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}

const origSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay = 0, ...args) => {
  const h = origSetTimeout(fn, delay, ...args);
  h?.unref?.();
  return h;
};
const origSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, delay = 0, ...args) => {
  const h = origSetInterval(fn, delay, ...args);
  h?.unref?.();
  return h;
};

function createSupabaseClientMock() {
  return {
    from() {
      const builder = {
        select() { return builder; },
        upsert() { return builder; },
        update() { return builder; },
        insert() { return builder; },
        delete() { return builder; },
        eq() { return builder; },
        neq() { return builder; },
        in() { return builder; },
        order() { return builder; },
        range() { return builder; },
        limit() { return builder; },
        maybeSingle() { return builder; },
        single() { return builder; },
        then(onFulfilled, onRejected) {
          return Promise.resolve({ data: [], error: null }).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
    async rpc() { return { data: null, error: null }; },
    channel() {
      const ch = { on() { return ch; }, subscribe() { return ch; } };
      return ch;
    },
  };
}
globalThis.supabase = { createClient: () => createSupabaseClientMock() };
mockWindow.supabase = globalThis.supabase;

// Pre-seed required DOM elements before importing modules
[
  'viewer-wrap', 'content-area', 'folder-doc-viewer', 'folder-doc-toolbar',
  'folder-doc-editor', 'folder-doc-title', 'folder-doc-save-lbl',
  'folder-doc-ref-pill', 'folder-doc-zoom-ctrl', 'btn-folder-zout',
  'folder-zoom-lbl', 'btn-folder-zin', 'notepad-panel', 'btn-notepad',
  'np-editor', 'np-digest-editor', 'np-save-lbl', 'toast',
  'casebar-info', 'casebar-title', 'casebar-meta', 'canvas-scroll',
  'pg-total', 'pg-input', 'zoom-lbl',
].forEach(id => getOrCreateEl(id));

const { S } = await import('../src/state.js');
const viewerMod = await import('../src/viewer.js');
const notepadMod = await import('../src/notepad.js');

const wait = (ms) => new Promise(r => origSetTimeout(r, ms));

describe('Task 3: HTML, CSS, Folder Mode/Zoom & Notepad Guard', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
    domElements.forEach((el) => {
      el.classList._set.clear();
      el.innerHTML = '';
      el.textContent = '';
      el.children = [];
      el._styleProps.clear();
      el.style.display = '';
      el._resetScrollIntoViewCalls();
    });
    mockDocument.activeElement = null;
    S.curPDF = null;
    S.folders = [];
    S.subjects = [];
    S.selectedIds = new Set();
    S.activeFolderId = null;
  });

  it('index.html removes #btn-group-notes while preserving group notes context/panel and adding Task 3 hooks', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.equal(html.includes('btn-group-notes'), false, '#btn-group-notes must be removed from index.html');
    assert.match(html, /id="subj-ctx-group-notes"/);
    assert.match(html, /id="group-notes-panel"/);
    assert.match(html, /id="subj-ctx-ref-pdf"/);
    assert.match(html, /id="folder-doc-ref-pill"/);
    assert.match(html, /id="folder-doc-zoom-ctrl"/);
    assert.match(html, /id="btn-folder-zout"/);
    assert.match(html, /id="folder-zoom-lbl"[^>]*>100%<\//);
    assert.match(html, /id="btn-folder-zin"/);

    // #ann-backlinks-section directly inside #ann-panel above #ann-notes
    const annPanelIdx = html.indexOf('id="ann-panel"');
    const backlinksIdx = html.indexOf('id="ann-backlinks-section"');
    const annNotesIdx = html.indexOf('id="ann-notes"');
    assert.ok(annPanelIdx >= 0 && backlinksIdx > annPanelIdx && annNotesIdx > backlinksIdx,
      '#ann-backlinks-section must appear inside #ann-panel above #ann-notes');

    // #mo-ref-pdf modal and all child IDs
    for (const id of [
      'mo-ref-pdf',
      'ref-pdf-modal-title',
      'ref-pdf-modal-subtitle',
      'ref-pdf-search',
      'ref-pdf-scope-toggle',
      'ref-pdf-list',
      'ref-pdf-clear-btn',
      'ref-pdf-close-btn',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `Missing #${id} in index.html`);
    }

    // #folder-doc-editor should not hardcode inline font-size/padding that override --folder-zoom
    const edMatch = html.match(/<div[^>]*id="folder-doc-editor"[^>]*>/);
    assert.ok(edMatch, '#folder-doc-editor tag found');
    assert.equal(/style="[^"]*font-size\s*:/i.test(edMatch[0]), false, '#folder-doc-editor must not have inline font-size');
    assert.equal(/style="[^"]*padding\s*:/i.test(edMatch[0]), false, '#folder-doc-editor must not have inline padding');
  });

  it('src/style.css defines .mode-folder-doc hiding rules, --folder-zoom scaling without transform:scale, and codal-ref styles', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src', 'style.css'), 'utf8');
    const hiddenInFolderMode = [
      '#btn-notepad',
      '#btn-theme-toggle',
      '#pg-info',
      '#btn-swap-panes',
      '#btn-toc',
      '#btn-tags',
      '#btn-ocr-pdf',
      '#btn-copy-pdf-text',
      '#btn-copy-pdf-instr',
      '#btn-copy-pages',
      '#btn-perplexity-digest',
      '#btn-gemini-digest',
      '#btn-bulk-annotate',
      '.casebar__actions .tb-sep',
    ];
    for (const sel of hiddenInFolderMode) {
      assert.ok(
        css.includes(`.mode-folder-doc ${sel}`) || css.includes(`mode-folder-doc`),
        `Expected .mode-folder-doc rule for ${sel}`
      );
      assert.ok(css.includes(`.mode-folder-doc ${sel}`), `Expected explicit .mode-folder-doc ${sel} rule`);
    }

    assert.match(css, /--folder-zoom/);
    assert.match(css, /calc\(\s*16px\s*\*\s*var\(--folder-zoom/);
    assert.match(css, /calc\(\s*800px\s*\*\s*clamp\(\s*0\.85\s*,\s*var\(--folder-zoom/);
    // Ensure no #folder-doc-editor rule block uses transform: scale(
    const editorBlocks = [...css.matchAll(/#folder-doc-editor\s*\{([^}]*)\}/g)].map(m => m[1]);
    assert.ok(editorBlocks.length >= 1, 'Expected at least one #folder-doc-editor rule block');
    assert.equal(editorBlocks.some(body => /transform\s*:\s*scale\(/i.test(body)), false);

    for (const token of [
      '#folder-doc-zoom-ctrl',
      '#folder-doc-ref-pill',
      '::highlight(codal-ref)',
      '.codal-ref-card',
      '.codal-par-hit',
      '.ann-backlinks',
      '.note-topic-chip',
      '.folder-ref-flash',
    ]) {
      assert.ok(css.includes(token), `Missing CSS rule for ${token}`);
    }
  });

  it('applyFolderDocZoom clamps 0.7..1.8, updates --folder-zoom & #folder-zoom-lbl, persists, and does not mutate editor HTML', () => {
    assert.equal(typeof viewerMod.applyFolderDocZoom, 'function', 'applyFolderDocZoom must be exported');
    const fdv = getOrCreateEl('folder-doc-viewer');
    const lbl = getOrCreateEl('folder-zoom-lbl');
    const ed = getOrCreateEl('folder-doc-editor');
    const originalHtml = '<p>Article 2219 allows moral damages.</p>';
    ed.innerHTML = originalHtml;

    assert.equal(viewerMod.applyFolderDocZoom(0.4), 0.7);
    assert.equal(fdv.style.getPropertyValue('--folder-zoom'), '0.7');
    assert.equal(lbl.textContent, '70%');
    assert.equal(mockLocalStorage.getItem('folder_doc_zoom_v1'), '0.7');

    assert.equal(viewerMod.applyFolderDocZoom(2.5), 1.8);
    assert.equal(fdv.style.getPropertyValue('--folder-zoom'), '1.8');
    assert.equal(lbl.textContent, '180%');
    assert.equal(mockLocalStorage.getItem('folder_doc_zoom_v1'), '1.8');

    assert.equal(viewerMod.applyFolderDocZoom(1.24), 1.2);
    assert.equal(lbl.textContent, '120%');

    // persist: false leaves storage unchanged
    assert.equal(viewerMod.applyFolderDocZoom(1.0, { persist: false }), 1);
    assert.equal(mockLocalStorage.getItem('folder_doc_zoom_v1'), '1.2');
    assert.equal(ed.innerHTML, originalHtml);
  });

  it('openFolderDoc toggles mode-folder-doc, restores zoom, handles button + Ctrl+/-/0 + Ctrl+wheel zoom even with editor focus, and closeActivePDF clears mode', async () => {
    mockLocalStorage.setItem('folder_doc_zoom_v1', '1.3');
    const fold = { id: 'fold_1', name: 'Damages', subject_id: 'subj_1', notes: '<p>Art. 2205</p>' };
    S.folders = [fold];
    S.subjects = [{ id: 'subj_1', name: 'Torts' }];

    await viewerMod.openFolderDoc(fold);

    const wrap = getOrCreateEl('viewer-wrap');
    const fdv = getOrCreateEl('folder-doc-viewer');
    const ed = getOrCreateEl('folder-doc-editor');
    const lbl = getOrCreateEl('folder-zoom-lbl');

    assert.equal(wrap.classList.contains('mode-folder-doc'), true);
    assert.equal(fdv.style.getPropertyValue('--folder-zoom'), '1.3');
    assert.equal(lbl.textContent, '130%');

    // Button zoom in / out / click label to reset
    await getOrCreateEl('btn-folder-zin').dispatchEvent({ type: 'click' });
    assert.equal(lbl.textContent, '140%');
    await getOrCreateEl('btn-folder-zout').dispatchEvent({ type: 'click' });
    assert.equal(lbl.textContent, '130%');
    await lbl.dispatchEvent({ type: 'click' });
    assert.equal(lbl.textContent, '100%');

    // Ctrl+ / Ctrl- / Ctrl+0 even when #folder-doc-editor has focus
    ed.focus();
    const evPlus = await mockDocument._dispatch('keydown', { ctrlKey: true, key: '=', code: 'Equal' });
    assert.equal(evPlus.defaultPrevented, true);
    assert.equal(lbl.textContent, '110%');

    const evMinus = await mockDocument._dispatch('keydown', { ctrlKey: true, key: '-', code: 'Minus' });
    assert.equal(evMinus.defaultPrevented, true);
    assert.equal(lbl.textContent, '100%');

    await getOrCreateEl('btn-folder-zin').dispatchEvent({ type: 'click' });
    assert.equal(lbl.textContent, '110%');
    const evZero = await mockDocument._dispatch('keydown', { ctrlKey: true, key: '0', code: 'Digit0' });
    assert.equal(evZero.defaultPrevented, true);
    assert.equal(lbl.textContent, '100%');

    // Ctrl+wheel on #folder-doc-viewer
    let wheelPrevented = false;
    await fdv.dispatchEvent({
      type: 'wheel',
      ctrlKey: true,
      deltaY: -100,
      preventDefault() { wheelPrevented = true; },
    });
    assert.equal(wheelPrevented, true);
    assert.equal(lbl.textContent, '110%');

    // closeActivePDF removes mode-folder-doc
    await viewerMod.closeActivePDF();
    assert.equal(wrap.classList.contains('mode-folder-doc'), false);
  });

  it('openFolderDocAtSnippet scrolls to matching block, flashes .folder-ref-flash transiently, and preserves editor innerHTML', async () => {
    assert.equal(typeof viewerMod.openFolderDocAtSnippet, 'function', 'openFolderDocAtSnippet must be exported');
    const block0 = createMockElement('');
    block0.tagName = 'P';
    block0.textContent = 'General overview of obligations.';
    const block1 = createMockElement('');
    block1.tagName = 'LI';
    block1.textContent = 'Under Article 2205(1), actual damages include loss of earning capacity.';

    const ed = getOrCreateEl('folder-doc-editor');
    const originalHtml = '<p>General overview of obligations.</p><ul><li>Under Article 2205(1), actual damages include loss of earning capacity.</li></ul>';
    ed.querySelectorAll = (sel) => {
      if (String(sel).includes('li')) return [block0, block1];
      return [];
    };

    const fold = { id: 'fold_2', name: 'Earning Capacity', subject_id: 'subj_1', notes: originalHtml };
    S.folders = [fold];

    await viewerMod.openFolderDocAtSnippet(fold, 'Article 2205(1), actual damages', 1);

    assert.equal(block1._getScrollIntoViewCalls().length, 1);
    assert.equal(block1.classList.contains('folder-ref-flash'), true);
    assert.equal(ed.innerHTML, originalHtml);

    // Typing immediately during the 2.4s flash window must strip .folder-ref-flash BEFORE saving innerHTML
    await ed.dispatchEvent({ type: 'input' });
    assert.equal(block1.classList.contains('folder-ref-flash'), false, 'input must clear folder-ref-flash before reading innerHTML');
    assert.equal(block1.hasAttribute('class'), false);
    assert.ok(!String(fold.notes || '').includes('folder-ref-flash'));
    assert.ok(!String(mockLocalStorage.getItem('local_folder_notes_fold_2') || '').includes('folder-ref-flash'));

    // Re-trigger flash and verify automatic 2.4s timer cleanup still works cleanly
    await viewerMod.openFolderDocAtSnippet(fold, 'Article 2205(1), actual damages', 1);
    assert.equal(block1.classList.contains('folder-ref-flash'), true);
    await wait(2450);
    assert.equal(block1.classList.contains('folder-ref-flash'), false);
    assert.equal(block1.hasAttribute('class'), false);
    assert.equal(ed.innerHTML, originalHtml);
  });

  it('#btn-notepad and openNotepad block opening #notepad-panel when S.curPDF is null', async () => {
    notepadMod.initNotepad();
    const panel = getOrCreateEl('notepad-panel');
    const btn = getOrCreateEl('btn-notepad');
    const toastEl = getOrCreateEl('toast');

    S.curPDF = null;
    await btn.dispatchEvent({ type: 'click' });
    assert.equal(panel.classList.contains('open'), false, '#notepad-panel must stay closed when S.curPDF is null');
    assert.match(toastEl.textContent, /Open a PDF to use the PDF Notepad/i);

    // Even if somehow open, clicking #btn-notepad or calling openNotepad closes it and does not open
    panel.classList.add('open');
    await notepadMod.openNotepad('pdf_123');
    assert.equal(panel.classList.contains('open'), false);
  });
});
