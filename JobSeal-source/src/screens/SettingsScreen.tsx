import { useRef, useState } from 'react';
import type { Lang, Theme, Units } from '../core/types';
import { exportBackup, importBackup } from '../data/backup';
import { openUrl } from '../data/billing';
import { shareFile } from '../data/share';
import { PRIVACY_URL, SUPPORT_EMAIL, SUPPORT_URL, TERMS_URL, supportMailto } from '../core/links';
import { Button, Card, Field, Header, Section, Select } from '../ui/kit';
import { useApp } from '../ui/store';
import { PlanCard } from './PlanCard';

async function resizeLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const APP_VERSION = '1.4.0';

export function SettingsScreen() {
  const { t, settings, update, back, toast } = useApp();
  const [s, setS] = useState(settings);
  const logoInput = useRef<HTMLInputElement>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const save = (k: keyof typeof s) => () => s[k] !== settings[k] && update({ [k]: s[k] });
  const set = (k: keyof typeof s) => (v: string) => setS({ ...s, [k]: v });

  return (
    <>
      <Header title={t('settings')} onBack={back} />
      <main className="space-y-6 p-4 pb-10">
        <Section title={t('company')}>
          <Card className="space-y-3">
            <Field label={t('company_name')} value={s.companyName} onChange={set('companyName')} onBlur={save('companyName')} />
            <Field label={t('phone')} value={s.companyPhone} onChange={set('companyPhone')} onBlur={save('companyPhone')} type="tel" inputMode="tel" />
            <Field label={t('email')} value={s.companyEmail} onChange={set('companyEmail')} onBlur={save('companyEmail')} type="email" inputMode="email" />
            <div className="flex items-center gap-3">
              {settings.companyLogo ? <img src={settings.companyLogo} alt={t('logo')} className="h-16 w-16 rounded-xl bg-white object-contain" /> : <img src="./icon-256.png" alt="" className="h-16 w-16 rounded-xl opacity-60" />}
              <Button onClick={() => logoInput.current?.click()}>{t('choose_logo')}</Button>
              {settings.companyLogo && <Button variant="ghost" onClick={() => update({ companyLogo: '' })}>{t('remove_logo')}</Button>}
              <input ref={logoInput} type="file" accept="image/png,image/jpeg" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) update({ companyLogo: await resizeLogo(f) }); }} />
            </div>
            <Field label={t('default_worker')} value={s.worker} onChange={set('worker')} onBlur={save('worker')} />
            <Field label={t('ticket_prefix')} value={s.ticketPrefix} onChange={set('ticketPrefix')} onBlur={save('ticketPrefix')} />
          </Card>
        </Section>
        <Section title={t('settings')}>
          <Card className="space-y-3">
            <Select label={t('language')} value={settings.lang} onChange={(v) => update({ lang: v as Lang })} options={[{ value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'es', label: 'Español' }]} />
            <Select label={t('units')} value={settings.units} onChange={(v) => update({ units: v as Units })} options={[{ value: 'imperial', label: t('imperial') }, { value: 'metric', label: t('metric') }]} />
            <Select label={t('theme')} value={settings.theme} onChange={(v) => update({ theme: v as Theme })} options={[{ value: 'system', label: t('theme_system') }, { value: 'light', label: t('theme_light') }, { value: 'dark', label: t('theme_dark') }]} />
          </Card>
        </Section>
        <Section title={t('plan')}>
          <PlanCard />
        </Section>
        <Section title={t('backup')}>
          <Card className="space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('backup_note')}</p>
            <Button block icon="download" disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                const d = new Date();
                const name = `JobSeal_backup_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
                await shareFile(await exportBackup(), name, 'application/json', name);
              } catch (e) { toast(`${t('err_generic')}: ${(e as Error).message}`, 'err'); } finally { setBusy(false); }
            }}>{busy ? t('working') : t('export_backup')}</Button>
            <Button block disabled={busy} onClick={() => restoreInput.current?.click()}>{t('import_backup')}</Button>
            <input ref={restoreInput} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = '';
              if (!f) return;
              setBusy(true);
              try { const n = await importBackup(await f.arrayBuffer()); toast(`${t('restore_done')}: ${n}`); } catch (err) { toast(`${t('err_generic')}: ${(err as Error).message}`, 'err'); } finally { setBusy(false); }
            }} />
          </Card>
        </Section>
        <Section title={t('help_legal')}>
          <Card className="space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('support_reply')} {SUPPORT_EMAIL}</p>
            <Button block onClick={() => { window.location.href = supportMailto(APP_VERSION); }} data-testid="contact-support">{t('contact_support')}</Button>
            <Button block onClick={() => openUrl(SUPPORT_URL)} data-testid="support-page">{t('support_page')}</Button>
            <div className="flex gap-4">
              <button type="button" className="text-sm font-semibold text-blue-600 underline dark:text-blue-400" onClick={() => openUrl(PRIVACY_URL)}>{t('privacy_policy')}</button>
              <button type="button" className="text-sm font-semibold text-blue-600 underline dark:text-blue-400" onClick={() => openUrl(TERMS_URL)}>{t('terms_of_use')}</button>
            </div>
          </Card>
        </Section>
        <Section title={t('about')}>
          <Card className="flex items-center gap-3">
            <img src="./icon-256.png" alt="" className="h-14 w-14 rounded-xl" />
            <div>
              <p className="font-bold text-navy-900 dark:text-white">JobSeal {APP_VERSION}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">{t('local_only')}</p>
            </div>
          </Card>
        </Section>
      </main>
    </>
  );
}
