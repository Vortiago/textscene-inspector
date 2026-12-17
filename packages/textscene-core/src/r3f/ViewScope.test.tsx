import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ViewScope, type ViewScopeProps } from './ViewScope';
import { usePreviewVisible } from './contexts/PreviewVisibilityContext';
import { useOptionalViewportActions } from './contexts/ViewportActionsContext';
import { useViewQuality, useViewShow } from './viewShow/ViewShowContext';
import { useViewStatusStore } from './viewStatus/ViewStatusContext';
import { useEditorCameras } from './editorView/editorCamera/EditorCamerasContext';

function readScope(props: Partial<ViewScopeProps>) {
  return renderHook(
    () => ({
      isVisible: usePreviewVisible(),
      show: useViewShow(),
      quality: useViewQuality(),
      status: useViewStatusStore(),
      cameras: useEditorCameras(),
      actions: useOptionalViewportActions(),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ViewScope mode="3D" {...props}>
          {children}
        </ViewScope>
      ),
    }
  ).result.current;
}

describe('ViewScope', () => {
  it('gives every stage a status store, editor cameras and viewport actions', () => {
    const { status, cameras, actions } = readScope({});

    expect(status).not.toBeNull();
    expect(cameras).not.toBeNull();
    expect(actions).not.toBeNull();
  });

  it('shows the host’s helpers in an editor mode', () => {
    expect(readScope({ show: { grid: true } }).show.grid).toBe(true);
  });

  it('draws the helpers of a running game in the in-game mode, whatever the host shows', () => {
    const { show } = readScope({ mode: 'in-game', show: { grid: true, gizmos: true } });

    expect(show).toMatchObject({ grid: false, gizmos: false });
  });

  it('gives the quality and the visibility of the host', () => {
    const { quality, isVisible } = readScope({ quality: { renderScale: 0.5 }, visible: false });

    expect(quality.renderScale).toBe(0.5);
    expect(isVisible).toBe(false);
  });

  it('shows a view whose host gives no visibility', () => {
    expect(readScope({}).isVisible).toBe(true);
  });
});
