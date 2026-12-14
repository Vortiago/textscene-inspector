/**
 * The cameras `ref:ours` opens a scene through with `?camera=`. `--camera` adds a free Camera3D to
 * the scene text it fetches, as `ref:godot --camera` adds one on its side, since the previewer has
 * no pose deep link. `--scene-camera` names one of the scene's own.
 */

import { EDITOR_FOV } from './run.mjs';
import { floatLanes } from './viewManifest.mjs';

/** The node name the capture opens the scene through. */
export const OUR_CAMERA_NAME = 'RefCamera';

const UP = [0, 1, 0];

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalised = (v) => {
  const length = Math.hypot(...v);
  return v.map((component) => component / length);
};

/**
 * The text of a Transform3D that looks from `camera` at `lookAt` with Y up, as `Node3D.look_at`
 * builds it: the camera looks down its own -Z. A scene text lists the basis row by row.
 */
export function lookAtTransformText(camera, lookAt) {
  const backward = normalised(camera.map((component, i) => component - lookAt[i]));
  if (Math.hypot(...cross(UP, backward)) === 0) {
    throw new Error(`--camera ${camera} looks along the up axis at --look-at ${lookAt}`);
  }
  const right = normalised(cross(UP, backward));
  const up = cross(backward, right);
  const rows = [0, 1, 2].flatMap((row) => [right[row], up[row], backward[row]]);
  return `Transform3D(${[...rows, ...camera].map((n) => +n.toFixed(6)).join(', ')})`;
}

/** Each `[node ...]` header in tree order, with its path below the root: '' for the root. */
function sceneNodes(sceneText) {
  return [...sceneText.matchAll(/^\[node [^\]]*\]/gm)].map(([header]) => {
    const name = headerAttribute(header, 'name');
    const parent = headerAttribute(header, 'parent');
    const path = parent === null ? '' : parent === '.' ? name : `${parent}/${name}`;
    return { name, path, type: headerAttribute(header, 'type'), isInstance: /\binstance=/.test(header) };
  });
}

/** The quoted value of `key` in a `[node ...]` header, or null where the header has no such key. */
function headerAttribute(header, key) {
  return new RegExp(`\\b${key}="([^"]*)"`).exec(header)?.[1] ?? null;
}

function rootName(nodes) {
  const root = nodes.find(({ path }) => path === '');
  if (!root) throw new Error('expected a root [node name="..."] in the scene text, found none');
  return root.name;
}

/** The path the previewer reports for the node at `path` below the root. */
function previewerPath(root, path) {
  return path === '' ? root : `${root}/${path}`;
}

/** The path the previewer reports for the free camera: the root node's name, then the camera's. */
export function freeCameraPath(sceneText) {
  return previewerPath(rootName(sceneNodes(sceneText)), OUR_CAMERA_NAME);
}

/**
 * The path the previewer reports for the scene's camera, resolved as `ref:godot`'s `_find_camera`
 * resolves it: `path` below the root, then `path` less its first segment, then the first Camera3D
 * in tree order. `path` true asks for the first. Null where the scene has none, as Godot then keeps
 * the editor orbit.
 */
export function sceneCameraPath(sceneText, path) {
  const nodes = sceneNodes(sceneText);
  const root = rootName(nodes);
  const found =
    namedPaths(path).find((candidate) => isCameraPath(nodes, candidate)) ??
    nodes.find(({ type }) => type === 'Camera3D')?.path;
  return found === undefined ? null : previewerPath(root, found);
}

// A path inside an instance is a candidate for preview, but the parent fixture cannot prove its type.
export function isDeclaredCameraPath(sceneText, resolvedPath) {
  const nodes = sceneNodes(sceneText);
  const root = rootName(nodes);
  return nodes.some(({ type, path }) => type === 'Camera3D' && previewerPath(root, path) === resolvedPath);
}

/** The paths below the root `path` may mean, in the order `_find_camera` tries them. */
export function namedPaths(path) {
  if (path === true) return [];
  const slash = path.indexOf('/');
  return slash === -1 ? [path] : [path, path.slice(slash + 1)];
}

/**
 * Whether `path` below the root may name a Camera3D. An instanced scene's root and a path into it
 * may, as the scene text lists none of that scene's nodes.
 */
function isCameraPath(nodes, path) {
  const node = nodes.find((candidate) => candidate.path === path);
  if (node) return node.type === 'Camera3D' || node.isInstance;
  return nodes.some(({ path: at, isInstance }) => isInstance && (at === '' || path.startsWith(`${at}/`)));
}

const decimal = (value) => (Object.is(value, -0) ? '-0.0' : String(value));

/** Godot stores columns. Transform3D text spells the rows and must round trip every float32 lane. */
function poseText(bits) {
  const columns = floatLanes(bits, 12, 'transform');
  const rows = [0, 3, 6, 1, 4, 7, 2, 5, 8, 9, 10, 11].map((i) => decimal(columns[i]));
  return `Transform3D(${rows.join(', ')})`;
}

function cameraProperties(camera) {
  const [fov, size, near, far, x, y, h, v] = floatLanes(camera.lens, 8, 'camera.lens').map(decimal);
  return {
    // The free camera's parent is the identity. Its global basis already lost scale (camera_3d.cpp:865).
    transform: poseText(camera.local),
    keep_aspect: String(camera.keepAspect),
    fov,
    size,
    near,
    far,
    frustum_offset: `Vector2(${x}, ${y})`,
    h_offset: h,
    v_offset: v,
    projection: String(camera.projection),
  };
}

/** Keep an authored camera's environment, culling and attributes. Only an editor view needs a new node. */
export function recordedView(sceneText, camera) {
  const nodes = sceneNodes(sceneText);
  const root = rootName(nodes);
  if (camera.path !== null)
    return { path: previewerPath(root, camera.path === '.' ? '' : camera.path), text: null };
  let name = OUR_CAMERA_NAME;
  for (let i = 2; nodes.some(({ path }) => path === name); i++) name = OUR_CAMERA_NAME + i;
  const values = Object.entries(cameraProperties(camera)).map(([key, text]) => `${key} = ${text}`);
  const text = `${sceneText.trimEnd()}\n\n[node name="${name}" type="Camera3D" parent="."]\ntop_level = true\n${values.join('\n')}\ncurrent = true\n`;
  return { path: previewerPath(root, name), text };
}

/** Build writes from pose values. Saved host operations can contain arbitrary calls. */
export function recordedWrites({ camera, nodes }) {
  const writes = nodes
    .filter(({ path }) => path !== camera.path)
    .map(({ path, local }) => ({
      path,
      property: 'transform',
      text: poseText(local),
    }));
  if (camera.path !== null) {
    for (const [property, text] of Object.entries(cameraProperties(camera)))
      writes.push({ path: camera.path, property, text });
  }
  return writes;
}

/** A top-level Camera3D at the pose and fov of `ref:godot`, which sets its `global_position`. */
export function withFreeCamera(sceneText, { camera, lookAt = [0, 0, 0], fov = EDITOR_FOV }) {
  return (
    `${sceneText.trimEnd()}\n\n[node name="${OUR_CAMERA_NAME}" type="Camera3D" parent="."]\n` +
    `top_level = true\ntransform = ${lookAtTransformText(camera, lookAt)}\nfov = ${fov}\ncurrent = true\n`
  );
}
