import { describe, expect, it } from 'vitest';
import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext';
import { createViewWork } from '../../resources/viewWork';
import type * as THREE from 'three';
import { FirstLoadGate, holdDrawsWith, isFirstLoadHeld } from './firstLoadGate';

/** Runs `frames` frames of `gate`, and answers whether the last one was held. */
function heldAfter(gate: FirstLoadGate, frames: number): boolean {
  for (let frame = 0; frame < frames; frame++) gate.advance();
  return gate.isHeld;
}

describe('the first load gate', () => {
  it('holds every frame while the view loads', () => {
    const work = createViewWork();
    work.textures.begin();

    expect(heldAfter(new FirstLoadGate(work), COMMIT_FRAMES_AFTER_SETTLE * 3)).toBe(true);
  });

  it('holds the frames in which the consumers of a finished load commit', () => {
    const gate = new FirstLoadGate(createViewWork());

    expect(heldAfter(gate, COMMIT_FRAMES_AFTER_SETTLE - 1)).toBe(true);
  });

  it('draws once the view has settled for the commit frames', () => {
    const gate = new FirstLoadGate(createViewWork());

    expect(heldAfter(gate, COMMIT_FRAMES_AFTER_SETTLE)).toBe(false);
  });

  it('counts the commit frames again from a load that starts before they end', () => {
    const work = createViewWork();
    const gate = new FirstLoadGate(work);
    heldAfter(gate, COMMIT_FRAMES_AFTER_SETTLE - 1);
    const endFontLoad = work.fonts.begin();
    gate.advance();
    endFontLoad();

    expect(heldAfter(gate, COMMIT_FRAMES_AFTER_SETTLE - 1)).toBe(true);
  });

  it('keeps drawing through a load that starts after the first one', () => {
    const work = createViewWork();
    const gate = new FirstLoadGate(work);
    heldAfter(gate, COMMIT_FRAMES_AFTER_SETTLE);
    work.textures.begin();

    expect(heldAfter(gate, 1)).toBe(false);
  });

  it('opens in exactly one frame, the first it draws', () => {
    const gate = new FirstLoadGate(createViewWork());
    const openings: boolean[] = [];
    for (let frame = 0; frame < COMMIT_FRAMES_AFTER_SETTLE + 2; frame++) {
      gate.advance();
      openings.push(gate.isOpening);
    }

    expect(openings.filter(Boolean)).toHaveLength(1);
    expect(openings[COMMIT_FRAMES_AFTER_SETTLE - 1]).toBe(true);
  });

  it('never holds a view outside a loader, which has no work to wait on', () => {
    expect(new FirstLoadGate(null).isHeld).toBe(false);
  });
});

describe("a renderer's first load hold", () => {
  const renderer = () => ({}) as THREE.WebGLRenderer;

  it('draws every frame on a renderer with no gate', () => {
    expect(isFirstLoadHeld(renderer())).toBe(false);
  });

  it('holds the draws of a renderer whose gate holds', () => {
    const gl = renderer();
    holdDrawsWith(gl, new FirstLoadGate(createViewWork()));

    expect(isFirstLoadHeld(gl)).toBe(true);
  });

  it('draws again once its gate is released', () => {
    const gl = renderer();
    holdDrawsWith(gl, new FirstLoadGate(createViewWork()))();

    expect(isFirstLoadHeld(gl)).toBe(false);
  });
});
