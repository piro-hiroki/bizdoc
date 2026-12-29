#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename, extname } from 'node:path';
import { run, loadKinds, listLayouts } from './node.ts';
import { renderPngs, pageSvgs } from './png.ts';
import { layoutSchema } from './layout.ts';
import type { Issue } from './types.ts';
import { L, isLang, setLang, getLang, pick } from './i18n.ts';
import { jsonSchema } from './schema.ts';

const HELP_JA = `bizdoc — 帳票（請求書・領収書など）をテキストから PDF・PNG・SVG にする

使い方:
  bizdoc build <data.yaml>     PDF を出す（-o の拡張子か --format で PNG・SVG も）
  bizdoc preview <data.yaml>   PNG を出す（build --format png と同じ）
  bizdoc lint <data.yaml>      検査だけする
  bizdoc schema <型|layout>    データ（または配置ファイル）の JSON Schema を出す
  bizdoc kinds                 使える型の一覧
  bizdoc layouts               組み込みの配置（デザイン）の一覧
  bizdoc mcp                   AI クライアント向けの MCP サーバーを手元で起動する（stdio）

オプション:
  -o, --out <file>     出力先（既定: out/<データ名>.pdf）。.png / .svg なら、その形式で出す
      --format <形式>  pdf | png | svg（-o の拡張子より優先）
      --dpi <数>       PNG の解像度（既定: 200。印刷向けは 300）
      --transparent    PNG の背景を透明にする
      --as <型>        データの type を読み替える（請求書のデータから領収書を出す など）
      --layout <名前|file>  配置を差し替える（classic などの名前か、ファイル）
      --grid           10mm の方眼を重ねる
      --kinds <dir>    利用者の型を置いたフォルダ（既定: ./kinds）
      --json           結果を JSON で出す（エージェント向け）
      --lang <ja|en>   指摘やメッセージの言語（既定: BIZDOC_LANG か LANG から）
`;

const HELP_EN = `bizdoc — business documents (invoices, receipts, ...) from text to PDF, PNG or SVG

Usage:
  bizdoc build <data.yaml>     Write a PDF (PNG or SVG with the extension of -o, or --format)
  bizdoc preview <data.yaml>   Write PNGs (same as build --format png)
  bizdoc lint <data.yaml>      Check only
  bizdoc schema <kind|layout>  Print the JSON Schema of a kind's data, or of layout files
  bizdoc kinds                 List the document kinds
  bizdoc layouts               List the built-in layouts
  bizdoc mcp                   Start a local MCP server for AI clients (stdio)

Options:
  -o, --out <file>     Output path (default: out/<data name>.pdf). .png / .svg pick that format
      --format <fmt>   pdf | png | svg (wins over the extension of -o)
      --dpi <n>        PNG resolution (default: 200; 300 for print)
      --transparent    Transparent PNG background
      --as <kind>      Read the data as another kind (e.g. a receipt from invoice data)
      --layout <name|file>  Use another layout (a name such as classic, or a file)
      --grid           Overlay a 10 mm grid
      --kinds <dir>    Folder with your own kinds (default: ./kinds)
      --json           Print the result as JSON (for agents)
      --lang <ja|en>   Language of issues and messages (default: from BIZDOC_LANG or LANG)
`;

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', short: 'o' },
    as: { type: 'string' },
    layout: { type: 'string' },
    kinds: { type: 'string' },
    grid: { type: 'boolean' },
    format: { type: 'string' },
    dpi: { type: 'string' },
    transparent: { type: 'boolean' },
    json: { type: 'boolean' },
    lang: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
const [cmd, target] = positionals;
if (o.lang !== undefined) {
  if (!isLang(o.lang)) {
    console.error(`--lang: ja | en (got ${o.lang})`);
    process.exit(1);
  }
  setLang(o.lang);
}
const HELP = () => L(HELP_JA, HELP_EN);

function printIssues(issues: Issue[]) {
  for (const i of issues) {
    console.error(`${i.level === 'error' ? L('✗ エラー', '✗ error') : L('△ 注意', '△ warning')}  ${i.path}: ${i.message}`);
    if (i.hint) console.error(`          → ${i.hint}`);
  }
}

async function main(): Promise<number> {
  if (o.help || !cmd) {
    console.log(HELP());
    return 0;
  }

  if (cmd === 'mcp') {
    await (await import('./mcp.ts')).serve();
    return 0;
  }

  if (cmd === 'kinds') {
    const kinds = await loadKinds(o.kinds && resolve(o.kinds));
    for (const k of kinds.values()) console.log(`${k.name}\t${pick(k.title)}`);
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
      console.error(L(`知らない型です: ${target}。使える型: `, `Unknown kind: ${target}. Available: `) + [...kinds.keys()].join(', ') + ', layout');
      return 1;
    }
    console.log(JSON.stringify(jsonSchema(schema), null, 2));
    return 0;
  }

  if (!['build', 'preview', 'lint'].includes(cmd) || !target) {
    console.error(HELP());
    return 1;
  }

  const result = await run(target, { as: o.as, layout: o.layout, grid: o.grid, lang: getLang(), kindsDir: o.kinds && resolve(o.kinds) });
  const { pdf, svg, ...report } = result;
  let output: string | undefined;
  let outputs: string[] | undefined;

  if (result.ok && pdf && cmd !== 'lint') {
    const stem = basename(target, extname(target)) + (o.as ? `.${o.as}` : '');
    const format = (o.format ?? (cmd === 'preview' ? 'png' : extname(o.out ?? '').slice(1).toLowerCase() || 'pdf'));
    if (!['pdf', 'png', 'svg'].includes(format)) throw new Error(L(`知らない形式です: ${format}。使える形式: pdf, png, svg`, `Unknown format: ${format}. Use pdf, png or svg`));
    const dpi = o.dpi === undefined ? undefined : Number(o.dpi);
    if (dpi !== undefined && !(dpi >= 36 && dpi <= 1200)) throw new Error(L(`--dpi は 36〜1200 の数で指定します: ${o.dpi}`, `--dpi must be a number from 36 to 1200: ${o.dpi}`));
    const outPath = resolve(o.out ?? `out/${stem}.${format}`);
    mkdirSync(dirname(outPath), { recursive: true });

    if (format === 'pdf') {
      writeFileSync(outPath, pdf);
      output = outPath;
    } else {
      // 画像は1ページ1ファイル。1ページなら <名前>.png、複数ページなら <名前>-1.png, <名前>-2.png, ...
      const files: (string | Buffer)[] = format === 'png'
        ? renderPngs(svg!, result.pages!, { dpi, transparent: o.transparent })
        : pageSvgs(svg!, result.pages!);
      const ext = new RegExp(`(\\.${format})?$`, 'i');
      outputs = files.map((file, i) => {
        const path = files.length === 1 ? outPath : outPath.replace(ext, `-${i + 1}.${format}`);
        writeFileSync(path, file);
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
    else if (output) console.log(L(`✓ ${output}（${result.pages} ページ）`, `✓ ${output} (${result.pages} page${result.pages === 1 ? '' : 's'})`));
    else if (result.ok) console.log(L('✓ 問題ありません', '✓ No problems'));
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
