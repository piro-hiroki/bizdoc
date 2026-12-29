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
