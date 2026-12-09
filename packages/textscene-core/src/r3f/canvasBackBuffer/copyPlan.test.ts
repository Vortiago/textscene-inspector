import { describe, expect, it } from 'vitest';
import { canvasCopyPlan, type CopyPlanItem } from './copyPlan';
import type { CanvasGroupEntry } from '../canvasGroup/groupEntries';

const WHOLE = { x: 0, y: 0, width: 0, height: 0 };
const reader = (key: number, asksLevels = false, layer = 0): CopyPlanItem => ({
  key,
  layer,
  isGrouped: false,
  reads: { asksLevels },
});
const copyNode = (key: number, rect = WHOLE, layer = 0): CopyPlanItem => ({
  key,
  layer,
  isGrouped: false,
  copies: rect,
});

/** The plan only passes the group on, so any object stands in for one. */
const GROUP = { name: 'group' } as unknown as CanvasGroupEntry;
const groupEnd = (key: number, layer = 0): CopyPlanItem => ({
  key,
  layer,
  isGrouped: false,
  endsGroup: GROUP,
});

describe('canvasCopyPlan', () => {
  it('copies the whole target before the first reader', () => {
    expect(canvasCopyPlan([reader(5)])).toEqual([{ kind: 'copy', key: 5, rect: WHOLE, withLevels: false }]);
  });

  it('makes no second copy for a later reader of the same canvas', () => {
    expect(canvasCopyPlan([reader(5), reader(9)])).toEqual([
      { kind: 'copy', key: 5, rect: WHOLE, withLevels: false },
    ]);
  });

  it('copies again for the first reader of a higher canvas layer', () => {
    expect(canvasCopyPlan([reader(5), reader(9, false, 1)])).toEqual([
      { kind: 'copy', key: 5, rect: WHOLE, withLevels: false },
      { kind: 'copy', key: 9, rect: WHOLE, withLevels: false },
    ]);
  });

  it('makes no copy for a reader inside a group', () => {
    expect(canvasCopyPlan([{ ...reader(5), isGrouped: true }])).toEqual([]);
  });

  it('copies at a BackBufferCopy, which the next reader takes as its copy', () => {
    const rect = { x: 500, y: 200, width: 100, height: 100 };
    expect(canvasCopyPlan([reader(2), copyNode(4, rect), reader(6)])).toEqual([
      { kind: 'copy', key: 2, rect: WHOLE, withLevels: false },
      { kind: 'copy', key: 4, rect, withLevels: false },
    ]);
  });

  it('copies at a BackBufferCopy before any reader, and the first reader makes none', () => {
    expect(canvasCopyPlan([copyNode(1), reader(6)])).toEqual([
      { kind: 'copy', key: 1, rect: WHOLE, withLevels: false },
    ]);
  });

  it('builds the levels with the copy of a reader that asks for them', () => {
    expect(canvasCopyPlan([reader(5, true)])).toEqual([
      { kind: 'copy', key: 5, rect: WHOLE, withLevels: true },
    ]);
  });

  it('builds the levels once, over the last copy, at the first later reader that asks for them', () => {
    const rect = { x: 10, y: 10, width: 50, height: 50 };
    expect(canvasCopyPlan([copyNode(1, rect), reader(3), reader(5, true), reader(7, true)])).toEqual([
      { kind: 'copy', key: 1, rect, withLevels: false },
      { kind: 'levels', key: 5, rect },
    ]);
  });

  it('builds no levels for a BackBufferCopy alone', () => {
    expect(canvasCopyPlan([copyNode(1)])).toEqual([{ kind: 'copy', key: 1, rect: WHOLE, withLevels: false }]);
  });

  it("hands a later reader the group's buffer, which is Godot's back buffer", () => {
    expect(canvasCopyPlan([reader(5), groupEnd(7), reader(9)])).toEqual([
      { kind: 'copy', key: 5, rect: WHOLE, withLevels: false },
      { kind: 'group', key: 7, group: GROUP },
    ]);
  });

  it('hands no group buffer on when no reader of its canvas follows', () => {
    expect(canvasCopyPlan([reader(5), groupEnd(7), reader(9, false, 1)])).toEqual([
      { kind: 'copy', key: 5, rect: WHOLE, withLevels: false },
      { kind: 'copy', key: 9, rect: WHOLE, withLevels: false },
    ]);
  });
});
