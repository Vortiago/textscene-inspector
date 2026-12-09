import { useMemo } from 'react';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { projectSubsurfaceScatteringSettings } from '../../parser/projectSettingsParser';
import { scattersInProject } from '../../godot/rendering/environment/subsurfaceScattering';
import { useDraws3D } from '../environment/draws3D';
import { ScreenSpaceEffectsLayer } from './ScreenSpaceEffectsLayer';

/** Whether the project scatters a surface that asks for it, which the effects layer runs. */
export function useScatters(): boolean {
  const { settings } = useProjectSettings();
  return useMemo(() => scattersInProject(projectSubsurfaceScatteringSettings(settings)), [settings]);
}

/** The scattering of a world with no Environment, which Godot runs whatever the Environment is. */
export function WorldScatteringLayer() {
  const draws3D = useDraws3D();
  const scatters = useScatters();
  if (!draws3D || !scatters) return null;
  return <ScreenSpaceEffectsLayer ssr={null} ssao={null} ssil={null} environment={null} />;
}
