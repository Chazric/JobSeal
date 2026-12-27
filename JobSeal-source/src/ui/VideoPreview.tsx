import { useEffect, useState } from 'react';
import type { VideoMeta } from '../core/types';
import { db } from '../data/db';
import { EMAIL_VIDEO_LIMIT, hasNativeVideo } from '../data/media';
import { toMp4 } from '../data/mp4';
import { markVideoShared } from '../data/repo';
import { shareVideo } from '../data/share';
import { Button } from './kit';
import { useApp } from './store';

export function VideoPreview({ video }: { video: VideoMeta }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    let obj: string | undefined;
    db.videoData.get(video.id).then((d) => {
      if (!d || !alive) return;
      obj = URL.createObjectURL(new Blob([d.original], { type: video.mime }));
      setUrl(obj);
    });
    return () => {
      alive = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [video.id, video.mime]);
  if (!url) return null;
  return <video src={url} controls playsInline className="max-h-56 w-full rounded-xl bg-black" />;
}

export function SendVideoButton({ video }: { video: VideoMeta }) {
  const { t, lang, toast } = useApp();
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const saved = await db.videoData.get(video.id);
      if (!saved) throw new Error('missing');
      const copy = await toMp4(saved.original, video.fileName, video.mime);
      const sentAs = await shareVideo(video, copy, lang);
      if (sentAs) await markVideoShared(video, sentAs);
    } catch (e) {
      toast(`${t('err_generic')}: ${(e as Error).message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <Button variant="primary" size="lg" block icon="share" onClick={() => void send()} disabled={busy} data-testid="send-video">
        {busy ? t('working') : t('send_video')}
      </Button>
      {video.bytes > EMAIL_VIDEO_LIMIT && <p className="text-xs text-slate-500 dark:text-slate-400">{t(hasNativeVideo() ? 'video_smaller_copy' : 'video_email_limit')}</p>}
    </div>
  );
}
