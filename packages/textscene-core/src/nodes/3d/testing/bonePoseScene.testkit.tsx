import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseTscnContent } from '../../../scene/parseScene';
import type { SceneGraph } from '../../../core/SceneGraph';
import { DispatchedScene } from '../../../r3f/testing/DispatchedScene';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import type { ResourceLoader } from '../../../resources/ResourceLoader';
import {
  AnimatedBonePosesProvider,
  useAnimatedBonePoses,
} from '../../../r3f/contexts/AnimatedBonePosesContext';
import type { PushStore } from '../../../r3f/contexts/pushStore';
import type { BoneSample } from '../skeleton3d/poseSample';

function parsed(content: string): SceneGraph {
  const { sceneGraph, error } = parseTscnContent(content, 'res://main.tscn');
  if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
  return sceneGraph;
}

/** `content` drawn under the store of pushed bone poses once its loads settle, and a push on that store. */
export async function renderBonePoseScene(content: string, loader: ResourceLoader = loaderServing()) {
  let bonePoses: PushStore<BoneSample> | null = null;
  function Capture(): null {
    bonePoses = useAnimatedBonePoses();
    return null;
  }
  const renderer = await ReactThreeTestRenderer.create(
    <AnimatedBonePosesProvider>
      <Capture />
      <DispatchedScene sceneGraph={parsed(content)} loader={loader} />
    </AnimatedBonePosesProvider>
  );
  await settleLoads();
  const pushPose = (skeletonPath: string, pose: BoneSample | null) =>
    ReactThreeTestRenderer.act(async () => bonePoses!.set(skeletonPath, pose));
  return { renderer, pushPose };
}
