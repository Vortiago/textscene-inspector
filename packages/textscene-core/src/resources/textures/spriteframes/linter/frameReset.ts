import { armDiagnostic } from '../../../../linter/ruleArms.js';
import type { Diagnostic, RuleArm } from '../../../../linter/types.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';
import type { RawNode, TscnInternalResource } from '../../../../parser/types.js';
import { spriteFramesWhenApplied } from '../spriteFramesWhenApplied.js';
import { spriteInFile } from './spriteInFile.js';

/** Each playhead property, the field that holds it, and the properties whose setters reset it. */
const PLAYHEAD = [
  { key: 'frame', field: 'frame', resetBy: ['sprite_frames', 'animation'] },
  { key: 'frame_progress', field: 'progress', resetBy: ['sprite_frames', 'animation', 'frame'] },
] as const;

function isAboveReset(
  lastLines: ReadonlyMap<string, number>,
  key: string,
  resetBy: readonly string[]
): boolean {
  const at = lastLines.get(key);
  return at !== undefined && resetBy.some((name) => (lastLines.get(name) ?? -1) > at);
}

/** @canonical The errors of a `frame` or `frame_progress` line that a later line of an animated sprite resets */
export function resetFrameReport(
  node: RawNode,
  resources: readonly TscnInternalResource[],
  arm: RuleArm
): Diagnostic[] {
  const { rawProperties } = node;
  const writes = propertyWrites(rawProperties);
  const lastLines = new Map(writes.map(([property], line) => [property, line]));
  const early = PLAYHEAD.filter(({ key, resetBy }) => isAboveReset(lastLines, key, resetBy)).filter(
    // Godot drops a frame above the first SpriteFrames, and `droppedFrameReport` reports that.
    ({ key }) => key !== 'frame' || spriteFramesWhenApplied(rawProperties, key) !== undefined
  );
  if (early.length === 0) return [];

  const loaded = spriteInFile(writes, resources);
  if (!loaded) return [];

  return early.flatMap(({ key, field, resetBy }) => {
    const text = rawProperties[key]!;
    const writtenLast = spriteInFile([...writes, [key, text]], resources);
    if (!writtenLast || Object.is(writtenLast[field], loaded[field])) return [];
    const setters = resetBy.map((name) => `'${name}'`).join(' and ');
    return [
      armDiagnostic(
        arm,
        node,
        `Property '${key}' is set to ${text} above a line that resets it, so the node loads with ${key} ${loaded[field]}. Write it below ${setters}.`
      ),
    ];
  });
}
