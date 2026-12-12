import { useMemo } from 'react';
import { globalBufferKey, type GlobalBufferSettings } from '../../godot/rendering/globalShaderBuffer';
import { projectGlobalShaderBuffer } from '../../parser/projectShaderGlobals';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { useByValue } from '../hooks/useByValue';

const isSameBuffer = (a: GlobalBufferSettings, b: GlobalBufferSettings) =>
  globalBufferKey(a) === globalBufferKey(b);

/** The project's global buffer, one object while its values hold, so an edit elsewhere remakes no buffer. */
export function useProjectGlobalBuffer(): GlobalBufferSettings {
  const { settings } = useProjectSettings();
  const buffer = useMemo(() => projectGlobalShaderBuffer(settings), [settings]);
  return useByValue(buffer, isSameBuffer);
}
