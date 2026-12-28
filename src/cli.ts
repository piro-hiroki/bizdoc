#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename, extname } from 'node:path';
import { z } from 'zod';
import { run, loadKinds, listLayouts } from './node.ts';
import { renderPngs } from './png.ts';
import { layoutSchema } from './layout.ts';
import type { Issue } from './types.ts';

const HELP = `bizdoc — 帳票（請求書・領収書など）をテキストから PDF にする

使い方:
  bizdoc build <data.yaml>     PDF を出す
  bizdoc preview <data.yaml>   PNG を出す（目で確かめる用）
  bizdoc lint <data.yaml>      検査だけする
  bizdoc schema <型|layout>    データ（または配置ファイル）の JSON Schema を出す
  bizdoc kinds                 使える型の一覧
  bizdoc layouts               組み込みの配置（デザイン）の一覧

オプション:
  -o, --out <file>     出力先（既定: out/<データ名>.pdf）
      --as <型>        データの type を読み替える（請求書のデータから領収書を出す など）
      --layout <名前|file>  配置を差し替える（classic などの名前か、ファイル）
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

  if (cmd === 'layouts') {
    for (const l of listLayouts()) console.log(l);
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
  let outputs: string[] | undefined;

  if (result.ok && pdf && cmd !== 'lint') {
    const stem = basename(target, extname(target)) + (o.as ? `.${o.as}` : '');
    const pdfPath = resolve(cmd === 'build' && o.out ? o.out : `out/${stem}.pdf`);
    mkdirSync(dirname(pdfPath), { recursive: true });
    writeFileSync(pdfPath, pdf);
    output = pdfPath;
    if (cmd === 'preview') {
      // 1ページなら <名前>.png、複数ページなら <名前>-1.png, <名前>-2.png, ...
      const pngPath = resolve(o.out ?? `out/${stem}.png`);
      mkdirSync(dirname(pngPath), { recursive: true });
      const pngs = renderPngs(svg!, result.pages!);
      outputs = pngs.map((png, i) => {
        const path = pngs.length === 1 ? pngPath : pngPath.replace(/(\.png)?$/, `-${i + 1}.png`);
        writeFileSync(path, png);
        return path;
      });
      output = outputs[0];
    }
  }

  if (o.json) {
    console.log(JSON.stringify({ ...report, output, outputs }, null, 2));
  } else {
    printIssues(result.issues);
    if (outputs && outputs.length > 1) for (const p of outputs) console.log(`✓ ${p}`);
    else if (output) console.log(`✓ ${output}（${result.pages} ページ）`);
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
