import { L, D } from '../i18n.ts';
import { z } from 'zod';
import type { Kind } from '../types.ts';
import { commerceShape, computeCommerce, lintCommerce, metaRows, reportCommerce } from './commerce.ts';
import { formatDate } from '../template.ts';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const standard = 'standard';

export const invoice: Kind = {
  name: 'invoice',
  title: D('請求書', 'Invoice'),
  schema: z.strictObject({
    type: z.literal('invoice'),
    ...commerceShape,
    due: date.optional().describe(D('支払期限', 'Payment due date')),
    bank: z.string().optional().describe(D('振込先。複数行で書ける', 'Bank details. May span several lines')),
  }),
  layout: standard,
  compute: (d) => ({
    title: '請求書',
    greeting: '下記の通りご請求申し上げます。',
    amount_label: 'ご請求金額（税込）',
    // 取引年月日は適格請求書の記載事項なので、書いてあれば必ず紙面に出す
    meta: metaRows([['件名', d.subject], ['取引日', d.delivered && formatDate(d.delivered)], ['お支払期限', d.due && formatDate(d.due)]]),
    ...computeCommerce(d),
  }),
  report: reportCommerce,
  lint: (d) => {
    const issues = lintCommerce(d);
    if (d.due && d.due < d.issued) {
      issues.push({ level: 'error', path: 'due', message: L('支払期限が発行日より前です', 'The due date is before the issue date'), hint: L('due を issued 以降の日付にする', 'Set due to a date on or after issued') });
    }
    if (!d.bank) {
      issues.push({ level: 'warning', path: 'bank', message: L('振込先がありません', 'No bank details'), hint: L('bank: に銀行名・支店・口座種別・番号・名義を書く', 'Add bank: with the bank, branch, account type, number and holder') });
    }
    return issues;
  },
};

export const estimate: Kind = {
  name: 'estimate',
  title: D('見積書', 'Estimate'),
  schema: z.strictObject({
    type: z.literal('estimate'),
    ...commerceShape,
    valid_until: date.optional().describe(D('見積の有効期限', 'Date the estimate is valid until')),
    lead_time: z.string().optional().describe(D('納期（例: ご発注から3週間）', 'Lead time (e.g. three weeks from the order)')),
  }),
  layout: standard,
  compute: (d) => ({
    title: '御見積書',
    greeting: '下記の通りお見積り申し上げます。',
    amount_label: 'お見積金額（税込）',
    meta: metaRows([['件名', d.subject], ['有効期限', d.valid_until && formatDate(d.valid_until)], ['納期', d.lead_time]]),
    ...computeCommerce(d),
  }),
  report: reportCommerce,
  lint: (d) => {
    const issues = lintCommerce(d, false);
    if (d.valid_until && d.valid_until < d.issued) {
      issues.push({ level: 'error', path: 'valid_until', message: L('有効期限が発行日より前です', 'The validity date is before the issue date'), hint: L('valid_until を issued 以降の日付にする', 'Set valid_until to a date on or after issued') });
    }
    if (!d.valid_until) {
      issues.push({ level: 'warning', path: 'valid_until', message: L('有効期限がありません', 'No validity date'), hint: L('valid_until: YYYY-MM-DD を書く', 'Add valid_until: YYYY-MM-DD') });
    }
    return issues;
  },
};

export const delivery: Kind = {
  name: 'delivery',
  title: D('納品書', 'Delivery note'),
  schema: z.strictObject({ type: z.literal('delivery'), ...commerceShape }),
  layout: standard,
  compute: (d) => ({
    title: '納品書',
    greeting: '下記の通り納品いたします。',
    amount_label: '合計金額（税込）',
    meta: metaRows([['件名', d.subject], ['納品日', d.delivered && formatDate(d.delivered)]]),
    ...computeCommerce(d),
  }),
  report: reportCommerce,
  lint: (d) => lintCommerce(d),
};
