import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { JobStatus } from '../core/types';
import { db } from '../data/db';
import { useApp } from './store';
import type { StrKey } from '../core/i18n';

const PATHS = {
  home: 'M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  file: 'M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M9 13h6M9 17h6',
  calc: 'M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',
  users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1.08-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1.08 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z',
  camera: 'M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2zM12 17a4 4 0 100-8 4 4 0 000 8z',
  image: 'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM8.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM21 15l-5-5L5 21',
  back: 'M15 18l-6-6 6-6',
  forward: 'M9 6l6 6-6 6',
  check: 'M20 6L9 17l-5-5',
  share: 'M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  trash: 'M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6',
  plus: 'M12 5v14M5 12h14',
  pin: 'M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0zM12 13a3 3 0 100-6 3 3 0 000 6z',
  pen: 'M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z',
  clock: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2',
  download: 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3',
  mic: 'M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3zM19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8',
  video: 'M23 7l-7 5 7 5V7zM14 5H3a2 2 0 00-2 2v10a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2z',
  send: 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z',
  refresh: 'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15',
  search: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.35-4.35',
  printer: 'M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'w-6 h-6' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'md' | 'lg' | 'xl';
  icon?: IconName;
  block?: boolean;
};

export function Button({ variant = 'secondary', size = 'md', icon, block, className = '', children, ...rest }: BtnProps) {
  const v = {
    primary: 'bg-brand text-white active:bg-brand-dark shadow-lg shadow-brand/30',
    secondary: 'bg-white text-navy-900 border-2 border-slate-300 active:bg-slate-100 dark:bg-navy-800 dark:text-white dark:border-navy-700 dark:active:bg-navy-700',
    danger: 'bg-red-600 text-white active:bg-red-700',
    ghost: 'bg-transparent text-brand dark:text-brand-light active:bg-slate-100 dark:active:bg-navy-800',
  }[variant];
  const s = { md: 'min-h-[48px] px-4 text-base', lg: 'min-h-[56px] px-5 text-lg', xl: 'min-h-[80px] px-6 text-2xl' }[size];
  return (
    <button
      {...rest}
      className={`${v} ${s} ${block ? 'w-full' : ''} inline-flex items-center justify-center gap-2 rounded-2xl font-semibold disabled:opacity-50 transition-colors ${className}`}
    >
      {icon && <Icon name={icon} className={size === 'xl' ? 'w-9 h-9 shrink-0' : 'w-6 h-6 shrink-0'} />}
      {children}
    </button>
  );
}

export function Card({ children, className = '', onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  const cls = `rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-navy-700 p-4 ${className}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} block w-full text-left active:bg-slate-50 dark:active:bg-navy-800`}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  );
}

const inputCls =
  'w-full min-h-[48px] rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-brand focus:outline-none dark:bg-navy-950 dark:border-navy-700 dark:text-white';

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  type?: string;
  placeholder?: string;
  inputMode?: 'text' | 'decimal' | 'tel' | 'email' | 'numeric';
  suffix?: string;
  maxLength?: number;
}

export function Field({ label, value, onChange, onBlur, type = 'text', placeholder, inputMode, suffix, maxLength }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      <div className="relative">
        <input
          className={`${inputCls} ${suffix ? 'pr-14' : ''}`}
          value={value}
          type={type}
          placeholder={placeholder}
          inputMode={inputMode}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-600">{suffix}</span>}
      </div>
    </label>
  );
}

export function TextArea({ label, value, onChange, onBlur }: Omit<FieldProps, 'type'>) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      <textarea className={`${inputCls} min-h-[96px] py-2`} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
    </label>
  );
}

export function Select({ label, value, onChange, options }: { label?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="block">
      {label && <span className="mb-1 block text-sm font-semibold text-slate-600 dark:text-slate-300">{label}</span>}
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] whitespace-nowrap rounded-full px-4 text-sm font-semibold border-2 ${
        active ? 'bg-brand border-brand text-white' : 'border-slate-300 text-slate-700 dark:border-navy-700 dark:text-slate-200'
      }`}
    >
      {children}
    </button>
  );
}

const STATUS_CLS: Record<JobStatus, string> = {
  draft: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100',
  in_progress: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
  proof_captured: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200',
  report_generated: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200',
  shared: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200',
};

export function StatusBadge({ status }: { status: JobStatus }) {
  const { t } = useApp();
  return <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${STATUS_CLS[status]}`}>{t(`status_${status}` as StrKey)}</span>;
}

export function Header({ title, subtitle, onBack, backLabel, right }: { title: string; subtitle?: string; onBack?: () => void; backLabel?: boolean; right?: ReactNode }) {
  const { t } = useApp();
  return (
    <header className="safe-top sticky top-0 z-20 bg-navy-900 text-white shadow-md">
      <div className="flex min-h-[60px] items-center gap-2 px-3">
        {onBack && (
          <button type="button" onClick={onBack} aria-label={t('back')} className={`flex h-12 items-center justify-center rounded-xl active:bg-navy-700 ${backLabel ? 'pr-2 text-lg font-semibold' : 'w-12'}`}>
            <Icon name="back" className="w-7 h-7" />
            {backLabel && t('back')}
          </button>
        )}
        <div className="min-w-0 flex-1 px-1">
          <h1 className="break-words text-xl font-bold leading-tight">{title}</h1>
          {subtitle && <p className="break-words text-sm text-sky-200">{subtitle}</p>}
        </div>
        {right}
      </div>
    </header>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { t } = useApp();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="safe-bottom max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-slate-50 p-4 dark:bg-navy-950 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold text-navy-900 dark:text-white">{title}</h2>
          <Button variant="ghost" onClick={onClose}>
            {t('close')}
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-navy-900 dark:text-white">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600 dark:border-navy-700 dark:text-slate-400">{children}</p>;
}

export function usePreviewUrl(photoId: string | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photoId) return;
    let u: string | undefined;
    let alive = true;
    db.photoData.get(photoId).then((d) => {
      if (!d || !alive) return;
      u = URL.createObjectURL(new Blob([d.preview], { type: 'image/jpeg' }));
      setUrl(u);
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [photoId]);
  return url;
}

export function Thumb({ photoId, className = '' }: { photoId: string; className?: string }) {
  const url = usePreviewUrl(photoId);
  return url ? <img src={url} alt="" className={`object-cover ${className}`} /> : <div className={`bg-slate-200 dark:bg-navy-800 ${className}`} />;
}
