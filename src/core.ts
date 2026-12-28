// データを読む → 検査 → 計算 → 配置 → Typst で組む、までの一本道。
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import type { Issue, Kind, KindFactory } from './types.ts';
import { layoutSchema, pageSize } from './layout.ts';
import { toTypst } from './engine.ts';
import { invoice, estimate, delivery } from './kinds/invoice.ts';
import receipt from './kinds/receipt.ts';

z.config(z.locales.ja());

export type Box = { id: string; type: string; x: number; y: number; w: number; h: number };
export type Result = {
  ok: boolean;
  kind?: string;
  issues: Issue[];
  pages?: number;
  /** 各要素が実際に占めた位置と大きさ（mm） */
  boxes?: Box[];
  pdf?: Buffer;
  svg?: string;
};
export type Options = { as?: string; layout?: string; grid?: boolean; kindsDir?: string; svg?: boolean };

/** 組み込みの型と、kinds/ に置かれた利用者の型を集める */
export async function loadKinds(dir = resolve('kinds')): Promise<Map<string, Kind>> {
  const kinds = new Map<string, Kind>([invoice, estimate, delivery, receipt].map((k) => [k.name, k]));
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((f) => /\.(ts|js|mjs)$/.test(f)).sort()) {
      const mod = await import(pathToFileURL(join(dir, f)).href);
      const kind: Kind = typeof mod.default === 'function' ? (mod.default as KindFactory)({ z }) : mod.default;
      if (!kind?.name || !kind.schema || !kind.layout) throw new Error(`${f}: 型の定義に name / schema / layout が要ります`);
      kinds.set(kind.name, kind);
    }
  }
  return kinds;
}

const LAYOUT_DIR = fileURLToPath(new URL('./layouts/', import.meta.url));
export const listLayouts = () => readdirSync(LAYOUT_DIR).filter((f) => f.endsWith('.yaml')).map((f) => f.replace(/\.yaml$/, '')).sort();
const builtinLayout = (name: string) => (/^[\w-]+$/.test(name) ? join(LAYOUT_DIR, `${name}.yaml`) : null);

const zodIssues = (err: z.ZodError, prefix = ''): Issue[] =>
  err.issues.map((i) => ({ level: 'error' as const, path: prefix + i.path.join('.') || '(全体)', message: i.message }));

export async function run(file: string, opts: Options = {}): Promise<Result> {
  const dataPath = resolve(file);
  const raw = parseYaml(readFileSync(dataPath, 'utf8')) ?? {};
  const { layout: layoutInData, ...data } = raw;
  if (opts.as) data.type = opts.as;

  const kinds = await loadKinds(opts.kindsDir);
  const kind = kinds.get(data.type);
  if (!kind) {
    return { ok: false, issues: [{ level: 'error', path: 'type', message: `知らない型です: ${data.type}`, hint: `使える型: ${[...kinds.keys()].join(', ')}` }] };
  }

  let parsed = kind.schema.safeParse(data);
  // --as で読み替えたときだけ、読み替え先に無い項目（請求書の due や bank など）を落として通す
  if (!parsed.success && opts.as) {
    for (const i of parsed.error.issues) {
      if (i.code === 'unrecognized_keys' && i.path.length === 0) for (const k of i.keys) delete data[k];
    }
    parsed = kind.schema.safeParse(data);
  }
  if (!parsed.success) return { ok: false, kind: kind.name, issues: zodIssues(parsed.error) };
  const computed = kind.compute?.(parsed.data) ?? {};
  const ctx = { ...(parsed.data as object), ...computed };
  const issues = kind.lint?.(parsed.data, computed) ?? [];
  if (issues.some((i) => i.level === 'error')) return { ok: false, kind: kind.name, issues };

  // 配置: コマンドの指定 > データの layout: > 型の標準
  // 名前だけ（classic など）なら組み込みの配置、それ以外はファイルのパスとして読む
  const layoutPath = opts.layout
    ? builtinLayout(opts.layout) ?? resolve(opts.layout)
    : layoutInData
      ? builtinLayout(layoutInData) ?? resolve(dirname(dataPath), layoutInData)
      : kind.layout instanceof URL ? fileURLToPath(kind.layout) : resolve(kind.layout);
  if (!existsSync(layoutPath)) {
    return { ok: false, kind: kind.name, issues: [{ level: 'error', path: 'layout', message: `配置ファイルがありません: ${layoutPath}`, hint: `組み込みの配置: ${listLayouts().join(', ')}` }] };
  }
  const layoutParsed = layoutSchema.safeParse(parseYaml(readFileSync(layoutPath, 'utf8')));
  if (!layoutParsed.success) return { ok: false, kind: kind.name, issues: zodIssues(layoutParsed.error, 'layout:') };
  const layout = layoutParsed.data;

  // 画像はデータの場所 → 配置ファイルの場所の順に探し、Typst には仮想パスで渡す
  const compiler = NodeCompiler.create();
  const assets = new Map<string, string>();
  const asset = (src: string) => {
    const found = [dirname(dataPath), dirname(layoutPath)].map((d) => resolve(d, src)).find(existsSync);
    if (!found) throw new Error(`画像が見つかりません: ${src}`);
    if (!assets.has(found)) {
      const virtual = resolve(`bizdoc-asset-${assets.size}${extname(found)}`);
      compiler.mapShadow(virtual, readFileSync(found));
      assets.set(found, virtual);
    }
    return '/' + assets.get(found)!.split('/').pop();
  };

  let source: string;
  try {
    source = toTypst(layout, ctx, { grid: opts.grid, asset });
  } catch (e) {
    return { ok: false, kind: kind.name, issues: [...issues, { level: 'error', path: 'layout', message: (e as Error).message }] };
  }

  const mainPath = resolve('bizdoc-main.typ');
  compiler.mapShadow(mainPath, Buffer.from(source));
  const compiled = compiler.compile({ mainFilePath: mainPath });
  const doc = compiled.result;
  if (!doc) {
    const diag = compiled.takeDiagnostics();
    const messages = diag ? compiler.fetchDiagnostics(diag).map((d: any) => d.message) : ['Typst の組版に失敗しました'];
    return { ok: false, kind: kind.name, issues: [...issues, ...messages.map((m: string) => ({ level: 'error' as const, path: 'layout', message: m }))] };
  }

  const boxes: Box[] = (compiler.query(doc, { selector: '<bizdoc-box>' }) as any[]).map((m) => m.value);
  const [W, H] = pageSize(layout);
  const r = (n: number) => Math.round(n * 10) / 10;
  for (const b of boxes) {
    Object.assign(b, { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) });
    if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) {
      issues.push({
        level: 'warning',
        path: `layout:${b.id}`,
        message: `要素 ${b.id} が用紙（${W}×${H}mm）からはみ出しています: x=${b.x} y=${b.y} 幅=${b.w} 高さ=${b.h}`,
        hint: '位置をずらすか、width を付けて折り返すか、size を下げる',
      });
    }
  }
  return {
    ok: true,
    kind: kind.name,
    issues,
    pages: doc.numOfPages,
    boxes,
    pdf: compiler.pdf(doc),
    svg: opts.svg ? compiler.svg(doc) : undefined,
  };
}
