import { TEMPLATES, tl } from '../core/templates';
import { Sheet } from '../ui/kit';
import { useApp } from '../ui/store';

export function TemplateSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (id: string) => void }) {
  const { t, lang } = useApp();
  return (
    <Sheet open={open} onClose={onClose} title={t('choose_template')}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            data-testid={`tpl-${tpl.id}`}
            onClick={() => onPick(tpl.id)}
            className="min-h-[64px] rounded-2xl border-2 border-slate-300 bg-white px-4 text-left text-lg font-semibold text-navy-900 active:border-brand active:bg-sky-50 dark:border-navy-700 dark:bg-navy-900 dark:text-white"
          >
            {tl(tpl.name, lang)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
