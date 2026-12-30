import { type ParsedHeading } from '../../../../parser/utils';
import { parseOptionalBool, parseOptionalInt } from '../../../../parser/valueParsers';
import { parseControl } from '../control/parser';
import type { TreeProperties } from './types';

export function parseTree(heading: ParsedHeading, properties: Record<string, string>): TreeProperties {
  return {
    ...parseControl(heading, properties),
    columns: parseOptionalInt(properties.columns),
    columnTitlesVisible: parseOptionalBool(properties.column_titles_visible),
    // tree.cpp:7010
    clipContents: parseOptionalBool(properties.clip_contents) ?? true,
  };
}
