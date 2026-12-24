import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  FINGER_MODES,
  DEFAULT_FINGER_POLICY,
  HOLD_DELAY_MS,
  HOLD_MAX_JITTER_PX,
  SCROLL_CANCEL_DELTA_PX,
  SCROLL_COOLDOWN_MS,
  STYLUS_SUPPRESS_MS,
  HORIZ_MIN_DIST_PX,
  HORIZ_RATIO,
  FINGER_COMMIT_MIN_MOVE_PX,
  normalizeFingerPolicy,
  createFingerGestureState,
  evaluateFingerHoldTimer,
  evaluateFingerMove,
  evaluateFingerScroll,
  shouldPreventTouchMove,
  shouldCommitFingerHighlight,
  shouldSuppressTextUpAfterScroll,
} from '../src/touch-gesture-engine.js';

describe('touch-gesture-engine constants', () => {
  it('exports expected contract values', () => {
    assert.deepEqual(FINGER_MODES, { HOLD: 'hold', HORIZONTAL: 'horizontal', OFF: 'off' });
    assert.equal(DEFAULT_FINGER_POLICY, 'hold');
    assert.equal(HOLD_DELAY_MS, 240);
    assert.equal(HOLD_MAX_JITTER_PX, 10);
    assert.equal(SCROLL_CANCEL_DELTA_PX, 2);
    assert.equal(SCROLL_COOLDOWN_MS, 280);
    assert.equal(STYLUS_SUPPRESS_MS, 600000);
    assert.equal(HORIZ_MIN_DIST_PX, 12);
    assert.equal(HORIZ_RATIO, 2.2);
    assert.equal(FINGER_COMMIT_MIN_MOVE_PX, 10);
  });
});

describe('normalizeFingerPolicy', () => {
  it('migrates legacy "1" to "hold" and "0" to "off"', () => {
    assert.equal(normalizeFingerPolicy('1', null), 'hold');
    assert.equal(normalizeFingerPolicy('0', null), 'off');
    assert.equal(normalizeFingerPolicy('0', 'horizontal'), 'off');
  });

  it('keeps explicit valid policies when legacy flag is not "0"', () => {
    assert.equal(normalizeFingerPolicy('1', 'horizontal'), 'horizontal');
    assert.equal(normalizeFingerPolicy(null, 'hold'), 'hold');
    assert.equal(normalizeFingerPolicy(null, 'off'), 'off');
    assert.equal(normalizeFingerPolicy('1', 'off'), 'off');
  });

  it('falls back to "hold" for missing or invalid values', () => {
    assert.equal(normalizeFingerPolicy(null, null), 'hold');
    assert.equal(normalizeFingerPolicy(undefined, 'unknown'), 'hold');
    assert.equal(normalizeFingerPolicy('1', ''), 'hold');
  });
});

describe('createFingerGestureState', () => {
  it('starts pending under normal conditions', () => {
    const g = createFingerGestureState({
      pointerId: 7,
      x: 100,
      y: 200,
      t0: 500,
      scrollTop: 40,
      scrollLeft: 0,
      policy: 'hold',
      lastScrollTs: 0,
      lastStylusTs: 0,
      now: 10000,
      canScrollX: false,
    });
    assert.equal(g.state, 'pending');
    assert.equal(g.reason, null);
    assert.equal(g.pointerId, 7);
    assert.equal(shouldPreventTouchMove(g), false);
    assert.equal(shouldCommitFingerHighlight(g), false);
  });

  it('returns scroll immediately when policy is off', () => {
    const g = createFingerGestureState({
      pointerId: 1,
      x: 50,
      y: 50,
      t0: 0,
      policy: 'off',
      now: 1000,
    });
    assert.equal(g.state, 'scroll');
    assert.equal(shouldPreventTouchMove(g), false);
  });

  it('returns scroll during scroll cooldown and allows again after cooldown', () => {
    const cooling = createFingerGestureState({
      pointerId: 1,
      x: 50,
      y: 50,
      t0: 0,
      lastScrollTs: 1000,
      now: 1000 + SCROLL_COOLDOWN_MS - 1,
    });
    assert.equal(cooling.state, 'scroll');
    assert.equal(shouldPreventTouchMove(cooling), false);

    const ready = createFingerGestureState({
      pointerId: 1,
      x: 50,
      y: 50,
      t0: 0,
      lastScrollTs: 1000,
      now: 1000 + SCROLL_COOLDOWN_MS,
    });
    assert.equal(ready.state, 'pending');
  });

  it('suppresses finger highlighting for 10 min after Apple Pencil use', () => {
    const active = createFingerGestureState({
      pointerId: 1,
      x: 50,
      y: 50,
      t0: 0,
      lastStylusTs: 1000,
      now: 1000 + STYLUS_SUPPRESS_MS - 1,
    });
    assert.equal(active.state, 'scroll');

    const expired = createFingerGestureState({
      pointerId: 1,
      x: 50,
      y: 50,
      t0: 0,
      lastStylusTs: 1000,
      now: 1000 + STYLUS_SUPPRESS_MS,
    });
    assert.equal(expired.state, 'pending');
  });
});

describe('hold policy gestures', () => {
  it('cancels vertical 1-finger swipe on text to scroll without preventDefault or commit', () => {
    let g = createFingerGestureState({
      pointerId: 1,
      x: 150,
      y: 300,
      t0: 1000,
      scrollTop: 0,
      scrollLeft: 0,
      policy: 'hold',
      now: 1000,
    });
    g = evaluateFingerMove(g, {
      x: 151,
      y: 312,
      now: 1030,
      scrollTop: 0,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: true,
    });
    assert.equal(g.state, 'scroll');
    assert.equal(g.reason, 'drag-before-hold');
    assert.equal(shouldPreventTouchMove(g), false);
    assert.equal(shouldCommitFingerHighlight(g), false);
  });

  it('cancels diagonal mostly-vertical thumb flick to scroll in both hold and horizontal policies', () => {
    for (const policy of ['hold', 'horizontal']) {
      let g = createFingerGestureState({
        pointerId: 1,
        x: 200,
        y: 400,
        t0: 1000,
        policy,
        now: 1000,
      });
      g = evaluateFingerMove(g, {
        x: 210,
        y: 382,
        now: 1040,
        scrollTop: 0,
        scrollLeft: 0,
        touchCount: 1,
        cancelable: true,
      });
      assert.equal(g.state, 'scroll', `policy=${policy}`);
      assert.equal(shouldPreventTouchMove(g), false);
      assert.equal(shouldCommitFingerHighlight(g), false);
    }
  });

  it('locks highlight after hold >= 240ms, does not commit on lift without drag, commits after drag >= 10px including vertical multi-line drag', () => {
    let g = createFingerGestureState({
      pointerId: 2,
      x: 120,
      y: 200,
      t0: 1000,
      scrollTop: 100,
      scrollLeft: 0,
      policy: 'hold',
      now: 1000,
    });
    // Small jitter before hold completes stays pending.
    g = evaluateFingerMove(g, {
      x: 124,
      y: 203,
      now: 1120,
      scrollTop: 100,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: true,
    });
    assert.equal(g.state, 'pending');
    assert.equal(shouldPreventTouchMove(g), false);

    // Timer fires at 240ms -> locks highlight.
    g = evaluateFingerHoldTimer(g, {
      now: 1000 + HOLD_DELAY_MS,
      scrollTop: 100,
      scrollLeft: 0,
      touchCount: 1,
    });
    assert.equal(g.state, 'highlight');
    assert.equal(shouldPreventTouchMove(g), true);
    assert.equal(shouldCommitFingerHighlight(g), false);

    // Vertical drag across multiple lines after lock commits.
    const dragged = evaluateFingerMove(g, {
      x: 124,
      y: 260,
      now: 1400,
      scrollTop: 100,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: true,
    });
    assert.equal(dragged.state, 'highlight');
    assert.equal(shouldPreventTouchMove(dragged), true);
    assert.equal(shouldCommitFingerHighlight(dragged), true);
  });

  it('cancels pending gesture on multi-touch during move or hold timer', () => {
    const start = createFingerGestureState({
      pointerId: 3,
      x: 100,
      y: 100,
      t0: 1000,
      policy: 'hold',
      now: 1000,
    });
    const moved = evaluateFingerMove(start, {
      x: 101,
      y: 101,
      now: 1050,
      scrollTop: 0,
      scrollLeft: 0,
      touchCount: 2,
      cancelable: true,
    });
    assert.equal(moved.state, 'scroll');

    const held = evaluateFingerHoldTimer(start, {
      now: 1300,
      scrollTop: 0,
      scrollLeft: 0,
      touchCount: 2,
    });
    assert.equal(held.state, 'scroll');
  });

  it('cancels pending gesture on scroll event or non-cancelable move', () => {
    const start = createFingerGestureState({
      pointerId: 4,
      x: 100,
      y: 100,
      t0: 1000,
      scrollTop: 50,
      scrollLeft: 0,
      policy: 'hold',
      now: 1000,
    });
    const scrolled = evaluateFingerScroll(start, {
      scrollTop: 50 + SCROLL_CANCEL_DELTA_PX + 1,
      scrollLeft: 0,
    });
    assert.equal(scrolled.state, 'scroll');
    assert.equal(shouldCommitFingerHighlight(scrolled), false);

    const nonCancelable = evaluateFingerMove(start, {
      x: 102,
      y: 100,
      now: 1050,
      scrollTop: 50,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: false,
    });
    assert.equal(nonCancelable.state, 'scroll');
    assert.equal(nonCancelable.reason, 'non-cancelable');
    assert.equal(shouldCommitFingerHighlight(nonCancelable), false);
  });

  it('cancels locked highlight when native scroll hijacks with cancelable=false and delta > 8', () => {
    let g = createFingerGestureState({
      pointerId: 5,
      x: 100,
      y: 100,
      t0: 1000,
      scrollTop: 100,
      scrollLeft: 0,
      policy: 'hold',
      now: 1000,
    });
    g = evaluateFingerHoldTimer(g, {
      now: 1300,
      scrollTop: 100,
      scrollLeft: 0,
      touchCount: 1,
    });
    assert.equal(g.state, 'highlight');

    const hijacked = evaluateFingerMove(g, {
      x: 140,
      y: 100,
      now: 1350,
      scrollTop: 109,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: false,
    });
    assert.equal(hijacked.state, 'scroll');
    assert.equal(hijacked.reason, 'native-scroll-hijack');
    assert.equal(shouldPreventTouchMove(hijacked), false);
    assert.equal(shouldCommitFingerHighlight(hijacked), false);
  });
});

describe('horizontal policy gestures', () => {
  it('locks and commits on strictly horizontal drag when container cannot scroll horizontally', () => {
    let g = createFingerGestureState({
      pointerId: 10,
      x: 100,
      y: 200,
      t0: 1000,
      policy: 'horizontal',
      canScrollX: false,
      now: 1000,
    });
    g = evaluateFingerMove(g, {
      x: 118,
      y: 203,
      now: 1040,
      scrollTop: 0,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: true,
    });
    assert.equal(g.state, 'highlight');
    assert.equal(shouldPreventTouchMove(g), true);
    assert.equal(shouldCommitFingerHighlight(g), true);
  });

  it('cancels to scroll when zoomed in (canScrollX: true) even for a horizontal drag', () => {
    let g = createFingerGestureState({
      pointerId: 11,
      x: 100,
      y: 200,
      t0: 1000,
      policy: 'horizontal',
      canScrollX: true,
      now: 1000,
    });
    g = evaluateFingerMove(g, {
      x: 120,
      y: 201,
      now: 1040,
      scrollTop: 0,
      scrollLeft: 0,
      touchCount: 1,
      cancelable: true,
    });
    assert.equal(g.state, 'scroll');
    assert.equal(shouldPreventTouchMove(g), false);
    assert.equal(shouldCommitFingerHighlight(g), false);
  });
});

describe('shouldSuppressTextUpAfterScroll', () => {
  it('returns false when no scroll occurred, true within cooldown, false after cooldown', () => {
    assert.equal(shouldSuppressTextUpAfterScroll(0, 1000), false);
    assert.equal(shouldSuppressTextUpAfterScroll(1000, 1000 + SCROLL_COOLDOWN_MS - 1), true);
    assert.equal(shouldSuppressTextUpAfterScroll(1000, 1000 + SCROLL_COOLDOWN_MS), false);
  });
});
