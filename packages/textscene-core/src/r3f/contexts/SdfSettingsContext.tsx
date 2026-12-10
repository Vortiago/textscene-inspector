import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { SdfSettings } from '../../godot/rendering/canvasSdf.js';
import { projectSdfSettings } from '../../parser/projectSettingsParser.js';
import { useProjectSettings } from './ProjectSettingsContext.js';

/** The enclosing viewport node's own `sdf_oversize` and `sdf_scale`, or null in the editor's scene root. */
const SdfSettingsContext = createContext<SdfSettings | null>(null);
SdfSettingsContext.displayName = 'SdfSettingsContext';

export function SdfSettingsProvider({ settings, children }: { settings: SdfSettings; children: ReactNode }) {
  return <SdfSettingsContext.Provider value={settings}>{children}</SdfSettingsContext.Provider>;
}

/** The SDF settings of the viewport a node renders in, the project's in the editor's scene root. */
export function useSdfSettings(): SdfSettings {
  const own = useContext(SdfSettingsContext);
  const { settings } = useProjectSettings();
  const project = useMemo(() => projectSdfSettings(settings), [settings]);
  return own ?? project;
}
