// ブラウザ用の入口。ファイルの代わりに文字列とバイト列を受け取り、WASM の Typst で組む。
// データはブラウザの外に出ない（フォントだけ CDN から取る）。
import { $typst } from '@myriaddreamin/typst.ts';
import { TypstSnippet } from '@myriaddreamin/typst.ts/contrib/snippet';
import { parse as parseYaml } from 'yaml';
import type { Issue, Kind } from './types.ts';
import { compose, checkBoxes } from './compose.ts';
import type { Box } from './compose.ts';
import { builtinKinds } from './kinds/index.ts';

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
  input: { data: string; layout?: string; as?: string; grid?: boolean },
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
    return { ok: false, issues: [{ level: 'error', path: 'YAML', message: 'データは「項目: 値」の形で書きます' }] };
  }
  // ブラウザにはファイルが無いので、パスで書かれた配置は、編集中の配置で置き換える
  if (layout !== undefined) delete data.layout;

  const kinds = new Map((o.kinds ?? builtinKinds).map((k) => [k.name, k]));
  const composed = compose(
    { data, layout, as: input.as, grid: input.grid },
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
      return { ok: false, kind, issues: [...issues, { level: 'error', path: 'layout', message: `画像が見つかりません: ${a.src}`, hint: '「画像を追加」で読み込み、そのファイル名を書く' }] };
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
    issues.push(...checkBoxes(res.boxes!, page!));
    return { ok: true, kind, issues, boxes: res.boxes, page, svg, pdf: async () => (await $typst.pdf({ mainFilePath }))! };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, kind, issues: [...issues, { level: 'error', path: 'layout', message: `組版に失敗しました: ${message}` }] };
  }
}
