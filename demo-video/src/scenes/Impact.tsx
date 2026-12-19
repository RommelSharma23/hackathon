import type { ReactNode } from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Kinetic } from '../components/Kinetic';
import { Logo } from '../components/Logo';
import { Mesh } from '../components/Mesh';
import { C, FONT, METRICS, MONO, SNAP } from '../theme';

const Tile = ({ col, row, span = 1, at, children }: { col: number; row: number; span?: number; at: number; children: ReactNode }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = spring({ frame: frame - at, fps, config: SNAP });
  return (
    <div
      style={{
        gridColumn: `${col} / span ${span}`, gridRow: row, borderRadius: 26, padding: 34, position: 'relative', overflow: 'hidden',
        background: 'linear-gradient(160deg, rgba(255,255,255,0.075), rgba(255,255,255,0.025))', boxShadow: `inset 0 0 0 1px ${C.nightRule}, inset 0 1px 0 rgba(255,255,255,0.08)`,
        opacity: a, transform: `translateY(${interpolate(a, [0, 1], [60, 0])}px) scale(${interpolate(a, [0, 1], [0.94, 1])})`,
        display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontFamily: FONT,
      }}
    >
      {children}
    </div>
  );
};

const Label = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 24, color: '#9a9aa2', fontWeight: 500, letterSpacing: '-0.01em' }}>{children}</div>;

const Num = ({ to, decimals = 0, suffix = '', at, size = 128, color = '#fff' }: { to: number; decimals?: number; suffix?: string; at: number; size?: number; color?: string }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 40, stiffness: 70 } });
  return (
    <div style={{ fontSize: size, fontWeight: 650, letterSpacing: '-0.05em', lineHeight: 1, color, fontVariantNumeric: 'tabular-nums' }}>
      {(to * p).toFixed(decimals)}
      <span style={{ fontSize: size * 0.42, color: '#7c7c86', letterSpacing: '-0.02em', marginLeft: 4 }}>{suffix}</span>
    </div>
  );
};

export const Impact = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const bar = spring({ frame: frame - 90, fps, config: { damping: 40, stiffness: 60 } });
  const flow = (frame / 40) % 1;
  return (
    <AbsoluteFill>
      <Mesh dark />
      <div style={{ position: 'absolute', left: 120, top: 70 }}>
        <Kinetic size={76} delay={12} stagger={6} color="#fff" tracking={-0.04} lines={[[{ t: 'Built' }, { t: 'for' }, { t: 'the' }, { t: 'print', color: '#4da3ff' }, { t: 'floor.', color: '#4da3ff' }]]} />
      </div>
      <div style={{ position: 'absolute', left: 120, right: 120, top: 200, bottom: 120, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gridTemplateRows: '1fr 1fr', gap: 22 }}>
        <Tile col={1} row={1} span={2} at={30}>
          <Label>First time right</Label>
          <div>
            <Num to={METRICS.firstTimeRight} decimals={1} suffix="%" at={44} size={160} />
            <div style={{ marginTop: 22, height: 10, borderRadius: 99, background: 'rgba(255,255,255,0.10)' }}>
              <div style={{ width: `${METRICS.firstTimeRight * bar}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#0070f3,#4da3ff)' }} />
            </div>
          </div>
        </Tile>
        <Tile col={3} row={1} at={42}>
          <Label>Average health</Label>
          <Num to={METRICS.averageHealth} decimals={1} at={56} />
        </Tile>
        <Tile col={4} row={1} at={54}>
          <Label>Hours to release</Label>
          <Num to={METRICS.hoursToRelease} decimals={1} suffix="h" at={68} />
        </Tile>
        <Tile col={1} row={2} at={66}>
          <Label>Waiver rate</Label>
          <Num to={METRICS.waiverRate} suffix="%" at={80} color="#3ddc84" />
        </Tile>
        <Tile col={2} row={2} span={2} at={78}>
          <Label>Files arrive on their own</Label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 26 }}>
            <div style={{ padding: '16px 24px', borderRadius: 16, background: 'rgba(255,255,255,0.07)', boxShadow: `inset 0 0 0 1px ${C.nightRule}`, fontFamily: MONO, fontSize: 24, color: '#d8d8de' }}>Drive folder</div>
            <div style={{ flex: 1, height: 4, borderRadius: 99, background: 'rgba(255,255,255,0.12)', position: 'relative', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${flow * 100 - 20}%`, width: '20%', background: 'linear-gradient(90deg,transparent,#4da3ff)' }} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 24px 10px 14px', borderRadius: 16, background: 'rgba(255,255,255,0.07)', boxShadow: `inset 0 0 0 1px ${C.nightRule}`, fontSize: 28, fontWeight: 600, color: '#fff' }}>
              <Logo size={46} color="#fff" accent="#4da3ff" /> MailPilot
            </div>
          </div>
        </Tile>
        <Tile col={4} row={2} at={90}>
          <Label>Released this week</Label>
          <Num to={METRICS.releasedThisWeek} at={104} />
        </Tile>
      </div>
      <div style={{ position: 'absolute', left: 120, bottom: 52, fontFamily: MONO, fontSize: 17, color: '#6b6b74', opacity: spring({ frame: frame - 120, fps, config: SNAP }) }}>
        Figures from the MailPilot demo workspace.
      </div>
    </AbsoluteFill>
  );
};
