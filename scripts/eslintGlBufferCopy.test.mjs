import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const CORE_SOURCE = 'packages/textscene-core/src/shaders/uniforms/blockArena.ts';
const SHADER_PACKAGE_SOURCE = 'apps/textscene-three-godot-shaders/src/index.ts';

const COPY = 'gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, 16);';

describe('the WebGL buffer copy guard', () => {
  it('refuses a copy between buffers, which an Adreno driver loses while a draw reads the source', async () => {
    expect(await reportedOn(COPY, CORE_SOURCE)).toEqual(['no-restricted-syntax']);
  });

  it('refuses the copy in the shader package too', async () => {
    expect(await reportedOn(COPY, SHADER_PACKAGE_SOURCE)).toEqual(['no-restricted-syntax']);
  });

  it('accepts an upload of the words from the CPU', async () => {
    expect(await reportedOn('gl.bufferSubData(gl.UNIFORM_BUFFER, 0, words, 0, 4);', CORE_SOURCE)).toEqual([]);
  });
});
