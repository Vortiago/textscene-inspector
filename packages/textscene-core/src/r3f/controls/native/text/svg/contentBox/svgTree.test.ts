import { describe, expect, it } from 'vitest';
import { isWithin, svgTree, type SvgNode } from './svgTree';

const names = (node: SvgNode | null): unknown =>
  node && [node.localName, ...node.children.map((child) => names(child))];

describe('svgTree', () => {
  it('roots the tree at the first svg tag and reads its attributes', () => {
    const root = svgTree('<?xml version="1.0"?><!-- a --><svg width="10" id=\'doc\'><rect x="1"/></svg>');

    expect(names(root)).toEqual(['svg', ['rect']]);
    expect(root!.getAttribute('width')).toBe('10');
    expect(root!.getAttribute('id')).toBe('doc');
  });

  it('builds the children of a tag it does not know under the nearest group, as ThorVG does', () => {
    expect(names(svgTree('<svg><a href="#x"><g><path d="M0 0"/></g></a></svg>'))).toEqual([
      'svg',
      ['g', ['path']],
    ]);
  });

  it('keeps what a shape holds out of the document', () => {
    const root = svgTree('<svg><path d="M0 0"><rect id="inside"/></path><circle id="after"/></svg>');

    expect(names(root)).toEqual(['svg', ['path'], ['circle']]);
    expect(root!.document.byId('inside')).toBeNull();
    expect(root!.document.byId('after')!.localName).toBe('circle');
  });

  it('builds no node for a second svg tag', () => {
    expect(names(svgTree('<svg><g><svg><rect/></svg></g><circle/></svg>'))).toEqual([
      'svg',
      ['g', ['rect']],
      ['circle'],
    ]);
  });

  it('drops the entities of an attribute value, which ThorVG never decodes', () => {
    expect(svgTree('<svg><g id="a&amp;b"></g></svg>')!.children[0]!.getAttribute('id')).toBe('ab');
  });

  it('reads unescaped text and unquoted values, as the lenient parser does', () => {
    const root = svgTree('<svg><text x=3>a & b</text><rect width=4 /></svg>');

    expect(root!.children.map((child) => child.localName)).toEqual(['text', 'rect']);
    expect(root!.children[1]!.getAttribute('width')).toBe('4');
  });

  it('builds nothing from text the parser gives up on', () => {
    expect(svgTree('<svg><rect x="1"')).toBeNull();
    expect(svgTree('<svg><text>a < b</text></svg>')).toBeNull();
    expect(svgTree('<g><rect/></g>')).toBeNull();
  });
});

describe('isWithin', () => {
  const root = svgTree('<svg><g id="group"><path id="shape"/></g><rect id="other"/></svg>')!;
  const node = (id: string) => root.document.byId(id)!;

  it('holds for a node inside the ancestor, however deep', () => {
    expect(isWithin(node('shape'), root)).toBe(true);
    expect(isWithin(node('shape'), node('group'))).toBe(true);
  });

  it('holds for a node and itself', () => {
    expect(isWithin(node('group'), node('group'))).toBe(true);
  });

  it('fails for a sibling branch and for an ancestor taken as the node', () => {
    expect(isWithin(node('other'), node('group'))).toBe(false);
    expect(isWithin(root, node('shape'))).toBe(false);
  });
});
