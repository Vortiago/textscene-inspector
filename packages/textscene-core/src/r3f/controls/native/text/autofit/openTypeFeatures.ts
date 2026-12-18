/**
 * The lookups HarfBuzz's default shaper runs for a script: its features before and after `rvrn`'s
 * pause, the default script it falls back on, and the `FeatureVariations` record that changes them.
 *
 * Portions ported from HarfBuzz ("Old MIT" licence).
 * Copyright (C) 2007-2026 by Behdad Esfahbod and the HarfBuzz contributors.
 * See THIRD-PARTY-NOTICES.md.
 */

import { perObject } from '@textscene/utils/perObject';
import {
  DEFAULT_FEATURES,
  featureSubstitutionAt,
  firstScriptByTag,
  type FeatureSubstitution,
  languageFeatures,
  type LayoutTable,
} from './openTypeLayout';

/** HarfBuzz's feature of the default shaper before `rvrn`'s pause (`hb-ot-shape.cc:329-376`). */
export const FIRST_STAGE_FEATURES = ['rvrn'] as const;

/** The scripts of the auto-hinter that HarfBuzz sets right to left (`hb_script_get_horizontal_direction`). */
const RIGHT_TO_LEFT_SCRIPT_TAGS: ReadonlySet<string> = new Set([
  'adlm',
  'arab',
  'avst',
  'cprt',
  'hebr',
  'nko ',
  'rohg',
]);

/** The features after `rvrn`'s pause for text of `scriptTags`, with `feature` on. */
export function shapingFeatures(scriptTags: readonly string[], feature: string | null): string[] {
  const isRightToLeft = scriptTags.some((tag) => RIGHT_TO_LEFT_SCRIPT_TAGS.has(tag));
  const directionFeatures = isRightToLeft ? ['rtla', 'rtlm'] : ['ltra', 'ltrm'];
  return [...directionFeatures, ...DEFAULT_FEATURES, ...(feature ? [feature] : [])];
}

/** The default script HarfBuzz falls back on, then the two it tries after it (`hb_ot_layout_table_select_script`). */
const FALLBACK_SCRIPT_TAGS = ['DFLT', 'dflt', 'latn'] as const;

/** The `FeatureVariations` record that holds at the default instance, found once for a table. */
export const defaultSubstitution = perObject((table: LayoutTable) => featureSubstitutionAt(table, []));

/** The lookups of feature `index`: those of `substitution`, the `FeatureVariations` record that holds, or its own. */
export function featureLookupsAt(
  table: LayoutTable,
  index: number,
  substitution: FeatureSubstitution | undefined
): readonly number[] {
  return substitution?.substitutions.get(index) ?? table.features[index]?.lookups ?? [];
}

/** The first script of `scriptTags` the table has, else the first of the default scripts, or undefined. */
export function findScript(
  table: LayoutTable,
  scriptTags: readonly string[]
): LayoutTable['scripts'][number] | undefined {
  const firstOfTag = firstScriptByTag(table);
  for (const tag of [...scriptTags, ...FALLBACK_SCRIPT_TAGS]) {
    const found = firstOfTag.get(tag);
    if (found) return found;
  }
  return undefined;
}

/** The lookups of `features` under the first script of `scriptTags` the table has, in its default language. */
export function featureLookups(
  table: LayoutTable,
  scriptTags: readonly string[],
  features: readonly string[],
  substitution: FeatureSubstitution | undefined
): number[] {
  const language = findScript(table, scriptTags)?.defaultLanguage;
  if (!language) return [];
  const indices = languageFeatures(table, language, features);
  const lookups = new Set(indices.flatMap((index) => featureLookupsAt(table, index, substitution)));
  return [...lookups].sort((a, b) => a - b);
}
