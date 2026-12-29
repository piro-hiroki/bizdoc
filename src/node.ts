// Node 用の入口。ファイルを読み、組み込みの Typst（ネイティブ）で組む。
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve, join, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import type { Issue, Kind, KindFactory } from './types.ts';
import { compose, checkBoxes } from './compose.ts';
import type { Box } from './compose.ts';
import { builtinKinds } from './kinds/index.ts';
import { L, withLang } from './i18n.ts';
import type { Lang } from './i18n.ts';
import * as defineApi from './define.ts';
import { renderPngs, pageSvgs } from './png.ts';
import type { PngOptions } from './png.ts';

export type { Box };
export type Result = {
  ok: boolean;
  kind?: string;
  issues: Issue[];
  /** 型が返す要点（合計金額や計算の前提） */
  report?: Record<string, unknown>;
  /** 入力に無く、既定値で補った項目 */
  defaults?: Record<string, unknown>;
  pages?: number;
  /** 各要素が実際に占めた位置と大きさ（mm） */
  boxes?: Box[];
  pdf?: Buffer;
  /** 全ページを縦に並べた SVG（PNG にするときの元） */
  svg?: string;
};
export type Options = {
  as?: string;
  layout?: string;
  grid?: boolean;
  kindsDir?: string;
  /** 画像や配置ファイルの相対パスを、どこから見るか（既定: データのファイルの場所 / 作業フォルダ） */
  baseDir?: string;
  /** 型を直接渡す（defineDoc で作った書類） */
  kind?: Kind;
  /** 指摘の言語（'ja' | 'en'）。既定は環境から（BIZDOC_LANG / LANG） */
  lang?: Lang;
};

const LAYOUT_DIR = fileURLToPath(new URL('./layouts/', import.meta.url));
export const listLayouts = () => readdirSync(LAYOUT_DIR).filter((f) => f.endsWith('.yaml')).map((f) => f.replace(/\.yaml$/, '')).sort();

/** 組み込みの型と、kinds/ に置かれた利用者の型を集める */
export async function loadKinds(dir = resolve('kinds')): Promise<Map<string, Kind>> {
  const kinds = new Map<string, Kind>(builtinKinds.map((k) => [k.name, k]));
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((f) => /\.(ts|js|mjs)$/.test(f)).sort()) {
      const mod = await import(pathToFileURL(join(dir, f)).href);
      const kind: Kind = typeof mod.default === 'function' ? (mod.default as KindFactory)(defineApi) : mod.default;
      if (!kind?.name || !kind.schema) throw new Error(L(`${f}: 型の定義に name / schema が要ります`, `${f}: a kind needs name and schema`));
      kinds.set(kind.name, kind);
    }
  }
  return kinds;
}

/** YAML のファイルから組む */
export async function run(file: string, opts: Options = {}): Promise<Result> {
  const dataPath = resolve(file);
  return runData(parseYaml(readFileSync(dataPath, 'utf8')) ?? {}, { baseDir: dirname(dataPath), ...opts });
}

/**
 * コードから組む。defineDoc で作った書類と、そのデータを渡す。
 *   const r = await render(report, { ... });
 *   writeFileSync('report.pdf', r.pdf!);
 */
export async function render<S extends import('zod').ZodType>(
  doc: Kind & { schema: S },
  data: import('zod').input<S>,
  opts: Omit<Options, 'kind' | 'as'> = {},
): Promise<Result & { pngs: (opts?: number | PngOptions) => Buffer[]; svgs: () => string[] }> {
  const r = await runData(data as Record<string, unknown>, { ...opts, kind: doc });
  return {
    ...r,
    pngs: (o) => (r.svg ? renderPngs(r.svg, r.pages!, o) : []),
    svgs: () => (r.svg ? pageSvgs(r.svg, r.pages!) : []),
  };
}

export async function runData(data: Record<string, unknown>, opts: Options = {}): Promise<Result> {
  const dataDir = resolve(opts.baseDir ?? '.');
  const kinds = await loadKinds(opts.kindsDir);

  // 配置の参照を読む。名前だけなら組み込み、それ以外はファイル。画像を探すために場所も覚える
  let layoutDir = LAYOUT_DIR;
  const loadLayout = (ref: string | URL, base = dataDir) => {
    const path = ref instanceof URL
      ? fileURLToPath(ref)
      : /^[\w-]+$/.test(ref) ? join(LAYOUT_DIR, `${ref}.yaml`) : resolve(base, ref);
    if (!existsSync(path)) return undefined;
    layoutDir = dirname(path);
    return parseYaml(readFileSync(path, 'utf8'));
  };

  const composed = compose(
    // コマンドで渡した配置のパスは、データではなく作業フォルダから見る
    { data, as: opts.as, kind: opts.kind, lang: opts.lang, grid: opts.grid, layout: opts.layout && (loadLayout(opts.layout, process.cwd()) ?? opts.layout) },
    { kinds, loadLayout, layoutNames: listLayouts },
  );
  const { ok, kind, issues } = composed;
  const extra = { ...(composed.report && { report: composed.report }), ...(composed.defaults && { defaults: composed.defaults }) };
  if (!composed.source) return { ok, kind, issues, ...extra };

  const compiler = NodeCompiler.create();
  for (const a of composed.assets!) {
    const found = isAbsolute(a.src) ? a.src : [dataDir, layoutDir].map((d) => resolve(d, a.src)).find(existsSync);
    if (!found || !existsSync(found)) {
      return { ok: false, kind, issues: [...issues, withLang(opts.lang, () => ({ level: 'error' as const, path: 'layout', message: L(`画像が見つかりません: ${a.src}`, `Image not found: ${a.src}`), hint: L('データのファイルか配置ファイルからの相対パスで書く', 'Use a path relative to the data file or the layout file') }))] };
    }
    compiler.mapShadow(resolve(a.path.slice(1)), readFileSync(found));
  }
  const mainPath = resolve('bizdoc-main.typ');
  compiler.mapShadow(mainPath, Buffer.from(composed.source));
  const compiled = compiler.compile({ mainFilePath: mainPath });
  const doc = compiled.result;
  if (!doc) {
    const diag = compiled.takeDiagnostics();
    const messages: string[] = diag ? compiler.fetchDiagnostics(diag).map((d: any) => d.message) : [withLang(opts.lang, () => L('Typst の組版に失敗しました', 'Typst failed to typeset the document'))];
    return { ok: false, kind, issues: [...issues, ...messages.map((m) => ({ level: 'error' as const, path: 'layout', message: m }))] };
  }

  const boxes: Box[] = (compiler.query(doc, { selector: '<bizdoc-box>' }) as any[]).map((m) => m.value);
  issues.push(...withLang(opts.lang, () => checkBoxes(boxes, composed.page!)));
  return { ok: true, kind, issues, ...extra, pages: doc.numOfPages, boxes, pdf: compiler.pdf(doc), svg: compiler.plainSvg(doc) };
}
