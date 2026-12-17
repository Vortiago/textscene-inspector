import { Canvas } from '@react-three/fiber';
import { usePreviewFrameloop } from '../contexts/PreviewVisibilityContext.js';
import { CANVAS_RENDERER_GL, CANVAS_RENDERER_PROPS } from '../canvasRenderer/canvasRendererProps.js';
import { CanvasRendererScope } from '../canvasRenderer/CanvasRendererScope.js';
import { StageRoot } from '../StageRoot.js';
import { GameViewContents } from './GameViewContents.js';
import { FirstLoadHold } from '../firstLoad/FirstLoadHold.js';
import { RunningGameScope } from '../contexts/EditorHintContext.js';

export function GameView({ className }: { className?: string }) {
  const frameloop = usePreviewFrameloop();
  return (
    <StageRoot className={className}>
      <Canvas {...CANVAS_RENDERER_PROPS} gl={CANVAS_RENDERER_GL} frameloop={frameloop}>
        <GameCanvasContents />
      </Canvas>
    </StageRoot>
  );
}

/** What the game view's canvas holds, on the page's thread or in a render worker. */
export function GameCanvasContents() {
  return (
    <>
      <FirstLoadHold />
      <RunningGameScope>
        <CanvasRendererScope>
          <GameViewContents />
        </CanvasRendererScope>
      </RunningGameScope>
    </>
  );
}
