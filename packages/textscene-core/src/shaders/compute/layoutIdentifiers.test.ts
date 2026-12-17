import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../template/parseTemplate.js';
import { preprocess } from '../template/preprocess.js';
import { compileComputeStage } from './compileCompute.js';
import { checkLayoutIdentifiers } from './layoutIdentifiers.js';

const UNRECOGNISED = 'unrecognized layout identifier, or qualifier requires assignment (e.g., binding = 4)';
const NO_VALUE = 'there is no such layout identifier for this stage taking an assigned value';

/** The refusal of `declaration` placed after a standalone local size, or nothing when it compiles. */
function refusalOf(declaration: string): { kind: string; message: string } | undefined {
  const text = `#version 450
layout(local_size_x = 1) in;
${declaration}
void main() {}
`;
  return compileComputeStage({ path: 'shader.glsl', text }).refusal;
}

const block = (layout: string) => `layout(${layout}) buffer Data { float a; } data;`;
const standalone = (layout: string) => `layout(${layout}) in;`;

describe('a layout identifier with no value', () => {
  it.each([
    ['binding', block(`set = 0, binding = 0, std430, binding`)],
    ['local_size_x', standalone('local_size_x')],
    ['location', standalone('location')],
    ['made_up', block('made_up')],
  ])('refuses %s as one that needs a value', (name, declaration) => {
    expect(refusalOf(declaration)?.message).toBe(`'${name}' : ${UNRECOGNISED}`);
  });

  it.each(['packed', 'shared'])('refuses %s as a layout that SPIR-V removes', (name) => {
    expect(refusalOf(block(name))?.message).toBe(`'${name}' : not allowed when generating SPIR-V`);
  });

  it('refuses shared with a value as the same, since the grammar reads the keyword alone', () => {
    expect(refusalOf(block('shared = 1'))?.message).toBe("'shared' : not allowed when generating SPIR-V");
  });

  it.each([
    ['scalar', 'scalar block layout', 'GL_EXT_scalar_block_layout'],
    ['buffer_reference', 'buffer_reference', 'GL_EXT_buffer_reference'],
    ['bound_image', 'bound_image', 'GL_ARB_bindless_texture'],
    ['derivative_group_quadsnv', 'compute shader derivatives', 'GL_NV_compute_shader_derivatives'],
    ['primitive_culling', 'primitive culling', 'GL_EXT_ray_flags_primitive_culling'],
  ])('refuses %s for the extension it needs', (name, feature, extension) => {
    expect(refusalOf(block(name))?.message).toBe(
      `'${feature}' : required extension not requested: ${extension}`
    );
  });

  it.each(['std140', 'std430', 'row_major', 'column_major'])('accepts %s on a block', (name) => {
    expect(refusalOf(block(`set = 0, binding = 0, ${name}`))).toBeUndefined();
  });

  it('reads a name in any case, as glslang lower-cases it', () => {
    expect(refusalOf(block('set = 0, binding = 0, STD430, Row_Major'))).toBeUndefined();
  });
});

describe('a layout identifier with a value', () => {
  it.each(['std430', 'row_major', 'packed', 'push_constant', 'made_up', 'index', 'invocations'])(
    'refuses %s as one that takes none',
    (name) => {
      expect(refusalOf(block(`${name} = 1`))?.message).toBe(`'${name}' : ${NO_VALUE}`);
    }
  );

  it.each(['xfb_buffer', 'xfb_offset', 'xfb_stride'])('refuses %s in a compute stage', (name) => {
    expect(refusalOf(block(`${name} = 1`))?.message).toBe(
      "'transform feedback qualifier' : not supported in this stage: compute"
    );
  });

  it('names the extensions that num_views needs', () => {
    expect(refusalOf(block('num_views = 1'))?.message).toBe(
      "'num_views' : required extension not requested: Possible extensions include:\nGL_OVR_multiview\nGL_OVR_multiview2"
    );
  });

  it('refuses a negative value', () => {
    expect(refusalOf(block('set = 0, binding = -1'))?.message).toBe("'layout-id value' : cannot be negative");
  });
});

describe('a layout on a default declaration', () => {
  it.each([
    ['binding = 1', "'binding' : requires uniform or buffer storage qualifier"],
    [
      'offset = 4',
      "'layout qualifier' : cannot use offset or align qualifiers in a default qualifier declaration (declaration with no type)",
    ],
    ['component = 1', "'component' : must specify 'location' to use 'component'"],
    ['location = 1', "'location qualifier on input' : not supported in this stage: compute"],
    ['constant_id = 1', "'constant_id' : cannot declare a default, can only be used on a scalar"],
    ['push_constant', "'push_constant' : can only be used with a uniform"],
    ['std430', "'layout' : matrix or packing qualifiers can only be used on a uniform or buffer"],
    ['row_major', "'layout' : matrix or packing qualifiers can only be used on a uniform or buffer"],
  ])('refuses %s on an input', (layout, message) => {
    expect(refusalOf(standalone(layout))?.message).toBe(message);
  });

  it.each(['input_attachment_index = 1', 'set = 1', 'local_size_y_id = 1'])(
    'accepts %s on an input',
    (layout) => {
      expect(refusalOf(standalone(layout))).toBeUndefined();
    }
  );

  it('refuses quad_derivatives as a pipeline Godot cannot create', () => {
    expect(refusalOf(standalone('quad_derivatives'))).toMatchObject({ kind: 'pipeline error' });
  });
});

describe('a layout on a block', () => {
  it.each([
    ['component = 1', "'component' : must specify 'location' to use 'component'"],
    ['location = 1', "'location' : cannot apply to uniform or buffer block"],
    ['constant_id = 1', "'constant_id' : can only be applied to 'const'-qualified scalar"],
    ['input_attachment_index = 1', "'input_attachment_index' : can only be used with a subpass"],
    ['local_size_x_id = 1', "'local_size id' : can only apply to a standalone qualifier"],
    ['local_size_x = 2', "'local_size' : can only apply to a standalone qualifier"],
    ['push_constant', "'push_constant' : can only be used with a uniform"],
    ['quad_derivatives', "'quad_derivatives' : can only apply to input layout"],
  ])('refuses %s', (layout, message) => {
    expect(refusalOf(block(`set = 0, binding = 0, std430, ${layout}`))?.message).toBe(message);
  });

  it('accepts a local size of 1, which glslang takes as the default', () => {
    expect(refusalOf(block('set = 0, binding = 0, std430, local_size_x = 1'))).toBeUndefined();
  });
});

describe('checkLayoutIdentifiers', () => {
  function declarationsOf(text: string) {
    const lines = `#version 450\n${text}`
      .split('\n')
      .map((line, index) => ({ text: line, file: 'layout.glsl', line: index + 1 }));
    return parseTemplateStage('compute', preprocess(lines)).declarations;
  }

  const checkAll = (text: string) => declarationsOf(text).forEach(checkLayoutIdentifiers);

  it('takes a block with a set, a binding and a packing', () => {
    expect(() => checkAll('layout(set = 0, binding = 1, std430) buffer B { float a; } b;')).not.toThrow();
  });

  it('takes a declaration that has no layout', () => {
    expect(() => checkAll('const float SCALE = 2.0;')).not.toThrow();
  });

  it('refuses a layout name glslang does not know, with the position of the declaration', () => {
    expect(() => checkAll('layout(made_up = 1) in;')).toThrow(
      expect.objectContaining({
        reason: "'made_up' : there is no such layout identifier for this stage taking an assigned value",
        position: expect.objectContaining({ file: 'layout.glsl', line: 2 }),
      })
    );
  });

  it('refuses a negative value', () => {
    expect(() => checkAll('layout(set = -1, binding = 0) buffer B { float a; } b;')).toThrow(
      "'layout-id value' : cannot be negative"
    );
  });

  it('refuses a binding on a push constant block', () => {
    expect(() => checkAll('layout(push_constant, binding = 0) uniform P { float a; } p;')).toThrow(
      "'binding' : cannot be used with push_constant"
    );
  });

  it('refuses a constant_id on anything but a const', () => {
    expect(() => checkAll('layout(constant_id = 0) uniform int N;')).toThrow(
      "'constant_id' : can only be applied to 'const'-qualified scalar"
    );
  });
});
