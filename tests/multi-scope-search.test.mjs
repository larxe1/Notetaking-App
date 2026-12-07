import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// Unref intervals/timers created by imported browser modules (e.g. ui.js title poller)
const _origSetInterval = globalThis.setInterval;
const _activeIntervals = [];
globalThis.setInterval = (fn, delay = 0, ...args) => {
  const h = _origSetInterval(fn, delay, ...args);
  h?.unref?.();
  _activeIntervals.push(h);
  return h;
};
after(() => {
  for (const h of _activeIntervals) clearInterval(h);
  globalThis.setInterval = _origSetInterval;
});

// ═══════════════════════════════════════════════════════════════════════════
// Minimal Browser + IndexedDB v4 Mock Harness (installed BEFORE module imports)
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

function createMockNode(id = '', tagName = 'DIV') {
  const classes = new Set();
  const children = [];
  const node = {
    id,
    tagName,
    style: {},
    dataset: {},
    hidden: false,
    innerHTML: '',
    textContent: '',
    value: '',
    parentNode: null,
    parentElement: null,
    children,
    classList: {
      add(...names) { names.forEach((n) => classes.add(n)); },
      remove(...names) { names.forEach((n) => classes.delete(n)); },
      contains(n) { return classes.has(n); },
      toggle(n, force) {
        if (force === undefined) {
          if (classes.has(n)) { classes.delete(n); return false; }
          classes.add(n); return true;
        }
        if (force) classes.add(n); else classes.delete(n);
        return Boolean(force);
      },
    },
    appendChild(child) {
      child.parentNode = node;
      child.parentElement = node;
      children.push(child);
      return child;
    },
    contains(target) {
      if (!target) return false;
      if (target === node) return true;
      for (const ch of children) {
        if (ch.contains?.(target)) return true;
      }
      return false;
    },
    getClientRects() { return [{ width: 100, height: 20 }]; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    select() {},
    remove() {},
    setAttribute() {},
    getAttribute() { return null; },
  };
  return node;
}

// Lightweight in-memory IndexedDB v4 mock to test pdfcache.js upgrade + CRUD
function createMockIndexedDB() {
  const dbs = new Map();
  let lastOpenedVersion = 0;

  return {
    getLastOpenedVersion() { return lastOpenedVersion; },
    open(name, version) {
      lastOpenedVersion = version;
      const req = {
        result: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };

      queueMicrotask(() => {
        let state = dbs.get(name);
        const needsUpgrade = !state || version > state.version;
        if (!state) {
          state = { version, stores: new Map() };
          dbs.set(name, state);
        }

        const db = {
          name,
          version,
          objectStoreNames: {
            contains(storeName) { return state.stores.has(storeName); },
          },
          createObjectStore(storeName, opts = {}) {
            if (!state.stores.has(storeName)) {
              state.stores.set(storeName, { keyPath: opts.keyPath, rows: new Map() });
            }
            return {};
          },
          transaction(storeName) {
            const storeMeta = state.stores.get(storeName);
            const tx = { oncomplete: null, onabort: null, onerror: null, error: null };
            tx.objectStore = () => ({
              get(key) {
                const r = { result: undefined, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  r.result = storeMeta.rows.has(key) ? structuredClone(storeMeta.rows.get(key)) : undefined;
                  r.onsuccess?.({ target: r });
                  tx.oncomplete?.();
                });
                return r;
              },
              put(val) {
                const r = { result: undefined, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  const k = val[storeMeta.keyPath];
                  storeMeta.rows.set(k, structuredClone(val));
                  r.result = k;
                  r.onsuccess?.({ target: r });
                  tx.oncomplete?.();
                });
                return r;
              },
              delete(key) {
                const r = { result: undefined, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  storeMeta.rows.delete(key);
                  r.onsuccess?.({ target: r });
                  tx.oncomplete?.();
                });
                return r;
              },
              getAllKeys() {
                const r = { result: [], onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  r.result = Array.from(storeMeta.rows.keys());
                  r.onsuccess?.({ target: r });
                  tx.oncomplete?.();
                });
                return r;
              },
            });
            return tx;
          },
        };

        req.result = db;
        if (needsUpgrade && typeof req.onupgradeneeded === 'function') {
          state.version = version;
          req.onupgradeneeded({ target: req });
        }
        req.onsuccess?.({ target: req });
      });

      return req;
    },
  };
}

const mockLS = createMockLocalStorage();
const mockIDB = createMockIndexedDB();
const domById = new Map();

globalThis.localStorage = mockLS;
globalThis.indexedDB = mockIDB;
globalThis.supabase = {
  createClient: () => ({
    from: () => ({
      select: async () => ({ data: [], error: null }),
      upsert: async () => ({ data: [], error: null }),
      update: async () => ({ data: [], error: null }),
      delete: async () => ({ data: [], error: null }),
    }),
    channel: () => ({
      on() { return this; },
      subscribe() { return this; },
    }),
  }),
};
globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible' });
globalThis.document = {
  activeElement: null,
  getElementById: (id) => domById.get(id) || null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => createMockNode('', tag.toUpperCase()),
  createDocumentFragment: () => createMockNode('', 'FRAG'),
  addEventListener() {},
  removeEventListener() {},
};
globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_KEY: 'test-anon-key',
    GOOGLE_CLIENT_ID: 'test-client-id',
  },
  location: { href: 'http://localhost/', origin: 'http://localhost', pathname: '/' },
  addEventListener() {},
  removeEventListener() {},
  getSelection: () => ({ toString: () => '', anchorNode: null, removeAllRanges() {}, addRange() {} }),
  dispatchEvent() {},
};

// Dynamic imports AFTER installing global mocks
const {
  findCrossSpanPdfMatches,
  buildScopeHierarchy,
  buildContextSnippet,
  buildPagePlainTextFromItems,
  collectMultiScopeMatches,
  setGroupDocsSearchProvider,
  drawSearchHL,
  openSearch,
  closeSearch,
} = await import('../src/search.js');

const {
  resolveCtrlFTarget,
  getPanelSearchRootIds,
} = await import('../src/panel-find.js');

const {
  getCachedGroupDoc,
  setCachedGroupDoc,
  deleteCachedGroupDoc,
  getCachedPdfTextIndex,
  setCachedPdfTextIndex,
  deleteCachedPdfTextIndex,
  listIndexedPdfIds,
} = await import('../src/pdfcache.js');

const { S } = await import('../src/state.js');

// ═══════════════════════════════════════════════════════════════════════════
// 1. Cross-Span PDF Phrase Matching Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('findCrossSpanPdfMatches', () => {
  it('matches a single-span phrase with exact sub-rect coordinates', () => {
    // 31 chars, width 310 -> 10px per char
    const items = [
      { str: 'The right to due process of law', x: 10, y: 50, w: 310, h: 12 },
    ];
    const hits = findCrossSpanPdfMatches(items, 'due process');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].startChar, 13);
    assert.equal(hits[0].endChar, 24);
    assert.equal(hits[0].rects.length, 1);
    assert.equal(hits[0].rects[0].matchX, 140);
    assert.equal(hits[0].rects[0].matchW, 110);
    assert.equal(hits[0].rects[0].matchY, 50);
    assert.equal(hits[0].rects[0].matchH, 12);
    assert.ok(hits[0].snippet.includes('<mark class="sar-mark">due process</mark>'));
  });

  it('matches a multi-word phrase split across 3 separate PDF text items', () => {
    const items = [
      { str: 'under', x: 10, y: 100, w: 40, h: 12 },
      { str: 'procedural', x: 58, y: 100, w: 80, h: 12 },
      { str: 'due', x: 146, y: 100, w: 24, h: 12 },
      { str: 'process', x: 178, y: 100, w: 56, h: 12 },
      { str: 'clause', x: 242, y: 100, w: 48, h: 12 },
    ];
    const hits = findCrossSpanPdfMatches(items, 'procedural due process');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].rects.length, 3);
    // Rect 0: "procedural"
    assert.equal(hits[0].rects[0].matchX, 58);
    assert.equal(hits[0].rects[0].matchW, 80);
    // Rect 1: "due"
    assert.equal(hits[0].rects[1].matchX, 146);
    assert.equal(hits[0].rects[1].matchW, 24);
    // Rect 2: "process"
    assert.equal(hits[0].rects[2].matchX, 178);
    assert.equal(hits[0].rects[2].matchW, 56);
    assert.ok(hits[0].snippet.includes('<mark class="sar-mark">procedural due process</mark>'));
  });

  it('matches a phrase wrapped across two different lines with two rects', () => {
    const items = [
      { str: 'The doctrine of substantive due', x: 200, y: 100, w: 248, h: 12 },
      { str: 'process protects fundamental liberty', x: 20, y: 118, w: 288, h: 12 },
    ];
    const hits = findCrossSpanPdfMatches(items, 'substantive due process');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].rects.length, 2);
    assert.equal(hits[0].rects[0].matchY, 100);
    assert.equal(hits[0].rects[1].matchY, 118);
    assert.equal(hits[0].rects[1].matchX, 20);
  });

  it('handles intra-word kerning splits without injecting a spurious space', () => {
    const items = [
      { str: 'Consti', x: 10, y: 80, w: 42, h: 12 },
      { str: 'tutional', x: 52, y: 80, w: 56, h: 12 },
    ];
    assert.equal(buildPagePlainTextFromItems(items), 'Constitutional');
    const hits = findCrossSpanPdfMatches(items, 'constitutional');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].rects.length, 2);
  });

  it('finds multiple case-insensitive occurrences on the same page', () => {
    const items = [
      { str: 'Notice and HEARING are required.', x: 10, y: 40, w: 256, h: 12 },
      { str: 'A fair hearing must precede deprivation.', x: 10, y: 60, w: 320, h: 12 },
    ];
    const hits = findCrossSpanPdfMatches(items, 'hearing');
    assert.equal(hits.length, 2);
    assert.equal(hits[0].rects[0].matchY, 40);
    assert.equal(hits[1].rects[0].matchY, 60);
    assert.ok(hits[0].snippet.includes('<mark class="sar-mark">HEARING</mark>'));
    assert.ok(hits[1].snippet.includes('<mark class="sar-mark">hearing</mark>'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. Context Snippet & XSS Escaping Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('buildContextSnippet', () => {
  it('escapes HTML/script payloads before wrapping match in <mark class="sar-mark">', () => {
    const raw = 'Alert <script>alert("xss")</script> & due process <img src=x onerror=1>';
    const idx = raw.indexOf('due process');
    const html = buildContextSnippet(raw, idx, 'due process'.length, 200);
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(html.includes('<mark class="sar-mark">due process</mark>'));
  });

  it('centers context window with ellipsis around matches inside long text', () => {
    const prefix = 'A '.repeat(80);
    const suffix = ' Z'.repeat(80);
    const full = `${prefix}equal protection${suffix}`;
    const idx = full.indexOf('equal protection');
    const html = buildContextSnippet(full, idx, 'equal protection'.length, 80);
    assert.ok(html.startsWith('…'));
    assert.ok(html.endsWith('…'));
    assert.ok(html.includes('<mark class="sar-mark">equal protection</mark>'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. Hierarchical Scope Ladder Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('buildScopeHierarchy', () => {
  const subjects = [
    { id: 'subj-consti', name: 'Constitutional Law' },
    { id: 'subj-crim', name: 'Criminal Law' },
    { id: 'subj-arch', name: 'Old Semester' },
  ];
  const folders = [
    { id: 'f-root', name: 'Bill of Rights', subject_id: 'subj-consti', parent_folder_id: null },
    { id: 'f-mid', name: 'Due Process', subject_id: 'subj-consti', parent_folder_id: 'f-root' },
    { id: 'f-leaf', name: 'Procedural DP', subject_id: 'subj-consti', parent_folder_id: 'f-mid' },
    { id: 'f-sib', name: 'Substantive DP', subject_id: 'subj-consti', parent_folder_id: 'f-mid' },
    { id: 'f-crim', name: 'Book 1', subject_id: 'subj-crim', parent_folder_id: null },
    { id: 'f-arch', name: 'Archived Folder', subject_id: 'subj-arch', parent_folder_id: null },
  ];
  const pdfs = [
    { id: 'pdf-1', name: 'Ang Tibay.pdf', folder_id: 'f-leaf' },
    { id: 'pdf-2', name: 'White Light.pdf', folder_id: 'f-sib' },
    { id: 'pdf-3', name: 'People v. X.pdf', folder_id: 'f-crim' },
    { id: 'pdf-arch', name: 'Old Case.pdf', folder_id: 'f-arch' },
  ];
  const archivedSubjects = new Set(['subj-arch']);

  it('builds full 3-level ladder for an open PDF: This Doc -> Subfolder -> Parent -> Root -> Subject -> All Subjects', () => {
    const scopes = buildScopeHierarchy({
      curPDF: pdfs[0],
      activeFolderId: null,
      folders,
      subjects,
      pdfs,
      archivedSubjects,
    });

    assert.deepEqual(
      scopes.map((s) => s.id),
      ['this_doc', 'folder:f-leaf', 'folder:f-mid', 'folder:f-root', 'subject:subj-consti', 'all_subjects']
    );
    assert.equal(scopes[0].label, 'This Doc');
    assert.equal(scopes[0].docKind, 'pdf');
    assert.equal(scopes[1].label, 'Subfolder: Procedural DP');
    assert.deepEqual(scopes[1].pdfIds, ['pdf-1']);
    assert.equal(scopes[2].label, 'Folder: Due Process');
    assert.deepEqual(scopes[2].pdfIds.sort(), ['pdf-1', 'pdf-2']);
    assert.equal(scopes[3].label, 'Folder: Bill of Rights');
    assert.equal(scopes[4].label, 'Subject: Constitutional Law');
    assert.equal(scopes[5].label, 'All Subjects');
    // Archived subject PDF excluded from All Subjects
    assert.ok(!scopes[5].pdfIds.includes('pdf-arch'));
    assert.ok(scopes[5].pdfIds.includes('pdf-3'));
  });

  it('builds Folder Note scope when viewing a Folder Note with curPDF === null', () => {
    const scopes = buildScopeHierarchy({
      curPDF: null,
      activeFolderId: 'f-mid',
      isFolderDocVisible: true,
      folders,
      subjects,
      pdfs,
      archivedSubjects,
    });

    assert.equal(scopes[0].id, 'this_doc');
    assert.equal(scopes[0].docKind, 'folder_note');
    assert.deepEqual(scopes[0].folderIds, ['f-mid']);
    assert.equal(scopes[1].id, 'folder:f-mid');
    assert.equal(scopes[2].id, 'folder:f-root');
    assert.equal(scopes[3].id, 'subject:subj-consti');
    assert.equal(scopes[4].id, 'all_subjects');
  });

  it('returns All Subjects on Home / Study Desk with no open doc', () => {
    const scopes = buildScopeHierarchy({
      curPDF: null,
      activeFolderId: null,
      activeGroupSubjectId: null,
      isFolderDocVisible: false,
      folders,
      subjects,
      pdfs,
      archivedSubjects,
    });
    assert.deepEqual(scopes.map((s) => s.id), ['all_subjects']);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. Focus-Aware Ctrl+F Routing & Panel Search Roots Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('Focus-aware Ctrl+F routing & panel search roots', () => {
  let notepadPanel, npEditor, npHighlightsPane, annPanel, groupNotesPanel, gnotesBody, canvasScroll, folderDocViewer, folderDocEditor;

  beforeEach(() => {
    domById.clear();
    notepadPanel = createMockNode('notepad-panel');
    npEditor = createMockNode('np-editor');
    npHighlightsPane = createMockNode('np-highlights-pane');
    notepadPanel.appendChild(npEditor);
    notepadPanel.appendChild(npHighlightsPane);

    annPanel = createMockNode('ann-panel');
    groupNotesPanel = createMockNode('group-notes-panel');
    gnotesBody = createMockNode('gnotes-doc-body');
    groupNotesPanel.appendChild(gnotesBody);

    canvasScroll = createMockNode('canvas-scroll');
    folderDocViewer = createMockNode('folder-doc-viewer');
    folderDocEditor = createMockNode('folder-doc-editor');
    folderDocViewer.appendChild(folderDocEditor);

    for (const el of [notepadPanel, npEditor, npHighlightsPane, annPanel, groupNotesPanel, gnotesBody, canvasScroll, folderDocViewer, folderDocEditor]) {
      domById.set(el.id, el);
    }
  });

  it('routes Ctrl+F to global search when PDF viewer is focused even if Notepad panel is open', () => {
    notepadPanel.classList.add('open');
    const res = resolveCtrlFTarget({
      activeElement: canvasScroll,
      selectionAnchorNode: null,
      lastSurfaceId: 'main',
      getElementById: (id) => domById.get(id) || null,
    });
    assert.equal(res.target, 'global');
    assert.equal(res.panel, null);
  });

  it('routes Ctrl+F to Notepad panel when focus is inside #np-editor', () => {
    notepadPanel.classList.add('open');
    const res = resolveCtrlFTarget({
      activeElement: npEditor,
      selectionAnchorNode: null,
      lastSurfaceId: 'main',
      getElementById: (id) => domById.get(id) || null,
    });
    assert.equal(res.target, 'panel');
    assert.equal(res.panel.id, 'notepad-panel');
  });

  it('routes Ctrl+F to Group Notes panel when it is open and last interacted', () => {
    groupNotesPanel.classList.add('open');
    const res = resolveCtrlFTarget({
      activeElement: null,
      selectionAnchorNode: null,
      lastSurfaceId: 'group-notes-panel',
      getElementById: (id) => domById.get(id) || null,
    });
    assert.equal(res.target, 'panel');
    assert.equal(res.panel.id, 'group-notes-panel');
  });

  it('routes Ctrl+F to global search when Folder Notes editor is focused (even if side panel open)', () => {
    notepadPanel.classList.add('open');
    const res = resolveCtrlFTarget({
      activeElement: folderDocEditor,
      selectionAnchorNode: null,
      lastSurfaceId: 'notepad-panel',
      getElementById: (id) => domById.get(id) || null,
    });
    assert.equal(res.target, 'global');
  });

  it('includes np-highlights-pane in notepad-panel search roots and gnotes-doc-body in group-notes-panel', () => {
    assert.deepEqual(getPanelSearchRootIds('notepad-panel'), ['np-editor', 'np-digest-editor', 'np-highlights-pane']);
    assert.deepEqual(getPanelSearchRootIds('ann-panel'), ['ann-notes', 'note-editor']);
    assert.deepEqual(getPanelSearchRootIds('group-notes-panel'), ['gnotes-doc-body']);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 5. Multi-Scope Aggregation (PDFs, Folder Notes, Notepads, Group Docs)
// ═══════════════════════════════════════════════════════════════════════════

describe('collectMultiScopeMatches with mocked Group Docs provider', () => {
  const subjects = [
    { id: 's-consti', name: 'Constitutional Law' },
    { id: 's-civ', name: 'Civil Law' },
    { id: 's-arch', name: 'Archived' },
  ];
  const folders = [
    { id: 'f-1', name: 'Due Process', subject_id: 's-consti', parent_folder_id: null, notes: '<p>Folder note on <b>habeas corpus</b> writ.</p>' },
    { id: 'f-2', name: 'Contracts', subject_id: 's-civ', parent_folder_id: null, notes: '<p>Civil obligations and habeas corpus comparison.</p>' },
    { id: 'f-arch', name: 'Old', subject_id: 's-arch', parent_folder_id: null, notes: '<p>Archived habeas corpus note.</p>' },
  ];
  const pdfs = [
    { id: 'p-1', name: 'Villavicencio.pdf', folder_id: 'f-1' },
    { id: 'p-2', name: 'UnindexedCase.pdf', folder_id: 'f-1' },
    { id: 'p-3', name: 'Obligations.pdf', folder_id: 'f-2' },
  ];
  const mockState = {
    subjects,
    folders,
    pdfs,
    curPDF: pdfs[0],
    pdfDoc: null,
    totalPages: 0,
    annotations: [],
    archivedSubjects: new Set(['s-arch']),
  };

  const pdfTextStore = new Map([
    ['p-1', { pdf_id: 'p-1', total_pages: 2, pages: ['Page one intro', 'The privilege of the writ of habeas corpus shall not be suspended.'], updated_at: 1 }],
    ['p-3', { pdf_id: 'p-3', total_pages: 1, pages: ['Civil law mentions habeas corpus briefly.'], updated_at: 1 }],
  ]);

  const mockGroupDocsProvider = {
    getLinkedGroupDocsForSubject(subjectId) {
      const all = [
        { id: 'gd-1', subjectId: 's-consti', name: 'Consti Reviewer 2026' },
        { id: 'gd-2', subjectId: 's-civ', name: 'Civil Law Master Notes' },
        { id: 'gd-arch', subjectId: 's-arch', name: 'Archived Group Doc' },
      ];
      return subjectId ? all.filter((d) => d.subjectId === subjectId) : all.filter((d) => d.subjectId !== 's-arch');
    },
    async getGroupDocPlainText(docId) {
      const texts = {
        'gd-1': { docId: 'gd-1', name: 'Consti Reviewer 2026', plainText: 'Group reviewer explains writ of habeas corpus and amparo.' },
        'gd-2': { docId: 'gd-2', name: 'Civil Law Master Notes', plainText: 'Civil notes cross-reference habeas corpus remedies.' },
        'gd-arch': { docId: 'gd-arch', name: 'Archived Group Doc', plainText: 'Archived habeas corpus text.' },
      };
      return texts[docId] || null;
    },
    async openGroupDocAndHighlight() {},
  };

  beforeEach(() => {
    S.archivedSubjects = new Set(['s-arch']);
    setGroupDocsSearchProvider(mockGroupDocsProvider);
  });

  it('This Doc scope stays scoped to the current PDF + its Notepad/Digest and excludes Group Docs', async () => {
    const scopes = buildScopeHierarchy({
      curPDF: pdfs[0],
      folders,
      subjects,
      pdfs,
      archivedSubjects: mockState.archivedSubjects,
    });
    const thisDoc = scopes.find((s) => s.id === 'this_doc');

    const { matches } = await collectMultiScopeMatches({
      query: 'habeas corpus',
      scope: thisDoc,
      sourceFilter: 'all',
      state: mockState,
      groupDocsProvider: mockGroupDocsProvider,
      getPdfTextIndex: async (id) => pdfTextStore.get(id) || null,
      getNotepadAndDigest: async (id) => id === 'p-1'
        ? { notepadHtml: '<p>My notepad on habeas corpus</p>', digestHtml: '<p>Digest holding on habeas corpus</p>' }
        : { notepadHtml: '', digestHtml: '' },
      includeCurrentPdfLive: false,
    });

    const kinds = matches.map((m) => m.kind).sort();
    assert.deepEqual(kinds, ['digest', 'notepad', 'pdf_text']);
    assert.ok(matches.every((m) => m.pdfId === 'p-1'));
  });

  it('Subject scope aggregates PDFs, Folder Notes, Notepads, AND only that Subject Group Docs, reporting unindexed PDFs honestly', async () => {
    const scopes = buildScopeHierarchy({
      curPDF: pdfs[0],
      folders,
      subjects,
      pdfs,
      archivedSubjects: mockState.archivedSubjects,
    });
    const constiScope = scopes.find((s) => s.id === 'subject:s-consti');

    const { matches, stats } = await collectMultiScopeMatches({
      query: 'habeas corpus',
      scope: constiScope,
      sourceFilter: 'all',
      state: mockState,
      groupDocsProvider: mockGroupDocsProvider,
      getPdfTextIndex: async (id) => pdfTextStore.get(id) || null,
      getNotepadAndDigest: async () => ({ notepadHtml: '', digestHtml: '' }),
      includeCurrentPdfLive: false,
    });

    assert.equal(stats.totalPdfCount, 2);
    assert.equal(stats.indexedPdfCount, 1);
    assert.equal(stats.unindexedPdfs.length, 1);
    assert.equal(stats.unindexedPdfs[0].id, 'p-2');

    const kinds = new Set(matches.map((m) => m.kind));
    assert.ok(kinds.has('pdf_text'));
    assert.ok(kinds.has('folder_note'));
    assert.ok(kinds.has('group_doc'));
    // Must only include s-consti group doc, NOT s-civ
    const gdMatches = matches.filter((m) => m.kind === 'group_doc');
    assert.equal(gdMatches.length, 1);
    assert.equal(gdMatches[0].docId, 'gd-1');
    assert.ok(gdMatches[0].snippetHtml.includes('<mark class="sar-mark">habeas corpus</mark>'));
  });

  it('All Subjects scope aggregates across all non-archived subjects including multiple Group Docs', async () => {
    const scopes = buildScopeHierarchy({
      curPDF: null,
      activeFolderId: null,
      folders,
      subjects,
      pdfs,
      archivedSubjects: mockState.archivedSubjects,
    });
    const allScope = scopes.find((s) => s.id === 'all_subjects');

    const { matches } = await collectMultiScopeMatches({
      query: 'habeas corpus',
      scope: allScope,
      sourceFilter: 'all',
      state: mockState,
      groupDocsProvider: mockGroupDocsProvider,
      getPdfTextIndex: async (id) => pdfTextStore.get(id) || null,
      getNotepadAndDigest: async () => ({ notepadHtml: '', digestHtml: '' }),
      includeCurrentPdfLive: false,
    });

    const gdIds = matches.filter((m) => m.kind === 'group_doc').map((m) => m.docId).sort();
    assert.deepEqual(gdIds, ['gd-1', 'gd-2']);
    const folderIds = matches.filter((m) => m.kind === 'folder_note').map((m) => m.folderId).sort();
    assert.deepEqual(folderIds, ['f-1', 'f-2']);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 6. IndexedDB v4 Cache Stores in pdfcache.js
// ═══════════════════════════════════════════════════════════════════════════

describe('pdfcache.js IndexedDB v4 stores (group_notes_cache & pdf_text_index)', () => {
  it('opens DB version 4 and supports CRUD for group_notes_cache and pdf_text_index', async () => {
    const gOk = await setCachedGroupDoc({
      doc_id: 'gdoc-123',
      name: 'Crim Law Group Notes',
      modifiedTime: '2026-12-07T00:00:00Z',
      webViewLink: 'https://docs.google.com/document/d/gdoc-123/edit',
      html: '<p>Actus reus</p>',
      plainText: 'Actus reus',
      cachedAt: 1700000000000,
    });
    assert.equal(gOk, true);
    assert.equal(mockIDB.getLastOpenedVersion(), 4);

    const gLoaded = await getCachedGroupDoc('gdoc-123');
    assert.equal(gLoaded.doc_id, 'gdoc-123');
    assert.equal(gLoaded.plainText, 'Actus reus');

    const gDel = await deleteCachedGroupDoc('gdoc-123');
    assert.equal(gDel, true);
    assert.equal(await getCachedGroupDoc('gdoc-123'), null);

    const pOk = await setCachedPdfTextIndex({
      pdf_id: 'pdf-99',
      total_pages: 2,
      pages: ['First page text', 'Second page text'],
      updated_at: 1700000001000,
    });
    assert.equal(pOk, true);

    const pLoaded = await getCachedPdfTextIndex('pdf-99');
    assert.equal(pLoaded.pdf_id, 'pdf-99');
    assert.equal(pLoaded.total_pages, 2);
    assert.deepEqual(pLoaded.pages, ['First page text', 'Second page text']);

    const ids = await listIndexedPdfIds();
    assert.ok(ids.includes('pdf-99'));

    const pDel = await deleteCachedPdfTextIndex('pdf-99');
    assert.equal(pDel, true);
    assert.equal(await getCachedPdfTextIndex('pdf-99'), null);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 7. Multi-Rect Search Highlight Rendering (drawSearchHL)
// ═══════════════════════════════════════════════════════════════════════════

describe('drawSearchHL multi-rect rendering', () => {
  it('renders one .srch-hi box per spanned rect and toggles .current without duplicating', () => {
    const srchOv = createMockNode('srch-ov');
    srchOv.querySelectorAll = (sel) => {
      const m = sel.match(/data-sridx="(\d+)"/);
      if (!m) return [];
      return srchOv.children.filter((c) => c.dataset?.sridx === m[1]);
    };
    S.pages = { 1: { rendered: true, srchOv } };

    const res = {
      page: 1,
      rects: [
        { matchX: 10, matchY: 100, matchW: 50, matchH: 12 },
        { matchX: 20, matchY: 118, matchW: 60, matchH: 12 },
      ],
    };
    S.searchResults = [res];

    drawSearchHL(res, false, 0);
    assert.equal(srchOv.children.length, 2);
    assert.equal(srchOv.children[0].dataset.sridx, '0');
    assert.equal(srchOv.children[1].dataset.sridx, '0');
    assert.ok(!srchOv.children[0].classList.contains('current'));

    // Re-calling with isCurrent=true updates existing rects without creating duplicates
    drawSearchHL(res, true, 0);
    assert.equal(srchOv.children.length, 2);
    assert.ok(srchOv.children[0].classList.contains('current'));
    assert.ok(srchOv.children[1].classList.contains('current'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 8. Regression: Expanding Group Notes Search Preserves Subject Context
// ═══════════════════════════════════════════════════════════════════════════

describe('openSearch preserves Group Notes subject context across closeOtherPanels', () => {
  it('captures activeGroupSubjectId before closeOtherPanels closes #group-notes-panel and clears it on closeSearch', () => {
    domById.clear();
    const searchPanel = createMockNode('search-panel');
    const searchTop = createMockNode('search-top');
    const searchInput = createMockNode('search-input', 'INPUT');
    const searchCount = createMockNode('search-count', 'SPAN');
    const searchClose = createMockNode('search-close-btn', 'BUTTON');
    const searchResults = createMockNode('search-ann-results');
    const searchScopeBar = createMockNode('search-scope-bar');
    const searchScopeSelect = createMockNode('search-scope-select', 'SELECT');
    const searchExpandBtn = createMockNode('search-expand-btn', 'BUTTON');
    const searchColorFilter = createMockNode('search-color-filter');
    const searchTagBar = createMockNode('search-tag-bar');
    const groupNotesPanel = createMockNode('group-notes-panel');

    searchTop.appendChild(searchInput);
    searchTop.appendChild(searchCount);
    searchTop.appendChild(searchExpandBtn);
    searchTop.appendChild(searchClose);
    searchScopeBar.appendChild(searchScopeSelect);
    searchPanel.appendChild(searchTop);
    searchPanel.appendChild(searchScopeBar);
    searchPanel.appendChild(searchColorFilter);
    searchPanel.appendChild(searchTagBar);
    searchPanel.appendChild(searchResults);

    // Track options appended to #search-scope-select
    searchScopeSelect.appendChild = (frag) => {
      for (const opt of frag.children || []) searchScopeSelect.children.push(opt);
      return frag;
    };
    const origSetInnerHTML = Object.getOwnPropertyDescriptor(searchScopeSelect, 'innerHTML');
    Object.defineProperty(searchScopeSelect, 'innerHTML', {
      get() { return ''; },
      set() { searchScopeSelect.children.length = 0; },
      configurable: true,
    });

    for (const el of [
      searchPanel, searchTop, searchInput, searchCount, searchClose,
      searchResults, searchScopeBar, searchScopeSelect, searchExpandBtn,
      searchColorFilter, searchTagBar, groupNotesPanel,
    ]) {
      domById.set(el.id, el);
    }

    S.curPDF = null;
    S.activeFolderId = null;
    S.subjects = [{ id: 's-consti', name: 'Constitutional Law' }];
    S.folders = [{ id: 'f-1', name: 'Bill of Rights', subject_id: 's-consti', parent_folder_id: null }];
    S.pdfs = [];
    S.archivedSubjects = new Set();

    // Group Notes panel is currently open for Constitutional Law
    groupNotesPanel.classList.add('open');
    groupNotesPanel.dataset.subjectId = 's-consti';

    openSearch({ expanded: true });

    // closeOtherPanels closed #group-notes-panel, yet subject context MUST still be in scope selector!
    assert.equal(groupNotesPanel.classList.contains('open'), false);
    const scopeValues = searchScopeSelect.children.map((opt) => opt.value);
    assert.deepEqual(scopeValues, ['this_doc', 'subject:s-consti', 'all_subjects']);

    // closeSearch clears the captured subject context
    closeSearch();
    openSearch({ expanded: false });
    const afterCloseValues = searchScopeSelect.children.map((opt) => opt.value);
    assert.deepEqual(afterCloseValues, ['all_subjects']);
    if (origSetInnerHTML) Object.defineProperty(searchScopeSelect, 'innerHTML', origSetInnerHTML);
  });
});
