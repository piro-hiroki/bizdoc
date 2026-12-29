// 配置（layout）とデータから Typst のソースを作る。
//
// 要素は3つの置き方に分かれる。
//   固定   … 1ページ目の決まった座標（既定）
//   全ページ … every_page: true。背景として全ページの同じ座標
//   流し込み … flow: true の表と、それに below でつながる要素。表は改ページし、つながる要素は表の最後に付いて動く
import type { Layout, Element } from './layout.ts';
import { pageSize } from './layout.ts';
import { L } from './i18n.ts';
import { render as renderTemplate, truthy, lookup, PAGE, PAGES } from './template.ts';

const DEFAULT_FONTS = ['Hiragino Sans', 'Noto Sans CJK JP', 'Noto Sans JP', 'Yu Gothic', 'BIZ UDPGothic'];
const PAGE_CTX = { page: PAGE, pages: PAGES };

const str = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const mm = (n: number) => `${Math.round(n * 1000) / 1000}mm`;
const rgb = (c: string) => `rgb(${str(c)})`;
const ident = (id: string) => id.replace(/[^A-Za-z0-9]/g, '_');

/** 改行とページ番号の目印を含む文字列を Typst の中身にする */
function body(value: string): string {
  const line = (l: string) =>
    l.split(/([\u0001\u0002])/).filter((p) => p !== '').map((p) =>
      p === PAGE ? 'str(counter(page).get().first())' : p === PAGES ? 'str(counter(page).final().first())' : str(p),
    ).join('; ') || '""';
  return `{ ${value.split('\n').map(line).join('; linebreak(); ')} }`;
}

function textExpr(value: string, o: { size?: number; weight?: string; color?: string }): string {
  const args: string[] = [];
  if (o.size) args.push(`size: ${o.size}pt`);
  if (o.weight) args.push(`weight: ${str(o.weight)}`);
  if (o.color) args.push(`fill: ${rgb(o.color)}`);
  return `text(${[...args, body(value)].join(', ')})`;
}

type Render = (tpl: string, ...scopes: unknown[]) => string;

function tableExpr(el: Extract<Element, { type: 'table' }>, id: string, ctx: unknown[], render: Render): string {
  const rows = el.rows ?? (el.source ? lookup(el.source, ...ctx) : undefined);
  if (!Array.isArray(rows)) throw new Error(el.source
    ? L(`表 ${id}: source: ${el.source} が配列ではありません`, `Table ${id}: source: ${el.source} is not an array`)
    : L(`表 ${id}: source か rows が要ります`, `Table ${id}: needs source or rows`));
  const size = { size: el.size };
  // 列の when: そのデータ項目が空なら列ごと出さない（rows を直接書く表では使わない）
  const cols = el.rows ? el.columns : el.columns.filter((c) => !c.when || truthy(c.when, ...ctx));
  const cells: string[] = [];
  if (el.header !== false) {
    cells.push(`table.header(${cols.map((c) => textExpr(c.header ?? '', { ...size, weight: 'bold', color: el.header_color })).join(', ')})`);
  }
  rows.forEach((row, n) => {
    const weight = el.bold_last && n === rows.length - 1 ? 'bold' : undefined;
    cols.forEach((c, i) => cells.push(textExpr(el.rows ? String(row[i] ?? '') : render(c.value ?? '', row, ...ctx), { ...size, weight, color: c.color })));
  });
  const style = el.style ?? 'lines';
  const stroke = style === 'grid' ? `0.4pt + rgb("#999999")` : style === 'lines' ? `(rest: none, bottom: 0.4pt + rgb("#bbbbbb"))` : 'none';
  const fill = el.header !== false ? `(x, y) => if y == 0 { ${rgb(el.header_fill ?? '#f2f2f2')} }` : 'none';
  return `table(
      columns: (${cols.map((c) => (c.width ? mm(c.width) : '1fr')).join(', ')},),
      align: (${cols.map((c) => c.align ?? 'left').join(', ')},),
      inset: (x: ${mm(el.inset?.[0] ?? 1.5)}, y: ${mm(el.inset?.[1] ?? 2)}), stroke: ${stroke}, fill: ${fill},
      ${cells.join(',\n      ')}
    )`;
}

export type BuildOptions = {
  grid?: boolean;
  /** 画像の参照（データや配置に書かれたパス）を、Typst から読める仮想パスに変える */
  asset: (src: string) => string;
};

type Mode = 'fixed' | 'every' | 'after';

export function toTypst(layout: Layout, data: unknown, opts: BuildOptions): string {
  const [W, H] = pageSize(layout);
  const ctx = [data, PAGE_CTX];
  // コードから組んだ配置は値が確定済みなので、差し込みをしない（データに {{ が含まれていてもそのまま出す）
  const render: Render = layout.literal ? (tpl) => String(tpl) : renderTemplate;
  const fonts = layout.font ? [layout.font].flat().concat(DEFAULT_FONTS) : DEFAULT_FONTS;
  const els = layout.elements.map((el, i) => ({ el, id: el.id ?? `e${i}` }));

  // 置き方を決める
  const flows = els.filter((e) => e.el.type === 'table' && e.el.flow);
  if (flows.length > 1) throw new Error(L('flow: true の表は1つまでです: ', 'Only one table may have flow: true: ') + flows.map((f) => f.id).join(', '));
  const flow = flows[0];
  const [top, bottom] = flow ? layout.flow_margin : [0, 0];
  const mode = new Map<string, Mode>();
  for (const { el, id } of els) {
    if (el.below && !mode.has(el.below) && el.below !== flow?.id) {
      throw new Error(L(
        `要素 ${id}: below: ${el.below} が見つかりません（それより前に id: ${el.below} の要素が必要です）`,
        `Element ${id}: below: ${el.below} not found (an element with id: ${el.below} must come before it)`,
      ));
    }
    if (el.every_page && el.below) throw new Error(L(`要素 ${id}: every_page と below は併用できません`, `Element ${id}: every_page and below cannot be combined`));
    if (el === flow?.el) continue;
    const after = el.below !== undefined && (el.below === flow?.id || mode.get(el.below) === 'after');
    mode.set(id, el.every_page ? 'every' : after ? 'after' : 'fixed');
  }

  /** 1要素ぶんの Typst（コードブロックの中の文）。oy は、その置き場所の原点が用紙の上端から何 mm 下か */
  const emit = ({ el, id }: { el: Element; id: string }, m: Mode, oy: number): string[] => {
    const v = ident(id);
    const yOf = (y: number) => (el.below ? `bot_${ident(el.below)} + ${mm(y)}` : mm(y - oy));
    const skip = (y: number) => [`  let bot_${v} = ${yOf(y)}`];
    if (el.when && !truthy(el.when, ...ctx)) return skip(el.type === 'line' ? el.from[1] : el.at[1]);
    const guard = (stmt: string) => (el.multipage_only ? `if counter(page).final().first() > 1 { ${stmt} }` : stmt);

    if (el.type === 'line') {
      const stroke = `${el.stroke ?? 0.5}pt + ${rgb(el.color ?? '#000000')}`;
      return [
        `  let bot_${v} = ${yOf(Math.max(el.from[1], el.to[1]))}`,
        '  ' + guard(`place(top + left, line(start: (${mm(el.from[0])}, ${yOf(el.from[1])}), end: (${mm(el.to[0])}, ${yOf(el.to[1])}), stroke: ${stroke}))`),
      ];
    }
    if (el.type === 'rect') {
      const args = [`width: ${mm(el.size[0])}`, `height: ${mm(el.size[1])}`];
      args.push(`stroke: ${el.stroke === 0 ? 'none' : `${el.stroke ?? 0.5}pt + ${rgb(el.color ?? '#000000')}`}`);
      if (el.fill) args.push(`fill: ${rgb(el.fill)}`);
      if (el.radius) args.push(`radius: ${mm(el.radius)}`);
      return [
        `  let bot_${v} = ${yOf(el.at[1])} + ${mm(el.size[1])}`,
        '  ' + guard(`place(top + left, dx: ${mm(el.at[0])}, dy: ${yOf(el.at[1])}, rect(${args.join(', ')}))`),
      ];
    }

    // ここから下は、置いてみないと大きさが分からない要素。measure して位置と大きさを記録する。
    let content: string;
    let anchor: 'left' | 'center' | 'right' = 'left';
    if (el.type === 'text') {
      const value = render(el.value, ...ctx);
      if (value === '') return skip(el.at[1]);
      content = textExpr(value, el);
      if (el.width) content = `box(width: ${mm(el.width)}, align(${el.align ?? 'left'}, ${content}))`;
      else anchor = el.align ?? 'left';
    } else if (el.type === 'image') {
      const src = render(el.src, ...ctx);
      if (src === '') return skip(el.at[1]);
      const args = [str(opts.asset(src))];
      if (el.width) args.push(`width: ${mm(el.width)}`);
      if (el.height) args.push(`height: ${mm(el.height)}`);
      content = `image(${args.join(', ')})`;
    } else {
      content = `block(width: ${mm(el.width)}, ${tableExpr(el, id, ctx, render)})`;
    }
    const shift = anchor === 'right' ? ` - m_${v}.width` : anchor === 'center' ? ` - m_${v}.width / 2` : '';
    // 記録する位置は用紙の座標。流し込みの要素は、組んだあとの実際のページと位置を取る
    const where = m === 'after'
      ? `page: here().page(), x: x_${v}.mm(), y: (here().position().y + y_${v}).mm()`
      : `page: ${m === 'every' ? 0 : 1}, x: x_${v}.mm(), y: (y_${v} + ${mm(oy)}).mm()`;
    return [
      `  let c_${v} = ${content}`,
      `  let m_${v} = measure(c_${v})`,
      `  let x_${v} = ${mm(el.at[0])}${shift}`,
      `  let y_${v} = ${yOf(el.at[1])}`,
      `  let bot_${v} = y_${v} + m_${v}.height`,
      '  ' + guard(`place(top + left, dx: x_${v}, dy: y_${v}, c_${v})`),
      ...(m === 'every' ? [] : [`  [#metadata((id: ${str(id)}, type: ${str(el.type)}, ${where}, w: m_${v}.width.mm(), h: m_${v}.height.mm())) <bizdoc-box>]`]),
    ];
  };

  const of = (m: Mode) => els.filter((e) => mode.get(e.id) === m);
  const every = of('every').flatMap((e) => emit(e, 'every', 0));
  const out: string[] = [
    `#set page(width: ${mm(W)}, height: ${mm(H)}, margin: (x: 0mm, top: ${mm(top)}, bottom: ${mm(bottom)})${every.length ? `, background: context {\n${every.join('\n')}\n}` : ''})`,
    `#set text(font: (${fonts.map(str).join(', ')},), size: ${layout.size}pt, lang: "ja", cjk-latin-spacing: none, top-edge: "ascender", bottom-edge: "descender")`,
    `#set par(leading: 0.45em, spacing: 0.45em)`,
    `#set block(spacing: 0mm)`,
  ];

  const fixed = of('fixed').flatMap((e) => emit(e, 'fixed', top));
  if (!flow) {
    out.push('#context {', ...fixed, '}');
  } else {
    const t = flow.el as Extract<Element, { type: 'table' }>;
    const v = ident(flow.id);
    const after = of('after');
    out.push(
      // 1ページ目の固定の要素は、表の開始位置までの高さを持つ箱の中に置く
      `#block(width: 100%, height: ${mm(t.at[1] - top)}, context {`, ...fixed, '})',
      `#context [#metadata((id: ${str(flow.id)}, type: "table", page: here().page(), x: ${t.at[0]}, y: here().position().y.mm(), w: ${t.width}, flow: true)) <bizdoc-box>]`,
      `#block(width: ${mm(t.at[0] + t.width)}, inset: (left: ${mm(t.at[0])}), ${tableExpr(t, flow.id, ctx, render)})`,
    );
    if (after.length) {
      // 表につながる要素は、ひとかたまりで動かす（ページの終わりに入らなければ、まとめて次のページへ）
      out.push(
        `#block(width: 100%, breakable: false, context {`,
        `  let bot_${v} = 0mm`,
        ...after.flatMap((e) => emit(e, 'after', 0)),
        `  v(calc.max(${after.map((e) => `bot_${ident(e.id)}`).join(', ')}, 0mm))`,
        '})',
      );
    }
  }
  if (opts.grid) out.push(grid(W, H, top));
  return out.join('\n') + '\n';
}

/** 座標合わせ用の 10mm 方眼（1ページ目） */
function grid(W: number, H: number, top: number): string {
  const c = 'rgb("#3b82f6")';
  const out: string[] = [];
  const at = (x: number, y: number, what: string) => `#place(top + left, dx: ${x}mm, dy: ${y - top}mm, float: false, ${what})`;
  for (let x = 10; x < W; x += 10) {
    out.push(at(x, 0, `line(start: (0mm, 0mm), end: (0mm, ${H}mm), stroke: ${x % 50 === 0 ? 0.5 : 0.2}pt + ${c})`));
    out.push(at(x + 0.5, 1, `text(size: 5pt, fill: ${c}, "${x}")`));
  }
  for (let y = 10; y < H; y += 10) {
    out.push(at(0, y, `line(start: (0mm, 0mm), end: (${W}mm, 0mm), stroke: ${y % 50 === 0 ? 0.5 : 0.2}pt + ${c})`));
    out.push(at(1, y + 0.5, `text(size: 5pt, fill: ${c}, "${y}")`));
  }
  return `#place(top + left, block(width: 0mm, height: 0mm))\n` + out.join('\n');
}
