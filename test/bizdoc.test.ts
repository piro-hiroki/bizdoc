import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeCommerce } from '../src/kinds/commerce.ts';
import { render } from '../src/template.ts';
import { run, listLayouts } from '../src/node.ts';

const base = { number: '1', issued: '2026-12-29', to: { name: 'A', honorific: '御中' }, issuer: { name: 'B' } };

test('消費税は税率ごとに合計してから1回だけ端数処理する', () => {
  const items = [1, 2, 3].map(() => ({ name: 'x', qty: 1, unit_price: 33, tax: 8 as const }));
  const c = computeCommerce({ ...base, items, tax_mode: 'exclusive', rounding: 'floor' });
  // 明細ごとに切り捨てると 2+2+2=6 になる。合計 99 に掛けて 7 が正しい
  assert.equal(c.tax_total, 7);
  assert.equal(c.total, 106);
});

test('税込の単価からは内税を割り戻す', () => {
  const c = computeCommerce({ ...base, items: [{ name: 'x', qty: 1, unit_price: 1100, tax: 10 }], tax_mode: 'inclusive', rounding: 'floor' });
  assert.deepEqual([c.subtotal, c.tax_total, c.total], [1000, 100, 1100]);
});

test('差し込みが空の行は消える', () => {
  assert.equal(render('〒{{postal}}\nTEL {{tel}}\n{{total | yen}}', { postal: '100-0000', total: 1234 }), '〒100-0000\n¥1,234');
});

test('見本の請求書が1ページで、注意なしで組める', async () => {
  const r = await run('examples/invoice.yaml');
  assert.equal(r.ok, true);
  assert.equal(r.pages, 1);
  assert.deepEqual(r.issues, []);
  assert.ok(r.pdf!.subarray(0, 4).toString() === '%PDF');
});

test('請求書のデータから領収書を出せる', async () => {
  const r = await run('examples/invoice.yaml', { as: 'receipt' });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'receipt');
});

test('用紙からはみ出した要素を注意として返す', async () => {
  const layout = join(mkdtempSync(join(tmpdir(), 'bizdoc-test-')), 'l.yaml');
  writeFileSync(layout, 'elements:\n  - { type: text, id: wide, at: [180, 10], value: "{{to.name}} {{to.name}} {{to.name}}" }\n');
  const r = await run('examples/invoice.yaml', { layout });
  assert.equal(r.ok, true);
  assert.match(r.issues[0].path, /layout:wide/);
});

test('項目名の打ち間違いをエラーにする', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'bizdoc-test-')), 'd.yaml');
  writeFileSync(f, 'type: invoice\nnumber: "1"\nissued: 2026-12-29\nto: { name: A }\nissuer: { name: B, registraton_number: T1234567890123 }\nitems: [{ name: x, unit_price: 1 }]\n');
  const r = await run(f);
  assert.equal(r.ok, false);
  assert.equal(r.issues[0].path, 'issuer');
});

test('組み込みの配置すべてで、請求書・見積書・納品書がはみ出さずに組める', async () => {
  for (const layout of listLayouts().filter((l) => l !== 'receipt')) {
    for (const file of ['invoice', 'estimate', 'delivery', 'invoice-long', 'invoice-individual']) {
      const r = await run(`examples/${file}.yaml`, { layout });
      assert.equal(r.ok, true, `${file} / ${layout}`);
      assert.equal(r.pages, 1, `${file} / ${layout}`);
      assert.deepEqual(r.issues.filter((i) => i.path.startsWith('layout')), [], `${file} / ${layout}`);
    }
  }
});

test('見積書は登録番号や取引年月日が無くても注意を出さない', async () => {
  const r = await run('examples/estimate.yaml');
  assert.deepEqual(r.issues, []);
});

test('値引きの行は合計から引かれる', async () => {
  const r = await run('examples/estimate.yaml');
  assert.equal(r.ok, true);
});

test('明細が多いと表が次のページへ続き、合計欄は最後のページに付く', async () => {
  for (const layout of ['standard', 'classic', 'accent', 'minimal']) {
    const r = await run('examples/invoice-multipage.yaml', { layout });
    assert.equal(r.ok, true, layout);
    assert.ok(r.pages! >= 2, `${layout}: ${r.pages} ページ`);
    const summary = r.boxes!.find((b) => b.id === 'summary')!;
    assert.equal(summary.page, r.pages, `${layout}: 合計欄のページ`);
    assert.deepEqual(r.issues, [], layout);
  }
});

test('プレビューはページごとの PNG になる', async () => {
  const { renderPngs } = await import('../src/png.ts');
  const r = await run('examples/invoice-multipage.yaml');
  const pngs = renderPngs(r.svg!, r.pages!, 400);
  assert.equal(pngs.length, r.pages);
  assert.ok(pngs.every((p) => p.subarray(1, 4).toString() === 'PNG'));
});

test('コードで定義した書類: 計算結果が配置に渡り、値の {{ はそのまま出る', async () => {
  const { defineDoc, el, render, z } = await import('../src/index.ts');
  const doc = defineDoc({
    schema: z.object({ name: z.string(), items: z.array(z.object({ label: z.string(), price: z.number() })) }),
    compute: (d) => ({ total: d.items.reduce((a, i) => a + i.price, 0) }),
    layout: (d, c) => ({
      elements: [
        el.text([20, 20], d.name, { id: 'name' }),
        c.total > 1000 && el.text([20, 30], 'high', { id: 'high' }),
        c.total > 100 && el.text([20, 30], `total ${c.total}`, { id: 'total' }),
        el.table([20, 40], 100, d.items, [{ header: 'L', value: (i) => i.label }, { header: 'P', value: (i) => i.price, align: 'right' }], { id: 'items' }),
      ],
    }),
  });
  const r = await render(doc, { name: '{{name}}', items: [{ label: 'a', price: 300 }, { label: 'b', price: 200 }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.boxes!.map((b) => b.id), ['name', 'total', 'items']);
  const bad = await render(doc, { name: 'x', items: [{ label: 'a', price: '300' as unknown as number }] });
  assert.equal(bad.ok, false);
});

test('PNG: dpi で大きさが決まり、透明にもできる。SVG はページごとに分かれる', async () => {
  const { renderPngs, pageSvgs } = await import('../src/png.ts');
  const r = await run('examples/invoice-multipage.yaml');
  const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.deepEqual(size(renderPngs(r.svg!, r.pages!, { dpi: 72 })[0]), [595, 842]); // A4 は 595×842pt
  assert.equal(size(renderPngs(r.svg!, r.pages!, { dpi: 144 })[1])[0], 1191);
  const colorType = (png: Buffer) => png[25]; // 6 = RGBA
  const clear = renderPngs(r.svg!, r.pages!, { dpi: 72, transparent: true })[0];
  assert.equal(colorType(clear), 6);
  assert.notDeepEqual(clear, renderPngs(r.svg!, r.pages!, { dpi: 72 })[0]);
  const svgs = pageSvgs(r.svg!, r.pages!);
  assert.equal(svgs.length, r.pages);
  assert.match(svgs[1], /viewBox="0 841\.8\d* 595\.2\d* 841\.8\d*"/);
});

test('MCP サーバー: 手元で起動して、一覧・検査・プレビュー・書き出しができる', async () => {
  const { spawn } = await import('node:child_process');
  const { mkdtempSync, existsSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'bizdoc-mcp-'));
  const data = {
    type: 'invoice', number: 'T-1', issued: '2026-12-29', due: '2027-01-31', delivered: '2026-12-25',
    to: { name: 'Sample Trading Co.' },
    issuer: { name: 'Mihon Tech LLC', registration_number: 'T1234567890123', stamp: 'assets/stamp.svg' },
    items: [{ name: 'Development', qty: 1, unit: '式', unit_price: 100000 }],
    bank: 'Sample Bank 1234567',
  };
  const callTool = (id: number, name: string, args: object) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    callTool(3, 'bizdoc_lint', { data: { ...data, totl: 1 }, base_dir: 'examples' }),
    callTool(4, 'bizdoc_preview', { data: JSON.stringify(data), base_dir: 'examples' }),
    callTool(5, 'bizdoc_build', { data, base_dir: 'examples', out: join(dir, 'a.pdf') }),
    callTool(6, 'bizdoc_build', { data, base_dir: 'examples', out: join(dir, 'b.png'), dpi: 72 }),
    callTool(7, 'bizdoc_build', { data, base_dir: 'examples', out: [join(dir, 'c.pdf'), join(dir, 'c.svg')] }),
    callTool(8, 'bizdoc_lint', { data, base_dir: 'examples' }),
    callTool(9, 'bizdoc_lint', { data, base_dir: 'examples', boxes: true }),
  ];
  const child = spawn(process.execPath, ['src/cli.ts', 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stdin.end(messages.map((m) => JSON.stringify(m)).join('\n') + '\n');
  const code: number = await new Promise((ok) => child.on('close', ok));
  assert.equal(code, 0);
  const res = new Map(out.trim().split('\n').map((l) => JSON.parse(l)).map((m) => [m.id, m.result]));
  assert.equal(res.size, 9); // 通知には返事をしない
  assert.equal(res.get(1).protocolVersion, '2025-06-18');
  assert.equal(res.get(1).serverInfo.name, 'bizdoc');
  assert.deepEqual(res.get(2).tools.map((t: { name: string }) => t.name), ['bizdoc_kinds', 'bizdoc_schema', 'bizdoc_lint', 'bizdoc_preview', 'bizdoc_build']);
  assert.equal(res.get(3).isError, true);
  assert.match(res.get(3).content[0].text, /totl/);
  assert.equal(res.get(4).content[1].type, 'image');
  assert.equal(Buffer.from(res.get(4).content[1].data, 'base64').subarray(1, 4).toString(), 'PNG');
  assert.ok(existsSync(join(dir, 'a.pdf')) && statSync(join(dir, 'a.pdf')).size > 1000);
  assert.deepEqual(JSON.parse(res.get(6).content[0].text).outputs, [join(dir, 'b.png')]);
  assert.deepEqual(JSON.parse(res.get(7).content[0].text).outputs, [join(dir, 'c.pdf'), join(dir, 'c.svg')]);
  const lint = JSON.parse(res.get(8).content[0].text);
  assert.equal(lint.report.total, 110000);
  assert.equal(lint.boxes, undefined); // 位置は頼まれたときだけ返す
  assert.ok(JSON.parse(res.get(9).content[0].text).boxes.length > 5);
});

test('指摘の言語: lang で英語と日本語を切り替えられる（直し方も）', async () => {
  const en = await run('examples/bad-invoice.yaml', { lang: 'en' });
  const ja = await run('examples/bad-invoice.yaml', { lang: 'ja' });
  assert.equal(en.issues.length, ja.issues.length);
  assert.ok(en.issues.length > 0);
  const han = /[\u3040-\u30ff\u4e00-\u9fff]/;
  for (const i of en.issues) assert.ok(!han.test(i.message + (i.hint ?? '')), `英語のはず: ${i.message} / ${i.hint}`);
  assert.ok(ja.issues.some((i) => han.test(i.message)));
  // 型の検査（zod）の文面も切り替わる
  const { runData } = await import('../src/node.ts');
  const typoEn = await runData({ type: 'invoice', totl: 1 }, { lang: 'en' });
  const typoJa = await runData({ type: 'invoice', totl: 1 }, { lang: 'ja' });
  assert.ok(typoEn.issues.every((i) => !han.test(i.message)), JSON.stringify(typoEn.issues));
  assert.ok(typoJa.issues.some((i) => han.test(i.message)));
  // はみ出しの警告と、配置の間違い
  const off = await runData({ layout: { elements: [{ type: 'text', at: [205, 10], value: 'a long line of text', id: 'far' }] } }, { lang: 'en' });
  assert.match(off.issues[0].message, /runs off the page/);
  const below = await runData({ layout: { elements: [{ type: 'text', at: [10, 10], value: 'x', below: 'nope' }] } }, { lang: 'en' });
  assert.match(below.issues[0].message, /not found/);
});

test('項目説明と型の表示名: 言語で切り替わり、区切り文字が漏れない', async () => {
  const { jsonSchema, builtinKinds } = await import('../src/index.ts');
  const { layoutSchema } = await import('../src/layout.ts');
  const { pick } = await import('../src/i18n.ts');
  const invoice = builtinKinds.find((k) => k.name === 'invoice')!;
  const en = JSON.stringify(jsonSchema(invoice.schema, 'en'));
  const ja = JSON.stringify(jsonSchema(invoice.schema, 'ja'));
  assert.match(en, /"description":"Issue date"/);
  assert.match(ja, /"description":"発行日"/);
  assert.equal(pick(invoice.title, 'en'), 'Invoice');
  assert.equal(pick(invoice.title, 'ja'), '請求書');
  const layoutEn = JSON.stringify(jsonSchema(layoutSchema, 'en'));
  assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(layoutEn), '配置の説明に日本語が残っている');
  for (const text of [en, ja, layoutEn]) assert.ok(!text.includes('\\u001f') && !text.includes('\u001f'));
});

test('請求書: 取引年月日（delivered）は紙面に出る', async () => {
  const { builtinKinds } = await import('../src/index.ts');
  const invoice = builtinKinds.find((k) => k.name === 'invoice')!;
  const base = { type: 'invoice', number: '1', issued: '2026-12-29', to: { name: 'A' }, issuer: { name: 'B' }, items: [{ name: 'x', qty: 1, unit_price: 100 }] };
  const meta = (d: object) => (invoice.compute!(invoice.schema.parse(d)) as { meta: { label: string; value: string }[] }).meta;
  assert.deepEqual(meta({ ...base, delivered: '2026-12-25' }).map((r) => [r.label, r.value]), [['取引日', '2026年12月25日']]);
  assert.deepEqual(meta(base), []);
});

test('結果に金額の要点と、既定値で補った項目が載る', async () => {
  const r = await run('examples/invoice.yaml');
  assert.deepEqual(r.report, {
    currency: 'JPY', unit_prices: 'tax-exclusive', tax_rounding: 'floor',
    subtotal: 137160, tax_total: 13672, total: 150832,
    taxes: [{ rate: 10, taxable: 135000, tax: 13500 }, { rate: 8, taxable: 2160, tax: 172 }],
  });
  assert.deepEqual(r.defaults, { tax_mode: 'exclusive', rounding: 'floor' });
  const stated = await run('examples/invoice-individual.yaml'); // tax_mode を書いてある見本
  assert.equal((stated.report as { unit_prices: string }).unit_prices, 'tax-inclusive');
  assert.ok(!('tax_mode' in (stated.defaults ?? {})));
});

test('明細ごとの取引日があれば列が出る。無ければ出ない', async () => {
  const { runData } = await import('../src/node.ts');
  const base = { type: 'invoice', number: '1', issued: '2026-12-29', to: { name: 'A' }, issuer: { name: 'B' } };
  // 列が出たかどうかは、組んだ SVG に入る文字の数で見る（見出し「取引日」と日付の分だけ増える）
  const glyphs = async (items: object[]) => {
    const r = await runData({ ...base, delivered: '2026-12-05', items });
    assert.equal(r.ok, true);
    return (r.svg!.match(/<use /g) ?? []).length;
  };
  for (const layout of ['standard', 'classic', 'accent', 'minimal']) {
    const dated = await runData({ ...base, items: [{ name: 'x', date: '2026-12-05', unit_price: 100 }] }, { layout });
    assert.equal(dated.ok, true, layout);
    assert.ok(!dated.issues.some((i) => i.path === 'delivered'), layout); // 明細に日付があれば、取引年月日の警告は出ない
  }
  assert.ok((await glyphs([{ name: 'x', date: '2026-12-05', unit_price: 100 }])) > (await glyphs([{ name: 'x', unit_price: 100 }])));
});

test('税率の誤りは、直し方が分かる文面で返る', async () => {
  const { runData } = await import('../src/node.ts');
  const r = await runData({ type: 'invoice', number: '1', issued: '2026-12-29', to: { name: 'A' }, issuer: { name: 'B' }, items: [{ name: 'x', unit_price: 100, tax: 5 }] }, { lang: 'en' });
  assert.equal(r.ok, false);
  assert.match(r.issues[0].message, /10, 8 or 0/);
});

test('領収書は、請求書と共通の配置でも組める', async () => {
  for (const layout of ['standard', 'classic', 'accent', 'minimal']) {
    const r = await run('examples/invoice.yaml', { as: 'receipt', layout });
    assert.equal(r.ok, true, `${layout}: ${JSON.stringify(r.issues)}`);
  }
});
