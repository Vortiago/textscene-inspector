/**
 * The compute cases Godot records and our compute dispatch replays: each case names its files, the
 * resources it binds, the dispatches it runs and how each output compares. A case is plain JSON.
 */

const STORAGE_BUFFER = 'storage buffer';

/** A writable buffer of `byteCount` zero bytes at `set` and `binding`. */
export const zeroBuffer = (set, binding, byteCount) => ({
  set,
  binding,
  type: STORAGE_BUFFER,
  bytes: '00'.repeat(byteCount),
});

/** The little-endian bytes of 32-bit `words`, as hex. */
export function wordsHex(words) {
  const bytes = new Uint8Array(new Uint32Array(words).buffer);
  return Buffer.from(bytes).toString('hex');
}

/** The little-endian bytes of 32-bit floats, as hex. */
export function floatsHex(floats) {
  return Buffer.from(new Uint8Array(new Float32Array(floats).buffer)).toString('hex');
}

const WORD_BYTES = 4;

/** The issue's ordered workload: lanes swap through shared memory after a barrier. */
const orderedLanes = ({ lanes = 'lanes', step = '3u + 1u' } = {}) => `#[compute]
#version 450
layout(local_size_x = 8, local_size_y = 1, local_size_z = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
shared uint ${lanes}[8];
void main() {
  uint lane = gl_LocalInvocationID.x;
  uint id = gl_GlobalInvocationID.x;
  ${lanes}[lane] = id * ${step};
  barrier();
  result.values[id] = id * 257u + ${lanes}[7u - lane];
}
`;

/** Invocation order decides which invocation takes each ticket, so the words compare as a multiset. */
const ticket = ({ counter = 'next_ticket', step = '3u + 1u', consumesTicket = true } = {}) => `#[compute]
#version 450
layout(local_size_x = 8, local_size_y = 1, local_size_z = 1) in;
layout(set = 0, binding = 0, std430) buffer Ticket { uint ${counter}; } counter;
layout(set = 0, binding = 1, std430) buffer Results { uint values[]; } result;
shared uint lanes[8];
void main() {
  uint lane = gl_LocalInvocationID.x;
  uint id = gl_GlobalInvocationID.x;
  lanes[lane] = id * ${step};
  barrier();
  ${consumesTicket ? `uint slot = atomicAdd(counter.${counter}, 1u);` : `atomicAdd(counter.${counter}, 1u);\n  uint slot = id;`}
  result.values[slot] = id * 65536u + lanes[7u - lane];
}
`;

function orderedCase(name, groups, source) {
  return {
    name,
    files: { 'shader.glsl': source },
    shader: 'shader.glsl',
    resources: [zeroBuffer(0, 0, groups * 8 * WORD_BYTES)],
    dispatches: [{ groups: [groups, 1, 1] }],
  };
}

function ticketCase(name, groups, source, compare) {
  return {
    name,
    files: { 'shader.glsl': source },
    shader: 'shader.glsl',
    resources: [zeroBuffer(0, 0, WORD_BYTES), zeroBuffer(0, 1, groups * 8 * WORD_BYTES)],
    dispatches: [{ groups: [groups, 1, 1] }],
    compare,
  };
}

/** A 2D workgroup that writes each texel of an r32ui image from its coordinates. */
const IMAGE_SOURCE = `#[compute]
#version 450
layout(local_size_x = 4, local_size_y = 2, local_size_z = 1) in;
layout(set = 0, binding = 0, r32ui) uniform restrict writeonly uimage2D target;
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(target, texel, uvec4(uint(texel.x) * 1000u + uint(texel.y) * 7u + gl_LocalInvocationIndex));
}
`;

const SHADER = 'shader.glsl';

/** Each case's text after one edit of the ticket shader. */
const editedTicket = (edit) => ({ files: { [SHADER]: edit(ticket()) }, shader: SHADER, resources: [] });

export const COMPUTE_CASES = [
  ...[16, 1024, 16384].map((groups) =>
    orderedCase(`ordered lanes, ${groups} groups`, groups, orderedLanes())
  ),
  orderedCase('ordered lanes, renamed, 5u + 9u', 16, orderedLanes({ lanes: 'swapped', step: '5u + 9u' })),
  ...[1, 5, 257].map((groups) =>
    ticketCase(`ticket, ${groups} groups`, groups, ticket(), { '0:1': 'multiset' })
  ),
  ticketCase('ticket, renamed, 5u + 9u', 5, ticket({ counter: 'issued', step: '5u + 9u' }), {
    '0:1': 'multiset',
  }),
  ...[1, 5, 257].map((groups) =>
    ticketCase(`ticket control, ${groups} groups`, groups, ticket({ consumesTicket: false }))
  ),
  {
    name: 'storage image, 4x2 groups',
    files: { [SHADER]: IMAGE_SOURCE },
    shader: SHADER,
    resources: [
      {
        set: 0,
        binding: 0,
        type: 'image',
        format: 'DATA_FORMAT_R32_UINT',
        width: 12,
        height: 6,
        bytes: '00'.repeat(12 * 6 * WORD_BYTES),
      },
    ],
    dispatches: [{ groups: [3, 3, 1] }],
  },
  { name: 'stage appears twice', ...editedTicket((text) => `${text}#[compute]\n`) },
  { name: 'missing =', ...editedTicket((text) => text.replace('uint lane =', 'uint lane')) },
  {
    name: 'missing include',
    ...editedTicket((text) => text.replace('#version 450\n', '#version 450\n#include "absent.glsli"\n')),
  },
  {
    name: 'include',
    files: {
      [SHADER]: orderedLanes()
        .replace('#version 450\n', '#version 450\n#include "lanes.glsli"\n')
        .replace('shared uint lanes[8];\n', ''),
      'lanes.glsli': 'shared uint lanes[8];\n',
    },
    shader: SHADER,
    resources: [zeroBuffer(0, 0, 16 * 8 * WORD_BYTES)],
    dispatches: [{ groups: [16, 1, 1] }],
  },
  {
    name: 'versions',
    files: {
      [SHADER]: `#[versions]\nplain = "";\nshifted = "#define SHIFTED";\n${orderedLanes().replace('id * 257u', '(id + SHIFT) * 257u').replace('#version 450\n', '#version 450\nVERSION_DEFINES\n#ifdef SHIFTED\n#define SHIFT 100u\n#else\n#define SHIFT 0u\n#endif\n')}`,
    },
    shader: SHADER,
    version: 'shifted',
    resources: [zeroBuffer(0, 0, 8 * WORD_BYTES)],
    dispatches: [{ groups: [1, 1, 1] }],
  },
  {
    name: 'raw stage',
    raw: orderedLanes().replace('#[compute]\n', ''),
    resources: [zeroBuffer(0, 0, 8 * WORD_BYTES)],
    dispatches: [{ groups: [1, 1, 1] }],
  },
  {
    name: 'raw stage with a file marker',
    raw: orderedLanes(),
    resources: [],
    dispatches: [],
  },
];
