import { VISIBLE_ON_SCREEN_NOTIFIER_2D_DEFAULT_RECT } from '../../../godot/scene/visibleOnScreen';
import type { ParsedHeading } from '../../../parser/utils';
import { boolOr, rect2Or } from '../../../parser/valueParsers';
import { parseNode2D } from '../../base/node2d/parser';
import type { VisibleOnScreenNotifier2DProperties } from './types';

/** @canonical Parse a VisibleOnScreenNotifier2D or a VisibleOnScreenEnabler2D */
export function parseVisibleOnScreenNotifier2D(
  heading: ParsedHeading,
  properties: Record<string, string>
): VisibleOnScreenNotifier2DProperties {
  return {
    ...parseNode2D(heading, properties),
    rect: rect2Or(properties.rect, VISIBLE_ON_SCREEN_NOTIFIER_2D_DEFAULT_RECT, 'rect'),
    show_rect: boolOr(properties.show_rect, true, 'show_rect'),
  };
}
