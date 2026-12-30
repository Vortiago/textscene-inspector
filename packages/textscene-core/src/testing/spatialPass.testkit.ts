import * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import { WebGPURenderer, type NodeFrame } from 'three/webgpu';
import { onTestFinished } from 'vitest';
import { scenePassesOf } from '../shaders/pipeline/scenePass.js';
import { NodeFrameScope, type HandlerDraw } from '../shaders/pipeline/nodeFrameScope.js';
import type { Renderer } from '../shaders/preprocessor/renderingMethod.js';
import { sceneOfDraw, type DrawnScene } from '../shaders/spatial/drawnScene.js';
import { frameOf, SUN } from '../shaders/spatial/sceneFeatures.testkit.js';
import { beforeEachDraw, writeSpatialBindings } from '../shaders/spatial/spatialBindings.js';
import {
  disposeSpatial,
  transpileSpatial,
  type TranspiledSpatial,
} from '../shaders/spatial/transpileSpatial.js';

export const LIT = `shader_type spatial;
void vertex() {
  VERTEX.y += TIME;
}
void fragment() {
  ALBEDO = vec3(0.5);
}
`;

/** Runs the shader package's public hook with three's frame and reads the block the GPU would bind. */
export class PassView {
  // Three can start the scene and its lighting before the WebGL backend has a context.
  readonly handler = Object.assign(new WebGLNodesHandler() as WebGLNodesHandler & HandlerDraw, {
    renderer: new WebGPURenderer({ forceWebGL: true, canvas: document.createElement('canvas') }),
  });
  private readonly scope = new NodeFrameScope(this.handler, { render: { frame: 0 } });
  readonly frame: NodeFrame = this.handler.nodeFrame;
  readonly world = new THREE.Scene();
  scene: DrawnScene = frameOf({ shareWithinPass: true, directionalLights: [SUN] });

  get packedBlocks(): number {
    return scenePassesOf(this.frame).work.packedBlocks;
  }

  render<T>(draw: () => T): T {
    this.scope.leaveDraw();
    try {
      this.handler.renderStart(this.world, this.scene.camera);
      const result = draw();
      this.handler.renderEnd();
      return result;
    } finally {
      this.scope.returnToDraw();
    }
  }

  surface(source = LIT, renderingMethod: Renderer = 'forward_plus'): TranspiledSpatial {
    const spatial = this.directSurface(source, renderingMethod);
    beforeEachDraw(spatial, (draw) => writeSpatialBindings(spatial, sceneOfDraw(spatial, this.scene, draw)));
    return spatial;
  }

  directSurface(source = LIT, renderingMethod: Renderer = 'forward_plus'): TranspiledSpatial {
    const spatial = transpileSpatial(source, { renderingMethod });
    onTestFinished(() => disposeSpatial(spatial));
    return spatial;
  }

  draw(spatial: TranspiledSpatial, material: THREE.Material = spatial.material) {
    const { frame } = this;
    frame.renderId++;
    frame.scene = this.world;
    frame.camera = this.scene.camera;
    frame.object = new THREE.Mesh();
    frame.material = material;
    spatial.drawHooks.run(frame);
    return this.bound(spatial, 'scene_data_block');
  }

  bound(spatial: TranspiledSpatial, name: string) {
    return spatial.blocks.get(name)!.node.wordsOf(this.frame)!;
  }
}
