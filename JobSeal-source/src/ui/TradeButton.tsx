import { useEffect, useRef, useState } from 'react';
import { getTemplate, tl } from '../core/templates';
import { Icon } from './kit';
import { useApp } from './store';

/** Trades in the order they appear in public/trades.mp4, one every CLIP_SECONDS. */
const CLIPS = ['dump_truck', 'rolloff', 'aggregate', 'lumber', 'equipment', 'construction', 'solar_electrical', 'landscaping', 'cleaning', 'produce'];
const CLIP_SECONDS = 2.5;

export function TradeButton({ onClick }: { onClick: () => void }) {
  const { t, lang } = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const [clip, setClip] = useState(0);
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const resume = () => {
      if (!document.hidden) video.current?.play().catch(() => undefined);
    };
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, []);

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="pick-trade"
      className="relative block h-80 w-full overflow-hidden rounded-3xl border-2 border-brand bg-navy-950 text-left text-white shadow-xl shadow-brand/30 transition-transform active:scale-[0.98]"
    >
      <img src="./trades.jpg" alt="" className="absolute inset-x-0 top-0 h-52 w-full object-cover" />
      {!still && (
        <video
          ref={video}
          src="./trades.mp4"
          poster="./trades.jpg"
          className="trade-movie pointer-events-none absolute inset-x-0 top-0 h-52 w-full object-cover"
          autoPlay
          muted
          loop
          playsInline
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          onTimeUpdate={(e) => setClip(Math.min(CLIPS.length - 1, Math.floor(e.currentTarget.currentTime / CLIP_SECONDS)))}
        />
      )}
      <span className="absolute inset-x-0 top-0 h-52 bg-gradient-to-t from-navy-950 via-navy-950/20 via-50% to-transparent" />
      <span aria-hidden="true" className="absolute left-3 top-3 rounded-full bg-navy-950/85 px-4 py-1.5 text-lg font-bold leading-snug">
        {tl(getTemplate(CLIPS[clip]).name, lang)}
      </span>
      <span className="absolute inset-x-4 bottom-4 block">
        <span className="flex items-center justify-between gap-3">
          <span className="text-4xl font-black uppercase leading-none tracking-tight">{t('pick_trade')}</span>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand">
            <Icon name="forward" className="h-7 w-7" />
          </span>
        </span>
        <span className="mt-2 block text-lg font-semibold leading-snug text-white">{t('pick_trade_list')}</span>
      </span>
    </button>
  );
}
