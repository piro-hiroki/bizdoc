// 利用者が足す型の見本: 修了証。
// 型は「項目の定義・標準の配置・計算・検査」を1ファイルにまとめたもの。
// chohyo 本体を import しなくて済むよう、zod は引数で受け取る。
export default ({ z }) => ({
  name: 'certificate',
  title: '修了証',
  schema: z.strictObject({
    type: z.literal('certificate'),
    number: z.string().describe('証書番号'),
    issued: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().describe('受け取る人の名前'),
    course: z.string().describe('講座名'),
    hours: z.number().optional().describe('受講時間'),
    issuer: z.strictObject({
      name: z.string(),
      representative: z.string().optional().describe('代表者の肩書きと名前'),
      stamp: z.string().optional(),
    }),
  }),
  layout: new URL('./certificate.layout.yaml', import.meta.url),
  compute: (d) => ({
    body: `あなたは「${d.course}」の全課程${d.hours ? `（${d.hours}時間）` : ''}を修了したことを証します。`,
  }),
  lint: (d) =>
    d.name.length > 20
      ? [{ level: 'warning', path: 'name', message: '名前が長く、1行に収まらない可能性があります', hint: 'preview で確かめる' }]
      : [],
});
