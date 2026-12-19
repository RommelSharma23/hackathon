// Tokens copied from apps/web/src/app/globals.css so the video matches the product.
export const W = 1920;
export const H = 1080;
export const FPS = 60;

export const C = {
  stock: '#fafafa',
  sheet: '#ffffff',
  ink: '#171717',
  soft: '#666666',
  rule: '#eaeaea',
  ruleStrong: '#d4d4d4',
  blue: '#0070f3',
  blueDeep: '#0761d1',
  blueWash: '#ebf5ff',
  red: '#e5000f',
  redWash: '#fff0f0',
  amber: '#f5a623',
  amberInk: '#915930',
  amberWash: '#fff8e6',
  green: '#0a7a3d',
  greenWash: '#e8f7ee',
  night: '#0a0a0a',
  nightCard: '#111113',
  nightRule: '#26262a',
} as const;

export const FONT = "'Geist', system-ui, sans-serif";
export const MONO = "'Geist Mono', ui-monospace, monospace";

/** Snappy: fast, no visible bounce. Soft: critically damped, for camera moves. */
export const SNAP = { damping: 26, stiffness: 210, mass: 0.9 } as const;
export const SOFT = { damping: 200 } as const;

export const sec = (s: number) => Math.round(s * FPS);
export const URL_TEXT = 'illuminati-teal.vercel.app';
export const TAGLINE = 'Print-ready data, before it prints.';

// Figures read from the demo workspace's own dashboard (apps/web, Dashboard > How the floor is doing).
export const METRICS = {
  firstTimeRight: 66.7,
  averageHealth: 84.2,
  hoursToRelease: 0.4,
  waiverRate: 0,
  releasedThisWeek: 6,
};
