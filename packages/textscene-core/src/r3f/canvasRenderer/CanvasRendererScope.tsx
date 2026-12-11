import { useEffect, useState, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { AnimatedTextureContext } from '../../resources/textures/animatedtexture/context.js';
import { AnimatedTexturePlayers } from '../../resources/textures/animatedtexture/players.js';
import { AnimatedTextureFrameSources } from '../../resources/textures/animatedtexture/FrameSources.js';
import { installShadowPass } from '../shadowPass.js';
import { SharedTextureRelease } from '../sharedTexture.js';
import { FrameProfiler } from '../frameProfile/FrameProfiler.js';
import { SoftwareRenderingProbe } from '../softwareRendering/SoftwareRenderingProbe.js';
import { TiledUploadDriver } from '../tiledUpload/TiledUploadDriver.js';
import { ViewportPassOrchestrator } from '../contexts/ViewportPassRegistryContext.js';

// In the contents, as the test renderer mounts no `<Canvas>`.
export function CanvasRendererScope({ children }: { children: ReactNode }) {
  const [players] = useState(() => new AnimatedTexturePlayers());
  const renderer = useThree((state) => state.gl);
  useEffect(() => {
    const canvas = renderer.domElement;
    canvas.addEventListener('webglcontextrestored', players.resetRenderer);
    return () => canvas.removeEventListener('webglcontextrestored', players.resetRenderer);
  }, [renderer, players]);
  useEffect(() => installShadowPass(renderer), [renderer]);
  return (
    <AnimatedTextureContext.Provider value={players}>
      <SharedTextureRelease />
      <FrameProfiler />
      <SoftwareRenderingProbe />
      <TiledUploadDriver>
        <AnimatedTextureFrameSources players={players} />
        {children}
        <ViewportPassOrchestrator />
      </TiledUploadDriver>
    </AnimatedTextureContext.Provider>
  );
}
