import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  beginCameraCull,
  endCameraCull,
  withFrameStep,
  countWorldTransforms,
} from '../frameProfile/frameProfile.js';
import type { StepKey } from '../frameProfile/frameStats.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { renderInGodotRows } from '../../shaders/pipeline/godotRows.js';
import { WorldTransforms } from './worldTransforms.js';

class Projection extends ProjectedObjects {
  private outerStep: StepKey | null = null;

  constructor(
    readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene
  ) {
    super(scene);
  }

  /** @perFrame */
  override startList(): void {
    this.outerStep = beginCameraCull(this.renderer);
    super.startList();
  }

  /** @perFrame */
  override finishList(): void {
    super.finishList();
    endCameraCull(this.renderer, this.outerStep);
    this.outerStep = null;
  }
}

const transformsOf = perObject((scene: THREE.Scene) => new WorldTransforms(scene));
const projections = perObject((renderer: THREE.WebGLRenderer) =>
  perObject((scene: THREE.Scene) => new Projection(renderer, scene))
);
const nested = perObject(({ renderer, scene }: Projection) => new Projection(renderer, scene));

/** @perFrame */
function updateScene({ renderer, scene }: Projection): void {
  countWorldTransforms(renderer, transformsOf(scene).update());
}

/**
 * @canonical Draw a 3D scene through a viewport or a reflection probe
 * @perFrame
 */
export function renderScene3D(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  godotRows = true
): void {
  const automatic = scene.matrixWorldAutoUpdate;
  let projection = projections(renderer)(scene);
  while (projection.isOpen) projection = nested(projection);
  if (automatic) withFrameStep(renderer, 'World transforms', updateScene, projection);
  projection.begin(camera, renderer.renderLists, automatic ? transformsOf(scene) : null);
  // WebGLRenderer.js:1667 would otherwise update every object again before the camera.
  scene.matrixWorldAutoUpdate = false;
  try {
    if (godotRows) renderInGodotRows(renderer, scene, camera);
    else renderer.render(scene, camera);
  } finally {
    scene.matrixWorldAutoUpdate = automatic;
    projection.end();
  }
}
