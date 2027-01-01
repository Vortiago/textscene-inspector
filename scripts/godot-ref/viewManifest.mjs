import { isDeepStrictEqual } from 'node:util';
import { canStepShaderTime } from './shaderTime.mjs';

export const CONVENTION = {
  floats: 'float32-le-hex',
  transform: 'Godot basis columns X,Y,Z then origin in scene units',
  projection: 'Godot columns X,Y,Z,W',
  raw: 'Camera3D.get_camera_projection',
  corrected: 'RenderSceneData.get_cam_projection including depth correction and jitter',
  lens: 'fovDegrees,size,near,far,frustumX,frustumY,hOffset,vOffset',
};

function check(condition, field) {
  if (!condition) throw new Error(`Invalid Forward+ capture at ${field}`);
}

const text = (value) => typeof value === 'string' && value.length > 0;
const path = (value) =>
  text(value) &&
  !/[\\:\p{Cc}]/u.test(value) &&
  value.split('/').every((part) => part && part !== '..' && part !== '.');
const nodePath = (value) => value === '.' || path(value);
const digest = (value) => text(value) && /^[a-f0-9]{64}$/.test(value);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const size = (value) => Array.isArray(value) && value.length === 2 && value.every(positive);
const vector = (value) =>
  value === null || (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite));

/** Decode a fixed number of finite lanes, preserving the sign bit of zero. */
export function floatLanes(value, count, field) {
  check(text(value) && value.length === count * 8 && /^[0-9a-f]+$/.test(value), field);
  const bytes = Buffer.from(value, 'hex');
  const lanes = Array.from({ length: count }, (_, index) => bytes.readFloatLE(index * 4));
  check(lanes.every(Number.isFinite), field);
  return lanes;
}

export function validateNodePaths(paths) {
  check(
    Array.isArray(paths) && paths.every(nodePath) && new Set(paths).size === paths.length,
    '--capture-node paths'
  );
}

function hostOperation(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.settle === true) return Object.keys(row).length === 1;
  if (!text(row.path)) return false;
  if (text(row.property)) return typeof row.text === 'string' && Object.keys(row).length === 3;
  return (
    text(row.method) &&
    Array.isArray(row.args) &&
    row.args.every((s) => typeof s === 'string') &&
    Object.keys(row).length === 3
  );
}

function validateSettings(settings) {
  check(positive(settings?.width) && positive(settings.height), 'settings.size');
  const { view, hostCalls, particles, shaderTime, renderingDriver, debugCollisions, captureNodes } = settings;
  check(Array.isArray(hostCalls) && hostCalls.every(hostOperation), 'settings.hostCalls');
  check(particles === 'settle' || (Number.isFinite(particles) && particles >= 0), 'settings.particles');
  check(
    shaderTime === undefined || (canStepShaderTime(shaderTime) && particles === 0),
    'settings.shaderTime'
  );
  check([null, 'vulkan'].includes(renderingDriver), 'settings.renderingDriver');
  check(typeof debugCollisions === 'boolean', 'settings.debugCollisions');
  check(vector(view?.camera) && vector(view.lookAt), 'settings.view.camera');
  check(Number.isFinite(view.fov) && view.fov > 0, 'settings.view.fov');
  check(
    [view.frame, view.sceneCamera, view.fovExplicit].every((b) => typeof b === 'boolean'),
    'settings.view'
  );
  check(view.sceneCameraPath === null || nodePath(view.sceneCameraPath), 'settings.view.sceneCameraPath');
  validateNodePaths(captureNodes);
}

function validateDraw(draw, viewport) {
  check(draw && !draw.error, draw?.error ?? 'draw');
  check(
    positive(draw.ordinal) && draw.ordinal === draw.completed,
    'draw.ordinal (stale or missing callback)'
  );
  check(draw.callbacks === 1, 'draw.callbacks (expected exactly one root callback)');
  check(
    text(draw.target) && /^[1-9][0-9]*$/.test(draw.target) && draw.target === draw.rootTarget,
    'draw.target'
  );
  check(draw.views === 1, 'draw.views (expected mono)');
  check(size(draw.targetSize) && size(draw.internalSize), 'draw sizes');
  check(size(viewport?.size), 'viewport.size');
  check(
    [viewport.msaa, viewport.screenSpaceAA, viewport.scaling].every((n) => Number.isInteger(n) && n >= 0),
    'viewport'
  );
  check(typeof viewport.taa === 'boolean', 'viewport.taa');
  check(floatLanes(viewport.scale, 1, 'viewport.scale')[0] > 0, 'viewport.scale');
  floatLanes(draw.camera, 12, 'draw.camera');
  floatLanes(draw.correctedProjection, 16, 'draw.correctedProjection');
}

function validatePose(pose, name) {
  floatLanes(pose?.local, 12, name + '.local');
  floatLanes(pose.global, 12, name + '.global');
}

export function validateManifest(manifest) {
  check(manifest?.version === 1, 'version');
  check(isDeepStrictEqual(manifest.convention, CONVENTION), 'convention');
  const { engine, fixture, inputs, settings, camera, nodes, draw, viewport, image } = manifest;
  check(text(engine?.version) && engine.version.startsWith('4.6.3-'), 'engine.version');
  check(text(engine.revision) && /^[0-9a-f]{40}$/.test(engine.revision), 'engine.revision');
  check(
    engine.method === 'forward_plus' && engine.driver === 'vulkan' && text(engine.adapter),
    'engine renderer'
  );
  check(
    (fixture?.root === null || path(fixture?.root)) && path(fixture.scene) && fixture.scene.endsWith('.tscn'),
    'fixture'
  );
  check(Array.isArray(inputs) && inputs.some((input) => input?.path === fixture.scene), 'inputs');
  let previous = '';
  for (const input of inputs) {
    check(path(input?.path) && input.path > previous && digest(input.sha256), 'inputs.' + input?.path);
    previous = input.path;
  }
  validateSettings(settings);
  validateDraw(draw, viewport);
  check(isDeepStrictEqual(draw.targetSize, [settings.width, settings.height]), 'draw.targetSize');
  check(camera?.path === null || nodePath(camera?.path), 'camera.path');
  check([0, 1, 2].includes(camera.projection) && [0, 1].includes(camera.keepAspect), 'camera.projection');
  validatePose(camera, 'camera');
  floatLanes(camera.lens, 8, 'camera.lens');
  floatLanes(camera.adjusted, 12, 'camera.adjusted');
  check(camera.adjusted === draw.camera, 'draw.camera differs from the active camera');
  floatLanes(camera.rawProjection, 16, 'camera.rawProjection');
  check(Array.isArray(nodes) && nodes.length === settings.captureNodes.length, 'nodes');
  nodes.forEach((node, index) => {
    check(node?.path === settings.captureNodes[index], `nodes[${index}].path`);
    validatePose(node, node.path);
  });
  check(image?.file === 'reference.png' && digest(image.sha256), 'image');
}
