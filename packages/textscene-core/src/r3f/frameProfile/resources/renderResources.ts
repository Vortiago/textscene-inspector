import type * as THREE from 'three';
import { nodeBuildHooksOf } from '../../../shaders/pipeline/nodeObject.js';
import { ObservedTargets } from './observedTargets.js';
import { ProgramBuilds, type ProgramBuild } from './programBuilds.js';
import type { TargetMemory } from './targetMemory.js';

export interface ResourceStats extends TargetMemory {
  readonly programBuilds: readonly ProgramBuild[];
  readonly nodeBuilds: readonly NodeBuildsByPass[];
}

interface NodeBuildsByPass {
  readonly pass: string;
  readonly materials: number;
  readonly builds: number;
  readonly ms: number;
}

class NodeBuilds {
  private readonly passes = new Map<
    string,
    {
      seen: WeakSet<THREE.Material>;
      materials: number;
      builds: number;
      ms: number;
    }
  >();

  constructor(readonly now: () => number) {}

  built(pass: string, material: THREE.Material, ms: number): void {
    let row = this.passes.get(pass);
    if (!row) {
      row = { seen: new WeakSet(), materials: 0, builds: 0, ms: 0 };
      this.passes.set(pass, row);
    }
    if (!row.seen.has(material)) {
      row.seen.add(material);
      row.materials++;
    }
    row.builds++;
    row.ms += ms;
  }

  snapshot(): NodeBuildsByPass[] {
    return Array.from(this.passes, ([pass, { materials, builds, ms }]) => ({
      pass,
      materials,
      builds,
      ms,
    })).sort((a, b) => b.ms - a.ms);
  }
}

/** Resource lifetime follows the renderer's timed session across recordings, camera moves and edits. */
export class RenderResources {
  private readonly targets: ObservedTargets;
  private readonly builds: ProgramBuilds;
  private readonly nodes: NodeBuilds;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    now: () => number
  ) {
    this.targets = new ObservedTargets(renderer);
    this.builds = new ProgramBuilds(renderer.getContext() as WebGL2RenderingContext, now);
    this.nodes = new NodeBuilds(now);
    nodeBuildHooksOf(renderer).observer = this.nodes;
  }

  snapshot(): ResourceStats {
    return {
      ...this.targets.snapshot(),
      programBuilds: this.builds.snapshot(this.renderer.info.programs),
      nodeBuilds: this.nodes.snapshot(),
    };
  }

  stop(): void {
    const hooks = nodeBuildHooksOf(this.renderer);
    if (hooks.observer === this.nodes) hooks.observer = null;
    this.targets.stop();
    this.builds.stop();
  }
}
