import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { CanvasGroupEntry, ClippingEntry, CompositeEntry } from './groupEntries';
import { fitGroups, nestingOf, newSceneGroups } from './groupNesting';
import { drawnBoxes, newGroupBounds, newKeyedScene } from './keyedScene';
import { collects } from './groupWindow';

function group(from: number, to: number, own = from): CompositeEntry {
  return {
    kind: 'composite',
    window: { from, to, own },
    buffer: null,
    fit: () => null,
    fitNested: () => null,
  };
}

describe('group bounds', () => {
  it('overwrites a single list after a key moves and releases the old tail', () => {
    const only = group(2, 11, 5);
    const bounds = newGroupBounds([only]);
    const keyed = newKeyedScene();
    const a = new THREE.Box3();
    const b = new THREE.Box3();
    const c = new THREE.Box3();
    keyed.keys.push(2, 5.5, 10);
    keyed.boxes.push(a, b, c);
    drawnBoxes(bounds, keyed);
    const items = bounds.drawn.get(only)!;
    expect(items).toHaveLength(2);
    expect(items[0]).toBe(a);
    expect(items[1]).toBe(c);
    keyed.keys[0] = 1;
    keyed.keys[1] = 6;
    keyed.boxes[2] = null;
    drawnBoxes(bounds, keyed);
    expect(items).toHaveLength(1);
    expect(items[0]).toBe(b);
    keyed.keys[1] = 11;
    drawnBoxes(bounds, keyed);
    expect(items).toHaveLength(0);
  });

  it('keeps scene order for equal starts, touching, nested and crossing windows and fractional owner keys', () => {
    const groups = [
      group(6, 17, 12),
      group(-6, 7, -2),
      group(17, 20),
      group(6, 22, 18),
      group(-15, -6, -7),
      group(0, 1),
      group(1, 3, 2),
      group(-4, 11, 5),
      group(-8, 20, 19),
      group(13, 17),
    ];
    const bounds = newGroupBounds(groups);
    const held = new Map(bounds.drawn);
    const keyed = newKeyedScene();
    for (let frame = 0; frame < 8; frame++) {
      keyed.keys = Array.from({ length: 177 }, (_, i) => ((i * 61 + frame) % 177) / 4 - 17);
      keyed.boxes = keyed.keys.map((_, i) => ((i + frame) % 7 ? new THREE.Box3() : null));
      drawnBoxes(bounds, keyed);
      for (const entry of groups) {
        const actual = bounds.drawn.get(entry)!;
        const expected = keyed.boxes.filter((box, i) => box && collects(entry.window, keyed.keys[i]!));
        expect(actual).toBe(held.get(entry));
        expect(actual).toHaveLength(expected.length);
        expect(expected.every((box, i) => actual[i] === box)).toBe(true);
      }
    }
    drawnBoxes(bounds, newKeyedScene());
    for (const list of held.values()) expect(list).toHaveLength(0);
  });

  it('reuses disjoint rows and clears nested rects before the next fit', () => {
    const groups = newSceneGroups();
    const rect = new THREE.Box3();
    const outer = group(0, 32);
    const inner = { ...group(1, 22), fitNested: () => rect };
    groups.entries.add(inner);
    groups.entries.add(outer);
    for (let i = 0; i < 256; i++) groups.entries.add(group(32 + i * 4, 36 + i * 4));
    const nesting = nestingOf(groups, []);
    expect(nesting.bounds.rows).toHaveLength(2);
    const keyed = newKeyedScene();
    const box = new THREE.Box3();
    keyed.keys.push(3, 4);
    keyed.boxes.push(box, null);
    drawnBoxes(nesting.bounds, keyed);
    const drawing = new Set<CanvasGroupEntry>();
    fitGroups(drawing, nesting, null);
    const items = nesting.bounds.drawn.get(outer)!;
    expect(items).toHaveLength(2);
    expect(items[0]).toBe(box);
    expect(items[1]).toBe(rect);
    keyed.keys[0] = 33;
    const next = nestingOf(groups, []);
    expect(next.bounds).toBe(nesting.bounds);
    drawnBoxes(next.bounds, keyed);
    expect(items).toHaveLength(0);
    expect(next.bounds.drawn.get(inner)).toHaveLength(0);
  });

  it('drops a clipping window when its owner stops drawing and restores it when the owner returns', () => {
    const groups = newSceneGroups();
    const clip: ClippingEntry = {
      kind: 'clip',
      fit: () => null,
      window: { from: 1, to: 4, own: 1 },
      buffer: new THREE.WebGLRenderTarget(),
      clip: { mode: 'clipOnly', behind: [], startMasking: vi.fn(), stopMasking: vi.fn() },
      readsBuffer: true,
      hasUndrawnCommands: false,
    };
    groups.entries.add(clip);
    const keyed = newKeyedScene();
    const box = new THREE.Box3();
    keyed.keys.push(2);
    keyed.boxes.push(box);
    const inert: ClippingEntry[] = [];
    for (const visible of [true, false, true]) {
      if (visible) inert.pop();
      else inert.push(clip);
      const { bounds } = nestingOf(groups, inert);
      drawnBoxes(bounds, keyed);
      expect(bounds.drawn.has(clip)).toBe(visible);
      if (visible) expect(bounds.drawn.get(clip)?.[0]).toBe(box);
    }
    clip.buffer.dispose();
  });
});
