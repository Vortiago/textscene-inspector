import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { NodeInstanceUniforms } from '../../shaders/uniforms/nodeInstanceUniforms';

/** A node's instance uniforms with `values`, its `instance_shader_parameters`, freed on unmount. */
export function useNodeInstanceUniforms(values: Readonly<Record<string, string>>): NodeInstanceUniforms {
  const invalidate = useThree((state) => state.invalidate);
  const node = useMemo(() => new NodeInstanceUniforms(), []);
  useLayoutEffect(() => {
    node.setValues(values);
    invalidate();
  }, [node, values, invalidate]);
  useEffect(() => () => node.uniforms.free(), [node]);
  return node;
}
