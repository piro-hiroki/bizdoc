import { Resvg } from '@resvg/resvg-js';
import { pageSvgs, split } from './svg.ts';

export { pageSvgs };

export type PngOptions = {
  /** 解像度。既定 200（A4 で幅 1654px）。印刷向けなら 300 */
  dpi?: number;
  /** 幅を px で直接決める（dpi より優先） */
  width?: number;
  /** 紙の白を塗らず、背景を透明にする */
  transparent?: boolean;
};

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
