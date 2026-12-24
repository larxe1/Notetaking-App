import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// Unref intervals/timers created by imported browser modules (e.g. ui.js)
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

function createMockElement(tagName = 'DIV', id = '') {
  const classes = new Set();
  const children = [];
  let _innerHTML = '';
  const el = {
    tagName,
    id,
    className: '',
    dataset: {},
    style: {
      setProperty() {},
      removeProperty() {},
    },
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) {
      _innerHTML = String(v ?? '');
      if (_innerHTML === '') children.length = 0;
    },
    textContent: '',
    value: '',
    children,
    parentNode: null,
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
      child.parentNode = el;
      children.push(child);
      return child;
    },
    prepend(child) {
      child.parentNode = el;
      children.unshift(child);
      return child;
    },
    insertAdjacentElement() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    setAttribute() {},
    getAttribute() { return null; },
    remove() {},
    contains(target) { return target === el || children.some((c) => c.contains?.(target)); },
    getClientRects() { return []; },
  };
  return el;
}

const mockLocalStorage = createMockLocalStorage();
const domById = new Map();

globalThis.localStorage = mockLocalStorage;
globalThis.document = {
  getElementById(id) { return domById.get(id) || null; },
  createElement(tag) { return createMockElement(tag.toUpperCase()); },
  createDocumentFragment() {
    const frag = createMockElement('FRAGMENT');
    return frag;
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
  body: createMockElement('BODY'),
  head: createMockElement('HEAD'),
};
globalThis.window = globalThis;
globalThis.APP_CONFIG = {
  SUPABASE_URL: 'https://test.supabase.co',
  SUPABASE_KEY: 'test-anon-key',
  GOOGLE_CLIENT_ID: 'test-client-id',
};
const mockAppSettings = new Map();
globalThis.supabase = {
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: () => {
      let eqKey = null;
      const q = {
        select() { return q; },
        eq(_col, val) { eqKey = val; return q; },
        in() { return q; },
        order() { return q; },
        maybeSingle: async () => ({
          data: eqKey && mockAppSettings.has(eqKey) ? { value: mockAppSettings.get(eqKey) } : null,
          error: null,
        }),
        single: async () => ({ data: null, error: null }),
        upsert: async () => ({ data: [], error: null }),
        update: async () => ({ data: [], error: null }),
        delete: async () => ({ data: [], error: null }),
      };
      return q;
    },
    channel: () => ({
      on() { return this; },
      subscribe() { return this; },
    }),
  }),
};
globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible' });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.location = { href: 'http://localhost/', origin: 'http://localhost', pathname: '/' };
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: false },
  configurable: true,
});
globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.BroadcastChannel = class {
  postMessage() {}
  close() {}
  addEventListener() {}
};
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => '' });

const { S } = await import('../src/state.js');
const {
  DEFAULT_SCHEDULE,
  loadScheduleData,
  saveScheduleData,
  clearSemesterSchedule,
  loadSyllabusMap,
  clearSemesterSyllabi,
  renderEditableSchedule,
} = await import('../src/schedule.js');
const {
  buildScopeHierarchy,
  collectMultiScopeMatches,
  setGroupDocsSearchProvider,
} = await import('../src/search.js');

describe('schedule empty-array persistence & semester clearing', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
    domById.clear();
    S.subjects = [
      { id: 'subj-1', name: '103: Sales' },
      { id: 'subj-2', name: '124: CrimPro' },
      { id: 'subj-3', name: '104: Torts' },
    ];
    S.folders = [];
    S.pdfs = [
      { id: 'pdf-syl-1', name: 'Sales Syllabus.pdf', folder_id: 'f-1' },
      { id: 'pdf-syl-2', name: 'CrimPro Syllabus.pdf', folder_id: 'f-2' },
    ];
    S.archivedSubjects = new Set();
  });

  it('clearSemesterSchedule persists [] and subsequent loadScheduleData returns [] (never resurrects DEFAULT_SCHEDULE)', () => {
    mockLocalStorage.setItem('gcal_sync_prefs_v1', JSON.stringify({
      collegeOnly: true,
      oauthConnected: true,
      icalUrl: 'https://calendar.example.com/test.ics',
      lastSyncedAt: 1700000000000,
    }));

    // Seed non-empty schedule first
    saveScheduleData([
      { id: 'c1', day: 'MON', subject: '103: Sales', time: '9:00 - 11:00 AM', prof: 'Atty. A' },
    ]);
    assert.equal(loadScheduleData().length, 1);

    // Clear for new semester
    const cleared = clearSemesterSchedule();
    assert.deepEqual(cleared, []);
    assert.equal(mockLocalStorage.getItem('custom_class_schedule_v1'), '[]');
    assert.deepEqual(loadScheduleData(), []);

    // Google Calendar prefs must remain untouched
    const prefsAfter = JSON.parse(mockLocalStorage.getItem('gcal_sync_prefs_v1'));
    assert.equal(prefsAfter.oauthConnected, true);
    assert.equal(prefsAfter.icalUrl, 'https://calendar.example.com/test.ics');
    assert.equal(prefsAfter.lastSyncedAt, 1700000000000);
  });

  it('fresh module load with explicit localStorage "[]" returns [] instead of DEFAULT_SCHEDULE', async () => {
    mockLocalStorage.setItem('custom_class_schedule_v1', '[]');
    const freshMod = await import(`../src/schedule.js?emptyCheck=${Date.now()}`);
    assert.deepEqual(freshMod.loadScheduleData(), []);
    assert.ok(Array.isArray(DEFAULT_SCHEDULE) && DEFAULT_SCHEDULE.length > 0);
  });

  it('fresh module load with missing localStorage key still falls back to DEFAULT_SCHEDULE', async () => {
    mockLocalStorage.removeItem('custom_class_schedule_v1');
    const freshMod = await import(`../src/schedule.js?missingCheck=${Date.now()}`);
    assert.equal(freshMod.loadScheduleData().length, DEFAULT_SCHEDULE.length);
  });

  it('cloud hydration with explicit app_settings "[]" clears schedule instead of keeping DEFAULT_SCHEDULE', async () => {
    mockLocalStorage.removeItem('custom_class_schedule_v1');
    mockAppSettings.clear();
    mockAppSettings.set('custom_class_schedule_v1', '[]');
    mockAppSettings.set('schedule_gcal_migrated_v2', '1');
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
    try {
      const freshMod = await import(`../src/schedule.js?cloudEmpty=${Date.now()}`);
      await freshMod.initEditableSchedule();
      assert.deepEqual(freshMod.loadScheduleData(), []);
      assert.equal(mockLocalStorage.getItem('custom_class_schedule_v1'), '[]');
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
      mockAppSettings.clear();
    }
  });

  it('clearSemesterSchedule renders helpful empty-state message in Weekly Docket', () => {
    const cal = createMockElement('DIV', 'welcome-calendar');
    const header = createMockElement('DIV');
    header.className = 'cal-header desk__header';
    const heading = createMockElement('DIV');
    heading.className = 'desk__heading';
    const toggleDocket = createMockElement('BUTTON', 'cal-view-toggle-docket');
    const docket = createMockElement('SECTION');
    docket.className = 'docket';
    const grid = createMockElement('DIV', 'cal-grid');
    docket.appendChild(grid);

    cal.querySelector = (sel) => {
      if (sel === '.cal-header') return header;
      if (sel === 'section.docket') return docket;
      if (sel === '#cal-grid' || sel === '.cal-grid') return grid;
      return null;
    };
    header.querySelector = (sel) => {
      if (sel === '.desk__heading') return heading;
      if (sel === '#cal-view-toggle-docket') return toggleDocket;
      return null;
    };
    docket.querySelector = () => null;
    domById.set('welcome-calendar', cal);

    clearSemesterSchedule();
    renderEditableSchedule();

    assert.equal(grid.children.length, 1);
    assert.equal(grid.children[0].className, 'cal-empty-state');
    assert.match(grid.children[0].textContent, /No classes scheduled yet/i);
    assert.match(grid.children[0].textContent, /\+ Add Class|Sync Google Calendar/i);
  });

  it('clearSemesterSyllabi removes only specified subject pointers and preserves unrelated keys', () => {
    mockLocalStorage.setItem('subj_syllabus_v1', JSON.stringify({
      'subj-1': { pdfId: 'pdf-syl-1', pdfName: 'Sales Syllabus.pdf', updatedAt: 1 },
      '103: sales': { pdfId: 'pdf-syl-1', pdfName: 'Sales Syllabus.pdf', updatedAt: 1 },
      'subj-2': { pdfId: 'pdf-syl-2', pdfName: 'CrimPro Syllabus.pdf', updatedAt: 2 },
      '124: crimpro': { pdfId: 'pdf-syl-2', pdfName: 'CrimPro Syllabus.pdf', updatedAt: 2 },
      'custom_keep': { pdfId: 'pdf-x', pdfName: 'Custom.pdf', updatedAt: 3 },
    }));
    mockLocalStorage.setItem('subj_syllabus_subj-1', 'pdf-syl-1');
    mockLocalStorage.setItem('subj_syllabus_subj-2', 'pdf-syl-2');

    clearSemesterSyllabi({ subjectIds: ['subj-1'] });

    const saved = JSON.parse(mockLocalStorage.getItem('subj_syllabus_v1'));
    assert.equal('subj-1' in saved, false);
    assert.equal('103: sales' in saved, false);
    assert.equal(saved['subj-2']?.pdfId, 'pdf-syl-2');
    assert.equal(saved['124: crimpro']?.pdfId, 'pdf-syl-2');
    assert.equal(saved['custom_keep']?.pdfId, 'pdf-x');
    assert.equal(mockLocalStorage.getItem('subj_syllabus_subj-1'), null);
    assert.equal(mockLocalStorage.getItem('subj_syllabus_subj-2'), 'pdf-syl-2');
    // PDFs themselves must never be deleted
    assert.equal(S.pdfs.length, 2);
  });

  it('clearSemesterSyllabi with subjectIds: null clears all syllabus pointers without deleting PDFs', () => {
    mockLocalStorage.setItem('subj_syllabus_v1', JSON.stringify({
      'subj-1': { pdfId: 'pdf-syl-1', pdfName: 'Sales Syllabus.pdf', updatedAt: 1 },
      'subj-2': { pdfId: 'pdf-syl-2', pdfName: 'CrimPro Syllabus.pdf', updatedAt: 2 },
    }));
    mockLocalStorage.setItem('subj_syllabus_subj-1', 'pdf-syl-1');
    mockLocalStorage.setItem('subj_syllabus_subj-2', 'pdf-syl-2');

    clearSemesterSyllabi({ subjectIds: null });

    assert.deepEqual(loadSyllabusMap(), {});
    assert.deepEqual(JSON.parse(mockLocalStorage.getItem('subj_syllabus_v1')), {});
    assert.equal(mockLocalStorage.getItem('subj_syllabus_subj-1'), null);
    assert.equal(mockLocalStorage.getItem('subj_syllabus_subj-2'), null);
    assert.equal(S.pdfs.length, 2);
  });
});

describe('search opt-in all_with_archived scope', () => {
  const subjects = [
    { id: 's-active', name: 'Constitutional Law' },
    { id: 's-arch', name: 'Old Semester Sales' },
  ];
  const folders = [
    { id: 'f-active', name: 'Bill of Rights', subject_id: 's-active', parent_folder_id: null, notes: '<p>Active doctrine note on estoppel.</p>' },
    { id: 'f-arch', name: 'Old Notes', subject_id: 's-arch', parent_folder_id: null, notes: '<p>Archived doctrine note on estoppel.</p>' },
  ];
  const pdfs = [
    { id: 'p-active', name: 'Active Case.pdf', folder_id: 'f-active' },
    { id: 'p-arch', name: 'Archived Case.pdf', folder_id: 'f-arch' },
  ];
  const archivedSubjects = new Set(['s-arch']);

  const mockGroupDocsProvider = {
    getLinkedGroupDocsForSubject(subjectId) {
      const all = [
        { id: 'gd-active', subjectId: 's-active', name: 'Active Reviewer' },
        { id: 'gd-arch', subjectId: 's-arch', name: 'Archived Reviewer' },
      ];
      return subjectId
        ? all.filter((d) => d.subjectId === subjectId)
        : all.filter((d) => d.subjectId !== 's-arch');
    },
    async getGroupDocPlainText(docId) {
      const texts = {
        'gd-active': { docId: 'gd-active', name: 'Active Reviewer', plainText: 'Active group doc explains estoppel.' },
        'gd-arch': { docId: 'gd-arch', name: 'Archived Reviewer', plainText: 'Archived group doc explains estoppel.' },
      };
      return texts[docId] || null;
    },
    async openGroupDocAndHighlight() {},
  };

  const pdfTextStore = new Map([
    ['p-active', { pdf_id: 'p-active', total_pages: 1, pages: ['Active case discusses estoppel.'], updated_at: 1 }],
    ['p-arch', { pdf_id: 'p-arch', total_pages: 1, pages: ['Archived case discusses estoppel.'], updated_at: 1 }],
  ]);

  const mockState = {
    curPDF: null,
    folders,
    subjects,
    pdfs,
    totalPages: 0,
    annotations: [],
    archivedSubjects,
  };

  beforeEach(() => {
    S.archivedSubjects = new Set(['s-arch']);
    setGroupDocsSearchProvider(mockGroupDocsProvider);
  });

  it('all_subjects excludes archived subjects while all_with_archived includes both active and archived', async () => {
    const scopesDefault = buildScopeHierarchy({
      curPDF: null,
      folders,
      subjects,
      pdfs,
      archivedSubjects,
    });
    assert.deepEqual(scopesDefault.map((s) => s.id), ['all_subjects']);

    const scopesWithArchived = buildScopeHierarchy({
      curPDF: null,
      folders,
      subjects,
      pdfs,
      archivedSubjects,
      includeArchivedOption: true,
    });
    assert.deepEqual(scopesWithArchived.map((s) => s.id), ['all_subjects', 'all_with_archived']);

    const activeScope = scopesWithArchived.find((s) => s.id === 'all_subjects');
    const allSemestersScope = scopesWithArchived.find((s) => s.id === 'all_with_archived');
    assert.equal(allSemestersScope.label, 'All Semesters (incl. Archived)');

    assert.deepEqual(activeScope.pdfIds, ['p-active']);
    assert.deepEqual(allSemestersScope.pdfIds.sort(), ['p-active', 'p-arch']);
    assert.deepEqual(allSemestersScope.folderIds.sort(), ['f-active', 'f-arch']);

    const activeRes = await collectMultiScopeMatches({
      query: 'estoppel',
      scope: activeScope,
      sourceFilter: 'all',
      state: mockState,
      groupDocsProvider: mockGroupDocsProvider,
      getPdfTextIndex: async (id) => pdfTextStore.get(id) || null,
      getNotepadAndDigest: async () => ({ notepadHtml: '', digestHtml: '' }),
      includeCurrentPdfLive: false,
    });
    const activePdfIds = activeRes.matches.filter((m) => m.kind === 'pdf_text').map((m) => m.pdfId);
    const activeFolderIds = activeRes.matches.filter((m) => m.kind === 'folder_note').map((m) => m.folderId);
    const activeGroupIds = activeRes.matches.filter((m) => m.kind === 'group_doc').map((m) => m.docId);
    assert.deepEqual(activePdfIds, ['p-active']);
    assert.deepEqual(activeFolderIds, ['f-active']);
    assert.deepEqual(activeGroupIds, ['gd-active']);

    const allRes = await collectMultiScopeMatches({
      query: 'estoppel',
      scope: allSemestersScope,
      sourceFilter: 'all',
      state: mockState,
      groupDocsProvider: mockGroupDocsProvider,
      getPdfTextIndex: async (id) => pdfTextStore.get(id) || null,
      getNotepadAndDigest: async () => ({ notepadHtml: '', digestHtml: '' }),
      includeCurrentPdfLive: false,
    });
    const allPdfIds = allRes.matches.filter((m) => m.kind === 'pdf_text').map((m) => m.pdfId).sort();
    const allFolderIds = allRes.matches.filter((m) => m.kind === 'folder_note').map((m) => m.folderId).sort();
    const allGroupIds = allRes.matches.filter((m) => m.kind === 'group_doc').map((m) => m.docId).sort();
    assert.deepEqual(allPdfIds, ['p-active', 'p-arch']);
    assert.deepEqual(allFolderIds, ['f-active', 'f-arch']);
    assert.deepEqual(allGroupIds, ['gd-active', 'gd-arch']);
  });
});
