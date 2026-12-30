import { useMemo, useRef } from 'react';
import { useByValue } from '../../../r3f/hooks/useByValue';
import { sameData } from '../../../utils/sameData';
import { useFrame } from '@react-three/fiber';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { CanvasMeshBody } from '../../../r3f/canvasMesh/CanvasMeshBody';
import { useDrawnSpritePlacement } from '../../../r3f/hooks/useDrawnSpritePlacement';
import { animatedSprite2DRectRegion } from './rectRegion';
import { useCanvasMeshTexture } from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import { useSpriteQuad } from '../../../r3f/canvasMesh/spriteQuad';
import { frameSizePx, WHOLE_FRAME } from '../../../r3f/spriteFrame';
import { useIsActivePath, usePlayerTransport } from '../../../r3f/contexts/AnimationTransportContext';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { stepPlayback } from '../../../r3f/animation/stepPlayback';
import { loopsUnderOverride } from '../../../r3f/animation/loopOverride';
import { usePlayerRegistration } from '../../../r3f/animation/usePlayerRegistration';
import { useNodeResource } from '../../../resources/reading';
import { SPRITE_FRAMES } from '../../../resources/textures/spriteframes/kind';
import { clipDuration, frameAtTime, loopedTime } from '../../../resources/textures/spriteframes/playback';
import { useLoadedSprite } from '../../../resources/textures/spriteframes/useLoadedSprite';
import { isBackward } from '../../../scene/playback/playbackTarget';
import { usePublishEditRect } from '../../../r3f/editRect/editRects';
import { animatedSprite2DEditRect } from './editRect';
import type { AnimatedSprite2DProperties } from './types';
import { useFrameState } from '../../../r3f/frameState/useFrameState';

export function AnimatedSprite2D({ node, children }: NodeComponentProps) {
  const props = node.properties as AnimatedSprite2DProperties;

  // Every animation the SpriteFrames declares, not only the authored one: the
  // transport lets the user pick any clip.
  const { value: resolved } = useNodeResource(props.sprite_frames, SPRITE_FRAMES);
  const spriteFrames = resolved?.hasAuthoredAnimations ? resolved.animations : null;
  const clips = useMemo(() => {
    if (!spriteFrames) return null;
    const animations = [...spriteFrames.values()];
    return {
      clips: [...spriteFrames.keys()],
      durations: Object.fromEntries(animations.map((a) => [a.name, clipDuration(a)])),
      loops: Object.fromEntries(animations.map((a) => [a.name, a.loop])),
    };
  }, [spriteFrames]);

  // In the editor, this sprite owns the transport only while it is the node selected in the tree.
  const nodePath = useNodePath();
  const transport = usePlayerTransport(nodePath);
  const isActive = useIsActivePath(nodePath);

  // The animation the node holds pre-selects the Animation tab's clip.
  const { registerPlayer } = transport;
  const { speed_scale: speedScale } = props;
  const writtenSprite = useLoadedSprite(node.rawProperties);
  const loaded = spriteFrames ? writtenSprite : null;
  const heldAnimation = loaded?.animation || undefined;
  usePlayerRegistration(
    registerPlayer,
    isActive && clips ? { ...clips, autoplay: heldAnimation, speedScale } : null
  );

  // Unselected, the node's own clip shows, and nothing where the frames lack it.
  const effectiveState = isActive ? transport.playState : 'stopped';
  const currentAnim =
    (isActive ? spriteFrames?.get(transport.selectedClip ?? loaded?.animation ?? '') : loaded?.clip()) ??
    null;

  // Playing or paused, `playbackFrame` follows the transport playhead. Stopped shows the loaded frame.
  const [playbackFrame, setPlaybackFrame] = useFrameState(0);
  const { time: transportTime, reportTime } = transport;
  // No Clip playback: that module samples THREE clips, and a sprite swaps a texture (ADR-0015).
  const prevStateRef = useRef(effectiveState);
  const prevAnimRef = useRef<string | null>(null);
  const prevTimeRef = useRef(0);
  const prevSeeksRef = useRef(transport.seeks);
  const prevPlaysRef = useRef(transport.plays);
  const lastPlayingTimeRef = useRef(0);

  useFrame((_, delta) => {
    if (!currentAnim) return;

    const isPlay = transport.plays !== prevPlaysRef.current;
    const step = stepPlayback({
      prevState: prevStateRef.current,
      state: effectiveState,
      needsSample: transportTime !== prevTimeRef.current,
      // Treat an animation change as a "clip changed" so resume fires.
      clipChanged: currentAnim.name !== prevAnimRef.current,
      isPlayheadSet: transport.seeks !== prevSeeksRef.current,
    });
    prevSeeksRef.current = transport.seeks;
    prevPlaysRef.current = transport.plays;

    if (step.flushTime) {
      reportTime(lastPlayingTimeRef.current, { immediate: true });
    }

    switch (step.command) {
      case 'ensure-playing': {
        const dur = clipDuration(currentAnim);
        // Re-seed the local clock on a fresh entry into playing or a clip switch.
        const from = step.resume ? transportTime : lastPlayingTimeRef.current;
        // A negative speed runs back (animated_sprite_2d.cpp:201), and a loop wraps past either end.
        const speed = transport.playbackSpeed * speedScale;
        const loops = loopsUnderOverride(transport.loopOverride, currentAnim.loop);
        // animated_sprite_2d.cpp:510
        const startsAgain = isPlay && !loops && !isBackward(speed) && from >= dur;
        const base = startsAgain ? 0 : from;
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
        // Stopped: the loaded frame shows below, so nothing drives here.
        break;
      }
    }

    prevStateRef.current = effectiveState;
    prevAnimRef.current = currentAnim.name;
    prevTimeRef.current = transportTime;
  });

  const frameCount = currentAnim?.frames.length ?? 0;
  const rawFrame = effectiveState === 'stopped' ? (loaded?.frame ?? 0) : playbackFrame;
  // Godot clamps an out-of-range frame to the last rather than blanking.
  const frame = frameCount > 0 ? Math.min(Math.max(rawFrame, 0), frameCount - 1) : 0;
  const frameReference = currentAnim?.frames[frame] ?? null;

  const texture = useCanvasMeshTexture(props, {
    reference: frameReference,
    spriteFrame: WHOLE_FRAME,
    redraw: useByValue(
      [frame, currentAnim?.name, props.centered, props.offset, props.flip_h, props.flip_v],
      sameData
    ),
  });
  const frameSize = useMemo(() => frameSizePx(texture.size, WHOLE_FRAME), [texture.size]);
  const placed = useDrawnSpritePlacement(props, frameSize);
  const surfaces = useSpriteQuad(placed, frameSize);
  usePublishEditRect(
    animatedSprite2DEditRect(frameReference ? texture.size : undefined, props.centered, props.offset)
  );
  const shaderRegion = useMemo(
    () => (texture.size ? animatedSprite2DRectRegion(placed, texture.size) : undefined),
    [placed, texture.size]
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
