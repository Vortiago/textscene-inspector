import { describe, expect, it } from 'vitest';
import { LanguageDocument } from './document';
import { headingAttribute, propertyKeyRange } from './ranges';

describe('headingAttribute', () => {
  it('spans a quoted value inside its quotes', () => {
    const line = '[node name="Box" type="MeshInstance3D" parent="."]';

    expect(headingAttribute(line, 'type')).toEqual({
      span: { start: 23, end: 37 },
      value: 'MeshInstance3D',
    });
  });

  it('spans an old-style bare integer id', () => {
    const line = '[sub_resource type="SpatialMaterial" id=1]';

    expect(headingAttribute(line, 'id')).toEqual({ span: { start: 40, end: 41 }, value: '1' });
  });

  it('gives nothing for a heading that lacks the key', () => {
    expect(headingAttribute('[node name="Box"]', 'type')).toBeUndefined();
  });

  it("skips a key spelled inside another attribute's quoted value", () => {
    const line = '[node name="Box type=Mesh" type="MeshInstanc3D"]';

    expect(headingAttribute(line, 'type')?.value).toBe('MeshInstanc3D');
  });

  it('gives nothing for a string whose closing quote is missing', () => {
    expect(headingAttribute('[node name="Box" type="Mesh]', 'type')).toBeUndefined();
  });
});

describe('quoted property ranges', () => {
  it('spans the full quoted key', () => {
    const line = '[node name="Quad"] "blend_shapes/eye=up 2" = 0.5';
    const property = new LanguageDocument(line).sections[0]!.properties[0]!;
    const { start, end } = propertyKeyRange(property);
    expect(line.slice(start.character, end.character)).toBe('"blend_shapes/eye=up 2"');
    expect(property.key).toBe('blend_shapes/eye=up 2');
  });
});
