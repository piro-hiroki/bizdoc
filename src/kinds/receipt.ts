import { z } from 'zod';
import type { Kind } from '../types.ts';
import { commerceShape, computeCommerce, lintCommerce } from './commerce.ts';

const schema = z.strictObject({
  type: z.literal('receipt'),
  ...commerceShape,
  proviso: z.string().optional().describe('但し書き（例: アプリ改修費として）。省くと件名から作る'),
});

const receipt: Kind = {
  name: 'receipt',
  title: '領収書',
  schema,
  layout: new URL('../layouts/receipt.yaml', import.meta.url),
  compute: (d) => ({
    title: '領収書',
    ...computeCommerce(d),
    proviso_text: d.proviso ?? (d.subject ? `${d.subject}として` : 'お品代として'),
  }),
  lint: (d) => {
    const issues = lintCommerce(d);
    if (!d.proviso && !d.subject) {
      issues.push({ level: 'warning', path: 'proviso', message: '但し書きが「お品代として」になります', hint: 'proviso: に何の代金かを書く' });
    }
    return issues;
  },
};
export default receipt;
