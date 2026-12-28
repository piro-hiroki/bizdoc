// 型の検査だけに使うファイル（実行はしない）。`npm run typecheck` が見る。
// 「ts-expect-error」の行は「ここは型エラーになるはず」という意味で、エラーにならなければ検査が落ちる。
import { defineDoc, el, z } from '../src/index.ts';

defineDoc({
  schema: z.object({ name: z.string(), items: z.array(z.object({ label: z.string(), price: z.number() })) }),
  compute: (d) => ({ total: d.items.reduce((a, i) => a + i.price, 0) }),
  layout: (d, c) => ({
    elements: [
      el.text([10, 10], d.name),
      el.text([10, 20], c.total),
      // @ts-expect-error 項目名の打ち間違い
      el.text([10, 30], d.nmae),
      // @ts-expect-error 計算結果に無い項目
      el.text([10, 40], c.tax),
      // @ts-expect-error 座標は [x, y]
      el.text([10], 'x'),
      // @ts-expect-error 知らないオプション
      el.text([10, 50], 'x', { colour: '#000000' }),
      el.table([10, 60], 100, d.items, [
        { header: '品目', value: (i) => i.label },
        // @ts-expect-error 行に無い項目
        { header: '金額', value: (i) => i.amount },
      ]),
    ],
  }),
});
