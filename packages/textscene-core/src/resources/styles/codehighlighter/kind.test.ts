import { expect, it } from 'vitest';
import { sceneTables } from '../../reading/reading.testkit';
import { nodeReference } from '../../reading/scopedReference';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import { CODE_HIGHLIGHTER } from './kind';

describeKindFromEveryOrigin([
  {
    kind: CODE_HIGHLIGHTER,
    className: 'CodeHighlighter',
    body:
      'number_color = Color(0.63, 0.86, 0.93, 1)\n' +
      'keyword_colors = {"func": Color(1, 0.44, 0.52, 1)}\n' +
      'color_regions = {"# ": Color(0.8, 0.81, 0.82, 0.5)}',
    summarise: ({ numberColor, keywordColors, colorRegions }) => ({
      numberColor,
      keywordColors: [...keywordColors],
      colorRegions,
    }),
    expected: {
      numberColor: { r: 0.63, g: 0.86, b: 0.93, a: 1 },
      keywordColors: [['func', { r: 1, g: 0.44, b: 0.52, a: 1 }]],
      colorRegions: [
        { startKey: '#', endKey: '', color: { r: 0.8, g: 0.81, b: 0.82, a: 0.5 }, lineOnly: true },
      ],
    },
  },
]);

it('answers wrong-type for a resource of another class', () => {
  const scene = sceneTables('[sub_resource type="Resource" id="other"]');

  expect(
    staticSnapshot({}).read(nodeReference('SubResource("other")', scene), CODE_HIGHLIGHTER)
  ).toMatchObject({
    status: 'unavailable',
    reason: 'wrong-type',
  });
});

it('decodes a CodeHighlighter with no properties to its defaults', () => {
  const scene = sceneTables('[sub_resource type="CodeHighlighter" id="empty"]');
  const read = staticSnapshot({}).read(nodeReference('SubResource("empty")', scene), CODE_HIGHLIGHTER);

  expect(read.value).toMatchObject({ numberColor: { r: 0, g: 0, b: 0, a: 1 }, colorRegions: [] });
});
