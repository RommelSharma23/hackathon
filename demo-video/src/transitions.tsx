import { AbsoluteFill, interpolate } from 'remotion';
import type { TransitionPresentation, TransitionPresentationComponentProps } from '@remotion/transitions';

type P = Record<string, never>;

const Comp = ({ children, presentationDirection, presentationProgress }: TransitionPresentationComponentProps<P>) => {
  const entering = presentationDirection === 'entering';
  const scale = entering ? interpolate(presentationProgress, [0, 1], [0.9, 1]) : interpolate(presentationProgress, [0, 1], [1, 1.14]);
  const opacity = entering ? presentationProgress : 1 - presentationProgress;
  return <AbsoluteFill style={{ transform: `scale(${scale})`, opacity }}>{children}</AbsoluteFill>;
};

/** The outgoing scene scales up and fades while the next one settles in from slightly small. */
export const scaleThrough = (): TransitionPresentation<P> => ({ component: Comp, props: {} });
