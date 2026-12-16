import { createContext, useContext, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';

const StageElementContext = createContext<HTMLElement | null>(null);
StageElementContext.displayName = 'StageElementContext';

/** A render worker's stand-in for the page's canvas, where its forwarded input arrives. */
export function StageElementProvider({ element, children }: { element: HTMLElement; children: ReactNode }) {
  return <StageElementContext.Provider value={element}>{children}</StageElementContext.Provider>;
}

/**
 * The element the stage's input arrives on: the canvas, or in a render worker its stand-in.
 *
 * @canonical The element a stage's input arrives on
 */
export function useStageElement(): HTMLElement {
  const canvas = useThree((state) => state.gl.domElement);
  return useContext(StageElementContext) ?? canvas;
}
