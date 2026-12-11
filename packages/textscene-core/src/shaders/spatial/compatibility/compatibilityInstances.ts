import { floatBitsToUint, int, packHalf2x16, uvec4, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { MultiMeshFormat } from '../../../godot/scene/multiMesh.js';
import type { ArrayValue } from '../../language/emitValue.js';
import type { TemplateBuffers } from '../../template/templateBuffers.js';
import type { Vec4 } from '../../tslTypes.js';

/** The MultiMesh rows each draw binds, as the Forward+ template names them. */
export const INSTANCE_ROWS = 'transforms';

const INSTANCE_ROW_MEMBERS = [{ name: 'data', type: 'vec4', isRuntimeSized: true }] as const;

/** `mode_color_instancing` and `mode_depth_instancing` add it to their variants (`scene.glsl:5-7`). */
export const INSTANCING_DEFINES = '\n#define USE_INSTANCING\n';

/** The colour and custom data of a buffer that holds neither (`mesh_storage.cpp:2336-2341`). */
const NO_COLOUR = vec4(1) as unknown as Vec4;
const NO_CUSTOM = vec4(0) as unknown as Vec4;

/** `scene.glsl:159-163` read from the draw's MultiMesh rows, not vertex buffers, as Forward+ binds them. */
export function instancedInputs<V>(
  buffers: TemplateBuffers,
  inputs: ReadonlyMap<string, V>,
  format: MultiMeshFormat
): Map<string, V> {
  const rows = buffers.added(INSTANCE_ROWS, INSTANCE_ROW_MEMBERS, 'std430').members.get('data') as ArrayValue;
  const transformRows = format.is2D ? 2 : 3;
  const stride = transformRows + Number(format.usesColors) + Number(format.usesCustomData);
  const first = int(inputs.get('gl_InstanceID') as never).mul(stride);
  const row = (offset: number) => rows.element(first.add(offset) as unknown as Node) as unknown as Vec4;
  // A 2D buffer leaves the third row's attribute off, so it reads GL's default (`mesh_storage.cpp:2324`).
  const thirdRow = format.is2D ? (vec4(0, 0, 0, 1) as unknown as Vec4) : row(2);
  const instanced = new Map(inputs);
  instanced.set('instance_xform0', row(0) as never);
  instanced.set('instance_xform1', row(1) as never);
  instanced.set('instance_xform2', thirdRow as never);
  instanced.set('instance_color_custom_data', colourCustomWords(format, row, transformRows) as never);
  return instanced;
}

/** Colour into xy and custom data into zw as half floats (`mesh_storage.cpp:2059-2070`). */
function colourCustomWords(format: MultiMeshFormat, row: (offset: number) => Vec4, firstRow: number): Node {
  const { usesColors, usesCustomData } = format;
  if (!usesColors && !usesCustomData)
    return uvec4(...halves(NO_COLOUR), ...halves(NO_CUSTOM)) as unknown as Node;
  if (usesColors && usesCustomData)
    return uvec4(...halves(row(firstRow)), ...halves(row(firstRow + 1))) as unknown as Node;
  // The absent half keeps the two floats the row held there (`mesh_storage.cpp:2033-2048`).
  const held = row(firstRow);
  if (usesColors) return uvec4(...halves(held), floatBits(held.z), floatBits(held.w)) as unknown as Node;
  return uvec4(floatBits(held.x), floatBits(held.y), ...halves(held)) as unknown as Node;
}

function halves(lanes: Vec4): [never, never] {
  return [packHalf2x16(lanes.xy as never) as never, packHalf2x16(lanes.zw as never) as never];
}

const floatBits = (lane: unknown) => floatBitsToUint(lane as never) as never;
