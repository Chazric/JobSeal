import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import type { Customer } from '../core/types';
import { deleteCustomer, saveCustomer } from '../data/repo';
import { Button, Card, Empty, Field, Header, Sheet, TextArea } from '../ui/kit';
import { useApp } from '../ui/store';

type Draft = Partial<Customer> & { name: string };

export function CustomerEditor({ draft, onClose }: { draft: Draft | null; onClose: () => void }) {
  const { t } = useApp();
  const [d, setD] = useState<Draft>(draft ?? { name: '' });
  const set = (k: keyof Customer) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  return (
    <Sheet open={!!draft} onClose={onClose} title={d.id ? d.name : t('add_customer')}>
      <div className="space-y-3">
        <Field label={t('name')} value={d.name} onChange={set('name')} />
        <Field label={t('phone')} value={d.phone ?? ''} onChange={set('phone')} inputMode="tel" type="tel" />
        <Field label={t('email')} value={d.email ?? ''} onChange={set('email')} inputMode="email" type="email" />
        <Field label={t('address')} value={d.address ?? ''} onChange={set('address')} />
        <TextArea label={t('notes')} value={d.notes ?? ''} onChange={set('notes')} />
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!d.name.trim()}
          onClick={async () => {
            await saveCustomer(d);
            onClose();
          }}
        >
          {t('save')}
        </Button>
        {d.id && (
          <Button
            variant="danger"
            block
            icon="trash"
            onClick={async () => {
              await deleteCustomer(d.id!);
              onClose();
            }}
          >
            {t('delete')}
          </Button>
        )}
      </div>
    </Sheet>
  );
}

export function Customers() {
  const { t } = useApp();
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), []);
  const counts = useLiveQuery(async () => {
    const m: Record<string, number> = {};
    await db.jobs.each((j) => {
      if (j.customerId) m[j.customerId] = (m[j.customerId] ?? 0) + 1;
    });
    return m;
  }, []);
  const [edit, setEdit] = useState<Draft | null>(null);

  return (
    <>
      <Header title={t('nav_customers')} />
      <main className="space-y-4 p-4">
        <Button variant="primary" size="lg" icon="plus" block onClick={() => setEdit({ name: '' })}>
          {t('add_customer')}
        </Button>
        {customers && customers.length === 0 && <Empty>{t('no_customers')}</Empty>}
        <div className="space-y-3">
          {customers?.map((c) => (
            <Card key={c.id} onClick={() => setEdit(c)}>
              <p className="text-lg font-semibold text-navy-900 dark:text-white">{c.name}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">{[c.phone, c.email].filter(Boolean).join(' · ')}</p>
              {c.address && <p className="text-sm text-slate-500 dark:text-slate-400">{c.address}</p>}
              <p className="text-xs text-slate-500">{counts?.[c.id] ?? 0} {t('jobs_count')}</p>
            </Card>
          ))}
        </div>
      </main>
      {edit && <CustomerEditor key={edit.id ?? 'new'} draft={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
