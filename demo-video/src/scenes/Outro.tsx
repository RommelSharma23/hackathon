import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Kinetic } from '../components/Kinetic';
import { Logo } from '../components/Logo';
import { Mesh } from '../components/Mesh';
import { C, FONT, MONO, SNAP, TAGLINE, URL_TEXT } from '../theme';

export const Outro = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const mark = spring({ frame: frame - 10, fps, config: { damping: 24, stiffness: 110 } });
  const url = spring({ frame: frame - 100, fps, config: SNAP });
  const words = TAGLINE.split(' ').map((t, i, a) => ({ t, color: i >= a.length - 2 ? '#4da3ff' : undefined }));
  return (
    <AbsoluteFill>
      <Mesh dark />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', gap: 34, flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 34, transform: `scale(${interpolate(mark, [0, 1], [0.8, 1])})`, opacity: mark }}>
          <Logo size={150} color="#fff" accent="#4da3ff" progress={mark} />
          <div style={{ fontFamily: FONT, fontSize: 150, fontWeight: 680, letterSpacing: '-0.05em', color: '#fff' }}>MailPilot</div>
        </div>
        <Kinetic size={58} delay={46} stagger={5} color="#d8d8de" weight={500} tracking={-0.025} align="center" lines={[words.slice(0, 3), words.slice(3)]} />
        <div
          style={{
            marginTop: 20, fontFamily: MONO, fontSize: 30, color: '#fff', padding: '16px 30px', borderRadius: 99, background: 'rgba(255,255,255,0.08)',
            boxShadow: `inset 0 0 0 1px ${C.nightRule}`, opacity: url, transform: `translateY(${(1 - url) * 24}px)`,
          }}
        >
          {URL_TEXT}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
