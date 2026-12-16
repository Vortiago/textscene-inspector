import { describe, expect, it } from 'vitest';
import { reportedOn as reportedOnFile } from './eslintGuardHarness.mjs';

const CORE_SOURCE = 'packages/textscene-core/src/shaders/pipeline/passUniformGroups.ts';
const E2E_SCRIPT = 'scripts/e2e/contextRestoreScenario.mjs';

const reportedOn = (code) => reportedOnFile(code, CORE_SOURCE);

describe('the raw WebGL delete guard', () => {
  it('refuses a raw delete of a buffer, which a restored context refuses for a lost one', async () => {
    expect(await reportedOn('gl.deleteBuffer(buffer);')).toEqual(['no-restricted-syntax']);
  });

  it('refuses a raw delete of a framebuffer, a texture or a query', async () => {
    const code = ['gl.deleteFramebuffer(f);', 'gl.deleteTexture(t);', 'this.gl.deleteQuery(q);'].join('\n');
    expect(await reportedOn(code)).toEqual(Array(3).fill('no-restricted-syntax'));
  });

  it('accepts a deletion made through deletionOf', async () => {
    expect(
      await reportedOn("group.addEventListener('dispose', deletionOf(gl, 'deleteBuffer', buffer));")
    ).toEqual([]);
  });

  it('leaves a script alone, which draws nothing of its own', async () => {
    expect(await reportedOnFile('gl.deleteBuffer(buffer);', E2E_SCRIPT)).toEqual([]);
  });
});
