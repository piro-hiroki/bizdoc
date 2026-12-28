// README に載せる生成物（docs/）を作り直す。ここにあるファイルはすべて、このツールが実際に出したもの。
//   node scripts/docs.ts
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import { run, render, renderPngs } from '../src/index.ts';
import type { Result } from '../src/index.ts';

const root = resolve(import.meta.dirname, '..');
const ex = join(root, 'examples');
const docs = join(root, 'docs');
const samples = join(docs, 'samples');
rmSync(docs, { recursive: true, force: true });
mkdirSync(samples, { recursive: true });

type Case = { name: string; label: string; make: () => Promise<Result> };
const yaml = (name: string, label: string, file: string, opts: { layout?: string; as?: string } = {}): Case =>
  ({ name, label, make: () => run(join(ex, file), { ...opts, kindsDir: join(ex, 'kinds') }) });

const cases: Case[] = [
  yaml('invoice-standard', 'Invoice — standard', 'invoice.yaml'),
  yaml('invoice-classic', 'Invoice — classic', 'invoice.yaml', { layout: 'classic' }),
  yaml('invoice-accent', 'Invoice — accent', 'invoice.yaml', { layout: 'accent' }),
  yaml('invoice-minimal', 'Invoice — minimal', 'invoice.yaml', { layout: 'minimal' }),
  yaml('estimate-accent', 'Estimate with a discount line', 'estimate.yaml', { layout: 'accent' }),
  yaml('delivery-classic', 'Delivery note, mixed tax rates', 'delivery.yaml', { layout: 'classic' }),
  yaml('receipt', 'Receipt, from the invoice data', 'invoice.yaml', { as: 'receipt' }),
  yaml('cover-letter', 'Cover letter — no kind, data + layout only', 'cover-letter.yaml'),
  yaml('certificate', 'Certificate — a user-defined kind', 'certificate.yaml'),
  {
    name: 'work-report',
    label: 'Work report — defined in TypeScript',
    make: async () => {
      const { workReport, sampleData } = await import('../examples/typed/work-report.ts');
      return render(workReport, sampleData, { baseDir: join(ex, 'typed') });
    },
  },
  yaml('invoice-multipage', 'Invoice — 45 lines over two pages', 'invoice-multipage.yaml', { layout: 'accent' }),
];

const W = 1400;
const made: { c: Case; pages: number }[] = [];
for (const c of cases) {
  const r = await c.make();
  const notes = r.issues.map((x) => `    ${x.level}: ${x.path}: ${x.message}`);
  console.log(`${r.ok ? '✓' : '✗'} ${c.name}${notes.length ? '\n' + notes.join('\n') : ''}`);
  if (!r.ok || !r.pdf || !r.svg) process.exit(1);
  writeFileSync(join(samples, `${c.name}.pdf`), r.pdf);
  renderPngs(r.svg, r.pages!, W).forEach((png, i) => writeFileSync(join(samples, `${c.name}${r.pages! > 1 ? `-${i + 1}` : ''}.png`), png));
  made.push({ c, pages: r.pages! });
}

/** 画像を並べた1枚を、このツールと同じ Typst で組む */
function sheet(file: string, columns: number, tileH: number, tiles: { png: string; label: string }[], width: number) {
  const tileW = 62;
  const cell = (t: { png: string; label: string }) =>
    `figure(box(width: ${tileW}mm, height: ${tileH}mm, align(center + horizon, box(stroke: 0.4pt + rgb("#d0d0d5"), image("/${t.png}", width: ${tileW}mm, height: ${tileH}mm, fit: "contain")))), caption: text(size: 8pt, fill: rgb("#444444"), "${t.label}"), supplement: none, numbering: none, gap: 3mm)`;
  const src = `#set page(width: ${columns * (tileW + 8) + 8}mm, height: auto, margin: 8mm, fill: rgb("#f5f5f7"))
#set text(font: ("Helvetica Neue", "Hiragino Sans", "Noto Sans CJK JP"))
#grid(columns: (1fr,) * ${columns}, row-gutter: 7mm, align: center + bottom,
  ${tiles.map(cell).join(',\n  ')}
)`;
  const compiler = NodeCompiler.create({ workspace: samples });
  const compiled = compiler.compile({ mainFileContent: src });
  if (!compiled.result) {
    compiled.printDiagnostics();
    process.exit(1);
  }
  const svg = compiler.plainSvg(compiled.result).replace(/<path class="typst-shape" fill="#ffffff"[^>]*\/>/, '');
  writeFileSync(join(docs, file), renderPngs(svg, 1, width)[0]);
  console.log(`→ docs/${file}`);
}

const single = made.filter((m) => m.pages === 1).map((m) => ({ png: `${m.c.name}.png`, label: m.c.label }));
sheet('gallery.png', 5, 88, single, 2600);
sheet('multipage.png', 2, 88, [1, 2].map((n) => ({ png: `invoice-multipage-${n}.png`, label: `Page ${n} of 2` })), 1400);
