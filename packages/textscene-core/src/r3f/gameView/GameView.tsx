import { Canvas } from '@react-three/fiber';
import { CANVAS_RENDERER_PROPS } from '../canvasRenderer/canvasRendererProps.js';
import { useStageCanvas } from '../viewStage/viewStage.js';
import { CanvasRendererScope } from '../canvasRenderer/CanvasRendererScope.js';
import { StageRoot } from '../StageRoot.js';
import { GameViewContents } from './GameViewContents.js';
import { FirstLoadHold } from '../firstLoad/FirstLoadHold.js';
import { RunningGameScope } from '../contexts/EditorHintContext.js';
import { GameSettingsProvider } from '../contexts/ProjectSettingsContext.js';

export function GameView({ className }: { className?: string }) {
  const stage = useStageCanvas('in-game');
  return (
    <StageRoot className={className}>
      <Canvas {...CANVAS_RENDERER_PROPS} {...stage}>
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
        <GameSettingsProvider>
          <CanvasRendererScope>
            <GameViewContents />
          </CanvasRendererScope>
        </GameSettingsProvider>
      </RunningGameScope>
    </>
  );
}
