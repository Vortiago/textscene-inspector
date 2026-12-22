import { describe, expect, it } from 'vitest';
import { referenceAddress } from './scopedReference';
import { referenceIn } from './scopedReference.testkit';

const SHADER_FILE = { type: 'Shader', path: 'res://skies/tint.gdshader', id: '1_sky' } as never;

describe('referenceAddress', () => {
  it("gives an ExtResource's path", () => {
    expect(referenceAddress(referenceIn('ExtResource("1_sky")', [SHADER_FILE], []))).toBe(
      'res://skies/tint.gdshader'
    );
  });

  it('gives a sub resource of another file as path::id', () => {
    const reference = { ...referenceIn('SubResource("code")', [], []), origin: 'res://holder.tres' };
    expect(referenceAddress(reference)).toBe('res://holder.tres::code');
  });

  it('uses the declaring scene even when the resource moves between tables', () => {
    const resource = { id: 'code', type: 'Shader', data: {}, sourceFile: 'res://levels/scene.tscn' };
    const reference = referenceIn(
      'SubResource("code")',
      [],
      [{ ...resource, id: 'other', sourceFile: 'res://other.tscn' }, resource]
    );
    expect(referenceAddress(reference)).toBe('res://levels/scene.tscn::code');
  });

  it('uses the id of the declaring scene for a copy that holds another id', () => {
    const copy = {
      id: 'code (outer)',
      sourceId: 'code',
      type: 'Shader',
      data: {},
      sourceFile: 'res://scene.tscn',
    };
    expect(referenceAddress(referenceIn('SubResource("code (outer)")', [], [copy]))).toBe(
      'res://scene.tscn::code'
    );
  });

  it('uses the literal reference for an anonymous scene', () => {
    expect(referenceAddress(referenceIn('SubResource("code")', [], []))).toBe('SubResource("code")');
  });
});
