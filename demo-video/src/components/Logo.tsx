import { useCurrentFrame } from 'remotion';
import { FPS } from '../theme';

/** The MailPilot mark: a bulb with eight rays. Same shape as apps/web/src/components/logo-mark.tsx. */
export const Logo = ({ size = 120, color = '#171717', accent = '#0070f3', progress = 1 }: { size?: number; color?: string; accent?: string; progress?: number }) => {
  const t = useCurrentFrame() / FPS;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ overflow: 'visible' }}>
      {Array.from({ length: 8 }, (_, i) => {
        const pulse = 0.8 + 0.2 * Math.sin(t * 3 + i * 0.8);
        return (
          <line
            key={i}
            x1="50" y1={9 + (1 - progress) * 14} x2="50" y2="19"
            transform={`rotate(${i * 45} 50 50)`}
            stroke={color} strokeWidth="3.4" strokeLinecap="round" opacity={progress * pulse}
          />
        );
      })}
      <circle cx="50" cy="50" r="24" fill="none" stroke={color} strokeWidth="3.4" opacity={progress} />
      <circle cx="50" cy="50" r={8 * progress} fill={accent} />
    </svg>
  );
};
