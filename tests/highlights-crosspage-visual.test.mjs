import test, { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

// ═══════════════════════════════════════════════════════════════════════════
// Minimal DOM + Browser Global Harness (installed BEFORE importing app modules)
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

function matchesSingleSelector(el, sel) {
  if (!el || el.nodeType !== 1 || !sel) return false;
  sel = sel.trim();
  if (!sel) return false;

  // Handle simple compound selectors: tag, #id, .class, [attr], [attr="val"]
  const idMatches = sel.match(/#([A-Za-z0-9_-]+)/g) || [];
  for (const m of idMatches) {
    if (el.id !== m.slice(1)) return false;
  }

  const attrRegex = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
  let am;
  while ((am = attrRegex.exec(sel)) !== null) {
    const attrName = am[1].trim();
    const expected = am[2];
    let actual = null;
    if (attrName.startsWith('data-')) {
      const camel = attrName.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (camel in el.dataset && el.dataset[camel] !== undefined) {
        actual = String(el.dataset[camel]);
      } else {
        actual = el.getAttribute(attrName);
      }
    } else {
      actual = el.getAttribute(attrName);
    }
    if (expected === undefined) {
      if (actual === null) return false;
    } else {
      const unescaped = expected.replace(/\\(.)/g, '$1');
      if (actual !== unescaped) return false;
    }
  }

  const stripped = sel.replace(attrRegex, '').replace(/#[A-Za-z0-9_-]+/g, '');
  const classMatches = stripped.match(/\.([A-Za-z0-9_-]+)/g) || [];
  for (const cm of classMatches) {
    if (!el.classList.contains(cm.slice(1))) return false;
  }

  const tagMatch = stripped.match(/^([A-Za-z][A-Za-z0-9_-]*)/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
  }
  return true;
}

function matchesSelector(el, selectorList) {
  return String(selectorList)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .some(sel => {
      const parts = sel.split(/\s+/).filter(Boolean);
      if (parts.length === 1) return matchesSingleSelector(el, parts[0]);
      if (!matchesSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      let idx = parts.length - 2;
      while (cur && idx >= 0) {
        if (matchesSingleSelector(cur, parts[idx])) idx--;
        cur = cur.parentElement;
      }
      return idx < 0;
    });
}

function createMockElement(tagName = 'DIV', id = '') {
  const classes = new Set();
  const listeners = new Map();
  const attrs = new Map();
  const cssProps = new Map();

  const styleObj = {
    cssText: '',
    display: '',
    left: '',
    top: '',
    width: '',
    height: '',
    transform: '',
    setProperty(k, v) { cssProps.set(String(k), String(v)); },
    getPropertyValue(k) { return cssProps.get(String(k)) || ''; },
    removeProperty(k) { cssProps.delete(String(k)); },
    _props: cssProps,
  };

  let _textContent = '';
  let _innerHTML = '';

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    id,
    disabled: false,
    hidden: false,
    title: '',
    offsetWidth: 600,
    offsetHeight: 800,
    clientWidth: 600,
    clientHeight: 800,
    scrollTop: 0,
    dataset: {},
    children: [],
    childNodes: [],
    parentNode: null,
    parentElement: null,
    style: styleObj,
    get isConnected() {
      let cur = el;
      while (cur) {
        if (cur === mockDocument.body || cur === mockDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    get firstChild() {
      return el.childNodes[0] || null;
    },
    get className() {
      return Array.from(classes).join(' ');
    },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get textContent() {
      if (el.childNodes.length) {
        return el.childNodes.map(c => c.textContent || '').join('');
      }
      return _textContent;
    },
    set textContent(val) {
      for (const ch of el.childNodes) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      el.childNodes.length = 0;
      el.children.length = 0;
      _textContent = String(val ?? '');
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val ?? '');
      for (const ch of el.childNodes) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      el.childNodes.length = 0;
      el.children.length = 0;
      if (_innerHTML) {
        const idRe = /<([a-z][a-z0-9-]*)[^>]*\bid=["']([^"']+)["'][^>]*>/gi;
        let m;
        while ((m = idRe.exec(_innerHTML)) !== null) {
          const stub = createMockElement(m[1], m[2]);
          stub.value = '';
          el.appendChild(stub);
        }
      }
    },
    classList: {
      _set: classes,
      add(...names) { names.forEach(n => { if (n) classes.add(n); }); },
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
    setAttribute(k, v) {
      attrs.set(String(k), String(v));
      if (k === 'id') el.id = String(v);
      if (k === 'class') el.className = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        el.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      if (k === 'id') return el.id || null;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in el.dataset && el.dataset[camel] !== undefined) return String(el.dataset[camel]);
      }
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    removeAttribute(k) { attrs.delete(String(k)); },
    hasAttribute(k) { return attrs.has(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child._isFragment) {
        const items = [...child.childNodes];
        child.childNodes.length = 0;
        child.children.length = 0;
        for (const item of items) el.appendChild(item);
        return child;
      }
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = el;
      child.parentElement = el;
      if (!el.childNodes.includes(child)) el.childNodes.push(child);
      if (child.nodeType === 1 && !el.children.includes(child)) el.children.push(child);
      return child;
    },
    insertBefore(node, ref) {
      if (!ref) return el.appendChild(node);
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = el;
      node.parentElement = el;
      const idx = el.childNodes.indexOf(ref);
      if (idx >= 0) el.childNodes.splice(idx, 0, node);
      else el.childNodes.push(node);
      el.children = el.childNodes.filter(c => c.nodeType === 1);
      return node;
    },
    removeChild(child) {
      const idx = el.childNodes.indexOf(child);
      if (idx >= 0) el.childNodes.splice(idx, 1);
      const cidx = el.children.indexOf(child);
      if (cidx >= 0) el.children.splice(cidx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    remove() {
      if (el.parentNode) el.parentNode.removeChild(el);
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (cur.nodeType === 1 && matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (matchesSelector(child, selector)) results.push(child);
          walk(child);
        }
      };
      walk(el);
      return results;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const event = {
        target: el,
        currentTarget: el,
        preventDefault() {},
        stopPropagation() {},
        ...ev,
      };
      const list = [...(listeners.get(event.type) || [])];
      for (const fn of list) fn(event);
      return true;
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el });
    },
    focus() {},
    blur() {},
    scrollIntoView() {},
    scrollTo() {},
    _rect: { left: 0, top: 0, right: 600, bottom: 800, width: 600, height: 800 },
    getBoundingClientRect() { return { ...el._rect }; },
  };
  return el;
}

const mockLocalStorage = createMockLocalStorage();
globalThis.localStorage = mockLocalStorage;

const registeredById = new Map();
const docListeners = new Map();
const winListeners = new Map();

const mockHtml = createMockElement('HTML', 'html');
const mockBody = createMockElement('BODY', 'body');
mockHtml.appendChild(mockBody);

function registerEl(el) {
  if (el.id) registeredById.set(el.id, el);
  return el;
}

function getOrCreateEl(id) {
  if (registeredById.has(id)) return registeredById.get(id);
  const found = mockBody.querySelector(`#${id}`);
  if (found) {
    registeredById.set(id, found);
    return found;
  }
  const el = createMockElement('DIV', id);
  mockBody.appendChild(el);
  registeredById.set(id, el);
  return el;
}

const mockDocument = {
  visibilityState: 'visible',
  activeElement: null,
  documentElement: mockHtml,
  body: mockBody,
  getElementById(id) { return getOrCreateEl(id); },
  createElement(tag) { return createMockElement(tag, ''); },
  createDocumentFragment() {
    const frag = createMockElement('FRAGMENT', '');
    frag._isFragment = true;
    return frag;
  },
  querySelector(sel) { return mockBody.querySelector(sel); },
  querySelectorAll(sel) { return mockBody.querySelectorAll(sel); },
  createRange() {
    let targetNode = null;
    let startOffset = 0;
    let endOffset = 0;
    const r = {
      collapsed: false,
      startContainer: null,
      endContainer: null,
      startOffset: 0,
      endOffset: 0,
      selectNodeContents(node) {
        targetNode = node;
        r.startContainer = node;
        r.endContainer = node;
        startOffset = 0;
        endOffset = (node?.textContent || '').length;
        r.startOffset = startOffset;
        r.endOffset = endOffset;
        r.collapsed = false;
      },
      setStart(container, offset) {
        r.startContainer = container;
        startOffset = offset;
        r.startOffset = offset;
        if (container === targetNode && startOffset >= endOffset) r.collapsed = true;
      },
      setEnd(container, offset) {
        r.endContainer = container;
        endOffset = offset;
        r.endOffset = offset;
        if (container === targetNode && endOffset <= startOffset) r.collapsed = true;
      },
      getClientRects() {
        if (!targetNode) return [];
        if (typeof targetNode._getClientRects === 'function') {
          return targetNode._getClientRects(startOffset, endOffset);
        }
        return [targetNode.getBoundingClientRect()];
      },
      getBoundingClientRect() {
        const rects = r.getClientRects();
        if (rects.length) return rects[0];
        return targetNode ? targetNode.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      },
      toString() {
        const txt = targetNode?.textContent || '';
        return txt.slice(startOffset, endOffset);
      },
    };
    return r;
  },
  execCommand() { return true; },
  addEventListener(type, fn) {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = docListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  },
};

globalThis.document = mockDocument;
globalThis.Range = { START_TO_START: 0, START_TO_END: 1, END_TO_END: 2, END_TO_START: 3 };
globalThis.getComputedStyle = () => ({ fontSize: '14px' });

let currentSelection = {
  isCollapsed: true,
  rangeCount: 0,
  toString: () => '',
  getRangeAt() { return null; },
  removeAllRanges() { this.isCollapsed = true; this.rangeCount = 0; },
  addRange() {},
};

const mockWindow = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_KEY: 'mock-anon-key',
    GOOGLE_CLIENT_ID: '',
  },
  innerWidth: 1280,
  innerHeight: 900,
  location: { search: '', href: 'http://localhost/' },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = winListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  dispatchEvent(ev) {
    const list = [...(winListeners.get(ev?.type) || [])];
    for (const fn of list) fn(ev);
    return true;
  },
  getSelection() { return currentSelection; },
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
globalThis.BroadcastChannel = class MockBC {
  constructor() {}
  postMessage() {}
  close() {}
};
globalThis.CustomEvent = class MockCustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
globalThis.Event = class MockEvent {
  constructor(type) { this.type = type; }
};
globalThis.MutationObserver = class MockMO {
  observe() {}
  disconnect() {}
};
const _origSetTimeout = globalThis.setTimeout;
const _origSetInterval = globalThis.setInterval;
globalThis.setTimeout = (fn, delay = 0, ...args) => {
  const h = _origSetTimeout(fn, delay, ...args);
  h?.unref?.();
  return h;
};
globalThis.setInterval = (fn, delay = 0, ...args) => {
  const h = _origSetInterval(fn, delay, ...args);
  h?.unref?.();
  return h;
};

globalThis.requestAnimationFrame = (fn) => globalThis.setTimeout(fn, 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

// Mock Supabase client so dbCreateAnnotation / dbUpdateAnnColor / dbDelAnnotation succeed locally
const supabaseCalls = [];
globalThis.supabase = {
  createClient() {
    return {
      from(table) {
        const desc = { table, op: 'select', payload: null };
        const builder = {
          select() { return builder; },
          upsert(p) { desc.op = 'upsert'; desc.payload = p; return builder; },
          update(p) { desc.op = 'update'; desc.payload = p; return builder; },
          insert(p) { desc.op = 'insert'; desc.payload = p; return builder; },
          delete() { desc.op = 'delete'; return builder; },
          eq() { return builder; },
          in() { return builder; },
          order() { return builder; },
          single() { return builder; },
          maybeSingle() { return builder; },
          then(onFulfilled) {
            supabaseCalls.push(desc);
            return Promise.resolve({ data: desc.payload || [], error: null }).then(onFulfilled);
          },
        };
        return builder;
      },
      channel() {
        return { on() { return this; }, subscribe() { return this; } };
      },
      removeChannel() {},
    };
  },
};

// Import app modules AFTER mocks are installed
const { S } = await import('../src/state.js');
const {
  getRectPage,
  getAnnotationPages,
  getAnnotationRectsForPage,
  getAnnotationsForPage,
  getReadingOrderAnnotations,
  invalidateAnnotationPageIndex,
  computeAlternatingTone,
  drawPageAnnotations,
  drawAnnotation,
  openAnnPanel,
  closeAnnPanel,
  updateAnnotationColor,
  deleteAnnotation,
  getHighlightStyle,
  setHighlightStyle,
  cycleHighlightStyle,
  initHighlightStyle,
  initAnnPanel,
} = await import('../src/annotate.js');
const {
  mergeLineRects,
  collectRangeRectsForPage,
  findOverlappingAnnotationsForRange,
  onTextUp,
} = await import('../src/viewer.js');

// Helper: build a two-page DOM fixture inside #canvas-scroll
function setupTwoPageFixture() {
  // Reset body children
  mockBody.textContent = '';
  registeredById.clear();

  const canvasScroll = registerEl(createMockElement('DIV', 'canvas-scroll'));
  mockBody.appendChild(canvasScroll);

  const selMenu = registerEl(createMockElement('DIV', 'sel-menu'));
  const selConfirm = registerEl(createMockElement('BUTTON', 'sel-confirm'));
  const selCancel = registerEl(createMockElement('BUTTON', 'sel-cancel'));
  selMenu.appendChild(selConfirm);
  selMenu.appendChild(selCancel);
  mockBody.appendChild(selMenu);

  const annPanel = registerEl(createMockElement('DIV', 'ann-panel'));
  mockBody.appendChild(annPanel);

  const hlStyleBtn = registerEl(createMockElement('BUTTON', 'btn-hl-style'));
  const hlStyleLabel = createMockElement('SPAN', '');
  hlStyleLabel.className = 'hl-style-btn__label';
  hlStyleLabel.textContent = 'Soft';
  hlStyleBtn.appendChild(hlStyleLabel);
  mockBody.appendChild(hlStyleBtn);

  // Page 1: top=0..800, left=100..700 (600x800)
  // Page 2: top=840..1640, left=100..700 (600x800)
  const makePage = (pNum, topOffset) => {
    const wrap = createMockElement('DIV', `pg-wrap-${pNum}`);
    wrap.className = 'pg-wrap';
    wrap.dataset.page = String(pNum);
    wrap.offsetWidth = 600;
    wrap.offsetHeight = 800;
    wrap.clientWidth = 600;
    wrap.clientHeight = 800;
    wrap._rect = { left: 100, top: topOffset, right: 700, bottom: topOffset + 800, width: 600, height: 800 };

    const txtLayer = createMockElement('DIV', `txt-layer-${pNum}`);
    txtLayer.className = 'txt-layer';
    const annOv = createMockElement('DIV', `ann-ov-${pNum}`);
    annOv.className = 'ann-ov';
    wrap.appendChild(txtLayer);
    wrap.appendChild(annOv);
    canvasScroll.appendChild(wrap);

    return {
      rendered: true,
      txtLayerPopulated: true,
      wrap,
      txtLayer,
      annOv,
      viewport: { width: 600, height: 800 },
    };
  };

  S.mode = 'text';
  S.scale = 1.5;
  S.activeColor = '#c9a84c';
  S.curPDF = { id: 'pdf_1', name: 'Case.pdf' };
  S.annCounts = { pdf_1: 0 };
  S.annotations = [];
  S.selAnn = null;
  S.pendingSel = null;
  S.pendingEditorSel = null;
  S.pages = {
    1: makePage(1, 0),
    2: makePage(2, 840),
  };
  invalidateAnnotationPageIndex();
  supabaseCalls.length = 0;

  return { canvasScroll, selMenu, selConfirm, hlStyleBtn, hlStyleLabel };
}

function makeSpan(txtLayer, text, rect, multiClientRects = null) {
  const sp = createMockElement('SPAN', '');
  sp.textContent = text;
  sp._rect = rect;
  if (multiClientRects) {
    sp._getClientRects = () => multiClientRects;
  }
  txtLayer.appendChild(sp);
  return sp;
}

function createCrossPageRange({ startNode, endNode, intersectingNodes, clientRects, text }) {
  const intersectSet = new Set(intersectingNodes);
  return {
    collapsed: false,
    startContainer: startNode,
    endContainer: endNode,
    startOffset: 0,
    endOffset: (endNode?.textContent || '').length,
    commonAncestorContainer: mockBody,
    intersectsNode(node) {
      if (intersectSet.has(node)) return true;
      for (const n of intersectSet) {
        if (node.contains?.(n)) return true;
      }
      return false;
    },
    compareBoundaryPoints(how, otherRange) {
      // Whole-span selection by default
      if (how === Range.START_TO_START) return -1;
      if (how === Range.END_TO_END) return 1;
      return 0;
    },
    getClientRects() {
      return clientRects;
    },
    toString() {
      return text;
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// TEST SUITES
// ═══════════════════════════════════════════════════════════════════════════

describe('A. Multi-Page Rect Schema & Indexing', () => {
  beforeEach(() => setupTwoPageFixture());

  it('getRectPage, getAnnotationPages, and getAnnotationRectsForPage handle single-page, multi-page, and edge cases', () => {
    assert.equal(getRectPage({ x: 0.1, y: 0.1, w: 0.2, h: 0.02, n: 1 }, 3), 3);
    assert.equal(getRectPage({ x: 0.1, y: 0.1, w: 0.2, h: 0.02, n: 1, p: 4 }, 3), 4);
    assert.equal(getRectPage(null, 2), 2);
    assert.equal(getRectPage(null, 0), 0);

    const single = { id: 'a1', page: 2, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02, n: 1 }] };
    assert.deepEqual(getAnnotationPages(single), [2]);
    assert.equal(getAnnotationRectsForPage(single, 2).length, 1);
    assert.equal(getAnnotationRectsForPage(single, 1).length, 0);

    const multi = {
      id: 'a2',
      page: 1,
      rects: [
        { x: 0.1, y: 0.1, w: 0.5, h: 0.02, n: 1, p: 3 },
        { x: 0.1, y: 0.9, w: 0.6, h: 0.02, n: 1, p: 1 },
        { x: 0.1, y: 0.5, w: 0.4, h: 0.02, n: 1, p: 2 },
        { x: 0.1, y: 0.94, w: 0.4, h: 0.02, n: 1, p: 1 },
      ],
    };
    assert.deepEqual(getAnnotationPages(multi), [1, 2, 3]);
    assert.equal(getAnnotationRectsForPage(multi, 1).length, 2);
    assert.equal(getAnnotationRectsForPage(multi, 2).length, 1);
    assert.equal(getAnnotationRectsForPage(multi, 3).length, 1);

    // Fallback when rects is empty
    assert.deepEqual(getAnnotationPages({ id: 'a3', page: 5, rects: [] }), [5]);
    assert.deepEqual(getAnnotationPages({ id: 'a4', page: 0, rects: [] }), []);
  });

  it('indexes multi-page annotations on EVERY spanned page without duplicating in reading order', () => {
    const multi = {
      id: 'mp1',
      page: 1,
      hex_color: '#c9a84c',
      rects: [
        { x: 0.1, y: 0.92, w: 0.7, h: 0.02, n: 1, p: 1 },
        { x: 0.1, y: 0.08, w: 0.5, h: 0.02, n: 1, p: 2 },
      ],
    };
    const p2Only = {
      id: 'p2a',
      page: 2,
      hex_color: '#c9a84c',
      rects: [{ x: 0.1, y: 0.30, w: 0.5, h: 0.02, n: 1 }],
    };
    S.annotations = [p2Only, multi];
    invalidateAnnotationPageIndex();

    assert.deepEqual(getAnnotationsForPage(1).map(a => a.id), ['mp1']);
    assert.deepEqual(getAnnotationsForPage(2).map(a => a.id).sort(), ['mp1', 'p2a']);
    // Reading order contains each annotation exactly once, ordered by starting page
    assert.deepEqual(getReadingOrderAnnotations().map(a => a.id), ['mp1', 'p2a']);
  });
});

describe('B. Cross-Page Selection Helpers, Anti-Wrapper Guard & Overlap Detection', () => {
  beforeEach(() => setupTwoPageFixture());

  it('mergeLineRects merges adjacent same-line rects and preserves distinct lines', () => {
    const merged = mergeLineRects([
      { x: 100, y: 20, w: 50, h: 16 },
      { x: 158, y: 21, w: 60, h: 15 },
      { x: 100, y: 46, w: 90, h: 16 },
    ]);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].x, 100);
    assert.equal(merged[0].w, 118); // 158+60 - 100
    assert.equal(merged[1].y, 46);
  });

  it('collectRangeRectsForPage clamps to page wrap and rejects giant container/wrapper rects', () => {
    const pg1 = S.pages[1];
    const wr1 = pg1.wrap.getBoundingClientRect(); // left=100..700, top=0..800

    // Span 1: normal line rect extending slightly past right edge (should clamp to 700)
    const sp1 = makeSpan(pg1.txtLayer, 'Holding of the Court', {
      left: 160, top: 740, right: 740, bottom: 758, width: 580, height: 18,
    });
    // Span 2: giant wrapper rect (> 35% of 800 = 280px) — MUST be rejected
    const spGiant = makeSpan(pg1.txtLayer, 'Wrapper', {
      left: 100, top: 10, right: 700, bottom: 790, width: 600, height: 780,
    });
    // Span 3: tiny 1px noise rect — MUST be rejected
    const spTiny = makeSpan(pg1.txtLayer, '.', {
      left: 200, top: 760, right: 201, bottom: 761, width: 1, height: 1,
    });

    const range = createCrossPageRange({
      startNode: sp1,
      endNode: spTiny,
      intersectingNodes: [sp1, spGiant, spTiny],
      clientRects: [sp1._rect, spGiant._rect, spTiny._rect],
      text: 'Holding of the Court',
    });

    const norm = collectRangeRectsForPage(range, pg1.txtLayer, wr1, 1, true);
    assert.equal(norm.length, 1);
    assert.equal(norm[0].n, 1);
    assert.equal(norm[0].p, 1);
    assert.ok(Math.abs(norm[0].x - (60 / 600)) < 1e-6);
    assert.ok(Math.abs(norm[0].w - (540 / 600)) < 1e-6); // clamped to wr.right=700
    assert.ok(Math.abs(norm[0].h - (18 / 800)) < 1e-6);
  });

  it('collectRangeRectsForPage falls back to range.getClientRects() with anti-wrapper guard when txtLayer has zero spans', () => {
    const pg1 = S.pages[1];
    const wr1 = pg1.wrap.getBoundingClientRect();
    const range = createCrossPageRange({
      startNode: pg1.txtLayer,
      endNode: pg1.txtLayer,
      intersectingNodes: [pg1.txtLayer],
      clientRects: [
        { left: 100, top: 0, right: 700, bottom: 700, width: 600, height: 700 }, // giant wrapper -> rejected
        { left: 160, top: 700, right: 460, bottom: 720, width: 300, height: 20 }, // valid line -> kept
      ],
      text: 'Fallback text',
    });
    const norm = collectRangeRectsForPage(range, pg1.txtLayer, wr1, 1, false);
    assert.equal(norm.length, 1);
    assert.equal(norm[0].p, undefined);
    assert.ok(Math.abs(norm[0].w - 0.5) < 1e-6);
  });

  it('onTextUp across Page 1 and Page 2 shows #sel-confirm, sets multiPage=true with per-page p, and #sel-confirm creates the annotation', async () => {
    const { selMenu, selConfirm } = setupTwoPageFixture();
    initAnnPanel();

    const pg1 = S.pages[1];
    const pg2 = S.pages[2];
    const sp1 = makeSpan(pg1.txtLayer, 'Bottom of page one', {
      left: 160, top: 750, right: 520, bottom: 770, width: 360, height: 20,
    });
    const sp2 = makeSpan(pg2.txtLayer, 'Top of page two', {
      left: 160, top: 880, right: 460, bottom: 900, width: 300, height: 20,
    });
    // Include a giant container rect in range.getClientRects() to verify it doesn't corrupt anything
    const giantWrapperRect = { left: 100, top: 0, right: 700, bottom: 1640, width: 600, height: 1640 };

    const range = createCrossPageRange({
      startNode: sp1,
      endNode: sp2,
      intersectingNodes: [sp1, sp2, pg1.txtLayer, pg2.txtLayer, pg1.wrap, pg2.wrap],
      clientRects: [giantWrapperRect, sp1._rect, sp2._rect],
      text: 'Bottom of page one Top of page two',
    });

    currentSelection = {
      isCollapsed: false,
      rangeCount: 1,
      toString: () => 'Bottom of page one Top of page two',
      getRangeAt: () => range,
      removeAllRanges() { this.isCollapsed = true; this.rangeCount = 0; },
    };

    selConfirm.style.display = 'none';
    await onTextUp(1);

    assert.equal(selConfirm.style.display, '', '#sel-confirm must be visible for cross-page selection');
    assert.equal(selMenu.classList.contains('open'), true, '#sel-menu must open');
    assert.ok(S.pendingSel, 'S.pendingSel must be set');
    assert.equal(S.pendingSel.multiPage, true);
    assert.equal(S.pendingSel.pageNum, 1);
    assert.equal(S.pendingSel.rects.length, 2);
    assert.equal(S.pendingSel.rects[0].p, 1);
    assert.equal(S.pendingSel.rects[1].p, 2);
    assert.equal(S.pendingSel.text, 'Bottom of page one Top of page two');

    // Confirm highlight via #sel-confirm click (must NOT abort on multiPage)
    selConfirm.click();
    await new Promise(r => setTimeout(r, 15));

    assert.equal(S.annotations.length, 1, 'Multi-page annotation must be created');
    assert.equal(S.annotations[0].page, 1);
    assert.equal(S.annotations[0].rects.length, 2);
    assert.equal(S.annotations[0].rects[0].p, 1);
    assert.equal(S.annotations[0].rects[1].p, 2);
    // Rendered on BOTH Page 1 and Page 2!
    assert.equal(pg1.annOv.querySelectorAll('.hi-grp').length, 1);
    assert.equal(pg2.annOv.querySelectorAll('.hi-grp').length, 1);
  });

  it('onTextUp single-page selection omits p on rects and sets multiPage=false', async () => {
    const { selMenu, selConfirm } = setupTwoPageFixture();
    const pg1 = S.pages[1];
    const sp1 = makeSpan(pg1.txtLayer, 'Single page sentence', {
      left: 160, top: 200, right: 460, bottom: 220, width: 300, height: 20,
    });
    const range = createCrossPageRange({
      startNode: sp1,
      endNode: sp1,
      intersectingNodes: [sp1, pg1.txtLayer, pg1.wrap],
      clientRects: [sp1._rect],
      text: 'Single page sentence',
    });
    currentSelection = {
      isCollapsed: false,
      rangeCount: 1,
      toString: () => 'Single page sentence',
      getRangeAt: () => range,
      removeAllRanges() { this.isCollapsed = true; this.rangeCount = 0; },
    };

    await onTextUp(1);
    assert.equal(selMenu.classList.contains('open'), true);
    assert.equal(selConfirm.style.display, '');
    assert.equal(S.pendingSel.multiPage, false);
    assert.equal(S.pendingSel.pageNum, 1);
    assert.equal(S.pendingSel.rects.length, 1);
    assert.equal('p' in S.pendingSel.rects[0], false, 'Single-page rect must omit p');
  });

  it('onTextUp hides #sel-confirm when allNormRects is empty but overlappingAnnIds is non-empty', async () => {
    const { selMenu, selConfirm } = setupTwoPageFixture();
    const pg1 = S.pages[1];
    S.annotations = [{
      id: 'existing_1',
      page: 1,
      hex_color: '#c9a84c',
      rects: [{ x: 0.1, y: 0.25, w: 0.5, h: 0.03, n: 1 }],
    }];
    invalidateAnnotationPageIndex();

    // Span has a giant wrapper rect (>35% height) so collectRangeRectsForPage yields 0 rects,
    // while range.getClientRects() has a normal rect overlapping existing_1
    const spGiant = makeSpan(pg1.txtLayer, 'Giant', {
      left: 100, top: 0, right: 700, bottom: 750, width: 600, height: 750,
    });
    const overlapClientRect = { left: 160, top: 200, right: 460, bottom: 220, width: 300, height: 20 };
    const range = createCrossPageRange({
      startNode: spGiant,
      endNode: spGiant,
      intersectingNodes: [spGiant, pg1.txtLayer, pg1.wrap],
      clientRects: [overlapClientRect],
      text: 'Giant',
    });
    currentSelection = {
      isCollapsed: false,
      rangeCount: 1,
      toString: () => 'Giant',
      getRangeAt: () => range,
      removeAllRanges() { this.isCollapsed = true; this.rangeCount = 0; },
    };

    selConfirm.style.display = '';
    await onTextUp(1);
    assert.equal(selMenu.classList.contains('open'), true);
    assert.equal(selConfirm.style.display, 'none', '#sel-confirm must be hidden for mass-tag-only fallback');
    assert.deepEqual(S.pendingSel.overlappingAnnIds, ['existing_1']);
    assert.deepEqual(S.pendingSel.rects, []);
  });

  it('findOverlappingAnnotationsForRange matches a multi-page annotation on Page 2 as well as Page 1 and rejects giant rects', async () => {
    const pg1 = S.pages[1];
    const pg2 = S.pages[2];

    const multiAnn = {
      id: 'ann_mp',
      page: 1,
      hex_color: '#c9a84c',
      rects: [
        { x: 0.1, y: 0.90, w: 0.6, h: 0.03, n: 1, p: 1 },
        { x: 0.1, y: 0.05, w: 0.5, h: 0.03, n: 1, p: 2 },
      ],
    };
    const otherP2 = {
      id: 'ann_p2_far',
      page: 2,
      hex_color: '#4a90d9',
      rects: [{ x: 0.1, y: 0.70, w: 0.5, h: 0.03, n: 1 }],
    };
    S.annotations = [multiAnn, otherP2];
    invalidateAnnotationPageIndex();

    // Select ONLY on Page 2 over multiAnn's Page 2 rect (y=0.05 => top=840+40=880..904)
    // plus a giant wrapper rect that covers the whole page (which must be rejected so otherP2 does NOT match!)
    const sp2 = makeSpan(pg2.txtLayer, 'Continuation', {
      left: 160, top: 880, right: 400, bottom: 900, width: 240, height: 20,
    });
    const rangeOnPage2 = createCrossPageRange({
      startNode: sp2,
      endNode: sp2,
      intersectingNodes: [sp2, pg2.txtLayer, pg2.wrap],
      clientRects: [
        { left: 100, top: 840, right: 700, bottom: 1640, width: 600, height: 800 }, // giant -> ignored
        sp2._rect,
      ],
      text: 'Continuation',
    });

    const hitsOnP2 = await findOverlappingAnnotationsForRange(rangeOnPage2);
    assert.deepEqual(hitsOnP2, ['ann_mp']);

    // Selecting on Page 2 at y=0.90 (where multiAnn ONLY has a Page 1 rect) must NOT match multiAnn!
    const sp2Bottom = makeSpan(pg2.txtLayer, 'Bottom of p2', {
      left: 160, top: 1560, right: 400, bottom: 1580, width: 240, height: 20,
    });
    const rangeP2Bottom = createCrossPageRange({
      startNode: sp2Bottom,
      endNode: sp2Bottom,
      intersectingNodes: [sp2Bottom, pg2.txtLayer, pg2.wrap],
      clientRects: [sp2Bottom._rect],
      text: 'Bottom of p2',
    });
    const hitsBottom = await findOverlappingAnnotationsForRange(rangeP2Bottom);
    assert.deepEqual(hitsBottom, []);
  });
});

describe('C. Visual Distinctness, Multi-Page Caps/Insets, Alternating Tone, Style Toggle & Spotlight', () => {
  beforeEach(() => setupTwoPageFixture());

  it('renders multi-page hr-start / hr-cont-end / hr-cont-start / hr-end classes and 2px start/end insets', () => {
    const multi = {
      id: 'mp_caps',
      page: 1,
      hex_color: '#c9a84c',
      rects: [
        { x: 0.1, y: 0.88, w: 0.7, h: 0.025, n: 1, p: 1 },
        { x: 0.1, y: 0.92, w: 0.6, h: 0.025, n: 1, p: 1 },
        { x: 0.1, y: 0.05, w: 0.8, h: 0.025, n: 1, p: 2 },
        { x: 0.1, y: 0.09, w: 0.4, h: 0.025, n: 1, p: 2 },
      ],
    };
    S.annotations = [multi];
    invalidateAnnotationPageIndex();

    drawPageAnnotations(1);
    drawPageAnnotations(2);

    const p1Hrs = S.pages[1].annOv.querySelectorAll('.hi-grp[data-id="mp_caps"] .hr');
    const p2Hrs = S.pages[2].annOv.querySelectorAll('.hi-grp[data-id="mp_caps"] .hr');
    assert.equal(p1Hrs.length, 2);
    assert.equal(p2Hrs.length, 2);

    // Page 1: first rect = hr-start (2px left inset), second rect = hr-cont-end (no inset)
    assert.equal(p1Hrs[0].classList.contains('hr-start'), true);
    assert.equal(p1Hrs[0].classList.contains('hr-end'), false);
    assert.equal(p1Hrs[0].classList.contains('hr-cont-end'), false);
    assert.ok(p1Hrs[0].style.cssText.includes('+ 2px'), 'hr-start must apply 2px left inset');
    assert.ok(p1Hrs[0].style.cssText.includes('- 2px'), 'hr-start must subtract 2px from width');

    assert.equal(p1Hrs[1].classList.contains('hr-cont-end'), true);
    assert.equal(p1Hrs[1].classList.contains('hr-end'), false);
    assert.ok(!p1Hrs[1].style.cssText.includes('calc('), 'hr-cont-end must not apply inset');

    // Page 2: first rect = hr-cont-start (no inset), second rect = hr-end (2px right inset)
    assert.equal(p2Hrs[0].classList.contains('hr-cont-start'), true);
    assert.equal(p2Hrs[0].classList.contains('hr-start'), false);
    assert.ok(!p2Hrs[0].style.cssText.includes('calc('), 'hr-cont-start must not apply inset');

    assert.equal(p2Hrs[1].classList.contains('hr-end'), true);
    assert.equal(p2Hrs[1].classList.contains('hr-cont-end'), false);
    assert.ok(!p2Hrs[1].style.cssText.includes('+ 2px'), 'hr-end must not inset left');
    assert.ok(p2Hrs[1].style.cssText.includes('- 2px'), 'hr-end must subtract 2px from width');
  });

  it('computeAlternatingTone computes distinct alt shades and A/B data-alt alternates consistently in reading order and updates on recolor/delete', async () => {
    assert.equal(computeAlternatingTone('#c9a84c', false), '#c9a84c');
    const altGold = computeAlternatingTone('#c9a84c', true);
    assert.match(altGold, /^#[0-9a-f]{6}$/);
    assert.notEqual(altGold, '#c9a84c');

    const altBlue = computeAlternatingTone('#4a90d9', true);
    assert.match(altBlue, /^#[0-9a-f]{6}$/);
    assert.notEqual(altBlue, '#4a90d9');

    const altGray = computeAlternatingTone('#808080', true);
    assert.notEqual(altGray, '#808080');
    const altLightGray = computeAlternatingTone('#d0d0d0', true);
    assert.notEqual(altLightGray, '#d0d0d0');

    const a1 = { id: 'a1', page: 1, hex_color: '#c9a84c', rects: [{ x: 0.1, y: 0.10, w: 0.4, h: 0.02, n: 1 }] };
    const a2 = {
      id: 'a2',
      page: 1,
      hex_color: '#c9a84c',
      rects: [
        { x: 0.1, y: 0.90, w: 0.4, h: 0.02, n: 1, p: 1 },
        { x: 0.1, y: 0.05, w: 0.4, h: 0.02, n: 1, p: 2 },
      ],
    };
    const a3 = { id: 'a3', page: 2, hex_color: '#c9a84c', rects: [{ x: 0.1, y: 0.20, w: 0.4, h: 0.02, n: 1 }] };
    const a4 = { id: 'a4', page: 2, hex_color: '#4a90d9', rects: [{ x: 0.1, y: 0.30, w: 0.4, h: 0.02, n: 1 }] };

    S.annotations = [a1, a2, a3, a4];
    invalidateAnnotationPageIndex();
    drawPageAnnotations(1);
    drawPageAnnotations(2);

    const g1 = S.pages[1].annOv.querySelector('.hi-grp[data-id="a1"]');
    const g2p1 = S.pages[1].annOv.querySelector('.hi-grp[data-id="a2"]');
    const g2p2 = S.pages[2].annOv.querySelector('.hi-grp[data-id="a2"]');
    const g3 = S.pages[2].annOv.querySelector('.hi-grp[data-id="a3"]');
    const g4 = S.pages[2].annOv.querySelector('.hi-grp[data-id="a4"]');

    assert.equal(g1.dataset.alt, '0');
    assert.equal(g2p1.dataset.alt, '1');
    assert.equal(g2p2.dataset.alt, '1', 'Cross-page annotation must share same data-alt across both pages');
    assert.equal(g3.dataset.alt, '0');
    assert.equal(g4.dataset.alt, '0', 'Different color resets alt to 0');

    // Verify CSS custom properties are populated
    assert.ok(g1.style.getPropertyValue('--hi-bg-marker').startsWith('rgba('));
    assert.ok(g1.style.getPropertyValue('--hi-bg-soft').startsWith('rgba('));
    assert.ok(g1.style.getPropertyValue('--hi-bg-hover').startsWith('rgba('));
    assert.ok(g1.style.getPropertyValue('--hi-edge').startsWith('rgba('));
    assert.ok(g1.style.getPropertyValue('--hi-outline').startsWith('rgba('));
    assert.equal(g1.style.getPropertyValue('--hi-bg'), g1.style.getPropertyValue('--hi-bg-marker'));

    // Recolor a2 to blue -> now a2 is alt='0' on BOTH pages, and a4 (also blue after a3 gold) stays '0'
    await updateAnnotationColor(a2, '#4a90d9');
    assert.equal(S.pages[1].annOv.querySelector('.hi-grp[data-id="a2"]').dataset.alt, '0');
    assert.equal(S.pages[2].annOv.querySelector('.hi-grp[data-id="a2"]').dataset.alt, '0');

    // Delete a1 on Page 1 -> remaining annotations on Page 1 re-render cleanly
    await deleteAnnotation(a1);
    assert.equal(S.pages[1].annOv.querySelector('.hi-grp[data-id="a1"]'), null);
    assert.equal(S.pages[1].annOv.querySelector('.hi-grp[data-id="a2"]').dataset.alt, '0');
  });

  it('cycles Highlight Style soft -> underline -> marker -> soft and persists in localStorage', () => {
    const { hlStyleBtn, hlStyleLabel } = setupTwoPageFixture();
    mockLocalStorage.clear();
    delete document.documentElement.dataset.hlStyle;

    assert.equal(getHighlightStyle(), 'soft');
    initHighlightStyle();
    assert.equal(document.documentElement.dataset.hlStyle, 'soft');
    assert.equal(hlStyleBtn.dataset.hlStyle, 'soft');
    assert.equal(hlStyleLabel.textContent, 'Soft');

    // Calling initHighlightStyle again must NOT duplicate click handler
    initHighlightStyle();

    hlStyleBtn.click();
    assert.equal(getHighlightStyle(), 'underline');
    assert.equal(mockLocalStorage.getItem('la_highlight_style_v1'), 'underline');
    assert.equal(document.documentElement.dataset.hlStyle, 'underline');
    assert.equal(hlStyleLabel.textContent, 'Line');
    assert.equal(hlStyleBtn.title, 'Highlight style: Underline Only (click to switch)');

    hlStyleBtn.click();
    assert.equal(getHighlightStyle(), 'marker');
    assert.equal(mockLocalStorage.getItem('la_highlight_style_v1'), 'marker');
    assert.equal(document.documentElement.dataset.hlStyle, 'marker');
    assert.equal(hlStyleLabel.textContent, 'Marker');
    assert.equal(hlStyleBtn.title, 'Highlight style: Classic Marker (click to switch)');

    assert.equal(cycleHighlightStyle(), 'soft');
    assert.equal(mockLocalStorage.getItem('la_highlight_style_v1'), 'soft');
    assert.equal(document.documentElement.dataset.hlStyle, 'soft');
    assert.equal(hlStyleLabel.textContent, 'Soft');

    // Invalid value normalizes to 'soft'
    assert.equal(setHighlightStyle('invalid'), 'soft');
  });

  it('toggles spotlight classes (has-hi-hover, has-hi-selected) and multi-page .is-hovered / .selected cleanly', async () => {
    const { canvasScroll } = setupTwoPageFixture();
    const multi = {
      id: 'spot_mp',
      page: 1,
      hex_color: '#c9a84c',
      highlighted_text: 'Cross-page passage',
      notes: [],
      rects: [
        { x: 0.1, y: 0.90, w: 0.6, h: 0.025, n: 1, p: 1 },
        { x: 0.1, y: 0.06, w: 0.5, h: 0.025, n: 1, p: 2 },
      ],
    };
    S.annotations = [multi];
    invalidateAnnotationPageIndex();
    drawAnnotation(multi);

    const g1 = S.pages[1].annOv.querySelector('.hi-grp[data-id="spot_mp"]');
    const g2 = S.pages[2].annOv.querySelector('.hi-grp[data-id="spot_mp"]');
    const hr1 = g1.querySelector('.hr');
    const hr2 = g2.querySelector('.hr');

    // Hover Page 1 -> BOTH pages get .is-hovered and #canvas-scroll gets has-hi-hover
    S.pages[1].annOv.dispatchEvent({ type: 'pointerover', target: hr1, clientX: 200, clientY: 740 });
    assert.equal(g1.classList.contains('is-hovered'), true);
    assert.equal(g2.classList.contains('is-hovered'), true);
    assert.equal(canvasScroll.classList.contains('has-hi-hover'), true);

    // Move directly from Page 1 .hr to Page 2 .hr of the SAME annotation -> stays cleanly hovered
    S.pages[1].annOv.dispatchEvent({ type: 'pointerout', target: hr1, relatedTarget: hr2 });
    S.pages[2].annOv.dispatchEvent({ type: 'pointerover', target: hr2, clientX: 200, clientY: 890 });
    await new Promise(r => setTimeout(r, 60));
    assert.equal(g1.classList.contains('is-hovered'), true);
    assert.equal(g2.classList.contains('is-hovered'), true);
    assert.equal(canvasScroll.classList.contains('has-hi-hover'), true);

    // Move out to blank page -> clears BOTH pages & has-hi-hover after grace period
    S.pages[2].annOv.dispatchEvent({ type: 'pointerout', target: hr2, relatedTarget: canvasScroll });
    await new Promise(r => setTimeout(r, 70));
    assert.equal(g1.classList.contains('is-hovered'), false);
    assert.equal(g2.classList.contains('is-hovered'), false);
    assert.equal(canvasScroll.classList.contains('has-hi-hover'), false);

    // Selection spotlight across BOTH pages
    openAnnPanel(multi);
    assert.equal(g1.classList.contains('selected'), true);
    assert.equal(g2.classList.contains('selected'), true);
    assert.equal(canvasScroll.classList.contains('has-hi-selected'), true);

    closeAnnPanel();
    assert.equal(g1.classList.contains('selected'), false);
    assert.equal(g2.classList.contains('selected'), false);
    assert.equal(canvasScroll.classList.contains('has-hi-selected'), false);
  });
});
