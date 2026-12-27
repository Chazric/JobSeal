import { translate } from './i18n';
import { getTemplate, tl } from './templates';
import type { Job, Lang } from './types';

export interface ShareTitle {
  subject: string;
  fileName: string;
}

const LOCALE: Record<Lang, string> = { en: 'en-US', fr: 'fr-FR', es: 'es-ES' };

const forFile = (s: string) => s.replace(/[\\/:*?"<>|#%\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim();

/** Email subject and attachment name for a PDF or video. `tag` keeps files from the same job apart. */
export function shareTitle(
  job: Job,
  what: 'share_photo_report' | 'share_report' | 'share_video',
  o: { lang: Lang; companyName: string; tag: string; ext: string },
): ShareTitle {
  const heading = translate(o.lang, what);
  const work = job.templateId === 'general' ? '' : tl(getTemplate(job.templateId).name, o.lang);
  const customer = (job.customerName || job.sendInfo?.recipientName || '').trim().slice(0, 60);
  const day = new Date(job.createdAt).toLocaleDateString(LOCALE[o.lang], { year: 'numeric', month: 'short', day: 'numeric' });
  const main = [heading, work, customer, day].filter(Boolean).join(' - ');
  const company = o.companyName.trim();
  return {
    subject: company ? `${company}: ${main}` : main,
    fileName: `${forFile([main, job.ticketNo, o.tag].join(' - '))}.${o.ext}`,
  };
}
