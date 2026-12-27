import type { TemplateEdit } from './templateEdit.js';

// FrameRows stores four words per texel. Both layouts use the same buffer and sampler.
const BUFFER = 'ClusterBuffer {\n\tuint data[];\n}\ncluster_buffer;';
const READ_WORD = 'uint cluster_word(uint i) { return cluster_buffer.data[i >> 2u][i & 3u]; }';
const WORDS = { godot: BUFFER, edited: BUFFER.replace('uint data', 'uvec4 data') + ' ' + READ_WORD };
const COLOUR_MASKS = 'sc_cluster_masks';
const RANGE = 'cluster_get_item_range(cluster_';
const CLIP = 'mask &= cluster_get_range_clip_mask(i, item_min, item_max);';

/** Read one mask per list while leaving the bit walk and the handling of each element to Godot. */
function listMask(list: string, channel: string, packed: string): TemplateEdit {
  const offset = 'cluster_' + list + '_offset + i';
  const read = 'cluster_buffer.data[' + offset + ']';
  return {
    godot: read,
    edited: '(' + packed + ' ? cluster_masks.' + channel + ' : cluster_word(' + offset + '))',
  };
}

/** Fog and colour share the same tile offset, z slice and bit walk. */
function lightMasks(view: string, packed: string): TemplateEdit[] {
  const slice = view + '.z_far) * 32.0, 0.0, 31.0));';
  return [
    {
      godot: slice,
      edited:
        slice +
        ' uvec4 cluster_masks = ' +
        packed +
        ' ? cluster_buffer.data[cluster_offset + cluster_z] : uvec4(0u);',
    },
    { godot: 'cluster_buffer.data[p_offset]', edited: 'cluster_word(p_offset)' },
    {
      godot: RANGE,
      edited: 'if (' + packed + ') { item_from = 0u; item_to = 1u; } else ' + RANGE,
    },
    listMask('omni', 'x', packed),
    listMask('spot', 'y', packed),
    { godot: CLIP, edited: 'if (!' + packed + ') ' + CLIP },
  ];
}

export const CLUSTER_EDITS: Readonly<Record<string, readonly TemplateEdit[]>> = {
  // The density dispatch uses one program for both layouts. Only masks have no list words per tile.
  'environment/volumetric_fog_process.glsl': [
    WORDS,
    ...lightMasks('params', '(params.max_cluster_element_count_div_32 == 0u)'),
  ],
  'forward_clustered/scene_forward_clustered_inc.glsl': [WORDS],
  'forward_clustered/scene_forward_clustered.glsl': [
    ...lightMasks('scene_data', COLOUR_MASKS),
    listMask('decal', 'z', COLOUR_MASKS),
    listMask('reflection', 'w', COLOUR_MASKS),
    // The 4.7 area loop always uses full lists.
    {
      godot: 'cluster_buffer.data[cluster_area_offset + i]',
      edited: 'cluster_word(cluster_area_offset + i)',
    },
  ],
};
