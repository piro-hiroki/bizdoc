// Node から使うときの入口。
//   import { defineDoc, el, fmt, z, render } from 'bizdoc';
export * from './define.ts';
export { render, run, runData, loadKinds, listLayouts } from './node.ts';
export type { Result, Options, Box } from './node.ts';
export { renderPngs, pageSvgs } from './png.ts';
export type { PngOptions } from './png.ts';
export { compose } from './compose.ts';
export { builtinKinds } from './kinds/index.ts';
export { getLang, setLang } from './i18n.ts';
export { jsonSchema } from './schema.ts';
