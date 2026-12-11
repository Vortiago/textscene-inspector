import { useEffect, useState, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { installPreviewerShadowPass } from '../previewerShadowPass.js';
import { AnimatedTextureContext } from '../../resources/textures/animatedtexture/context.js';
import { AnimatedTexturePlayers } from '../../resources/textures/animatedtexture/players.js';
import { AnimatedTextureFrameSources } from '../../resources/textures/animatedtexture/FrameSources.js';
import { SharedTextureRelease } from '../sharedTexture.js';
import { FrameProfiler } from '../frameProfile/FrameProfiler.js';
import { SoftwareRenderingProbe } from '../softwareRendering/SoftwareRenderingProbe.js';
import { TiledUploadDriver } from '../tiledUpload/TiledUploadDriver.js';
import { ViewportPassOrchestrator } from '../contexts/ViewportPassRegistryContext.js';
import { ShaderTimeFrame } from '../shaderTime/canvasShaderTime.js';
import { ShaderGlobalsScope } from '../shaderGlobals/ShaderGlobalsScope.js';

// In the contents, as the test renderer mounts no `<Canvas>`.
export function CanvasRendererScope({ children }: { children: ReactNode }) {
  const [players] = useState(() => new AnimatedTexturePlayers());
  const renderer = useThree((state) => state.gl);
  useEffect(() => {
    const canvas = renderer.domElement;
    canvas.addEventListener('webglcontextrestored', players.resetRenderer);
    return () => canvas.removeEventListener('webglcontextrestored', players.resetRenderer);
  }, [renderer, players]);
  useEffect(() => installPreviewerShadowPass(renderer), [renderer]);
  return (
    <AnimatedTextureContext.Provider value={players}>
      <SharedTextureRelease />
      <ShaderTimeFrame />
      <FrameProfiler />
      <SoftwareRenderingProbe />
      <TiledUploadDriver>
        <AnimatedTextureFrameSources players={players} />
        <ShaderGlobalsScope>{children}</ShaderGlobalsScope>
        <ViewportPassOrchestrator />
      </TiledUploadDriver>
    </AnimatedTextureContext.Provider>
  );
}
