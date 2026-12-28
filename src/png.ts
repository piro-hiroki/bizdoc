import { Resvg } from '@resvg/resvg-js';

/**
 * 組んだ結果（全ページが縦に並んだ SVG）を、ページごとの PNG にする。
 * OS の機能を使わないので、どの環境でも同じ絵になる。
 */
export function renderPngs(svg: string, pages: number, width = 1600): Buffer[] {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!m) throw new Error('SVG の大きさが読めません');
  const w = Number(m[1]);
  const h = Number(m[2]) / pages;
  // 各ページの白い下地は、2ページ目以降も1ページ目の位置に描かれてしまうので外す（下地は background で塗る）
  const base = svg.replace(/<path class="typst-shape" fill="#ffffff" fill-rule="nonzero" d="M 0 0v [\d.]+ h [\d.]+ v -[\d.]+ Z "\/>/g, (p) =>
    p.includes(`h ${Math.round(w * 10000) / 10000} `) || p.includes(`h ${w} `) ? '' : p,
  );
  return Array.from({ length: pages }, (_, i) => {
    const page = base.replace(/<svg[^>]*>/, (tag) =>
      tag
        .replace(/viewBox="[^"]*"/, `viewBox="0 ${i * h} ${w} ${h}"`)
        .replace(/ width="[^"]*"/, ` width="${w}"`)
        .replace(/ height="[^"]*"/, ` height="${h}"`),
    );
    return new Resvg(page, { fitTo: { mode: 'width', value: width }, background: '#ffffff' }).render().asPng();
  });
}
