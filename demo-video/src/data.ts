import type { Word } from './components/Kinetic';
import type { ShotDef } from './components/Shot';
import { C } from './theme';

// Screenshots are 2x of a 1440x900 viewport. These helpers take pixel positions read off the
// 2420x1512 preview of each screenshot and turn them into 0..1 fractions of the page.
const PW = 2420;
const PH = 1512;
const fr = (x: number, y: number): [number, number] => [x / PW, y / PH];
const rc = (x: number, y: number, w: number, h: number) => ({ x: x / PW, y: y / PH, w: w / PW, h: h / PH });

export type SpotlightDef = { index: string; label: string; headline: Word[][]; shots: ShotDef[] };

export const SPOTLIGHTS: SpotlightDef[] = [
  {
    index: '01',
    label: 'Check',
    headline: [[{ t: 'Upload a file.' }, { t: 'Know in seconds.', color: C.blue }]],
    shots: [
      {
        img: 'dashboard-after.png', frames: 230,
        from: { s: 1, fx: 0.5, fy: 0.5 }, to: { s: 1.45, fx: 0.72, fy: 0.25 }, moveAt: 30, moveFor: 80,
        cursor: { from: fr(1500, 1000), to: fr(2208, 395), start: 60, click: 130 },
        rings: [{ ...rc(2076, 365, 264, 60), at: 120 }],
        badges: [{ text: "Checked against the template's published rules", x: 560, y: 40, at: 90, tone: 'blue' }],
      },
      {
        img: 'summary.png', frames: 250,
        from: { s: 1.15, fx: 0.55, fy: 0.3 }, to: { s: 1.5, fx: 0.62, fy: 0.37 }, moveAt: 24, moveFor: 90,
        rings: [{ ...rc(930, 420, 150, 85), at: 40, tone: 'amber' }],
        badges: [
          { text: '3 of 20 rows flagged', sub: 'Health score 85', x: 440, y: 330, at: 50, tone: 'amber' },
          { text: 'Repeat file caught', sub: 'The same mail is not sent twice', x: 870, y: 12, at: 95, tone: 'red' },
        ],
      },
    ],
  },
  {
    index: '02',
    label: 'Fix',
    headline: [[{ t: 'Fix the cause once,' }, { t: 'not row by row.', color: C.blue }]],
    shots: [
      {
        img: 'exceptions-job.png', frames: 200,
        from: { s: 1, fx: 0.5, fy: 0.5 }, to: { s: 1.35, fx: 0.42, fy: 0.4 }, moveAt: 24, moveFor: 80,
        cursor: { from: fr(1500, 900), to: fr(597, 432), start: 44, click: 110 },
        rings: [{ ...rc(519, 412, 156, 44), at: 102 }],
        badges: [{ text: '3 held records', sub: 'Held back from print, one row at a time', x: 640, y: 520, at: 70, tone: 'red' }],
      },
      {
        img: 'exceptions-problem.png', frames: 280,
        from: { s: 1.2, fx: 0.5, fy: 0.42 }, to: { s: 1.45, fx: 0.55, fy: 0.5 }, moveAt: 24, moveFor: 100,
        rings: [{ ...rc(442, 757, 1898, 116), at: 60 }],
        badges: [
          { text: 'One cause, 3 records', sub: 'Grouped by rule and field', x: 460, y: 124, at: 40, tone: 'red' },
          { text: 'Recommended action', sub: 'Ask the client to correct it at the source', x: 640, y: 640, at: 90, tone: 'blue' },
        ],
      },
    ],
  },
  {
    index: '03',
    label: 'Release',
    headline: [[{ t: 'Nothing mails' }, { t: 'without sign-off.', color: C.blue }]],
    shots: [
      {
        img: 'preview.png', frames: 220,
        from: { s: 1.05, fx: 0.5, fy: 0.4 }, to: { s: 1.4, fx: 0.42, fy: 0.3 }, moveAt: 24, moveFor: 90,
        rings: [{ ...rc(395, 160, 230, 440), at: 30, tone: 'green' }, { ...rc(933, 318, 1407, 76), at: 70, tone: 'green' }],
        badges: [
          { text: 'Every step signed off', sub: 'Decide, approve, preview', x: 60, y: 600, at: 44, tone: 'green' },
          { text: 'No placeholders in the 17 records going out', x: 560, y: 335, at: 90, tone: 'green' },
        ],
      },
      {
        img: 'release.png', frames: 260,
        from: { s: 1.2, fx: 0.45, fy: 0.3 }, to: { s: 1.7, fx: 0.42, fy: 0.24 }, moveAt: 20, moveFor: 100,
        cursor: { from: fr(1500, 1000), to: fr(1034, 379), start: 50, click: 150 },
        rings: [{ ...rc(932, 349, 204, 61), at: 140, tone: 'green' }],
        badges: [{ text: '17 go to print, 3 held', sub: 'The rest wait for a corrected record', x: 700, y: 560, at: 100, tone: 'green' }],
      },
    ],
  },
];
