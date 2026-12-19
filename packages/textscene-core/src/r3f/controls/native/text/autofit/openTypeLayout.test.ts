/** The lookups `sfntGpos` reads from a `GPOS` built in bytes. */

import { describe, expect, it } from 'vitest';
import { ByteWriter } from '../sfntOutlines.testkit';
import { sfntFileOfTables, type SfntFile } from '../sfntTables';
import { GposType, LookupFlag, scriptWithTag, sfntGpos } from './openTypeLayout';

/** A `GPOS` with no script and no feature, and one lookup of `flag` that ends before its mark filtering set. */
function gposCutShortBeforeMarkFilteringSet(flag: number): SfntFile {
  const bytes = new ByteWriter()
    .u32(0x00010000)
    .u16(10)
    .u16(12)
    .u16(14)
    .u16(0)
    .u16(0)
    .u16(1)
    .u16(4)
    .u16(GposType.PAIR)
    .u16(flag)
    .u16(0);
  return sfntFileOfTables(new Map([['GPOS', new Uint8Array(bytes.toBytes())]]));
}

describe('sfntGpos', () => {
  // `Lookup::sanitize` (`hb-ot-layout-common.hh:1418-1431`) fails, and HarfBuzz empties that lookup alone.
  it('empties a lookup that ends before its mark filtering set', () => {
    const sfnt = gposCutShortBeforeMarkFilteringSet(LookupFlag.USE_MARK_FILTERING_SET);
    expect(sfntGpos(sfnt)?.lookups).toEqual([{ subtables: [], props: LookupFlag.USE_MARK_FILTERING_SET }]);
  });
});

describe('scriptWithTag', () => {
  const script = (tag: string, requiredFeature: number | null) => ({
    tag,
    defaultLanguage: { requiredFeature, features: [] },
    languages: [],
  });

  it('gives the script with the tag', () => {
    const latin = script('latn', null);

    expect(scriptWithTag([script('arab', null), latin], 'latn')).toBe(latin);
  });

  it('gives the first of two scripts with one tag', () => {
    const first = script('latn', 1);

    expect(scriptWithTag([first, script('latn', 2)], 'latn')).toBe(first);
  });

  it('gives nothing for a tag no script has', () => {
    expect(scriptWithTag([script('latn', null)], 'cyrl')).toBeUndefined();
  });

  it('gives nothing for a table with no script', () => {
    expect(scriptWithTag([], 'latn')).toBeUndefined();
  });
});
