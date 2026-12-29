// A local MCP server over stdio: `bizdoc mcp`.
// It runs on the user's own machine, started by their AI client. There is no hosted service:
// documents are typeset locally and files are written to the local disk.
//
// The protocol (JSON-RPC 2.0, one message per line) is small enough to implement directly,
// so this adds no dependency.
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { runData, loadKinds, listLayouts } from './node.ts';
import type { Result } from './node.ts';
import { renderPngs, pageSvgs } from './png.ts';
import { layoutSchema } from './layout.ts';
import { isLang, pick } from './i18n.ts';
import { jsonSchema } from './schema.ts';

const VERSION: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = `bizdoc makes business documents (invoices, receipts, estimates, delivery notes, or any fixed-form document) as PDF, PNG or SVG. Everything runs locally.

Workflow:
1. bizdoc_kinds: see the document kinds and layouts.
2. bizdoc_schema: read the fields of the kind you need. Do not guess field names.
3. Write the data. Never write totals or tax: they are computed. Never invent values the person did not give you (registration numbers, bank details, amounts, dates): ask.
4. bizdoc_lint: fix every error using its hint; tell the person about warnings.
5. bizdoc_preview: look at the page images and check for overlaps and blanks.
6. bizdoc_build: write the file.

Issues come in English or Japanese: pass lang ("en" or "ja"); the default follows the machine's locale. A passing lint means the form is valid, not that the document is legally or fiscally correct.`;

const docInput = {
  data: {
    description: 'The document content: an object, or a YAML/JSON string. `type` selects the kind (e.g. "invoice"). Without `type`, give `layout` inside the data to typeset a free-form document.',
  },
  layout: { type: 'string', description: 'Optional. A built-in layout name (see bizdoc_kinds) or a path to a layout YAML file.' },
  as: { type: 'string', description: 'Optional. Read the data as another kind, e.g. "receipt" to make a receipt from invoice data.' },
  base_dir: { type: 'string', description: 'Optional. Folder that relative image paths (logo, stamp) and layout files are resolved from. Default: the server\'s working directory.' },
  kinds_dir: { type: 'string', description: 'Optional. Folder with user-defined kinds (*.ts). Default: ./kinds' },
  lang: { type: 'string', enum: ['en', 'ja'], description: 'Optional. Language of issues, hints and field descriptions. Default: the machine\'s locale (BIZDOC_LANG or LANG).' },
} as const;

const TOOLS = [
  {
    name: 'bizdoc_kinds',
    description: 'List the available document kinds and built-in layouts.',
    inputSchema: { type: 'object', properties: { kinds_dir: docInput.kinds_dir, lang: docInput.lang } },
  },
  {
    name: 'bizdoc_schema',
    description: 'Get the JSON Schema of a document kind\'s data, or of layout files (kind: "layout"). Read this before writing data.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', description: 'A kind name from bizdoc_kinds, or "layout".' }, kinds_dir: docInput.kinds_dir, lang: docInput.lang },
      required: ['kind'],
    },
  },
  {
    name: 'bizdoc_lint',
    description: 'Check a document without writing a file. Returns issues ({level, path, message, hint}), the page count and the measured box of every element in millimetres.',
    inputSchema: { type: 'object', properties: docInput, required: ['data'] },
  },
  {
    name: 'bizdoc_preview',
    description: 'Render the document and return its pages as PNG images to look at (first 4 pages). Writes nothing to disk.',
    inputSchema: {
      type: 'object',
      properties: { ...docInput, grid: { type: 'boolean', description: 'Overlay a 10 mm grid, for adjusting positions.' } },
      required: ['data'],
    },
  },
  {
    name: 'bizdoc_build',
    description: 'Write the document to disk as PDF, PNG or SVG. PNG and SVG are one file per page (name-1.png, name-2.png, ... when there are several). Refuses to write when there are errors.',
    inputSchema: {
      type: 'object',
      properties: {
        ...docInput,
        out: { type: 'string', description: 'Output path. The extension (.pdf, .png, .svg) picks the format unless `format` is given.' },
        format: { type: 'string', enum: ['pdf', 'png', 'svg'] },
        dpi: { type: 'number', description: 'PNG resolution. Default 200; 300 for print.' },
        transparent: { type: 'boolean', description: 'PNG only: leave the paper unpainted.' },
      },
      required: ['data', 'out'],
    },
  },
];

type Args = Record<string, any>;
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

const text = (v: unknown): Content => ({ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) });

function typeset(a: Args, grid = false): Promise<Result> {
  let data = a.data;
  if (typeof data === 'string') data = parseYaml(data);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('data must be an object, or a YAML/JSON string of one');
  return runData(data, { layout: a.layout, as: a.as, lang: lang(a), grid, baseDir: a.base_dir, kindsDir: a.kinds_dir && resolve(a.kinds_dir) });
}

function lang(a: Args) {
  if (a.lang !== undefined && !isLang(a.lang)) throw new Error('lang must be "en" or "ja"');
  return a.lang as 'en' | 'ja' | undefined;
}

const report = ({ pdf: _p, svg: _s, ...r }: Result) => r;

async function call(name: string, a: Args): Promise<{ content: Content[]; isError?: boolean }> {
  if (name === 'bizdoc_kinds') {
    const kinds = await loadKinds(a.kinds_dir && resolve(a.kinds_dir));
    return { content: [text({ kinds: [...kinds.values()].map((k) => ({ name: k.name, title: pick(k.title, lang(a)) })), layouts: listLayouts() })] };
  }
  if (name === 'bizdoc_schema') {
    const kinds = await loadKinds(a.kinds_dir && resolve(a.kinds_dir));
    const schema = a.kind === 'layout' ? layoutSchema : kinds.get(a.kind)?.schema;
    if (!schema) throw new Error(`unknown kind: ${a.kind}. Available: ${[...kinds.keys()].join(', ')}, layout`);
    return { content: [text(jsonSchema(schema, lang(a)))] };
  }
  if (name === 'bizdoc_lint') {
    const r = await typeset(a);
    return { content: [text(report(r))], isError: !r.ok };
  }
  if (name === 'bizdoc_preview') {
    const r = await typeset(a, !!a.grid);
    if (!r.ok || !r.svg) return { content: [text(report(r))], isError: true };
    const pngs = renderPngs(r.svg, r.pages!, { dpi: 110 }).slice(0, 4);
    return {
      content: [
        text({ pages: r.pages, shown: pngs.length, issues: r.issues }),
        ...pngs.map((p): Content => ({ type: 'image', data: p.toString('base64'), mimeType: 'image/png' })),
      ],
    };
  }
  if (name === 'bizdoc_build') {
    if (typeof a.out !== 'string' || !a.out) throw new Error('out is required');
    const format = (a.format ?? (/\.(pdf|png|svg)$/i.exec(a.out)?.[1] ?? 'pdf')).toLowerCase();
    if (!['pdf', 'png', 'svg'].includes(format)) throw new Error(`unknown format: ${format}. Use pdf, png or svg`);
    const r = await typeset(a);
    if (!r.ok || !r.pdf || !r.svg) return { content: [text(report(r))], isError: true };
    const out = resolve(a.base_dir ?? '.', a.out);
    mkdirSync(dirname(out), { recursive: true });
    let outputs: string[];
    if (format === 'pdf') {
      writeFileSync(out, r.pdf);
      outputs = [out];
    } else {
      const files: (string | Buffer)[] = format === 'png' ? renderPngs(r.svg, r.pages!, { dpi: a.dpi, transparent: a.transparent }) : pageSvgs(r.svg, r.pages!);
      const ext = new RegExp(`(\\.${format})?$`, 'i');
      outputs = files.map((f, i) => {
        const path = files.length === 1 ? out : out.replace(ext, `-${i + 1}.${format}`);
        writeFileSync(path, f);
        return path;
      });
    }
    return { content: [text({ outputs, format, pages: r.pages, issues: r.issues })] };
  }
  throw new Error(`unknown tool: ${name}`);
}

/** Serve until stdin closes. stdout carries protocol messages only. */
export function serve(): Promise<void> {
  const send = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n');
  const rl = createInterface({ input: process.stdin });
  let pending = Promise.resolve();

  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    const { id, method, params } = msg;
    if (id === undefined || method === undefined) return; // a notification, or a response to us
    const ok = (result: unknown) => send({ jsonrpc: '2.0', id, result });

    if (method === 'initialize') {
      return ok({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'bizdoc', version: VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    if (method === 'ping') return ok({});
    if (method === 'tools/list') return ok({ tools: TOOLS });
    if (method === 'tools/call') {
      // one at a time: typesetting is synchronous work and output order stays predictable
      pending = pending.then(async () => {
        try {
          ok(await call(params?.name, params?.arguments ?? {}));
        } catch (e) {
          ok({ content: [text((e as Error).message)], isError: true });
        }
      });
      return;
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  });

  // finish the calls in flight and let stdout drain before the process exits (a preview is a large message)
  return new Promise((done) => rl.on('close', () => pending.then(() => process.stdout.write('', () => done()))));
}
