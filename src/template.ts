import { L } from './i18n.ts';
// {{path}} と {{path | filter}} を差し込む小さなテンプレート。

// ページ番号は組んでみないと決まらないので、目印を差し込んでおいて Typst 側で数える
export const PAGE = '\u0001';
export const PAGES = '\u0002';

const filters: Record<string, (v: unknown) => string> = {
  yen: (v) => formatYen(v),
  num: (v) => formatNum(v),
  date: (v) => formatDate(v),
};

export const formatYen = (v: unknown) => (v === '' || v == null ? '' : `¥${Number(v).toLocaleString('ja-JP')}`);
export const formatNum = (v: unknown) => (v === '' || v == null ? '' : Number(v).toLocaleString('ja-JP'));

export function formatDate(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''));
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : String(v ?? '');
}

export function lookup(path: string, ...scopes: unknown[]): unknown {
  for (const scope of scopes) {
    let cur: any = scope;
    for (const key of path.split('.')) {
      cur = cur == null ? undefined : cur[key];
    }
    if (cur !== undefined) return cur;
  }
  return undefined;
}

const EXPR = /\{\{\s*([\w.]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g;

/**
 * 差し込みをして文字列を返す。
 * 差し込みを含む行で、差し込みがすべて空だった行は消す（「TEL 」だけが残らないように）。
 */
export function render(tpl: string, ...scopes: unknown[]): string {
  const lines = String(tpl).split('\n').map((line) => {
    let had = 0;
    let filled = 0;
    const text = line.replace(EXPR, (_, path: string, filter?: string) => {
      had++;
      const raw = lookup(path, ...scopes);
      if (filter && !filters[filter]) throw new Error(L(`知らないフィルタです: ${filter}`, `Unknown filter: ${filter}`));
      const str = filter ? filters[filter](raw) : raw == null ? '' : String(raw);
      if (str !== '') filled++;
      return str;
    });
    return had > 0 && filled === 0 ? null : text;
  });
  return lines.filter((l) => l !== null).join('\n').trim();
}

export function truthy(path: string, ...scopes: unknown[]): boolean {
  const v = lookup(path, ...scopes);
  if (Array.isArray(v)) return v.length > 0;
  return Boolean(v);
}
