import { D } from './i18n.ts';
import { z } from 'zod';

const point = z.tuple([z.number(), z.number()]).describe(D('[x, y]。mm。原点は用紙の左上', '[x, y] in mm. The origin is the top-left corner of the page'));
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe('#rrggbb');
const common = {
  id: z.string().regex(/^[A-Za-z][\w-]*$/).optional().describe(D('ほかの要素から below で参照する名前', 'Name that other elements refer to with below')),
  below: z.string().optional().describe(D('この id の要素の下端を y の基準にする', 'Make y relative to the bottom edge of the element with this id')),
  when: z.string().optional().describe(D('このデータ項目が空なら置かない（例: bank）', 'Skip the element when this data field is empty (e.g. bank)')),
  every_page: z.boolean().optional().describe(D('すべてのページに置く（色帯・フッター・ページ番号など）。below とは併用できない', 'Place on every page (bands, footers, page numbers). Cannot be combined with below')),
  multipage_only: z.boolean().optional().describe(D('2ページ以上になったときだけ置く（ページ番号など）', 'Place only when the document has two or more pages (e.g. page numbers)')),
};
const align = z.enum(['left', 'center', 'right']);

const text = z.object({
  type: z.literal('text'),
  ...common,
  at: point,
  value: z.string().describe(D('{{path}} / {{path | yen|num|date}} を差し込める。{{page}} と {{pages}} はページ番号と総ページ数', 'May insert {{path}} or {{path | yen|num|date}}. {{page}} and {{pages}} are the page number and the page count')),
  size: z.number().optional().describe('pt'),
  weight: z.enum(['regular', 'bold']).optional(),
  color: color.optional(),
  align: align.optional().describe(D('width 無し: x をどこに合わせるか。width 有り: 枠の中での寄せ', 'Without width: which edge of the text sits at x. With width: alignment inside the box')),
  width: z.number().optional().describe(D('折り返す幅 mm', 'Width to wrap at, in mm')),
});

const image = z.object({
  type: z.literal('image'),
  ...common,
  at: point,
  src: z.string().describe(D('画像のパス（png / jpg / svg）。{{issuer.stamp}} のように差し込める。空なら置かない', 'Image path (png / jpg / svg). May insert data such as {{issuer.stamp}}. Skipped when empty')),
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
  source: z.string().optional().describe(D('行の配列があるデータ項目（例: lines）。rows を直接書くなら不要', 'Data field holding the array of rows (e.g. lines). Not needed when rows is given')),
  rows: z.array(z.array(z.string())).optional().describe(D('セルの文字列を直接書く（コードから組むとき用）', 'Cell strings given directly (for layouts built in code)')),
  columns: z.array(z.object({
    header: z.string().optional(),
    when: z.string().optional().describe(D('このデータ項目が空なら、この列を出さない（例: has_item_dates）', 'Leave this column out when this data field is empty (e.g. has_item_dates)')),
    value: z.string().optional().describe(D('行の項目を {{name}} で差し込む（source を使うとき）', 'Insert fields of the row with {{name}} (when source is used)')),
    width: z.number().optional().describe(D('mm。省くと残りを分け合う', 'mm. Columns without a width share the rest')),
    align: align.optional(),
    color: color.optional(),
  })),
  header: z.boolean().optional().describe(D('見出し行を出すか（既定 true）', 'Whether to show the header row (default true)')),
  size: z.number().optional(),
  style: z.enum(['lines', 'grid', 'none']).optional(),
  header_fill: color.optional(),
  header_color: color.optional().describe(D('見出しの文字色', 'Header text colour')),
  inset: z.tuple([z.number(), z.number()]).optional().describe(D('セルの余白 [左右, 上下] mm', 'Cell inset [horizontal, vertical] in mm')),
  flow: z.boolean().optional().describe(D('行が多いとき次のページへ続ける。この表に below でつながる要素は、表の最後に付いて動く。1つの配置に1つまで', 'Continue on the next page when there are many rows. Elements chained to this table with below follow its end. At most one per layout')),
  bold_last: z.boolean().optional().describe(D('最後の行を太字にする（合計行など）', 'Make the last row bold (e.g. a total row)')),
});

export const element = z.discriminatedUnion('type', [text, image, line, rect, table]);
export type Element = z.infer<typeof element>;

export const layoutSchema = z.object({
  page: z.union([z.enum(['A4', 'A5', 'B5']), z.tuple([z.number(), z.number()])]).default('A4'),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  font: z.union([z.string(), z.array(z.string())]).optional(),
  size: z.number().default(10),
  literal: z.boolean().optional().describe(D('true なら {{...}} の差し込みをしない（コードから組んだ配置。値はそのまま出る）', 'When true, {{...}} is not interpolated (layouts built in code; values are printed as they are)')),
  flow_margin: z.tuple([z.number(), z.number()]).default([20, 20]).describe(D('flow の表が使う範囲 [続きのページの上端, 下端からの余白] mm', 'Area a flow table may use: [top on continuation pages, margin from the bottom] in mm')),
  elements: z.array(element),
});
export type Layout = z.infer<typeof layoutSchema>;

const SIZES: Record<string, [number, number]> = { A4: [210, 297], A5: [148, 210], B5: [182, 257] };

export function pageSize(layout: Layout): [number, number] {
  const [w, h] = typeof layout.page === 'string' ? SIZES[layout.page] : layout.page;
  return layout.orientation === 'landscape' ? [h, w] : [w, h];
}
