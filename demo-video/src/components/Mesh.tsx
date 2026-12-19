import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { FPS } from '../theme';

/** Slow, soft gradient mesh with a faint dot grid. Light for product scenes, dark for impact and outro. */
export const Mesh = ({ dark = false, strength = 1 }: { dark?: boolean; strength?: number }) => {
  const t = useCurrentFrame() / FPS;
  const blob = (x: number, y: number, size: number, color: string, phase: number, speed = 0.35) => (
    <div
      style={{
        position: 'absolute',
        left: x + Math.sin(t * speed + phase) * 140,
        top: y + Math.cos(t * speed * 0.8 + phase) * 100,
        width: size,
        height: size,
        borderRadius: '50%',
        background: color,
        filter: 'blur(130px)',
        opacity: strength,
      }}
    />
  );
  return (
    <AbsoluteFill style={{ background: dark ? '#08080a' : '#f6f7fb', overflow: 'hidden' }}>
      {dark ? (
        <>
          {blob(-200, -250, 900, 'rgba(0,112,243,0.40)', 0)}
          {blob(1250, 450, 800, 'rgba(0,112,243,0.22)', 2)}
          {blob(700, 700, 600, 'rgba(245,166,35,0.10)', 4)}
        </>
      ) : (
        <>
          {blob(-250, -300, 900, 'rgba(0,112,243,0.22)', 0)}
          {blob(1300, 380, 850, 'rgba(120,175,255,0.30)', 2)}
          {blob(450, 720, 700, 'rgba(245,166,35,0.14)', 4)}
        </>
      )}
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${dark ? 'rgba(255,255,255,0.07)' : 'rgba(23,23,23,0.07)'} 1.2px, transparent 1.4px)`,
          backgroundSize: '34px 34px',
        }}
      />
    </AbsoluteFill>
  );
};
