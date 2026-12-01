import { describe, expect, it, vi } from 'vitest';
import '../r3f/sceneLiveTree.js';
import { openScene, type Scene } from './openScene';
import { isNodeHandle, type CallArgument } from './nodeMethods';
import type { NodeHandle } from './nodeHandle';
import type { ResourceProvider } from '../resources/ResourceProvider';

const INNER = `[gd_scene format=3]

[node name="Inner" type="Node3D"]

[node name="InnerSun" type="DirectionalLight3D" parent="."]
`;

const MAIN = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://sub/inner.tscn" id="1"]

[node name="Main" type="DirectionalLight3D"]

[node name="Env" type="WorldEnvironment" parent="."]

[node name="Lamp" type="OmniLight3D" parent="."]

[node name="View" type="SubViewport" parent="."]

[node name="Sun2" type="DirectionalLight3D" parent="View"]

[node name="Inst" parent="." instance=ExtResource("1")]

[node name="sun_lower" type="DirectionalLight3D" parent="."]
`;

const provider: ResourceProvider = {
  loadResource: async (path) => (path === 'res://sub/inner.tscn' ? INNER : null),
};

async function loadedMain(): Promise<Scene> {
  const scene = openScene({ source: MAIN, provider, rootScenePath: 'res://main.tscn' });
  scene.getNodeOrNull('Inst');
  await vi.waitFor(() => expect(scene.getNodeOrNull('Inst/InnerSun')).not.toBeNull());
  return scene;
}

/** Each found node by its path from the root window, as `get_path_to` names it in the probe. */
async function found(node: NodeHandle, ...args: CallArgument[]): Promise<string[]> {
  const answer = await node.call('find_children', ...args);
  if (!Array.isArray(answer)) throw new Error(`expected an array of nodes, got ${String(answer)}`);
  return answer.map((child) => (isNodeHandle(child) ? child.path.slice('/root/'.length) : String(child)));
}

// Each answer is measured in Godot 4.6.3 on these scenes (reports/2054/d4b/find-children-probe).
describe('find_children', () => {
  it.each<[string, string, CallArgument[], string[]]>([
    [
      '/root',
      'owned nodes only, which skips the unowned root node and all below it',
      ['', 'DirectionalLight3D'],
      [],
    ],
    [
      '/root',
      'every node with owned false',
      ['', 'DirectionalLight3D', true, false],
      ['Main', 'Main/View/Sun2', 'Main/Inst/InnerSun', 'Main/sun_lower'],
    ],
    [
      '.',
      'a class, through a SubViewport and an instance',
      ['', 'DirectionalLight3D'],
      ['Main/View/Sun2', 'Main/Inst/InnerSun', 'Main/sun_lower'],
    ],
    [
      '.',
      'a base class',
      ['*', 'Light3D'],
      ['Main/Lamp', 'Main/View/Sun2', 'Main/Inst/InnerSun', 'Main/sun_lower'],
    ],
    [
      '.',
      'the children alone without recursion',
      ['*', '', false],
      ['Main/Env', 'Main/Lamp', 'Main/View', 'Main/Inst', 'Main/sun_lower'],
    ],
    ['.', 'a pattern with case', ['S*'], ['Main/View/Sun2']],
    ['.', 'a lower-case pattern', ['s*'], ['Main/sun_lower']],
    ['.', 'a pattern with ?', ['?nv'], ['Main/Env']],
    ['.', 'nothing for an empty pattern and type', ['', ''], []],
  ])('from %s finds %s', async (from, _case, args, paths) => {
    const scene = await loadedMain();
    expect(await found(scene.getNode(from), ...args)).toEqual(paths);
  });

  it('refuses a call with no pattern, as its binding takes one argument at least', async () => {
    const scene = await loadedMain();
    await expect(scene.getNode('.').call('find_children')).rejects.toThrow(
      'DirectionalLight3D::find_children: Method expected 1 argument(s), but called with 0.'
    );
  });
});
