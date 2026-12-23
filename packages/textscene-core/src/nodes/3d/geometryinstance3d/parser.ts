/**
 * GeometryInstance3D parser: the VisualInstance3D fields plus the instance state, which every
 * GeometryInstance3D leaf parser starts from. An unreadable value keeps Godot's default.
 */

import type { ParsedHeading } from '../../../parser/utils';
import {
  parseNonEmptyAabb,
  parseOptionalFloat,
  parseOptionalInt,
  parseOptionalBool,
} from '../../../parser/valueParsers';
import type { VisibilityRange } from '../../../godot/rendering/visibilityRange';
import { heldResource } from '../../../godot/scene/resourceLiteral';
import { instanceShaderParameters } from '../../../godot/scene/instanceShaderParameters';
import { geometryInstanceProperty } from '../../../godot/scene/geometryInstanceProperty';
import { parseVisualInstance3D } from '../visualinstance3d/parser';
import { GiMode } from '../../../godot/scene/geometryInstance';
import type { InstanceSorting } from '../../../godot/rendering/sortDepth';
import { GEOMETRY_INSTANCE_DEFAULTS, type GeometryInstance3DProperties } from './types';

export function parseGeometryInstance3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): GeometryInstance3DProperties {
  return {
    ...parseVisualInstance3D(heading, properties),
    transparency: parseOptionalFloat(properties.transparency) ?? GEOMETRY_INSTANCE_DEFAULTS.transparency,
    castShadow: parseOptionalInt(properties.cast_shadow) ?? GEOMETRY_INSTANCE_DEFAULTS.castShadow,
    visibilityRange: parseVisibilityRange(properties),
    customAabb: parseNonEmptyAabb(properties.custom_aabb, 'custom_aabb'),
    // Negative margins are refused by set_extra_cull_margin (visual_instance_3d.cpp:376).
    extraCullMargin: Math.max(
      0,
      parseOptionalFloat(properties.extra_cull_margin) ?? GEOMETRY_INSTANCE_DEFAULTS.extraCullMargin
    ),
    lodBias: parseLodBias(properties.lod_bias),
    ignoresOcclusionCulling: parseOptionalBool(properties.ignore_occlusion_culling) ?? false,
    materialOverride: heldResource(properties.material_override),
    materialOverlay: heldResource(properties.material_overlay),
    instanceShaderParameters: instanceShaderParameters(properties, geometryInstanceProperty),
    // `set_gi_mode` sets the flag for the three modes only (`visual_instance_3d.cpp:472-489`).
    usesDynamicGi: parseOptionalInt(properties.gi_mode) === GiMode.DYNAMIC,
    sorting: parseSorting(properties),
  };
}

/** The shared default where the node sets neither, so most instances hold one object. */
function parseSorting(properties: Record<string, string>): InstanceSorting {
  const fallback = GEOMETRY_INSTANCE_DEFAULTS.sorting;
  const offset = properties.sorting_offset;
  const usesAabbCenter = properties.sorting_use_aabb_center;
  if (offset === undefined && usesAabbCenter === undefined) return fallback;
  return {
    offset: parseOptionalFloat(offset) ?? fallback.offset,
    usesAabbCenter: parseOptionalBool(usesAabbCenter) ?? fallback.usesAabbCenter,
  };
}

/** `set_lod_bias` refuses a negative bias (visual_instance_3d.cpp:387). */
function parseLodBias(value: string | undefined): number {
  const bias = parseOptionalFloat(value);
  return bias === undefined || bias < 0 ? GEOMETRY_INSTANCE_DEFAULTS.lodBias : bias;
}

function parseVisibilityRange(properties: Record<string, string>): VisibilityRange {
  const fallback = GEOMETRY_INSTANCE_DEFAULTS.visibilityRange;
  return {
    begin: parseOptionalFloat(properties.visibility_range_begin) ?? fallback.begin,
    beginMargin: parseOptionalFloat(properties.visibility_range_begin_margin) ?? fallback.beginMargin,
    end: parseOptionalFloat(properties.visibility_range_end) ?? fallback.end,
    endMargin: parseOptionalFloat(properties.visibility_range_end_margin) ?? fallback.endMargin,
    // `set_visibility_range_fade_mode` stores any value (`visual_instance_3d.cpp:285-289`).
    fadeMode: (parseOptionalInt(properties.visibility_range_fade_mode) ??
      fallback.fadeMode) as VisibilityRange['fadeMode'],
  };
}
