// 請求書・領収書・見積書などが共有する「取引の書類」の項目と計算。
import { L, D } from '../i18n.ts';
import { z } from 'zod';
import type { Issue } from '../types.ts';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const commerceShape = {
  number: z.string().describe(D('書類番号', 'Document number')),
  issued: date.describe(D('発行日', 'Issue date')),
  delivered: date.optional().describe(D('取引年月日（納品・役務提供の日）', 'Transaction date (when the goods were delivered or the service was provided)')),
  subject: z.string().optional().describe(D('件名', 'Subject')),
  to: z.strictObject({
    name: z.string(),
    honorific: z.string().default('御中').describe(D('御中 / 様', 'Honorific after the name: 御中 (organisations) or 様 (people)')),
  }),
  issuer: z.strictObject({
    name: z.string(),
    registration_number: z.string().optional().describe(D('適格請求書発行事業者の登録番号（T + 数字13桁）', 'Qualified-invoice issuer registration number (T followed by 13 digits)')),
    postal: z.string().optional(),
    address: z.string().optional(),
    tel: z.string().optional(),
    email: z.string().optional(),
    logo: z.string().optional().describe(D('ロゴ画像のパス（このファイルからの相対）', 'Path to the logo image, relative to this file')),
    stamp: z.string().optional().describe(D('印影画像のパス（透過 PNG か SVG）', 'Path to the seal image (transparent PNG or SVG)')),
  }),
  items: z.array(z.strictObject({
    name: z.string().describe(D('品目名', 'Item name')),
    date: date.optional().describe(D('この明細の取引日（明細ごとに違うとき）', 'Transaction date of this line, when lines differ')),
    qty: z.number().default(1).describe(D('数量（既定 1）', 'Quantity (default 1)')),
    unit: z.string().optional().describe(D('式 / 時間 / 個 など', 'Unit label, e.g. 式 (lot), 時間 (hours), 個 (pieces)')),
    unit_price: z.number().int().describe(D('単価。円の整数。tax_mode が inclusive でなければ税抜', 'Unit price in whole yen. Tax-exclusive unless tax_mode is inclusive')),
    tax: z.union([z.literal(10), z.literal(8), z.literal(0)], { error: () => L('税率は 10 / 8 / 0 のどれかにする（8 は軽減税率）', 'The tax rate must be 10, 8 or 0 (8 is the reduced rate)') }).default(10).describe(D('税率 %。8 は軽減税率', 'Tax rate in %. 8 is the reduced rate')),
  })).min(1),
  tax_mode: z.enum(['exclusive', 'inclusive']).default('exclusive').describe(D('単価が税抜（exclusive・既定）か税込（inclusive）か。言われていなければ本人に確かめる', 'Whether unit prices exclude tax (exclusive, the default) or include it (inclusive). Ask the person if it was not stated')),
  rounding: z.enum(['floor', 'round', 'ceil']).default('floor').describe(D('消費税の端数処理（既定は切り捨て）。税率ごとに1回だけ行う', 'How consumption tax is rounded (default floor). Applied once per tax rate')),
  notes: z.string().optional().describe(D('備考。複数行で書ける', 'Notes. May span several lines')),
};

const commerce = z.strictObject(commerceShape);
export type Commerce = z.infer<typeof commerce>;

const ROUND = { floor: Math.floor, round: Math.round, ceil: Math.ceil };

/** 明細の金額と、税率ごとの合計・消費税を出す。端数処理は税率ごとに1回だけ。 */
export function computeCommerce(d: Commerce) {
  const lines = d.items.map((it) => ({
    ...it,
    amount: Math.round(it.qty * it.unit_price),
    qty_label: `${it.qty.toLocaleString('ja-JP')}${it.unit ?? ''}`,
    tax_label: it.tax === 8 ? '8%※' : `${it.tax}%`,
    date_label: it.date ? `${Number(it.date.slice(5, 7))}/${Number(it.date.slice(8, 10))}` : '',
  }));
  const round = ROUND[d.rounding];
  const taxes = [10, 8, 0]
    .map((rate) => {
      const sum = lines.filter((l) => l.tax === rate).reduce((a, l) => a + l.amount, 0);
      const tax = d.tax_mode === 'exclusive' ? round((sum * rate) / 100) : round((sum * rate) / (100 + rate));
      const base = d.tax_mode === 'exclusive' ? sum : sum - tax;
      return { rate, label: rate === 8 ? '8%対象（軽減税率）' : `${rate}%対象`, base, taxable: base, tax, used: lines.some((l) => l.tax === rate) };
    })
    .filter((t) => t.used);
  const subtotal = taxes.reduce((a, t) => a + t.base, 0);
  const tax_total = taxes.reduce((a, t) => a + t.tax, 0);
  const total = subtotal + tax_total;
  return {
    lines,
    taxes,
    subtotal,
    tax_total,
    total,
    has_reduced: lines.some((l) => l.tax === 8),
    has_item_dates: lines.some((l) => l.date),
    summary: [
      { label: '小計（税抜）', amount: subtotal },
      { label: '消費税', amount: tax_total },
      { label: '合計', amount: total },
    ],
  };
}

/** 金額の要点と計算の前提。紙面を読み取らなくても、合計を報告・確認できるようにする */
export function reportCommerce(d: Commerce, c: ReturnType<typeof computeCommerce>) {
  return {
    currency: 'JPY',
    unit_prices: d.tax_mode === 'exclusive' ? 'tax-exclusive' : 'tax-inclusive',
    tax_rounding: d.rounding,
    subtotal: c.subtotal,
    tax_total: c.tax_total,
    total: c.total,
    taxes: c.taxes.map((t) => ({ rate: t.rate, taxable: t.base, tax: t.tax })),
  };
}

/** asInvoice: 適格請求書として渡す書類か（見積書は false） */
export function lintCommerce(d: Commerce, asInvoice = true): Issue[] {
  const issues: Issue[] = [];
  const reg = d.issuer.registration_number;
  if (!reg && asInvoice) {
    issues.push({
      level: 'warning',
      path: 'issuer.registration_number',
      message: L('登録番号がありません。適格請求書（インボイス）として渡す書類には発行者の登録番号が要ります', 'No registration number. A document issued as a qualified invoice needs the issuer\'s registration number'),
      hint: L('issuer.registration_number に T + 数字13桁 を書く。免税事業者なら無視してよい', 'Set issuer.registration_number to T followed by 13 digits. Ignore this if the issuer is a tax-exempt business'),
    });
  } else if (reg && !/^T\d{13}$/.test(reg)) {
    issues.push({
      level: 'error',
      path: 'issuer.registration_number',
      message: L(`登録番号の形式が違います: ${reg}`, `Malformed registration number: ${reg}`),
      hint: L('半角の T に続けて数字13桁（ハイフン無し）', 'An ASCII T followed by 13 digits, no hyphens'),
    });
  }
  if (asInvoice && !d.delivered && !d.items.some((i) => i.date)) {
    issues.push({
      level: 'warning',
      path: 'delivered',
      message: L('取引年月日がありません（発行日とは別の項目です）', 'No transaction date (this is separate from the issue date)'),
      hint: L('delivered: YYYY-MM-DD か、明細ごとの date を書く', 'Add delivered: YYYY-MM-DD, or a date on each item'),
    });
  }
  d.items.forEach((it, i) => {
    if (it.unit_price < 0 && !/値引|割引|返金|相殺|discount|refund|credit/i.test(it.name)) {
      issues.push({
        level: 'warning',
        path: `items.${i}.unit_price`,
        message: L(`単価がマイナスです: ${it.name}`, `Negative unit price: ${it.name}`),
        hint: L('値引きなら品目名に「値引き」と書く', 'If it is a discount, say so in the item name (値引き / discount)'),
      });
    }
  });
  return issues;
}

/** 件名・期限などの「ラベル: 値」の行。値が空の行は出さない */
export const metaRows = (rows: [string, string | undefined][]) =>
  rows.filter(([, v]) => v).map(([label, value]) => ({ label, value }));
