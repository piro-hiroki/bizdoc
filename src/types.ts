import type { z } from 'zod';

export type Issue = {
  level: 'error' | 'warning';
  /** データ内の場所（例: issuer.registration_number） */
  path: string;
  message: string;
  /** どう直すか */
  hint?: string;
};

export type Kind = {
  /** データの type: に書く名前 */
  name: string;
  /** 人が読む名前（例: 請求書） */
  title: string;
  schema: z.ZodType;
  /**
   * 標準の配置。組み込みの配置の名前（standard など）、配置ファイルの URL（Node のみ）、
   * またはデータから配置を作る関数（defineDoc）。無ければデータ側で指定する
   */
  layout?: string | URL | ((data: any, computed: any) => unknown);
  /** 自動計算。返した値はテンプレートから {{...}} で読める */
  compute?: (data: any) => Record<string, unknown>;
  /** 書類の決まりごとの検査 */
  lint?: (data: any, computed: any) => Issue[];
  /**
   * 結果と一緒に返す要点（合計金額や、計算の前提など）。
   * 紙面を読み取らなくても、人やエージェントが金額を報告・確認できるようにする
   */
  report?: (data: any, computed: any) => Record<string, unknown>;
};

/** 利用者が足す型は `export default ({ z }) => ({ ... })` の形で書く */
export type KindFactory = (api: typeof import('./define.ts')) => Kind;
