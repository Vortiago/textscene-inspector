import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { projectGlobalShaderBufferSize } from '../../parser/projectSettingsParser';
import { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';

/** A node's `instance_shader_parameters` as `values`, its slots freed on unmount. */
export function useNodeInstanceValues(values: Readonly<Record<string, string>>): NodeInstanceValues {
  const invalidate = useThree((state) => state.invalidate);
  const { settings } = useProjectSettings();
  const bufferSize = projectGlobalShaderBufferSize(settings);
  const node = useMemo(() => new NodeInstanceValues(bufferSize), [bufferSize]);
  useLayoutEffect(() => {
    node.setValues(values);
    invalidate();
  }, [node, values, invalidate]);
  useEffect(() => () => node.free(), [node]);
  return node;
}
