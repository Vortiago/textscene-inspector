import type { NodeHandle } from '@textscene/renderer';

/** Whether the node or one below it is of `className`, stopping at a viewport, whose content draws apart. */
export async function holdsClassOutsideViewport(node: NodeHandle, className: string): Promise<boolean> {
  const [isOfClass, isViewport] = await Promise.all([
    node.call('is_class', className),
    node.call('is_class', 'Viewport'),
  ]);
  if (isOfClass === true) return true;
  if (isViewport === true) return false;
  const answers = await Promise.all(
    node.getChildren().map((child) => holdsClassOutsideViewport(child, className))
  );
  return answers.includes(true);
}
