import { continueRender, delayRender, staticFile } from 'remotion';

const handle = delayRender('Loading Geist');
Promise.all([
  new FontFace('Geist', `url(${staticFile('fonts/Geist.woff2')})`, { weight: '100 900' }).load(),
  new FontFace('Geist Mono', `url(${staticFile('fonts/GeistMono.woff2')})`, { weight: '100 900' }).load(),
])
  .then((faces) => faces.forEach((f) => document.fonts.add(f)))
  .catch((e) => console.error('Font load failed', e))
  .finally(() => continueRender(handle));
