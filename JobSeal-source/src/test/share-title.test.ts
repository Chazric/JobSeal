import { describe, expect, it } from 'vitest';
import { shareTitle } from '../core/share-title';
import type { Job } from '../core/types';

const job = { templateId: 'dump_truck', customerName: 'ABC / Supply', ticketNo: 'DP-261227-0002', createdAt: new Date(2026, 11, 27, 12).getTime() } as Job;

describe('email subject and attachment name', () => {
  it('names the work, customer and date', () => {
    expect(shareTitle(job, 'share_photo_report', { lang: 'en', tag: 'v1', ext: 'pdf' })).toEqual({
      subject: 'JobSeal: Job Photos and Report - DP-261227-0002 - Dump truck delivery - ABC / Supply - Dec 27, 2026',
      fileName: 'Job Photos and Report - DP-261227-0002 - Dump truck delivery - ABC Supply - Dec 27, 2026 - v1.pdf',
    });
  });

  it('leaves out what is blank', () => {
    const plain = { ...job, templateId: 'general', customerName: '' };
    expect(shareTitle(plain, 'share_video', { lang: 'en', tag: '163256', ext: 'mp4' })).toEqual({
      subject: 'JobSeal: Job Video - DP-261227-0002 - Dec 27, 2026',
      fileName: 'Job Video - DP-261227-0002 - Dec 27, 2026 - 163256.mp4',
    });
  });

  it('uses the category the user typed', () => {
    const own = { ...job, templateId: 'general', customType: 'Pool cleaning' };
    expect(shareTitle(own, 'share_video', { lang: 'fr', tag: '1', ext: 'mp4' }).subject).toContain(' - Pool cleaning - ABC / Supply - ');
  });
});
