import { useViewportMode } from '../ViewportMode/ViewportModeContext.js';
import type { ViewportMode } from '../../viewportMode.js';
import { memo, type Ref } from 'react';
import { TscnCanvas, type CanvasView } from '../../TscnCanvas.js';
import type { ViewStatus } from '../../viewStatus/viewStatus.js';
import type { Scene } from '../../../scene/openScene.js';
import type { EditorControlsHelp } from '../../editorView/controlsHelp.js';
import { GameStartNotes } from './GameStartNotes.js';
import { SwitchTo2DHint } from './SwitchTo2DHint.js';
import { useViewCamera } from './previewCamera.js';
import { useOutlinedNode, usePreviewSelection } from './previewSelection.js';
import { ViewportControlsHelp } from '../ViewportControlsHelp/ViewportControlsHelp.js';

interface ViewportAreaProps {
  scene: Scene;
  /** The mounted view's bindings, null until a view mounts. */
  controlsHelp: EditorControlsHelp | null;
  /** Hears each view's answers as it mounts, and null as it leaves. */
  viewRef: Ref<CanvasView>;
  onStatusChange: (status: ViewStatus) => void;
}

// A memo: the shell re-renders on each status its view reports, and the canvas would rebuild its tree.
export const ViewportArea = memo(function ViewportArea({
  scene,
  controlsHelp,
  viewRef,
  onStatusChange,
}: ViewportAreaProps) {
  const { mode, show } = useViewportMode();
  const camera = useViewCamera(scene);
  const selection = usePreviewSelection();
  const outlined = useOutlinedNode();
  // The view reads the shell's providers: a `scene` prop would mount a second selection and pass.
  return (
    <>
      <TscnCanvas
        mode={mode}
        show={show}
        camera={camera}
        selected={outlined}
        onSelect={selection?.select}
        onStatusChange={onStatusChange}
        ref={viewRef}
      />
      <ViewportChrome mode={mode} scene={scene} controlsHelp={controlsHelp} />
    </>
  );
});

interface ViewportChromeProps {
  mode: ViewportMode;
  scene: Scene;
  controlsHelp: EditorControlsHelp | null;
}

function ViewportChrome({ mode, scene, controlsHelp }: ViewportChromeProps) {
  if (mode === 'in-game') return <GameStartNotes scene={scene} />;
  const help = controlsHelp && <ViewportControlsHelp mode={mode} help={controlsHelp[mode]} />;
  if (mode === '2D') return help;
  return (
    <>
      {help}
      <SwitchTo2DHint scene={scene} />
    </>
  );
}
