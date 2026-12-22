import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** State that one draw sets, which a render or a compile inside the draw must not see. */
export interface DrawScope {
  /** Puts the state of the draw in progress away. A render that starts between two draws calls it too. */
  leaveDraw(): void;
  /** Gives the draw its state back after the render or the compile, which can have thrown. */
  returnToDraw(): void;
  /** Runs once every scope has its state back, for what reads the state of another one. */
  resumeDraw?(): void;
}

/** The scopes of each renderer. An entry goes with its renderer. */
const scopesOf = perObject((renderer: THREE.WebGLRenderer) => {
  const scopes: DrawScope[] = [];
  const { render, compile } = renderer;
  renderer.render = (scene, camera) => outsideDraw(scopes, () => render.call(renderer, scene, camera));
  // A compile updates the nodes of each program it builds, as a draw does.
  renderer.compile = (scene, camera, targetScene) =>
    outsideDraw(scopes, () => compile.call(renderer, scene, camera, targetScene));
  return scopes;
});

/** Runs `run` with the state of the draw in progress put away. */
function outsideDraw<Result>(scopes: readonly DrawScope[], run: () => Result): Result {
  for (let index = 0; index < scopes.length; index++) scopes[index]!.leaveDraw();
  try {
    return run();
  } finally {
    for (let index = scopes.length - 1; index >= 0; index--) scopes[index]!.returnToDraw();
    for (let index = 0; index < scopes.length; index++) scopes[index]!.resumeDraw?.();
  }
}

/**
 * Keeps the state of `scope` from each render and compile inside a draw. A second call changes nothing.
 *
 * @canonical Keep a draw's state from a render inside it
 */
export function scopeToDraw(renderer: THREE.WebGLRenderer, scope: DrawScope): void {
  const scopes = scopesOf(renderer);
  if (!scopes.includes(scope)) scopes.push(scope);
}
