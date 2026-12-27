import type { TemplateEdit } from './templateEdit.js';

// FrameRows stores four words per texel. Both layouts use the same buffer and sampler.
const BUFFER = 'ClusterBuffer {\n\tuint data[];\n}\ncluster_buffer;';
const READ_WORD = 'uint cluster_word(uint i) { return cluster_buffer.data[i >> 2u][i & 3u]; }';
const Z_SLICE = 'scene_data.z_far) * 32.0, 0.0, 31.0));';
const RANGE = 'cluster_get_item_range(cluster_';
const CLIP = 'mask &= cluster_get_range_clip_mask(i, item_min, item_max);';

/** Read one mask per list while leaving the bit walk and the handling of each element to Godot. */
function listMask(list: string, channel: string): TemplateEdit {
  const offset = 'cluster_' + list + '_offset + i';
  const read = 'cluster_buffer.data[' + offset + ']';
  return {
    godot: read,
    edited: '(sc_cluster_masks ? cluster_masks.' + channel + ' : cluster_word(' + offset + '))',
  };
}

/** The area loop is present in the template after the 4.7 edits. Only the full layout can draw it. */
export const CLUSTER_EDITS: Readonly<Record<string, readonly TemplateEdit[]>> = {
  'forward_clustered/scene_forward_clustered_inc.glsl': [
    { godot: BUFFER, edited: BUFFER.replace('uint data', 'uvec4 data') + ' ' + READ_WORD },
  ],
  'forward_clustered/scene_forward_clustered.glsl': [
    {
      godot: Z_SLICE,
      edited:
        Z_SLICE +
        ' uvec4 cluster_masks = sc_cluster_masks ? cluster_buffer.data[cluster_offset + cluster_z] : uvec4(0u);',
    },
    { godot: 'cluster_buffer.data[p_offset]', edited: 'cluster_word(p_offset)' },
    {
      godot: RANGE,
      edited: 'if (sc_cluster_masks) { item_from = 0u; item_to = 1u; } else ' + RANGE,
    },
    listMask('omni', 'x'),
    listMask('spot', 'y'),
    listMask('decal', 'z'),
    listMask('reflection', 'w'),
    {
      godot: 'cluster_buffer.data[cluster_area_offset + i]',
      edited: 'cluster_word(cluster_area_offset + i)',
    },
    { godot: CLIP, edited: 'if (!sc_cluster_masks) ' + CLIP },
  ],
};
