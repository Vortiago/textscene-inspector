/** The `[node]` headings of a document, seated as the parsers seat them. */

import { describe, it, expect } from 'vitest';
import { LanguageDocument } from './document';
import { nodeSectionOfPath, replacedNodeSections, seatedNodePaths, seatedNodeTree } from './nodeSeating';
import { INSTANCED_TREE, NODE_TREE_HEAD, OVERRIDE_TREE } from './fixtures.testkit';

const NESTED = new LanguageDocument(NODE_TREE_HEAD.join('\n'));

describe('nodeSectionOfPath', () => {
  it('finds the heading a root-relative path names', () => {
    expect(nodeSectionOfPath(NESTED, 'Player/Sprite')?.attributes.name).toBe('Sprite');
  });

  it('finds no heading for a path this file never declares', () => {
    expect(nodeSectionOfPath(NESTED, 'Player/Missing')).toBeUndefined();
  });

  it('finds a heading seated inside an instance at the path its parent= spells', () => {
    const document = new LanguageDocument(INSTANCED_TREE);
    expect(nodeSectionOfPath(document, 'Inst/Sub/X/Y')?.attributes.name).toBe('Y');
  });
});

describe('seatedNodePaths', () => {
  it('keeps the path of a child below a node a later sibling replaced, which the headings between resolve', () => {
    const source = [
      '[node name="Root" type="Node2D"]',
      '[node name="A" type="Node2D" parent="."]',
      '[node name="C" type="Node2D" parent="A"]',
      '[node name="A" type="Node2D" parent="."]',
    ].join('\n');
    const paths = [...seatedNodePaths(new LanguageDocument(source)).values()];
    expect(paths).toEqual(['', 'A', 'A/C', 'A']);
  });
});

describe('replacedNodeSections', () => {
  it('maps each heading out of the tree to the sibling heading that took it out first', () => {
    const document = new LanguageDocument(
      [
        '[node name="Root" type="Node2D"]',
        '[node name="A" type="Node2D" parent="."]',
        '[node name="C" type="Node2D" parent="A"]',
        '[node name="C" type="Node2D" parent="A"]',
        '[node name="A" type="Node2D" parent="."]',
      ].join('\n')
    );
    const lineOf = (section: { headingLine: number }) => section.headingLine;
    const replaced = [...replacedNodeSections(document)].map(([earlier, later]) => [
      lineOf(earlier),
      lineOf(later),
    ]);
    expect(replaced.sort()).toEqual([
      [2, 5],
      [3, 4],
      [4, 5],
    ]);
  });

  it('maps nothing for a document whose headings all stay in the tree', () => {
    expect(replacedNodeSections(NESTED).size).toBe(0);
  });

  it('maps nothing for a document with no node headings', () => {
    expect(replacedNodeSections(new LanguageDocument('[gd_scene format=3]')).size).toBe(0);
  });

  it('maps a heading to the later heading that reuses its name under the same parent', () => {
    const document = new LanguageDocument(
      [
        '[node name="Root" type="Node2D"]',
        '[node name="A" type="Node2D" parent="."]',
        '[node name="A" type="Node2D" parent="."]',
      ].join('\n')
    );
    const lines = [...replacedNodeSections(document)].map(([earlier, later]) => [
      earlier.headingLine,
      later.headingLine,
    ]);
    expect(lines).toEqual([[2, 3]]);
  });
});

describe('seatedNodeTree', () => {
  it('seats a heading whose parent_id_path lands under the heading the trail names', () => {
    const source = [
      '[node name="Root" type="Node3D" unique_id=1]',
      '[node name="Door" type="Node3D" parent="." unique_id=7]',
      '[node name="Orphan" type="Node3D" parent="Gone" parent_id_path=PackedInt32Array(7)]',
    ].join('\n');
    const [root] = seatedNodeTree(new LanguageDocument(source));
    const [door] = root!.children;
    expect(door?.children.map(({ section }) => section.attributes.name)).toEqual(['Orphan']);
  });

  it('seats each heading under its parent, the scene root first', () => {
    const [root] = seatedNodeTree(NESTED);
    expect(root?.section.attributes.name).toBe('Root');
    expect(root?.children.map(({ section }) => section.attributes.name)).toEqual(['Player']);
  });

  it('seats a heading whose parent= names nothing under the root, as Godot re-roots it', () => {
    const source = [...NODE_TREE_HEAD, '[node name="Lost" type="Node3D" parent="Nowhere"]', ''].join('\n');
    const [root] = seatedNodeTree(new LanguageDocument(source));
    expect(root?.children.map(({ section }) => section.attributes.name)).toEqual(['Player', 'Lost']);
  });

  it('lists a heading Godot does not seat after the root, in line order', () => {
    // A second parentless heading refuses the scene (packed_scene.cpp:207), so nothing re-roots.
    const source = [...NODE_TREE_HEAD, '[node name="Stray" type="Node3D"]', ''].join('\n');
    const names = seatedNodeTree(new LanguageDocument(source)).map(({ section }) => section.attributes.name);
    expect(names).toEqual(['Root', 'Stray']);
  });

  it('is empty for a document with no node heading', () => {
    expect(seatedNodeTree(new LanguageDocument('[gd_scene format=3]\n'))).toEqual([]);
  });
});

it('keeps children beside override headings in the outline', () => {
  const [root] = seatedNodeTree(new LanguageDocument(OVERRIDE_TREE));
  expect(root!.children[0]!.children.map(({ section }) => section.attributes.name)).toEqual([
    'Early',
    'Torso',
    'Hat',
    'Arm',
    'Hand',
  ]);
});
