import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { invisibleBase } from '../../../../r3f/invisibleBase';
import { Node2D } from '../../../base/node2d/Component';

/** The Node2D base, with the particles command Godot always adds (`gpu_particles_2d.cpp:728`). */
export function GPUParticles2D(props: NodeComponentProps) {
  return <Node2D {...props} hasUndrawnCommands />;
}

invisibleBase(GPUParticles2D);
