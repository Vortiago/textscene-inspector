/**
 * Multi-file upload through the file input and drag-and-drop: the root-most scene wins in
 * any file order, other files fulfil missing res:// rows on repeated drops, and a drop with
 * no .tscn fulfils rows instead of erroring. It spies on `addUploadedFile`, the seam
 * `handleFilesUpload` calls, with the rest of the pipeline real.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

// The stub scene reads no file, so a test injects missing files through the scene's files.
const missingPathsOverride = vi.hoisted(() => ({
  current: null as ReadonlySet<string> | null,
}));

/** A missing file the scene's root reads, as `scene.files()` gives it. */
const missingFile = (path: string) => ({
  path,
  type: 'Texture2D',
  state: 'missing' as const,
  owners: ['res://main.tscn'],
  reason: { chain: [path], cause: 'missing' as const, addresses: [] },
  addresses: [],
});

vi.mock('@textscene/renderer', async () => {
  const real = await vi.importActual<typeof import('@textscene/renderer')>('@textscene/renderer');
  return {
    ...real,
    openScene: (options: Parameters<typeof real.openScene>[0]) => {
      const scene = real.openScene(options);
      const files = scene.files;
      // One array per override, as `files()` gives the same array while nothing changes.
      let given: { override: ReadonlySet<string>; files: ReturnType<typeof files> } | null = null;
      scene.files = () => {
        const override = missingPathsOverride.current;
        if (!override) return files();
        if (given?.override !== override) given = { override, files: [...override].map(missingFile) };
        return given.files;
      };
      return scene;
    },
  };
});

import { Linter } from '@textscene/core/linter';
import { R3FApp } from './r3f-main';
import { WebResourceProvider } from './providers/WebResourceProvider';

const STUB_TSCN = `[gd_scene load_steps=1 format=3]

[node name="StubRoot" type="Node3D"]
`;

const SCENE_WITH_TEXTURE = `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="res://textures/player.png" id="1_abc"]

[node name="MultiUploadRoot" type="Node3D"]
`;

// Parent scene references child.tscn and a background texture.
const PARENT_SCENE = `[gd_scene load_steps=3 format=3]

[ext_resource type="PackedScene" path="res://scenes/child.tscn" id="1_abc"]
[ext_resource type="Texture2D" path="res://textures/bg.png" id="2_def"]

[node name="ParentRoot" type="Node3D"]
`;

// Child scene referenced by the parent.
const CHILD_SCENE = `[gd_scene load_steps=1 format=3]

[ext_resource type="Texture2D" path="res://textures/child_tex.png" id="1_xyz"]

[node name="ChildRoot" type="Node3D"]
`;

function resetPersistence() {
  try {
    globalThis.localStorage.clear();
  } catch {
    // happy-dom can throw here, and clearing storage is optional.
  }
  window.history.replaceState(null, '', '/');
}

function mockFetch() {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: true,
    text: () => Promise.resolve(STUB_TSCN),
  } as unknown as Response) as unknown as typeof fetch;
}

async function waitForScene(rootName = 'StubRoot') {
  await waitFor(() => {
    expect(screen.queryByText(rootName)).toBeTruthy();
  });
}

function dropFiles(files: File[]) {
  const target = screen.getByTestId('app-root');
  fireEvent.dragEnter(target, { dataTransfer: { files, types: ['Files'] } });
  fireEvent.dragOver(target, { dataTransfer: { files, types: ['Files'] } });
  fireEvent.drop(target, { dataTransfer: { files, types: ['Files'] } });
}

beforeEach(() => {
  resetPersistence();
  mockFetch();
});

afterEach(() => {
  missingPathsOverride.current = null;
  vi.restoreAllMocks();
});

describe('multi-file upload via the file input', () => {
  it('accepts multiple files at once', async () => {
    render(<R3FApp />);
    await waitForScene();

    const input = screen.getByTestId('upload-tscn-input') as HTMLInputElement;
    expect(input.multiple).toBe(true);
  });

  it('loads the scene and matches the accompanying file to its res:// path', async () => {
    const addUploadedFileSpy = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');

    render(<R3FApp />);
    await waitForScene();

    const sceneFile = new File([SCENE_WITH_TEXTURE], 'multi-scene.tscn', { type: 'text/plain' });
    const textureFile = new File(['fake-png-bytes'], 'player.png', { type: 'image/png' });
    const input = screen.getByTestId('upload-tscn-input') as HTMLInputElement;

    await act(async () => {
      fireEvent.change(input, { target: { files: [sceneFile, textureFile] } });
      await Promise.resolve();
    });

    await waitForScene('MultiUploadRoot');
    expect(screen.getByTestId('uploaded-tscn-label').textContent).toBe('multi-scene.tscn');

    expect(addUploadedFileSpy).toHaveBeenCalledWith('res://textures/player.png', textureFile);
  });

  it('registers relative Sprite2D and Panel dependencies at the addresses the dropped scene reads', async () => {
    const add = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');
    render(<R3FApp />);
    await waitForScene();

    const source = `[gd_scene format=3]
[ext_resource type="Texture2D" path="art/fill.png" id="image"]
[ext_resource type="StyleBoxFlat" path="skin.tres" id="style"]
[node name="RelativeDrop" type="Node2D"]
[node name="Sprite" type="Sprite2D" parent="."]
texture = ExtResource("image")
[node name="Panel" type="Panel" parent="."]
theme_override_styles/panel = ExtResource("style")`;
    const texture = new File(['png'], 'fill.png');
    const style = new File(['[gd_resource type="StyleBoxFlat" format=3]\n[resource]'], 'skin.tres');
    dropFiles([new File([source], 'main.tscn'), texture, style]);
    await waitForScene('RelativeDrop');
    expect(add).toHaveBeenCalledWith('res://art/fill.png', texture);
    expect(add).toHaveBeenCalledWith('res://skin.tres', style);
  });

  it('loads the scene alone when no accompanying file matches anything it references', async () => {
    const addUploadedFileSpy = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');

    render(<R3FApp />);
    await waitForScene();

    const sceneFile = new File([SCENE_WITH_TEXTURE], 'multi-scene.tscn', { type: 'text/plain' });
    const unrelatedFile = new File(['bytes'], 'unrelated.png', { type: 'image/png' });
    const input = screen.getByTestId('upload-tscn-input') as HTMLInputElement;

    await act(async () => {
      fireEvent.change(input, { target: { files: [sceneFile, unrelatedFile] } });
      await Promise.resolve();
    });

    await waitForScene('MultiUploadRoot');
    expect(addUploadedFileSpy).not.toHaveBeenCalled();
  });
});

describe('root-most scene pick (acceptance criteria)', () => {
  it('picks the parent scene regardless of drop order (reversed batch)', async () => {
    const addUploadedFileSpy = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');

    render(<R3FApp />);
    await waitForScene();

    const parentFile = new File([PARENT_SCENE], 'parent.tscn', { type: 'text/plain' });
    const childFile = new File([CHILD_SCENE], 'child.tscn', { type: 'text/plain' });
    const bgTexture = new File(['bg-bytes'], 'bg.png', { type: 'image/png' });

    // Drop with reversed file order: child first, then parent, then texture.
    // The root-most pick should still choose parent.tscn because child.tscn is
    // referenced by parent.tscn.
    const input = screen.getByTestId('upload-tscn-input') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [childFile, bgTexture, parentFile] },
      });
      await Promise.resolve();
    });

    await waitForScene('ParentRoot');
    expect(screen.getByTestId('uploaded-tscn-label').textContent).toBe('parent.tscn');
    // bg.png is a direct ExtResource of parent.tscn and should be uploaded.
    expect(addUploadedFileSpy).toHaveBeenCalledWith('res://textures/bg.png', bgTexture);
    // child.tscn is an ExtResource of parent, so it is uploaded as a resource too.
    expect(addUploadedFileSpy).toHaveBeenCalledWith('res://scenes/child.tscn', childFile);
  });
});

describe('no-.tscn drop fulfills missing rows', () => {
  it('fulfills a missing row on a texture-only drop (sub-scene dependency arriving later)', async () => {
    const addUploadedFileSpy = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');

    // The loaded scene's sub-scene reported this texture missing.
    missingPathsOverride.current = new Set(['res://textures/child_tex.png']);

    render(<R3FApp />);
    await waitForScene();

    const textureFile = new File(['bytes'], 'child_tex.png', { type: 'image/png' });
    await act(async () => {
      dropFiles([textureFile]);
    });

    await waitFor(() => {
      expect(addUploadedFileSpy).toHaveBeenCalledWith('res://textures/child_tex.png', textureFile);
    });
    // Fulfilled, not errored, and the active scene is untouched.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('StubRoot')).toBeTruthy();
  });

  it('re-lints the Source pane once the upload lands, since a cross-file rule may read it', async () => {
    const linted: string[] = [];
    const realSession = Linter.prototype.session;
    vi.spyOn(Linter.prototype, 'session').mockImplementation(function (this: Linter) {
      const session = realSession.call(this);
      const lint = session.lint.bind(session);
      session.lint = (content, provider) => {
        linted.push(content);
        return lint(content, provider);
      };
      return session;
    });
    missingPathsOverride.current = new Set(['res://textures/child_tex.png']);

    render(<R3FApp />);
    await waitForScene();
    await waitFor(() => expect(linted.length).toBeGreaterThan(0));
    const lintsBefore = linted.length;

    await act(async () => {
      dropFiles([new File(['bytes'], 'child_tex.png', { type: 'image/png' })]);
    });

    await waitFor(() => expect(linted.length).toBeGreaterThan(lintsBefore));
    expect(linted.at(-1)).toBe(linted[lintsBefore - 1]);
  });

  it('surfaces the no-match error when dropping a texture with no missing rows', async () => {
    render(<R3FApp />);
    await waitForScene();

    // A texture with no .tscn and no missing rows yet errors.
    const textureFile = new File(['bytes'], 'player.png', { type: 'image/png' });
    await act(async () => {
      dropFiles([textureFile]);
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeTruthy();
    });
    // The previously-loaded scene must still be showing (hold last valid).
    expect(screen.queryByText('StubRoot')).toBeTruthy();
  });

  it('repeated texture-only drop surfaces no-match error when nothing matches missing list', async () => {
    const addUploadedFileSpy = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');

    render(<R3FApp />);
    await waitForScene();

    // First: load a scene with a texture so there are missing rows.
    const sceneFile = new File([SCENE_WITH_TEXTURE], 'with-texture.tscn', { type: 'text/plain' });
    const input = screen.getByTestId('upload-tscn-input') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [sceneFile] } });
      await Promise.resolve();
    });
    await waitForScene('MultiUploadRoot');

    // An unrelated texture (not player.png) errors, since nothing matches.
    await act(async () => {
      dropFiles([new File(['bytes'], 'unrelated.png', { type: 'image/png' })]);
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeTruthy();
    });
    expect(addUploadedFileSpy).not.toHaveBeenCalled();
  });
});

describe('a dropped file that the project names as its override file', () => {
  const PROJECT = '[application]\nconfig/project_settings_override="res://settings/game.txt"\n';
  const named = () => new File(['[gui]\n'], 'game.txt', { type: 'text/plain' });
  const project = () => new File([PROJECT], 'project.godot');

  async function dropInApp(...drops: File[][]) {
    const addUploadedFile = vi.spyOn(WebResourceProvider.prototype, 'addUploadedFile');
    render(<R3FApp />);
    await waitForScene();
    for (const files of drops) await act(async () => dropFiles(files));
    return addUploadedFile;
  }

  it('lands at its path beside the project file of the same drop', async () => {
    const file = named();
    const addUploadedFile = await dropInApp([file, project()]);
    await waitFor(() => expect(addUploadedFile).toHaveBeenCalledWith('res://settings/game.txt', file));
  });

  it('lands at its path after the project file of an earlier drop', async () => {
    const file = named();
    const addUploadedFile = await dropInApp([project()], [file]);
    await waitFor(() => expect(addUploadedFile).toHaveBeenCalledWith('res://settings/game.txt', file));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lands at its path beside the scene and the project file of the same drop', async () => {
    const file = named();
    const scene = new File([SCENE_WITH_TEXTURE], 'with-texture.tscn', { type: 'text/plain' });
    const addUploadedFile = await dropInApp([file, scene, project()]);
    await waitFor(() => expect(addUploadedFile).toHaveBeenCalledWith('res://settings/game.txt', file));
  });

  it('lands nowhere when another scene replaces its own before the project file is read', async () => {
    let answer = (_text: string) => {};
    const slow = project();
    vi.spyOn(slow, 'text').mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const next = new File([STUB_TSCN.replace('StubRoot', 'NextRoot')], 'next.tscn', { type: 'text/plain' });
    const file = named();
    const addUploadedFile = await dropInApp([file, slow], [next]);
    await waitForScene('NextRoot');

    await act(async () => answer(PROJECT));
    expect(addUploadedFile).toHaveBeenCalledWith('res://project.godot', slow);
    expect(addUploadedFile).not.toHaveBeenCalledWith('res://settings/game.txt', file);
  });

  it('leaves the other files of the drop matched when the project file cannot be read', async () => {
    const scene = new File([SCENE_WITH_TEXTURE], 'with-texture.tscn', { type: 'text/plain' });
    const texture = new File(['bytes'], 'player.png', { type: 'image/png' });
    const unreadable = project();
    vi.spyOn(unreadable, 'text').mockRejectedValue(new DOMException('gone', 'NotReadableError'));
    const addUploadedFile = await dropInApp([named(), scene, texture, unreadable]);
    await waitFor(() => expect(addUploadedFile).toHaveBeenCalledWith('res://textures/player.png', texture));
  });
});
