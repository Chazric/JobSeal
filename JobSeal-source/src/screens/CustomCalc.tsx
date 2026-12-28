import { calcTotal, emptyLine, fmtWithUnit, lineTotal, type CalcLine, type CustomCalc } from '../data/custom-calcs';
import { Button, Field } from '../ui/kit';
import { useApp } from '../ui/store';
import { Result } from './Tools';

export function CustomCalcForm({ calc, onChange, onDelete }: { calc: CustomCalc; onChange: (c: CustomCalc) => void; onDelete: () => void }) {
  const { t, lang } = useApp();
  const setLine = (i: number, patch: Partial<CalcLine>) => onChange({ ...calc, lines: calc.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const withUnit = (n: number) => fmtWithUnit(n, calc.unit, lang);
  const total = calcTotal(calc);
  const items = calc.lines.map((l, i) => ({ label: l.label.trim() || `${t('cc_item')} ${i + 1}`, n: lineTotal(l) })).filter((x) => Number.isFinite(x.n));
  return (
    <div className="space-y-4" data-testid="custom-calc">
      <Field label={t('cc_name')} value={calc.name} onChange={(name) => onChange({ ...calc, name })} placeholder={t('own_type_hint')} maxLength={40} />
      {calc.lines.map((l, i) => (
        <div key={i} className="space-y-3 rounded-2xl border-2 border-slate-300 p-3 dark:border-navy-700" data-testid="cc-line">
          <Field label={`${t('cc_item')} ${i + 1}`} value={l.label} onChange={(label) => setLine(i, { label })} placeholder={t('cc_item_hint')} maxLength={40} />
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('cc_qty')} value={l.qty} onChange={(qty) => setLine(i, { qty })} inputMode="decimal" />
            <Field label={t('cc_each')} value={l.each} onChange={(each) => setLine(i, { each })} inputMode="decimal" />
          </div>
          {calc.lines.length > 1 && (
            <Button variant="ghost" icon="trash" onClick={() => onChange({ ...calc, lines: calc.lines.filter((_, k) => k !== i) })}>
              {t('cc_remove_item')}
            </Button>
          )}
        </div>
      ))}
      <Button icon="plus" block onClick={() => onChange({ ...calc, lines: [...calc.lines, emptyLine()] })}>
        {t('cc_add_item')}
      </Button>
      <Field label={t('cc_unit')} value={calc.unit} onChange={(unit) => onChange({ ...calc, unit })} placeholder={t('cc_unit_hint')} maxLength={12} />
      {Number.isFinite(total) ? (
        <Result
          title={calc.name.trim()}
          items={[...(items.length > 1 ? items.map((x) => ({ label: x.label, value: withUnit(x.n) })) : []), { label: t('cc_total'), value: withUnit(total), big: true }]}
        />
      ) : (
        <p className="text-base text-slate-600 dark:text-slate-300">{t('invalid_input')}</p>
      )}
      <Button variant="ghost" className="!text-red-600" icon="trash" block onClick={() => { if (window.confirm(t('cc_confirm_delete'))) onDelete(); }}>
        {t('cc_delete')}
      </Button>
    </div>
  );
}
