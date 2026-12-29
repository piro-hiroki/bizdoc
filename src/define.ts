// コードから書類を定義するための入口（Node でもブラウザでも使える）。
//
//   const report = defineDoc({
//     schema: z.object({ ... }),                 // 中身の形（ここから型が決まる）
//     compute: (d) => ({ total: ... }),          // 自動計算
//     layout: (d, c) => ({ elements: [ ... ] }), // 配置。d と c に型が付く
//   });
//
// 配置は「データを受け取って要素の並びを返す関数」。文字列の {{...}} ではなく値そのものを使うので、
// 項目名の打ち間違いは型検査で分かり、条件分岐や繰り返しは普通のコードで書ける。
import { z } from 'zod';
import type { Issue, Kind } from './types.ts';
import { layoutSchema } from './layout.ts';
import { formatDate, formatNum, formatYen, PAGE, PAGES } from './template.ts';

export { z };
export { L, D } from './i18n.ts';
export type { Lang } from './i18n.ts';
export type { Issue, Kind };

type LayoutInput = z.input<typeof layoutSchema>;
type ElementInput = LayoutInput['elements'][number];
type Falsy = false | null | undefined | '' | 0;
type Slot = ElementInput | Falsy | Slot[];
type Of<T extends ElementInput['type']> = Extract<ElementInput, { type: T }>;
type Point = [x: number, y: number];

/** 関数が返す配置。elements には、条件で外した要素（false など）や入れ子の配列を混ぜてよい */
export type DocLayout = Omit<LayoutInput, 'elements' | 'literal'> & { elements: Slot[] };

export type Doc<S extends z.ZodType, C> = Kind & {
  schema: S;
  /** データを書くときの型合わせ用（値はそのまま返す） */
  data: (d: z.input<S>) => z.input<S>;
  /** 型だけを取り出す用（値は無い） */
  readonly $computed?: C;
};

export function defineDoc<S extends z.ZodType, C extends Record<string, unknown> = Record<string, never>>(def: {
  /** データの type: に書く名前。CLI やブラウザから使うときに要る */
  name?: string;
  title?: string;
  schema: S;
  compute?: (data: z.output<S>) => C;
  lint?: (data: z.output<S>, computed: C) => Issue[];
  /** 結果と一緒に返す要点（合計など）。紙面を読まなくても報告・確認できるようにする */
  report?: (data: z.output<S>, computed: C) => Record<string, unknown>;
  layout: (data: z.output<S>, computed: C) => DocLayout;
}): Doc<S, C> {
  return {
    name: def.name ?? 'doc',
    title: def.title ?? def.name ?? 'doc',
    schema: def.schema,
    compute: def.compute,
    lint: def.lint,
    report: def.report,
    layout: def.layout,
    data: (d) => d,
  };
}

type Column<R> = Omit<Of<'table'>['columns'][number], 'value'> & {
  /** その行のセルに出す値 */
  value: (row: R, index: number) => string | number;
};

/** 要素を作る関数。位置は [x, y]（mm、原点は用紙の左上） */
export const el = {
  /** 文字。値が空なら置かれない */
  text: (at: Point, value: string | number | undefined | null, o: Omit<Of<'text'>, 'type' | 'at' | 'value'> = {}): Of<'text'> =>
    ({ type: 'text', at, value: value == null ? '' : String(value), ...o }),
  /** 画像。src が空なら置かれない */
  image: (at: Point, src: string | undefined | null, o: Omit<Of<'image'>, 'type' | 'at' | 'src'> = {}): Of<'image'> =>
    ({ type: 'image', at, src: src ?? '', ...o }),
  line: (from: Point, to: Point, o: Omit<Of<'line'>, 'type' | 'from' | 'to'> = {}): Of<'line'> =>
    ({ type: 'line', from, to, ...o }),
  rect: (at: Point, size: [w: number, h: number], o: Omit<Of<'rect'>, 'type' | 'at' | 'size'> = {}): Of<'rect'> =>
    ({ type: 'rect', at, size, ...o }),
  /** 表。rows の1件が1行。列の value に行の型が付く */
  table: <R>(
    at: Point,
    width: number,
    rows: readonly R[],
    columns: Column<R>[],
    o: Omit<Of<'table'>, 'type' | 'at' | 'width' | 'rows' | 'source' | 'columns'> = {},
  ): Of<'table'> => ({
    type: 'table',
    at,
    width,
    columns: columns.map(({ value: _, ...c }) => c),
    rows: rows.map((r, i) => columns.map((c) => String(c.value(r, i)))),
    ...o,
  }),
};

/** 値の整形 */
export const fmt = { yen: formatYen, num: formatNum, date: formatDate };
/** ページ番号と総ページ数。文字の値に埋め込む（例: `${page} / ${pages}`） */
export const page = PAGE;
export const pages = PAGES;
