# Folder Notes Cleanup, Two-Way Codal Auto-Reference & Smart Auto-Annotate — Design Spec

**Date:** 2026-12-13
**Status:** Approved by user
**Repos:** `D:\Code\legal-annotator` (Web UI source of truth), `D:\Code\legal-annotator-desktop` (Tauri Desktop wrapper; mirrors `src/` to `ui/src/` excluding `desktop-bridge.js`)
**Delivery Strategy:** Approach A — Shared Fast Local Index + 2 Focused Releases

---

## 1. Intent & Why

The user studies law in Legal Annotator by keeping deep doctrinal Folder Notes organized hierarchically (e.g., `Torts` → `Damages` → `Actual or Compensatory` → `Earning capacity, business standing`) alongside a shared primary codal PDF (e.g., `Civil Code`, linked via `linked_pdf_id` across `Torts`, `Sales`, and `Property`).

Today, studying across Folder Notes and the Codal PDF has four major friction points:
1. **Folder Notes UX friction:** Opening Folder Notes leaves irrelevant PDF-only buttons in the top bar (including `Notepad`, which opens an empty right drawer that shifts/resizes the paper, `Casebook`/`Folio`, and `Group Notes`), and there is no zoom control for reading Folder Notes.
2. **One-way separation between Folder Notes and Codal provisions:** When Folder Notes cite `Article 2219` or `Art. 2205(1)`, the user cannot hover to inspect the codal text, read existing annotations, or push that mentioning bullet onto the provision — and conversely, when hovering a provision highlight in the PDF, the user cannot see which Folder Notes mention that provision.
3. **Auto-Annotate structural blind spots:** Real Folder Notes frequently contain paragraph-targeted subheadings (e.g., `1. Loss or Impairment of Earning Capacity (Article 2205[1])`), unquoted doctrinal bullets and comparison tables after Phrase-by-Phrase blocks (e.g., `Article 2208`), or child folders with no explicit provision header at all (e.g., `Injury to business standing or commercial credit`). Fuzzy and Not Found rows also give no diagnostic explanation.
4. **Tagging & Duplicate friction:** Launching Auto-Annotate requires manual copy/paste while inside a PDF, appending to an existing highlight does not add the new topic tag, shared provisions risk overlapping highlights instead of clean multi-tagging, and duplicates (like duplicate `Article 1262`, `Article 1263`, `Article 1165` highlights already present in the user's Civil Code) have no side-by-side comparison or quick `×` cleanup workflow.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Release 1 (UI Cleanup + Two-Way Codal Auto-Reference):**
  1. Remove `Group Notes` (`#btn-group-notes`) from the top bar everywhere; keep it strictly on Subject right-click (`#subj-ctx-group-notes`).
  2. Clean up the top bar when viewing Folder Notes (hide `Notepad`, `Casebook`/`Folio`, page counter, and PDF-only buttons; block empty Notepad opening when `S.curPDF` is null) and add persistent Zoom In/Out (`− 100% +` + `Ctrl +`/`−`/`0` + `Ctrl + wheel`) for Folder Notes.
  3. Add Default Reference PDF inheritance (`Subject` → `Folder` → `Subfolder` with per-folder override), synced via Supabase `app_settings` and canonicalized to `linked_pdf_id || id`.
  4. Build a fast, offline-capable local Codal Provision & Folder Backlink Index (`src/codal-ref.js`) reusing existing IndexedDB `pdf_text_index` + local cache.
  5. Add **Folder Notes → PDF Auto-Reference Hover**: hover any article/section/paragraph mention (`Article 2219`, `Art. 2219`, `Art. 2205(1)`, `Article 2205[1]`, `Arts. 2199, 2202`, `Sec. 49`, etc.) to view the codal text (highlighting the cited paragraph), click **Lock** to pin it as a draggable/independently scrollable card, inspect existing annotations on that provision, click **Open PDF**, or click **"+ Add mentioning bullet"** to send just that single mentioning bullet (with quick edit preview) onto the provision in the PDF.
  6. Add **PDF → Folder Notes Backlinks ("Mentioned in Folder Notes")**: hovering a provision-header highlight (`Art. 2205.`) or numbered/lettered paragraph highlight (`(1)`) in the PDF displays mentioning Folder Notes in the tooltip, and clicking the highlight lets the user browse all mentions and jump straight to that folder note and bullet.

- **Release 2 (Smart Auto-Annotate Overhaul, Auto-Tagging & Duplicate Cleaner):**
  7. Parse paragraph-focused subheadings (`Article 2205[1]`, `Art. 2205(2)`, `par. (1)`) onto the matching paragraph inside the article, and route post-Phrase-by-Phrase unquoted doctrinal bullets and comparison tables cleanly back to the parent Article header note.
  8. When a folder note has no explicit provision header, list inline mentions from that folder plus all provisions mentioned in ancestor folders up the tree (plus manual entry) and let the user select where the notes attach.
  9. Show clear, plain-English diagnostic reasons on every Fuzzy and Not Found match row + one-click **Copy Debug Info**.
  10. Add **Right-click Folder → Auto-Annotate Folder Notes → [Default PDF]** (and a Folder Notes toolbar trigger) with editable PDF selector and automatic **`Parent › Folder`** tagging (editable before insert).
  11. Handle shared provisions cleanly with **one highlight + multiple tags** (fixing append-mode tagging) and attach source-folder/topic badges to each note card inside the highlight.
  12. Add **Before-Insert Side-by-Side Compare** (`Skip` / `Replace Existing` / `Append Both` / `× Delete Old Note`), **After-Insert Run Results** (with per-item `×` undo), and a **"Find Duplicates in this PDF"** cleaner to compare overlapping/duplicate highlights side-by-side and `×` or merge them.

### Non-Goals
- Do NOT create new Supabase database tables or run destructive/altering Postgres migrations.
- Do NOT alter existing Google Docs Group Notes panel functionality or subject links (only remove the top-bar button).
- Do NOT touch Row Level Security (RLS) on Supabase tables (flagged separately to the user).
- Do NOT trigger PDF backlinks on arbitrary highlighted prose sentences (strictly provision headers & numbered/lettered paragraph anchors).
- Do NOT overwrite `D:\Code\legal-annotator-desktop\ui\src\desktop-bridge.js` during web-to-desktop mirroring.

### Anti-Goals (Failure Modes to Avoid)
- **Corrupting saved Folder Notes HTML:** Never inject persistent `<span>` or `<a>` citation wrappers into `#folder-doc-editor.innerHTML` that would pollute Supabase `folders.notes`, break `contenteditable` typing/cursor movement, or leak hover chrome into Print Studio / PDF exports.
- **Supabase egress bloat:** Never bulk-fetch all 585 folders' `notes` on every app load; only index folders whose resolved Default Reference PDF matches the active PDF, and cache compact extracted citation records locally.
- **Overlapping highlight clutter:** Auto-Annotate must never default to stacking duplicate yellow highlight boxes on the exact same provision when two folders touch it.

---

## 3. Constraints

- **Dual-Repo Parity:** All UI/logic changes are authored in `D:\Code\legal-annotator\src\` and `index.html`, then deterministically mirrored to `D:\Code\legal-annotator-desktop\ui\` (excluding `ui/src/desktop-bridge.js`) with `Get-FileHash` parity, `cargo build --release`, and `version.json` bump per release.
- **Canonical Linked PDF IDs:** Shared codal PDFs (e.g., `Civil Code` linked across `Torts`, `Sales`, `Property`) share annotations, tags, and text indices via `truePdfId = pdf.linked_pdf_id || pdf.id`. All reference mappings, provision caches, and backlink lookups MUST normalize to `truePdfId`.
- **Zero Schema Migration Metadata:** Per-note source metadata (`data-source-folder-id`, `data-source-topic`) MUST live as attributes on the existing `<div data-note-type="general" ...>` wrapper in `annotation_notes.note_html` (which `getNoteBody()` in `src/annotate.js` already strips via `/^<div\s+data-note-type=["'](?:case|general)["'][^>]*>([\s\S]*)<\/div>$/i`), preserving 100% backward compatibility with existing notes and exports.
- **Offline-First:** Provision text cache and folder citation backlink cache live in IndexedDB (`LegalAnnotatorCache`) so hovers and backlinks work offline and instantaneously after initial indexing.

---

## 4. Approaches Considered

| Approach | Summary | Tradeoffs | Verdict |
|---|---|---|---|
| **Approach A — Fast Local Index + 2 Clean Releases** | Local IndexedDB provision & folder-citation cache (reusing `pdf_text_index`), syncing only lightweight default-PDF mappings via Supabase `app_settings`. Shipped in 2 releases: (1) UI Cleanup + Two-Way Auto-Reference, (2) Smart Auto-Annotate + Multi-Tag + Duplicate Cleaner. | Requires 2 app updates and a ~2–3s one-time scan per reference PDF on a new device. Zero extra Supabase egress, works fully offline, faster feedback loop, lower regression risk. | **Selected by user** |
| **Approach B — Local Index, 1 Big Release** | Same local-cached architecture, shipped in a single combined build. | Only 1 update to install, but delays quick wins & hover features and increases verification surface area in one release. | Rejected |
| **Approach C — Cloud Citation Database (New Supabase Tables)** | Store extracted provisions and folder backlinks in new Supabase tables. | Eliminates first-hover scan on new PCs, but requires DB migrations, increases Supabase storage/egress (undermining prior egress optimizations), and breaks offline backlink freshness. | Rejected |

---

## 5. Detailed Design — Release 1: Folder Notes Cleanup, Zoom & Two-Way Auto-Reference

### 5.1 Top-Bar Group Notes Removal & Folder Notes Toolbar Cleanup
- **Remove `#btn-group-notes` everywhere:** Delete `<button id="btn-group-notes">` from `#toolbar.casebar` in `index.html`. Keep `#subj-ctx-group-notes` in `#subj-ctx-menu` (`src/library.js`) and keep `#group-notes-panel` + `openGroupNotesForSubject()` (`src/group-notes.js`) unchanged.
- **Folder Notes Mode Class:** Toggle a dedicated class `mode-folder-doc` on `#viewer-wrap` (or `document.body`) whenever `openFolderDoc()` opens `#folder-doc-viewer`, and remove it whenever a PDF opens or returns to Welcome/Study Desk.
- **Hide PDF-only controls in Folder Notes mode:** When `mode-folder-doc` is active, CSS hides:
  - `#btn-notepad`, `#btn-theme-toggle` (`Casebook`/`Folio`), `#pg-info`, `#btn-swap-panes`, `#btn-tags`, `#btn-ocr-pdf`, `#btn-copy-pdf-text`, `#btn-copy-pdf-instr`, `#btn-copy-pages`, `#btn-perplexity-digest`, `#btn-gemini-digest`, `#btn-bulk-annotate` (PDF-toolbar version), `#btn-bookmarks` / `#btn-thumbs` / `#btn-dual` (any PDF-only controls in `.casebar__actions`).
  - Keep relevant Folder Notes top controls visible (sidebar toggle, `#casebar-info` title/breadcrumb, Search, Print Studio, and the new compact **Ref PDF badge** + **Auto-Annotate Folder** trigger in Release 2).
- **Guard `#btn-notepad` against empty drawer bug:** In `src/notepad.js`, if `!S.curPDF` (e.g., Folder Notes is open and triggered via shortcut/palette), do NOT open an empty `#notepad-panel` (show a brief non-intrusive toast or no-op) so `#folder-doc-viewer` can never shift or resize unexpectedly.

### 5.2 Folder Notes Zoom (`− 100% +`)
- Add a compact floating or header zoom pill inside `#folder-doc-viewer` (`−` / `100%` (click to reset) / `+`), styled consistently with `#floating-zoom-ctrl`.
- Zoom range: **70% to 180%** in **10%** steps (default `100%`), persisted in `localStorage` under `folder_doc_zoom_v1`.
- **Scaling mechanism (contenteditable-safe):** Scale via a CSS custom property `--folder-zoom` applied cleanly to `#folder-doc-editor` (`font-size: calc(16px * var(--folder-zoom))`, proportional paper `max-width: calc(800px * clamp(0.85, var(--folder-zoom), 1.35))`, proportional padding/headings/tables) — avoid `transform: scale()` which breaks scrolling bounds, caret geometry, and `caretRangeFromPoint` hit-testing.
- Keyboard/mouse shortcuts when `#folder-doc-viewer` is visible: `Ctrl + =`/`+` (zoom in), `Ctrl + -` (zoom out), `Ctrl + 0` (reset to 100%), and `Ctrl + wheel` on `#folder-doc-viewer` (preventing default browser zoom).

### 5.3 Default Reference PDF Inheritance & Per-Folder Override
- **Data structure (`codal_default_pdfs_v1`):**
  ```json
  {
    "updatedAt": 1797161200000,
    "subjects": { "subj_1786176231813": "pdf_1786177138060" },
    "folders":  { "fold_1796165514284": "pdf_rtl_act_id" }
  }
  ```
  - Stored immediately in `localStorage` (`local_codal_default_pdfs_v1`) and synced cross-device via Supabase `app_settings` (`codal_default_pdfs_v1`) using timestamp-wins merge on load.
  - All stored values are canonicalized to `truePdfId = pdf.linked_pdf_id || pdf.id`.
- **Resolution Algorithm (`resolveDefaultRefPdfForFolder(folderId)`):**
  1. Walk `curr = folder` upward via `parent_folder_id`: first folder with an entry in `folders[curr.id]` wins (returns `{ pdf, truePdfId, source: 'folder', sourceName }`).
  2. Otherwise check `subjects[subjectId]` (returns `{ pdf, truePdfId, source: 'subject', sourceName }`).
  3. Otherwise return `null` (UI prompts user to pick a default PDF in one click).
- **UI Entry Points:**
  - Subject right-click (`#subj-ctx-menu`): **"Set Default Reference PDF…"** → opens a compact PDF picker modal defaulting to PDFs inside that Subject (with option to show all library PDFs) and a **"Clear Default"** button.
  - Folder right-click (`#lib-ctx-menu`, single folder): **"Set Reference PDF (Override)…"** → shows current inherited PDF (e.g., `Inheriting: Civil Code (from Torts)`), lets user select a different PDF for this folder subtree, or click **"Use Inherited Default"** to clear the override.
  - Folder Notes header bar: small subtle clickable pill `Ref: Civil Code` (or `Set Ref PDF…` if unset) so the user always sees which codal PDF powers hover & auto-annotate and can change/override it directly.

### 5.4 Local Codal Provision & Backlink Index (`src/codal-ref.js`)
- **Storage:** Bump `LegalAnnotatorCache` IndexedDB `DB_VERSION` from `4` to `5` in `src/pdfcache.js`, adding one object store `codal_ref_cache` (`keyPath: 'key'`) storing:
  - `provisions:<truePdfId>` → `{ key, pdf_id, total_pages, text_updated_at, provisions: { "<kind>:<num>": { kind, num, label, page, endPage, headerSnippet, bodyText, paragraphs: { "<parKey>": { label, text, page } } } } }`
  - `backlinks:<truePdfId>` → `{ key, pdf_id, updated_at, folderHashes: { [folderId]: hash }, mentionsByKey: { "<kind>:<num>": [ { folderId, folderName, parentName, par, snippet, blockIndex } ] } }`
- **Provision Indexing Flow:**
  1. Check `codal_ref_cache` (`provisions:<truePdfId>`). If present and matches `pdf_text_index.updated_at`, return immediately (<5ms).
  2. Otherwise check `getCachedPdfTextIndex(truePdfId)` (reusing `search.js`'s existing `pdf_text_index`).
  3. If `pdf_text_index` is missing, load the PDF bytes via local cache / `driveFetchPDF` (with progress label in hover card: `"Indexing Civil Code (one-time)…"`), extract page text via PDF.js + `getOcrPageData` fallback, save to `pdf_text_index`, then parse provisions.
  4. **Provision Boundary Parser:** Scans page text in reading order for codal provision headers (`Article`/`Art.`, `Section`/`Sec.`, `Rule`, `§` + number/suffix like `2205`, `2208`, `1156`, `49`, `110`), applying Anti-TOC guards (rejecting dotted leaders, `Table of Contents` headers, or consecutive numbers within <95 chars), capturing each provision's full text up to the next provision header (capped sensibly, e.g., 8,000 chars), and parsing internal numbered/lettered paragraphs `(1)`, `(2)`, `(a)`, `(b)`.
- **Citation Recognizer (`parseCitationsInText(text)`):**
  - Recognizes variations cleanly:
    - Single citations: `Article 2219`, `Art. 2219`, `Art 2219`, `ART. 2219`, `Section 49`, `Sec. 49`, `Sec 49`, `§ 49`, `Rule 110`.
    - Paragraph / sub-item citations: `Article 2205(1)`, `Article 2205[1]`, `Art. 2205(2)`, `Art. 2205, par. (1)`, `Art. 2205, paragraph 1`, `Sec. 3(a)`, `Art. 2208(1) and (4)`.
    - Plural lists: `Articles 2199, 2216, and 2224`, `Arts. 1459, 1505, 1434, 559` — each individual number resolves to its own citation span (`Art. 2199`, `Art. 2216`, `Art. 2224`).

### 5.5 Folder Notes → PDF Auto-Reference Hover Card
- **Non-Destructive Citation Detection (Zero Saved HTML Mutation):**
  - On throttled `pointermove` over `#folder-doc-editor`, use `document.caretRangeFromPoint(x, y)` (or `caretPositionFromPoint`) to inspect only the hovered text node and character offset.
  - Run `parseCitationsInText(textNode.textContent)` on that text node; if the pointer offset falls within a matched citation span, compute the exact client rect via a transient `Range` and trigger the hover popover after a short hover intent delay (~180ms).
  - **Optional Visual Hint (Progressive Enhancement):** When `CSS.highlights` (Custom Highlight API — supported in Chromium/WebView2 & modern browsers) is available, register a non-DOM `Highlight` (`::highlight(codal-ref)`) underlining detected article citations subtly in `#folder-doc-editor` without adding a single DOM node to the editable HTML; update debounced on load/edit.
- **Hover Popover & Locked Card UI:**
  - **Header:** Provision label + PDF name + page number (e.g., `Art. 2219 · Civil Code (p. 164)`), **[Lock / Unlock]** button, **[Open PDF]** button (opens PDF at that page; if already in another view, switches cleanly), and **[×]** close button when locked.
  - **Provision Body:** Clean, theme-matched (Folio & Casebook) readable codal text. If the hovered citation specified a paragraph (e.g., `Art. 2205(1)`), subtly highlight paragraph `(1)` inside the card and scroll it into view.
  - **Existing Annotations Section:** Loads annotations for `truePdfId` (from memory/local cache/Supabase via `dbLoadAnnotations(truePdfId)`), filters highlights matching that provision's page & header/paragraph text, and displays count + expandable/scrollable preview of existing notes & case summaries independently inside the card.
  - **Lock Behavior:** Clicking **Lock** pins the card (`pointer-events: auto`, subtle pinned border, draggable via header) so it stays open while the user scrolls or edits Folder Notes and scrolls inside the card independently. Multiple locked cards are capped cleanly (or replacing the previous pinned card — planner call: **allow 1 pinned card at a time** by default to avoid screen clutter, replacing on new lock; or user can unlock/close).
  - **"+ Add Mentioning Bullet to Art. XXXX" Action:**
    - Extracts **only the single bullet** (`<li>` containing the hovered text node — including its direct nested sub-bullets if it's a parent bullet, or `<p>`/`<div>` block if outside a list; planner/builder call) that contains the hovered citation.
    - Opens an inline editable rich/text preview inside the card (pre-tagged with `Parent › Folder`, editable) with **[Save to Art. XXXX]** and **[Cancel]**.
    - **Target Highlight Precedence (Planner/Builder Call — matches Release 2 paragraph behavior):**
      - If the hovered citation includes a paragraph (e.g., `Art. 2205(1)`), check for an existing highlight on paragraph `(1)` inside `Art. 2205` first. If `(1)` is not highlighted yet (even if the `Art. 2205.` header is already highlighted), create a new paragraph highlight on `(1)` and label the button **"+ Add mentioning bullet to Art. 2205(1)"** (with a secondary link option *"or attach to Art. 2205 header"* when the header highlight exists).
      - If the citation has no paragraph (e.g., `Art. 2219`), attach to the existing provision header highlight if found, or create a new highlight on the provision header.
    - On Save (works even while `S.curPDF === null`!):
      - If attaching to an existing highlight, **appends** the note with `data-source-folder-id` + `data-source-topic` metadata via `dbCreateNote` and adds the `Parent › Folder` tag to `pdf_tags_v1_<truePdfId>`.
      - If creating a new highlight, extracts normalized bounding rects for that provision header or cited paragraph from the target PDF via `bulk-annotate-engine.js`, creates the highlight via `dbCreateAnnotation`, attaches the note + tag, updates `S.annCounts[truePdfId]`, and broadcasts `broadcastAnnotationsChanged(truePdfId)`.
      - Refreshes the card's "Your Annotations" count immediately and shows a confirmation toast.

### 5.6 PDF → Folder Notes Backlinks ("Mentioned in Folder Notes")
- **Eligibility Rule (Strict Provision/Paragraph Filter):**
  - Only compute/show backlinks for a PDF highlight `ann` when `ann.highlighted_text` is:
    1. A **provision header** (matches `^(?:Article|Art\.?|Section|Sec\.?|Rule|§)\s+\d+[A-Za-z\-]*`), OR
    2. A **numbered/lettered paragraph anchor** (starts with `^\(\d+[A-Za-z]?\)|^\([a-z]\)` or `^(?:Par\.?|Paragraph)\s+\d+`), in which case the engine inspects the PDF text immediately preceding that highlight on the same page (or end of previous page) to resolve its enclosing parent provision (e.g., `Art. 2205` + paragraph `1`).
  - Arbitrary prose highlights never trigger backlink queries or clutter tooltips.
- **Scoped Incremental Indexing (Egress-Safe — Planner/Builder Call):**
  - When a PDF (`truePdfId`) is open, identify ONLY the folders whose `resolveDefaultRefPdfForFolder(f.id)?.truePdfId === truePdfId` and `S.folderNotesMap[f.id] === true`.
  - Read cached `backlinks:<truePdfId>` from IndexedDB and immediately index any linked folders whose notes are already available locally (`S.folders` in memory, `localStorage` `local_folder_notes_*`, or Desktop SQLite).
  - For linked folders in **active (unarchived) subjects** that are not yet cached in IndexedDB `backlinks:<truePdfId>` (e.g., first open on a second device like the user's laptop), run a **one-time-per-device throttled background warm scan** (batches of 8–10 folders using `dbLoadFolderNotes`), parse ONLY compact citation records into `backlinks:<truePdfId>`, and discard raw HTML immediately (never re-fetched on subsequent opens).
  - Whenever a folder note is saved locally (`dbUpdateFolderNotes`), incrementally re-parse ONLY that single folder's citations and update `backlinks:<truePdfId>` immediately.
  - Provide a compact **"Refresh Folder Backlinks"** button inside the Annotation Panel's backlinks section (also offering an optional *"Include archived subjects"* toggle) so edits made on another device can be pulled on demand without automatic bulk egress.
- **Display & Navigation:**
  - **Hover Tooltip (`_buildAnnTooltipHtml` in `src/annotate.js`):** Below existing notes (or even if the provision highlight has 0 own notes!), render a compact **"Mentioned in Folder Notes (N)"** block showing up to 2–3 mentioning folders + short snippets (preferring paragraph-exact matches first when hovering a paragraph highlight like `(1)`), plus `"+ X more (click highlight to view & jump)"`.
  - **Annotation Panel (`openAnnPanel` / `renderNotes` in `src/annotate.js`):** Add a clean collapsible **"Mentioned in Folder Notes (N)"** section listing every mentioning folder (`Parent › Folder`) with its bullet snippet. Clicking any mention calls `openFolderDoc(folder)` and scrolls smoothly to and transiently highlights the exact mentioning bullet!

---

## 6. Detailed Design — Release 2: Smart Auto-Annotate, Auto-Tagging & Duplicate Cleaner

### 6.1 Paragraph-Focused & Real-Note Parsing (`src/bulk-annotate-engine.js`)
- **Paragraph-Targeted Subheadings:**
  - Detect subheadings (markdown `#{2,6}` or standalone bold) whose text references a specific paragraph of a provision — e.g.:
    - `1. Loss or Impairment of Earning Capacity (Article 2205[1])`
    - `Article 2205(1) — ...` / `Art. 2205(2)` / `Paragraph (1)` / `Par. 2`
  - When detected inside a provision section (e.g., under `Article 2205`) OR at top level without a preceding article header:
    - Create a **paragraph-targeted match item** (`kind: 'paragraph'`, `parentProvision: { kind: 'article', num: '2205' }`, `paragraphKey: '1'`, `label: 'Art. 2205(1)'`).
    - Match its highlight span against paragraph `(1)` (using the quoted text from `codalQuote` for `(1)` if available, else the full `(1) ...` line/clause inside Article 2205's PDF text window) rather than dumping its commentary onto the `Art. 2205.` header.
    - If a section has ONLY paragraph sub-sections and no general commentary outside them, omit an empty header item (or only include header if it has non-empty overview/summary content).
- **Post-Phrase Unquoted Bullets & Tables Fix (e.g., `Article 2208`):**
  - Inside `mode === 'phrases'`, if the parser encounters:
    - A standalone bold heading / subheading followed by a Markdown table (`| Feature | ... |`), OR
    - A top-level bullet whose bold lead-in is clearly NOT a quoted codal phrase (no leading quote/backtick/clause label) AND occurs after phrase bullets (e.g., `**Mandatory Justification in the Body of the Decision...:**`),
  - Flush the current phrase first and route that doctrinal summary / comparison table to the parent Article header's `overviewMarkdown` (rather than gluing it onto the preceding quoted phrase!).
- **Folder Note HTML Input Support:**
  - When Auto-Annotate is fed a Folder Note's `innerHTML`, run `convertPastedHtmlToMarkdown(html)` cleanly while preserving `<h3>`/`<h4>`, `<blockquote>`, nested `<ul>`/`<ol>`, `<b>`/`<i>`, and `<table>` blocks.

### 6.2 No-Header Subfolder Fallback — "Select Target Provision(s)" Picker
- When `parseCodalAnnotations()` finds **zero explicit provision headers** (or zero matched provisions) for a Folder Note being auto-annotated (e.g., `Injury to business standing or commercial credit` or a doctrinal `Purpose` subfolder):
  1. Scan the subfolder's own text for inline citations (`parseCitationsInText`) → Group 1: **"Mentioned in this folder"** (e.g., `Art. 2205(2)`, `Art. 2199`, `Art. 2216`, `Art. 2224`).
  2. Walk ancestor folders up `parent_folder_id` (stopping at Subject root), loading cached/cloud notes for immediate ancestors, and scan their citations & quoted paragraphs → Group 2: **"From parent folder(s)"** (e.g., `From "Earning capacity, business standing": Art. 2205, Art. 2205(1), Art. 2205(2)`).
  3. Display an inline **"No provision header detected — choose where this note should go"** picker inside the Auto-Annotate preview area with checkboxes for Group 1 & Group 2 plus a manual provision/phrase input (`e.g. Art. 2205(2)`).
  4. Selecting one or more targets immediately runs `matchCodalSectionsToPdf` against those selected provision/paragraph targets and displays normal preview rows so the user can review & insert.

### 6.3 Fuzzy & Not-Found Diagnostic Reasons + Copy Debug Info
- Extend every match result item in `bulk-annotate-engine.js` with a structured `diagnostic` object:
  ```js
  diagnostic: {
    code: 'EXACT' | 'FUZZY_TOKEN_DIFF' | 'FUZZY_OCR_BREAK' | 'NOT_IN_PAGE_SCOPE' | 'HEADER_FOUND_PHRASE_MISSING' | 'PROVISION_NOT_FOUND' | 'NO_TEXT_LAYER' | 'REJECTED_TOC_ONLY',
    reason: 'Found Art. 2208 on p. 162, but target phrase "(4) In case..." only reached 54% similarity inside Art. 2208.',
    closestPage: 162,
    closestScore: 0.54,
    closestSnippet: '...',
    scopePages: [1, 240],
    hadOcrPages: 0,
  }
  ```
- In `bulk-annotate.js`, render a concise 1–2 line muted diagnostic note beneath every **Fuzzy** and **Not Found** item badge, plus a compact **Copy Debug** button (per row and "Copy All Issues" in the summary bar) that copies structured plain-English diagnostics to the clipboard for easy troubleshooting.

### 6.4 Right-Click Folder → Auto-Annotate + `Parent › Folder` Auto-Tagging & Multi-Tag Shared Provisions
- **Entry Points:**
  - Folder right-click (`#lib-ctx-menu`): **"Auto-Annotate Folder Notes → [Civil Code]"** (shows inherited/overridden default PDF name, or `"Auto-Annotate Folder Notes…"` if none set yet).
  - Folder Notes header/toolbar: compact **"Auto-Annotate"** button doing the exact same action for the open folder.
- **Target PDF Independence in `bulk-annotate.js`:**
  - `openBulkAnnotateModal(opts = {})` accepts `{ sourceFolder, targetPdf, prefillHtml, defaultTag }`.
  - Show a compact **Target PDF selector** bar at the top of the modal (pre-selected to the folder's resolved Default Reference PDF, changeable via dropdown).
  - If the chosen `targetPdf` is not the currently open `S.curPDF`, load its `pdfDoc` from `S.pdfCache` / IndexedDB / `driveFetchPDF` and its annotations from `dbLoadAnnotations(targetTrueId)` without forcing the user out of Folder Notes until they choose to jump/open.
- **Auto-Tagging (`Parent › Folder`):**
  - Compute default tag as `${parentFolder.name} › ${folder.name}` when `folder.parent_folder_id` exists, or `${folder.name}` if top-level folder; strip excess whitespace/emojis cleanly.
  - Display an **editable "Apply Topic Tag" checkbox + text input** right in the Auto-Annotate modal (checked by default when launched from a Folder, editable if the user wants a custom tag).
- **Shared Provisions & Multi-Tagging Behavior:**
  - **Fix `createAnnotationBatch` (`src/annotate.js`):** Whenever `opts.tag` is set, apply `addTagToAnn(targetAnn, opts.tag, { skipSaveAnn: true })` for **ALL** actions (`create`, `append`, AND `replace`) — not just `create`!
  - **Smart Duplicate Default:** When an incoming match hits an already-highlighted provision:
    - If the existing highlight does NOT already have a note from the same `sourceFolderId` (i.e., a *different* folder/topic is annotating a shared provision), default `duplicateAction` to **`append`** (1 clean highlight, adds the new topic tag, appends the new note with its source-folder badge!).
    - If the existing highlight ALREADY has a note from the same `sourceFolderId` (re-running Auto-Annotate on the same folder) or near-identical note text, default `duplicateAction` to **`skip`** and highlight the **Compare** button so the user can choose `Replace Existing` or `Skip`.
  - **Per-Note Source Topic Badge:**
    - Auto-annotated notes wrap their HTML in `<div data-note-type="general" data-source-folder-id="<folderId>" data-source-topic="<tag>">...</div>`.
    - `renderNotes()` (`src/annotate.js`) parses `data-source-topic` / `data-source-folder-id` and renders a small clickable topic chip inside the note card header (clicking opens that source folder note!). When filtering by a tag in the Tags panel, notes matching that tag are visually badged clearly.

### 6.5 Results Summary & Side-by-Side Duplicate Review / Cleaner
- **Before Insert — Inline Side-by-Side Compare (on any `Already Highlighted` row):**
  - Clicking **Compare** expands a compact 2-column diff/preview panel:
    - **Left (`Existing on p. 161`):** Lists each existing note card on `existingAnnId` (with its topic badge if any) and an inline **`×`** delete button (with confirmation/undo safety) to remove obsolete notes directly.
    - **Right (`New Incoming`):** Shows the incoming note preview and topic badge.
  - Action selector offers: **Skip**, **Append Both (+ Add Tag)**, **Replace Existing**, or **Create Separate** (explicit opt-in only).
  - **"Replace Existing" Scoping Rule (Planner/Builder Call):**
    - In `createAnnotationBatch`, `action: 'replace'` preserves `case`-type notes and **other folders' notes** on a shared highlight:
      1. If `existingAnnId` contains any general notes whose `data-source-folder-id` matches the incoming `sourceFolderId`, delete **only** those same-folder notes and insert the new ones (preserving other folders' notes, manual notes, and their topic tags).
      2. If `existingAnnId` has **no** notes with `data-source-folder-id` matching `sourceFolderId` (e.g., a legacy pre-Release-2 highlight with untagged notes), delete all existing `general` notes on `existingAnnId` (leaving `case` notes intact), insert the new notes, and apply `opts.tag` — and label the button clearly in Compare as *"Replace Legacy Notes"* vs. *"Replace This Folder's Notes"*.
    - Record all deleted note objects in `batchResult.replacedNotes` so **Undo Last Batch** restores them cleanly.
- **After Insert — Run Results Summary:**
  - Instead of immediately closing the modal with only a fleeting toast, show a compact **"Run Results" summary view** inside the modal (or collapsible results bar) listing every created / appended / replaced item with:
    - Provision label, page pill (`Jump to Page`), action badge (`Created` / `Appended` / `Replaced`), and a one-click **`×` Remove** button to undo just that single item, plus **[Open PDF]** and **[Done]**.
- **Duplicate Cleaner ("Find Duplicates in this PDF"):**
  - Accessible from a tab/button inside the Auto-Annotate modal header (and from the Tags panel header) for the active/target PDF.
  - Scans `S.annotations` for:
    1. **Overlapping / Duplicate Highlights:** Same-page highlights with rect overlap >= 35% OR normalized `highlighted_text` similarity >= 80% (directly catching existing duplicates like `Article 1262.`, `Article 1263.`, `Article 1165.`).
    2. **Duplicate Notes within One Highlight:** Notes inside the same highlight with >= 80% normalized text similarity.
  - Renders each duplicate group **side-by-side** (showing page, highlighted snippet, tags, and full note previews) with one-click actions:
    - **Keep Left (`×` Delete Right)**
    - **Keep Right (`×` Delete Left)**
    - **Merge into One Highlight** (moves unique notes & merges all tags onto the cleaner highlight, then deletes the duplicate highlight).

---

## 7. What's Left to the Builder

- Exact CSS styling tokens, spacing, responsive breakpoints, and Day Folio / Night Casebook visual polish (following `DESIGN.md` and existing `style.css` variables).
- Internal helper decomposition inside `src/codal-ref.js`, `src/bulk-annotate-engine.js`, and `src/bulk-annotate.js`.
- Debounce timings for `CSS.highlights` refresh, hover intent delay (~150–200ms), and IDB batching chunk sizes.
- Exact unit test fixtures and headless browser verification script structure.

---

## 8. Verification & Dual-Repo Release Plan (After Approval)

Each release (Release 1 first, then Release 2 after user confirms Release 1) will be planned with `writing-plans`, executed via `/swarm`, audited by `neon-reviewer`, and verified by `verifier` with:
- Node unit tests covering citation parsing, paragraph-targeted auto-annotate parsing (`Art. 2205[1]`, `Art. 2208` tables/bullets), parent-folder fallback, diagnostic codes, duplicate detection/merge, and `Parent › Folder` tag resolution.
- Real headless browser behavioral tests verifying Folder Notes toolbar cleanup, Zoom scaling, hover/lock popover, PDF backlinks, and duplicate compare/cleaner UI.
- Byte-for-byte mirror to `D:\Code\legal-annotator-desktop\ui\` (never overwriting `ui/src/desktop-bridge.js`), `cargo build --release`, `version.json` bump, Git Secret Shield check, and tagged GitHub Release.
