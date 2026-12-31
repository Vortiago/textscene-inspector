import { describe, expect, it } from 'vitest';
import { OverlaySeat } from '../SpaceAnchoredObject';
import * as THREE from 'three';
import { frameSceneBounds } from './frameSceneBounds';
import { editorHelperUserData, nodeIconUserData } from '../editorHelpers';
import { boxlessUserData } from '../bounds';
import { editorCameraDirection } from './godotEditorCamera';

/** Mirrors `GroundGrid()` in EditorGround.tsx: a large, framing-exempt grid. */
function taggedGrid(): THREE.GridHelper {
  const grid = new THREE.GridHelper(10, 10);
  grid.userData = { tscnEmptyState: true };
  return grid;
}

function makeCamera(): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
}

describe('frameSceneBounds — tscnEmptyState exclusion', () => {
  it('a tagged grid alone (no other content) yields no bounds to frame (no-op)', () => {
    const scene = new THREE.Scene();
    scene.add(taggedGrid());
    const camera = makeCamera();
    const startPos = camera.position.clone();

    frameSceneBounds(scene, camera, null);

    // Nothing frameable -> frameSceneBounds is a no-op, camera unmoved.
    expect(camera.position.equals(startPos)).toBe(true);
  });

  it('frames around small untagged gizmo content, ignoring a large tagged grid in the same scene', () => {
    const scene = new THREE.Scene();
    scene.add(taggedGrid()); // 10x10 units, must be excluded

    // A tiny line segment near the origin, as a lone Path3D draws.
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.1, 0.1, 0.1),
    ]);
    const tinyGizmo = new THREE.Line(geometry, new THREE.LineBasicMaterial());
    scene.add(tinyGizmo);

    const camera = makeCamera();
    frameSceneBounds(scene, camera, null);

    // If the grid's 10-unit extent had leaked into the bounds, the camera
    // would sit ~8-9+ units away (per the isometric 1.6x-distance framing of
    // a 10-unit maxDim). Framing the real ~0.17-unit content instead keeps
    // the camera very close.
    expect(camera.position.length()).toBeLessThan(1);
  });

  it('frames around the full 10-unit grid when it is the ONLY (untagged) content', () => {
    // An untagged grid of the same size frames normally: the exclusion follows the tag, not the type.
    const scene = new THREE.Scene();
    const untaggedGrid = new THREE.GridHelper(10, 10);
    scene.add(untaggedGrid);

    const camera = makeCamera();
    frameSceneBounds(scene, camera, null);

    expect(camera.position.length()).toBeGreaterThan(5);
  });
});

describe("frameSceneBounds — dimensionally flat scenes use Godot's own editor orbit", () => {
  it('a scene whose geometry is entirely coplanar (z spread 0) still frames from editorCameraDirection(), not head-on', () => {
    // A quad flat in the XY plane. Godot's editor orbit is fixed whatever the scene's flatness, so
    // it never frames head-on along (0,0,1).
    const geometry = new THREE.PlaneGeometry(2, 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    const scene = new THREE.Scene();
    scene.add(mesh);

    const camera = makeCamera();
    frameSceneBounds(scene, camera, null);

    // The camera sits along the editor orbit direction from the plane's centre.
    const actualDir = camera.position.clone().normalize();
    const expectedDir = editorCameraDirection();
    expect(actualDir.dot(expectedDir)).toBeGreaterThan(0.999);
  });
});

describe('frameSceneBounds — a bounds union with no extent', () => {
  /** A node Godot never sized: the zero-size bounds proxy a CSG shape mounts. */
  function pointProxy(x: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0, 0, 0), new THREE.MeshBasicMaterial());
    mesh.visible = false;
    mesh.position.x = x;
    mesh.userData = { tscnBoundsProxy: true };
    return mesh;
  }

  it('does not let a point mesh defeat the gizmo fallback', () => {
    // A point is not a mesh to frame from, so the light-only fallback still applies, or a scene
    // whose only CSG content is invisible frames nothing.
    const scene = new THREE.Scene();
    scene.add(pointProxy(0));
    const gizmo = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(3, 3, 3), new THREE.Vector3(5, 5, 5)])
    );
    scene.add(gizmo);

    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, makeCamera(), controls);

    expect(controls.target.x).toBeCloseTo(4, 5);
    expect(controls.target.y).toBeCloseTo(4, 5);
  });

  it('re-points a point-only scene instead of leaving the camera where it was', () => {
    // Node3DEditorViewport::focus_selection moves the orbit cursor onto the centre and
    // keeps its distance; there is no size here to derive a new one from.
    const scene = new THREE.Scene();
    scene.add(pointProxy(8));

    const camera = makeCamera();
    camera.position.set(0, 0, 10);
    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, camera, controls);

    expect(controls.target.x).toBeCloseTo(8, 5);
    expect(camera.position.toArray()).toEqual([8, 0, 10]);
  });
});

describe('frameSceneBounds — editor chrome meshes frame with the gizmos', () => {
  it('frames on a small real mesh, a chrome fill and a long gizmo line never widening the frame', () => {
    // Godot frames on the scene's geometry: a gizmo fill is a mesh in the tree but not a frame, so
    // it and every editor-chrome object join the line box (ADR-0056). The chrome sits off the
    // origin, so a chrome-in-mesh-box build would pull the target or the distance off the real mesh.
    const scene = new THREE.Scene();
    const fill = new THREE.Mesh(new THREE.BoxGeometry(60, 60, 60), new THREE.MeshBasicMaterial());
    fill.position.set(500, 500, 500);
    // Editor chrome, as GizmoGroup tags a gizmo's wrapper (GizmoGroup.tsx:23).
    fill.userData = { tscnEditorHelper: true };
    scene.add(fill);
    const line = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(400, 0, 0), new THREE.Vector3(600, 0, 0)])
    );
    line.userData = { tscnEditorHelper: true };
    scene.add(line);
    const real = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
    scene.add(real);
    const camera = makeCamera();
    const before = camera.position.length();

    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, camera, controls);

    // The real mesh alone frames: target at its centre, distance sized to its 2 m extent.
    expect(controls.target.x).toBeCloseTo(0, 5);
    expect(controls.target.y).toBeCloseTo(0, 5);
    expect(camera.position.length()).toBeLessThan(before + 100);
  });
});

describe('frameSceneBounds: a node with an overlay', () => {
  function overlaidNode(x: number) {
    const node = new THREE.Object3D();
    node.position.set(x, 0, 0);
    const seat = new OverlaySeat();
    node.add(seat);
    seat.overlay.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0)])
      )
    );
    return { node, overlay: seat.overlay };
  }

  it('frames on the overlay of the node, which hangs outside it', () => {
    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(overlaidNode(7).node, makeCamera(), controls);
    expect(controls.target.toArray()).toEqual([7, 0, 0]);
  });

  it('frames the scene without the overlay of a node that is out of the frame', () => {
    const near = overlaidNode(7);
    const excluded = overlaidNode(50);
    excluded.node.userData.tscnFrameExcluded = true;
    const scene = new THREE.Scene();
    scene.add(near.node, excluded.node, near.overlay, excluded.overlay);
    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, makeCamera(), controls);
    expect(controls.target.toArray()).toEqual([7, 0, 0]);
  });
});

describe('frameSceneBounds — CSG contributor bounds proxies', () => {
  it('frames a contributor solid the boolean subtracted away', () => {
    // Each shape's node_aabb is its own brush, filled by the root's recursive build
    // (modules/csg/csg_shape.cpp:507), so the subtracted solid is inside Godot's scene AABB too.
    const scene = new THREE.Scene();
    const result = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.4), new THREE.MeshBasicMaterial());
    scene.add(result);
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 2), new THREE.MeshBasicMaterial());
    proxy.visible = false;
    proxy.position.z = 1;
    proxy.userData = { tscnBoundsProxy: true };
    scene.add(proxy);

    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, makeCamera(), controls);

    // z spans -0.2..2 with the contributor.
    expect(controls.target.z).toBeCloseTo(0.9, 5);

    // The counterfactual: without the proxy the same scene frames -0.2..0.2.
    scene.remove(proxy);
    const without = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, makeCamera(), without);
    expect(without.target.z).toBeCloseTo(0, 5);
  });
});

describe('frameSceneBounds — a PointMesh beside a mesh', () => {
  /** A PointMesh at `x`, which Godot sizes as a zero-size AABB at its origin. */
  function drawnPoint(x: number): THREE.Points {
    const points = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]));
    points.position.x = x;
    return points;
  }

  function targetOf(...objects: THREE.Object3D[]): THREE.Vector3 {
    const scene = new THREE.Scene();
    scene.add(...objects);
    const controls = { target: new THREE.Vector3(), update: () => {} };
    frameSceneBounds(scene, makeCamera(), controls);
    return controls.target;
  }

  const box = () => new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());

  // `Node3DEditorViewport` unions the AABB of every visual instance, a point's included.
  it('stretches the bounds to the point, as it does for any instance', () => {
    expect(targetOf(box(), drawnPoint(10)).x).toBeCloseTo(4.5, 5);
  });
});

describe('frameSceneBounds: a node icon', () => {
  it('does not move the frame, since its size follows the camera', () => {
    const meshAlone = new THREE.Scene();
    meshAlone.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial()));

    const withIcon = new THREE.Scene();
    withIcon.add(meshAlone.children[0]!.clone());
    const icon = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial());
    icon.userData = nodeIconUserData();
    icon.position.set(100, 0, 0);
    withIcon.add(icon);

    const [aloneCamera, iconCamera] = [makeCamera(), makeCamera()];
    frameSceneBounds(meshAlone, aloneCamera, null);
    frameSceneBounds(withIcon, iconCamera, null);

    expect(iconCamera.position.toArray()).toEqual(aloneCamera.position.toArray());
  });
});

describe('frameSceneBounds: a boxless draw', () => {
  // `CPUParticles3D::get_aabb` is `AABB()` (`cpu_particles_3d.cpp:43-45`), so the particles never frame.
  it('frames the scene without a draw whose node gives the editor no box', () => {
    const framed = (withParticles: boolean) => {
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
      if (withParticles) {
        const particles = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20));
        particles.userData = boxlessUserData();
        scene.add(new THREE.Group().add(particles));
      }
      const camera = makeCamera();
      frameSceneBounds(scene, camera, null);
      return camera.position.toArray();
    };
    expect(framed(true)).toEqual(framed(false));
  });
});

describe('frameSceneBounds: an extra draw of a frame-excluded draw', () => {
  it('frames the scene without the overlay of a Label3D glyph run', () => {
    const framed = (withRun: boolean) => {
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
      if (withRun) {
        const run = new THREE.Mesh(new THREE.PlaneGeometry(20, 20));
        run.userData = { tscnFrameExcluded: true };
        run.add(new THREE.Mesh(new THREE.PlaneGeometry(20, 20)));
        scene.add(run);
      }
      const camera = makeCamera();
      frameSceneBounds(scene, camera, null);
      return camera.position.toArray();
    };
    expect(framed(true)).toEqual(framed(false));
  });
});

describe('frameSceneBounds: a mesh inside the empty-scene indicator', () => {
  it('frames the scene without a mesh under a `tscnEmptyState` group', () => {
    const framed = (withPrompt: boolean) => {
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
      if (withPrompt) {
        const indicator = new THREE.Group();
        indicator.userData = { tscnEmptyState: true };
        indicator.add(new THREE.Mesh(new THREE.PlaneGeometry(20, 20)));
        scene.add(indicator);
      }
      const camera = makeCamera();
      frameSceneBounds(scene, camera, null);
      return camera.position.toArray();
    };
    expect(framed(true)).toEqual(framed(false));
  });
});

describe('frameSceneBounds in a view taller than it is wide', () => {
  function distanceToUnitBox(aspect: number): number {
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    const camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 1000);
    frameSceneBounds(scene, camera, null);
    return camera.position.length();
  }

  it('moves back by the aspect, so the box fits the width', () => {
    expect(distanceToUnitBox(0.5)).toBeCloseTo(distanceToUnitBox(1) * 2, 5);
  });

  it('keeps the distance of a square view in a wide view', () => {
    expect(distanceToUnitBox(2)).toBeCloseTo(distanceToUnitBox(1), 5);
  });

  it('moves an orthographic view back by the aspect of its frustum', () => {
    const orthographicDistance = (halfWidth: number) => {
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
      const camera = new THREE.OrthographicCamera(-halfWidth, halfWidth, 1, -1);
      frameSceneBounds(scene, camera, null);
      return camera.position.length();
    };
    expect(orthographicDistance(0.5)).toBeCloseTo(orthographicDistance(1) * 2, 5);
  });
});

describe('frameSceneBounds — near plane', () => {
  function sceneWithBox(size: number): THREE.Scene {
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(size, size, size)));
    return scene;
  }

  function camera(): THREE.PerspectiveCamera {
    return new THREE.PerspectiveCamera(50, 1280 / 800, 0.1, 1000);
  }

  it('keeps the near plane below the framing distance for a microscopic scene', () => {
    // A scene 0.001 across frames near 0.0012 away, so a near floor of 0.01 would cut it away.
    const cam = camera();
    frameSceneBounds(sceneWithBox(0.001), cam, null);
    const distance = cam.position.length(); // bounds centred on the origin
    expect(cam.near).toBeGreaterThan(0);
    expect(cam.near).toBeLessThan(distance);
  });

  it('retains the 0.01 near floor for a normal-sized scene (no regression)', () => {
    const cam = camera();
    frameSceneBounds(sceneWithBox(0.5), cam, null);
    expect(cam.near).toBeCloseTo(0.01, 6);
    expect(cam.near).toBeLessThan(cam.position.length());
  });
});

describe('frameSceneBounds — lines that a skeleton poses', () => {
  it.each([
    ['a gizmo on the pose of its bones', editorHelperUserData(), 20],
    ['a mesh surface on its bind pose', {}, 0],
  ])('frames %s', (_, userData, z) => {
    const bone = new THREE.Bone();
    bone.position.set(0, 0, 20);
    const geometry = new THREE.BufferGeometry()
      .setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)])
      .setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(8), 4))
      .setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4));
    const lines = Object.assign(new THREE.LineSegments(geometry), {
      godotSkeleton: new THREE.Skeleton([bone], [new THREE.Matrix4()]),
      userData,
    });
    const scene = new THREE.Scene().add(lines, bone);
    const controls = { target: new THREE.Vector3(), update: () => {} };

    frameSceneBounds(scene, makeCamera(), controls);

    expect(controls.target.distanceTo(new THREE.Vector3(0, 0.5, z))).toBeCloseTo(0, 4);
  });
});
