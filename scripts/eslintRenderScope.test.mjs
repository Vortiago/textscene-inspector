import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const core = 'packages/textscene-core/src';
const timer = `${core}/r3f/frameProfile/sceneDrawStep.ts`;

describe('render scopes', () => {
  it.each([timer, `${core}/shaders/nodesHandler.ts`])(
    'refuses to replace the renderer in %s',
    async (file) => {
      const writes = 'renderer.render = draw; gl["render"] = next; state.gl.render = previous;';
      expect(await reportedOn(writes, file)).toEqual(Array(3).fill('no-restricted-syntax'));
    }
  );

  it.each(['state["gl"].render', 'state["webgl"]["render"]', 'view["renderer"].render'])(
    'rejects a direct assignment to %s',
    async (target) => {
      expect(await reportedOn(`${target} = previous;`, timer)).toEqual(['no-restricted-syntax']);
    }
  );

  it('allows a variable that selects the shadow map', async () => {
    const code = 'const gl = "shadowMap" as const; state[gl].render = draw;';
    expect(await reportedOn(code, timer)).toEqual([]);
  });

  it('allows the scope owner to install the renderer hook', async () => {
    const owner = `${core}/shaders/pipeline/drawScope.ts`;
    expect(await reportedOn('renderer.render = next;', owner)).toEqual([]);
  });

  it('allows draws, the shadow map and the scoped wrapper', async () => {
    const code = 'gl.render(scene, camera); shadowMap.render = draw; wrapSceneRender(gl, time);';
    expect(await reportedOn(code, timer)).toEqual([]);
  });
});

describe('shader pass flags', () => {
  const pass = `${core}/shaders/spatial/spatialPass.ts`;
  const scene = `${core}/shaders/pipeline/scenePass.ts`;

  it.each([
    'class PassList { rendering = false; }',
    'class PassList { public complete: boolean; }',
    'interface Block { packed: boolean }',
  ])('flags a one-word condition in mutable state: %s', async (code) => {
    expect(await reportedOn(code, scene)).toEqual(['no-restricted-syntax']);
  });

  it('requires conditions for local comparisons and membership tests', async () => {
    const code = [
      'const shared = scene.shareWithinPass === true;',
      'const changed = material.current !== link;',
      'const added = uniforms.has(name);',
    ].join('\n');
    expect(await reportedOn(code, pass)).toEqual(Array(3).fill('no-restricted-syntax'));
  });

  it('allows host records, private fields and keys selected by the caller', async () => {
    const code = [
      'const mesh = material as THREE.Material & { wireframe?: boolean };',
      'interface Sampler { readonly repeats: boolean; [key]: boolean }',
      'class Rows { private spot = false; #active = true; protected full = false; [binding] = false; }',
      'class Mesh { readonly visible = true; wireframe? = false; }',
      'const value = bindings[has](name); const first = inputs.get(key) || fallback;',
    ].join('\n');
    expect(await reportedOn(code, scene)).toEqual([]);
  });

  it('allows named conditions and the objects and counts that the flags guard', async () => {
    const code = [
      'class PassList { isRendering = false; public isComplete: boolean; }',
      'interface Block { isPacked: boolean }',
      'const isShared = scene.shareWithinPass === true; const hasSecondSun = uniforms.has(name);',
      'const shared = blocks.get(key); const added = rows.length - start;',
      'const first = hasSecondSun ? rows[1] : rows[0];',
    ].join('\n');
    expect(await reportedOn(code, pass)).toEqual([]);
  });
});
