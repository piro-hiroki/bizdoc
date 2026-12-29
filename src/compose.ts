// コア。ファイルも OS も触らない（Node でもブラウザでも同じものを使う）。
//   データ + 配置 → 検査 → 計算 → Typst のソース
import { z } from 'zod';
import { L, getLang, withLang } from './i18n.ts';
import type { Lang } from './i18n.ts';
import type { Issue, Kind } from './types.ts';
import { layoutSchema, pageSize } from './layout.ts';
import type { Layout } from './layout.ts';
import { toTypst } from './engine.ts';

const zodLocale = { ja: z.locales.ja().localeError, en: z.locales.en().localeError };

/** page は 1 始まり。flow は改ページする表（高さは持たない） */
export type Box = { id: string; type: string; page: number; x: number; y: number; w: number; h?: number; flow?: boolean };

export type ComposeInput = {
  /** 書類の中身（YAML / JSON を読んだもの）。layout: を含んでよい */
  data: Record<string, unknown>;
  /** 配置の指定。組み込みの名前か、配置そのもの。データの layout: より優先 */
  layout?: unknown;
  /** データの type を読み替える */
  as?: string;
  /** 型を直接渡す（defineDoc で作った書類）。データの type は見ない */
  kind?: Kind;
  /** 指摘の言語。既定は環境から（BIZDOC_LANG / LANG / ブラウザの言語） */
  lang?: Lang;
  grid?: boolean;
};

export type Env = {
  kinds: Map<string, Kind>;
  /** 配置の参照（名前・パス・URL）を、読み込んだ配置に変える。見つからなければ undefined */
  loadLayout: (ref: string | URL) => unknown | undefined;
  layoutNames: () => string[];
};

export type Composed = {
  ok: boolean;
  kind?: string;
  issues: Issue[];
  /** 型が返す要点（合計金額や計算の前提） */
  report?: Record<string, unknown>;
  /** 入力に無く、既定値で補った最上位の項目（例: { tax_mode: 'exclusive' }）。本人に確かめる材料 */
  defaults?: Record<string, unknown>;
  /** Typst のソース */
  source?: string;
  /** 画像の参照。src はデータや配置に書かれたパス、path は Typst 側の仮想パス */
  assets?: { src: string; path: string }[];
  page?: [number, number];
};

const zodIssues = (err: z.ZodError, prefix = ''): Issue[] =>
  err.issues.map((i) => ({ level: 'error' as const, path: prefix + i.path.join('.') || L('(全体)', '(root)'), message: i.message }));

export function compose(input: ComposeInput, env: Env): Composed {
  return withLang(input.lang, () => composeIn(input, env));
}

function composeIn(input: ComposeInput, env: Env): Composed {
  const { layout: layoutInData, ...data } = input.data as Record<string, any>;
  if (input.as) data.type = input.as;
  const typeName = data.type ?? 'custom';

  const kind = input.kind ?? env.kinds.get(typeName);
  if (!kind) {
    return { ok: false, issues: [{ level: 'error', path: 'type', message: L(`知らない型です: ${typeName}`, `Unknown kind: ${typeName}`), hint: L('使える型: ', 'Available kinds: ') + [...env.kinds.keys()].join(', ') }] };
  }

  let parsed = kind.schema.safeParse(data, { error: zodLocale[getLang()] });
  // --as で読み替えたときだけ、読み替え先に無い項目（請求書の due や bank など）を落として通す
  if (!parsed.success && input.as) {
    for (const i of parsed.error.issues) {
      if (i.code === 'unrecognized_keys' && i.path.length === 0) for (const k of i.keys) delete data[k];
    }
    parsed = kind.schema.safeParse(data, { error: zodLocale[getLang()] });
  }
  if (!parsed.success) return { ok: false, kind: kind.name, issues: zodIssues(parsed.error) };

  const computed = kind.compute?.(parsed.data) ?? {};
  const ctx = { ...(parsed.data as object), ...computed };
  const issues = kind.lint?.(parsed.data, computed) ?? [];
  const report = kind.report?.(parsed.data, computed);
  const defaults = Object.fromEntries(Object.entries(parsed.data as object).filter(([k, v]) => !(k in data) && v !== undefined && (typeof v !== 'object' || v === null)));
  const extra = { ...(report && { report }), ...(Object.keys(defaults).length && { defaults }) };
  if (issues.some((i) => i.level === 'error')) return { ok: false, kind: kind.name, issues, ...extra };
  const fail = (path: string, message: string, hint?: string): Composed => ({
    ok: false, kind: kind.name, issues: [...issues, { level: 'error', path, message, hint }],
  });

  // 配置: 呼び出し側の指定 > データの layout: > 型の標準
  const ref = input.layout ?? layoutInData ?? kind.layout;
  if (ref == null) return fail('layout', L('この書類には配置の指定が要ります', 'This document needs a layout'), L('データに layout: を書く。組み込みの配置: ', 'Add layout: to the data. Built-in layouts: ') + env.layoutNames().join(', '));
  let raw: unknown;
  try {
    raw = typeof ref === 'function'
      ? literalLayout(ref(parsed.data, computed))
      : typeof ref === 'string' || ref instanceof URL ? env.loadLayout(ref) : ref;
  } catch (e) {
    return fail('layout', L('配置を作る関数が失敗しました: ', 'The layout function failed: ') + (e as Error).message);
  }
  if (raw === undefined) return fail('layout', L(`配置が見つかりません: ${ref}`, `Layout not found: ${ref}`), L('組み込みの配置: ', 'Built-in layouts: ') + env.layoutNames().join(', '));
  const layoutParsed = layoutSchema.safeParse(raw, { error: zodLocale[getLang()] });
  if (!layoutParsed.success) return { ok: false, kind: kind.name, issues: [...issues, ...zodIssues(layoutParsed.error, 'layout:')] };
  const layout: Layout = layoutParsed.data;

  const assets: { src: string; path: string }[] = [];
  const asset = (src: string) => {
    let a = assets.find((x) => x.src === src);
    if (!a) {
      const ext = /\.[A-Za-z0-9]+$/.exec(src)?.[0] ?? '';
      a = { src, path: `/bizdoc-asset-${assets.length}${ext}` };
      assets.push(a);
    }
    return a.path;
  };

  try {
    const source = toTypst(layout, ctx, { grid: input.grid, asset });
    return { ok: true, kind: kind.name, issues, ...extra, source, assets, page: pageSize(layout) };
  } catch (e) {
    return fail('layout', (e as Error).message);
  }
}

/** 関数が返した配置: 空の要素（条件で外したもの）を除き、入れ子の配列を平らにして、差し込みなしの印を付ける */
function literalLayout(l: any): unknown {
  return { ...l, literal: true, elements: (l?.elements ?? []).flat(Infinity).filter(Boolean) };
}

/** 組んだ結果の実測位置から、用紙からのはみ出しを注意として返す（boxes は丸める） */
export function checkBoxes(boxes: Box[], [W, H]: [number, number]): Issue[] {
  const r = (n: number) => Math.round(n * 10) / 10;
  const issues: Issue[] = [];
  for (const b of boxes) {
    Object.assign(b, { x: r(b.x), y: r(b.y), w: r(b.w), ...(b.h === undefined ? {} : { h: r(b.h) }) });
    if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + (b.h ?? 0) > H) {
      issues.push({
        level: 'warning',
        path: `layout:${b.id}`,
        message: L(
          `要素 ${b.id} が用紙（${W}×${H}mm）からはみ出しています: x=${b.x} y=${b.y} 幅=${b.w} 高さ=${b.h ?? '-'}`,
          `Element ${b.id} runs off the page (${W}×${H} mm): x=${b.x} y=${b.y} width=${b.w} height=${b.h ?? '-'}`,
        ),
        hint: L('位置をずらすか、width を付けて折り返すか、size を下げる', 'Move it, give it a width so it wraps, or lower its size'),
      });
    }
  }
  return issues;
}
