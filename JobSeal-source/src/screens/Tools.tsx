import { useEffect, useMemo, useState } from 'react';
import { MATERIALS, DUMPSTER_SIZES_YD3, circleVolumeM3, coverageM2, dumpsterFill, loadsNeeded, rectVolumeM3, volumeFromWeightM3, weightTonnes } from '../core/calc';
import { M3_PER_YD3, M_PER_FT, M_PER_IN, M2_PER_FT2, T_PER_SHORT_TON, parseNum } from '../core/units';
import { fmtNum } from '../core/format';
import { newId } from '../core/hash';
import { emptyLine, getCustomCalcs, isBlankCalc, saveCustomCalcs, type CustomCalc } from '../data/custom-calcs';
import type { StrKey } from '../core/i18n';
import { Button, Card, Chip, Field, Header, Select } from '../ui/kit';
import { useApp } from '../ui/store';
import { CustomCalcForm } from './CustomCalc';

type CalcId = 'volume' | 'weight' | 'coverage' | 'loads' | 'dumpster';
const CALCS: CalcId[] = ['volume', 'weight', 'coverage', 'loads', 'dumpster'];

function useUnits() {
  const { settings } = useApp();
  const imp = settings.units === 'imperial';
  return {
    imp,
    len: imp ? 'ft' : 'm',
    lenToM: imp ? M_PER_FT : 1,
    dep: imp ? 'in' : 'cm',
    depToM: imp ? M_PER_IN : 0.01,
    vol: imp ? 'yd³' : 'm³',
    volToM3: imp ? M3_PER_YD3 : 1,
    wt: imp ? 'US ton' : 't',
    wtToT: imp ? T_PER_SHORT_TON : 1,
    area: imp ? 'ft²' : 'm²',
    areaToM2: imp ? M2_PER_FT2 : 1,
    dens: imp ? 'ton/yd³' : 't/m³',
    densToT: imp ? T_PER_SHORT_TON / M3_PER_YD3 : 1,
  };
}

export function Result({ title, items }: { title?: string; items: { label: string; value: string; big?: boolean }[] }) {
  const { t } = useApp();
  const [copied, setCopied] = useState(false);
  const text = [...(title ? [title] : []), ...items.map((i) => `${i.label}: ${i.value}`)].join('\n');
  useEffect(() => setCopied(false), [text]);
  return (
    <div className="space-y-2 rounded-2xl bg-navy-900 p-4 text-white" aria-live="polite" data-testid="calc-result">
      {items.map((i, k) => (
        <div key={k} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 break-words text-sm text-sky-200">{i.label}</span>
          <span className={i.big ? 'text-3xl font-bold' : 'text-lg font-semibold'}>{i.value}</span>
        </div>
      ))}
      <Button variant="ghost" className="!text-sky-200" onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}>
        {copied ? t('copied') : t('use_in_job')}
      </Button>
    </div>
  );
}

function MaterialSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useApp();
  return <Select label={t('material_type')} value={value} onChange={onChange} options={MATERIALS.map((m) => ({ value: m.id, label: t(`mat_${m.id}` as StrKey) }))} />;
}

const density = (id: string) => MATERIALS.find((m) => m.id === id)?.densityTPerM3 ?? 1.6;
const ok = (...n: number[]) => n.every((x) => Number.isFinite(x) && x >= 0);

function VolumeCalc() {
  const { t, lang } = useApp();
  const u = useUnits();
  const [shape, setShape] = useState<'rect' | 'circle'>('rect');
  const [l, setL] = useState('');
  const [w, setW] = useState('');
  const [d, setD] = useState('');
  const [mat, setMat] = useState('gravel');
  const res = useMemo(() => {
    const L = parseNum(l), W = parseNum(w), D = parseNum(d);
    if (shape === 'rect' ? !ok(L, W, D) : !ok(L, D)) return null;
    const m3 = shape === 'rect' ? rectVolumeM3(L * u.lenToM, W * u.lenToM, D * u.depToM) : circleVolumeM3(L * u.lenToM, D * u.depToM);
    return { vol: m3 / u.volToM3, wt: weightTonnes(m3, density(mat)) / u.wtToT };
  }, [l, w, d, shape, mat, u]);
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Chip active={shape === 'rect'} onClick={() => setShape('rect')}>{t('rectangle')}</Chip>
        <Chip active={shape === 'circle'} onClick={() => setShape('circle')}>{t('circle')}</Chip>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={shape === 'rect' ? t('length') : t('diameter')} value={l} onChange={setL} inputMode="decimal" suffix={u.len} />
        {shape === 'rect' && <Field label={t('width')} value={w} onChange={setW} inputMode="decimal" suffix={u.len} />}
        <Field label={t('depth')} value={d} onChange={setD} inputMode="decimal" suffix={u.dep} />
      </div>
      <MaterialSelect value={mat} onChange={setMat} />
      {res ? <Result items={[{ label: t('volume'), value: `${fmtNum(res.vol, lang)} ${u.vol}`, big: true }, { label: `${t('weight')} (${t(`mat_${mat}` as StrKey)})`, value: `≈ ${fmtNum(res.wt, lang)} ${u.wt}` }]} /> : <p className="text-sm text-slate-600">{t('invalid_input')}</p>}
    </div>
  );
}

function WeightCalc() {
  const { t, lang } = useApp();
  const u = useUnits();
  const [mode, setMode] = useState<'v2w' | 'w2v'>('w2v');
  const [val, setVal] = useState('');
  const [mat, setMat] = useState('gravel');
  const [dens, setDens] = useState('');
  const dTPerM3 = parseNum(dens) > 0 ? parseNum(dens) * u.densToT : density(mat);
  const n = parseNum(val);
  const out = ok(n) ? (mode === 'v2w' ? weightTonnes(n * u.volToM3, dTPerM3) / u.wtToT : volumeFromWeightM3(n * u.wtToT, dTPerM3) / u.volToM3) : NaN;
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Chip active={mode === 'w2v'} onClick={() => setMode('w2v')}>{t('weight')} → {t('volume')}</Chip>
        <Chip active={mode === 'v2w'} onClick={() => setMode('v2w')}>{t('volume')} → {t('weight')}</Chip>
      </div>
      <Field label={mode === 'v2w' ? t('volume') : t('weight')} value={val} onChange={setVal} inputMode="decimal" suffix={mode === 'v2w' ? u.vol : u.wt} />
      <MaterialSelect value={mat} onChange={(v) => { setMat(v); setDens(''); }} />
      <Field label={`${t('density')} (${fmtNum(density(mat) / u.densToT, lang)} ${u.dens})`} value={dens} onChange={setDens} inputMode="decimal" suffix={u.dens} />
      {Number.isFinite(out) ? <Result items={[{ label: mode === 'v2w' ? t('weight') : t('volume'), value: `${fmtNum(out, lang)} ${mode === 'v2w' ? u.wt : u.vol}`, big: true }]} /> : <p className="text-sm text-slate-600">{t('invalid_input')}</p>}
    </div>
  );
}

function CoverageCalc() {
  const { t, lang } = useApp();
  const u = useUnits();
  const [v, setV] = useState('');
  const [d, setD] = useState('');
  const V = parseNum(v), D = parseNum(d);
  const area = ok(V) && D > 0 ? coverageM2(V * u.volToM3, D * u.depToM) / u.areaToM2 : NaN;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('volume')} value={v} onChange={setV} inputMode="decimal" suffix={u.vol} />
        <Field label={t('depth')} value={d} onChange={setD} inputMode="decimal" suffix={u.dep} />
      </div>
      {Number.isFinite(area) ? <Result items={[{ label: t('area'), value: `${fmtNum(area, lang, 0)} ${u.area}`, big: true }]} /> : <p className="text-sm text-slate-600">{t('invalid_input')}</p>}
    </div>
  );
}

function LoadsCalc() {
  const { t, lang } = useApp();
  const u = useUnits();
  const [total, setTotal] = useState('');
  const [cap, setCap] = useState(u.imp ? '14' : '10');
  const [pay, setPay] = useState(u.imp ? '15' : '13');
  const [mat, setMat] = useState('gravel');
  const T = parseNum(total), C = parseNum(cap), P = parseNum(pay);
  const res = ok(T) && C > 0 ? loadsNeeded(T * u.volToM3, C * u.volToM3, density(mat), P > 0 ? P * u.wtToT : undefined) : null;
  return (
    <div className="space-y-3">
      <Field label={t('volume')} value={total} onChange={setTotal} inputMode="decimal" suffix={u.vol} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('truck_capacity')} value={cap} onChange={setCap} inputMode="decimal" suffix={u.vol} />
        <Field label={t('payload')} value={pay} onChange={setPay} inputMode="decimal" suffix={u.wt} />
      </div>
      <MaterialSelect value={mat} onChange={setMat} />
      {res ? <Result items={[{ label: t('loads'), value: String(res.loads), big: true }, { label: '', value: res.limitedBy === 'weight' ? t('limited_weight') : t('limited_volume') }]} /> : <p className="text-sm text-slate-600">{t('invalid_input')}</p>}
      <p className="text-xs text-slate-600">{fmtNum(density(mat) / u.densToT, lang)} {u.dens}</p>
    </div>
  );
}

function DumpsterCalc() {
  const { t, lang } = useApp();
  const u = useUnits();
  const [v, setV] = useState('');
  const [size, setSize] = useState('20');
  const V = parseNum(v);
  const res = ok(V) ? dumpsterFill(V * u.volToM3, Number(size)) : null;
  return (
    <div className="space-y-3">
      <Field label={t('debris_volume')} value={v} onChange={setV} inputMode="decimal" suffix={u.vol} />
      <Select label={t('container')} value={size} onChange={setSize} options={DUMPSTER_SIZES_YD3.map((s) => ({ value: String(s), label: `${s} yd³ (${fmtNum(s * M3_PER_YD3, lang, 1)} m³)` }))} />
      {res ? (
        <Result
          items={[
            { label: t('fill'), value: `${fmtNum(res.percent, lang, 0)} %${res.overfilled ? ` — ${t('overfilled')}` : ''}`, big: true },
            { label: t('recommended'), value: res.recommendedYd3 ? `${res.recommendedYd3} yd³` : t('too_big') },
          ]}
        />
      ) : (
        <p className="text-sm text-slate-600">{t('invalid_input')}</p>
      )}
    </div>
  );
}

const BUILT_IN = { volume: VolumeCalc, weight: WeightCalc, coverage: CoverageCalc, loads: LoadsCalc, dumpster: DumpsterCalc };

export function Tools() {
  const { t, back } = useApp();
  const [calc, setCalc] = useState<string>('volume');
  const [own, setOwn] = useState<CustomCalc[] | null>(null);
  useEffect(() => {
    getCustomCalcs().then(setOwn);
  }, []);
  const mine = own?.find((c) => c.id === calc);
  const C = BUILT_IN[calc as CalcId] ?? VolumeCalc;

  const save = (next: CustomCalc[]) => {
    setOwn(next);
    void saveCustomCalcs(next);
  };
  const add = () => {
    if (!own) return;
    const blank = own.find(isBlankCalc) ?? { id: newId(), name: '', unit: '', lines: [emptyLine()] };
    if (!own.includes(blank)) setOwn([...own, blank]);
    setCalc(blank.id);
  };

  return (
    <>
      <Header title={t('nav_tools')} onBack={back} backLabel />
      <main className="space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          {CALCS.map((c) => (
            <Chip key={c} active={calc === c} onClick={() => setCalc(c)}>
              {t(`calc_${c}` as StrKey)}
            </Chip>
          ))}
          {own?.map((c) => (
            <Chip key={c.id} active={calc === c.id} onClick={() => setCalc(c.id)}>
              {c.name.trim() || t('cc_untitled')}
            </Chip>
          ))}
        </div>
        <Button variant="primary" icon="plus" block onClick={add} data-testid="cc-add">
          {t('cc_add')}
        </Button>
        <Card>
          {mine && own ? (
            <CustomCalcForm
              key={mine.id}
              calc={mine}
              onChange={(c) => save(own.map((x) => (x.id === c.id ? c : x)))}
              onDelete={() => {
                save(own.filter((x) => x.id !== mine.id));
                setCalc('volume');
              }}
            />
          ) : (
            <C key={calc} />
          )}
        </Card>
        {!mine && <p className="text-xs text-slate-600 dark:text-slate-400">{t('estimate_note')}</p>}
      </main>
    </>
  );
}
