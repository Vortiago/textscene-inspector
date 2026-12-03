import { fakeEditorCameras } from '../testing/editorCameras.testkit';
import { EMPTY_VIEW_STATUS } from '../testing/viewStatus.testkit';
import { renderHook } from '@testing-library/react';
import { useHeardStatus } from '../TscnPreviewShell/previewViewStatus';

export function fakeEditorView() {
  const cameras = fakeEditorCameras();
  const heard = renderHook(useHeardStatus).result.current;
  const freelook = { isToggled: false, isAvailable: true };
  const calls: string[] = [];
  const report = () => heard.onStatusChange({ ...EMPTY_VIEW_STATUS, freelook: { ...freelook } });
  cameras.bind('Camera3D', {
    get: () => null,
    set(property, value) {
      if (property !== 'freelook' || typeof value !== 'boolean') return false;
      freelook.isToggled = value;
      report();
      return true;
    },
    call(method) {
      calls.push(method);
      return null;
    },
  });
  report();
  return {
    view: { editorCamera: cameras.of('3D') },
    heard,
    calls,
    /** The canvas leaves the toggle, as on Escape, or changes the projection. */
    report(next: Partial<typeof freelook>) {
      Object.assign(freelook, next);
      report();
    },
  };
}
