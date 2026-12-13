# Release 1: Folder Notes Cleanup, Zoom & Two-Way Codal Auto-Reference Implementation Plan

> **For agentic workers:** Execution method preserved from user & `D:\Code\GEMINI.md`: native `/swarm` (MODE D, V6.5) with disjoint file ownership, explicit `model:"gemini-4-hydrogen-high"` for routine coders, proactive `neon-coder` for the core codal-ref engine/hover/backlinks slices, 1-turn read-only `neon-reviewer` diff gate, and fan-in `verifier` executing unit + behavioral browser checks, desktop mirroring (excluding `desktop-bridge.js`), `cargo build --release`, `version.json` bump, Git Secret Shield, and tagged GitHub Release. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Release 1 of Approach A: clean up the top bar and Folder Notes toolbar, add persistent Folder Notes zoom, add Subject/Folder Default Reference PDF inheritance with local cached provision indexing, enable non-destructive Folder Notes → PDF hover/lock popovers with "+ Add mentioning bullet", and enable strict PDF → Folder Notes backlinks on provision/paragraph highlights.

**Architecture:** Split pure parsing/matching/resolution logic into a DOM-free module (`src/codal-ref-engine.js`) for deterministic Node testing, backed by an IndexedDB v5 cache store (`codal_ref_cache` in `src/pdfcache.js`, reusing existing `pdf_text_index`) and Supabase `app_settings` sync (`codal_default_pdfs_v1` in `src/db.js`). Separate indexing/settings/picker UI (`src/codal-ref.js`) from the Folder Notes hover/locked card UI (`src/codal-ref-hover.js`), and integrate backlinks cleanly into `src/annotate.js` and Folder Notes mode/zoom into `src/viewer.js`, `src/notepad.js`, `src/library.js`, `index.html`, and `src/style.css`.

**Tech Stack:** Vanilla ES Modules (`src/*.js`), HTML/CSS (`index.html`, `src/style.css`), PDF.js 3.11.174, IndexedDB (`LegalAnnotatorCache`), Supabase JS (`app_settings`, `annotations`, `annotation_notes`, `folders`), Node built-in test runner (`node --test`), Tauri Desktop mirror (`D:\Code\legal-annotator-desktop`).

**Spec:** `docs/superpowers/specs/2026-12-13-folder-notes-auto-reference-and-annotate-design.md`

## Global Constraints

- **Dual-Repo Parity:** Author all web UI/logic changes in `D:\Code\legal-annotator`; mirror touched files to `D:\Code\legal-annotator-desktop\ui\` at verification/release time; NEVER overwrite `D:\Code\legal-annotator-desktop\ui\src\desktop-bridge.js`.
- **Zero Supabase Schema Migrations:** Do NOT create new Postgres tables or alter existing schemas; sync only `codal_default_pdfs_v1` in `app_settings` and store per-note source metadata as attributes on `<div data-note-type="general" data-source-folder-id="..." data-source-topic="...">`.
- **Canonical Linked PDF IDs:** Normalize every stored and queried PDF ID to `truePdfId = pdf.linked_pdf_id || pdf.id`.
- **Non-Destructive Folder Notes HTML:** NEVER inject persistent `<span>` or `<a>` citation wrappers into `#folder-doc-editor.innerHTML`.
- **Strict PDF Backlink Eligibility:** ONLY compute/display PDF backlinks for provision-header highlights (`Art. 2205.`, `Section 49`, `Rule 110`) and numbered/lettered paragraph anchors (`(1)`, `(a)`) — never arbitrary prose highlights.
- **No Unsolicited RLS Changes:** Do NOT touch Supabase RLS settings.
- **Keep Group Notes Functional via Subject Right-Click:** Delete `#btn-group-notes` from `#toolbar.casebar` everywhere while keeping `#subj-ctx-group-notes` and `#group-notes-panel` working identically.

## Review Focus

1. **Non-open PDF tagging overwrite hazard:** Saving a mentioning bullet from Folder Notes when `S.curPDF === null` MUST pass `{ skipSaveAnn: true, skipRedraw: true }` to `addTagToAnn` and update `local_anns_<truePdfId>` directly from the loaded target annotations so `S.annotations` (empty or belonging to another PDF) never overwrites the target PDF's local cache. *(Pinned in Task 5 tests.)*
2. **Plural, bracketed & compound citation edge cases:** `Articles 2199, 2216, and 2224`, `Art. 2208(1) and (4)`, `Article 2205[1]`, and `Art. 2205, par. (2)` must each resolve to accurate spans without false-matching years, G.R. numbers, or page numbers (`"2007"`, `"G.R. No. 172122"`, `"page 2205"`). *(Pinned in Task 2 tests.)*
3. **Zero DOM mutation on `#folder-doc-editor`:** Hovering citations, refreshing `::highlight(codal-ref)`, zooming (`--folder-zoom`), and jumping via `openFolderDocAtSnippet` must leave `#folder-doc-editor.innerHTML` byte-identical (no lingering highlight spans saved to Supabase). *(Pinned in Task 3 & Task 5 tests.)*
4. **Strict backlink eligibility & zero-own-note tooltip rendering:** Random highlighted prose must yield `null` backlinks, while a provision header (`Art. 2205.`) or paragraph anchor (`(1)` resolved via preceding page text) must show "Mentioned in Folder Notes" in `_buildAnnTooltipHtml` even when `ann.notes` is empty. *(Pinned in Task 2 & Task 6 tests.)*
5. **Canonical linked PDF resolution across subjects:** Setting a linked shortcut PDF (e.g., `Sales`'s `Civil Code` shortcut with `linked_pdf_id: 'pdf_1786177138060'`) as default must canonicalize to `'pdf_1786177138060'` so provision cache, annotations, tags, and backlinks unify across `Torts`, `Sales`, and `Property`. *(Pinned in Task 2 & Task 4 tests.)*

---

## File Structure & `/swarm` Parallel Ownership Map

| Slice / Task | Owner (Swarm) | Files Owned (Disjoint `ALLOWED_PATHS`) |
|---|---|---|
| Task 1: Storage & DB Sync | `coder-storage` (`hydrogen-high`) | `src/pdfcache.js`, `src/state.js`, `src/db.js`, `tests/codal-ref-storage.test.mjs` |
| Task 2: Pure Codal Ref Engine | `neon-coder` (`neon-high`) | `src/codal-ref-engine.js`, `tests/codal-ref-engine.test.mjs` |
| Task 3: Top-Bar Cleanup, Notepad Guard & Folder Zoom | `coder-folder-ui` (`hydrogen-high`) | `index.html`, `src/style.css`, `src/viewer.js`, `src/notepad.js`, `tests/folder-notes-ui.test.mjs` |
| Task 4: Default PDF Picker, Indexer & Library Menus | `neon-coder` (Wave 2, after Tasks 1–2) | `src/codal-ref.js`, `src/library.js`, `tests/codal-ref-index.test.mjs` |
| Task 5: Folder Notes Hover/Lock Card & Bullet Save | `neon-coder` (Wave 2, after Tasks 2 & 4) | `src/codal-ref-hover.js`, `src/main.js`, `tests/codal-ref-hover.test.mjs` |
| Task 6: PDF Highlight Backlinks & Topic Chip Rendering | `coder-backlinks` (`hydrogen-high`, Wave 2, after Tasks 2–4) | `src/annotate.js`, `tests/codal-ref-backlinks.test.mjs` |

*(Note: `index.html`, `src/style.css`, and `src/viewer.js` DOM hooks/containers for Tasks 4–6 are scaffolded in Task 3 against the locked contract below so Wave 2 coders have strictly disjoint file ownership with zero merge collisions.)*

---

### Task 1: IndexedDB `codal_ref_cache` Store & Supabase `codal_default_pdfs_v1` Sync

**Files:**
- Modify: `D:\Code\legal-annotator\src\pdfcache.js` (lines 8-60, append helpers after line 679)
- Modify: `D:\Code\legal-annotator\src\state.js` (lines 16-45)
- Modify: `D:\Code\legal-annotator\src\db.js` (lines 28-35, 120-210, 278-290, 573-588)
- Test: `D:\Code\legal-annotator\tests\codal-ref-storage.test.mjs`

**Interfaces:**
- Consumes: existing `getDB()`, `_idbGetWithTimeout()`, `_runIdbWrite()` in `src/pdfcache.js`; `safeStorageGet/Set`, `db.from('app_settings')` in `src/db.js`.
- Produces:
  - `src/pdfcache.js`: `DB_VERSION = 5`, store `codal_ref_cache` (`keyPath: 'key'`), `getCodalRefCache(key: string) => Promise<object|null>`, `setCodalRefCache(record: { key: string, ... }) => Promise<boolean>`, `deleteCodalRefCache(key: string) => Promise<boolean>`.
  - `src/state.js`: `S.codalDefaultPdfs` initialized from `local_codal_default_pdfs_v1` (`{ updatedAt: number, subjects: Record<string,string>, folders: Record<string,string> }`).
  - `src/db.js`: `applyCodalDefaultPdfsMap(raw) => { updatedAt, subjects, folders }` (timestamp-wins merge with `S.codalDefaultPdfs`), `dbSaveCodalDefaultPdfs(map, { source } = {}) => Promise<void>` (writes `local_codal_default_pdfs_v1`, upserts `app_settings` key `'codal_default_pdfs_v1'`, dispatches `la:codal-default-pdfs-changed`), and dispatches `window.dispatchEvent(new CustomEvent('la:folder-notes-updated', { detail: { folderId: id, notes } }))` in `dbUpdateFolderNotes`.

- [ ] **Step 1: Write failing unit tests in `tests/codal-ref-storage.test.mjs`**
  Test:
  1. `applyCodalDefaultPdfsMap` normalizes `{ updatedAt, subjects, folders }`, rejects invalid shapes safely, and applies newer `updatedAt` over older local state (ignoring stale remote snapshots).
  2. `dbSaveCodalDefaultPdfs` persists JSON to `localStorage` under `local_codal_default_pdfs_v1` and dispatches `la:codal-default-pdfs-changed`.
  3. `dbUpdateFolderNotes` dispatches `la:folder-notes-updated` with `{ folderId, notes }`.
  4. `getCodalRefCache` / `setCodalRefCache` / `deleteCodalRefCache` gracefully return `null`/`false` when `indexedDB` is unavailable and round-trip objects when mocked IDB store exists.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-storage.test.mjs`
  Expected: FAIL (missing exports `getCodalRefCache`, `applyCodalDefaultPdfsMap`, `dbSaveCodalDefaultPdfs`).

- [ ] **Step 3: Implement IndexedDB v5 store & DB sync hooks**
  - In `src/pdfcache.js`: increment `DB_VERSION = 5`, add `const CODAL_REF_STORE = 'codal_ref_cache';`, create store in `onupgradeneeded` if absent, export `getCodalRefCache`, `setCodalRefCache`, `deleteCodalRefCache`.
  - In `src/state.js`: add `_loadInitialCodalDefaultPdfs()` reading `local_codal_default_pdfs_v1` and expose `S.codalDefaultPdfs`.
  - In `src/db.js`: add `const CODAL_DEFAULT_PDFS_SETTING_KEY = 'codal_default_pdfs_v1';`, fetch it in `dbLoad()`'s `Promise.all` alongside `GROUP_NOTES_SETTING_KEY`, merge via `applyCodalDefaultPdfsMap`, restore in offline fallback, export `applyCodalDefaultPdfsMap` & `dbSaveCodalDefaultPdfs`, and dispatch `la:folder-notes-updated` in `dbUpdateFolderNotes`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-storage.test.mjs`
  Expected: PASS (0 failures).

---

### Task 2: Pure Codal Citation, Provision Boundary & Resolution Engine (`src/codal-ref-engine.js`)

**Files:**
- Create: `D:\Code\legal-annotator\src\codal-ref-engine.js`
- Test: `D:\Code\legal-annotator\tests\codal-ref-engine.test.mjs`

**Interfaces:**
- Consumes: pure JS only (zero DOM, zero IndexedDB, zero Supabase imports).
- Produces:
  - `canonicalPdfId(pdfOrId, pdfs = []) => string` — resolves `pdf.linked_pdf_id || pdf.id` (including string ID lookup against `pdfs`).
  - `resolveDefaultRefPdf(folderId, { folders, subjects, pdfs, defaultMap }) => { pdf, truePdfId, source: 'folder'|'subject', sourceId, sourceName } | null` — walks `folder -> parent_folder_id` chain with cycle guard first, then falls back to `subject_id`; canonicalizes `truePdfId` and returns matching PDF object.
  - `computeFolderTopicTag(folderId, folders = []) => string` — returns `"Parent › Folder"` if `parent_folder_id` exists else `"Folder"` (trimmed, collapsed whitespace).
  - `parseCitationsInText(text: string) => Array<{ kind: 'article'|'section'|'rule', num: string, par: string|null, start: number, end: number, rawText: string, key: string }>` — where `key = "${kind}:${num.toLowerCase()}"`. Supports:
    - `Article 2219`, `Art. 2219`, `Art 2219`, `ART. 2219`, `Section 49`, `Sec. 49`, `§ 49`, `Rule 110`.
    - Paragraph suffixes: `Article 2205(1)`, `Article 2205[1]`, `Art. 2205(2)`, `Art. 2205, par. (1)`, `Art. 2205, paragraph 1`, `Sec. 3(a)`, compound `Art. 2208(1) and (4)` (producing separate entries for `par: '1'` and `par: '4'`).
    - Plural lists: `Articles 2199, 2216, and 2224`, `Arts. 1459, 1505, 1434, 559` (each number emits its own span with `start`/`end` offsets).
    - Rejects non-citations (`"G.R. No. 172122"`, `"June 22, 2007"`, `"page 2205"`).
  - `parseProvisionsFromPages(pages: string[]) => { provisions: Record<string, { key, kind, num, label, page, endPage, headerSnippet, bodyText, paragraphs: Record<string, { label, text, page }> }> }` — scans 1-indexed page strings for provision headers using Anti-TOC guards (reject dotted leaders `....`, `"Table of Contents"` header pages with dense consecutive numbers, or next provision `N+1` within 95 chars), captures body text up to next provision (capped at 8,000 chars), and extracts numbered `(1)` / lettered `(a)` paragraphs inside each provision.
  - `extractMentionsFromFolderHtml(html: string, folderMeta: { folderId, folderName, parentName }) => Array<{ key, kind, num, par, folderId, folderName, parentName, snippet, blockIndex }>` — parses block-level chunks (`<li>`, `<p>`, `<div>`, `<td>`, headings) from HTML safely without DOM dependency (regex/lightweight block splitter stripping tags/entities), emits deduplicated-per-block citation mentions with clean ~180-char snippets and `blockIndex`.
  - `resolveHighlightProvisionKey(ann: { highlighted_text, page }, pageTexts: string[] = []) => { key, kind, num, par: string|null } | null` — strict eligibility filter:
    1. If `highlighted_text` starts with `Article|Art.|Section|Sec.|Rule|§ <num>`, return `{ key, kind, num, par }` (extracting optional paragraph if text includes e.g. `Art. 2205(1)`).
    2. Else if `highlighted_text` starts with `(\d+[A-Za-z]?)` or `([a-z])` or `Par./Paragraph \d+`, search `pageTexts[ann.page - 1]` (and tail of `pageTexts[ann.page - 2]` if needed) prior to the highlight text to find the nearest preceding provision header; if found, return `{ key, kind, num, par }`.
    3. Otherwise return `null` (arbitrary prose highlight is strictly excluded).
  - `wrapNoteWithSourceMeta(html: string, { folderId, topic, type = 'general' }) => string` — wraps HTML in `<div data-note-type="general" data-source-folder-id="..." data-source-topic="...">...</div>` (escaping attributes safely; compatible with `annotate.js:getNoteBody`).
  - `parseNoteSourceMeta(noteHtml: string) => { folderId: string|null, topic: string|null }` — extracts attributes from the outer wrapper if present.

- [ ] **Step 1: Write failing unit tests in `tests/codal-ref-engine.test.mjs`**
  Assert all Review Focus cases #2, #4, #5 plus:
  - `canonicalPdfId` resolves a linked Civil Code shortcut in `Sales` to `pdf_1786177138060`.
  - `resolveDefaultRefPdf` inherits Subject default, honors closer Folder override, handles cycles safely without infinite loop.
  - `computeFolderTopicTag` produces `"Moral Damages › Purpose"` vs `"Damages"` for top-level.
  - `parseCitationsInText` accurately parses `Article 2219`, `Art. 2205(1)`, `Article 2205[1]`, `Art. 2205, par. (2)`, `Art. 2208(1) and (4)`, `Articles 2199, 2216, and 2224`, `Sec. 49`, and ignores `"G.R. No. 172122, June 22, 2007"` and `"page 2205"`.
  - `parseProvisionsFromPages` skips TOC lines (`Art. 2205 ...... 161` / consecutive `Art. 2205 ... Art. 2206` within 60 chars), captures real `Art. 2205` body across page breaks, and extracts `paragraphs['1']` and `paragraphs['2']`.
  - `extractMentionsFromFolderHtml` extracts mentions from real `Art. 2205` / `Art. 2208` HTML structure with clean plain snippets and `blockIndex`.
  - `resolveHighlightProvisionKey` returns `{ key: 'article:2205', par: null }` for `"Art. 2205."`, `{ key: 'article:2205', par: '1' }` for `"(1) For loss or impairment..."` using preceding page text, and `null` for `"the plaintiff must prove bad faith"`.
  - `wrapNoteWithSourceMeta` / `parseNoteSourceMeta` round-trip attributes and remain stripped cleanly by `getNoteBody`'s regex.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-engine.test.mjs`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `D:\Code\legal-annotator\src\codal-ref-engine.js`**
  Implement all exported functions cleanly with zero DOM or network dependencies.

- [ ] **Step 4: Run test to verify it passes**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-engine.test.mjs`
  Expected: PASS (0 failures).

---

### Task 3: Top-Bar Group Notes Removal, Folder Notes Toolbar Cleanup, Notepad Guard & Zoom

**Files:**
- Modify: `D:\Code\legal-annotator\index.html` (remove `#btn-group-notes` at lines 426-429; add `#folder-doc-ref-pill`, `#folder-doc-zoom-ctrl` inside `#folder-doc-viewer` lines 465-501; add `#subj-ctx-ref-pdf` inside `#subj-ctx-menu` lines 2030-2039; add `#ann-backlinks-section` placeholder inside `#ann-panel` lines 853-855; add `#mo-ref-pdf` modal container)
- Modify: `D:\Code\legal-annotator\src\style.css` (`mode-folder-doc` hiding rules, `--folder-zoom` editor scaling, `#folder-doc-zoom-ctrl`, `#folder-doc-ref-pill`, `::highlight(codal-ref)`, `.codal-ref-card` hover/locked popover styles in Day Folio & Night Casebook, `.ann-backlinks` & `.note-topic-chip` styles)
- Modify: `D:\Code\legal-annotator\src\viewer.js` (toggle `mode-folder-doc` on `#viewer-wrap` in `openFolderDoc`, `openPDFFromLibrary`, `closeActivePDF`; wire persistent Folder Notes Zoom 70%–180% step 10% + `Ctrl+`/`Ctrl-`/`Ctrl+0`/`Ctrl+wheel`; add `openFolderDocAtSnippet(fold, snippet, blockIndex)` that scrolls & transiently pulses a CSS outline on the matching element without mutating saved HTML; trigger `codal-ref` hooks lazily on folder open/edit and PDF open)
- Modify: `D:\Code\legal-annotator\src\notepad.js` (guard `#btn-notepad` click at lines 3555-3571 and `openNotepad` when `!S.curPDF` so empty drawer never opens in Folder Notes mode)
- Test: `D:\Code\legal-annotator\tests\folder-notes-ui.test.mjs`

**Interfaces:**
- Consumes: `safeStorageGet/Set` (`src/storage.js`).
- Produces:
  - DOM IDs in `index.html`:
    - Removed: `#btn-group-notes` (confirmed absent from `index.html`).
    - Kept: `#subj-ctx-group-notes`, `#group-notes-panel`.
    - Added: `#subj-ctx-ref-pdf`, `#folder-doc-ref-pill`, `#folder-doc-zoom-ctrl` (`#btn-folder-zout`, `#folder-zoom-lbl`, `#btn-folder-zin`), `#ann-backlinks-section`, `#mo-ref-pdf` (modal with `#ref-pdf-modal-title`, `#ref-pdf-modal-subtitle`, `#ref-pdf-search`, `#ref-pdf-scope-toggle`, `#ref-pdf-list`, `#ref-pdf-clear-btn`, `#ref-pdf-close-btn`).
  - `src/viewer.js`:
    - `applyFolderDocZoom(zoomFactor: number, { persist = true } = {}) => number` (clamped `0.7`..`1.8`, rounded to 0.1, sets `--folder-zoom` on `#folder-doc-viewer`, updates `#folder-zoom-lbl`, saves `folder_doc_zoom_v1`).
    - `openFolderDocAtSnippet(fold, snippet = '', blockIndex = -1) => Promise<void>` (opens folder note, waits for load, finds matching block element, scrolls smoothly into center, adds transient `.folder-ref-flash` class removed after 2.4s — NEVER mutates `#folder-doc-editor.innerHTML` text/tags!).

- [ ] **Step 1: Write failing tests in `tests/folder-notes-ui.test.mjs`**
  Test:
  1. Static HTML contract test on `index.html`: `#btn-group-notes` does NOT exist anywhere in `index.html`, `#subj-ctx-group-notes` and `#group-notes-panel` still exist, `#subj-ctx-ref-pdf`, `#folder-doc-ref-pill`, `#folder-doc-zoom-ctrl`, `#ann-backlinks-section`, and `#mo-ref-pdf` exist.
  2. Static CSS contract test on `src/style.css`: `mode-folder-doc` hides `#btn-notepad`, `#btn-theme-toggle`, `#pg-info`, `#btn-tags`, `#btn-ocr-pdf`, `#btn-bulk-annotate`; `--folder-zoom` scales `#folder-doc-editor` without `transform: scale(`.
  3. Behavioral test for `applyFolderDocZoom`: clamps `< 0.7` to `0.7`, `> 1.8` to `1.8`, steps cleanly, persists `folder_doc_zoom_v1`.
  4. Behavioral test for `#btn-notepad` guard: clicking `#btn-notepad` when `S.curPDF === null` does NOT add `.open` to `#notepad-panel`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test D:\Code\legal-annotator\tests\folder-notes-ui.test.mjs`
  Expected: FAIL (`#btn-group-notes` still present, missing zoom/mode rules).

- [ ] **Step 3: Apply edits to `index.html`, `src/style.css`, `src/viewer.js`, `src/notepad.js`**
  - Delete `#btn-group-notes` from `index.html`.
  - Add `#folder-doc-ref-pill` and `#folder-doc-zoom-ctrl` to `#folder-doc-viewer`; add `#subj-ctx-ref-pdf`, `#ann-backlinks-section`, and `#mo-ref-pdf` to `index.html`.
  - Add complete Day Folio & Night Casebook CSS in `src/style.css` for `.mode-folder-doc` hiding PDF-only topbar controls (`#btn-notepad`, `#btn-theme-toggle`, `#pg-info`, `#btn-swap-panes`, `#btn-toc`, `#btn-tags`, `#btn-ocr-pdf`, `#btn-copy-pdf-text`, `#btn-copy-pdf-instr`, `#btn-copy-pages`, `#btn-perplexity-digest`, `#btn-gemini-digest`, `#btn-bulk-annotate`, and the `.tb-sep` separator), `--folder-zoom`, `#folder-doc-zoom-ctrl`, `#folder-doc-ref-pill`, `::highlight(codal-ref)`, `.codal-ref-card`, `.ann-backlinks`, `.note-topic-chip`, and `.folder-ref-flash`.
  - In `src/viewer.js`: toggle `mode-folder-doc` on `#viewer-wrap` in `openFolderDoc`, `openPDFFromLibrary`, `closeActivePDF`; wire Folder Notes zoom buttons + `Ctrl+`/`Ctrl-`/`Ctrl+0` + `Ctrl+wheel` (active even when `#folder-doc-editor` has focus!); export `applyFolderDocZoom` and `openFolderDocAtSnippet`; lazily notify `codal-ref.js` / `codal-ref-hover.js` on folder open/edit and PDF open.
  - In `src/notepad.js`: block opening `#notepad-panel` when `!S.curPDF` (close if open, toast `'Open a PDF to use the PDF Notepad.'`, return).

- [ ] **Step 4: Run tests to verify pass**
  Run: `node --test D:\Code\legal-annotator\tests\folder-notes-ui.test.mjs`
  Expected: PASS (0 failures).

---

### Task 4: Default Reference PDF Picker, Provision/Backlink Indexer & Library Context Menus (`src/codal-ref.js` & `src/library.js`)

**Files:**
- Create: `D:\Code\legal-annotator\src\codal-ref.js`
- Modify: `D:\Code\legal-annotator\src\library.js` (add `#lib-ctx-ref-pdf` in `ensureLibCtxMenuItems` & `showLibCtxMenu` for single folder; wire `#subj-ctx-ref-pdf` in `initContextMenu`)
- Test: `D:\Code\legal-annotator\tests\codal-ref-index.test.mjs`

**Interfaces:**
- Consumes: Task 1 (`getCodalRefCache`, `setCodalRefCache`, `dbSaveCodalDefaultPdfs`), Task 2 (`canonicalPdfId`, `resolveDefaultRefPdf`, `parseProvisionsFromPages`, `extractMentionsFromFolderHtml`, `resolveHighlightProvisionKey`), `getCachedPdfTextIndex`/`setCachedPdfTextIndex` (`src/pdfcache.js`), `driveFetchPDF` (`src/drive.js`), `getOcrPageData` (`src/ocr.js`), `dbLoadFolderNotes` (`src/db.js`), `S`, `isFolderArchived` (`src/state.js`).
- Produces (`src/codal-ref.js`):
  - `resolveDefaultRefPdfForFolder(folderId) => { pdf, truePdfId, source, sourceId, sourceName } | null`
  - `setSubjectDefaultRefPdf(subjectId, pdfOrId) => Promise<void>`
  - `setFolderDefaultRefPdf(folderId, pdfOrId) => Promise<void>`
  - `clearFolderDefaultRefPdf(folderId) => Promise<void>`
  - `openRefPdfPickerModal({ mode: 'subject'|'folder', subjectId, folderId }) => void`
  - `updateFolderDocRefPill(folderId) => void`
  - `ensurePdfProvisionIndex(truePdfId, { onProgress, forceRebuild } = {}) => Promise<{ provisions, pages, total_pages } | null>` — checks `codal_ref_cache` (`provisions:<truePdfId>`), then `getCachedPdfTextIndex(truePdfId)`, else fetches PDF bytes via local cache / `driveFetchPDF` + PDF.js + OCR fallback, caches `pdf_text_index` + `provisions:<truePdfId>`.
  - `ensurePdfBacklinksIndex(truePdfId, { forceRefresh = false, includeArchived = false } = {}) => Promise<{ mentionsByKey, folderHashes, updated_at }>` — indexes locally cached linked folders immediately; runs one-time-per-device throttled background warm scan (batches of 8 via `dbLoadFolderNotes`) ONLY for linked folders in active (unarchived) subjects with `S.folderNotesMap[f.id] === true` not yet in `folderHashes` (or all linked subjects when `includeArchived: true`); stores compact `backlinks:<truePdfId>` in `codal_ref_cache` and discards raw HTML.
  - `updateFolderBacklinksForFolder(folderId, html) => Promise<void>` — incrementally updates only `folderId` in its resolved `truePdfId`'s `backlinks:<truePdfId>` cache and dispatches `la:codal-backlinks-updated`.
  - `getBacklinksForHighlight(ann, truePdfId) => { provisionKey, par, mentions: Array<{ folderId, folderName, parentName, par, snippet, blockIndex, exactPar }> } | null` — synchronous memory lookup (returns `null` for non-eligible highlights or if backlinks index not yet loaded), sorting exact paragraph matches before general article mentions.
  - `getCachedProvisionTextPages(truePdfId) => string[]` — synchronous memory accessor for `resolveHighlightProvisionKey` on paragraph anchors `(1)`.

- [ ] **Step 1: Write failing unit tests in `tests/codal-ref-index.test.mjs`**
  Test:
  1. `setSubjectDefaultRefPdf` canonicalizes a linked PDF shortcut (`linked_pdf_id`) before saving to `S.codalDefaultPdfs`.
  2. `resolveDefaultRefPdfForFolder` inherits Subject default, respects Folder override, and reverts to Subject default after `clearFolderDefaultRefPdf`.
  3. `updateFolderBacklinksForFolder` parses folder HTML, writes compact mentions to `backlinks:<truePdfId>`, removes stale mentions when an article citation is deleted from that folder, and `getBacklinksForHighlight` returns exact paragraph matches first (`exactPar: true`) while returning `null` for non-provision prose highlights.
  4. `ensurePdfBacklinksIndex` skips archived subjects by default (respecting egress budget) and includes them only when `{ includeArchived: true }`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-index.test.mjs`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/codal-ref.js` and wire `src/library.js`**
  - Implement all exports in `src/codal-ref.js`, plus listen to `la:folder-notes-updated` and `la:codal-default-pdfs-changed` to keep `#folder-doc-ref-pill` and backlinks fresh.
  - In `src/library.js`: add `#lib-ctx-ref-pdf` ("Set Reference PDF (Override)…") shown strictly for single folders (`isFolder && !isMultiFolder`) and wire both `#lib-ctx-ref-pdf` and `#subj-ctx-ref-pdf` to `openRefPdfPickerModal`.

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-index.test.mjs`
  Expected: PASS (0 failures).

---

### Task 5: Folder Notes → PDF Auto-Reference Hover Card, Lock/Pin & "+ Add Mentioning Bullet" (`src/codal-ref-hover.js`)

**Files:**
- Create: `D:\Code\legal-annotator\src\codal-ref-hover.js`
- Modify: `D:\Code\legal-annotator\src\main.js` (wire `initCodalRef()` in `init()`)
- Test: `D:\Code\legal-annotator\tests\codal-ref-hover.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`parseCitationsInText`, `computeFolderTopicTag`, `wrapNoteWithSourceMeta`), Task 4 (`resolveDefaultRefPdfForFolder`, `ensurePdfProvisionIndex`, `updateFolderDocRefPill`, `openRefPdfPickerModal`), `dbLoadAnnotations`, `dbCreateAnnotation`, `dbCreateNote`, `broadcastAnnotationsChanged` (`src/db.js`), `addTagToAnn` (`src/tags.js`), `extractNormalizedPageTokens`, `buildDocumentTextStream`, `matchCodalSectionsToPdf`, `createCanvasTextRatioMeasurer` (`src/bulk-annotate-engine.js`), `openPDFFromLibrary` (`src/viewer.js`), `jumpToPage`, `toast` (`src/ui.js`).
- Produces (`src/codal-ref-hover.js`):
  - `initCodalRef() => void` — wires `#folder-doc-editor` throttled `pointermove` (`caretRangeFromPoint` / `caretPositionFromPoint` + 180ms hover intent delay), `#folder-doc-ref-pill` click, debounced `CSS.highlights` (`::highlight(codal-ref)`) refresh on input/open, and Escape key handler to close unlocked card.
  - `refreshFolderCitationHighlights() => void` — registers transient `Range` highlights in `CSS.highlights.set('codal-ref', ...)` when `CSS.highlights` is supported; strictly read-only on DOM (ZERO mutation of `#folder-doc-editor.innerHTML`).
  - `closePinnedCodalCard() => void` — closes any pinned/hover card cleanly.
  - `extractMentioningBullet(textNode) => { html: string, plainText: string }` — climbs to closest `<li>` (or `<p>`/`<div>` block inside `#folder-doc-editor`) containing `textNode`, returning sanitized HTML + plain text without altering `#folder-doc-editor`.
  - `saveMentioningBulletToPdf({ citation, folderId, targetPdf, noteHtml, tagName, attachToHeader = false, deps }) => Promise<{ annId, noteId, createdNewHighlight: boolean }>` — works identically when `S.curPDF === null` or open:
    - Target highlight precedence: if `citation.par` is set and `!attachToHeader`, check existing annotations on `truePdfId` for a highlight on paragraph `citation.par` inside that provision first; if absent, create a new highlight on paragraph `citation.par` (computing normalized rects via `bulk-annotate-engine.js` on the target PDF's page); if `!citation.par` or `attachToHeader`, match existing provision header highlight or create one.
    - Wraps `noteHtml` via `wrapNoteWithSourceMeta(noteHtml, { folderId, topic: tagName })`.
    - Saves note via `dbCreateNote`, updates `local_anns_<truePdfId>` directly from the target PDF's loaded annotations array (NEVER writing an empty `S.annotations`), calls `addTagToAnn(targetAnn, tagName, { skipSaveAnn: true, skipRedraw: true })`, increments `S.annCounts[truePdfId]` if new highlight, and calls `broadcastAnnotationsChanged(truePdfId)`.

- [ ] **Step 1: Write failing unit tests in `tests/codal-ref-hover.test.mjs`**
  Test (Review Focus #1 & #3 + Builder Check #3):
  1. `saveMentioningBulletToPdf` when `S.curPDF === null` and `S.annotations = []` appends to an existing highlight on `truePdfId`, calls `addTagToAnn` with `{ skipSaveAnn: true, skipRedraw: true }`, and preserves all pre-existing annotations in `local_anns_<truePdfId>` (never overwrites with `[]`).
  2. `saveMentioningBulletToPdf` for paragraph citation `Art. 2205(1)` when `Art. 2205.` header is highlighted but `(1)` is NOT creates a new highlight on `(1)` when `attachToHeader: false`, and appends to the `Art. 2205.` header highlight when `attachToHeader: true`.
  3. `extractMentioningBullet` grabs strictly the closest `<li>` containing the hovered citation text node without mutating the editor DOM.
  4. `refreshFolderCitationHighlights` leaves `#folder-doc-editor.innerHTML` byte-identical.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-hover.test.mjs`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/codal-ref-hover.js` and wire `initCodalRef()` in `src/main.js`**
  - Implement hover card + Lock/Unlock toggle (1 pinned card at a time; draggable via header; independent vertical scrolling for codal body & annotations list), cited paragraph auto-highlight & scroll inside card, existing annotations viewer (loaded lazily via `dbLoadAnnotations(truePdfId)`), **Open PDF** jump to page (`openPDFFromLibrary` + `jumpToPage`), and **"+ Add mentioning bullet"** inline editable preview + tag field + optional *"or attach to Art. XXXX header"* link when citing a paragraph inside an already-highlighted article.
  - Register `safeInit(initCodalRef, 'CodalRef')` in `src/main.js`.

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-hover.test.mjs`
  Expected: PASS (0 failures).

---

### Task 6: PDF → Folder Notes Backlinks in Highlight Tooltip & Annotation Panel (`src/annotate.js`)

**Files:**
- Modify: `D:\Code\legal-annotator\src\annotate.js` (`_getAnnTooltipSig`, `_buildAnnTooltipHtml`, `openAnnPanel`, `renderNotes`, plus `la:codal-backlinks-updated` listener clearing `_tooltipHtmlCache`)
- Test: `D:\Code\legal-annotator\tests\codal-ref-backlinks.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`parseNoteSourceMeta`), Task 3 (`openFolderDocAtSnippet`), Task 4 (`ensurePdfBacklinksIndex`, `getBacklinksForHighlight`).
- Produces:
  - `_buildAnnTooltipHtml(ann)` (exported or testable helper `buildAnnTooltipHtmlForTest`): includes **"Mentioned in Folder Notes (N)"** block (top 3 folders + snippets + `"+ X more (click highlight to view & jump)"`) on eligible provision/paragraph highlights even when `ann.notes` is empty, and includes backlink count/hash in `_getAnnTooltipSig` so tooltip cache invalidates cleanly when backlinks finish indexing.
  - `renderAnnPanelBacklinks(ann)` rendered inside `#ann-backlinks-section` during `openAnnPanel(ann)`: collapsible list of all mentioning folders (`Parent › Folder` + snippet), clicking any item calls `openFolderDocAtSnippet(folder, m.snippet, m.blockIndex)`; includes compact **Refresh** button (`ensurePdfBacklinksIndex(trueId, { forceRefresh: true })`) and optional *"Include archived"* checkbox.
  - `renderNotes(ann)`: if `parseNoteSourceMeta(note.note_html)` returns a `topic`, renders a small clickable `.note-topic-chip` badge in the note card header that opens that source folder via `openFolderDoc`.

- [ ] **Step 1: Write failing unit tests in `tests/codal-ref-backlinks.test.mjs`**
  Test (Review Focus #4):
  1. Eligible provision highlight (`Art. 2205.`) with **0 own notes** and 2 backlinks still produces non-empty tooltip HTML containing `"Mentioned in Folder Notes (2)"` and the folder snippets.
  2. Arbitrary prose highlight (`"the defendant acted in bad faith"`) with 0 own notes produces empty tooltip HTML `""` (zero backlink leakage).
  3. Note card wrapped with `wrapNoteWithSourceMeta(..., { folderId: 'fold_1', topic: 'Actual or Compensatory › Earning capacity' })` renders its clean body via `getNoteBody` (no raw wrapper tags) AND exposes topic metadata via `parseNoteSourceMeta`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test D:\Code\legal-annotator\tests\codal-ref-backlinks.test.mjs`
  Expected: FAIL.

- [ ] **Step 3: Implement PDF backlinks & topic chip rendering in `src/annotate.js`**
  - Update `_getAnnTooltipSig` and `_buildAnnTooltipHtml` to query `getBacklinksForHighlight(ann, ann.pdf_file_id || S.curPDF?.linked_pdf_id || S.curPDF?.id)` and render the compact backlinks section when mentions exist.
  - Clear `_tooltipHtmlCache` and re-render `#ann-backlinks-section` on `la:codal-backlinks-updated`.
  - Implement `renderAnnPanelBacklinks(ann)` inside `openAnnPanel(ann)` and clickable `.note-topic-chip` inside `renderNotes(ann)`.

- [ ] **Step 4: Run full unit test suite & syntax check**
  Run: `node --test D:\Code\legal-annotator\tests\*.test.mjs`
  Expected: ALL existing tests + 5 new Release 1 test files PASS.

---

### Task 7: Verification, Desktop Mirroring & Tagged Release 1 Gate (`verifier` Only)

**Files:**
- Mirror modified/created web files from `D:\Code\legal-annotator\` to `D:\Code\legal-annotator-desktop\ui\` (EXCLUDING `ui/src/desktop-bridge.js`)
- Bump `D:\Code\legal-annotator-desktop\version.json` (`build + 1`, minor `version` bump, UTF-8 without BOM)

- [ ] **Step 1:** Run full `node --test D:\Code\legal-annotator\tests\*.test.mjs` and `node --check` on every modified/added `.js` file.
- [ ] **Step 2:** Run single batched headless browser behavioral verification checking:
  - `#btn-group-notes` absent from DOM; `#subj-ctx-group-notes` present.
  - Opening Folder Notes adds `mode-folder-doc`, hides `#btn-notepad` / `#btn-theme-toggle` / `#pg-info`, clicking `#btn-notepad` programmatically does not open `#notepad-panel`, Zoom `+`/`−`/`reset` updates `--folder-zoom` & `folder_doc_zoom_v1` without mutating `#folder-doc-editor.innerHTML`.
  - Hovering `Article 2205(1)` opens `.codal-ref-card`, Lock pins it, `+ Add mentioning bullet` opens inline preview.
- [ ] **Step 3:** Execute `D:\Code\GEMINI.md` 5-step Legal Annotator release sequence: mirror web → desktop (never touching `ui/src/desktop-bridge.js`) + `Get-FileHash` parity check, bump `version.json` (UTF-8 no BOM), run Git Secret Shield on both repos, compile `cargo build --release` + copy local `Legal Annotator.exe`, commit & push web `main` + desktop `main` + `v<version>` tag, and verify CI GitHub Release uploads `Legal-Annotator.exe` + `version.json`.
