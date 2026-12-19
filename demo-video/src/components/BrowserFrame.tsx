import type { ReactNode } from 'react';
import { FONT } from '../theme';

export const WIN_W = 1440;
export const WIN_H = 900;
const BAR = 46;
const BEZEL = 7;

/** macOS-style window with a translucent glass bezel and a soft, long shadow. */
export const BrowserFrame = ({ children, title = 'MailPilot' }: { children: ReactNode; title?: string }) => (
  <div
    style={{
      width: WIN_W + BEZEL * 2, padding: BEZEL, borderRadius: 22,
      background: 'rgba(255,255,255,0.42)', backdropFilter: 'blur(24px)',
      boxShadow: '0 60px 140px -30px rgba(10,25,60,0.35), 0 18px 40px -18px rgba(10,25,60,0.25), 0 0 0 1px rgba(255,255,255,0.7), inset 0 1px 0 rgba(255,255,255,0.9)',
    }}
  >
    <div style={{ borderRadius: 16, overflow: 'hidden', background: '#fff', boxShadow: '0 0 0 1px rgba(0,0,0,0.07)' }}>
      <div style={{ height: BAR, background: 'linear-gradient(#f7f7f8,#eeeef0)', borderBottom: '1px solid #e2e2e6', display: 'flex', alignItems: 'center', padding: '0 18px', position: 'relative' }}>
        <div style={{ display: 'flex', gap: 9 }}>
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
            <span key={c} style={{ width: 13, height: 13, borderRadius: 99, background: c, boxShadow: 'inset 0 0 0 0.5px rgba(0,0,0,0.18)' }} />
          ))}
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, textAlign: 'center', fontFamily: FONT, fontSize: 15, fontWeight: 500, color: '#8a8a90' }}>{title}</div>
      </div>
      <div style={{ position: 'relative', width: WIN_W, height: WIN_H, overflow: 'hidden', background: '#fafafa' }}>{children}</div>
    </div>
  </div>
);
