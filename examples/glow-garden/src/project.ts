import { openScene, type ResourceProvider, type Scene } from '@textscene/renderer';

const TEXT_FILE = /\.(tscn|tres|godot|import)$/;

export const provider: ResourceProvider = {
  async loadResource(path) {
    // The Godot project ships beside the page, so each `res://` path is a file under `game/`.
    const response = await fetch(new URL(`game/${path.slice('res://'.length)}`, document.baseURI));
    if (!response.ok) return null;
    return TEXT_FILE.test(path) ? response.text() : response.arrayBuffer();
  },
};

/** Opens a scene file of the project, as `change_scene_to_file` loads one. */
export async function openSceneFile(path: string): Promise<Scene> {
  const source = await provider.loadResource(path);
  if (typeof source !== 'string') throw new Error(`expected the text of ${path}, got no file`);
  return openScene({ source, provider, rootScenePath: path });
}
