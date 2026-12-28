# chohyo（帳票）

請求書・領収書などの定型の書類を、テキスト（YAML）から PDF にする CLI。試作段階。

- **中身と配置を分ける。** 中身は `data.yaml`、配置は `layout.yaml`（mm 単位の座標）
- **ロゴ・印影を座標で置ける。** 書いた順に重なるので、社名の上に角印を重ねられる
- **金額は計算する。** 合計と消費税は書かない。税率ごとに合計してから1回だけ端数処理する
- **出す前に検査する。** 登録番号の形式、項目名の打ち間違い、用紙からのはみ出し
- **書類の種類は「型」として足せる。** 請求書・領収書は組み込み。自分の型は1ファイルで書ける
- **AI エージェントが使える。** JSON Schema・JSON の検査結果・PNG のプレビュー

組版は [Typst](https://typst.app/) を組み込んでいる（別途インストール不要）。

## 動かす

Node.js 23.6 以上（TypeScript をそのまま実行する）。依存は lockfile どおりに入れる。

```sh
node src/cli.ts build examples/invoice.yaml               # out/invoice.pdf
node src/cli.ts preview examples/invoice.yaml --grid      # 方眼つきの PNG
node src/cli.ts build examples/invoice.yaml --as receipt  # 同じデータから領収書
node src/cli.ts lint examples/bad-invoice.yaml            # 検査だけ
node src/cli.ts schema invoice                            # データの JSON Schema
node --test test/*.test.ts                                # テスト
```

## 配置ファイル

単位は mm、原点は用紙の左上。要素は `text` / `image` / `line` / `rect` / `table`。

```yaml
page: A4
elements:
  - { type: text,  at: [105, 16], align: center, size: 20, weight: bold, value: "{{title}}" }
  - { type: text,  at: [125, 59], size: 11, weight: bold, value: "{{issuer.name}}" }
  - { type: image, at: [157, 50], width: 20, src: "{{issuer.stamp}}" }   # 社名に重ねる
  - { type: table, id: items, at: [20, 96], width: 170, source: lines, columns: [...] }
  - { type: text,  below: items, at: [20, 4], value: "※は軽減税率対象" }  # 表の下端から 4mm 下
```

- `{{path}}` でデータを差し込む。`{{total | yen}}` `{{amount | num}}` `{{issued | date}}`
- `below: <id>` を付けると、y はその要素の下端からの距離になる（行数で伸びる表の下に置くため）
- `when: <項目>` を付けると、その項目が空のとき置かない
- 配置を変えるには、標準の配置（`src/layouts/*.yaml`）を写して `--layout` で渡すか、データに `layout: ./my.yaml` と書く
- 全項目は `node src/cli.ts schema layout`

## 組み込みの型と配置

| 型 | 書類 | 配置 | 見た目 |
|---|---|---|---|
| `invoice` | 請求書 | `standard` | 塗りの見出し・横線だけの表（既定） |
| `estimate` | 見積書 | `classic` | 明朝体・罫線の表・枠つきの金額欄 |
| `delivery` | 納品書 | `accent` | 上に紺の色帯・同じ色の表見出し |
| `receipt` | 領収書（A5 横） | `minimal` | 塗りなし・細い線・発行者は下端 |

請求書・見積書・納品書はどの配置でも組める（`--layout classic`、またはデータに `layout: classic`）。

```sh
node src/cli.ts build examples/estimate.yaml --layout accent
node scripts/gallery.ts        # 見本をすべて組んで examples/out/gallery.png に並べる
```

## 型を足す

`kinds/` に1ファイル置く。見本は [examples/kinds/certificate.ts](examples/kinds/certificate.ts)（修了証）。

```ts
export default ({ z }) => ({
  name: 'certificate',
  title: '修了証',
  schema: z.strictObject({ type: z.literal('certificate'), name: z.string(), /* ... */ }),
  layout: new URL('./certificate.layout.yaml', import.meta.url),
  compute: (d) => ({ /* テンプレートから読める計算結果 */ }),
  lint: (d) => [ /* { level, path, message, hint } */ ],
});
```

```sh
cd examples && node ../src/cli.ts build certificate.yaml
```

## AI エージェントから使う

手順は [skills/chohyo/SKILL.md](skills/chohyo/SKILL.md)。`--json` を付けると、検査結果と、
各要素が実際に占めた位置・大きさ（mm）が返る。

## まだ無いもの

- 複数ページ（明細が1ページを超える表）
- macOS 以外での PNG プレビュー（いまは Quick Look を使っている）
- 見積書・納品書の型、源泉徴収、発行者情報の共通ファイル
- npm への公開、ライセンスの決定

## 注意

検査（lint）は書類の体裁を機械的に見るだけで、税務上の正しさを保証しない。
記載要件は国税庁の資料で確かめること。見本の会社名・登録番号はすべて架空。
