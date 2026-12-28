// 見本をすべて組んで、1枚の一覧（examples/out/gallery.pdf / .png）にする。
//   node scripts/gallery.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import { run } from '../src/node.ts';
import { toPng } from '../src/png.ts';

const ex = resolve(import.meta.dirname, '../examples');
const out = join(ex, 'out/gallery');
mkdirSync(out, { recursive: true });

const cases: [label: string, file: string, opts: { layout?: string; as?: string }][] = [
  ['請求書 / standard', 'invoice.yaml', {}],
  ['請求書 / classic', 'invoice.yaml', { layout: 'classic' }],
  ['請求書 / accent', 'invoice.yaml', { layout: 'accent' }],
  ['請求書 / minimal', 'invoice.yaml', { layout: 'minimal' }],
  ['見積書（値引きあり）/ accent', 'estimate.yaml', { layout: 'accent' }],
  ['納品書（軽減税率あり）/ classic', 'delivery.yaml', { layout: 'classic' }],
  ['請求書（明細12行）/ standard', 'invoice-long.yaml', {}],
  ['請求書（個人宛・税込・印なし）/ minimal', 'invoice-individual.yaml', { layout: 'minimal' }],
  ['領収書（請求書のデータから）', 'invoice.yaml', { as: 'receipt' }],
  ['修了証（利用者が足した型）', 'certificate.yaml', {}],
];

const tiles: string[] = [];
let failed = false;
for (const [i, [label, file, opts]] of cases.entries()) {
  const r = await run(join(ex, file), { ...opts, kindsDir: join(ex, 'kinds') });
  const notes = r.issues.map((x) => `${x.level === 'error' ? '✗' : '△'} ${x.path}: ${x.message}`);
  console.log(`${r.ok ? '✓' : '✗'} ${label}${notes.length ? '\n    ' + notes.join('\n    ') : ''}`);
  if (!r.ok || !r.pdf) {
    failed = true;
    continue;
  }
  const name = `${String(i + 1).padStart(2, '0')}`;
  writeFileSync(join(out, `${name}.pdf`), r.pdf);
  toPng(join(out, `${name}.pdf`), join(out, `${name}.png`), 1200);
  tiles.push(`figure(box(image("/${name}.png", width: 74mm, height: 86mm, fit: "contain")), caption: text(size: 8pt, "${label}"), supplement: none, numbering: none)`);
}

const sheet = `#set page(width: 420mm, height: 215mm, margin: 8mm, fill: rgb("#f4f4f4"))
#set text(font: ("Hiragino Sans", "Noto Sans CJK JP"), lang: "ja")
#grid(columns: (1fr,) * 5, row-gutter: 6mm, align: center + bottom,
  ${tiles.join(',\n  ')}
)`;
const compiler = NodeCompiler.create({ workspace: out });
const compiled = compiler.compile({ mainFileContent: sheet });
if (!compiled.result) {
  compiled.printDiagnostics();
  process.exit(1);
}
writeFileSync(join(ex, 'out/gallery.pdf'), compiler.pdf(compiled.result));
toPng(join(ex, 'out/gallery.pdf'), join(ex, 'out/gallery.png'), 3000);
console.log(`→ ${join(ex, 'out/gallery.png')}`);
process.exit(failed ? 1 : 0);
