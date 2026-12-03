/**
 * The preview sun and sky toggles, which Godot disables when the scene
 * supplies its own: `sun_button->set_disabled(directional_light_count > 0);`
 * The two are separate controls, and the disabled one says why.
 */

import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ViewportModeProvider } from '../ViewportMode/ViewportModeContext';
import { openScene, type Scene, type ResourceProvider } from '@textscene/renderer';
import { ViewportToolbar } from './ViewportToolbar';
import { plainScene } from './ViewportToolbar.testkit';
import { openDisplayMenu } from './DisplayMenu.testkit';

const NO_FILES: ResourceProvider = { loadResource: async () => null };

const SUN_SCENE = `[gd_scene format=3]

[node name="Sun" type="DirectionalLight3D"]
`;

const LAMP_SCENE = `[gd_scene format=3]

[node name="Lamp" type="Node3D"]

[node name="Light" type="DirectionalLight3D" parent="."]
`;

function sceneWith(body: string): Scene {
  return openScene({
    source: `[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n${body}`,
    provider: NO_FILES,
  });
}

function renderWithScene(scene: Scene) {
  const result = render(
    <ViewportModeProvider>
      <ViewportToolbar view={null} scene={scene} hasScene />
    </ViewportModeProvider>
  );
  openDisplayMenu();
  return result;
}

/** The toggles read the scene's nodes asynchronously, as `find_children` answers. */
async function renderAnswered(body: string) {
  renderWithScene(sceneWith(body));
  await waitForAnswer();
}

/** The first read loads the ported methods, which a busy test worker can take over a second for. */
async function waitForAnswer() {
  await waitFor(() => expect(titleOf(sky())).not.toMatch(/Checking the scene/), { timeout: 5000 });
}

const sun = () => screen.getByLabelText('Preview Sun') as HTMLInputElement;
const sky = () => screen.getByLabelText('Preview Sky') as HTMLInputElement;
const titleOf = (toggle: HTMLInputElement) => toggle.closest('label')?.getAttribute('title');
const SUN_YIELDED = 'Scene contains DirectionalLight3D. Preview disabled.';
const SKY_YIELDED = 'Scene contains WorldEnvironment. Preview disabled.';

describe('preview lighting toggles', () => {
  it('holds both previews disabled until the scene read lands, so no first frame shows a wrong state', async () => {
    renderWithScene(sceneWith('\n[node name="Sun" type="DirectionalLight3D" parent="."]\n'));
    expect(sun().disabled).toBe(true);
    expect(sky().disabled).toBe(true);
    expect(titleOf(sky())).toMatch(/Checking the scene/);

    await waitForAnswer();

    expect(titleOf(sun())).toBe(SUN_YIELDED);
    expect(sky().disabled).toBe(false);
  });

  it('offers both, checked, for a scene that supplies neither', async () => {
    await renderAnswered('\n[node name="Cube" type="MeshInstance3D" parent="."]\n');
    expect(sun().checked).toBe(true);
    expect(sun().disabled).toBe(false);
    expect(sky().checked).toBe(true);
    expect(sky().disabled).toBe(false);
  });

  it('turns the preview sun off and on again', async () => {
    await renderAnswered('\n[node name="Cube" type="MeshInstance3D" parent="."]\n');
    fireEvent.click(sun());
    expect(sun().checked).toBe(false);
    // The sky is a separate control and must not have followed.
    expect(sky().checked).toBe(true);
    fireEvent.click(sun());
    expect(sun().checked).toBe(true);
  });

  it('disables the sun — and only the sun — for a scene with a DirectionalLight3D', async () => {
    renderWithScene(sceneWith('\n[node name="Sun" type="DirectionalLight3D" parent="."]\n'));
    await vi.waitFor(() => expect(titleOf(sun())).toBe(SUN_YIELDED));
    expect(sun().checked).toBe(false);
    expect(sky().disabled).toBe(false);
    expect(sky().checked).toBe(true);
  });

  it('disables the sky — and only the sky — for a scene with a WorldEnvironment', async () => {
    renderWithScene(sceneWith('\n[node name="WorldEnvironment" type="WorldEnvironment" parent="."]\n'));
    await vi.waitFor(() => expect(titleOf(sky())).toBe(SKY_YIELDED));
    expect(sky().checked).toBe(false);
    expect(sun().disabled).toBe(false);
    expect(sun().checked).toBe(true);
  });

  it('says why a preview is unavailable', async () => {
    renderWithScene(sceneWith('\n[node name="Sun" type="DirectionalLight3D" parent="."]\n'));
    await vi.waitFor(() =>
      expect(sun().closest('label')?.getAttribute('title')).toMatch(/contains DirectionalLight3D/)
    );
  });

  // node_3d_editor_plugin.cpp:9322 counts every node below the edited scene's viewport, the root too.
  it('disables the sun for a scene whose root node is the DirectionalLight3D', async () => {
    renderWithScene(openScene({ source: SUN_SCENE, provider: NO_FILES }));
    await vi.waitFor(() => expect(titleOf(sun())).toBe(SUN_YIELDED));
  });

  it('disables the sun for a DirectionalLight3D inside a SubViewport', async () => {
    renderWithScene(
      sceneWith(
        '\n[node name="View" type="SubViewport" parent="."]\n\n[node name="Sun" type="DirectionalLight3D" parent="View"]\n'
      )
    );
    await vi.waitFor(() => expect(titleOf(sun())).toBe(SUN_YIELDED));
  });

  it('disables the sun for a DirectionalLight3D inside an instanced scene', async () => {
    const provider: ResourceProvider = {
      loadResource: async (path) => (path === 'res://lamp.tscn' ? LAMP_SCENE : null),
    };
    const scene = openScene({
      source: `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://lamp.tscn" id="1"]

[node name="Root" type="Node3D"]

[node name="Lamp" parent="." instance=ExtResource("1")]
`,
      provider,
    });
    renderWithScene(scene);
    await vi.waitFor(() => expect(titleOf(sun())).toBe(SUN_YIELDED));
  });

  it('gives the sun back once an edit removes the scene’s DirectionalLight3D', async () => {
    const scene = sceneWith('\n[node name="Sun" type="DirectionalLight3D" parent="."]\n');
    renderWithScene(scene);
    await vi.waitFor(() => expect(titleOf(sun())).toBe(SUN_YIELDED));
    act(() => scene.setSource('[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n'));
    await vi.waitFor(() => expect(sun().disabled).toBe(false));
  });

  it('hides both in 2D — there is no 3D lighting to preview', () => {
    render(
      <ViewportModeProvider initialMode="2D">
        <ViewportToolbar view={null} scene={plainScene()} hasScene />
      </ViewportModeProvider>
    );
    // Open, since a closed popover lacks them either way.
    openDisplayMenu();
    expect(screen.queryByLabelText('Preview Sun')).toBeNull();
    expect(screen.queryByLabelText('Preview Sky')).toBeNull();
  });
});
