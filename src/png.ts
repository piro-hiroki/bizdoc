import { mkdtempSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

/** PDF の1ページ目を PNG にする。macOS の Quick Look を使う（ほかの OS では false） */
export function toPng(pdfPath: string, pngPath: string, size = 1600): boolean {
  if (process.platform !== 'darwin') return false;
  const tmp = mkdtempSync(join(tmpdir(), 'chohyo-'));
  const r = spawnSync('qlmanage', ['-t', '-s', String(size), '-o', tmp, pdfPath], { stdio: 'ignore' });
  const made = readdirSync(tmp).find((f) => f.endsWith('.png'));
  if (r.status !== 0 || !made) return false;
  renameSync(join(tmp, made), pngPath);
  return true;
}
