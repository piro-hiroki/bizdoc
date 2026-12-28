import { Resvg } from '@resvg/resvg-js';

export type PngOptions = {
  /** 解像度。既定 200（A4 で幅 1654px）。印刷向けなら 300 */
  dpi?: number;
  /** 幅を px で直接決める（dpi より優先） */
  width?: number;
  /** 紙の白を塗らず、背景を透明にする */
  transparent?: boolean;
};

/** 組んだ結果（全ページが縦に並んだ SVG）を、ページごとの SVG に分ける */
export function pageSvgs(svg: string, pages: number): string[] {
  const { w, h, base } = split(svg, pages);
  return Array.from({ length: pages }, (_, i) =>
    base.replace(/<svg[^>]*>/, (tag) =>
      tag
        .replace(/viewBox="[^"]*"/, `viewBox="0 ${i * h} ${w} ${h}"`)
        .replace(/ width="[^"]*"/, ` width="${w}pt"`)
        .replace(/ height="[^"]*"/, ` height="${h}pt"`),
    ),
  );
}

/**
 * ページごとの PNG にする。OS の機能を使わないので、どの環境でも同じ絵になる。
 * 第3引数は幅(px)か、{ dpi, width, transparent }。
 */
export function renderPngs(svg: string, pages: number, opts: number | PngOptions = {}): Buffer[] {
  const o = typeof opts === 'number' ? { width: opts } : opts;
  const { w } = split(svg, pages);
  const width = Math.round(o.width ?? (w / 72) * (o.dpi ?? 200)); // SVG の単位は pt（1/72 インチ）
  return pageSvgs(svg, pages).map((page) =>
    new Resvg(page, { fitTo: { mode: 'width', value: width }, background: o.transparent ? undefined : '#ffffff' }).render().asPng(),
  );
}

function split(svg: string, pages: number) {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!m) throw new Error('SVG の大きさが読めません');
  const w = Number(m[1]);
  const h = Number(m[2]) / pages;
  // 各ページの白い下地は、2ページ目以降も1ページ目の位置に描かれてしまうので外す（白は PNG にするときに塗る）
  const base = svg.replace(/<path class="typst-shape" fill="#ffffff" fill-rule="nonzero" d="M 0 0v [\d.]+ h [\d.]+ v -[\d.]+ Z "\/>/g, (p) =>
    p.includes(`h ${Math.round(w * 10000) / 10000} `) || p.includes(`h ${w} `) ? '' : p,
  );
  return { w, h, base };
}
