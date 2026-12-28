#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFileSync, mkdirSync, mkdtempSync, renameSync, readdirSync } from 'node:fs';
import { dirname, resolve, basename, extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { z } from 'zod';
import { run, loadKinds } from './core.ts';
import { layoutSchema } from './layout.ts';
import type { Issue } from './types.ts';

const HELP = `chohyo — 帳票（請求書・領収書など）をテキストから PDF にする

使い方:
  chohyo build <data.yaml>     PDF を出す
  chohyo preview <data.yaml>   PNG を出す（目で確かめる用）
  chohyo lint <data.yaml>      検査だけする
  chohyo schema <型|layout>    データ（または配置ファイル）の JSON Schema を出す
  chohyo kinds                 使える型の一覧

オプション:
  -o, --out <file>     出力先（既定: out/<データ名>.pdf）
      --as <型>        データの type を読み替える（請求書のデータから領収書を出す など）
      --layout <file>  配置ファイルを差し替える
      --grid           10mm の方眼を重ねる
      --kinds <dir>    利用者の型を置いたフォルダ（既定: ./kinds）
      --json           結果を JSON で出す（エージェント向け）
`;

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', short: 'o' },
    as: { type: 'string' },
    layout: { type: 'string' },
    kinds: { type: 'string' },
    grid: { type: 'boolean' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});
const [cmd, target] = positionals;

function printIssues(issues: Issue[]) {
  for (const i of issues) {
    console.error(`${i.level === 'error' ? '✗ エラー' : '△ 注意'}  ${i.path}: ${i.message}`);
    if (i.hint) console.error(`          → ${i.hint}`);
  }
}

/** PDF の1ページ目を PNG にする。macOS の Quick Look を使う（ほかの OS では null） */
function toPng(pdfPath: string, pngPath: string): boolean {
  if (process.platform !== 'darwin') return false;
  const tmp = mkdtempSync(join(tmpdir(), 'chohyo-'));
  const r = spawnSync('qlmanage', ['-t', '-s', '1600', '-o', tmp, pdfPath], { stdio: 'ignore' });
  const made = readdirSync(tmp).find((f) => f.endsWith('.png'));
  if (r.status !== 0 || !made) return false;
  renameSync(join(tmp, made), pngPath);
  return true;
}

async function main(): Promise<number> {
  if (o.help || !cmd) {
    console.log(HELP);
    return 0;
  }

  if (cmd === 'kinds') {
    const kinds = await loadKinds(o.kinds && resolve(o.kinds));
    for (const k of kinds.values()) console.log(`${k.name}\t${k.title}`);
    return 0;
  }

  if (cmd === 'schema') {
    const kinds = await loadKinds(o.kinds && resolve(o.kinds));
    const schema = target === 'layout' ? layoutSchema : kinds.get(target ?? '')?.schema;
    if (!schema) {
      console.error(`知らない型です: ${target}。使える型: ${[...kinds.keys()].join(', ')}, layout`);
      return 1;
    }
    console.log(JSON.stringify(z.toJSONSchema(schema, { io: 'input' }), null, 2));
    return 0;
  }

  if (!['build', 'preview', 'lint'].includes(cmd) || !target) {
    console.error(HELP);
    return 1;
  }

  const result = await run(target, { as: o.as, layout: o.layout, grid: o.grid, kindsDir: o.kinds && resolve(o.kinds) });
  const { pdf, svg, ...report } = result;
  let output: string | undefined;

  if (result.ok && pdf && cmd !== 'lint') {
    const stem = basename(target, extname(target)) + (o.as ? `.${o.as}` : '');
    const pdfPath = resolve(cmd === 'build' && o.out ? o.out : `out/${stem}.pdf`);
    mkdirSync(dirname(pdfPath), { recursive: true });
    writeFileSync(pdfPath, pdf);
    output = pdfPath;
    if (cmd === 'preview') {
      const pngPath = resolve(o.out ?? `out/${stem}.png`);
      mkdirSync(dirname(pngPath), { recursive: true });
      if (!toPng(pdfPath, pngPath)) {
        console.error('PNG にできませんでした（いまは macOS のみ対応）。PDF を見てください');
      } else output = pngPath;
    }
  }

  if (o.json) {
    console.log(JSON.stringify({ ...report, output }, null, 2));
  } else {
    printIssues(result.issues);
    if (output) console.log(`✓ ${output}（${result.pages} ページ）`);
    else if (result.ok) console.log('✓ 問題ありません');
  }
  return result.ok ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  },
);
