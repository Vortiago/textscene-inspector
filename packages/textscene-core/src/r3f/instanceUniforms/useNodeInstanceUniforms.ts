import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { projectGlobalShaderBufferSize } from '../../parser/projectSettingsParser';
import { globalShaderUniforms } from '../../shaders/uniforms/globalShaderUniforms';
import { NodeInstanceUniforms } from '../../shaders/uniforms/nodeInstanceUniforms';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';

/** A node's instance uniforms with `values`, its `instance_shader_parameters`, freed on unmount. */
export function useNodeInstanceUniforms(values: Readonly<Record<string, string>>): NodeInstanceUniforms {
  const invalidate = useThree((state) => state.invalidate);
  const { settings } = useProjectSettings();
  const bufferSize = projectGlobalShaderBufferSize(settings);
  const node = useMemo(() => new NodeInstanceUniforms(globalShaderUniforms(bufferSize)), [bufferSize]);
  useLayoutEffect(() => {
    node.setValues(values);
    invalidate();
  }, [node, values, invalidate]);
  useEffect(() => () => node.uniforms.free(), [node]);
  return node;
}
