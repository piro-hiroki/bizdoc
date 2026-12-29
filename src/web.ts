// ブラウザ用の入口。ファイルの代わりに文字列とバイト列を受け取り、WASM の Typst で組む。
// データはブラウザの外に出ない（フォントだけ CDN から取る）。
import { $typst } from '@myriaddreamin/typst.ts';
import { TypstSnippet } from '@myriaddreamin/typst.ts/contrib/snippet';
import { parse as parseYaml } from 'yaml';
import type { Issue, Kind } from './types.ts';
import { compose, checkBoxes } from './compose.ts';
import type { Box } from './compose.ts';
import { builtinKinds } from './kinds/index.ts';
import { pageSvgs, split } from './svg.ts';
import { L, withLang } from './i18n.ts';
import type { Lang } from './i18n.ts';

export type { Issue, Box };
export { parseYaml };

export type WebResult = {
  ok: boolean;
  kind?: string;
  issues: Issue[];
  boxes?: Box[];
  page?: [number, number];
  svg?: string;
  /** PDF を作る（押されたときだけ組む） */
  pdf?: () => Promise<Uint8Array>;
  /** ページ数 */
  pages?: number;
  /** ページごとの PNG。dpi の既定は 200。transparent で紙の白を塗らない */
  pngs?: (opts?: { dpi?: number; transparent?: boolean }) => Promise<Blob[]>;
};

export type WebOptions = {
  /** 組み込みの配置（名前 → YAML の文字列） */
  layouts: Record<string, string>;
  /** 画像（データや配置に書くパス → 中身）。見つからなければ末尾のファイル名でも探す */
  assets: Record<string, Uint8Array>;
  wasm: { compiler: string; renderer: string };
  /** 日本語フォントの URL（ttf / otf） */
  fonts: string[];
  kinds?: Kind[];
};

let ready: Promise<void> | undefined;
function init(o: WebOptions) {
  ready ??= (async () => {
    $typst.setCompilerInitOptions({ getModule: () => o.wasm.compiler });
    $typst.setRendererInitOptions({ getModule: () => o.wasm.renderer });
    // フォントの指定を足すと既定のファイル置き場が用意されなくなるので、明示して足す
    $typst.use(TypstSnippet.fetchPackageRegistry(), TypstSnippet.disableDefaultFontAssets(), TypstSnippet.preloadFonts(o.fonts));
    await $typst.svg({ mainContent: '#set page(width: 10mm, height: 10mm)\n' }); // ここで WASM とフォントを読み込む
  })();
  return ready;
}

const basename = (p: string) => p.split('/').pop()!;

export async function build(
  input: { data: string; layout?: string; as?: string; grid?: boolean; lang?: Lang },
  o: WebOptions,
): Promise<WebResult> {
  let data: any;
  let layout: unknown;
  try {
    data = parseYaml(input.data) ?? {};
    layout = input.layout?.trim() ? parseYaml(input.layout) : undefined;
  } catch (e) {
    return { ok: false, issues: [{ level: 'error', path: 'YAML', message: (e as Error).message }] };
  }
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, issues: [{ level: 'error', path: 'YAML', message: withLang(input.lang, () => L('データは「項目: 値」の形で書きます', 'The data must be a mapping of keys to values')) }] };
  }
  // ブラウザにはファイルが無いので、パスで書かれた配置は、編集中の配置で置き換える
  if (layout !== undefined) delete data.layout;

  const kinds = new Map((o.kinds ?? builtinKinds).map((k) => [k.name, k]));
  const composed = compose(
    { data, layout, as: input.as, grid: input.grid, lang: input.lang },
    {
      kinds,
      loadLayout: (ref) => (typeof ref === 'string' && o.layouts[ref] ? parseYaml(o.layouts[ref]) : undefined),
      layoutNames: () => Object.keys(o.layouts),
    },
  );
  const { ok, kind, issues, page } = composed;
  if (!composed.source) return { ok, kind, issues };

  await init(o);
  await $typst.resetShadow();
  for (const a of composed.assets!) {
    const bytes = o.assets[a.src] ?? Object.entries(o.assets).find(([k]) => basename(k) === basename(a.src))?.[1];
    if (!bytes) {
      return { ok: false, kind, issues: [...issues, withLang(input.lang, () => ({ level: 'error' as const, path: 'layout', message: L(`画像が見つかりません: ${a.src}`, `Image not found: ${a.src}`), hint: L('「画像を追加」で読み込み、そのファイル名を書く', 'Add the image to `assets` and refer to it by that file name') }))] };
    }
    await $typst.mapShadow(a.path, bytes);
  }

  // 自前で world を作って組む（付属の query は画像の割り当てを消してしまうため）
  const mainFilePath = '/bizdoc-main.typ';
  await $typst.addSource(mainFilePath, composed.source);
  try {
    const compiler = await $typst.getCompiler();
    const res = await compiler.runWithWorld({ mainFilePath }, async (world) => {
      const r = await world.compile({ diagnostics: 'full' });
      const errors = ((r?.diagnostics ?? []) as any[]).filter((d) => d.severity === 'error' || d.severity === 1);
      if (errors.length) return { errors: errors.map((d) => String(d.message)) };
      return { boxes: ((await world.query({ selector: '<bizdoc-box>' })) as any[]).map((m) => m.value as Box) };
    });
    if (res.errors) {
      return { ok: false, kind, issues: [...issues, ...res.errors.map((m) => ({ level: 'error' as const, path: 'layout', message: m }))] };
    }
    const svg = await $typst.svg({ mainFilePath });
    issues.push(...withLang(input.lang, () => checkBoxes(res.boxes!, page!)));
    const pages = Math.max(1, ...res.boxes.map((b: Box) => b.page), Math.round(svgHeight(svg) / ((page[1] / 25.4) * 72)));
    return {
      ok: true, kind, issues, boxes: res.boxes, page, svg, pages,
      pdf: async () => (await $typst.pdf({ mainFilePath }))!,
      pngs: (o) => toPngs(svg, pages, o),
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, kind, issues: [...issues, { level: 'error', path: 'layout', message: `組版に失敗しました: ${message}` }] };
  }
}

const svgHeight = (svg: string) => Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)?.[1] ?? 0);

/** SVG を画像として読み込み、canvas に描いて PNG にする（ページの中だけで完結する） */
async function toPngs(svg: string, pages: number, o: { dpi?: number; transparent?: boolean } = {}): Promise<Blob[]> {
  const { w, h } = split(svg, pages);
  const scale = (o.dpi ?? 200) / 72;
  const out: Blob[] = [];
  for (const page of pageSvgs(svg, pages)) {
    // 画像として読むので、スクリプトと HTML の埋め込み（文字選択用）は外す
    const clean = page.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/g, '');
    const url = URL.createObjectURL(new Blob([clean], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(h * scale) });
      const ctx = canvas.getContext('2d')!;
      if (!o.transparent) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      out.push(await new Promise<Blob>((ok, ng) => canvas.toBlob((b) => (b ? ok(b) : ng(new Error('PNG にできませんでした'))), 'image/png')));
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return out;
}
