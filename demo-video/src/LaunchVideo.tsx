import { AbsoluteFill, Audio, interpolate, staticFile } from 'remotion';
import { TransitionSeries, linearTiming, springTiming } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import { SPOTLIGHTS } from './data';
import { Hook } from './scenes/Hook';
import { Impact } from './scenes/Impact';
import { Outro } from './scenes/Outro';
import { Reveal } from './scenes/Reveal';
import { Spotlight } from './scenes/Spotlight';
import { scaleThrough } from './transitions';
import { FPS, SOFT, sec } from './theme';

// How long each scene is meant to be on screen, in seconds: Hook, Reveal, the four spotlights
// (Configure, Check, Fix, Release), Impact, Outro. They add up to 70 s.
const SCENES = [6, 8, 10, 10, 10, 11, 8, 7];
// Overlap with the next scene. Each scene is lengthened by its outgoing transition so the total stays 70 s.
const OVERLAP = [36, 30, 36, 36, 36, 36, 30];
const IMPACT = 2 + SPOTLIGHTS.length;

export const TOTAL_FRAMES = sec(SCENES.reduce((a, b) => a + b, 0));
const len = (i: number) => sec(SCENES[i]!) + (OVERLAP[i] ?? 0);

const BGM_VOLUME = 0.6;
const FADE_IN = sec(1.5);
const FADE_OUT = sec(2.5);

export const LaunchVideo = () => (
  <AbsoluteFill style={{ background: '#fafafa' }}>
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={len(0)}><Hook /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={slide({ direction: 'from-right' })} timing={springTiming({ config: SOFT, durationInFrames: OVERLAP[0]! })} />
      <TransitionSeries.Sequence durationInFrames={len(1)}><Reveal /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: OVERLAP[1]! })} />
      {SPOTLIGHTS.flatMap((def, i) => {
        const at = i + 2;
        const last = i === SPOTLIGHTS.length - 1;
        return [
          <TransitionSeries.Sequence key={`s${def.index}`} durationInFrames={len(at)}><Spotlight def={def} /></TransitionSeries.Sequence>,
          last ? (
            <TransitionSeries.Transition key={`t${def.index}`} presentation={scaleThrough()} timing={springTiming({ config: SOFT, durationInFrames: OVERLAP[at]! })} />
          ) : (
            <TransitionSeries.Transition key={`t${def.index}`} presentation={slide({ direction: 'from-right' })} timing={springTiming({ config: SOFT, durationInFrames: OVERLAP[at]! })} />
          ),
        ];
      })}
      <TransitionSeries.Sequence durationInFrames={len(IMPACT)}><Impact /></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: OVERLAP[IMPACT]! })} />
      <TransitionSeries.Sequence durationInFrames={len(IMPACT + 1)}><Outro /></TransitionSeries.Sequence>
    </TransitionSeries>
    {/* Original track from scripts/make-audio.py; swap in any file at public/audio/bgm.mp3. */}
    <Audio src={staticFile('audio/bgm.mp3')} volume={(f) => BGM_VOLUME * interpolate(f, [0, FADE_IN, TOTAL_FRAMES - FADE_OUT, TOTAL_FRAMES], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />
  </AbsoluteFill>
);
