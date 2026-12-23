import { describe, expect, it } from 'vitest';
import type { LiveNode } from './liveNode';
import { failedGlbRoot, glbRootAt, synthesiseGLBScene } from './glbRoot';
import '../nodes/node/index';
import '../nodes/base/node3d/index';

const LAMP = 'res://models/lamp.glb';
const child: LiveNode = { name: 'Bulb', type: 'Node3D', properties: {}, rawProperties: {}, children: [] };
const hostWith = (fields: Partial<LiveNode>): LiveNode => ({
  name: 'Lamp1',
  type: 'Node',
  instance: 'ExtResource("1")',
  properties: {},
  rawProperties: {},
  children: [child],
  ...fields,
});

describe('glbRootAt', () => {
  it('takes the class of the GLB and keeps the name and the children of the instance', () => {
    const host = hostWith({ type: 'StaticBody3D' });
    const root = glbRootAt(host, LAMP);
    expect(root).toMatchObject({ name: 'Lamp1', type: 'Node3D', glbPath: LAMP });
    expect(root.instance).toBeUndefined();
    expect(root.children).toBe(host.children);
  });

  it('parses the heading as a Node3D', () => {
    const root = glbRootAt(hostWith({ rawProperties: { visible: 'false', top_level: 'true' } }), LAMP);
    expect(root.properties).toMatchObject({ visible: false, top_level: true });
  });

  it('lets a later property layer win (edge case)', () => {
    const instancePropertyLayers: Record<string, string>[] = [
      { visible: 'false', top_level: 'true' },
      { visible: 'true' },
    ];
    const root = glbRootAt(hostWith({ instancePropertyLayers }), LAMP);
    expect(root.properties).toMatchObject({ visible: true, top_level: true });
    expect(root.instancePropertyLayers).toBeUndefined();
  });

  it('is one object for one instance and one file', () => {
    const host = hostWith({});
    expect(glbRootAt(host, LAMP)).toBe(glbRootAt(host, LAMP));
    expect(glbRootAt(host, 'res://other.glb')).not.toBe(glbRootAt(host, LAMP));
  });
});

describe('failedGlbRoot', () => {
  it('marks the root of a file that failed to load, and leaves the root as it was', () => {
    const root: LiveNode = synthesiseGLBScene(LAMP).nodes[0]!;
    expect(failedGlbRoot(root)).toEqual({ ...root, isFailedGlb: true });
    expect(root.isFailedGlb).toBeUndefined();
  });

  it('is one object for one root', () => {
    const root = synthesiseGLBScene(LAMP).nodes[0]!;
    expect(failedGlbRoot(root)).toBe(failedGlbRoot(root));
  });

  it('keeps the children and the properties of the instance (edge case)', () => {
    const host = hostWith({ rawProperties: { visible: 'false' } });
    const failed = failedGlbRoot(glbRootAt(host, LAMP));
    expect(failed).toMatchObject({ name: 'Lamp1', isFailedGlb: true, properties: { visible: false } });
    expect(failed.children).toBe(host.children);
  });
});

describe('synthesiseGLBScene', () => {
  it('has a Node3D root named after its file', () => {
    const [root] = synthesiseGLBScene(LAMP).nodes;
    expect(root).toMatchObject({ name: 'lamp', type: 'Node3D', glbPath: LAMP, children: [] });
  });

  it('names the root where the path holds no name (edge case)', () => {
    expect(synthesiseGLBScene('').nodes[0]!.name).toBe('GLBRoot');
  });

  it('holds the GLB root alone, with no resources', () => {
    expect(synthesiseGLBScene(LAMP)).toMatchObject({
      nodes: [{ name: 'lamp', glbPath: LAMP, children: [] }],
      externalResources: [],
      internalResources: [],
      refusesToInstantiate: false,
    });
  });
});
