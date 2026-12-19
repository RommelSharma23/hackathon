import type { CSSProperties } from 'react';
import { spring, useCurrentFrame, useVideoConfig, interpolate } from 'remotion';
import { FONT, SNAP } from '../theme';

export type Word = { t: string; color?: string; underline?: number; style?: CSSProperties };

/** Headline whose words spring in one after another: rise, un-blur, fade. */
export const Kinetic = ({
  lines, size, delay = 0, stagger = 5, weight = 680, color = '#171717', align = 'left', tracking = -0.04, lineHeight = 1.02,
}: {
  lines: Word[][]; size: number; delay?: number; stagger?: number; weight?: number; color?: string;
  align?: 'left' | 'center'; tracking?: number; lineHeight?: number;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  let n = 0;
  return (
    <div style={{ fontFamily: FONT, fontSize: size, fontWeight: weight, letterSpacing: `${tracking}em`, lineHeight, color, textAlign: align }}>
      {lines.map((line, li) => (
        <div key={li} style={{ display: 'flex', justifyContent: align === 'center' ? 'center' : 'flex-start', gap: `${size * 0.26}px`, flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
          {line.map((w, wi) => {
            const p = spring({ frame: frame - delay - n++ * stagger, fps, config: SNAP });
            const draw = w.underline === undefined ? 0 : spring({ frame: frame - delay - w.underline, fps, config: { damping: 30, stiffness: 120 } });
            return (
              <span
                key={wi}
                style={{
                  position: 'relative', display: 'inline-block', color: w.color,
                  opacity: p, transform: `translateY(${interpolate(p, [0, 1], [size * 0.5, 0])}px)`,
                  filter: `blur(${interpolate(p, [0, 1], [14, 0])}px)`, ...w.style,
                }}
              >
                {w.t}
                {w.underline !== undefined && (
                  <span style={{ position: 'absolute', left: 0, bottom: -size * 0.04, height: size * 0.055, width: `${draw * 100}%`, background: w.color ?? color, borderRadius: 99 }} />
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};
