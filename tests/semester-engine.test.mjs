import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeCoreCodals,
  normalizeSemestersState,
  computeArchivedSubjectIds,
  getActiveTerm,
  getPastTerms,
  getTermForSubject,
  planStartNewSemester,
  planArchiveTermToggle,
  planSubjectArchiveSync,
  planSafeDeletionReparents,
  groupBacklinksBySemester,
} from '../src/semester-engine.js';

describe('normalizeCoreCodals', () => {
  it('handles invalid inputs and returns clean empty structure', () => {
    assert.deepEqual(normalizeCoreCodals(null), { updatedAt: 0, pdfIds: [] });
    assert.deepEqual(normalizeCoreCodals('bad-json'), { updatedAt: 0, pdfIds: [] });
    assert.deepEqual(normalizeCoreCodals(['x']), { updatedAt: 0, pdfIds: [] });
    assert.deepEqual(normalizeCoreCodals({ updatedAt: -5, pdfIds: 'not-array' }), { updatedAt: 0, pdfIds: [] });
  });

  it('dedupes, trims, and parses JSON strings cleanly', () => {
    const res = normalizeCoreCodals(JSON.stringify({
      updatedAt: 12345,
      pdfIds: [' pdf_1 ', '', 'pdf_2', 'pdf_1', 42, null, 'pdf_3'],
    }));
    assert.deepEqual(res, { updatedAt: 12345, pdfIds: ['pdf_1', 'pdf_2', 'pdf_3'] });
  });
});

describe('normalizeSemestersState & selectors', () => {
  it('normalizes invalid inputs safely', () => {
    assert.deepEqual(normalizeSemestersState(undefined), {
      updatedAt: 0,
      activeTermId: null,
      terms: [],
      coreCodalSubjectIds: [],
    });
  });

  it('dedupes terms, fixes stale activeTermId, and sorts getPastTerms newest-first', () => {
    const state = normalizeSemestersState({
      updatedAt: 500,
      activeTermId: 'term_archived',
      terms: [
        { id: 'term_old', name: '1Y S1', archived: true, createdAt: 100, archivedAt: 200, subjectIds: ['s1', 's1'] },
        { id: 'term_mid', name: '1Y S2', archived: true, createdAt: 250, archivedAt: 400, subjectIds: ['s2'] },
        { id: 'term_cur', name: '2Y S1', archived: false, createdAt: 450, subjectIds: ['s3', ' s4 '] },
        { id: 'term_cur', name: 'DUP', archived: false, createdAt: 999, subjectIds: ['s9'] },
      ],
      coreCodalSubjectIds: ['s_codal', 's_codal', ''],
    });

    assert.equal(state.terms.length, 3);
    assert.equal(state.activeTermId, 'term_cur');
    assert.deepEqual(state.coreCodalSubjectIds, ['s_codal']);
    assert.equal(getActiveTerm(state)?.id, 'term_cur');
    assert.deepEqual(getPastTerms(state).map(t => t.id), ['term_mid', 'term_old']);
    assert.equal(getTermForSubject(state, 's3')?.id, 'term_cur');
    assert.equal(getTermForSubject(state, 's1')?.id, 'term_old');
    assert.equal(getTermForSubject(state, 'missing'), null);
  });

  it('getTermForSubject prefers active term over archived term when a subject exists in both', () => {
    const state = normalizeSemestersState({
      activeTermId: 't_act',
      terms: [
        { id: 't_old', name: 'Old', archived: true, createdAt: 10, archivedAt: 20, subjectIds: ['s1'] },
        { id: 't_act', name: 'Current', archived: false, createdAt: 30, subjectIds: ['s1'] },
      ],
    });
    assert.equal(getTermForSubject(state, 's1')?.id, 't_act');
  });
});

describe('computeArchivedSubjectIds', () => {
  it('unions archived term subjectIds and legacy archived IDs not in active terms', () => {
    const state = normalizeSemestersState({
      activeTermId: 't_act',
      terms: [
        { id: 't_old', name: 'Old', archived: true, createdAt: 10, archivedAt: 20, subjectIds: ['s1', 's2'] },
        { id: 't_act', name: 'Now', archived: false, createdAt: 30, subjectIds: ['s3'] },
      ],
    });
    const archived = computeArchivedSubjectIds(state, ['s3', 's_legacy']);
    assert.deepEqual(archived.sort(), ['s1', 's2', 's_legacy']);
  });
});

describe('planStartNewSemester', () => {
  it('handles first-time rollover from empty semestersState and protects unchecked Core Codal subjects', () => {
    const subjects = [
      { id: 's_obl', name: 'Obligations' },
      { id: 's_crim', name: 'CrimPro' },
      { id: 's_codals', name: 'Codals' },
    ];
    const folders = [{ id: 'f_codal', subject_id: 's_codals' }];
    const pdfs = [{ id: 'p_civ', folder_id: 'f_codal', name: 'Civil Code.pdf' }];

    const plan = planStartNewSemester({
      semestersState: null,
      currentArchivedIds: ['s_old_legacy'],
      subjects,
      closingTermName: '2Y 1st Sem',
      newTermName: '2Y 2nd Sem',
      archiveSubjectIds: ['s_obl', 's_crim'],
      coreCodalPdfIds: ['p_civ'],
      pdfs,
      folders,
      now: 1000,
    });

    assert.equal(plan.archivedCount, 2);
    assert.equal(plan.closingTerm?.name, '2Y 1st Sem');
    assert.equal(plan.closingTerm?.archived, true);
    assert.deepEqual(plan.closingTerm?.subjectIds.sort(), ['s_crim', 's_obl']);
    assert.equal(plan.activeTerm.name, '2Y 2nd Sem');
    assert.equal(plan.activeTerm.archived, false);
    assert.deepEqual(plan.activeTerm.subjectIds, ['s_codals']);
    assert.deepEqual(plan.semestersState.coreCodalSubjectIds, ['s_codals']);
    assert.deepEqual(plan.archivedSubjectIds.sort(), ['s_crim', 's_obl', 's_old_legacy']);
  });

  it('reuses existing activeTerm as closingTerm and honors explicit archiving of a Core Codal subject', () => {
    const initial = normalizeSemestersState({
      updatedAt: 500,
      activeTermId: 't_1',
      terms: [{ id: 't_1', name: 'Term 1', archived: false, createdAt: 100, subjectIds: ['s1', 's_codal'] }],
      coreCodalSubjectIds: ['s_codal'],
    });
    const plan = planStartNewSemester({
      semestersState: initial,
      currentArchivedIds: [],
      subjects: [{ id: 's1', name: 'Sales' }, { id: 's_codal', name: 'Codals' }],
      closingTermName: '',
      newTermName: 'Term 2',
      archiveSubjectIds: ['s1', 's_codal'],
      coreCodalPdfIds: ['p_c'],
      pdfs: [{ id: 'p_c', folder_id: 'f_c' }],
      folders: [{ id: 'f_c', subject_id: 's_codal' }],
      now: 2000,
    });

    assert.equal(plan.closingTerm?.id, 't_1');
    assert.equal(plan.closingTerm?.name, 'Term 1');
    assert.equal(plan.closingTerm?.archived, true);
    assert.deepEqual(plan.closingTerm?.subjectIds.sort(), ['s1', 's_codal']);
    assert.deepEqual(plan.activeTerm.subjectIds, []);
    assert.deepEqual(plan.archivedSubjectIds.sort(), ['s1', 's_codal']);
    assert.ok(plan.semestersState.updatedAt >= 2000);
  });

  it('keeps unchecked core codal subject active even if previously listed in legacy archive', () => {
    const plan = planStartNewSemester({
      semestersState: null,
      currentArchivedIds: ['s_codal'],
      subjects: [{ id: 's_codal', name: 'Codals' }, { id: 's_torts', name: 'Torts' }],
      closingTermName: 'Old Sem',
      newTermName: 'New Sem',
      archiveSubjectIds: ['s_torts'],
      coreCodalPdfIds: ['p_sc'],
      pdfs: [
        { id: 'p_master', folder_id: 'f_c' },
        { id: 'p_sc', folder_id: 'f_other', linked_pdf_id: 'p_master' },
      ],
      folders: [{ id: 'f_c', subject_id: 's_codal' }, { id: 'f_other', subject_id: 's_torts' }],
      now: 3000,
    });

    assert.deepEqual(plan.activeTerm.subjectIds, ['s_codal']);
    assert.deepEqual(plan.archivedSubjectIds, ['s_torts']);
  });
});

describe('planArchiveTermToggle & planSubjectArchiveSync', () => {
  it('unarchiving a term clears its subjects from legacy archived_subjects_v1 and reactivates them', () => {
    const state = normalizeSemestersState({
      updatedAt: 100,
      activeTermId: null,
      terms: [
        { id: 't_1', name: '1Y S1', archived: true, createdAt: 10, archivedAt: 50, subjectIds: ['s1', 's2'] },
      ],
    });
    const res = planArchiveTermToggle({
      semestersState: state,
      currentArchivedIds: ['s1', 's2', 's_legacy'],
      termId: 't_1',
      archived: false,
      now: 200,
    });

    assert.equal(res.semestersState.activeTermId, 't_1');
    assert.equal(getActiveTerm(res.semestersState)?.id, 't_1');
    assert.deepEqual(res.archivedSubjectIds, ['s_legacy']);
  });

  it('archiving the active term clears activeTermId and marks all its subjects archived', () => {
    const state = normalizeSemestersState({
      updatedAt: 100,
      activeTermId: 't_1',
      terms: [
        { id: 't_1', name: 'Current', archived: false, createdAt: 10, subjectIds: ['s1', 's2'] },
      ],
    });
    const res = planArchiveTermToggle({
      semestersState: state,
      currentArchivedIds: [],
      termId: 't_1',
      archived: true,
      now: 300,
    });

    assert.equal(res.semestersState.activeTermId, null);
    assert.deepEqual(res.archivedSubjectIds.sort(), ['s1', 's2']);
  });

  it('syncs individual subject archive and unarchive cleanly', () => {
    const state = normalizeSemestersState({
      updatedAt: 100,
      activeTermId: 't_act',
      terms: [
        { id: 't_old', name: 'Past', archived: true, createdAt: 10, archivedAt: 50, subjectIds: ['s_old'] },
        { id: 't_act', name: 'Current', archived: false, createdAt: 60, subjectIds: ['s1', 's2'] },
      ],
    });

    const archivedRes = planSubjectArchiveSync({
      semestersState: state,
      currentArchivedIds: ['s_old'],
      subjectId: 's1',
      archived: true,
      now: 200,
    });
    assert.deepEqual(getActiveTerm(archivedRes.semestersState)?.subjectIds, ['s2']);
    assert.deepEqual(archivedRes.archivedSubjectIds.sort(), ['s1', 's_old']);

    const restoredRes = planSubjectArchiveSync({
      semestersState: archivedRes.semestersState,
      currentArchivedIds: archivedRes.archivedSubjectIds,
      subjectId: 's_old',
      archived: false,
      now: 300,
    });
    assert.deepEqual(getActiveTerm(restoredRes.semestersState)?.subjectIds.sort(), ['s2', 's_old']);
    assert.deepEqual(restoredRes.archivedSubjectIds, ['s1']);
  });
});

describe('planSafeDeletionReparents', () => {
  it('purges master with zero surviving shortcuts', () => {
    const allPdfs = [{ id: 'm1', folder_id: 'f1', name: 'Solo.pdf' }];
    const plan = planSafeDeletionReparents({ deletingPdfIds: ['m1'], allPdfs });
    assert.deepEqual(plan.reparents, []);
    assert.deepEqual(plan.safeToPurgePdfIds, ['m1']);
    assert.deepEqual(plan.shortcutIdsToDelete, []);
  });

  it('reparents master onto sole surviving shortcut without purging master', () => {
    const m1 = { id: 'm1', folder_id: 'f_a', sort_order: 2, name: 'Civil Code.pdf' };
    const l1 = { id: 'l1', folder_id: 'f_b', sort_order: 5, name: 'Civil Code (Shortcut).pdf', linked_pdf_id: 'm1' };
    const plan = planSafeDeletionReparents({ deletingPdfIds: ['m1'], allPdfs: [m1, l1] });

    assert.equal(plan.reparents.length, 1);
    assert.equal(plan.reparents[0].masterPdf, m1);
    assert.equal(plan.reparents[0].survivorShortcut, l1);
    assert.equal(plan.reparents[0].newFolderId, 'f_b');
    assert.equal(plan.reparents[0].newSortOrder, 5);
    assert.equal(plan.reparents[0].newName, 'Civil Code.pdf');
    assert.deepEqual(plan.safeToPurgePdfIds, []);
    assert.deepEqual(plan.shortcutIdsToDelete, ['l1']);
  });

  it('promotes first surviving shortcut when multiple exist and leaves remaining shortcuts intact', () => {
    const m1 = { id: 'm1', folder_id: 'f_a', sort_order: 1, name: 'Rules.pdf' };
    const l1 = { id: 'l1', folder_id: 'f_b', sort_order: 3, name: 'Rules B', linked_pdf_id: 'm1' };
    const l2 = { id: 'l2', folder_id: 'f_c', sort_order: 4, name: 'Rules C', linked_pdf_id: 'm1' };
    const plan = planSafeDeletionReparents({ deletingPdfIds: ['m1'], allPdfs: [m1, l1, l2] });

    assert.equal(plan.reparents.length, 1);
    assert.equal(plan.reparents[0].survivorShortcut.id, 'l1');
    assert.deepEqual(plan.shortcutIdsToDelete, ['l1']);
    assert.deepEqual(plan.safeToPurgePdfIds, []);
  });

  it('purges master when master AND all its shortcuts are deleted together', () => {
    const m1 = { id: 'm1', folder_id: 'f_a', name: 'Both.pdf' };
    const l1 = { id: 'l1', folder_id: 'f_a2', linked_pdf_id: 'm1', name: 'Both SC' };
    const plan = planSafeDeletionReparents({ deletingPdfIds: ['m1', 'l1'], allPdfs: [m1, l1] });

    assert.deepEqual(plan.reparents, []);
    assert.deepEqual(plan.safeToPurgePdfIds, ['m1']);
    assert.deepEqual(plan.shortcutIdsToDelete, ['l1']);
  });

  it('deleting a shortcut only never purges or reparents its master', () => {
    const m1 = { id: 'm1', folder_id: 'f_a', name: 'Master.pdf' };
    const l1 = { id: 'l1', folder_id: 'f_b', linked_pdf_id: 'm1', name: 'SC' };
    const plan = planSafeDeletionReparents({ deletingPdfIds: ['l1'], allPdfs: [m1, l1] });

    assert.deepEqual(plan.reparents, []);
    assert.deepEqual(plan.safeToPurgePdfIds, []);
    assert.deepEqual(plan.shortcutIdsToDelete, ['l1']);
  });
});

describe('groupBacklinksBySemester', () => {
  it('enriches mentions and groups archived backlinks newest-first with legacy last', () => {
    const semestersState = normalizeSemestersState({
      activeTermId: 't_cur',
      terms: [
        { id: 't_old', name: '1Y 1S', archived: true, createdAt: 10, archivedAt: 100, subjectIds: ['s_old'] },
        { id: 't_mid', name: '1Y 2S', archived: true, createdAt: 20, archivedAt: 200, subjectIds: ['s_mid'] },
        { id: 't_cur', name: '2Y 1S', archived: false, createdAt: 30, subjectIds: ['s_cur'] },
      ],
    });
    const subjects = [
      { id: 's_cur', name: 'Sales' },
      { id: 's_mid', name: 'Obligations' },
      { id: 's_old', name: 'Persons' },
      { id: 's_leg', name: 'Legacy Subj' },
    ];
    const folders = [
      { id: 'f_cur', subject_id: 's_cur' },
      { id: 'f_cur_sub', parent_folder_id: 'f_cur' },
      { id: 'f_mid', subject_id: 's_mid' },
      { id: 'f_old', subject_id: 's_old' },
      { id: 'f_leg', subject_id: 's_leg' },
      { id: 'f_cycle_a', parent_folder_id: 'f_cycle_b' },
      { id: 'f_cycle_b', parent_folder_id: 'f_cycle_a' },
    ];
    const mentions = [
      { id: 'm1', folderId: 'f_cur_sub', snippet: 'active nested' },
      { id: 'm2', folderId: 'f_old', snippet: 'old term' },
      { id: 'm3', folderId: 'f_leg', snippet: 'legacy arch' },
      { id: 'm4', folderId: 'f_mid', snippet: 'mid term' },
      { id: 'm5', folderId: 'f_cycle_a', snippet: 'cycle safe' },
    ];

    const grouped = groupBacklinksBySemester(mentions, {
      semestersState,
      subjects,
      folders,
      archivedSet: new Set(['s_leg']),
    });

    assert.equal(grouped.active.length, 2);
    assert.equal(grouped.active[0].subjectId, 's_cur');
    assert.equal(grouped.active[0].subjectName, 'Sales');
    assert.equal(grouped.active[0].termName, '2Y 1S');
    assert.equal(grouped.active[0].isArchived, false);
    assert.equal(grouped.active[1].snippet, 'cycle safe');
    assert.equal(grouped.active[1].isArchived, false);

    assert.equal(grouped.archived.length, 3);
    assert.deepEqual(
      grouped.archivedByTerm.map(g => g.termId),
      ['t_mid', 't_old', '__legacy__']
    );
    assert.equal(grouped.archivedByTerm[0].termName, '1Y 2S');
    assert.equal(grouped.archivedByTerm[2].termName, 'Archived Subjects');
  });
});
