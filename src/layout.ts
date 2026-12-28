import { z } from 'zod';

const point = z.tuple([z.number(), z.number()]).describe('[x, y]。mm。原点は用紙の左上');
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe('#rrggbb');
const common = {
  id: z.string().regex(/^[A-Za-z][\w-]*$/).optional().describe('ほかの要素から below で参照する名前'),
  below: z.string().optional().describe('この id の要素の下端を y の基準にする'),
  when: z.string().optional().describe('このデータ項目が空なら置かない（例: bank）'),
  every_page: z.boolean().optional().describe('すべてのページに置く（色帯・フッター・ページ番号など）。below とは併用できない'),
  multipage_only: z.boolean().optional().describe('2ページ以上になったときだけ置く（ページ番号など）'),
};
const align = z.enum(['left', 'center', 'right']);

const text = z.object({
  type: z.literal('text'),
  ...common,
  at: point,
  value: z.string().describe('{{path}} / {{path | yen|num|date}} を差し込める。{{page}} と {{pages}} はページ番号と総ページ数'),
  size: z.number().optional().describe('pt'),
  weight: z.enum(['regular', 'bold']).optional(),
  color: color.optional(),
  align: align.optional().describe('width 無し: x をどこに合わせるか。width 有り: 枠の中での寄せ'),
  width: z.number().optional().describe('折り返す幅 mm'),
});

const image = z.object({
  type: z.literal('image'),
  ...common,
  at: point,
  src: z.string().describe('画像のパス（png / jpg / svg）。{{issuer.stamp}} のように差し込める。空なら置かない'),
  width: z.number().optional(),
  height: z.number().optional(),
});

const line = z.object({
  type: z.literal('line'),
  ...common,
  from: point,
  to: point,
  stroke: z.number().optional().describe('pt'),
  color: color.optional(),
});

const rect = z.object({
  type: z.literal('rect'),
  ...common,
  at: point,
  size: z.tuple([z.number(), z.number()]),
  stroke: z.number().optional(),
  color: color.optional(),
  fill: color.optional(),
  radius: z.number().optional().describe('mm'),
});

const table = z.object({
  type: z.literal('table'),
  ...common,
  at: point,
  width: z.number(),
  source: z.string().optional().describe('行の配列があるデータ項目（例: lines）。rows を直接書くなら不要'),
  rows: z.array(z.array(z.string())).optional().describe('セルの文字列を直接書く（コードから組むとき用）'),
  columns: z.array(z.object({
    header: z.string().optional(),
    value: z.string().optional().describe('行の項目を {{name}} で差し込む（source を使うとき）'),
    width: z.number().optional().describe('mm。省くと残りを分け合う'),
    align: align.optional(),
    color: color.optional(),
  })),
  header: z.boolean().optional().describe('見出し行を出すか（既定 true）'),
  size: z.number().optional(),
  style: z.enum(['lines', 'grid', 'none']).optional(),
  header_fill: color.optional(),
  header_color: color.optional().describe('見出しの文字色'),
  inset: z.tuple([z.number(), z.number()]).optional().describe('セルの余白 [左右, 上下] mm'),
  flow: z.boolean().optional().describe('行が多いとき次のページへ続ける。この表に below でつながる要素は、表の最後に付いて動く。1つの配置に1つまで'),
  bold_last: z.boolean().optional().describe('最後の行を太字にする（合計行など）'),
});

export const element = z.discriminatedUnion('type', [text, image, line, rect, table]);
export type Element = z.infer<typeof element>;

export const layoutSchema = z.object({
  page: z.union([z.enum(['A4', 'A5', 'B5']), z.tuple([z.number(), z.number()])]).default('A4'),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  font: z.union([z.string(), z.array(z.string())]).optional(),
  size: z.number().default(10),
  literal: z.boolean().optional().describe('true なら {{...}} の差し込みをしない（コードから組んだ配置。値はそのまま出る）'),
  flow_margin: z.tuple([z.number(), z.number()]).default([20, 20]).describe('flow の表が使う範囲 [続きのページの上端, 下端からの余白] mm'),
  elements: z.array(element),
});
export type Layout = z.infer<typeof layoutSchema>;

const SIZES: Record<string, [number, number]> = { A4: [210, 297], A5: [148, 210], B5: [182, 257] };

export function pageSize(layout: Layout): [number, number] {
  const [w, h] = typeof layout.page === 'string' ? SIZES[layout.page] : layout.page;
  return layout.orientation === 'landscape' ? [h, w] : [w, h];
}
