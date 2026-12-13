import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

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

const origSetInterval = globalThis.setInterval;
const _activeIntervals = [];
globalThis.setInterval = (fn, ms, ...args) => {
  const t = origSetInterval(fn, ms, ...args);
  if (t && typeof t.unref === 'function') t.unref();
  _activeIntervals.push(t);
  return t;
};

const origSetTimeout = globalThis.setTimeout;
const _activeTimeouts = [];
globalThis.setTimeout = (fn, ms, ...args) => {
  const t = origSetTimeout(fn, ms, ...args);
  if (t && typeof t.unref === 'function' && (Number(ms) || 0) >= 500) t.unref();
  _activeTimeouts.push(t);
  return t;
};

globalThis.BroadcastChannel = class MockBroadcastChannel {
  constructor(name) { this.name = name; }
  postMessage() {}
  close() {}
};

globalThis.localStorage = createMockLocalStorage();
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true },
  configurable: true,
  writable: true,
});
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};

let _mockDbFromOverride = null;

function makeFakeQuery(table = '') {
  const filters = { table, eq: {}, in: [] };
  const chain = {
    select() { return chain; },
    eq(col, val) { filters.eq[col] = val; return chain; },
    in(col, vals) { filters.in.push({ col, vals }); return chain; },
    order() { return chain; },
    upsert() { return Promise.resolve({ data: null, error: null }); },
    update() { return chain; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); },
    then(resolve, reject) {
      const p = _mockDbFromOverride
        ? Promise.resolve(_mockDbFromOverride(table, filters))
        : Promise.resolve({ data: [], error: null });
      return p.then(resolve, reject);
    },
  };
  return chain;
}

globalThis.supabase = {
  createClient() {
    return { from: (table) => makeFakeQuery(table) };
  },
};

function makeMockNode({ nodeType = 1, tagName = 'DIV', id = '', textContent = '', innerHTML = '' } = {}) {
  const attrs = new Map();
  let _innerHTML = innerHTML;
  const node = {
    nodeType,
    tagName: nodeType === 1 ? tagName.toUpperCase() : undefined,
    id,
    className: '',
    textContent,
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) {
      _innerHTML = String(v ?? '');
      if (_innerHTML === '') node.childNodes = [];
    },
    parentNode: null,
    parentElement: null,
    childNodes: [],
    style: {},
    dataset: {},
    classList: {
      _s: new Set(),
      add(...cs) { cs.forEach(c => this._s.add(c)); },
      remove(...cs) { cs.forEach(c => this._s.delete(c)); },
      contains(c) { return this._s.has(c); },
      toggle(c, force) {
        if (force === undefined ? !this._s.has(c) : force) {
          this._s.add(c);
          return true;
        }
        this._s.delete(c);
        return false;
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) {
      child.parentNode = node;
      child.parentElement = node.nodeType === 1 ? node : null;
      node.childNodes.push(child);
      return child;
    },
    removeChild(child) {
      const idx = node.childNodes.indexOf(child);
      if (idx >= 0) node.childNodes.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    replaceChild(nextChild, oldChild) {
      const idx = node.childNodes.indexOf(oldChild);
      if (idx >= 0) {
        node.childNodes[idx] = nextChild;
        nextChild.parentNode = node;
        nextChild.parentElement = node.nodeType === 1 ? node : null;
        oldChild.parentNode = null;
        oldChild.parentElement = null;
      }
      return oldChild;
    },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() { return { left: 100, top: 100, right: 200, bottom: 120, width: 100, height: 20 }; },
    querySelector(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      if (!cls) return null;
      const visit = (n) => {
        for (const c of (n.childNodes || [])) {
          const classes = String(c.className || '').split(/\s+/).filter(Boolean);
          if (classes.includes(cls) || c.classList?.contains?.(cls)) return c;
          const found = visit(c);
          if (found) return found;
        }
        return null;
      };
      return visit(node);
    },
  };
  return node;
}

const mockDomById = new Map();
const mockHighlightsMap = new Map();

globalThis.NodeFilter = { SHOW_TEXT: 4 };
globalThis.Highlight = class MockHighlight {
  constructor(...ranges) {
    this.ranges = ranges;
  }
};
globalThis.CSS = {
  highlights: {
    set(k, v) { mockHighlightsMap.set(k, v); },
    get(k) { return mockHighlightsMap.get(k); },
    delete(k) { mockHighlightsMap.delete(k); },
    clear() { mockHighlightsMap.clear(); },
  },
};

globalThis.document = {
  getElementById(id) { return mockDomById.get(id) || null; },
  createElement(tag) { return makeMockNode({ nodeType: 1, tagName: tag }); },
  createRange() {
    return {
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      setStart(n, o) { this.startContainer = n; this.startOffset = o; },
      setEnd(n, o) { this.endContainer = n; this.endOffset = o; },
    };
  },
  createTreeWalker(root) {
    const flat = [];
    function walk(n) {
      if (!n) return;
      if (n.nodeType === 3) flat.push(n);
      for (const c of (n.childNodes || [])) walk(c);
    }
    walk(root);
    let idx = -1;
    return {
      nextNode() {
        idx++;
        return idx < flat.length ? flat[idx] : null;
      },
    };
  },
  addEventListener() {},
  removeEventListener() {},
  body: makeMockNode({ nodeType: 1, tagName: 'BODY', id: 'body' }),
};

const _windowListeners = new Map();
globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'anon-key',
    GOOGLE_CLIENT_ID: 'client-id',
  },
  supabase: globalThis.supabase,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener(type, fn) {
    if (!_windowListeners.has(type)) _windowListeners.set(type, new Set());
    _windowListeners.get(type).add(fn);
  },
  removeEventListener(type, fn) {
    _windowListeners.get(type)?.delete(fn);
  },
  dispatchEvent(ev) {
    const fns = _windowListeners.get(ev?.type);
    if (fns) {
      for (const fn of Array.from(fns)) fn(ev);
    }
    return true;
  },
};

after(() => {
  for (const t of _activeIntervals) clearInterval(t);
  for (const t of _activeTimeouts) clearTimeout(t);
});

const { S } = await import('../src/state.js');
const { parseNoteSourceMeta } = await import('../src/codal-ref-engine.js');
const {
  getCachedProvisionIndexSync,
  ensurePdfProvisionIndex,
} = await import('../src/codal-ref.js');
const {
  HOVER_INTENT_MS,
  POINTER_THROTTLE_MS,
  ANNS_CLOUD_TTL_MS,
  refreshFolderCitationHighlights,
  extractMentioningBullet,
  saveMentioningBulletToPdf,
  prewarmCodalRefForFolder,
  _loadAnnotationsForTargetPdf,
  _showHoverCardForCitation,
  _getAnnsCacheEntryForTest,
  _getHoverCardStateForTest,
  _resetHoverCachesForTest,
} = await import('../src/codal-ref-hover.js');

describe('Task 5: src/codal-ref-hover.js — Review Focus #1 & #3', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    mockDomById.clear();
    mockHighlightsMap.clear();

    S.curPDF = null;
    S.annotations = [];
    S.annCounts = {};
    S.activeColor = '#f2df8d';
    S.colorCats = [{ hex_color: '#f2df8d', name: 'Yellow' }];
    S.pdfs = [
      { id: 'pdf_cc', name: 'Civil Code', linked_pdf_id: null },
      { id: 'pdf_sales_cc', name: 'Civil Code', linked_pdf_id: 'pdf_cc' },
    ];
    S.folders = [
      { id: 'fold_parent', name: 'Actual or Compensatory', parent_folder_id: null },
      { id: 'fold_child', name: 'Earning capacity', parent_folder_id: 'fold_parent' },
    ];
  });

  it('1. (Review Focus #1) saveMentioningBulletToPdf when S.curPDF === null passes { skipSaveAnn: true, skipRedraw: true } to addTagToAnn and preserves pre-existing local_anns_<truePdfId>', async () => {
    const existingAnns = [
      {
        id: 'ann_existing_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02, page: 164 }],
        highlighted_text: 'Art. 2219.',
        hex_color: '#f2df8d',
        notes: [{ id: 'note_old', annotation_id: 'ann_existing_2219', note_html: '<p>Old note</p>', order_index: 0 }],
        tags: ['Moral Damages'],
      },
      {
        id: 'ann_other_2206',
        pdf_file_id: 'pdf_cc',
        page: 162,
        rects: [{ x: 0.1, y: 0.3, w: 0.3, h: 0.02, page: 162 }],
        highlighted_text: 'Art. 2206.',
        hex_color: '#f2df8d',
        notes: [],
        tags: [],
      },
    ];
    globalThis.localStorage.setItem('local_anns_pdf_cc', JSON.stringify(existingAnns));

    const addTagCalls = [];
    const createdNotes = [];
    const broadcasts = [];

    const result = await saveMentioningBulletToPdf({
      citation: { kind: 'article', num: '2219', par: null, key: 'article:2219', rawText: 'Article 2219' },
      folderId: 'fold_child',
      targetPdf: S.pdfs[1], // linked shortcut -> must canonicalize to pdf_cc
      noteHtml: '<p>Moral damages require proof of bad faith.</p>',
      tagName: 'Actual or Compensatory › Earning capacity',
      deps: {
        loadAnnotations: async () => existingAnns.map(a => ({ ...a, notes: [...a.notes], tags: [...a.tags] })),
        ensurePdfProvisionIndex: async () => ({
          provisions: { 'article:2219': { key: 'article:2219', label: 'Art. 2219', page: 164, bodyText: 'Art. 2219. Moral damages...' } },
          pages: [],
        }),
        createNote: async (annId, html, orderIdx) => {
          const rec = { id: 'note_new_1', annotation_id: annId, note_html: html, order_index: orderIdx };
          createdNotes.push(rec);
          return rec;
        },
        addTagToAnn: async (ann, tag, opts) => {
          addTagCalls.push({ annId: ann.id, tag, opts });
          ann.tags = [...(ann.tags || []), tag];
        },
        broadcastAnnotationsChanged: (pdfId) => broadcasts.push(pdfId),
      },
    });

    assert.equal(result.createdNewHighlight, false);
    assert.equal(result.annId, 'ann_existing_2219');
    assert.equal(result.noteId, 'note_new_1');

    // Review Focus #1: addTagToAnn MUST receive { skipSaveAnn: true, skipRedraw: true }
    assert.equal(addTagCalls.length, 1);
    assert.deepEqual(addTagCalls[0].opts, { skipSaveAnn: true, skipRedraw: true });

    // Wrapped source metadata stored cleanly on note
    assert.equal(createdNotes.length, 1);
    assert.deepEqual(parseNoteSourceMeta(createdNotes[0].note_html), {
      folderId: 'fold_child',
      topic: 'Actual or Compensatory › Earning capacity',
    });

    // local_anns_pdf_cc MUST contain BOTH pre-existing annotations plus the new note (never overwritten with [])
    const persisted = JSON.parse(globalThis.localStorage.getItem('local_anns_pdf_cc'));
    assert.equal(persisted.length, 2);
    const updated2219 = persisted.find(a => a.id === 'ann_existing_2219');
    assert.equal(updated2219.notes.length, 2);
    assert.ok(persisted.find(a => a.id === 'ann_other_2206'), 'other annotations must remain intact');

    // S.annotations (empty because S.curPDF === null) must remain untouched
    assert.equal(S.annotations.length, 0);
    assert.deepEqual(broadcasts, ['pdf_cc']);
  });

  it('2. saveMentioningBulletToPdf for Art. 2205(1) creates a new highlight on (1) when attachToHeader is false, and appends to Art. 2205. header when attachToHeader is true', async () => {
    const page1 = 'Art. 2205. Damages may be recovered:\n(1) For loss or impairment of earning capacity in cases of personal injury.';
    const makeBaseAnns = () => ([
      {
        id: 'ann_header_2205',
        pdf_file_id: 'pdf_cc',
        page: 1,
        rects: [{ x: 0.1, y: 0.1, w: 0.25, h: 0.02, page: 1 }],
        highlighted_text: 'Art. 2205.',
        hex_color: '#f2df8d',
        notes: [],
        tags: [],
      },
    ]);

    const provIndex = {
      provisions: {
        'article:2205': {
          key: 'article:2205',
          label: 'Art. 2205',
          page: 1,
          endPage: 1,
          bodyText: page1,
          paragraphs: {
            '1': { label: '(1)', text: '(1) For loss or impairment of earning capacity in cases of personal injury.', page: 1 },
          },
        },
      },
      pages: [page1],
    };

    const createdAnns = [];
    const baseDeps = {
      loadAnnotations: async () => makeBaseAnns(),
      ensurePdfProvisionIndex: async () => provIndex,
      computeHighlightRects: async () => ({
        page: 1,
        rects: [{ x: 0.1, y: 0.15, w: 0.5, h: 0.02, page: 1 }],
        highlightedText: '(1) For loss or impairment of earning capacity',
      }),
      createAnnotation: async (ann) => { createdAnns.push(ann); },
      createNote: async (annId, html, orderIdx) => ({ id: 'n_' + annId, annotation_id: annId, note_html: html, order_index: orderIdx }),
      addTagToAnn: async () => {},
      broadcastAnnotationsChanged: () => {},
    };

    // Case A: attachToHeader = false -> creates NEW highlight on paragraph (1)
    const resPar = await saveMentioningBulletToPdf({
      citation: { kind: 'article', num: '2205', par: '1', key: 'article:2205', rawText: 'Art. 2205(1)' },
      folderId: 'fold_child',
      targetPdf: S.pdfs[0],
      noteHtml: '<p>Loss of earning capacity formula.</p>',
      tagName: 'Actual or Compensatory › Earning capacity',
      attachToHeader: false,
      deps: baseDeps,
    });

    assert.equal(resPar.createdNewHighlight, true);
    assert.notEqual(resPar.annId, 'ann_header_2205');
    assert.equal(createdAnns.length, 1);
    assert.match(createdAnns[0].highlighted_text, /^\(1\)/);
    assert.equal(S.annCounts.pdf_cc, 1);

    // Case B: attachToHeader = true -> attaches to existing Art. 2205. header highlight
    const resHeader = await saveMentioningBulletToPdf({
      citation: { kind: 'article', num: '2205', par: '1', key: 'article:2205', rawText: 'Art. 2205(1)' },
      folderId: 'fold_child',
      targetPdf: S.pdfs[0],
      noteHtml: '<p>General note on Art. 2205.</p>',
      tagName: 'Actual or Compensatory › Earning capacity',
      attachToHeader: true,
      deps: baseDeps,
    });

    assert.equal(resHeader.createdNewHighlight, false);
    assert.equal(resHeader.annId, 'ann_header_2205');
    assert.equal(createdAnns.length, 1, 'must not create a second highlight when attachToHeader is true');
  });

  it('3. extractMentioningBullet grabs strictly the closest <li> without mutating the editor DOM', () => {
    const editor = makeMockNode({ nodeType: 1, tagName: 'DIV', id: 'folder-doc-editor' });
    const ul = makeMockNode({ nodeType: 1, tagName: 'UL' });
    const li1 = makeMockNode({
      nodeType: 1,
      tagName: 'LI',
      textContent: 'Under Art. 2205(1), earning capacity is compensated.',
      innerHTML: 'Under <b>Art. 2205(1)</b>, earning capacity is compensated.',
    });
    const bold = makeMockNode({ nodeType: 1, tagName: 'B', textContent: 'Art. 2205(1)' });
    const textNode = makeMockNode({ nodeType: 3, textContent: 'Art. 2205(1)' });
    const li2 = makeMockNode({
      nodeType: 1,
      tagName: 'LI',
      textContent: 'Other unrelated bullet.',
      innerHTML: 'Other unrelated bullet.',
    });

    bold.appendChild(textNode);
    li1.appendChild(bold);
    ul.appendChild(li1);
    ul.appendChild(li2);
    editor.appendChild(ul);
    editor.innerHTML = '<ul><li>Under <b>Art. 2205(1)</b>, earning capacity is compensated.</li><li>Other unrelated bullet.</li></ul>';
    mockDomById.set('folder-doc-editor', editor);

    const beforeHtml = editor.innerHTML;
    const extracted = extractMentioningBullet(textNode);

    assert.equal(extracted.html, 'Under <b>Art. 2205(1)</b>, earning capacity is compensated.');
    assert.equal(extracted.plainText, 'Under Art. 2205(1), earning capacity is compensated.');
    assert.equal(editor.innerHTML, beforeHtml, 'editor DOM must remain byte-identical');
  });

  it('4. (Review Focus #3) refreshFolderCitationHighlights registers CSS.highlights ranges and leaves #folder-doc-editor.innerHTML byte-identical', () => {
    const editor = makeMockNode({ nodeType: 1, tagName: 'DIV', id: 'folder-doc-editor' });
    const p = makeMockNode({ nodeType: 1, tagName: 'P' });
    const t = makeMockNode({ nodeType: 3, textContent: 'See Art. 2205(1) and Articles 2199, 2216.' });
    p.appendChild(t);
    editor.appendChild(p);
    editor.innerHTML = '<p>See Art. 2205(1) and Articles 2199, 2216.</p>';
    mockDomById.set('folder-doc-editor', editor);

    const beforeHtml = editor.innerHTML;
    refreshFolderCitationHighlights();

    assert.equal(editor.innerHTML, beforeHtml, '#folder-doc-editor.innerHTML must remain byte-identical');
    const hl = mockHighlightsMap.get('codal-ref');
    assert.ok(hl, 'codal-ref CSS highlight should be registered');
    assert.equal(hl.ranges.length, 3, 'Art. 2205(1), Articles 2199, and 2216 should each get a Range');
  });

  it('5. (Review Focus #1 error-path) cancels debounced S.annotations overwrite even if createNote throws after creating a highlight, and fallback rect carries n: 1', async () => {
    const existingAnns = [
      {
        id: 'ann_existing_keep',
        pdf_file_id: 'pdf_cc',
        page: 10,
        rects: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.02, page: 10, n: 1 }],
        highlighted_text: 'Art. 1156.',
        hex_color: '#f2df8d',
        notes: [],
        tags: [],
      },
    ];
    globalThis.localStorage.setItem('local_anns_pdf_cc', JSON.stringify(existingAnns));

    const createdAnns = [];
    await assert.rejects(
      () => saveMentioningBulletToPdf({
        citation: { kind: 'article', num: '2205', par: null, key: 'article:2205', rawText: 'Art. 2205' },
        folderId: 'fold_child',
        targetPdf: S.pdfs[0],
        noteHtml: '<p>Test bullet</p>',
        tagName: 'Damages',
        deps: {
          loadAnnotations: async () => [...existingAnns],
          ensurePdfProvisionIndex: async () => ({
            provisions: { 'article:2205': { key: 'article:2205', label: 'Art. 2205', page: 161, headerSnippet: 'Art. 2205. Damages' } },
            pages: [],
          }),
          createAnnotation: async (ann) => { createdAnns.push(ann); },
          createNote: async () => { throw new Error('Simulated note write failure'); },
          addTagToAnn: async () => {},
          broadcastAnnotationsChanged: () => {},
        },
      }),
      /Simulated note write failure/,
    );

    // Fallback rect must carry n: 1 for normalized coordinate rendering
    assert.equal(createdAnns.length, 1);
    assert.equal(createdAnns[0].rects[0].n, 1);

    // local_anns_pdf_cc must immediately contain existing + created highlight (never wiped by S.annotations=[])
    const persisted = JSON.parse(globalThis.localStorage.getItem('local_anns_pdf_cc'));
    assert.equal(persisted.length, 2);
    assert.ok(persisted.find(a => a.id === 'ann_existing_keep'));
  });
});

describe('Task R2-5: Instant-Hover Cache & Pre-Warm', () => {
  beforeEach(() => {
    _mockDbFromOverride = null;
    _resetHoverCachesForTest();
    globalThis.localStorage.clear();
    mockDomById.clear();
    mockHighlightsMap.clear();
    globalThis.document.body.childNodes = [];

    S.curPDF = null;
    S.pdfDoc = null;
    S.pdfCache = {};
    S.annotations = [];
    S.annCounts = {};
    S.activeColor = '#f2df8d';
    S.colorCats = [{ hex_color: '#f2df8d', name: 'Yellow' }];
    S.subjects = [{ id: 'subj_torts', name: 'Torts and Damages' }];
    S.pdfs = [
      { id: 'pdf_cc', name: 'Civil Code', linked_pdf_id: null, subject_id: 'subj_torts', drive_file_id: 'drv_cc' },
      { id: 'pdf_sales_cc', name: 'Civil Code', linked_pdf_id: 'pdf_cc', subject_id: 'subj_torts' },
    ];
    S.folders = [
      { id: 'fold_parent', name: 'Damages', subject_id: 'subj_torts', parent_folder_id: null },
      { id: 'fold_child', name: 'Moral Damages', subject_id: 'subj_torts', parent_folder_id: 'fold_parent' },
    ];
    S.codalDefaultPdfs = {
      updatedAt: 1,
      subjects: { subj_torts: 'pdf_cc' },
      folders: {},
    };
    S.activeFolderId = 'fold_child';
    S.activeFolderDoc = S.folders[1];
  });

  it('1. lowers HOVER_INTENT_MS to 90, POINTER_THROTTLE_MS to 24, and sets ANNS_CLOUD_TTL_MS to 120000', () => {
    assert.equal(HOVER_INTENT_MS, 90);
    assert.equal(POINTER_THROTTLE_MS, 24);
    assert.equal(ANNS_CLOUD_TTL_MS, 120000);
  });

  it('2. _loadAnnotationsForTargetPdf chunks annotation_notes queries into batches of 150, persists to local_anns_<id>, and reuses _annsCacheByPdf with ZERO duplicate Supabase queries within TTL', async () => {
    const cloudAnns = Array.from({ length: 440 }, (_, i) => ({
      id: `ann_${i}`,
      pdf_file_id: 'pdf_cc',
      page: 1,
      highlighted_text: i === 0 ? 'Art. 2219.' : `Item ${i}`,
      notes: [],
      tags: [],
    }));
    const cloudNotes = [
      { id: 'note_0', annotation_id: 'ann_0', note_html: '<p>Moral damages</p>', order_index: 0 },
      { id: 'note_439', annotation_id: 'ann_439', note_html: '<p>Last note</p>', order_index: 0 },
    ];

    let annQueries = 0;
    const noteChunkSizes = [];
    _mockDbFromOverride = (table, filters) => {
      if (table === 'annotations') {
        annQueries++;
        return { data: cloudAnns, error: null };
      }
      if (table === 'annotation_notes') {
        const chunk = filters.in[0]?.vals || [];
        noteChunkSizes.push(chunk.length);
        const matched = cloudNotes.filter(n => chunk.includes(n.annotation_id));
        return { data: matched, error: null };
      }
      return { data: [], error: null };
    };

    // First load hits Supabase once for annotations + 3 chunks (150, 150, 140) for notes
    const first = await _loadAnnotationsForTargetPdf('pdf_cc');
    assert.equal(annQueries, 1);
    assert.deepEqual(noteChunkSizes, [150, 150, 140]);
    assert.equal(first.anns.length, 440);
    assert.equal(first.anns[0].notes.length, 1);
    assert.equal(first.anns[439].notes.length, 1);
    assert.equal(first.byKey.get('article:2219')?.headerAnns.length, 1);

    // Persisted back to local_anns_pdf_cc
    const stored = JSON.parse(globalThis.localStorage.getItem('local_anns_pdf_cc'));
    assert.equal(stored.length, 440);

    // Repeated calls within TTL reuse _annsCacheByPdf with ZERO Supabase queries
    const second = await _loadAnnotationsForTargetPdf('pdf_cc');
    const third = await _loadAnnotationsForTargetPdf('pdf_cc');
    assert.equal(annQueries, 1, 'must make ZERO duplicate annotations queries within TTL');
    assert.equal(noteChunkSizes.length, 3, 'must make ZERO duplicate annotation_notes queries within TTL');
    assert.equal(second.anns, first.anns);
    assert.equal(third.byKey, first.byKey);

    // When S.curPDF matches truePdfId, returns S.annotations in 0ms with ZERO Supabase queries
    _resetHoverCachesForTest();
    S.curPDF = S.pdfs[1]; // linked shortcut -> pdf_cc
    S.annotations = [
      { id: 'open_1', pdf_file_id: 'pdf_cc', highlighted_text: 'Art. 2205.', notes: [], tags: [] },
    ];
    const openRes = await _loadAnnotationsForTargetPdf('pdf_cc');
    assert.equal(annQueries, 1, 'open PDF must trigger ZERO Supabase queries');
    assert.equal(openRes.anns.length, 1);
    assert.equal(openRes.byKey.get('article:2205')?.headerAnns.length, 1);
  });

  it('3. ensurePdfProvisionIndex({ allowRemoteFetch: false }) stops cleanly without calling remote fetch, and getCachedProvisionIndexSync returns 0ms memory hit once warmed', async () => {
    assert.equal(getCachedProvisionIndexSync('pdf_cc'), null);

    let remoteFetchCalls = 0;
    const emptyRes = await ensurePdfProvisionIndex('pdf_cc', {
      allowRemoteFetch: false,
      deps: {
        getCodalRefCache: async () => null,
        getCachedPdfTextIndex: async () => null,
        getCachedPDF: async () => null,
        fetchPdfBytes: async () => {
          remoteFetchCalls++;
          return null;
        },
      },
    });
    assert.equal(emptyRes, null);
    assert.equal(remoteFetchCalls, 0, 'allowRemoteFetch: false must never call remote fetch');
    assert.equal(getCachedProvisionIndexSync('pdf_cc'), null);

    // Warm from local pdf_text_index with allowRemoteFetch: false
    const warmed = await ensurePdfProvisionIndex('pdf_cc', {
      allowRemoteFetch: false,
      deps: {
        getCodalRefCache: async () => null,
        getCachedPdfTextIndex: async () => ({
          pdf_id: 'pdf_cc',
          total_pages: 1,
          updated_at: 1000,
          pages: ['Art. 2219. Moral damages may be recovered in the following and analogous cases.'],
        }),
        setCodalRefCache: async () => true,
        fetchPdfBytes: async () => {
          remoteFetchCalls++;
          return null;
        },
      },
    });
    assert.equal(remoteFetchCalls, 0);
    assert.ok(warmed?.provisions?.['article:2219']);

    const syncHit = getCachedProvisionIndexSync('pdf_sales_cc'); // linked shortcut canonicalizes to pdf_cc
    assert.equal(syncHit, warmed);
    assert.ok(syncHit.provisions['article:2219']);
  });

  it('4. prewarmCodalRefForFolder populates memory caches and _showHoverCardForCitation renders cached provisions + local annotations immediately with ZERO Indexing flash and ZERO blocking on Supabase', async () => {
    const localAnns = [
      {
        id: 'ann_local_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        highlighted_text: 'Art. 2219.',
        notes: [{ id: 'n_local', annotation_id: 'ann_local_2219', note_html: '<p>Local cached note</p>', order_index: 0 }],
        tags: [],
      },
    ];
    globalThis.localStorage.setItem('local_anns_pdf_cc', JSON.stringify(localAnns));

    let resolveCloudQuery;
    let supabaseCalls = 0;
    _mockDbFromOverride = (table) => {
      if (table === 'annotations') {
        supabaseCalls++;
        return new Promise((resolve) => { resolveCloudQuery = resolve; });
      }
      return { data: [], error: null };
    };

    let ensureOptsSeen = null;
    const provIndexData = {
      provisions: {
        'article:2219': {
          key: 'article:2219',
          label: 'Art. 2219',
          page: 164,
          endPage: 164,
          bodyText: 'Art. 2219. Moral damages may be recovered in the following and analogous cases.',
        },
      },
      pages: ['Art. 2219. Moral damages may be recovered in the following and analogous cases.'],
    };

    // Start prewarm (do NOT await yet since Supabase is intentionally pending)
    const prewarmPromise = prewarmCodalRefForFolder('fold_child', {
      ensurePdfProvisionIndex: async (pdfId, opts) => {
        ensureOptsSeen = opts;
        // Simulate IDB warm populating codal-ref memory via real ensurePdfProvisionIndex
        return ensurePdfProvisionIndex(pdfId, {
          ...opts,
          deps: {
            getCodalRefCache: async () => ({
              key: `provisions:${pdfId}`,
              pdf_id: pdfId,
              total_pages: 1,
              text_updated_at: 500,
              provisions: provIndexData.provisions,
            }),
            getCachedPdfTextIndex: async () => ({
              pdf_id: pdfId,
              total_pages: 1,
              updated_at: 500,
              pages: provIndexData.pages,
            }),
          },
        });
      },
    });

    // Synchronously right after prewarm starts, _annsCacheByPdf is ALREADY primed from local_anns_pdf_cc
    const syncCached = _getAnnsCacheEntryForTest('pdf_cc');
    assert.ok(syncCached);
    assert.equal(syncCached.anns.length, 1);
    assert.equal(syncCached.isFromCloud, false);

    // Wait a microtask for IDB provision warm to finish while Supabase is STILL pending
    await new Promise(r => setTimeout(r, 15));
    assert.deepEqual(ensureOptsSeen, { allowRemoteFetch: false });
    assert.ok(getCachedProvisionIndexSync('pdf_cc')?.provisions?.['article:2219']);

    // Trigger hover while Supabase is STILL pending -> Zero-Wait Fast Path!
    const hoverPromise = _showHoverCardForCitation({
      citation: { kind: 'article', num: '2219', par: null, key: 'article:2219', rawText: 'Art. 2219' },
      textNode: makeMockNode({ nodeType: 3, textContent: 'Art. 2219' }),
      anchorRect: { left: 100, top: 100, right: 160, bottom: 118 },
    });

    const cardState = await hoverPromise;
    assert.equal(cardState.loadingMsg, '', 'fast path must have ZERO Indexing/Loading flash');
    assert.equal(cardState.provision?.label, 'Art. 2219');
    assert.equal(cardState.anns.length, 1);
    assert.equal(cardState.anns[0].id, 'ann_local_2219');
    assert.equal(supabaseCalls, 1, 'inflight cloud refresh must be deduplicated with prewarm');

    // Card DOM already displays codal text and cached annotation without waiting on Supabase
    const { cardEl } = _getHoverCardStateForTest();
    const bodyEl = cardEl.querySelector('.codal-ref-card__body');
    const annsEl = cardEl.querySelector('.codal-ref-card__anns');
    assert.match(bodyEl.innerHTML, /Moral damages may be recovered/);
    assert.match(annsEl.childNodes[1].childNodes[1].innerHTML, /Local cached note/);

    // Now resolve the pending cloud Supabase query with an updated note -> card updates in place!
    resolveCloudQuery({
      data: [{
        id: 'ann_cloud_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        highlighted_text: 'Art. 2219.',
        notes: [],
        tags: [],
      }],
      error: null,
    });
    await prewarmPromise;
    await new Promise(r => setTimeout(r, 10));

    const updatedAnnsEl = cardEl.querySelector('.codal-ref-card__anns');
    assert.equal(_getHoverCardStateForTest().state.anns[0].id, 'ann_cloud_2219');
    assert.ok(updatedAnnsEl.childNodes[0].textContent.includes('Your Annotations (1)'));
  });

  it('5. _showHoverCardForCitation cold provision path shows "Loading provision…" and renders codal text without waiting on Supabase', async () => {
    let resolveCloudQuery;
    _mockDbFromOverride = (table) => {
      if (table === 'annotations') {
        return new Promise((resolve) => { resolveCloudQuery = resolve; });
      }
      return { data: [], error: null };
    };

    let resolveProvision;
    const hoverPromise = _showHoverCardForCitation({
      citation: { kind: 'article', num: '2205', par: null, key: 'article:2205', rawText: 'Art. 2205' },
      textNode: makeMockNode({ nodeType: 3, textContent: 'Art. 2205' }),
      anchorRect: { left: 100, top: 100, right: 160, bottom: 118 },
      deps: {
        ensurePdfProvisionIndex: () => new Promise((resolve) => { resolveProvision = resolve; }),
      },
    });

    // Immediately in loading state with "Loading provision…"
    assert.equal(_getHoverCardStateForTest().state.loadingMsg, 'Loading provision…');

    // Resolve provisions while Supabase is STILL pending -> hoverPromise resolves immediately!
    resolveProvision({
      provisions: {
        'article:2205': { key: 'article:2205', label: 'Art. 2205', page: 161, bodyText: 'Art. 2205. Damages may be recovered.' },
      },
      pages: ['Art. 2205. Damages may be recovered.'],
    });

    const state = await hoverPromise;
    assert.equal(state.loadingMsg, '');
    assert.equal(state.provision?.label, 'Art. 2205');

    // Clean up pending promise
    resolveCloudQuery({ data: [], error: null });
    await new Promise(r => setTimeout(r, 5));
  });

  it('6. saveMentioningBulletToPdf updates _annsCacheByPdf immediately and la:annotations-changed invalidates cached PDF annotations', async () => {
    let annQueries = 0;
    _mockDbFromOverride = (table) => {
      if (table === 'annotations') {
        annQueries++;
        return {
          data: [{
            id: 'ann_2219',
            pdf_file_id: 'pdf_cc',
            page: 164,
            highlighted_text: 'Art. 2219.',
            notes: [],
            tags: [],
          }],
          error: null,
        };
      }
      return { data: [], error: null };
    };

    // Warm cloud cache via _loadAnnotationsForTargetPdf
    const initial = await _loadAnnotationsForTargetPdf('pdf_cc');
    assert.equal(annQueries, 1);
    assert.equal(initial.anns[0].notes.length, 0);

    // Save a new mentioning bullet -> updates _annsCacheByPdf immediately
    await saveMentioningBulletToPdf({
      citation: { kind: 'article', num: '2219', par: null, key: 'article:2219', rawText: 'Art. 2219' },
      folderId: 'fold_child',
      targetPdf: S.pdfs[0],
      noteHtml: '<p>Instant bullet</p>',
      tagName: 'Damages › Moral Damages',
      deps: {
        ensurePdfProvisionIndex: async () => ({
          provisions: { 'article:2219': { key: 'article:2219', label: 'Art. 2219', page: 164 } },
          pages: [],
        }),
        createNote: async (annId, html, orderIdx) => ({ id: 'note_instant', annotation_id: annId, note_html: html, order_index: orderIdx }),
        addTagToAnn: async () => {},
        broadcastAnnotationsChanged: () => {},
      },
    });

    // Subsequent load sees the new note immediately with ZERO extra Supabase queries!
    const afterSave = await _loadAnnotationsForTargetPdf('pdf_cc');
    assert.equal(annQueries, 1, 'must reuse immediately-updated _annsCacheByPdf without extra Supabase query');
    assert.equal(afterSave.anns[0].notes.length, 1);
    assert.equal(afterSave.anns[0].notes[0].id, 'note_instant');

    // la:annotations-changed invalidates _annsCacheByPdf for that PDF
    globalThis.window.dispatchEvent(new CustomEvent('la:annotations-changed', { detail: { pdfId: 'pdf_cc' } }));
    assert.equal(_getAnnsCacheEntryForTest('pdf_cc'), null);

    await _loadAnnotationsForTargetPdf('pdf_cc');
    assert.equal(annQueries, 2, 'after la:annotations-changed invalidation, next load refreshes from cloud');
  });

  it('7. (Review Focus stale-inflight race) stale inflight cloud fetch from prewarm does NOT overwrite local_anns_<id> or _annsCacheByPdf if la:annotations-changed or saveMentioningBulletToPdf mutates first', async () => {
    const initialLocal = [
      {
        id: 'ann_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        highlighted_text: 'Art. 2219.',
        notes: [],
        tags: [],
      },
    ];
    globalThis.localStorage.setItem('local_anns_pdf_cc', JSON.stringify(initialLocal));

    let resolveStaleCloud;
    _mockDbFromOverride = (table) => {
      if (table === 'annotations') {
        return new Promise((resolve) => { resolveStaleCloud = resolve; });
      }
      return { data: [], error: null };
    };

    // Start prewarm with inflight cloud fetch
    const prewarmPromise = prewarmCodalRefForFolder('fold_child', {
      ensurePdfProvisionIndex: async () => null,
    });
    await new Promise(r => setTimeout(r, 10));

    // Scenario A: Another batch/editor mutates local_anns_pdf_cc and fires la:annotations-changed while prewarm is inflight
    const newerLocal = [
      {
        id: 'ann_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        highlighted_text: 'Art. 2219.',
        notes: [{ id: 'n_batch_1', annotation_id: 'ann_2219', note_html: '<p>New batch note</p>', order_index: 0 }],
        tags: [],
      },
    ];
    globalThis.localStorage.setItem('local_anns_pdf_cc', JSON.stringify(newerLocal));
    globalThis.window.dispatchEvent(new CustomEvent('la:annotations-changed', { detail: { pdfId: 'pdf_cc' } }));

    // Now the stale cloud fetch resolves with OLD empty notes
    resolveStaleCloud({
      data: [{
        id: 'ann_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        highlighted_text: 'Art. 2219.',
        notes: [],
        tags: [],
      }],
      error: null,
    });
    const prewarmResult = await prewarmPromise;

    // Must NOT overwrite local_anns_pdf_cc or _annsCacheByPdf with stale cloud data!
    const persistedA = JSON.parse(globalThis.localStorage.getItem('local_anns_pdf_cc'));
    assert.equal(persistedA[0].notes.length, 1);
    assert.equal(persistedA[0].notes[0].id, 'n_batch_1');
    assert.equal(prewarmResult.annsEntry?.anns[0].notes.length, 1);
    assert.equal(prewarmResult.annsEntry?.anns[0].notes[0].id, 'n_batch_1');

    // Scenario B: saveMentioningBulletToPdf mutates while a second inflight cloud fetch is pending
    _resetHoverCachesForTest();
    globalThis.localStorage.setItem('local_anns_pdf_cc', JSON.stringify(initialLocal));
    let resolveStaleCloud2;
    _mockDbFromOverride = (table) => {
      if (table === 'annotations') {
        return new Promise((resolve) => { resolveStaleCloud2 = resolve; });
      }
      return { data: [], error: null };
    };

    const inflightLoad = _loadAnnotationsForTargetPdf('pdf_cc');
    await new Promise(r => setTimeout(r, 10));

    await saveMentioningBulletToPdf({
      citation: { kind: 'article', num: '2219', par: null, key: 'article:2219', rawText: 'Art. 2219' },
      folderId: 'fold_child',
      targetPdf: S.pdfs[0],
      noteHtml: '<p>Saved while cloud inflight</p>',
      tagName: 'Damages',
      deps: {
        loadAnnotations: async () => JSON.parse(globalThis.localStorage.getItem('local_anns_pdf_cc')),
        ensurePdfProvisionIndex: async () => ({
          provisions: { 'article:2219': { key: 'article:2219', label: 'Art. 2219', page: 164 } },
          pages: [],
        }),
        createNote: async (annId, html, orderIdx) => ({ id: 'note_while_inflight', annotation_id: annId, note_html: html, order_index: orderIdx }),
        addTagToAnn: async () => {},
        broadcastAnnotationsChanged: () => {},
      },
    });

    resolveStaleCloud2({
      data: [{
        id: 'ann_2219',
        pdf_file_id: 'pdf_cc',
        page: 164,
        highlighted_text: 'Art. 2219.',
        notes: [],
        tags: [],
      }],
      error: null,
    });
    const staleLoadRes = await inflightLoad;

    const persistedB = JSON.parse(globalThis.localStorage.getItem('local_anns_pdf_cc'));
    assert.equal(persistedB[0].notes.length, 1);
    assert.equal(persistedB[0].notes[0].id, 'note_while_inflight');
    assert.equal(staleLoadRes.anns[0].notes.length, 1);
    assert.equal(staleLoadRes.anns[0].notes[0].id, 'note_while_inflight');
    assert.equal(staleLoadRes.byKey.get('article:2219')?.headerAnns.length, 1);
  });
});
