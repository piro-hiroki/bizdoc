import { z } from 'zod';
import type { Kind } from '../types.ts';
import { invoice, estimate, delivery } from './invoice.ts';
import { receipt } from './receipt.ts';

/**
 * 型を作らずに組む汎用の書類。項目は自由で、配置はデータの layout: か --layout で渡す。
 * 計算も検査もしない。「データ + 配置 = PDF」だけを使いたいとき用。
 */
export const custom: Kind = {
  name: 'custom',
  title: '自由な書類',
  schema: z.looseObject({ type: z.literal('custom').optional() }),
};

export const builtinKinds: Kind[] = [invoice, estimate, delivery, receipt, custom];
