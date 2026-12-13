import type * as THREE from 'three';
import { ObservedTargets } from './observedTargets.js';
import { ProgramBuilds, type ProgramBuild } from './programBuilds.js';
import type { TargetMemory } from './targetMemory.js';

export interface ResourceStats extends TargetMemory {
  readonly programBuilds: readonly ProgramBuild[];
}

/** Resource lifetime follows the renderer's timed session across recordings, camera moves and edits. */
export class RenderResources {
  private readonly targets: ObservedTargets;
  private readonly builds: ProgramBuilds;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    now: () => number
  ) {
    this.targets = new ObservedTargets(renderer);
    this.builds = new ProgramBuilds(renderer.getContext() as WebGL2RenderingContext, now);
  }

  snapshot(): ResourceStats {
    return { ...this.targets.snapshot(), programBuilds: this.builds.snapshot(this.renderer.info.programs) };
  }

  stop(): void {
    this.targets.stop();
    this.builds.stop();
  }
}
