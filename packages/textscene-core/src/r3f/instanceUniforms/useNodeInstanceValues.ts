import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';
import { useProjectGlobalBuffer } from '../shaderGlobals/useProjectGlobalBuffer';

/** A node's `instance_shader_parameters` as `values`, its slots freed on unmount. */
export function useNodeInstanceValues(values: Readonly<Record<string, string>>): NodeInstanceValues {
  const invalidate = useThree((state) => state.invalidate);
  const buffer = useProjectGlobalBuffer();
  const node = useMemo(() => new NodeInstanceValues(buffer), [buffer]);
  useLayoutEffect(() => {
    node.setValues(values);
    invalidate();
  }, [node, values, invalidate]);
  useEffect(() => () => node.free(), [node]);
  return node;
}
