import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createDepthPrepass } from '../../shaders/pipeline/depthPrepass';
import type { GlDraw } from './glDraws.testkit';
import {
  cameraOnScene,
  EVERY_SURFACE,
  mountWholeFrame,
  SURFACE_NODES,
  WHOLE_FRAME_TIMEOUT,
  type WholeFrame,
} from './wholeFrame.testkit';

/** Frames of one scene and one camera, each with or without a second render inside one of its draws. */
class NestingFrames {
  readonly #canvas: WholeFrame;
  readonly #camera = cameraOnScene();

  constructor(canvas: WholeFrame) {
    this.#canvas = canvas;
    // Each program and each light's map settles over the first frames.
    for (let frame = 0; frame < 3; frame++) this.plain();
  }

  plain(): GlDraw[] {
    return this.#draws(this.#canvas.scene);
  }

  /** How many draws run a before-hook, those it skips included. */
  countHooks(): number {
    let hooks = 0;
    this.#afterEachHook(() => void hooks++);
    return hooks;
  }

  /** The frame's own draws, with `nested` rendered after the before-hook of the draw at `at`. */
  around(at: number, nested: THREE.Scene): GlDraw[] {
    let hooks = 0;
    let isNested = false;
    return this.#afterEachHook(() => {
      if (isNested || hooks++ !== at) return;
      isNested = true;
      this.#draws(nested);
      isNested = false;
    });
  }

  #draws(scene: THREE.Scene): GlDraw[] {
    const { recorder, renderer } = this.#canvas;
    return recorder.drawsOf(() => renderer.render(scene, this.#camera));
  }

  /** A plain frame which runs `note` after each before-hook, where an app's own hook would render. */
  #afterEachHook(note: () => void): GlDraw[] {
    const { renderer, scene } = this.#canvas;
    const restores: (() => void)[] = [];
    scene.traverse((object) => {
      const hook = object.onBeforeRender;
      object.onBeforeRender = function (...drawn) {
        hook.apply(this, drawn);
        note();
      };
      restores.push(() => (object.onBeforeRender = hook));
    });
    // A caster's hook carries its bounds, so its draw stands in for it: three's own passes no scene.
    const draw = renderer.renderBufferDirect;
    renderer.renderBufferDirect = (...drawn) => {
      if (drawn[1] === null) note();
      draw.apply(renderer, drawn);
    };
    restores.push(() => (renderer.renderBufferDirect = draw));
    try {
      return this.plain();
    } finally {
      for (const restore of restores) restore();
    }
  }
}

const DRAW_HOOKS = ['onBeforeRender', 'onAfterRender', 'onBeforeShadow', 'onAfterShadow'] as const;

/** An unlit scene with a prepass of its own, whose meshes share the geometry and materials of `nodes`. */
function unlitCopyOf(scene: THREE.Scene, nodes: ReadonlySet<string>): THREE.Scene {
  const copy = new THREE.Scene();
  const { first, last } = createDepthPrepass();
  copy.add(first, last);
  scene.traverse((object) => {
    const { isMesh, geometry, material } = object as THREE.Mesh;
    if (!isMesh || !nodes.has(object.name)) return;
    const mesh = new THREE.Mesh(geometry, material);
    for (const hook of DRAW_HOOKS) mesh[hook] = object[hook] as never;
    object.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    copy.add(mesh);
  });
  return copy;
}

/** The first draw of `found` that is not `expected`'s, as the two hold it, or null for the same draws. */
function firstChange(expected: readonly GlDraw[], found: readonly GlDraw[]) {
  const isChanged = (_: unknown, at: number) => JSON.stringify(expected[at]) !== JSON.stringify(found[at]);
  const at = (expected.length > found.length ? expected : found).findIndex(isChanged);
  return at < 0 ? null : { at, expected: expected[at], found: found[at] };
}

// three keeps one shadow pass under way (`WebGLShadowMap.js:36-41`), so the scene inside casts no shadow.
it(
  'leaves every draw as it is around a render of the same surfaces in another scene',
  async () => {
    const canvas = await mountWholeFrame(EVERY_SURFACE);
    const nested = unlitCopyOf(canvas.scene, SURFACE_NODES);
    const frames = new NestingFrames(canvas);
    const plain = frames.plain();

    const changes = Array.from({ length: frames.countHooks() }, (_, inside) => {
      const change = firstChange(plain, frames.around(inside, nested));
      // A render with other lights has the next frame draw each kept shadow map again.
      frames.plain();
      return change && { inside, ...change };
    });

    expect(changes.filter(Boolean)).toEqual([]);
    expect(firstChange(plain, frames.plain())).toBeNull();
  },
  WHOLE_FRAME_TIMEOUT
);
