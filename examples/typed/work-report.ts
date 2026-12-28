// コードで書類を定義する見本: 作業報告書。
//   node examples/typed/work-report.ts
//
// 配置は (d, c) => 要素の並び。d はデータ、c は計算結果で、どちらも型が付く。
// d.entreis のような打ち間違いは `npm run typecheck` で落ちる。
import { mkdirSync, writeFileSync } from 'node:fs';
import { defineDoc, el, fmt, page, pages, render, z } from '../../src/index.ts';

export const workReport = defineDoc({
  name: 'work-report',
  title: '作業報告書',
  schema: z.strictObject({
    number: z.string(),
    period: z.object({ from: z.string(), to: z.string() }),
    client: z.string(),
    author: z.object({ company: z.string(), person: z.string(), stamp: z.string().optional() }),
    entries: z.array(z.object({
      date: z.string(),
      task: z.string(),
      hours: z.number().positive(),
      status: z.enum(['done', 'doing', 'blocked']).default('done'),
    })).min(1),
    summary: z.string().optional(),
  }),

  compute: (d) => {
    const hours = d.entries.reduce((a, e) => a + e.hours, 0);
    return {
      hours,
      days: new Set(d.entries.map((e) => e.date)).size,
      blocked: d.entries.filter((e) => e.status === 'blocked'),
    };
  },

  lint: (d, c) => [
    ...(d.period.to < d.period.from
      ? [{ level: 'error' as const, path: 'period', message: '期間の終わりが始まりより前です', hint: 'period.from と period.to を見直す' }]
      : []),
    ...(c.blocked.length
      ? [{ level: 'warning' as const, path: 'entries', message: `止まっている作業が ${c.blocked.length} 件あります` }]
      : []),
  ],

  layout: (d, c) => {
    const STATUS = { done: '完了', doing: '作業中', blocked: '停止中' };
    return {
      page: 'A4',
      size: 9.5,
      flow_margin: [20, 22],
      elements: [
        el.text([20, 18], '作業報告書', { size: 20, weight: 'bold' }),
        el.text([190, 19], `No. ${d.number}`, { align: 'right', size: 9 }),
        el.text([190, 24.5], `${fmt.date(d.period.from)} 〜 ${fmt.date(d.period.to)}`, { align: 'right', size: 9 }),
        el.line([20, 31], [190, 31], { stroke: 0.6 }),

        el.text([20, 38], `${d.client} 御中`, { size: 13 }),
        el.text([190, 38], d.author.company, { align: 'right', size: 10.5, weight: 'bold' }),
        el.text([190, 44], `担当　${d.author.person}`, { align: 'right', size: 9 }),
        el.image([176, 30], d.author.stamp, { width: 16 }),

        // 数字の3枚のカード。繰り返しは普通の map で書く
        ([['作業時間', `${fmt.num(c.hours)} 時間`], ['稼働日数', `${c.days} 日`], ['作業件数', `${d.entries.length} 件`]] as const)
          .map(([label, value], i) => [
            el.rect([20 + i * 58, 54], [54, 17], { stroke: 0, fill: '#f2f2f2', radius: 1.5 }),
            el.text([24 + i * 58, 57.5], label, { size: 8, color: '#666666' }),
            el.text([24 + i * 58, 62.5], value, { size: 13, weight: 'bold' }),
          ]),

        // 条件で出し分ける要素は && で書く（false は置かれない）
        c.blocked.length > 0 && el.text([20, 76], `※ 停止中の作業が ${c.blocked.length} 件あります`, { size: 9, color: '#c8281e' }),

        el.table([20, 84], 170, d.entries, [
          { header: '日付', value: (e) => fmt.date(e.date), width: 34 },
          { header: '作業内容', value: (e) => e.task },
          { header: '時間', value: (e) => e.hours.toFixed(1), width: 18, align: 'right' },
          { header: '状態', value: (e) => STATUS[e.status], width: 22, align: 'center' },
        ], { id: 'entries', flow: true }),

        d.summary && [
          el.text([20, 8], '所感・次の予定', { id: 'summary_label', below: 'entries', size: 9, weight: 'bold' }),
          el.text([20, 2], d.summary, { below: 'summary_label', width: 170 }),
        ],

        el.text([105, 285], `${page} / ${pages}`, { align: 'center', size: 8, color: '#666666', every_page: true, multipage_only: true }),
      ],
    };
  },
});

const tasks = ['検索の絞り込みを追加', '請求画面の不具合修正', '定例ミーティング', 'ライブラリ更新と動作確認', 'CSV 書き出しの設計', '外部 API の応答待ち'];

/** 見本のデータ。workReport.data(...) を通すと、書いている最中から型が効く */
export const sampleData = workReport.data({
  number: 'WR-2026-12',
  period: { from: '2026-12-01', to: '2026-12-26' },
  client: '株式会社サンプル商事',
  author: { company: '見本テック合同会社', person: '見本 花子', stamp: '../assets/stamp.svg' },
  entries: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-12-${String(1 + Math.floor(i * 1.9)).padStart(2, '0')}`,
    task: tasks[i % tasks.length],
    hours: [2, 3.5, 1, 4, 2.5, 0.5][i % 6],
    status: i % 6 === 5 ? 'blocked' as const : i === 12 ? 'doing' as const : 'done' as const,
  })),
  summary: '検索まわりの改修は予定どおり完了しました。外部 API の応答が止まっている件は、先方の回答を待って1月第2週に再開します。',
});

// このファイルを直接実行したときだけ、見本のデータで PDF と PNG を出す
if (import.meta.main) {
  const r = await render(workReport, sampleData, { baseDir: import.meta.dirname });

  for (const i of r.issues) console.log(`${i.level}: ${i.path}: ${i.message}`);
  if (!r.ok) process.exit(1);
  const out = new URL('../out/', import.meta.url);
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL('work-report.pdf', out), r.pdf!);
  r.pngs().forEach((png, i) => writeFileSync(new URL(`work-report-${i + 1}.png`, out), png));
  console.log(`✓ ${new URL('work-report.pdf', out).pathname}（${r.pages} ページ）`);
}
