import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Kinetic } from '../components/Kinetic';
import { Mesh } from '../components/Mesh';
import { C, FONT, SNAP } from '../theme';

// What is wrong with each red envelope, shown above it in a staircase so the labels don't collide.
const FLAWS: Record<number, string> = { 17: 'Missing PIN', 18: 'Blank name', 19: 'Sent twice' };

const Envelope = ({ bad, i }: { bad: boolean; i: number }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = spring({ frame: frame - 110 - i * 2, fps, config: SNAP });
  const flag = bad ? spring({ frame: frame - 235 - (i % 3) * 8, fps, config: SNAP }) : 0;
  const pulse = bad ? 1 + 0.05 * Math.sin((frame - 240) / 8) * flag : 1;
  return (
    <div
      style={{
        width: 74, height: 52, borderRadius: 9, position: 'relative', background: bad ? `rgba(229,0,15,${0.08 * flag})` : '#fff',
        border: `2.5px solid ${bad && flag > 0.5 ? C.red : C.ruleStrong}`, opacity: a, transform: `translateY(${interpolate(a, [0, 1], [30, 0])}px) scale(${pulse})`,
        boxShadow: bad && flag > 0.5 ? '0 10px 30px -8px rgba(229,0,15,0.45)' : '0 6px 16px -8px rgba(0,0,0,0.12)',
      }}
    >
      <svg viewBox="0 0 74 52" style={{ position: 'absolute', inset: 0 }}>
        <polyline points="6,9 37,31 68,9" fill="none" stroke={bad && flag > 0.5 ? C.red : C.ruleStrong} strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      {FLAWS[i] && (
        <div
          style={{
            position: 'absolute', right: 0, bottom: 64 + (i - 17) * 40, whiteSpace: 'nowrap', fontFamily: FONT, fontSize: 24, fontWeight: 600,
            color: C.red, opacity: flag, transform: `translateY(${(1 - flag) * 10}px) scale(${1 / pulse})`, transformOrigin: '100% 100%',
          }}
        >
          {FLAWS[i]}
        </div>
      )}
    </div>
  );
};

export const Hook = () => {
  const frame = useCurrentFrame();
  const exit = interpolate(frame, [168, 192], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill>
      <Mesh strength={0.7} />
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: 90 }}>
        <div style={{ position: 'absolute', opacity: 1 - exit, transform: `translateY(${-exit * 50}px) scale(${1 - exit * 0.04})`, filter: `blur(${exit * 14}px)` }}>
          <Kinetic
            align="center" size={168} delay={14} stagger={6}
            lines={[[{ t: 'Bad' }, { t: 'data' }, { t: "doesn't" }], [{ t: 'fail' }, { t: 'quietly.' }]]}
          />
        </div>
        {frame >= 186 && (
          <div style={{ position: 'absolute' }}>
            <Kinetic
              align="center" size={250} delay={192} stagger={9} tracking={-0.05}
              lines={[[{ t: 'It' }, { t: 'prints.', color: C.blue, underline: 48 }]]}
            />
          </div>
        )}
      </AbsoluteFill>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 96, display: 'flex', justifyContent: 'center', gap: 16, fontFamily: FONT }}>
        {Array.from({ length: 20 }, (_, i) => (
          <Envelope key={i} i={i} bad={i === 17 || i === 18 || i === 19} />
        ))}
      </div>
    </AbsoluteFill>
  );
};
