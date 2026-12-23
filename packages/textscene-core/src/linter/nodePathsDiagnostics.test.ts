import { describe, expect, it } from 'vitest';
import { FILE_DIAGNOSTICS } from './fileDiagnostics.js';
import { nodePathsDiagnostics } from './nodePathsDiagnostics.js';
import { StrictTscnParser } from './StrictTscnParser.js';
import { instanced, lint, node, override, packedScene, scene, type NodeOptions } from './testing/testkit.js';
import { reportsOf } from './testing/tierLists.js';
import './index.js';

const NOT_LISTED = FILE_DIAGNOSTICS.nodeTypedPropertyNotInNodePaths.ruleName;
const LISTED_IN_ERROR = FILE_DIAGNOSTICS.nodePathPropertyInNodePaths.ruleName;

const root = node('Node3D', {}, { name: 'Root' });

/** The two rules' reports on `content`, each asserted at warning, as `node: rule`. */
function reported(content: string): string[] {
  const diagnostics = lint(content);
  return [NOT_LISTED, LISTED_IN_ERROR].flatMap((ruleName) =>
    reportsOf(diagnostics, ruleName, 'warning').map((d) => `${d.nodeName}: ${ruleName}`)
  );
}

/** The reports on one `type` node under the root, named `N`. */
function reportedOn(type: string, props: Record<string, string>, options: NodeOptions = {}): string[] {
  return reported(scene(root, node(type, props, { name: 'N', parent: '.', ...options })));
}

describe('a property that takes a node', () => {
  const QUAD = 'OpenXRCompositionLayerQuad';
  const VIEWPORT = { layer_viewport: 'NodePath("SubViewport")' };

  it('warns when node_paths does not list it', () => {
    expect(reportedOn(QUAD, VIEWPORT)).toEqual([`N: ${NOT_LISTED}`]);
  });

  it('is silent when node_paths lists it', () => {
    expect(reportedOn(QUAD, VIEWPORT, { nodePaths: ['layer_viewport'] })).toEqual([]);
  });

  it('is silent when it is listed and its path names no node', () => {
    expect(
      reportedOn(QUAD, { layer_viewport: 'NodePath("Nope")' }, { nodePaths: ['layer_viewport'] })
    ).toEqual([]);
  });

  it('warns on a bare string, which loads as null too', () => {
    expect(reportedOn(QUAD, { layer_viewport: '"SubViewport"' })).toEqual([`N: ${NOT_LISTED}`]);
  });

  it('warns when node_paths lists another property only', () => {
    expect(reportedOn(QUAD, VIEWPORT, { nodePaths: ['target'] })).toEqual([`N: ${NOT_LISTED}`]);
  });

  it.each(['null', 'NodePath("")'])('is silent on %s, which loses no node', (value) => {
    expect(reportedOn(QUAD, { layer_viewport: value })).toEqual([]);
  });

  it('warns when a base class declares it', () => {
    expect(reportedOn('Button', { shortcut_context: 'NodePath("..")' })).toEqual([`N: ${NOT_LISTED}`]);
  });

  it('is silent when a base class declares it and node_paths lists it', () => {
    expect(
      reportedOn('Button', { shortcut_context: 'NodePath("..")' }, { nodePaths: ['shortcut_context'] })
    ).toEqual([]);
  });
});

describe('a NodePath property', () => {
  it.each([
    ['MeshInstance3D', 'skeleton'],
    ['RemoteTransform3D', 'remote_path'],
    ['AnimationPlayer', 'root_node'],
  ])('warns when node_paths lists it: %s.%s', (type, key) => {
    expect(reportedOn(type, { [key]: 'NodePath("../Skel")' }, { nodePaths: [key] })).toEqual([
      `N: ${LISTED_IN_ERROR}`,
    ]);
  });

  it('is silent when node_paths does not list it', () => {
    expect(reportedOn('MeshInstance3D', { skeleton: 'NodePath("../Skel")' })).toEqual([]);
  });

  it('is silent when node_paths does not list it and its hint names a node type', () => {
    expect(reportedOn('LookAtModifier3D', { target_node: 'NodePath("../Skel")' })).toEqual([]);
  });

  it('is silent when node_paths lists it and the body does not write it', () => {
    expect(reportedOn('MeshInstance3D', {}, { nodePaths: ['skeleton'] })).toEqual([]);
  });

  it('is silent on the empty path, which stays empty', () => {
    expect(reportedOn('MeshInstance3D', { skeleton: 'NodePath("")' }, { nodePaths: ['skeleton'] })).toEqual(
      []
    );
  });
});

const CONTEXT = { shortcut_context: 'NodePath("..")' };

// Read back in Godot 4.6.3: `shortcut_context` loads as null below each of these parents.
describe('a node below one whose type another scene states', () => {
  it('warns below the root of an inherited scene', () => {
    expect(
      reported(scene(packedScene, instanced('Root'), node('Button', CONTEXT, { name: 'N', parent: '.' })))
    ).toEqual([`N: ${NOT_LISTED}`]);
  });

  it('warns below an instance', () => {
    expect(
      reported(
        scene(
          packedScene,
          root,
          instanced('Inst', { parent: '.' }),
          node('Button', CONTEXT, { name: 'N', parent: 'Inst' })
        )
      )
    ).toEqual([`N: ${NOT_LISTED}`]);
  });

  it('warns below an override of a node of an instance', () => {
    expect(
      reported(
        scene(
          packedScene,
          root,
          instanced('Inst', { parent: '.' }),
          override('Over', 0, { parent: 'Inst' }),
          node(
            'RemoteTransform3D',
            { remote_path: 'NodePath("..")' },
            {
              name: 'N',
              parent: 'Inst/Over',
              nodePaths: ['remote_path'],
            }
          )
        )
      )
    ).toEqual([`N: ${LISTED_IN_ERROR}`]);
  });
});

describe('a node the rule cannot judge', () => {
  it('is silent on a script variable, which has no ClassDB row', () => {
    expect(
      reportedOn('Node3D', { world_environment: 'NodePath("../Env")' }, { nodePaths: ['world_environment'] })
    ).toEqual([]);
    expect(reportedOn('Node3D', { world_environment: 'NodePath("../Env")' })).toEqual([]);
  });

  it('is silent on an unknown type', () => {
    expect(reportedOn('SomeExtensionButton', CONTEXT)).toEqual([]);
  });

  it('is silent on an instance, whose scene states its type whatever its own heading says', () => {
    const typed = instanced('Inst', { parent: '.' }).replace('name="Inst"', 'name="Inst" type="Button"');
    expect(reported(scene(packedScene, root, `${typed}\nshortcut_context = NodePath("..")`))).toEqual([]);
  });

  it('is silent on a node a later sibling replaces', () => {
    expect(
      reported(scene(root, node('Button', CONTEXT, { parent: '.' }), node('Button', {}, { parent: '.' })))
    ).toEqual([]);
  });

  it.each(['5', '[&"shortcut_context"]'])('is silent when node_paths=%s is no list of strings', (list) => {
    expect(
      reported(
        scene(
          root,
          `[node name="N" type="Button" parent="." node_paths=${list}]\nshortcut_context = NodePath("..")`
        )
      )
    ).toEqual([]);
  });
});

describe('nodePathsDiagnostics', () => {
  const diagnosticsOf = (type: string, props: Record<string, string>, options: NodeOptions = {}) => {
    const { scene: parsed, lines } = new StrictTscnParser().parse(scene(node(type, props, options)));
    return nodePathsDiagnostics(parsed!, lines);
  };

  it('names the property to add, on the line that writes it', () => {
    const [diagnostic] = diagnosticsOf('Button', { text: '"Ok"', shortcut_context: 'NodePath("..")' });
    expect(diagnostic!.message).toContain('Add "shortcut_context" to node_paths');
    expect(diagnostic!.location?.line).toBe(5);
  });

  it('names the property to remove, on the line that writes it', () => {
    const [diagnostic] = diagnosticsOf(
      'RemoteTransform3D',
      { remote_path: 'NodePath("../Skel")' },
      { nodePaths: ['remote_path'] }
    );
    expect(diagnostic!.message).toContain('Remove "remote_path" from node_paths');
    expect(diagnostic!.location?.line).toBe(4);
  });

  it('reports nothing where the heading and the type of each property agree', () => {
    const listed = { nodePaths: ['shortcut_context'] };
    expect(diagnosticsOf('Button', { shortcut_context: 'NodePath("..")' }, listed)).toEqual([]);
    expect(diagnosticsOf('RemoteTransform3D', { remote_path: 'NodePath("../Skel")' })).toEqual([]);
  });
});
