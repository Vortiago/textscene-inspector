/** Small values a template reads as sizes, counts, indices and colours, so its loops end and reads land. */
const floatAt = (index) => ((index * 7) % 16) / 16 + 1 / 16;
const intAt = (index) => (index % 8) + 1;
const boolAt = (index) => index % 2;

const LANE_BYTES = 4;

const hexOf = (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex');

/** Writes every lane `type` places from `offset` into `view`, counting lanes in `counter`. */
function fill(view, type, offset, counter) {
  if (offset >= view.byteLength) return;
  if (type.kind === 'struct') {
    for (const member of type.members) fill(view, member.type, offset + member.offset, counter);
    return;
  }
  if (type.kind === 'array') {
    const length = type.length ?? Math.floor((view.byteLength - offset) / type.stride);
    for (let element = 0; element < length; element++)
      fill(view, type.element, offset + element * type.stride, counter);
    return;
  }
  const columns = type.kind === 'matrix' ? type.columns : 1;
  const rows = type.kind === 'matrix' ? type.rows : type.lanes;
  const stride = type.kind === 'matrix' ? type.columnStride : 0;
  const scalar = type.kind === 'matrix' ? 'float' : type.scalar;
  for (let column = 0; column < columns; column++)
    for (let row = 0; row < rows; row++) {
      const at = offset + column * stride + row * LANE_BYTES;
      if (at + LANE_BYTES > view.byteLength) return;
      const index = counter.lanes++;
      if (scalar === 'float') view.setFloat32(at, floatAt(index), true);
      else if (scalar === 'bool') view.setUint32(at, boolAt(index), true);
      else view.setUint32(at, intAt(index), true);
    }
}

/** `byteLength` bytes of a buffer or a push constant block, each lane a small value of its type. */
export function filledLayout(layout, byteLength) {
  const bytes = new Uint8Array(byteLength);
  fill(new DataView(bytes.buffer), layout, 0, { lanes: 0 });
  return hexOf(bytes);
}

/** A format's channel bits and encoding, from Godot's `DataFormat` name: `R16G16_SFLOAT`. */
export function channelsOf(format) {
  const match = /^DATA_FORMAT_((?:[RGBA]\d+)+)_([A-Z]+)$/.exec(format);
  if (!match) return undefined;
  const bits = Array.from(match[1].matchAll(/\d+/g), ([count]) => Number(count));
  return { bits: bits[0], count: bits.length, encoding: match[2] };
}

/** One texel's channels of every texel, each a small value of the format's encoding. */
export function filledImage(format, texels) {
  const channels = channelsOf(format);
  if (!channels || channels.bits === 8 || !channels.bits) {
    const size = channels ? channels.count : LANE_BYTES;
    return hexOf(Uint8Array.from({ length: texels * size }, (_, index) => (index * 37 + 11) & 255));
  }
  const length = texels * channels.count;
  const isFloat = channels.encoding === 'SFLOAT' || channels.encoding === 'UFLOAT';
  const isNormal = channels.encoding.endsWith('NORM');
  const value = (index) => (isFloat ? floatAt(index) : isNormal ? (index * 4099) & 0x7fff : intAt(index));
  const Array16 = isFloat ? Float16Array : Uint16Array;
  const Array32 = isFloat ? Float32Array : Uint32Array;
  const ArrayOf = channels.bits === 16 ? Array16 : Array32;
  return hexOf(ArrayOf.from({ length }, (_, index) => value(index)));
}

const allLanes = (type) =>
  type.kind === 'struct'
    ? type.members.flatMap((member) => allLanes(member.type))
    : type.kind === 'array'
      ? allLanes(type.element)
      : [type.kind === 'matrix' ? 'float' : type.scalar];

/** Device maths: a float within 2^-11 or a few ULPs, a rounded channel within a step, an integer exact. */
const FLOATS = { ulps: 16, absolute: 2 ** -11 };

/** How a resource's bytes after the dispatch compare with Godot's. */
export function tolerance(resource, caseResource) {
  if (resource.layout)
    return allLanes(resource.layout).every((scalar) => scalar === 'float') ? FLOATS : 'exact';
  const channels = channelsOf(caseResource.format);
  if (!channels) return 'exact';
  if (channels.encoding.endsWith('NORM')) return { steps: 1, bytes: channels.bits === 16 ? 2 : 1 };
  if (channels.encoding.endsWith('FLOAT')) return channels.bits === 16 ? { steps: 1, bytes: 2 } : FLOATS;
  return 'exact';
}
