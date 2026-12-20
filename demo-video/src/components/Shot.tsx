import { Audio, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, FONT, SNAP, SOFT } from '../theme';
import { WIN_H, WIN_W } from './BrowserFrame';

export type Cam = { s: number; fx: number; fy: number };
export type Ring = { x: number; y: number; w: number; h: number; at: number; tone?: 'blue' | 'red' | 'green' | 'amber' };
export type Badge = { text: string; sub?: string; x: number; y: number; at: number; tone: 'blue' | 'red' | 'green' | 'amber' };
export type CursorPath = { from: [number, number]; to: [number, number]; start: number; click?: number };
export type ShotDef = { img: string; frames: number; from: Cam; to: Cam; moveAt: number; moveFor?: number; cursor?: CursorPath; rings?: Ring[]; badges?: Badge[] };

const TONE = {
  blue: { dot: C.blue, ring: C.blue, wash: 'rgba(0,112,243,0.10)' },
  red: { dot: C.red, ring: C.red, wash: 'rgba(229,0,15,0.08)' },
  green: { dot: C.green, ring: C.green, wash: 'rgba(10,122,61,0.09)' },
  amber: { dot: C.amber, ring: C.amber, wash: 'rgba(245,166,35,0.10)' },
};

const CLICK_VOLUME = 0.9;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One screenshot with a spring-driven camera, ring highlights, a cursor and floating callouts. */
export const Shot = ({ shot }: { shot: ShotDef }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - shot.moveAt, fps, config: SOFT, durationInFrames: shot.moveFor ?? 90 });
  const s = interpolate(p, [0, 1], [shot.from.s, shot.to.s]);
  const fx = interpolate(p, [0, 1], [shot.from.fx, shot.to.fx]);
  const fy = interpolate(p, [0, 1], [shot.from.fy, shot.to.fy]);
  const tx = clamp(WIN_W / 2 - fx * WIN_W * s, WIN_W - WIN_W * s, 0);
  const ty = clamp(WIN_H / 2 - fy * WIN_H * s, WIN_H - WIN_H * s, 0);

  const cur = shot.cursor;
  let cursorEl = null;
  if (cur) {
    const m = spring({ frame: frame - cur.start, fps, config: { damping: 30, stiffness: 110 } });
    const cx = interpolate(m, [0, 1], [cur.from[0], cur.to[0]]) * WIN_W;
    const cy = interpolate(m, [0, 1], [cur.from[1], cur.to[1]]) * WIN_H;
    const k = cur.click === undefined ? -999 : frame - cur.click;
    const press = k >= 0 && k < 10 ? interpolate(k, [0, 4, 10], [1, 0.86, 1]) : 1;
    const ripple = k >= 0 && k < 28 ? k / 28 : -1;
    cursorEl = (
      <div style={{ position: 'absolute', left: cx, top: cy, transform: `scale(${press / s})`, transformOrigin: '0 0', opacity: interpolate(frame, [cur.start - 6, cur.start + 6], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) }}>
        {ripple >= 0 && (
          <div style={{ position: 'absolute', left: -28, top: -28, width: 56, height: 56, borderRadius: 99, border: `3px solid ${C.blue}`, opacity: 0.7 * (1 - ripple), transform: `scale(${0.3 + ripple * 1.5})` }} />
        )}
        <svg width="30" height="36" viewBox="0 0 24 28" style={{ filter: 'drop-shadow(0 3px 5px rgba(0,0,0,0.3))' }}>
          <path d="M3 2 L3 21 L8.2 16.6 L11.6 24.5 L15 23 L11.7 15.3 L18.5 15 Z" fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  return (
    <>
      <div style={{ position: 'absolute', left: 0, top: 0, width: WIN_W, height: WIN_H, transform: `translate(${tx}px, ${ty}px) scale(${s})`, transformOrigin: '0 0' }}>
        <Img src={staticFile(`assets/${shot.img}`)} style={{ width: WIN_W, height: WIN_H, display: 'block' }} />
        {shot.rings?.map((r, i) => {
          const a = spring({ frame: frame - r.at, fps, config: SNAP });
          const tone = TONE[r.tone ?? 'blue'];
          return (
            <div
              key={i}
              style={{
                position: 'absolute', left: r.x * WIN_W - 6, top: r.y * WIN_H - 6, width: r.w * WIN_W + 12, height: r.h * WIN_H + 12,
                borderRadius: 10, border: `${3 / s}px solid ${tone.ring}`, background: tone.wash, boxShadow: `0 0 0 ${6 / s}px ${tone.wash}`,
                opacity: a, transform: `scale(${interpolate(a, [0, 1], [1.06, 1])})`,
              }}
            />
          );
        })}
        {cursorEl}
      </div>
      {cur?.click !== undefined && (
        <Sequence from={cur.click} durationInFrames={20} layout="none">
          <Audio src={staticFile('audio/click.wav')} volume={CLICK_VOLUME} />
        </Sequence>
      )}
      {shot.badges?.map((b, i) => {
        const a = spring({ frame: frame - b.at, fps, config: SNAP });
        const bob = Math.sin((frame + i * 20) / 22) * 4;
        return (
          <div
            key={i}
            style={{
              position: 'absolute', left: b.x, top: b.y, display: 'flex', alignItems: 'center', gap: 14, padding: '14px 22px 14px 18px',
              borderRadius: 16, background: 'rgba(255,255,255,0.94)', backdropFilter: 'blur(14px)', fontFamily: FONT,
              boxShadow: '0 20px 50px -12px rgba(10,25,60,0.30), 0 0 0 1px rgba(0,0,0,0.06)',
              opacity: a, transform: `translateY(${interpolate(a, [0, 1], [24, 0]) + bob}px) scale(${interpolate(a, [0, 1], [0.88, 1])})`,
            }}
          >
            <span style={{ width: 14, height: 14, borderRadius: 99, background: TONE[b.tone].dot, boxShadow: `0 0 0 5px ${TONE[b.tone].wash}` }} />
            <div>
              <div style={{ fontSize: 25, fontWeight: 620, color: C.ink, letterSpacing: '-0.015em', lineHeight: 1.15 }}>{b.text}</div>
              {b.sub && <div style={{ fontSize: 18, color: C.soft, marginTop: 2 }}>{b.sub}</div>}
            </div>
          </div>
        );
      })}
    </>
  );
};
