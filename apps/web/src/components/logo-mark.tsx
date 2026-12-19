'use client';

import { useEffect, useRef } from 'react';

/**
 * MailPilot mark: a bulb with eight rays. The inner light follows the pointer
 * and the rays brighten as it gets close. Purely decorative, so it is hidden
 * from assistive tech.
 */
export function LogoMark({ size = 96 }: { size?: number }) {
  const root = useRef<SVGSVGElement>(null);
  const dot = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const svg = root.current;
    const light = dot.current;
    if (!svg || !light) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = svg.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const dist = Math.hypot(dx, dy) || 1;
        const pull = Math.min(dist / 120, 1) * 7; // how far the light may drift, in viewBox units
        light.setAttribute('transform', `translate(${(dx / dist) * pull} ${(dy / dist) * pull})`);
        svg.style.setProperty('--glow', String(Math.max(0, 1 - dist / 420)));
      });
    };
    window.addEventListener('pointermove', move);
    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(raf);
    };
  }, []);

  const rays = Array.from({ length: 8 }, (_, i) => i * 45);

  return (
    <svg ref={root} className="logo-mark" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <g className="logo-rays">
        {rays.map((a) => (
          <line key={a} x1="50" y1="9" x2="50" y2="19" transform={`rotate(${a} 50 50)`} />
        ))}
      </g>
      <circle className="logo-bulb" cx="50" cy="50" r="24" />
      <circle ref={dot} className="logo-light" cx="50" cy="50" r="8" />
    </svg>
  );
}
