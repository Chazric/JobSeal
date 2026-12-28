import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { cleanCustomType, CUSTOM_TYPE_MAX, TEMPLATES, tl } from '../core/templates';
import { recentCustomTypes } from '../data/repo';
import { Button, Field, Sheet } from '../ui/kit';
import { useApp } from '../ui/store';

type OnPick = (id: string, customType?: string) => void;

const choice =
  'min-h-[64px] rounded-2xl border-2 border-slate-300 bg-white px-4 text-left text-lg font-semibold text-navy-900 active:border-brand active:bg-sky-50 dark:border-navy-700 dark:bg-navy-900 dark:text-white';
const label = 'mb-2 mt-5 text-base font-bold text-navy-900 dark:text-white';

function OwnType({ onPick }: { onPick: OnPick }) {
  const { t } = useApp();
  const [text, setText] = useState('');
  const used = useLiveQuery(() => recentCustomTypes(), []) ?? [];
  const name = cleanCustomType(text);
  return (
    <>
      <form
        className="space-y-3 rounded-2xl border-2 border-brand bg-white p-4 dark:bg-navy-900"
        onSubmit={(e) => {
          e.preventDefault();
          if (name) onPick('general', name);
        }}
        data-testid="own-type"
      >
        <Field label={t('own_type')} value={text} onChange={setText} placeholder={t('own_type_hint')} maxLength={CUSTOM_TYPE_MAX} />
        <Button type="submit" variant="primary" icon="pen" block disabled={!name}>
          {t('own_type_start')}
        </Button>
      </form>
      {used.length > 0 && (
        <>
          <h3 className={label}>{t('own_type_used')}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {used.map((u) => (
              <button key={u} type="button" data-testid="own-type-used" onClick={() => onPick('general', u)} className={`${choice} min-w-0 break-words`}>
                {u}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function TemplateSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: OnPick }) {
  const { t, lang } = useApp();
  return (
    <Sheet open={open} onClose={onClose} title={t('choose_template')}>
      <OwnType onPick={onPick} />
      <h3 className={label}>{t('own_type_list')}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {TEMPLATES.map((tpl) => (
          <button key={tpl.id} type="button" data-testid={`tpl-${tpl.id}`} onClick={() => onPick(tpl.id)} className={choice}>
            {tl(tpl.name, lang)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
