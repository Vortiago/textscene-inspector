import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { switchSharingDeclaration } from './switchScope.js';

function programOf(body: string) {
  const text = `#version 450\nlayout(local_size_x = 8) in;\nvoid main() {\nint k = int(gl_LocalInvocationID.x);\n${body}\n}\n`;
  const { program, refusal } = compileComputeStage({ path: 'switch.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('switchSharingDeclaration', () => {
  it('gives nothing for a program with no switch', () => {
    expect(switchSharingDeclaration(programOf('float x = 1.0;'))).toBeUndefined();
  });

  it('gives nothing for a switch whose labels declare nothing', () => {
    const body = 'switch (k) {\ncase 0: k = 1; break;\ndefault: k = 2;\n}';
    expect(switchSharingDeclaration(programOf(body))).toBeUndefined();
  });

  it('gives nothing for a declaration in the last label, which no later label reads', () => {
    const body = 'switch (k) {\ncase 0: k = 1; break;\ndefault: float s = 1.0; k = int(s);\n}';
    expect(switchSharingDeclaration(programOf(body))).toBeUndefined();
  });

  it('names a switch whose first label declares a variable a later label may read', () => {
    const body =
      'switch (k) {\ncase 0: float s = 1.0; k = int(s);\ncase 1: s = 2.0; break;\ndefault: break;\n}';
    expect(switchSharingDeclaration(programOf(body))).toMatchObject({
      flow: 'FLOW_OP_SWITCH',
      position: { line: 5 },
    });
  });

  it('names a switch nested in a loop', () => {
    const body = `for (int i = 0; i < 2; i++) {
switch (k) {
case 0: int t = 1; k = t;
default: break;
}
}`;
    expect(switchSharingDeclaration(programOf(body))).toBeDefined();
  });

  it('names the first of two such switches', () => {
    const one = 'switch (k) {\ncase 0: int t = 1; k = t;\ndefault: break;\n}\n';
    expect(switchSharingDeclaration(programOf(one + one))?.position.line).toBe(5);
  });
});
