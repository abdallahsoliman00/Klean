import { useEffect } from 'react';
import { desktopDownloads, type DownloadEnd } from '../api/desktop';
import { useStore } from '../store';

/** In the desktop app, a toast for each download as it ends: saved, with Show in folder, or failed. */
export function useDesktopDownloads() {
  useEffect(() => desktopDownloads.onEnd(announce), []);
}

function announce({ id, name, saved }: DownloadEnd) {
  const { toast } = useStore.getState();
  if (!saved) return toast(`${name} couldn’t be saved to Downloads.`);
  toast(`Saved ${name} to Downloads`, {
    label: 'Show in folder',
    run: () => void desktopDownloads.show(id).catch((e: Error) => toast(e.message)),
  });
}
