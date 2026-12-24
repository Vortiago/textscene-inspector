import type { BuiltSection, RawNode } from '../parser/types.js';
import type { SceneSeating } from '../parser/sceneTreeBuilder.js';
import type { SectionLines, StrictParseResult } from './types.js';
import { placementFacts } from './placementFacts.js';
import { strictObserver } from './strictObserver/strictObserver.js';
import { TscnParserCore, type ParseObserver } from '../parser/TscnParserCore.js';
import { createRawNode } from '../parser/rawNode.js';
import { observeOverrideWrites } from '../parser/overridePropertyWrites.js';

/**
 * Files each heading's lines under the tree's copy of its node as well, since a rule reaches a
 * node through the tree and the scan filed the lines under the heading's own node.
 */
function fileLinesUnderSeats(
  lines: Map<BuiltSection, SectionLines>,
  { seated }: SceneSeating<RawNode>
): void {
  for (const [heading, seat] of seated) {
    const headingLines = lines.get(heading);
    if (headingLines) lines.set(seat, headingLines);
  }
}

/** `strict`, which also keeps each write of a key that a section writes twice, for `propertyWrites`. */
function keepingWrites(strict: ParseObserver): ParseObserver {
  const kept = observeOverrideWrites(() => true);
  return {
    ...strict,
    onSectionStart: (...heading) => {
      kept.onSectionStart?.(...heading);
      strict.onSectionStart?.(...heading);
    },
    onProperty: (property) => {
      kept.onProperty?.(property);
      strict.onProperty?.(property);
    },
    onNodeProperties: kept.onNodeProperties,
    onSectionBuilt: (...section) => {
      kept.onSectionBuilt?.(...section);
      strict.onSectionBuilt?.(...section);
    },
  };
}

export class StrictTscnParser {
  private core = new TscnParserCore();

  /**
   * Strictly parse TSCN content
   * @param content - TSCN file content
   * @returns Parse result with errors or parsed scene
   */
  parse(content: string): StrictParseResult {
    const { observer, errors, lines, headingReads } = strictObserver();
    const { scene, origins, seating } = this.core.parse(content, createRawNode, keepingWrites(observer));

    // The scene comes back even when a property failed: a bad value does not invalidate the tree. Withholding it
    // would skip the rule phase, so one out-of-range property would silence every semantic rule in the file, and a
    // rule whose condition a validator rejects would never run.
    fileLinesUnderSeats(lines, seating);

    return {
      errors,
      scene: { ...scene, ...placementFacts(origins, seating), ...headingReads },
      lines,
    };
  }
}
