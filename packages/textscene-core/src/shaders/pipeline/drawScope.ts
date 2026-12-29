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

type SceneOperation<T> = (scene: THREE.Object3D, camera: THREE.Camera, target?: THREE.Scene | null) => T;

/** A render or compile can install more scopes. Restore only the scopes that saved their state. */
function outsideDraw<T>(scopes: readonly DrawScope[], run: SceneOperation<T>): SceneOperation<T> {
  /** @perFrame */
  return (scene, camera, target) => {
    let left = 0;
    let completed = false;
    try {
      for (; left < scopes.length; left++) scopes[left]!.leaveDraw();
      const result = run(scene, camera, target);
      completed = true;
      return result;
    } finally {
      returnToDrawIn(scopes, left, completed);
    }
  };
}

/** The scopes of each renderer. An entry goes with its renderer. */
const scopesOf = perObject((renderer: THREE.WebGLRenderer) => {
  const scopes: DrawScope[] = [];
  const { render, compile } = renderer;
  const draw = outsideDraw(scopes, (scene, camera) => render.call(renderer, scene, camera));
  renderer.render = draw;
  // A compile updates the nodes of each program it builds, as a draw does.
  renderer.compile = outsideDraw(scopes, (scene, camera, target) =>
    compile.call(renderer, scene, camera, target)
  );
  return { scopes, draw, wrappers: new Set<{ wrap: WrapRender }>() };
});

/**
 * A host may throw while it reads a texture for one of the interrupted draws.
 * @canonical Restore the saved draw scopes in reverse order
 * @perFrame
 */
export function returnToDrawIn(scopes: readonly DrawScope[], left = scopes.length, completed = true): void {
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
  // A failed render already has an error for the host.
  if (completed && failed) throw first;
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
