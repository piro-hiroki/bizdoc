// 配置（layout）とデータから Typst のソースを作る。
import type { Layout, Element } from './layout.ts';
import { pageSize } from './layout.ts';
import { render, truthy, lookup } from './template.ts';

const DEFAULT_FONTS = ['Hiragino Sans', 'Noto Sans CJK JP', 'Noto Sans JP', 'Yu Gothic', 'BIZ UDPGothic'];

const str = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const mm = (n: number) => `${Math.round(n * 1000) / 1000}mm`;
const rgb = (c: string) => `rgb(${str(c)})`;
const ident = (id: string) => id.replace(/[^A-Za-z0-9]/g, '_');

/** 改行を含む文字列を Typst の中身にする */
function body(value: string): string {
  const parts = value.split('\n').map(str);
  return `{ ${parts.join('; linebreak(); ')} }`;
}

function textExpr(value: string, o: { size?: number; weight?: string; color?: string }): string {
  const args: string[] = [];
  if (o.size) args.push(`size: ${o.size}pt`);
  if (o.weight) args.push(`weight: ${str(o.weight)}`);
  if (o.color) args.push(`fill: ${rgb(o.color)}`);
  return `text(${[...args, body(value)].join(', ')})`;
}

export type BuildOptions = {
  grid?: boolean;
  /** 画像の参照（データや配置に書かれたパス）を、Typst から読める仮想パスに変える */
  asset: (src: string) => string;
};

export function toTypst(layout: Layout, ctx: unknown, opts: BuildOptions): string {
  const [W, H] = pageSize(layout);
  const fonts = layout.font ? [layout.font].flat().concat(DEFAULT_FONTS) : DEFAULT_FONTS;
  const out: string[] = [
    `#set page(width: ${mm(W)}, height: ${mm(H)}, margin: 0mm)`,
    `#set text(font: (${fonts.map(str).join(', ')},), size: ${layout.size}pt, lang: "ja", cjk-latin-spacing: none, top-edge: "ascender", bottom-edge: "descender")`,
    `#set par(leading: 0.45em, spacing: 0.45em)`,
    `#context {`,
  ];
  const known = new Set<string>();

  layout.elements.forEach((el: Element, i: number) => {
    const id = el.id ?? `e${i}`;
    const v = ident(id);
    if (el.below && !known.has(el.below)) {
      throw new Error(`要素 ${id}: below: ${el.below} が見つかりません（それより前に id: ${el.below} の要素が必要です）`);
    }
    const yOf = (y: number) => (el.below ? `bot_${ident(el.below)} + ${mm(y)}` : mm(y));
    known.add(id);

    const skip = (y: number) => out.push(`  let bot_${v} = ${yOf(y)}`);
    if (el.when && !truthy(el.when, ctx)) {
      return skip(el.type === 'line' ? el.from[1] : el.at[1]);
    }

    if (el.type === 'line') {
      const stroke = `${el.stroke ?? 0.5}pt + ${rgb(el.color ?? '#000000')}`;
      out.push(
        `  let bot_${v} = ${yOf(Math.max(el.from[1], el.to[1]))}`,
        `  place(top + left, line(start: (${mm(el.from[0])}, ${yOf(el.from[1])}), end: (${mm(el.to[0])}, ${yOf(el.to[1])}), stroke: ${stroke}))`,
      );
      return;
    }

    if (el.type === 'rect') {
      const args = [`width: ${mm(el.size[0])}`, `height: ${mm(el.size[1])}`];
      args.push(`stroke: ${el.stroke === 0 ? 'none' : `${el.stroke ?? 0.5}pt + ${rgb(el.color ?? '#000000')}`}`);
      if (el.fill) args.push(`fill: ${rgb(el.fill)}`);
      if (el.radius) args.push(`radius: ${mm(el.radius)}`);
      out.push(
        `  let bot_${v} = ${yOf(el.at[1])} + ${mm(el.size[1])}`,
        `  place(top + left, dx: ${mm(el.at[0])}, dy: ${yOf(el.at[1])}, rect(${args.join(', ')}))`,
      );
      return;
    }

    // ここから下は、置いてみないと大きさが分からない要素。measure して位置と大きさを記録する。
    let content: string;
    let anchor: 'left' | 'center' | 'right' = 'left';

    if (el.type === 'text') {
      const value = render(el.value, ctx);
      if (value === '') return skip(el.at[1]);
      content = textExpr(value, el);
      if (el.width) content = `box(width: ${mm(el.width)}, align(${el.align ?? 'left'}, ${content}))`;
      else anchor = el.align ?? 'left';
    } else if (el.type === 'image') {
      const src = render(el.src, ctx);
      if (src === '') return skip(el.at[1]);
      const args = [str(opts.asset(src))];
      if (el.width) args.push(`width: ${mm(el.width)}`);
      if (el.height) args.push(`height: ${mm(el.height)}`);
      content = `image(${args.join(', ')})`;
    } else {
      const rows = lookup(el.source, ctx);
      if (!Array.isArray(rows)) throw new Error(`表 ${id}: source: ${el.source} が配列ではありません`);
      const size = { size: el.size };
      const cols = el.columns;
      const cells: string[] = [];
      if (el.header !== false) {
        cells.push(`table.header(${cols.map((c) => textExpr(c.header ?? '', { ...size, weight: 'bold', color: el.header_color })).join(', ')})`);
      }
      rows.forEach((row, n) => {
        const weight = el.bold_last && n === rows.length - 1 ? 'bold' : undefined;
        for (const c of cols) cells.push(textExpr(render(c.value, row, ctx), { ...size, weight, color: c.color }));
      });
      const style = el.style ?? 'lines';
      const stroke = style === 'grid' ? `0.4pt + rgb("#999999")` : style === 'lines' ? `(rest: none, bottom: 0.4pt + rgb("#bbbbbb"))` : 'none';
      const fill = el.header !== false ? `(x, y) => if y == 0 { ${rgb(el.header_fill ?? '#f2f2f2')} }` : 'none';
      content = `block(width: ${mm(el.width)}, table(
      columns: (${cols.map((c) => (c.width ? mm(c.width) : '1fr')).join(', ')},),
      align: (${cols.map((c) => c.align ?? 'left').join(', ')},),
      inset: (x: ${mm(el.inset?.[0] ?? 1.5)}, y: ${mm(el.inset?.[1] ?? 2)}), stroke: ${stroke}, fill: ${fill},
      ${cells.join(',\n      ')}
    ))`;
    }

    const shift = anchor === 'right' ? ` - m_${v}.width` : anchor === 'center' ? ` - m_${v}.width / 2` : '';
    out.push(
      `  let c_${v} = ${content}`,
      `  let m_${v} = measure(c_${v})`,
      `  let x_${v} = ${mm(el.at[0])}${shift}`,
      `  let y_${v} = ${yOf(el.at[1])}`,
      `  let bot_${v} = y_${v} + m_${v}.height`,
      `  place(top + left, dx: x_${v}, dy: y_${v}, c_${v})`,
      `  [#metadata((id: ${str(id)}, type: ${str(el.type)}, x: x_${v}.mm(), y: y_${v}.mm(), w: m_${v}.width.mm(), h: m_${v}.height.mm())) <bizdoc-box>]`,
    );
  });

  out.push('}');
  if (opts.grid) out.push(grid(W, H));
  return out.join('\n') + '\n';
}

/** 座標合わせ用の 10mm 方眼 */
function grid(W: number, H: number): string {
  const c = 'rgb("#3b82f6")';
  const out: string[] = [];
  for (let x = 10; x < W; x += 10) {
    const major = x % 50 === 0;
    out.push(`#place(top + left, line(start: (${x}mm, 0mm), end: (${x}mm, ${H}mm), stroke: ${major ? 0.5 : 0.2}pt + ${c}))`);
    out.push(`#place(top + left, dx: ${x + 0.5}mm, dy: 1mm, text(size: 5pt, fill: ${c}, "${x}"))`);
  }
  for (let y = 10; y < H; y += 10) {
    const major = y % 50 === 0;
    out.push(`#place(top + left, line(start: (0mm, ${y}mm), end: (${W}mm, ${y}mm), stroke: ${major ? 0.5 : 0.2}pt + ${c}))`);
    out.push(`#place(top + left, dx: 1mm, dy: ${y + 0.5}mm, text(size: 5pt, fill: ${c}, "${y}"))`);
  }
  return out.join('\n');
}
