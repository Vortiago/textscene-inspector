import { describe, expect, it } from 'vitest';
import { ComputeRefusal } from './computeRefusal.js';

const POSITION = { file: 'res://shader.glsl', line: 4, column: 9 };

describe('ComputeRefusal', () => {
  it('is an error that places its reason in the file, line and column', () => {
    const refusal = new ComputeRefusal('compile error', "'x' : undeclared identifier", POSITION);
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal.name).toBe('ComputeRefusal');
    expect(refusal.message).toBe("res://shader.glsl:4:9: 'x' : undeclared identifier");
  });

  it('keeps the kind, reason and position apart from the message', () => {
    const refusal = new ComputeRefusal('unsupported', 'no such thing', POSITION);
    expect([refusal.kind, refusal.reason, refusal.position]).toEqual([
      'unsupported',
      'no such thing',
      POSITION,
    ]);
  });

  it('keeps the stage line when given one', () => {
    expect(new ComputeRefusal('compile error', 'r', POSITION, 12).stageLine).toBe(12);
  });

  it('has no stage line when given none', () => {
    expect(new ComputeRefusal('file error', 'r', POSITION).stageLine).toBeUndefined();
  });
});
