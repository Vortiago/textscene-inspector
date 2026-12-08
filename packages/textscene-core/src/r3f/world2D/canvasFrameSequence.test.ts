/**
 * One canvas frame runs Godot's order (`renderer_viewport.cpp:556`, `:642`, `:688`): every shadow
 * sampler, then the light pass, then the item draw.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aroundCanvasDraws, createCanvasFrameSteps, runCanvasFrame } from './canvasFrameSequence';
import { observeScenePose } from '../sceneRenderCamera';

const SCENE = new THREE.Scene();

describe('runCanvasFrame', () => {
  it('ends only the steps around the draw that began, when one fails to begin (error case)', () => {
    const calls: string[] = [];
    const removes = [
      aroundCanvasDraws({ before: () => calls.push('first begins'), after: () => calls.push('first ends') }),
      aroundCanvasDraws({
        before: () => {
          throw new Error('second fails');
        },
        after: () => calls.push('second ends'),
      }),
    ];

    expect(() => runCanvasFrame(createCanvasFrameSteps(), SCENE, () => calls.push('items'))).toThrow(
      'second fails'
    );
    removes.forEach((remove) => remove());

    expect(calls).toEqual(['first begins', 'first ends']);
  });

  it('samples every shadow input, then runs the light pass, then draws the items', () => {
    const calls: string[] = [];
    const steps = createCanvasFrameSteps();
    steps.shadowSamplers.add(() => calls.push('casters'));
    steps.shadowSamplers.add(() => calls.push('light pose'));
    steps.lightPass = () => calls.push('light pass');

    runCanvasFrame(steps, SCENE, () => calls.push('items'));

    expect(calls).toEqual(['casters', 'light pose', 'light pass', 'items']);
  });

  it("writes the translated items' records after the light pass and before the draw", () => {
    const calls: string[] = [];
    const steps = createCanvasFrameSteps();
    steps.lightPass = () => calls.push('light pass');
    steps.recordWriters.add(() => calls.push('records'));

    runCanvasFrame(steps, SCENE, () => calls.push('items'));

    expect(calls).toEqual(['light pass', 'records', 'items']);
  });

  it('skips the light pass on a canvas with none', () => {
    const calls: string[] = [];
    const steps = createCanvasFrameSteps();
    steps.shadowSamplers.add(() => calls.push('casters'));

    runCanvasFrame(steps, SCENE, () => calls.push('items'));

    expect(calls).toEqual(['casters', 'items']);
  });

  it("writes the translated items' records with the scene's pose written, as a Skeleton2D poses its bones", () => {
    const calls: string[] = [];
    const steps = createCanvasFrameSteps();
    const scene = new THREE.Scene();
    const stop = observeScenePose(scene, {
      write: () => calls.push('pose'),
      restore: () => calls.push('rest'),
    });
    steps.recordWriters.add(() => calls.push('records'));

    runCanvasFrame(steps, scene, () => calls.push('items'));
    stop();

    expect(calls).toEqual(['pose', 'records', 'rest', 'items']);
  });

  it('refreshes the world matrices of the scene once before its steps read them', () => {
    const scene = new THREE.Scene();
    const parent = new THREE.Object3D();
    const item = new THREE.Object3D();
    scene.add(parent);
    parent.add(item);
    parent.position.set(3, 4, 0);
    const read: number[][] = [];
    const steps = createCanvasFrameSteps();
    steps.shadowSamplers.add(() =>
      read.push(new THREE.Vector3().setFromMatrixPosition(item.matrixWorld).toArray())
    );

    runCanvasFrame(steps, scene, () => {});

    expect(read).toEqual([[3, 4, 0]]);
  });

  it('draws the items on the world matrices its steps read, with no second walk of the scene', () => {
    const scene = new THREE.Scene();
    let walks = 0;
    const walk = scene.updateMatrixWorld.bind(scene);
    scene.updateMatrixWorld = (force) => (walks++, walk(force));

    runCanvasFrame(createCanvasFrameSteps(), scene, () => renderWalk(scene));

    expect([walks, scene.matrixWorldAutoUpdate]).toEqual([1, true]);
  });

  it('draws the items at rest after the record writes held a pose (edge case)', () => {
    const scene = new THREE.Scene();
    const bone = new THREE.Object3D();
    const tip = new THREE.Object3D();
    scene.add(bone);
    bone.add(tip);
    const stop = observeScenePose(scene, {
      write: () => ((bone.position.x = 5), bone.updateMatrixWorld(true)),
      restore: () => (bone.position.x = 0),
    });
    const steps = createCanvasFrameSteps();
    steps.recordWriters.add(() => {});
    let drawnX = Number.NaN;

    runCanvasFrame(steps, scene, () => {
      renderWalk(scene);
      drawnX = tip.matrixWorld.elements[12]!;
    });
    stop();

    expect(drawnX).toBe(0);
  });
});

/** The walk three's render runs first (r187 `WebGLRenderer.js:1667`). */
function renderWalk(scene: THREE.Scene): void {
  if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
}
