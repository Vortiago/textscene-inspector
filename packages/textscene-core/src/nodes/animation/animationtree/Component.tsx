/**
 * <AnimationTree>: an invisible node that drives another driver's clips through a blend tree or
 * state machine (ADR-0019). It renders an empty group, so it appears in the scene tree and its
 * children keep their transforms. It loads stopped, the user starts play, and stop or deselect
 * restores the authored pose.
 */

import { useEffect, useMemo } from 'react';
import { firstBy } from '@textscene/utils/byKey';
import { warn } from '@textscene/utils/logger';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../r3f/nodeTransform';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useAnimationTransport, useIsActivePath } from '../../../r3f/contexts/AnimationTransportContext';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { useAnimationDriver } from '../../../r3f/contexts/AnimationDriverContext';
import { leadClip } from '../../../r3f/animation/clipPlayback/blendProgram';
import { useClipPlayback } from '../../../r3f/animation/clipPlayback/useClipPlayback';
import { useClipRig } from '../../../r3f/animation/clipPlayback/useClipRig';
import { usePlayerRegistration } from '../../../r3f/animation/usePlayerRegistration';
import { useUniqueNamePaths } from '../../../r3f/useUniqueNames';
import { heldResource } from '../../../godot/scene/resourceLiteral';
import { resolveTreeRoot } from './treeResources';
import { evaluateTree } from './evaluateTree';
import { resolveAnimPlayerPath } from './resolveAnimPlayer';
import type { AnimationTreeProperties } from './types';

/** Why a tree plays nothing, whatever clips its driver holds. */
function unplayedReason(treeRoot: string | undefined, treeReason: string | null): string {
  // animation_tree.cpp:719
  if (!heldResource(treeRoot)) return 'has no tree_root';
  return treeReason ?? 'reaches no clip that the previewer reads';
}

export function AnimationTree({ node, children }: NodeComponentProps) {
  const properties = node.properties as AnimationTreeProperties;
  const { internalResources } = useSceneResources();
  const transport = useAnimationTransport();
  const nodePath = useNodePath();
  const isDriven = useIsActivePath(nodePath);

  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  // Resolve the tree and evaluate it at the authored `parameters/*` state, since a static
  // previewer has no game script driving the parameters. Both are pure, so the blend program is
  // stable across renders unless the scene or the parameters change.
  const evaluated = useMemo(
    () => evaluateTree(resolveTreeRoot(properties.tree_root, internalResources), properties.parameters),
    [properties.tree_root, properties.parameters, internalResources]
  );

  // Resolve `anim_player` to a node path and look up the driver there.
  const treeNames = useUniqueNamePaths(nodePath);
  const targetPath = useMemo(
    () => (nodePath === null ? null : resolveAnimPlayerPath(nodePath, properties.anim_player, treeNames)),
    [nodePath, properties.anim_player, treeNames]
  );
  const driver = useAnimationDriver(targetPath);

  const heldClips = useMemo(() => driver && new Set(driver.clips.map(({ name }) => name)), [driver]);
  // animation_mixer.cpp:1003
  const missingClip = useMemo(() => {
    if (!heldClips || driver?.hasUnreadClips) return null;
    return evaluated.reached.find((clip) => !heldClips.has(clip)) ?? null;
  }, [driver, heldClips, evaluated]);
  const program = useMemo(() => {
    if (missingClip !== null) return [];
    return heldClips ? evaluated.program.filter(({ clip }) => heldClips.has(clip)) : evaluated.program;
  }, [heldClips, missingClip, evaluated]);
  const stopReason = useMemo(() => {
    if (program.length > 0) return undefined;
    const reason = missingClip
      ? `reaches the clip "${missingClip}", which "${targetPath}" does not hold`
      : unplayedReason(properties.tree_root, evaluated.stopReason);
    return `"${node.name}" ${reason}, so it plays nothing`;
  }, [program, missingClip, targetPath, properties.tree_root, evaluated, node.name]);

  const isProcessing = isDriven && properties.active;
  useEffect(() => {
    if (isProcessing && stopReason) warn(`[AnimationTree] ${stopReason}`);
  }, [isProcessing, stopReason]);

  const lead = useMemo(() => leadClip(program), [program]);
  // The longest clip of the blend, because the lead clip can be shorter and would cut a seek short.
  const scrubberDuration = useMemo(() => {
    if (!driver) return 0;
    const clipsByName = firstBy(driver.clips, (clip) => clip.name);
    let max = 0;
    for (const { clip } of program) {
      const duration = clipsByName.get(clip)?.duration ?? 0;
      if (duration > max) max = duration;
    }
    return max;
  }, [program, driver]);

  const { registerPlayer } = transport;
  usePlayerRegistration(
    registerPlayer,
    isDriven
      ? {
          clips: lead ? [lead.clip] : [],
          durations: lead ? { [lead.clip]: scrubberDuration } : {},
          stopReason,
        }
      : null
  );

  // An empty program poses nothing, so a rig for it would announce a pose on each frame.
  const rig = useClipRig(program.length > 0 ? driver : null, properties.root_motion_track);
  useClipPlayback('AnimationTree', rig, {
    transport: isDriven ? transport : null,
    program,
    isActive: properties.active,
  });

  return (
    <group name={node.name} {...node3dGroupSpread(transform)} userData={{ nodeType: 'AnimationTree' }}>
      {children}
    </group>
  );
}
