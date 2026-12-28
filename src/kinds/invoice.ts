import { z } from 'zod';
import type { Kind } from '../types.ts';
import { commerceShape, computeCommerce, lintCommerce } from './commerce.ts';

const schema = z.strictObject({
  type: z.literal('invoice'),
  ...commerceShape,
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('支払期限'),
  bank: z.string().optional().describe('振込先。複数行で書ける'),
});

const invoice: Kind = {
  name: 'invoice',
  title: '請求書',
  schema,
  layout: new URL('./invoice.layout.yaml', import.meta.url),
  compute: (d) => ({ title: '請求書', ...computeCommerce(d) }),
  lint: (d) => {
    const issues = lintCommerce(d);
    if (d.due && d.due < d.issued) {
      issues.push({ level: 'error', path: 'due', message: '支払期限が発行日より前です', hint: 'due を issued 以降の日付にする' });
    }
    if (!d.bank) {
      issues.push({ level: 'warning', path: 'bank', message: '振込先がありません', hint: 'bank: に銀行名・支店・口座種別・番号・名義を書く' });
    }
    return issues;
  },
};
export default invoice;
