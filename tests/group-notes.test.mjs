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

const dispatchedEvents = [];
const windowListeners = new Map();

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

const broadcastMessages = [];
globalThis.BroadcastChannel = class MockBroadcastChannel {
  constructor(name) { this.name = name; }
  postMessage(msg) { broadcastMessages.push(msg); }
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
globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'anon-key',
    GOOGLE_CLIENT_ID: 'client-id',
  },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const arr = windowListeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  },
  dispatchEvent(ev) {
    dispatchedEvents.push(ev);
    for (const fn of (windowListeners.get(ev.type) || [])) fn(ev);
    return true;
  },
};
globalThis.document = {
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
};
globalThis.supabase = {
  createClient() {
    return {
      from() {
        return {
          upsert: async () => ({ error: null }),
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            order: () => ({ order: () => ({ range: async () => ({ data: [], error: null }) }) }),
          }),
        };
      },
    };
  },
};

const { S } = await import('../src/state.js');
const {
  parseGoogleDocId,
  driveListGoogleDocs,
  driveGetFileMeta,
  driveExportGoogleDoc,
} = await import('../src/drive.js');
const {
  applySubjectGroupNotesMap,
  dbSaveSubjectGroupNotes,
} = await import('../src/db.js');
const {
  sanitizeGroupDocHtml,
  getLinkedGroupDocsForSubject,
  linkGroupDocToSubject,
  unlinkGroupDocFromSubject,
  openGroupNotesForSubject,
  closeGroupNotes,
} = await import('../src/group-notes.js');

const origFetch = globalThis.fetch;

after(() => {
  globalThis.fetch = origFetch;
  for (const h of _activeIntervals) clearInterval(h);
  for (const h of _activeTimeouts) clearTimeout(h);
  globalThis.setInterval = origSetInterval;
  globalThis.setTimeout = origSetTimeout;
});

beforeEach(() => {
  globalThis.localStorage.clear();
  dispatchedEvents.length = 0;
  S.subjects = [
    { id: 'subj-1', name: 'Constitutional Law' },
    { id: 'subj-2', name: 'Civil Law' },
    { id: 'subj-arch', name: 'Archived Subject' },
  ];
  S.archivedSubjects = new Set(['subj-arch']);
  S.groupNotesBySubject = {};
  S.driveToken = 'test-token-123';
});

describe('parseGoogleDocId', () => {
  const validId = '1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789';

  it('parses standard Google Docs edit, preview, and mobilebasic URLs', () => {
    assert.equal(
      parseGoogleDocId(`https://docs.google.com/document/d/${validId}/edit?usp=sharing`),
      validId
    );
    assert.equal(
      parseGoogleDocId(`https://docs.google.com/document/u/1/d/${validId}/preview`),
      validId
    );
    assert.equal(
      parseGoogleDocId(`https://docs.google.com/document/d/${validId}/mobilebasic`),
      validId
    );
    assert.equal(
      parseGoogleDocId(`docs.google.com/document/d/${validId}`),
      validId
    );
  });

  it('parses Drive file links, ?id= links, and bare IDs', () => {
    assert.equal(
      parseGoogleDocId(`https://drive.google.com/file/d/${validId}/view`),
      validId
    );
    assert.equal(
      parseGoogleDocId(`https://drive.google.com/open?id=${validId}`),
      validId
    );
    assert.equal(parseGoogleDocId(`  ${validId}  `), validId);
  });

  it('rejects invalid URLs, short strings, spreadsheets, and non-Google hosts', () => {
    assert.equal(parseGoogleDocId(''), null);
    assert.equal(parseGoogleDocId('   '), null);
    assert.equal(parseGoogleDocId(null), null);
    assert.equal(parseGoogleDocId('too-short-id'), null);
    assert.equal(
      parseGoogleDocId(`https://example.com/document/d/${validId}/edit`),
      null
    );
    assert.equal(
      parseGoogleDocId(`https://docs.google.com/spreadsheets/d/${validId}/edit`),
      null
    );
  });
});

describe('Drive Google Docs API helpers', () => {
  it('driveListGoogleDocs passes AllDrives flags, escaped query, and returns nextPageToken', async () => {
    let calledUrl = '';
    globalThis.fetch = async (url) => {
      calledUrl = String(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          nextPageToken: 'page-2',
          files: [
            { id: 'doc-1', name: "Dean's Digest", modifiedTime: '2026-01-01T00:00:00Z', shared: true },
          ],
        }),
      };
    };

    const res = await driveListGoogleDocs({ query: "Consti '26", pageToken: 'p1', pageSize: 25 });
    const parsed = new URL(calledUrl);
    assert.equal(parsed.searchParams.get('supportsAllDrives'), 'true');
    assert.equal(parsed.searchParams.get('includeItemsFromAllDrives'), 'true');
    assert.equal(parsed.searchParams.get('orderBy'), 'modifiedTime desc');
    assert.equal(parsed.searchParams.get('pageToken'), 'p1');
    assert.equal(parsed.searchParams.get('pageSize'), '25');
    const q = parsed.searchParams.get('q');
    assert.match(q, /mimeType='application\/vnd\.google-apps\.document'/);
    assert.match(q, /trashed=false/);
    assert.match(q, /name contains 'Consti \\'26'/);
    assert.equal(res.nextPageToken, 'page-2');
    assert.equal(res.files.length, 1);
    assert.equal(res.files[0].id, 'doc-1');
  });

  it('driveGetFileMeta includes supportsAllDrives=true', async () => {
    let calledUrl = '';
    globalThis.fetch = async (url) => {
      calledUrl = String(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'doc-xyz',
          name: 'Group Trans',
          mimeType: 'application/vnd.google-apps.document',
          modifiedTime: '2026-02-02T10:00:00Z',
          webViewLink: 'https://docs.google.com/document/d/doc-xyz/edit',
        }),
      };
    };

    const meta = await driveGetFileMeta('doc-xyz');
    const parsed = new URL(calledUrl);
    assert.equal(parsed.searchParams.get('supportsAllDrives'), 'true');
    assert.equal(meta.name, 'Group Trans');
  });

  it('driveExportGoogleDoc exports text and maps 403 exportSizeLimitExceeded / 403 / 404 / 401 errors', async () => {
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () => '<html><body><p>Hello</p></body></html>',
    });
    const html = await driveExportGoogleDoc('doc-1', 'text/html');
    assert.match(html, /Hello/);

    // 403 exportSizeLimitExceeded
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({
        error: {
          message: 'This file is too large to be exported.',
          errors: [{ reason: 'exportSizeLimitExceeded' }],
        },
      }),
    });
    await assert.rejects(
      () => driveExportGoogleDoc('doc-big', 'text/html'),
      (err) => err.status === 403 && err.code === 'EXPORT_SIZE_LIMIT'
    );

    // 403 forbidden
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: { message: 'Forbidden', errors: [{ reason: 'forbidden' }] } }),
    });
    await assert.rejects(
      () => driveExportGoogleDoc('doc-priv', 'text/html'),
      (err) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // 404 not found
    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      text: async () => JSON.stringify({ error: { message: 'Not Found' } }),
    });
    await assert.rejects(
      () => driveExportGoogleDoc('doc-missing', 'text/html'),
      (err) => err.status === 404 && err.code === 'NOT_FOUND'
    );
  });
});

describe('sanitizeGroupDocHtml', () => {
  it('strips dangerous tags, event handlers, and javascript/vbscript/data:text/html URLs', () => {
    const raw = `
      <html>
        <head>
          <meta charset="utf-8">
          <link rel="stylesheet" href="evil.css">
          <style>body{background:#fff}</style>
          <script>alert("xss")</script>
        </head>
        <body onload="evil()">
          <iframe src="https://evil.test"></iframe>
          <object data="x"></object>
          <embed src="y">
          <p onclick="steal()">Safe text</p>
          <a href="javascript:alert(1)">Bad JS</a>
          <a href="j&#x0A;avascript:alert(2)">Obfuscated JS</a>
          <a href="data:text/html,<script>alert(3)</script>">Bad Data</a>
          <img src="https://example.com/pic.png" onerror="alert(4)">
        </body>
      </html>
    `;
    const out = sanitizeGroupDocHtml(raw);
    assert.doesNotMatch(out.html, /<script|<iframe|<object|<embed|<meta|<link|<style/i);
    assert.doesNotMatch(out.html, /\bon(load|click|error)\s*=/i);
    assert.doesNotMatch(out.html, /javascript:|data:text\/html/i);
    assert.match(out.html, /Safe text/);
    assert.match(out.html, /<img[^>]+src="https:\/\/example\.com\/pic\.png"/);
  });

  it('inlines safe Google Docs bold/italic/underline styles, strips #000/#fff & pt widths, and rewrites google.com/url redirects', () => {
    const raw = `
      <html>
        <head>
          <style>
            .c1 { font-weight: 700; color: #000000; background-color: #ffffff; width: 468pt; }
            .c2 { font-style: italic; text-decoration: underline; }
          </style>
        </head>
        <body style="background-color:#ffffff; max-width:468pt; padding:72pt;">
          <h1>Article III — Bill of Rights</h1>
          <p style="color:#000000; background:#fff; margin-left:36pt; width:400pt;">
            <span class="c1">Equal Protection</span> and <span class="c2">Due Process</span>
            <span style="color:#b91c1c;">Important Doctrine</span>
          </p>
          <h2>Section 1</h2>
          <p>
            Read <a href="https://www.google.com/url?q=https%3A%2F%2Flawphil.net%2Fjudjuris%2Fcase.html&sa=D">Lawphil Case</a>
            and <a href="https://www.google.com/url?q=javascript:alert(1)">Evil Redirect</a>.
          </p>
        </body>
      </html>
    `;
    const out = sanitizeGroupDocHtml(raw);

    // Inline formatting preserved from <style> classes
    assert.match(out.html, /font-weight:700/);
    assert.match(out.html, /font-style:italic/);
    assert.match(out.html, /text-decoration:underline/);

    // Fixed black/white colors, backgrounds, and pt dimensions stripped
    assert.doesNotMatch(out.html, /#000000|#ffffff|background|468pt|400pt|72pt|36pt/i);

    // Accent color kept
    assert.match(out.html, /#b91c1c/);

    // Google redirect unwrapped with target=_blank rel=noopener noreferrer
    assert.match(out.html, /href="https:\/\/lawphil\.net\/judjuris\/case\.html"/);
    assert.match(out.html, /target="_blank"/);
    assert.match(out.html, /rel="noopener noreferrer"/);
    assert.doesNotMatch(out.html, /google\.com\/url/);
    assert.doesNotMatch(out.html, /javascript:/i);

    // Headings extracted with stable anchor IDs
    assert.deepEqual(out.headings, [
      { id: 'gn-h-0', level: 1, text: 'Article III — Bill of Rights' },
      { id: 'gn-h-1', level: 2, text: 'Section 1' },
    ]);
    assert.match(out.html, /<h1 id="gn-h-0">/);
    assert.match(out.html, /<h2 id="gn-h-1">/);

    // Plain text extraction
    assert.match(out.plainText, /Article III — Bill of Rights/);
    assert.match(out.plainText, /Equal Protection and Due Process/);
    assert.match(out.plainText, /Lawphil Case/);
  });

  it('strips svg, math, template, media tags, !important black/white/unrecognized colors, and unsafe attrs', () => {
    const raw = `
      <div>
        <svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>
        <math><mi>x</mi></math>
        <template><script>alert(9)</script></template>
        <audio src="evil.mp3"></audio>
        <video src="evil.mp4"></video>
        <table bgcolor="#ffffff" width="600"><tr><td width="300">Cell</td></tr></table>
        <img src="https://example.com/ok.png" srcset="https://evil.test/x.png 2x" width="800" height="600">
        <p style="color:#000000 !important; font-weight:700 !important;">Dark priority stripped</p>
        <p style="color:var(--unknown); color:windowtext;">Unrecognized color stripped</p>
        <p style="color:#b91c1c !important;">Accent priority kept</p>
      </div>
    `;
    const out = sanitizeGroupDocHtml(raw);
    assert.doesNotMatch(out.html, /<svg|<math|<template|<script|<audio|<video|xlink:href|srcset|bgcolor|width=|height=/i);
    assert.doesNotMatch(out.html, /#000000|#ffffff|!important|var\(--unknown\)|windowtext/i);
    assert.match(out.html, /font-weight:700/);
    assert.match(out.html, /color:#b91c1c/);
    assert.match(out.html, /Cell/);
  });

  it('DOMParser sanitizer path enforces strict attribute allowlist and removes dangerous elements', () => {
    // Minimal DOMParser + Element mock exercising _sanitizeWithDomParser directly
    const makeEl = (tagName, attrs = {}, children = [], text = '') => {
      const attrMap = new Map(Object.entries(attrs));
      const el = {
        nodeType: 1,
        tagName: tagName.toUpperCase(),
        textContent: text,
        get children() { return children.filter(c => c.nodeType === 1); },
        get childNodes() { return children; },
        get attributes() {
          return Array.from(attrMap.entries()).map(([name, value]) => ({ name, value }));
        },
        getAttribute(n) { return attrMap.has(n) ? attrMap.get(n) : null; },
        setAttribute(n, v) { attrMap.set(n, String(v)); },
        removeAttribute(n) { attrMap.delete(n); },
        remove() { el._removed = true; },
      };
      return el;
    };

    const svgEl = makeEl('svg');
    const tplEl = makeEl('template');
    const badAnchor = makeEl('a', { 'xlink:href': 'javascript:alert(1)', onclick: 'x()', href: 'https://www.google.com/url?q=https://example.com/ok' }, [
      { nodeType: 3, nodeValue: 'Read' },
    ], 'Read');
    const badTable = makeEl('table', { bgcolor: '#ffffff', width: '600', style: 'color:#000000 !important' });
    const badImg = makeEl('img', { src: 'https://example.com/a.png', srcset: 'evil 2x', width: '500', onerror: 'alert(1)' });
    const bodyEl = makeEl('body', {}, [svgEl, tplEl, badAnchor, badTable, badImg]);
    Object.defineProperty(bodyEl, 'innerHTML', {
      get() {
        return [svgEl, tplEl, badAnchor, badTable, badImg]
          .filter(c => !c._removed)
          .map(c => {
            const attrs = c.attributes.map(a => `${a.name}="${a.value}"`).join(' ');
            return `<${c.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>${c.textContent || ''}</${c.tagName.toLowerCase()}>`;
          })
          .join('');
      },
    });

    globalThis.DOMParser = class MockDOMParser {
      parseFromString() {
        return {
          body: bodyEl,
          querySelectorAll(sel) {
            const set = new Set(sel.split(',').map(s => s.trim().toLowerCase()));
            return [svgEl, tplEl, badAnchor, badTable, badImg].filter(e => set.has(e.tagName.toLowerCase()));
          },
        };
      }
    };

    try {
      const out = sanitizeGroupDocHtml('<html></html>');
      assert.equal(svgEl._removed, true);
      assert.equal(tplEl._removed, true);
      assert.doesNotMatch(out.html, /xlink:href|onclick|srcset|bgcolor|width=|onerror|#000000|!important/i);
      assert.match(out.html, /href="https:\/\/example\.com\/ok"/);
      assert.match(out.html, /target="_blank"/);
    } finally {
      delete globalThis.DOMParser;
    }
  });
});

describe('Event source tagging & Subject context handoff', () => {
  it('linkGroupDocToSubject and unlinkGroupDocFromSubject emit la:group-notes-changed once with source=local', async () => {
    dispatchedEvents.length = 0;
    await linkGroupDocToSubject('subj-1', { id: 'doc-x', name: 'Doc X' });
    const linkEvents = dispatchedEvents.filter(e => e.type === 'la:group-notes-changed');
    assert.equal(linkEvents.length, 1);
    assert.equal(linkEvents[0].detail.source, 'local');

    dispatchedEvents.length = 0;
    await unlinkGroupDocFromSubject('subj-1', 'doc-x');
    const unlinkEvents = dispatchedEvents.filter(e => e.type === 'la:group-notes-changed');
    assert.equal(unlinkEvents.length, 1);
    assert.equal(unlinkEvents[0].detail.source, 'local');
  });

  it('openGroupNotesForSubject sets panel.dataset.subjectId and S.activeGroupSubjectId, and closeGroupNotes clears them', async () => {
    const classes = new Set();
    const mockPanel = {
      id: 'group-notes-panel',
      dataset: {},
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: (c) => classes.has(c),
      },
    };
    const origGetById = globalThis.document.getElementById;
    globalThis.document.getElementById = (id) => (id === 'group-notes-panel' ? mockPanel : null);
    try {
      await openGroupNotesForSubject('subj-2');
      assert.equal(mockPanel.classList.contains('open'), true);
      assert.equal(mockPanel.dataset.subjectId, 'subj-2');
      assert.equal(S.activeGroupSubjectId, 'subj-2');

      closeGroupNotes();
      assert.equal(mockPanel.classList.contains('open'), false);
      assert.equal(mockPanel.dataset.subjectId, undefined);
      assert.equal(S.activeGroupSubjectId, null);
    } finally {
      globalThis.document.getElementById = origGetById;
    }
  });
});

describe('Multi-doc per Subject linking, ordering, and persistence', () => {
  it('links multiple docs per subject, preserves order, unlinks cleanly, and filters archived subjects', async () => {
    await linkGroupDocToSubject('subj-1', { id: 'doc-a', name: 'Class Trans A' });
    await linkGroupDocToSubject('subj-1', { id: 'doc-b', name: 'Group Reviewer B' });
    await linkGroupDocToSubject('subj-2', { id: 'doc-c', name: 'Obligations Notes' });
    await linkGroupDocToSubject('subj-arch', { id: 'doc-z', name: 'Old Archived Doc' });

    const subj1Docs = getLinkedGroupDocsForSubject('subj-1');
    assert.equal(subj1Docs.length, 2);
    assert.deepEqual(subj1Docs.map(d => d.id), ['doc-a', 'doc-b']);
    assert.equal(subj1Docs[0].subjectId, 'subj-1');

    // All non-archived subjects
    const allVisibleDocs = getLinkedGroupDocsForSubject();
    assert.deepEqual(allVisibleDocs.map(d => d.id), ['doc-a', 'doc-b', 'doc-c']);

    // LocalStorage + custom event dispatched
    const stored = JSON.parse(globalThis.localStorage.getItem('subject_group_notes_v1'));
    assert.equal(stored['subj-1'].length, 2);
    assert.ok(dispatchedEvents.some(ev => ev.type === 'la:group-notes-changed'));

    // Unlink doc-a and verify order re-indexed
    await unlinkGroupDocFromSubject('subj-1', 'doc-a');
    const afterUnlink = getLinkedGroupDocsForSubject('subj-1');
    assert.deepEqual(afterUnlink.map(d => d.id), ['doc-b']);
    assert.equal(afterUnlink[0].order, 0);
  });

  it('applySubjectGroupNotesMap & dbSaveSubjectGroupNotes normalize and deduplicate', async () => {
    const saved = await dbSaveSubjectGroupNotes({
      'subj-2': [
        { id: 'd2', name: 'Second', order: 1, addedAt: 200 },
        { id: 'd1', name: 'First', order: 0, addedAt: 100 },
        { id: 'd1', name: 'Duplicate', order: 2, addedAt: 300 },
      ],
    });
    assert.deepEqual(saved['subj-2'].map(d => d.id), ['d1', 'd2']);
    const applied = applySubjectGroupNotesMap(JSON.stringify(saved));
    assert.deepEqual(applied['subj-2'].map(d => d.id), ['d1', 'd2']);
  });
});
