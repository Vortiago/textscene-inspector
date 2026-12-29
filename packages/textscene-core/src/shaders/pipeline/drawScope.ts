import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** State that one draw sets, which a render or a compile inside the draw must not see. */
export interface DrawScope {
  /** Puts the state of the draw in progress away. A render that starts between two draws calls it too. */
  leaveDraw(): void;
  /** Gives the draw its state back after the render or the compile, which can have thrown. */
  returnToDraw(): void;
}

type Render = THREE.WebGLRenderer['render'];
type WrapRender = (render: Render) => Render;

/** A renderer's own render, and what it puts away first. */
interface ScopedRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly render: THREE.WebGLRenderer['render'];
  readonly scopes: readonly DrawScope[];
}

/** The scopes of each renderer. An entry goes with its renderer. */
const scopesOf = perObject((renderer: THREE.WebGLRenderer) => {
  const scopes: DrawScope[] = [];
  const { render, compile } = renderer;
  const scoped: ScopedRenderer = { renderer, render, scopes };
  const draw: Render = (scene, camera) => renderOutsideDraw(scoped, scene, camera);
  renderer.render = draw;
  // A compile updates the nodes of each program it builds, as a draw does.
  renderer.compile = (scene, camera, targetScene) => {
    const left = leaveDrawIn(scopes);
    try {
      return compile.call(renderer, scene, camera, targetScene);
    } finally {
      returnToDrawIn(scopes, left);
    }
  };
  return { scopes, draw, wrappers: new Set<{ wrap: WrapRender }>() };
});

/**
 * Renders with the state of the draw in progress put away.
 * @perFrame
 */
function renderOutsideDraw(
  { renderer, render, scopes }: ScopedRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera
): void {
  const left = leaveDrawIn(scopes);
  try {
    render.call(renderer, scene, camera);
  } finally {
    returnToDrawIn(scopes, left);
  }
}

/**
 * The count of scopes left: a render can install one more, which gets no return for a leave it never had.
 * @perFrame
 */
function leaveDrawIn(scopes: readonly DrawScope[]): number {
  for (let index = 0; index < scopes.length; index++) scopes[index]!.leaveDraw();
  return scopes.length;
}

/**
 * A host may throw while it reads a texture for one of the interrupted draws.
 * @canonical Restore the saved draw scopes in reverse order
 * @perFrame
 */
export function returnToDrawIn(scopes: readonly DrawScope[], left = scopes.length): void {
  let failed = false;
  let first: unknown;
  for (let index = left - 1; index >= 0; index--) {
    try {
      scopes[index]!.returnToDraw();
    } catch (error) {
      if (!failed) first = error;
      failed = true;
    }
  }
  if (failed) throw first;
}

/**
 * Keep the permanent draw scopes when a temporary wrapper goes, even if the first scope arrives later.
 * @canonical Wrap a renderer's render method temporarily
 */
export function wrapSceneRender(renderer: THREE.WebGLRenderer, wrap: WrapRender): () => void {
  const { draw, wrappers } = scopesOf(renderer);
  renderer.render = wrap(renderer.render);
  const hook = { wrap };
  wrappers.add(hook);
  return () => {
    if (!wrappers.delete(hook)) return;
    let render = draw;
    for (const active of wrappers) render = active.wrap(render);
    renderer.render = render;
  };
}

/**
 * Keeps the state of `scope` from each render and compile inside a draw. A second call changes nothing.
 *
 * @canonical Keep a draw's state from a render inside it
 */
export function scopeToDraw(renderer: THREE.WebGLRenderer, scope: DrawScope): void {
  const { scopes } = scopesOf(renderer);
  if (!scopes.includes(scope)) scopes.push(scope);
}
