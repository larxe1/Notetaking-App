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

function makeFakeQuery() {
  const chain = {
    select() { return chain; },
    eq() { return chain; },
    in() { return chain; },
    order() { return chain; },
    upsert() { return Promise.resolve({ data: null, error: null }); },
    update() { return chain; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); },
    then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); },
  };
  return chain;
}

globalThis.supabase = {
  createClient() {
    return { from: () => makeFakeQuery() };
  },
};

function makeMockNode({ nodeType = 1, tagName = 'DIV', id = '', textContent = '', innerHTML = '' } = {}) {
  const node = {
    nodeType,
    tagName: nodeType === 1 ? tagName.toUpperCase() : undefined,
    id,
    textContent,
    innerHTML,
    parentNode: null,
    parentElement: null,
    childNodes: [],
    style: {},
    classList: {
      _s: new Set(),
      add(...cs) { cs.forEach(c => this._s.add(c)); },
      remove(...cs) { cs.forEach(c => this._s.delete(c)); },
      contains(c) { return this._s.has(c); },
    },
    appendChild(child) {
      child.parentNode = node;
      child.parentElement = node.nodeType === 1 ? node : null;
      node.childNodes.push(child);
      return child;
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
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

globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'anon-key',
    GOOGLE_CLIENT_ID: 'client-id',
  },
  supabase: globalThis.supabase,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() { return true; },
};

after(() => {
  for (const t of _activeIntervals) clearInterval(t);
  for (const t of _activeTimeouts) clearTimeout(t);
});

const { S } = await import('../src/state.js');
const { parseNoteSourceMeta } = await import('../src/codal-ref-engine.js');
const {
  refreshFolderCitationHighlights,
  extractMentioningBullet,
  saveMentioningBulletToPdf,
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
