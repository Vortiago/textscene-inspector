import { createHash } from 'node:crypto';

function maskStorage({ width, height }, { ClusterElement, CLUSTER_Z_SLICES: slices }) {
  const { OMNI_LIGHT, SPOT_LIGHT, DECAL, REFLECTION_PROBE } = ClusterElement;
  const types = [OMNI_LIGHT, SPOT_LIGHT, DECAL, REFLECTION_PROBE];
  return { types, slices, scratch: new Uint32Array(width * height * slices * types.length) };
}

// scene_forward_clustered.glsl:1166-1180
function clippedMask(bits, range) {
  const first = range & 0xffff;
  const end = range >>> 16;
  if (end > 32) throw new Error('Expected at most 32 rows per sparse cluster list');
  return end ? bits & (0xffffffff << first) & (0xffffffff >>> (32 - end)) : 0;
}

/** One light mask for the timed draw and the allocation replay, in either layout. */
export function centreOmniMask(cluster, { CLUSTER_Z_SLICES: slices }, slice) {
  const { width, height, words, maxElementsDiv32 } = cluster;
  const tile = Math.floor(height / 2) * width + Math.floor(width / 2);
  // Omni lights use the first channel or the first list.
  if (maxElementsDiv32 === 0) return words[(tile * slices + slice) * 4];
  const base = tile * (maxElementsDiv32 + slices);
  return clippedMask(words[base], words[base + maxElementsDiv32 + slice]) >>> 0;
}

// Read the texture a draw consumes, including a stale tile even if the builder has since corrected it.
function masksOf({ cluster, texture, firstRow }, { scratch, slices, types }) {
  const { width, height, maxElementsDiv32, typeSize } = cluster;
  const { data, width: texels } = texture.image;
  const start = firstRow * texels * 4;
  if (maxElementsDiv32 === 0) return data.subarray(start, start + scratch.length);
  for (const [channel, type] of types.entries()) {
    let out = channel;
    for (let tile = 0; tile < width * height; tile++) {
      const base = start + type * typeSize + tile * (maxElementsDiv32 + slices);
      const bits = data[base];
      for (let z = 0; z < slices; z++, out += types.length) {
        scratch[out] = clippedMask(bits, data[base + maxElementsDiv32 + z]);
      }
    }
  }
  return scratch;
}

/** @canonical Measure cluster storage and hash the lists read by every measured light draw */
export function observeCluster(frame, elements) {
  let last = frame.cluster.words.buffer;
  const initialVersion = frame.texture.version;
  let replacedClusterBytes = 0;
  let activeClusterBytes = 0;
  const tiles = createHash('sha256');
  const masks = elements && maskStorage(frame.cluster, elements);
  return {
    sample() {
      const { words } = frame.cluster;
      if (words.buffer !== last) replacedClusterBytes += words.buffer.byteLength;
      last = words.buffer;
      activeClusterBytes = Math.max(activeClusterBytes, words.byteLength);
      tiles.update(masks ? masksOf(frame, masks) : words);
    },
    summary() {
      const { texture } = frame;
      return {
        replacedClusterBytes,
        activeClusterBytes,
        heldFrameRowsBytes: texture.image.data.byteLength,
        frameRowWrites: texture.version - initialVersion,
        ...(masks
          ? { clusterMasksSha256: tiles.digest('hex') }
          : {
              clusterSha256: tiles.digest('hex'),
              finalRowsSha256: createHash('sha256').update(texture.image.data).digest('hex'),
            }),
      };
    },
  };
}
