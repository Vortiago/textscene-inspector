import { storedColor } from '../../../godot/math/real';
import { ROOT_MOTION_VIEW_DEFAULTS } from '../../../godot/scene/rootMotionView';
import type { ParsedHeading } from '../../../parser/utils';
import { realOr } from '../../../parser/valueParsers';
import { colorOr } from '../../../utils/colorParser';
import { parseVisualInstance3D } from '../visualinstance3d/parser';
import type { RootMotionViewProperties } from './types';

export function parseRootMotionView(
  heading: ParsedHeading,
  properties: Record<string, string>
): RootMotionViewProperties {
  const { radius, cell_size, color } = ROOT_MOTION_VIEW_DEFAULTS;
  return {
    ...parseVisualInstance3D(heading, properties),
    radius: realOr(properties.radius, radius, 'radius'),
    cell_size: realOr(properties.cell_size, cell_size, 'cell_size'),
    color: storedColor(colorOr(properties.color, color)),
  };
}
