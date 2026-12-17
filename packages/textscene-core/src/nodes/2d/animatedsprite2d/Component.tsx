import { useEffect, useMemo, useRef } from 'react';
import { useByValue } from '../../../r3f/hooks/useByValue';
import { sameData } from '../../../utils/sameData';
import { useFrame } from '@react-three/fiber';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { CanvasMeshBody } from '../../../r3f/canvasMesh/CanvasMeshBody';
import { animatedSprite2DRectRegion } from './rectRegion';
import { useCanvasMeshTexture } from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import { useSpriteQuad } from '../../../r3f/canvasMesh/spriteQuad';
import { frameSizePx, WHOLE_FRAME } from '../../../r3f/spriteFrame';
import { useIsActivePath, usePlayerTransport } from '../../../r3f/contexts/AnimationTransportContext';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { stepPlayback } from '../../../r3f/animation/stepPlayback';
import { loopsUnderOverride } from '../../../r3f/animation/loopOverride';
import { useFrameReference, useSpriteFrames } from '../../../resources/textures/spriteframes/useSpriteFrames';
import { clipDuration, frameAtTime, loopedTime } from '../../../resources/textures/spriteframes/playback';
import { animationAfterFrames } from '../../../resources/textures/spriteframes/heldAnimation';
import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation';
import { isBackward } from '../../../scene/playback/playbackTarget';
import type { SpriteFramesAnimation } from '../../../resources/textures/spriteframes/types';
import { usePublishEditRect } from '../../../r3f/editRect/editRects';
import { animatedSprite2DEditRect } from './editRect';
import type { AnimatedSprite2DProperties } from './types';
import { useFrameState } from '../../../r3f/frameState/useFrameState';

export function AnimatedSprite2D({ node, children }: NodeComponentProps) {
  const props = node.properties as AnimatedSprite2DProperties;

  // Every animation the SpriteFrames declares, not only the authored one: the
  // transport lets the user pick any clip.
  const { spriteFrames: resolved } = useSpriteFrames(props.sprite_frames);
  const spriteFrames = resolved?.hasAuthoredAnimations ? resolved.animations : null;
  const clipNames = useMemo(() => (spriteFrames ? [...spriteFrames.keys()] : []), [spriteFrames]);
  const durations = useMemo(
    () =>
      spriteFrames
        ? Object.fromEntries([...spriteFrames.values()].map((a) => [a.name, clipDuration(a)]))
        : {},
    [spriteFrames]
  );
  const loops = useMemo(
    () => (spriteFrames ? Object.fromEntries([...spriteFrames.values()].map((a) => [a.name, a.loop])) : {}),
    [spriteFrames]
  );

  // In the editor, this sprite owns the transport only while it is the node selected in the tree.
  const nodePath = useNodePath();
  const transport = usePlayerTransport(nodePath);
  const isActive = useIsActivePath(nodePath);

  // Register this sprite's clips with the transport while selected, so the
  // Animation tab lists them (the authored `animation` pre-selects).
  const { registerPlayer } = transport;
  const { speed_scale: speedScale } = props;
  const heldName = spriteFrames ? heldAnimation(spriteFrames, props) : null;
  useEffect(() => {
    if (!isActive || !spriteFrames) return;
    const autoplay = heldName ?? undefined;
    return registerPlayer({ clips: clipNames, durations, loops, autoplay, speedScale });
  }, [isActive, spriteFrames, clipNames, durations, loops, heldName, speedScale, registerPlayer]);

  // While selected, the transport's clip wins over the one the node holds.
  const effectiveState = isActive ? transport.playState : 'stopped';
  const shownName = isActive ? (transport.selectedClip ?? heldName) : heldName;
  const currentAnim = shownName === null ? null : (spriteFrames?.get(shownName) ?? null);

  // Playback advances `playbackFrame` from the transport playhead while
  // playing/paused. When stopped the authored `props.frame` is shown directly.
  const [playbackFrame, setPlaybackFrame] = useFrameState(0);
  const { time: transportTime, reportTime } = transport;
  // AnimatedSprite2D has no THREE action to read the live playhead from, so it
  // keeps its own clock. The reducer's `resume` flag re-seeds it from the transport
  // on a fresh play entry and on a clip switch.
  const prevStateRef = useRef(effectiveState);
  const prevAnimRef = useRef<string | null>(null);
  const prevTimeRef = useRef(0);
  const prevSeeksRef = useRef(transport.seeks);
  const lastPlayingTimeRef = useRef(0);

  useFrame((_, delta) => {
    if (!currentAnim) return;

    const step = stepPlayback({
      prevState: prevStateRef.current,
      state: effectiveState,
      prevTime: prevTimeRef.current,
      transportTime,
      liveTime: lastPlayingTimeRef.current,
      // Treat an animation change as a "clip changed" so resume fires.
      clipChanged: currentAnim.name !== prevAnimRef.current,
      isPlayheadSet: transport.seeks !== prevSeeksRef.current,
    });
    prevSeeksRef.current = transport.seeks;

    // Pause-edge flush. `liveTime` is always a number here, though
    // `stepPlayback` also accepts null.
    if (step.flushTime) {
      reportTime(lastPlayingTimeRef.current, { immediate: true });
    }

    switch (step.command) {
      case 'ensure-playing': {
        const dur = clipDuration(currentAnim);
        // Re-seed the local clock on a fresh entry into playing or a clip switch.
        const base = step.resume ? transportTime : lastPlayingTimeRef.current;
        // A negative speed runs back (animated_sprite_2d.cpp:201), and a loop wraps past either end.
        const speed = transport.playbackSpeed * speedScale;
        const loops = loopsUnderOverride(transport.loopOverride, currentAnim.loop);
        const t =
          dur > 0 && loops
            ? loopedTime(base + delta * speed, dur, isBackward(speed))
            : Math.min(Math.max(base + delta * speed, 0), dur);
        reportTime(t);
        lastPlayingTimeRef.current = t;
        // `t` is already wrapped or clamped to the clip, so its own loop flag has nothing left to wrap.
        const next = frameAtTime(currentAnim, t, isBackward(speed));
        setPlaybackFrame(next);
        break;
      }
      case 'seek':
      case 'hold-paused': {
        // Paused, no playing speed, so a boundary starts the next frame (animated_sprite_2d.cpp:394).
        const next = frameAtTime(currentAnim, transportTime, false);
        setPlaybackFrame(next);
        break;
      }
      case 'stop-and-restore':
      case 'none': {
        // Stopped: the authored props.frame shows below, so nothing drives here.
        break;
      }
    }

    prevStateRef.current = effectiveState;
    prevAnimRef.current = currentAnim.name;
    prevTimeRef.current = transportTime;
  });

  const frameCount = currentAnim?.frames.length ?? 0;
  const rawFrame = effectiveState === 'stopped' ? props.frame : playbackFrame;
  // Godot clamps an out-of-range frame to the last rather than blanking.
  const frame = frameCount > 0 ? Math.min(Math.max(rawFrame, 0), frameCount - 1) : 0;
  const frameRef = currentAnim?.frames[frame] ?? null;

  // Each frame resolves in the scene or .tres that owns the SpriteFrames.
  const texture = useCanvasMeshTexture(props, {
    reference: useFrameReference(resolved, frameRef),
    spriteFrame: WHOLE_FRAME,
    redraw: useByValue(
      [frame, currentAnim?.name, props.centered, props.offset, props.flip_h, props.flip_v],
      sameData
    ),
  });
  const frameSize = useMemo(() => frameSizePx(texture.size, WHOLE_FRAME), [texture.size]);
  const surfaces = useSpriteQuad(props, frameSize);
  usePublishEditRect(
    animatedSprite2DEditRect(frameRef ? texture.size : undefined, props.centered, props.offset)
  );
  const shaderRegion = useMemo(
    () => (texture.size ? animatedSprite2DRectRegion(props, texture.size) : undefined),
    [props, texture.size]
  );

  // No SpriteFrames, no animation or no frame texture draws nothing (`animated_sprite_2d.cpp:270-278`),
  // and so does a SpriteFrames or frame texture that is loading or failed.

  return (
    <CanvasMeshBody
      node={node}
      props={props}
      texture={texture}
      withoutTexture="nothing"
      surfaces={surfaces}
      shaderRegion={shaderRegion}
    >
      {children}
    </CanvasMeshBody>
  );
}

/** The animation the node holds once its texts apply: a name the frames lack draws nothing (:270-272). */
function heldAnimation(
  animations: ReadonlyMap<string, SpriteFramesAnimation>,
  { animation, isAnimationCleared }: AnimatedSprite2DProperties
): string {
  return animation ?? animationAfterFrames(animations, isAnimationCleared ? '' : DEFAULT_ANIMATION_NAME);
}
