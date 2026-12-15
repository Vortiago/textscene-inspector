import { SHADER, zeroBuffer } from './caseResources.mjs';

/** The layout identifiers glslang reads in any stage, one made up, and two in other case. */
const IDENTIFIERS = [
  'align',
  'binding',
  'bindless_image',
  'bindless_sampler',
  'bound_image',
  'bound_sampler',
  'buffer_reference',
  'buffer_reference_align',
  'component',
  'constant_id',
  'derivative_group_linearnv',
  'derivative_group_quadsnv',
  'early_and_late_fragment_tests_amd',
  'early_fragment_tests',
  'full_quads',
  'hitobjectshaderrecordnv',
  'index',
  'input_attachment_index',
  'invocations',
  'local_size_x',
  'local_size_x_id',
  'local_size_y',
  'local_size_y_id',
  'local_size_z',
  'local_size_z_id',
  'location',
  'max_primitives',
  'max_vertices',
  'non_coherent_color_attachment_readext',
  'num_views',
  'offset',
  'origin_upper_left',
  'override_coverage',
  'passthrough',
  'pixel_center_integer',
  'point_mode',
  'post_depth_coverage',
  'primitive_culling',
  'push_constant',
  'quad_derivatives',
  'secondary_view_offset',
  'set',
  'shaderrecordext',
  'shaderrecordnv',
  'stream',
  'vertices',
  'viewport_relative',
  'xfb_buffer',
  'xfb_offset',
  'xfb_stride',
  'row_major',
  'column_major',
  'packed',
  'shared',
  'std140',
  'std430',
  'scalar',
  'STD430',
  'Row_Major',
  'made_up',
];

const dataBlock = (layout) => `layout(set = 0, binding = 0, std430${layout}) buffer Data { float a; } data;`;

const identifierCase = (name, head) => ({
  name,
  files: { [SHADER]: `#[compute]\n#version 450\n${head}\nvoid main() { data.a = 1.0; }\n` },
  shader: SHADER,
  resources: [zeroBuffer(0, 0, 16)],
  dispatches: [{ groups: [1, 1, 1] }],
});

const SIZE = 'layout(local_size_x = 1) in;';
const BUFFER = 'layout(set = 0, binding = 0, std430) buffer Data { float a; } data;';

/** Each identifier bare and with a value, on a block and on a default `in` layout. */
export const LAYOUT_IDENTIFIER_CASES = IDENTIFIERS.flatMap((id) => [
  identifierCase(`bare ${id}`, `${SIZE}\n${dataBlock(`, ${id}`)}`),
  identifierCase(`assigned ${id}`, `${SIZE}\n${dataBlock(`, ${id} = 1`)}`),
  identifierCase(`in ${id}`, `${SIZE}\nlayout(${id}) in;\n${BUFFER}`),
  identifierCase(`in assigned ${id}`, `${SIZE}\nlayout(${id} = 1) in;\n${BUFFER}`),
]);
