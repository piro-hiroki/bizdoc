import { L, D } from '../i18n.ts';
import { z } from 'zod';
import type { Kind } from '../types.ts';
import { commerceShape, computeCommerce, lintCommerce, reportCommerce, metaRows } from './commerce.ts';
import { formatDate } from '../template.ts';

const schema = z.strictObject({
  type: z.literal('receipt'),
  ...commerceShape,
  proviso: z.string().optional().describe(D('但し書き（例: アプリ改修費として）。省くと件名から作る', 'Proviso: what the payment was for. Derived from the subject when omitted')),
});

export const receipt: Kind = {
  name: 'receipt',
  title: D('領収書', 'Receipt'),
  schema,
  layout: 'receipt',
  compute: (d) => ({
    title: '領収書',
    ...computeCommerce(d),
    proviso_text: d.proviso ?? (d.subject ? `${d.subject}として` : 'お品代として'),
    // 請求書と共通の配置（standard など）でも組めるようにする。明細つきの領収書になる
    greeting: '下記の金額を正に領収いたしました。',
    amount_label: '領収金額（税込）',
    meta: metaRows([['但し', d.proviso ?? (d.subject ? `${d.subject}として` : 'お品代として')], ['取引日', d.delivered && formatDate(d.delivered)]]),
  }),
  report: reportCommerce,
  lint: (d) => {
    const issues = lintCommerce(d);
    if (!d.proviso && !d.subject) {
      issues.push({ level: 'warning', path: 'proviso', message: L('但し書きが「お品代として」になります', 'The proviso falls back to the generic 「お品代として」'), hint: L('proviso: に何の代金かを書く', 'Set proviso: to what the payment was for') });
    }
    return issues;
  },
};
