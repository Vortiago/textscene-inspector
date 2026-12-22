import { TscnParser } from '../parser/TscnParser.js';
import { withParseWarnings } from '../parser/parseWarnings.js';
import { tscnSceneToParsedScene, buildSceneGraph } from '../core/SceneGraph.js';
import type { SceneGraph } from '../core/SceneGraph.js';
import type { TscnScene } from '../parser/types.js';
import { isGltfPath } from '../godot/import/gltf.js';
import type { ResourceProvider } from '../resources/ResourceProvider.js';
import { RES_SCHEME } from '../resources/resPath.js';
import {
  resolveSceneResourcePaths,
  synthesiseGLBScene,
} from '../resources/processors/createSceneProcessor.js';

export const DEFAULT_ROOT_SCENE_PATH = 'res://__inline__.tscn';

export interface ParseResult {
  sceneGraph: SceneGraph | null;
  error: string | null;
}

export function parseTscnContent(content: string, file?: string, provider?: ResourceProvider): ParseResult {
  return parseSceneSource(content, file, provider);
}

/** Keeps a file graph for a refused source that has no graph to draw. */
export function parseSceneSource(
  content: string | null,
  file?: string,
  provider?: ResourceProvider,
  keepFileGraph?: (graph: SceneGraph) => void
): ParseResult {
  if (content === null) return { sceneGraph: null, error: null };
  return withParseWarnings(file ?? DEFAULT_ROOT_SCENE_PATH, () =>
    parseSceneText(content, file, provider, keepFileGraph)
  );
}

function parseSceneText(
  content: string,
  file: string | undefined,
  provider: ResourceProvider | undefined,
  keepFileGraph: ((graph: SceneGraph) => void) | undefined
): ParseResult {
  const rootScenePath = file ?? DEFAULT_ROOT_SCENE_PATH;
  // A .glb/.gltf is not TSCN text, so one GLBSceneRoot stands in and fetches the bytes itself.
  if (isGltfPath(rootScenePath)) {
    return { sceneGraph: graphOf(rootScenePath, synthesiseGLBScene(rootScenePath)), error: null };
  }
  if (!content && !keepFileGraph) return { sceneGraph: null, error: null };
  try {
    const parser = new TscnParser();
    const tscnScene = parser.parse(content, file);

    const error =
      tscnScene.nodes.length === 0 && content.trim().length > 0
        ? 'Parser could not extract any nodes from the content. The file may be malformed.'
        : null;
    const draws = content.length > 0 && error === null;
    if (!draws && !(keepFileGraph && tscnScene.headingStop)) return { sceneGraph: null, error };

    const scene =
      file !== undefined && (provider?.resolveDeclaredPath || file.startsWith(RES_SCHEME))
        ? resolveSceneResourcePaths(tscnScene, file, provider)
        : tscnScene;
    const sceneGraph = graphOf(rootScenePath, scene);
    if (!draws) keepFileGraph?.(sceneGraph);
    return { sceneGraph: draws ? sceneGraph : null, error };
  } catch (err) {
    return { sceneGraph: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function graphOf(rootScenePath: string, tscnScene: TscnScene): SceneGraph {
  return buildSceneGraph(tscnSceneToParsedScene(rootScenePath, tscnScene));
}
