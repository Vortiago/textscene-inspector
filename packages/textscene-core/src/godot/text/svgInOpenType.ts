/** The `id` prefix of a glyph's element (`thorvg_svg_in_ot.cpp:179`). */
export const SVG_IN_OT_GLYPH_ID_PREFIX = 'glyph';

/** `tvgSvgLoader.cpp:2250-2277`. */
export const SVG_GROUP_TAGS = ['defs', 'g', 'svg', 'mask', 'clipPath', 'style', 'symbol'];
/** `tvgSvgLoader.cpp:2250-2277`. */
export const SVG_GRAPHICS_TAGS = [
  'use',
  'circle',
  'ellipse',
  'path',
  'polygon',
  'rect',
  'polyline',
  'line',
  'image',
  'text',
];
/** `tvgXmlParser.h:28-30`. */
export const SVG_XML_ENTITIES = [
  '&#10;',
  '&quot;',
  '&nbsp;',
  '&apos;',
  '&amp;',
  '&lt;',
  '&gt;',
  '&#035;',
  '&#039;',
];
/** `char tagName[20]` in `_svgLoaderParserXmlOpen`: a longer name builds nothing. */
export const SVG_TAG_NAME_CAPACITY = 20;
