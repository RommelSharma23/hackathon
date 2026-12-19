import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { BrowserFrame } from '../components/BrowserFrame';
import { Kinetic } from '../components/Kinetic';
import { Logo } from '../components/Logo';
import { Mesh } from '../components/Mesh';
import { C, FONT, SOFT } from '../theme';

export const Reveal = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rise = spring({ frame: frame - 50, fps, config: { damping: 22, stiffness: 70, mass: 1.1 } });
  const drift = spring({ frame: frame - 130, fps, config: SOFT, durationInFrames: 300 });
  const sub = spring({ frame: frame - 70, fps, config: { damping: 30, stiffness: 160 } });
  const rotY = interpolate(rise, [0, 1], [-26, -11]) + interpolate(drift, [0, 1], [0, 6]);
  const rotX = interpolate(rise, [0, 1], [34, 9]) - interpolate(drift, [0, 1], [0, 3]);
  return (
    <AbsoluteFill>
      <Mesh />
      <div style={{ position: 'absolute', top: 70, left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 26 }}>
          <Logo size={92} progress={spring({ frame: frame - 6, fps, config: { damping: 26, stiffness: 140 } })} />
          <Kinetic size={120} delay={16} stagger={8} lines={[[{ t: 'Meet' }, { t: 'MailPilot.', color: C.blue }]]} />
        </div>
        <div style={{ fontFamily: FONT, fontSize: 38, color: C.soft, fontWeight: 450, letterSpacing: '-0.015em', opacity: sub, transform: `translateY(${(1 - sub) * 20}px)` }}>
          Check every client file before it goes to print.
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 395, display: 'flex', justifyContent: 'center', perspective: 2600 }}>
        <div
          style={{
            transformStyle: 'preserve-3d', transformOrigin: '50% 0%', opacity: interpolate(rise, [0, 0.25], [0, 1], { extrapolateRight: 'clamp' }),
            transform: `translateY(${interpolate(rise, [0, 1], [420, 0])}px) rotateX(${rotX}deg) rotateY(${rotY}deg) scale(${interpolate(rise, [0, 1], [0.7, 0.9])})`,
          }}
        >
          <BrowserFrame title="MailPilot, Dashboard">
            <Img src={staticFile('assets/dashboard-after.png')} style={{ width: '100%', height: '100%' }} />
          </BrowserFrame>
        </div>
      </div>
    </AbsoluteFill>
  );
};
