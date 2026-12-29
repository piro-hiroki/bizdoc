// 組んだ結果の SVG をページごとに分ける。Node でもブラウザでも使う（ファイルや OS に触らない）。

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

/** 用紙の幅・1ページの高さ（pt）と、ページの白い下地を外した SVG */
export function split(svg: string, pages: number) {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!m) throw new Error('cannot read the size of the SVG');
  const w = Number(m[1]);
  const h = Number(m[2]) / pages;
  // 各ページの白い下地は、2ページ目以降も1ページ目の位置に描かれてしまうので外す（白は PNG にするときに塗る）
  const base = svg.replace(/<path class="typst-shape" fill="#ffffff" fill-rule="nonzero" d="M 0 0v [\d.]+ h [\d.]+ v -[\d.]+ Z "\/>/g, (p) =>
    p.includes(`h ${Math.round(w * 10000) / 10000} `) || p.includes(`h ${w} `) ? '' : p,
  );
  return { w, h, base };
}
