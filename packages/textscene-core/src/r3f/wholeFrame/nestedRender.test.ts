import * as THREE from 'three';
import { NodeFrame, type Node } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDepthPrepass } from '../../shaders/pipeline/depthPrepass';
import { cameraLookingAt } from '../testing/threePasses';
import type { GlDraw } from './glDraws.testkit';
import {
  cameraOnScene,
  EVERY_SURFACE,
  mountWholeFrame,
  SURFACE_NODES,
  WHOLE_FRAME_TIMEOUT,
  type WholeFrame,
} from './wholeFrame.testkit';

/** Gives `owner` the method `wrap` makes of its own, until the call of what it returns. */
function wrapMethod<Owner, Name extends keyof Owner>(
  owner: Owner,
  name: Name,
  wrap: (method: Owner[Name]) => Owner[Name]
): () => void {
  const method = owner[name];
  owner[name] = wrap(method);
  return () => void (owner[name] = method);
}

/** The material three's shadow pass draws with, which a caster of Godot's leaves for its own. */
const isShadowPassMaterial = (material: THREE.Material): boolean =>
  'isMeshDepthMaterial' in material || 'isMeshDistanceMaterial' in material;

/** Runs `note` after each before-hook of `canvas`, where an app's own hook would render. */
function noteEachHook({ scene, renderer }: WholeFrame, note: () => void): () => void {
  const restores: (() => void)[] = [];
  // The pose comes next (r187 `WebGLRenderer.js:2171-2173`). A wrapped hook would lose what is kept by hook.
  scene.traverse(({ modelViewMatrix }) =>
    restores.push(
      wrapMethod(modelViewMatrix, 'multiplyMatrices', (pose) => (...factors) => {
        note();
        return pose.apply(modelViewMatrix, factors);
      })
    )
  );
  // three's own shadow pass poses before its hook. A hook's own draw is no place an app renders at.
  restores.push(
    wrapMethod(renderer, 'renderBufferDirect', (draw) => (...drawn) => {
      if (isShadowPassMaterial(drawn[3])) note();
      draw.apply(renderer, drawn);
    })
  );
  return () => restores.forEach((restore) => restore());
}

/** Runs `note` in each draw's node update, which also runs inside the draw when its program changes. */
function noteEachNodeUpdate(_canvas: WholeFrame, note: () => void): () => void {
  let noted = Number.NaN;
  return wrapMethod(
    NodeFrame.prototype,
    'updateNode',
    (update) =>
      function (this: NodeFrame, node) {
        if (this.renderId !== noted) note();
        noted = this.renderId;
        update.call(this, node);
      }
  );
}

const DRAW_HOOKS = ['onBeforeRender', 'onAfterRender', 'onBeforeShadow', 'onAfterShadow'] as const;

/** Runs `note` before one node of each draw, which most draws have updated others before, and none twice. */
function notingBeforeANode(noted: WeakSet<Node>) {
  return (_canvas: WholeFrame, note: () => boolean): (() => void) => {
    let notedDraw = Number.NaN;
    return wrapMethod(
      NodeFrame.prototype,
      'updateNode',
      (update) =>
        function (this: NodeFrame, node) {
          if (this.renderId !== notedDraw && !noted.has(node) && note()) {
            noted.add(node);
            notedDraw = this.renderId;
          }
          update.call(this, node);
        }
    );
  };
}

/** An unlit scene with a prepass of its own, whose meshes share the geometry and materials of `nodes`. */
function unlitCopyOf(scene: THREE.Scene, nodes: ReadonlySet<string>): THREE.Scene {
  const copy = new THREE.Scene();
  const { first, last } = createDepthPrepass();
  copy.add(first, last);
  scene.traverse((object) => {
    const { isMesh, geometry, material } = object as THREE.Mesh;
    if (!isMesh || !nodes.has(object.name)) return;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = object.name;
    for (const hook of DRAW_HOOKS) mesh[hook] = object[hook] as never;
    object.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    copy.add(mesh);
  });
  return copy;
}

/** A frame's own draws, and those of each render inside it. */
interface NestedFrame {
  readonly outer: readonly GlDraw[];
  readonly inner: readonly (readonly GlDraw[])[];
}

/** Draws one scene alone, or with a copy of its surfaces rendered inside its draws. */
class NestingFrames {
  readonly #camera = cameraOnScene();
  /** A camera of its own, so that a value the two scenes share differs between them. */
  readonly #copyCamera = cameraLookingAt({ x: 1, y: 0, z: 10 });
  readonly #copy: THREE.Scene;

  constructor(private readonly canvas: WholeFrame) {
    this.#copy = unlitCopyOf(canvas.scene, SURFACE_NODES);
  }

  /** The draws of a frame that builds no program and draws no kept shadow map again. */
  settled(): GlDraw[] {
    for (let frame = 0; frame < 3; frame++) this.plain();
    return this.plain();
  }

  plain(): GlDraw[] {
    return this.#draws(this.canvas.scene, this.#camera);
  }

  /** The draws of the copy in one render, inside a draw or alone. */
  copy(): GlDraw[] {
    return this.#draws(this.#copy, this.#copyCamera);
  }

  /** A frame with the copy rendered at each point where `noteEach` calls back, and not inside itself. */
  around(noteEach: (canvas: WholeFrame, note: () => boolean) => () => void): NestedFrame {
    const inner: GlDraw[][] = [];
    let isInside = false;
    const restore = noteEach(this.canvas, () => {
      if (isInside) return false;
      isInside = true;
      inner.push(this.copy());
      isInside = false;
      return true;
    });
    try {
      return { outer: this.plain(), inner };
    } finally {
      restore();
    }
  }

  #draws(scene: THREE.Scene, camera: THREE.Camera): GlDraw[] {
    const { recorder, renderer } = this.canvas;
    return recorder.drawsOf(() => renderer.render(scene, camera));
  }
}

/** The first draw of `found` that is not `expected`'s, as the two hold it, or null for the same draws. */
function firstChange(expected: readonly GlDraw[], found: readonly GlDraw[]) {
  const isChanged = (_: unknown, at: number) => JSON.stringify(expected[at]) !== JSON.stringify(found[at]);
  const at = (expected.length > found.length ? expected : found).findIndex(isChanged);
  return at < 0 ? null : { at, expected: expected[at], found: found[at] };
}

/** The indices `draws` read, each instance counted: the same whether equal surfaces share a draw or not. */
function elementsOf(draws: readonly GlDraw[]): number {
  return draws.reduce((sum, { call: [name, , count, , , instances = 1] }) => {
    if (!String(name).startsWith('drawElements')) throw new Error(`expected an indexed draw, got ${name}`);
    return sum + Number(count) * Number(instances);
  }, 0);
}

/** What a render inside a draw takes from the pass around it, or binds for one program. */
const STATE_OF_PLACE = new Set(['bindFramebuffer', 'bindVertexArray', 'scissor', 'useProgram', 'viewport']);

/** Each state that `draws` read their indices in, whether equal surfaces share a draw or not. */
function statesOf(draws: readonly GlDraw[]): string {
  const states = draws.map(({ state }) =>
    JSON.stringify(Object.entries(state).filter(([name]) => !STATE_OF_PLACE.has(name)))
  );
  return JSON.stringify([...new Set(states.sort())]);
}

/** What `draws` take from the frame under way: their LODs, and in their blocks its sky and its effects. */
const valuesOf = (draws: readonly GlDraw[]): string =>
  JSON.stringify([elementsOf(draws), ...draws.map(({ blocks }) => blocks)]);

let frames: NestingFrames;

beforeAll(async () => {
  frames = new NestingFrames(await mountWholeFrame(EVERY_SURFACE));
}, WHOLE_FRAME_TIMEOUT);

describe('a render inside a draw', () => {
  // three keeps one shadow pass under way (`WebGLShadowMap.js:36-41`), so the scene inside casts no shadow.
  it(
    'leaves every draw as it is around a render after its before-hook',
    () => {
      const plain = frames.settled();

      const { outer, inner } = frames.around(noteEachHook);

      expect(inner.length).toBeGreaterThan(plain.length);
      expect(firstChange(plain, outer)).toBeNull();
      expect(firstChange(plain, frames.settled())).toBeNull();
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'leaves every draw as it is around and inside a render in its node update',
    () => {
      const plain = frames.settled();

      const { outer, inner } = frames.around(noteEachNodeUpdate);

      expect(inner.length).toBeGreaterThan(SURFACE_NODES.size);
      expect(firstChange(plain, outer)).toBeNull();
      expect(new Set([...inner, frames.copy()].map(statesOf)).size).toBe(1);
      // A block of the scene holds the size of the target, which a caster draws in the atlas.
      const viewportOf = ([draw]: readonly GlDraw[]) => String(draw!.state.viewport);
      const looks = new Set(inner.map((draws) => `${viewportOf(draws)}: ${valuesOf(draws)}`));
      expect(looks.size).toBe(new Set(inner.map(viewportOf)).size);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'leaves every draw as it is around a render between two of its nodes',
    () => {
      const plain = frames.settled();
      const noteEach = notingBeforeANode(new WeakSet());

      let renders = 0;
      for (let frame = frames.around(noteEach); frame.inner.length > 0; frame = frames.around(noteEach)) {
        expect(firstChange(plain, frame.outer)).toBeNull();
        renders += frame.inner.length;
      }
      expect(renders).toBeGreaterThan(SURFACE_NODES.size);
    },
    WHOLE_FRAME_TIMEOUT
  );
});
