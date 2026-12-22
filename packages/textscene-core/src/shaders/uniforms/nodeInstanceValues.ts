import type { GlobalBufferSettings } from '../../godot/rendering/globalShaderBuffer.js';
import { NO_INSTANCE_VALUES } from '../../godot/scene/instanceShaderParameters.js';
import type { InstanceSlots } from './instanceSlots.js';
import type { NodeInstanceUniforms } from './nodeInstanceUniforms.js';

/** A node's `instance_shader_parameters`, apart from the slots, so first paint loads no buffer. */
export class NodeInstanceValues implements InstanceSlots {
  /** Written by `nodeInstanceUniformsOf`, when the first shader that reads the node's slots loads. */
  uniforms: NodeInstanceUniforms | null = null;

  values: Readonly<Record<string, string>> = NO_INSTANCE_VALUES;

  constructor(readonly buffer: GlobalBufferSettings) {}

  get location(): number {
    return this.uniforms?.uniforms.location ?? -1;
  }

  get version(): number {
    return this.uniforms?.uniforms.version ?? 0;
  }

  setValues(values: Readonly<Record<string, string>>): void {
    this.values = values;
    this.uniforms?.setValues(values);
  }

  free(): void {
    this.uniforms?.free();
  }

  /** `Object3D.copy` copies `userData` through JSON, so a clone holds no slots. */
  toJSON(): undefined {
    return undefined;
  }
}
