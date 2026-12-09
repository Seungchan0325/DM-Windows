import React, { useEffect, useState } from 'react';
import { t, type ResolvedLocale } from '../../shared/i18n';
import { IconChat, IconTray, IconUser } from '../icons';

interface ConnectionScreenProps {
  locale: ResolvedLocale;
}

export const ConnectionScreen: React.FC<ConnectionScreenProps> = ({ locale }) => {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (media.matches) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = ((now - start) / 2000) % 1;
      setPhase(elapsed);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const x1 = 22 + (272 - 44) * phase;
  const x2 = 22 + (272 - 44) * Math.min(1, phase + 0.17);
  const opacity = Math.sin(phase * Math.PI);

  return (
    <div className="connection-screen">
      <div className="connection-graphic" aria-hidden="true">
        <svg className="connection-svg" viewBox="0 0 272 156">
          {[39, 58, 77].map((r) => (
            <circle
              key={r}
              cx="136"
              cy="78"
              r={r}
              fill="none"
              stroke="var(--loading-stroke)"
              strokeOpacity="0.64"
              strokeWidth="1"
              strokeDasharray="3 5"
            />
          ))}
          <line x1="22" y1="78" x2="250" y2="78" stroke="var(--loading-stroke)" strokeWidth="1" />
          <line
            x1={x1}
            y1="78"
            x2={x2}
            y2="78"
            stroke="var(--accent)"
            strokeOpacity={opacity}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <div className="connection-endpoint">
          <IconUser size={15} />
        </div>
        <div className="connection-center">
          <IconChat size={26} />
        </div>
        <div className="connection-endpoint">
          <IconTray size={15} />
        </div>
      </div>
      <p className="connection-title">{t(locale, 'Connecting to Instagram…')}</p>
    </div>
  );
};
