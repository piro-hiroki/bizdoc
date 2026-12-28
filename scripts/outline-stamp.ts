// 見本の印影（examples/assets/stamp.svg）を作り直す。
// 文字をフォントに頼らない輪郭にしておくと、どの環境・どの描画でも同じ形で出る。
//   node scripts/outline-stamp.ts
import { writeFileSync } from 'node:fs';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';

const red = 'rgb("#c8281e")';
const source = `#set page(width: 100pt, height: 100pt, margin: 0pt, fill: none)
#set text(font: ("Hiragino Mincho ProN", "Noto Serif CJK JP", "Yu Mincho"), size: 31pt, weight: "bold", fill: ${red}, top-edge: "bounds", bottom-edge: "bounds")
#place(top + left, dx: 4pt, dy: 4pt, rect(width: 92pt, height: 92pt, radius: 6pt, stroke: 5pt + ${red}))
#place(top + left, line(start: (50pt, 12pt), end: (50pt, 88pt), stroke: 1.5pt + ${red}))
#let at(x, y, c) = place(top + left, dx: x, dy: y, box(width: 34pt, height: 31pt, align(center + horizon, c)))
#at(55pt, 14pt)[見]
#at(55pt, 54pt)[本]
#at(11pt, 14pt)[之]
#at(11pt, 54pt)[印]
`;
const compiler = NodeCompiler.create();
const doc = compiler.compile({ mainFileContent: source });
if (!doc.result) {
  doc.printDiagnostics();
  process.exit(1);
}
const svg = compiler.plainSvg(doc.result).replace(/<path class="typst-shape" fill="#ffffff"[^>]*\/>\s*/, '');
writeFileSync(new URL('../examples/assets/stamp.svg', import.meta.url), svg);
console.log(`stamp.svg: ${svg.length} bytes, <text> ${svg.includes('<text') ? 'あり' : 'なし'}`);
