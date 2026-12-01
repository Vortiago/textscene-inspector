import { extResourcePathIn, looseDeclaredPath } from '../../../resources/resPath';
import { act, renderHook, waitFor } from '@testing-library/react';
import { assert, describe, expect, it, vi } from 'vitest';
import { openScene } from '../../../scene/openScene';
import { parseTscnContent } from '../../../scene/parseScene';
import { parseTresFile } from '../../../parser/parsedResource';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { loaderWrapper } from '../../../resources/testing/loaderWrapper';
import { controlNode } from './testing/solveNode';
import { themeResource } from './testing/themeResource';
import { useBuildSolveTree } from './buildSolveTree';
import { themeItemsOfType } from './themeItems';
import { defaultStyleBoxesOf } from './defaultThemeRecords';
import { isStyleBoxTexture } from './parseStyleBox';
import { referenceKey } from '../../../resources/reading/scopedReference';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { defaultThemeAt } from '../../../godot/scene/defaultTheme/defaultTheme';

const BOX = 'res://ui/panel.tres';
const THEME = 'res://ui/theme.tres';
const red = parseTresFile(
  '[gd_resource type="StyleBoxFlat" format=3]\n\n[resource]\nbg_color = Color(1, 0, 0, 1)\n'
);
const panelDefault = defaultStyleBoxesOf(defaultThemeAt(1)).Panel!.panel;
const table = [{ id: 'box', path: BOX, type: 'StyleBoxFlat' }];

describe.each(['override', 'Theme', 'internal Control'] as const)('a file StyleBox through %s', (route) => {
  it('uses the default until the file arrives, requests it once and retains its decoded box', async () => {
    const fake = createFakeResourceLoader();
    const requests = vi.fn();
    fake.resources.setRequestImpl(requests);
    const override = route === 'override';
    const node = controlNode(
      'Owner',
      route === 'internal Control' ? 'Control' : 'Panel',
      override ? { themeOverrideStyles: { panel: 'ExtResource("box")' } } : { theme: 'ExtResource("theme")' }
    );
    const nodes = [node];
    const external = override
      ? table
      : [
          { id: 'theme', path: THEME, type: 'Theme' },
          { id: 'box', path: 'res://wrong.tres', type: 'StyleBoxFlat' },
        ];
    fake.themes._resolve(
      THEME,
      themeResource({
        styles: { Panel: { panel: 'ExtResource("box")' } },
        resources: { internalResources: [], externalResources: table },
      })
    );
    const { result, rerender } = renderHook(() => useBuildSolveTree(nodes, external, []), {
      wrapper: loaderWrapper(fake.loader),
    });
    const box = () => {
      const owner = result.current.tree[0]!;
      return (route === 'internal Control' ? themeItemsOfType(owner, 'Panel') : owner).styleBoxes.panel;
    };
    expect(box()).toBe(panelDefault);
    expect(requests.mock.calls).toEqual([[BOX]]);
    await act(async () => fake.resources._resolve(BOX, red));
    const loaded = box();
    expect(loaded?.bgColor).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    rerender();
    expect(box()).toBe(loaded);
    expect(requests.mock.calls).toEqual([[BOX]]);
  });
});

it('preserves the file address of a texture built into a Theme with its StyleBox', async () => {
  const loader = loaderServing({
    [THEME]: [
      '[gd_resource type="Theme" format=3]',
      '[sub_resource type="ViewportTexture" id="view"]',
      'viewport_path = NodePath("Preview")',
      '[sub_resource type="StyleBoxTexture" id="box"]',
      'resource_local_to_scene = true',
      'texture = SubResource("view")',
      '[resource]',
      'resource_local_to_scene = true',
      'Panel/styles/panel = SubResource("box")',
    ].join('\n'),
  });
  const nodes = [controlNode('Panel', 'Panel', { theme: 'ExtResource("theme")' })];
  const external = [{ id: 'theme', type: 'Theme', path: THEME }];
  const { result } = renderHook(() => useBuildSolveTree(nodes, external, []), {
    wrapper: loaderWrapper(loader),
  });
  await waitFor(() => {
    const box = result.current.tree[0]?.styleBoxes.panel;
    assert(box && isStyleBoxTexture(box) && box.texture.texture);
    expect(referenceKey(box.texture.texture)).toBe(THEME + '::view');
    expect(box.texture.texture.isHeldLocally).toBe(true);
  });
});

it('resolves a relative StyleBox path from the directory of the Theme file', async () => {
  const themePath = 'res://ui/themes/dialog.tres';
  const loader = loaderServing({
    [themePath]: [
      '[gd_resource type="Theme" format=3]',
      '[ext_resource type="StyleBoxFlat" path="../skins/dialog.tres" id="panel"]',
      '[resource]',
      'Panel/styles/panel = ExtResource("panel")',
    ].join('\n'),
    'res://ui/skins/dialog.tres':
      '[gd_resource type="StyleBoxFlat" format=3]\n[resource]\nborder_width_left = 13',
  });
  const nodes = [controlNode('Panel', 'Panel', { theme: 'ExtResource("theme")' })];
  const external = [{ id: 'theme', type: 'Theme', path: themePath }];
  const { result } = renderHook(() => useBuildSolveTree(nodes, external, []), {
    wrapper: loaderWrapper(loader),
  });

  await waitFor(() => expect(result.current.tree[0]?.styleBoxes.panel?.borderWidth.left).toBe(13));
});

it('keeps a nested or inherited Panel override relative to the scene that wrote it', async () => {
  const rootPath = 'res://ui/main.tscn';
  const { sceneGraph } = parseTscnContent(
    [
      '[gd_scene format=3]',
      '[ext_resource type="StyleBoxFlat" path="skin.tres" id="skin"]',
      '[ext_resource type="PackedScene" path="res://base/card.tscn" id="base"]',
      '[ext_resource type="PackedScene" path="res://derived/card.tscn" id="derived"]',
      '[node name="Main" type="Panel"]',
      'theme_override_styles/panel = ExtResource("skin")',
      '[node name="Base" parent="." instance=ExtResource("base")]',
      '[node name="Derived" parent="." instance=ExtResource("derived")]',
    ].join('\n'),
    rootPath
  );
  const main = sceneGraph!.scenes.get(rootPath)!;
  const skin = (width: number) =>
    `[gd_resource type="StyleBoxFlat" format=3]\n[resource]\nborder_width_left = ${width}`;
  const heading = '[ext_resource type="StyleBoxFlat" uid="uid://cloor321p5nh" path="skin.tres" id="skin"]';
  const override = 'theme_override_styles/panel = ExtResource("skin")';
  const loader = loaderServing({
    'res://skin.tres': skin(31),
    'res://ui/skin.tres': skin(2),
    'res://base/skin.tres': skin(7),
    'res://derived/skin.tres': skin(19),
    'res://base/card.tscn': [
      '[gd_scene format=3]',
      heading,
      '[node name="Panel" type="Panel"]',
      override,
    ].join('\n'),
    'res://derived/card.tscn': [
      '[gd_scene format=3]',
      '[ext_resource type="PackedScene" path="../base/card.tscn" id="base"]',
      heading,
      '[node name="Card" instance=ExtResource("base")]',
      override,
    ].join('\n'),
  });
  const requested = vi.spyOn(loader.resources, 'request');
  const { result } = renderHook(
    () => useBuildSolveTree(main.nodes, main.externalResources, main.internalResources),
    { wrapper: loaderWrapper(loader) }
  );

  await waitFor(() => {
    expect(requested.mock.calls.map(([path]) => path)).toContain('res://ui/skin.tres');
    const root = result.current.tree[0]!;
    expect([root, ...root.children].map((panel) => panel.styleBoxes.panel?.borderWidth.left)).toEqual([
      2, 7, 19,
    ]);
  });
});

it('shares a Theme slot and a file::id override within each parsed file and across a reload', async () => {
  const source = (width: number) => `[gd_resource type="Theme" format=3]
[sub_resource type="StyleBoxFlat" id="box"]
border_width_left = ${width}
[resource]
resource_local_to_scene = true
Panel/styles/panel = SubResource("box")`;
  const nodes = [
    controlNode('Themed', 'Panel', { theme: 'ExtResource("theme")' }),
    controlNode('Override', 'Panel', { themeOverrideStyles: { panel: 'ExtResource("box")' } }),
  ];
  const external = [
    { id: 'theme', type: 'Theme', path: THEME },
    { id: 'box', type: 'StyleBoxFlat', path: THEME + '::box' },
  ];
  const open = (width: number) => {
    const files = { [THEME]: source(width) };
    const loader = loaderServing(files);
    const { result } = renderHook(() => useBuildSolveTree(nodes, external, []), {
      wrapper: loaderWrapper(loader),
    });
    const boxes = () => result.current.tree.map((node) => node.styleBoxes.panel);
    return { files, loader, boxes };
  };
  const a = open(7);
  const b = open(23);
  const check = async (project: typeof a, width: number) => {
    await waitFor(() => {
      const [themed, direct] = project.boxes();
      expect(themed?.borderWidth.left).toBe(width);
      expect(direct).toBe(themed);
    });
  };
  await check(a, 7);
  await check(b, 23);
  const before = a.boxes()[0];
  expect(b.boxes()[0]).not.toBe(before);
  a.files[THEME] = source(19);
  act(() => a.loader.provideFile(THEME));
  await check(a, 19);
  await check(b, 23);
  expect(a.boxes()[0]).not.toBe(before);
});

it('reads a loose child, its Theme and its StyleBoxTexture in their own directories', async () => {
  const child = 'res://widgets/card.tscn';
  const theme = 'res://widgets/card.tres';
  const boxFile = '../art/box.tres';
  const loader = loaderServing({
    '../art/fill.png': 'texture',
    [child]:
      '[gd_scene format=3]\n[ext_resource type="Theme" path="res://widgets/card.tres" id="theme"]\n[node name="Card" type="Panel"]\ntheme = ExtResource("theme")',
    [theme]:
      '[gd_resource type="Theme" format=3]\n[ext_resource type="StyleBoxTexture" path="../../art/box.tres" id="box"]\n[resource]\nPanel/styles/panel = ExtResource("box")',
    [boxFile]:
      '[gd_resource type="StyleBoxTexture" format=3]\n[ext_resource type="Texture2D" path="fill.png" id="fill"]\n[resource]\ntexture = ExtResource("fill")',
  });
  const provider = loader.fileEventBus!.getProvider();
  provider.resolveDeclaredPath = looseDeclaredPath;
  const source =
    '[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://widgets/card.tscn" id="card"]\n[node name="Card" instance=ExtResource("card")]';
  const graph = parseTscnContent(source, 'res://main.tscn', provider).sceneGraph!;
  const parsed = graph.scenes.get('res://main.tscn')!;
  const { result } = renderHook(
    () => useBuildSolveTree(parsed.nodes, parsed.externalResources, parsed.internalResources),
    { wrapper: loaderWrapper(loader) }
  );
  await waitFor(() => {
    const box = result.current.tree[0]?.styleBoxes.panel;
    assert(box && isStyleBoxTexture(box) && box.texture.texture);
    expect(referenceKey(box.texture.texture)).toBe('../art/fill.png');
  });
});

it('resolves a custom provider’s bare scene key from its explicit declaring file', async () => {
  const style = (width: number) =>
    `[gd_resource type="StyleBoxFlat" format=3]\n[resource]\nborder_width_left = ${width}`;
  const loader = loaderServing({ 'skin.tres': style(31), 'ui/skin.tres': style(7) });
  const provider = loader.fileEventBus!.getProvider();
  provider.resolveDeclaredPath = extResourcePathIn;
  const rootScenePath = 'ui/main.tscn';
  const source =
    '[gd_scene format=3]\n[ext_resource type="StyleBoxFlat" path="skin.tres" id="box"]\n[node name="Panel" type="Panel"]\ntheme_override_styles/panel = ExtResource("box")';
  const scene = openScene({ source, rootScenePath, provider });
  const parsed = scene.parse().sceneGraph!.scenes.get(rootScenePath)!;
  const { result } = renderHook(
    () => useBuildSolveTree(parsed.nodes, parsed.externalResources, parsed.internalResources),
    { wrapper: loaderWrapper(loader) }
  );
  await waitFor(() => expect(result.current.tree[0]?.styleBoxes.panel?.borderWidth.left).toBe(7));
});
