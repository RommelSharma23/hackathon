import { AbsoluteFill, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { BrowserFrame } from '../components/BrowserFrame';
import { Kinetic } from '../components/Kinetic';
import { Mesh } from '../components/Mesh';
import { Shot } from '../components/Shot';
import type { SpotlightDef } from '../data';
import { C, MONO, SNAP } from '../theme';

const XF = 16; // cross-fade between two shots, in frames

export const Spotlight = ({ def }: { def: SpotlightDef }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame: frame - 14, fps, config: { damping: 24, stiffness: 120 } });
  let from = 0;
  return (
    <AbsoluteFill>
      <Mesh strength={0.85} />
      <div style={{ position: 'absolute', left: 233, top: 38 }}>
        <div style={{ fontFamily: MONO, fontSize: 20, color: C.blue, letterSpacing: '0.04em', marginBottom: 6, opacity: spring({ frame: frame - 8, fps, config: SNAP }) }}>
          {def.index} / {def.label.toUpperCase()}
        </div>
        <Kinetic size={58} delay={12} stagger={4} tracking={-0.035} lines={def.headline} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 168, display: 'flex', justifyContent: 'center', perspective: 2600 }}>
        <div style={{ opacity: enter, transform: `translateY(${interpolate(enter, [0, 1], [150, 0])}px) rotateX(${interpolate(enter, [0, 1], [9, 0])}deg)`, transformOrigin: '50% 0%' }}>
          <BrowserFrame title={`MailPilot, ${def.label}`}>
            {def.shots.map((shot, i) => {
              const start = from;
              from += shot.frames;
              const last = i === def.shots.length - 1;
              return (
                <Sequence key={i} from={start} durationInFrames={shot.frames + (last ? 90 : XF)} layout="none">
                  <ShotLayer fade={i > 0} last={last} shot={shot} />
                </Sequence>
              );
            })}
          </BrowserFrame>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const ShotLayer = ({ fade, shot }: { fade: boolean; last: boolean; shot: SpotlightDef['shots'][number] }) => {
  const frame = useCurrentFrame();
  const opacity = fade ? interpolate(frame, [0, XF], [0, 1], { extrapolateRight: 'clamp' }) : 1;
  return (
    <div style={{ position: 'absolute', inset: 0, opacity }}>
      <Shot shot={shot} />
    </div>
  );
};
