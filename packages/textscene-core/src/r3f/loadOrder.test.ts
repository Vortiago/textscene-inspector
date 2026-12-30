import { describe, expect, it } from 'vitest';
import { headingFile, headingLine } from '../parser/overridePropertyWrites';
import { compareLoadOrder, fileInstanceAt, loadOrderOf } from './loadOrder';
import { liveTreeOfText } from './liveSceneTree.testkit';

const MAIN = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://part.tscn" id="part"]
[node name="Root" type="Node3D"]
[node name="First" parent="." instance=ExtResource("part")]
[node name="Added" type="Node3D" parent="First"]
`;

const SCENES = {
  'res://part.tscn': `[gd_scene format=3]
[node name="Part" type="Node3D"]
[node name="Own" type="Node3D" parent="."]
`,
};

/** The heading that adds the node at `path`, as the phase of its writes. */
function birthOf(path: string) {
  const tree = liveTreeOfText(MAIN, SCENES);
  const link = tree.at(path)!;
  const raw = link.raw.rawProperties;
  return { tree, link, phase: { file: headingFile(raw), line: headingLine(raw) } };
}

const orderAt = (path: string) => {
  const { tree, link, phase } = birthOf(path);
  return loadOrderOf(link, tree, phase);
};

describe('compareLoadOrder', () => {
  it('runs the lines of one file from the top', () => {
    expect(compareLoadOrder([3], [4])).toBeLessThan(0);
  });

  it('runs what an instance holds before the overrides on its heading', () => {
    expect(compareLoadOrder([4, 9], [4])).toBeLessThan(0);
  });

  it('runs an instance after the headings above it', () => {
    expect(compareLoadOrder([4, 1], [3])).toBeGreaterThan(0);
  });
});

describe('loadOrderOf', () => {
  it('gives the line of a heading of the main scene', () => {
    expect(orderAt('Root/First')).toEqual([4]);
  });

  it('leads with the line of the instance for a heading inside it', () => {
    expect(orderAt('Root/First/Own')).toEqual([4, 3]);
  });

  it('gives the line alone for a node the main scene adds below an instance', () => {
    expect(orderAt('Root/First/Added')).toEqual([5]);
  });

  it('puts a write with no known line last', () => {
    const { tree, link } = birthOf('Root/First');
    expect(loadOrderOf(link, tree, {})).toEqual([Infinity]);
  });
});

describe('fileInstanceAt', () => {
  it('gives the root of the instance that holds a node', () => {
    const { tree, link, phase } = birthOf('Root/First/Own');
    expect(fileInstanceAt(link, tree, phase.file)?.root).toBe('Root/First');
  });

  it('gives nothing for a node of the main scene', () => {
    const { tree, link, phase } = birthOf('Root/First/Added');
    expect(fileInstanceAt(link, tree, phase.file)).toBeUndefined();
  });

  it('gives nothing with no file', () => {
    const { tree, link } = birthOf('Root/First/Own');
    expect(fileInstanceAt(link, tree, undefined)).toBeUndefined();
  });
});
