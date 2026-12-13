# Release 2: Smart Auto-Annotate, Auto-Tagging & Duplicate Cleaner Implementation Plan

> **For agentic workers:** Execution via native `/swarm` (MODE D, V6.5) with disjoint file ownership, explicit `model:"gemini-4-hydrogen-high"` for routine coders, `neon-coder-2` (`gemini-4-neon-high`) for engine & controller orchestration, 1-turn read-only `neon-reviewer-2` (`gemini-4-neon-high`) diff gate, and fan-in `verifier-2` (`gemini-4-hydrogen-high`) running full unit + headless browser checks, web-to-desktop mirroring, `cargo build --release`, `version.json` bump (`1.35.0` / build `111`), Git Secret Shield, and tagged GitHub Release (`v1.35.0`).

**Goal:** Deliver Release 2 of Approach A: upgrade Auto-Annotate to anchor paragraph-focused subheadings (`Article 2205[1]`) and keep post-phrase doctrinal bullets/tables (`Article 2208`) on the header, add parent-folder provision fallback selection for no-header notes, display Fuzzy/Not Found diagnostic reasons + Copy Debug, add right-click Folder → Auto-Annotate with `Parent › Folder` multi-tagging and per-note topic chips, and add side-by-side Compare, Run Results undo, and a PDF Duplicate Cleaner.

**Architecture:** Extend `src/bulk-annotate-engine.js` with pure, DOM-free parsing, paragraph anchoring, ancestor-provision collection, diagnostic explanations, and duplicate grouping. Upgrade `src/annotate.js` to support non-open PDF `createAnnotationBatch` / `undoAnnotationBatch`, `action: 'replace'` (scoped to same-folder general notes or legacy general notes, preserving `case` notes), single-item undo, and duplicate highlight merging. Add triggers and modal views in `index.html`, `src/style.css`, `src/library.js`, `src/viewer.js`, `src/tags.js`, and orchestrate the full flow in `src/bulk-annotate.js`.

**Tech Stack:** Vanilla ES Modules (`src/*.js`), HTML/CSS (`index.html`, `src/style.css`), PDF.js 3.11.174, Node built-in test runner (`node --test`), Tauri Desktop mirror (`D:\Code\legal-annotator-desktop`).

**Spec:** `docs/superpowers/specs/2026-12-13-folder-notes-auto-reference-and-annotate-design.md` (Section 6)

## Global Constraints

- **Dual-Repo Parity:** Author all web UI/logic changes in `D:\Code\legal-annotator`; mirror touched files to `D:\Code\legal-annotator-desktop\ui\` at verification/release time; NEVER overwrite `D:\Code\legal-annotator-desktop\ui\src\desktop-bridge.js`.
- **Zero Supabase Schema Migrations:** Do NOT create new Postgres tables or alter schemas; store per-note source metadata via `wrapNoteWithSourceMeta` (`data-source-folder-id`, `data-source-topic`).
- **Canonical Linked PDF IDs:** Normalize target PDFs to `truePdfId = pdf.linked_pdf_id || pdf.id`.
- **Backward Compatibility:** All 155 existing unit tests (including `tests/bulk-annotate.test.mjs`) must continue passing 100%.

## Review Focus

1. **Post-phrase unquoted bullets & tables (`Article 2208`):** After Phrase-by-Phrase bullets, unquoted doctrinal bullets or comparison tables must flush the active phrase and route back to the parent Article header's `overviewMarkdown` instead of polluting the last quoted phrase.
2. **Non-open PDF `createAnnotationBatch` / `undoAnnotationBatch` cache integrity:** Running Auto-Annotate from Folder Notes onto a non-open Reference PDF must update `targetAnnotations` + `local_anns_<targetPdfId>` directly, pass `{ skipSaveAnn: true, skipRedraw: true }` to `addTagToAnn`, and never overwrite with empty/foreign `S.annotations`.
3. **Safe `replace` scoping on shared highlights:** When `existingAnn` already holds notes from another folder or `case` notes, `action: 'replace'` must delete ONLY same-`sourceFolderId` general notes (or all general notes if none carry `sourceFolderId`), preserve `case` notes, and record `replacedNotes` so `undoAnnotationBatch` restores them cleanly.
4. **No-header subfolder fallback:** When a folder note has zero explicit provision headers, `collectFallbackProvisionTargets` must surface inline citations + ancestor folder provisions so the user can pick target provision(s) cleanly.
5. **Cross-folder vs. same-folder duplicate defaults:** `_detectDuplicate` defaults to `'append'` when a *different* folder annotates an already-highlighted provision (1 highlight + multiple tags), defaults to `'skip'` on same-folder re-runs or classic paste, and `findDuplicateGroupsInAnnotations` catches overlapping/text-similar duplicate highlights for side-by-side merge/removal.

---

## File Structure & `/swarm` Parallel Ownership Map

| Task | Owner | Files Owned (Disjoint `ALLOWED_PATHS`) |
|---|---|---|
| Task R2-1: Engine Upgrade | `neon-coder-2` (Wave 1) | `src/bulk-annotate-engine.js`, `tests/bulk-annotate.test.mjs`, `tests/bulk-annotate-r2-engine.test.mjs` |
| Task R2-2: Batch, Replace, Undo & Merge | `coder-batch-ops` (Wave 1) | `src/annotate.js`, `tests/bulk-annotate-batch.test.mjs` |
| Task R2-3: Triggers, Modal DOM & CSS | `coder-r2-ui` (Wave 1) | `index.html`, `src/style.css`, `src/library.js`, `src/viewer.js`, `src/tags.js`, `tests/bulk-annotate-r2-ui.test.mjs` |
| Task R2-4: Modal Controller & Flows | `neon-coder-2` (Wave 2) | `src/bulk-annotate.js`, `tests/bulk-annotate-r2-ui-flow.test.mjs` |
| Task R2-5: Instant-Hover Cache & Pre-Warm | `coder-hover-speed` (Wave 1) | `src/codal-ref.js`, `src/codal-ref-hover.js`, `tests/codal-ref-hover.test.mjs` |
| Task R2-6: Diff Review & Release | `neon-reviewer-2` -> `verifier-2` | Verification, desktop mirror, `version.json` (`1.35.0` / `111`), Cargo build, commit, `v1.35.0` tag, push, CI check |
