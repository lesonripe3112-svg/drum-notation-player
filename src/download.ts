// Saves a .mid file on the viewer's device. A page published on claude.ai may
// only save through its `downloads` feature, which does not take .mid files, so
// there the file goes in a .zip. Anywhere else the browser saves the .mid itself.

import { zipFile } from './zip';

interface Downloads {
  save(file: { filename: string; data: Uint8Array }): Promise<unknown>;
}
interface ClaudeHost {
  use(name: 'downloads'): Promise<Downloads | null>;
}

const host = () => (window as unknown as { claude?: ClaudeHost }).claude;

let ready: Promise<Downloads | null> | undefined;
const getDownloads = () => (ready ??= host()!.use('downloads').catch(() => null));

/** Whether files can be saved here. Asking early also makes the first save quick. */
export const canDownload = async () => !host()?.use || !!(await getDownloads());

/** Returns the name of the saved file, or null if the viewer said no. */
export async function downloadMidi(name: string, data: Uint8Array<ArrayBuffer>): Promise<string | null> {
  if (!host()?.use) {
    const url = URL.createObjectURL(new Blob([data], { type: 'audio/midi' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return name;
  }
  const downloads = await getDownloads();
  if (!downloads) throw new Error('Files cannot be saved here. Open the page on claude.ai to download.');
  const filename = name.replace(/\.mid$/, '.zip');
  try {
    await downloads.save({ filename, data: zipFile(name, data) });
    return filename;
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'declined') return null;
    if (code === 'rate_limited') throw new Error('A download is already waiting. Answer it, or try again in a moment.');
    if (code === 'host_unavailable') throw new Error('This app cannot save files. Open the page in a browser or on a computer to download.');
    throw new Error('The file could not be saved here. Try again, or open the page in a browser.');
  }
}
