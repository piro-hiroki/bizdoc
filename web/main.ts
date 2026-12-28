import compilerWasm from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url';
import rendererWasm from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url';
import { build, parseYaml } from '../src/web.ts';
import type { WebResult } from '../src/web.ts';
import { builtinKinds } from '../src/kinds/index.ts';

// 組み込みの配置・見本・見本の画像は、ビルド時に取り込む
const raw = (m: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k.split('/').pop()!.replace(/\.yaml$/, ''), v as string]));
const layouts = raw(import.meta.glob('../src/layouts/*.yaml', { query: '?raw', import: 'default', eager: true }));
const examples = raw(import.meta.glob('../examples/*.yaml', { query: '?raw', import: 'default', eager: true }));
const assetUrls = import.meta.glob('../examples/assets/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

// 日本語フォント（Noto Sans JP・全文字入り）。初回だけ約 9MB を取りに行く。
// 明朝（Noto Serif JP）は重いので読み込まない。classic の配置はブラウザではゴシックで出る。
const FONT_CDN = 'https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@main/Sans/SubsetOTF/JP';
const fonts = [`${FONT_CDN}/NotoSansJP-Regular.otf`, `${FONT_CDN}/NotoSansJP-Bold.otf`];

const EXAMPLES: [file: string, label: string][] = [
  ['invoice', '請求書'],
  ['estimate', '見積書（値引きあり）'],
  ['delivery', '納品書（軽減税率あり）'],
  ['invoice-long', '請求書（明細12行）'],
  ['invoice-multipage', '請求書（明細45行・複数ページ）'],
  ['invoice-individual', '請求書（個人宛・税込）'],
  ['cover-letter', '送付状（型なし・自由な書類）'],
  ['bad-invoice', '間違いのある請求書（検査の見本）'],
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = {
  example: $<HTMLSelectElement>('example'), layoutName: $<HTMLSelectElement>('layoutName'), as: $<HTMLSelectElement>('as'),
  grid: $<HTMLInputElement>('grid'), status: $('status'), download: $<HTMLButtonElement>('download'), downloadPng: $<HTMLButtonElement>('download-png'),
  data: $<HTMLTextAreaElement>('data'), layout: $<HTMLTextAreaElement>('layout'), files: $<HTMLInputElement>('files'),
  tabData: $('tab-data'), tabLayout: $('tab-layout'), assets: $('assets'), issues: $('issues'), paper: $('paper'),
};

const assets: Record<string, Uint8Array> = {};
const uploaded: string[] = [];
let last: WebResult | undefined;
let seq = 0;

for (const [file, label] of EXAMPLES) el.example.add(new Option(label, file));
for (const name of Object.keys(layouts)) el.layoutName.add(new Option(name, name));
el.layoutName.add(new Option('（編集中）', ''));

/** データの type と読み替えから、その書類の標準の配置の名前を出す */
function defaultLayoutName(): string {
  try {
    const d = parseYaml(el.data.value) ?? {};
    const kind = builtinKinds.find((k) => k.name === (el.as.value || d.type));
    return typeof kind?.layout === 'string' ? kind.layout : '';
  } catch {
    return '';
  }
}

async function loadExample(file: string) {
  el.data.value = examples[file];
  el.as.value = '';
  const d = parseYaml(examples[file]) ?? {};
  // 見本が自分の配置ファイルを持つ場合（送付状）は、それを配置の欄に入れる
  const own = typeof d.layout === 'string' && examples[d.layout.replace(/^\.\//, '').replace(/\.yaml$/, '')];
  if (own) {
    el.layout.value = own;
    el.layoutName.value = '';
  } else {
    el.layoutName.value = defaultLayoutName();
    el.layout.value = layouts[el.layoutName.value] ?? '';
  }
  await render();
}

function showAssets() {
  el.assets.textContent = uploaded.length ? `追加した画像: ${uploaded.join('、')}（このファイル名を logo: や stamp: に書く）` : '';
}

async function render() {
  const mine = ++seq;
  el.paper.classList.add('stale');
  el.status.textContent = last ? '組んでいます…' : 'フォントを読み込んでいます…（初回のみ・約9MB）';
  const result = await build(
    { data: el.data.value, layout: el.layout.value, as: el.as.value || undefined, grid: el.grid.checked },
    { layouts, assets, fonts, wasm: { compiler: compilerWasm, renderer: rendererWasm } },
  );
  if (mine !== seq) return; // もっと新しい入力がある
  last = result;

  el.issues.replaceChildren(...result.issues.map((i) => {
    const li = document.createElement('li');
    li.className = i.level;
    const mark = Object.assign(document.createElement('span'), { className: 'mark', textContent: i.level === 'error' ? 'エラー ' : '注意 ' });
    const path = Object.assign(document.createElement('span'), { className: 'path', textContent: `${i.path}: ` });
    li.append(mark, path, i.message);
    if (i.hint) li.append(Object.assign(document.createElement('span'), { className: 'fix', textContent: `→ ${i.hint}` }));
    return li;
  }));

  if (result.svg) {
    el.paper.innerHTML = result.svg;
    el.paper.classList.toggle('landscape', result.page![0] > result.page![1]);
    el.paper.classList.remove('stale');
  }
  el.download.disabled = !result.pdf;
  el.downloadPng.disabled = !result.pngs;
  const errors = result.issues.filter((i) => i.level === 'error').length;
  const warnings = result.issues.length - errors;
  el.status.textContent = errors ? `エラー ${errors} 件（直すまで前の表示のままです）` : warnings ? `注意 ${warnings} 件` : '問題ありません';
}

let timer: number | undefined;
const later = () => {
  clearTimeout(timer);
  timer = window.setTimeout(render, 350);
};

el.example.addEventListener('change', () => loadExample(el.example.value));
el.layoutName.addEventListener('change', () => {
  if (el.layoutName.value) el.layout.value = layouts[el.layoutName.value];
  render();
});
el.as.addEventListener('change', () => {
  // 読み替え先が別の標準の配置を持つなら（領収書）、それに切り替える
  const name = defaultLayoutName();
  if (name && (name === 'receipt' || el.layoutName.value === 'receipt')) {
    el.layoutName.value = name;
    el.layout.value = layouts[name];
  }
  render();
});
el.grid.addEventListener('change', render);
el.data.addEventListener('input', later);
el.layout.addEventListener('input', () => {
  el.layoutName.value = '';
  later();
});

function tab(which: 'data' | 'layout') {
  el.tabData.setAttribute('aria-selected', String(which === 'data'));
  el.tabLayout.setAttribute('aria-selected', String(which === 'layout'));
  el.data.hidden = which !== 'data';
  el.layout.hidden = which !== 'layout';
}
el.tabData.addEventListener('click', () => tab('data'));
el.tabLayout.addEventListener('click', () => tab('layout'));

el.files.addEventListener('change', async () => {
  for (const f of el.files.files ?? []) {
    assets[f.name] = new Uint8Array(await f.arrayBuffer());
    if (!uploaded.includes(f.name)) uploaded.push(f.name);
  }
  el.files.value = '';
  showAssets();
  render();
});

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

el.download.addEventListener('click', async () => {
  if (!last?.pdf) return;
  save(new Blob([(await last.pdf()) as BlobPart], { type: 'application/pdf' }), `${last.kind ?? 'document'}.pdf`);
});

// PNG は1ページ1ファイル。複数ページなら <名前>-1.png, <名前>-2.png, ...
el.downloadPng.addEventListener('click', async () => {
  if (!last?.pngs) return;
  const name = last.kind ?? 'document';
  const pngs = await last.pngs();
  pngs.forEach((png, i) => save(png, pngs.length === 1 ? `${name}.png` : `${name}-${i + 1}.png`));
});

// 見本の画像を読み込んでから最初の1通を組む
await Promise.all(Object.entries(assetUrls).map(async ([path, url]) => {
  assets[`assets/${path.split('/').pop()}`] = new Uint8Array(await (await fetch(url)).arrayBuffer());
}));
await loadExample('invoice');
