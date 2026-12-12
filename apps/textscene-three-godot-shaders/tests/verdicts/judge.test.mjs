import { describe, expect, it } from 'vitest';
import { judge, transpilerVerdict } from './judge.mjs';

const ACCEPTED = { accepted: true };
const REFUSED = { accepted: false, message: "Invalid arguments to operator '+': 'vec2, vec3'.", line: 1 };

describe('the judge of the transpiler against Godot', () => {
  it('calls a shader both accept transpiled', () => {
    expect(judge(ACCEPTED, transpilerVerdict('float f(float a) { return -a; }')).state).toBe('transpiled');
  });

  it("calls a shader refused with Godot's message and line refused as Godot refuses", () => {
    const verdict = transpilerVerdict('vec2 f(vec2 a, vec3 b) { return a + b; }');
    expect(judge(REFUSED, verdict).state).toBe('refused as Godot refuses');
  });

  it('names the open row and its owner for a shader not transpiled yet', () => {
    const openRow = {
      accepted: false,
      message: "'hint_screen_texture' is not transpiled yet (#1524)",
      owner: '#1524',
    };
    expect(judge(ACCEPTED, openRow)).toMatchObject({ state: 'not transpiled yet', owner: '#1524' });
  });

  it('fails a shader the transpiler accepts and Godot refuses', () => {
    expect(judge(REFUSED, transpilerVerdict('float f(float a) { return a; }')).state).toBe('mismatch');
  });

  it('fails a shader the transpiler refuses and Godot accepts', () => {
    const verdict = transpilerVerdict('vec2 f(vec2 a, vec3 b) { return a + b; }');
    expect(judge(ACCEPTED, verdict).state).toBe('mismatch');
  });

  it('fails a refusal on another line than Godot', () => {
    const verdict = transpilerVerdict('\nvec2 f(vec2 a, vec3 b) { return a + b; }');
    expect(judge(REFUSED, verdict).state).toBe('mismatch');
  });
});
