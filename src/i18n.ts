// Language of the messages bizdoc produces (issues, hints, CLI output).
// The documents themselves are not translated: their wording comes from the kind and the data.
export type Lang = 'ja' | 'en';

function detect(): Lang {
  const env = (globalThis as any).process?.env ?? {};
  const v: string = env.BIZDOC_LANG || env.LC_ALL || env.LC_MESSAGES || env.LANG || (globalThis as any).navigator?.language || '';
  return /^ja/i.test(v) ? 'ja' : 'en';
}

let current: Lang = detect();

export const getLang = (): Lang => current;
export const setLang = (lang: Lang) => void (current = lang);
export const isLang = (v: unknown): v is Lang => v === 'ja' || v === 'en';

/** Pick the text for the current language. Usable in a kind's lint as well. */
export const L = (ja: string, en: string): string => (current === 'en' ? en : ja);

/** Run fn with the given language (no change when lang is undefined). Synchronous code only. */
export function withLang<T>(lang: Lang | undefined, fn: () => T): T {
  const prev = current;
  if (lang) current = lang;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

const SEP = '\u001f';

/**
 * A text in both languages, for places that are written once and read later
 * (schema descriptions, a kind's title). Resolve it with pick().
 */
export const D = (ja: string, en: string): string => ja + SEP + en;

/** Resolve a D() text. Plain strings pass through. */
export function pick(text: string, lang: Lang = current): string {
  const i = text.indexOf(SEP);
  return i < 0 ? text : lang === 'en' ? text.slice(i + 1) : text.slice(0, i);
}

/** Resolve every D() text inside a JSON value (e.g. a JSON Schema). */
export function localize<T>(value: T, lang: Lang = current): T {
  if (typeof value === 'string') return pick(value, lang) as T;
  if (Array.isArray(value)) return value.map((v) => localize(v, lang)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localize(v, lang)])) as T;
  return value;
}
