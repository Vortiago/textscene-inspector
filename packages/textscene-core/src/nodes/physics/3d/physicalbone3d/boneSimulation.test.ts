import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../../../parser/TscnParser';
import { liveTreeOf } from '../../../../r3f/liveSceneTree';
import { contextOver } from '../../../../r3f/liveSceneTree.testkit';
import { boneSimulationOf } from './boneSimulation';
import './index';
import '../../../3d/skeleton3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index';

/** The simulation of `Body` under `parent`, in a scene with a Skeleton3D and a `holderType` child. */
function simulationOf(
  parent: string,
  { holderType = 'PhysicalBoneSimulator3D', holder = '', skeleton = '' } = {}
) {
  const main = new TscnParser().parse(`[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
${skeleton}[node name="Simulator" type="${holderType}" parent="Skeleton3D"]
${holder}[node name="Loose" type="PhysicalBoneSimulator3D" parent="."]
[node name="Body" type="PhysicalBone3D" parent="${parent}"]
`);
  return boneSimulationOf(liveTreeOf(main.nodes, contextOver(main, {})), `Root/${parent}/Body`);
}

describe('boneSimulationOf', () => {
  it('binds a body under a simulator to the skeleton above it', () => {
    const simulation = simulationOf('Skeleton3D/Simulator');
    expect(simulation?.parent.path).toBe('Root/Skeleton3D/Simulator');
    expect(simulation?.skeleton.path).toBe('Root/Skeleton3D');
    expect(simulation?.isActive).toBe(true);
  });

  it('reads an inactive simulator', () => {
    expect(simulationOf('Skeleton3D/Simulator', { holder: 'active = false\n' })?.isActive).toBe(false);
  });

  // physical_bone_3d.cpp:1047-1054
  it('binds a body under a Skeleton3D through the skeleton, which animate_physical_bones activates', () => {
    const simulation = simulationOf('Skeleton3D', { skeleton: 'animate_physical_bones = false\n' });
    expect(simulation?.skeleton.path).toBe('Root/Skeleton3D');
    expect(simulation?.isActive).toBe(false);
  });

  it.each([
    ['a parent that is no simulator', 'Skeleton3D/Simulator', { holderType: 'Node3D' }],
    ['a simulator outside a skeleton', 'Loose', {}],
  ])('binds nothing under %s', (_, parent, parts) => {
    expect(simulationOf(parent, parts)).toBeNull();
  });
});
