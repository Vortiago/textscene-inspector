import { TscnParser } from '../parser/TscnParser.js';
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
  return parseSource(content, file, provider, false).result;
}

interface ParsedSceneSource {
  readonly result: ParseResult;
  readonly fileGraph?: SceneGraph;
}

export function parseSceneSource(
  content: string | null,
  file?: string,
  provider?: ResourceProvider
): ParsedSceneSource {
  if (content === null) return { result: { sceneGraph: null, error: null } };
  return parseSource(content, file, provider, true);
}

function parseSource(
  content: string,
  file: string | undefined,
  provider: ResourceProvider | undefined,
  keepsStoppedText: boolean
): ParsedSceneSource {
  const rootScenePath = file ?? DEFAULT_ROOT_SCENE_PATH;
  // A .glb/.gltf is not TSCN text, so one GLBSceneRoot stands in and fetches the bytes itself.
  if (isGltfPath(rootScenePath)) {
    const sceneGraph = graphOf(rootScenePath, synthesiseGLBScene(rootScenePath));
    return { result: { sceneGraph, error: null } };
  }
  if (!content && !keepsStoppedText) return { result: { sceneGraph: null, error: null } };
  try {
    const parser = new TscnParser();
    const tscnScene = parser.parse(content);

    const error =
      tscnScene.nodes.length === 0 && content.trim().length > 0
        ? 'Parser could not extract any nodes from the content. The file may be malformed.'
        : null;
    const draws = content.length > 0 && error === null;
    if (!draws && !(keepsStoppedText && tscnScene.headingStop))
      return { result: { sceneGraph: null, error } };

    const scene =
      file !== undefined && (provider?.resolveDeclaredPath || file.startsWith(RES_SCHEME))
        ? resolveSceneResourcePaths(tscnScene, file, provider)
        : tscnScene;
    const sceneGraph = graphOf(rootScenePath, scene);
    if (draws) return { result: { sceneGraph, error } };
    return { result: { sceneGraph: null, error }, fileGraph: sceneGraph };
  } catch (err) {
    return {
      result: { sceneGraph: null, error: err instanceof Error ? err.message : String(err) },
    };
  }
}

function graphOf(rootScenePath: string, tscnScene: TscnScene): SceneGraph {
  return buildSceneGraph(tscnSceneToParsedScene(rootScenePath, tscnScene));
}
