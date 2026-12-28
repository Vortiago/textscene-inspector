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

  it('allows the scope owner to install the renderer hook', async () => {
    const owner = `${core}/shaders/pipeline/drawScope.ts`;
    expect(await reportedOn('renderer.render = next;', owner)).toEqual([]);
  });

  it('allows draws, the shadow map and the scoped wrapper', async () => {
    const code = 'gl.render(scene, camera); shadowMap.render = draw; wrapSceneRender(gl, time);';
    expect(await reportedOn(code, timer)).toEqual([]);
  });
});
