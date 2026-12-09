import { useEffect, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { installPreviewerShadowPass } from '../previewerShadowPass.js';
import { SharedTextureRelease } from '../sharedTexture.js';
import { FrameProfiler } from '../frameProfile/FrameProfiler.js';
import { SoftwareRenderingProbe } from '../softwareRendering/SoftwareRenderingProbe.js';
import { TiledUploadDriver } from '../tiledUpload/TiledUploadDriver.js';
import { ViewportPassOrchestrator } from '../contexts/ViewportPassRegistryContext.js';
import { ShaderTimeFrame } from '../shaderTime/canvasShaderTime.js';
import { ShaderGlobalsScope } from '../shaderGlobals/ShaderGlobalsScope.js';

// In the contents, as the test renderer mounts no `<Canvas>`.
export function CanvasRendererScope({ children }: { children: ReactNode }) {
  const renderer = useThree((state) => state.gl);
  useEffect(() => installPreviewerShadowPass(renderer), [renderer]);
  return (
    <>
      <SharedTextureRelease />
      <ShaderTimeFrame />
      <FrameProfiler />
      <SoftwareRenderingProbe />
      <TiledUploadDriver>
        <ShaderGlobalsScope>{children}</ShaderGlobalsScope>
        <ViewportPassOrchestrator />
      </TiledUploadDriver>
    </>
  );
}
