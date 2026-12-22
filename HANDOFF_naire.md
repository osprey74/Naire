# HANDOFF — Naire

ファイル・フォルダ一括リネームツール。Flexible Renamer（最終更新 2011 年）の後継として自作。

- **リポジトリ名**: `naire`
- **productName**: `Naire`
- **bundle identifier**: `com.polarissolutions.naire`（`tauri.conf.json` で設定）

---

## 概要

Windows / macOS 対応の一括リネームツール。
正規表現・ワイルドカード・定型・簡易マクロに対応し、
日本語ファイル名操作（全半角・仮名変換・濁音除去）を完全サポートする。

**スコープ内**
- 正規表現・ワイルドカード・定型・簡易マクロによるリネーム
- 日本語ファイル名操作（全半角・仮名変換・濁音/半濁音除去）の完全サポート
- サブフォルダ再帰処理・リアルタイムプレビュー・複数段 UNDO（最大 20 処理）
- マクロの JSON インポート／エクスポート（Claude 連携用途を含む）
- 表示フィルタ（グロブパターンで一覧表示を絞り込み・履歴とプリセット内蔵）
- **フォルダ集約**（共通プレフィックスから新規親フォルダを作成し、選択フォルダを移動 + 内部を連番リネーム。同一親直下に限定・異ボリューム移動なし）

**スコープ外（実装しない）**
- タグリネーム（ID3 / EXIF）
- ファイル属性・タイムスタンプ変更
- 連番オブジェクト生成
- REDO
- ネットワークドライブのブラウズ
- スクリプト機能（FR の VBScript/JScript 拡張、Excel COM 連携等） — Windows 限定技術かつ非推奨。マクロ機能で代替可能
- 汎用フォルダ振り分け（任意ルールで別フォルダへ移動）— ただし「**フォルダ集約**」機能のみ唯一の例外（複数フォルダを共通プレフィックスでまとめる用途に限定）
- `*` ランダム数字変数 — 再現性なし

---

## 技術スタック

| 層 | 技術 |
|---|---|
| フレームワーク | Tauri v2 |
| フロントエンド | React 19 + TypeScript + Vite |
| スタイリング | CSS Modules |
| バックエンド | Rust（stable） |
| 正規表現 | `regex` クレート |
| サブフォルダ再帰 | `walkdir` クレート |
| 日付処理 | `chrono` クレート |
| Unicode 正規化 | `unicode-normalization` クレート |
| 設定永続化 | `tauri-plugin-store` |
| ファイルダイアログ | `tauri-plugin-dialog` |
| シリアライズ | `serde` + `serde_json` |
| D&D（マクロ） | `dnd-kit`（フロントエンド） |

---

## UI レイアウト

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  [● ファイル] [○ フォルダ]  フィルタ:[*▼]  ☑ サブフォルダ再帰 深さ[0] [歯車]    │  ← ツールバー
├────────────┬──────────────────────┬──────────────────────────────────────────┤
│            │ [定型][高度な][マクロ]                                          │
│  フォルダ   ├──────────────────────┼──────────────────────────────────────────┤
│  ツリー    │                      │ 現在の名前    新しい名前    フォルダ      │
│  （前回の  │  設定パネル          │ ────────────────────────────────────── │
│  パスを    │  （モード別 UI）      │ file_a.jpg  → img_001.jpg               │
│  記憶）    │                      │ file_b.jpg  → img_002.jpg   sub1         │
│            ├──────────────────────┤ file_c.jpg  → img_003.jpg   sub1/inner   │
│            │ 連番: ☑フォルダごとリセット [▶進数] │                           │
│            │ 開始[0] ステップ[1]   │                                          │
├────────────┴──────────────────────┴──────────────────────────────────────────┤
│   [リネーム実行]     [元に戻す Ctrl+Z]     [クリア]                          │
└──────────────────────────────────────────────────────────────────────────────┘
```

連番設定パネルは中央ペイン下部に**常時表示**（`定型` / `高度な` / `マクロ` のどのタブでも見える）。advanced 全モードで使われる `?` `??` `???` `????` 変数のカウンタ動作を制御する。

プレビューパネルは 3 カラム固定: **現在の名前 / 新しい名前 / フォルダ**。フォルダ列は選択ルートからの相対パス（ルート直下なら空欄）。

---

## 型定義（TypeScript）

### `src/types/rename.ts`

```typescript
// ── ターゲット ──────────────────────────────────────────────────
export type TargetType = "file" | "folder";

// ── リネームステップ（Union）───────────────────────────────────
export type RenameStep =
  | { kind: "builtin";       op: BuiltinOp }
  | { kind: "wildcard";     search: string; replace: string }
  | { kind: "regex";        search: string; replace: string }
  | { kind: "char_convert"; from: string;   to: string };

// ── 定型操作 ────────────────────────────────────────────
export type BuiltinOp =
  // 連番・文字列の追加
  | { type: "add_seq_str";         prefix: string; suffix: string; digits: number; start: number; step: number }
  | { type: "add_datetime";        format: string; position: "prefix" | "suffix" }
  | { type: "add_folder_name";     position: "prefix" | "suffix" }
  | { type: "add_folder_seq";      digits: number; start: number; step: number }
  | { type: "truncate_from_start"; n: number }
  | { type: "truncate_from_end";   n: number }
  // 数字・文字列の削除
  | { type: "delete_chars";    from: "start" | "end"; offset: number; count: number }
  | { type: "delete_before";   from: "start" | "end"; n: number }
  | { type: "delete_pattern";  pattern: DeletePattern }
  | { type: "make_83" }
  // 文字種の変換
  | { type: "case_convert";       conversion: CaseConversion;  skip_ext: boolean }
  | { type: "kana_convert";       conversion: KanaConversion;  skip_ext: boolean }
  | { type: "width_convert";      conversion: WidthConversion; skip_ext: boolean }
  | { type: "clear_diacritics";   skip_ext: boolean }
  | { type: "remove_voiced_mark"; skip_ext: boolean }   // 濁音・半濁音除去（NEW）
  // 文字列の置換
  | { type: "string_replace"; search: string; replace: string }
  // 数値の整理
  | { type: "number_pad";    from: "start" | "end"; n: number; digits: number }
  | { type: "number_adjust"; from: "start" | "end"; n: number; delta: number }
  // 拡張子の変換
  | { type: "ext_convert";  conversion: ExtConversion }
  | { type: "ext_delete" }
  | { type: "ext_add";      ext: string }
  | { type: "ext_replace";  ext: string };

export type DeletePattern =
  | "copy_num"          // "コピー (数字)"〜"
  | "copy_num_vista"    // "ーコピー (数字)" (Vista)
  | "shortcut"          // "^へのショートカット"
  | "shortcut_vista"    // "ーショートカット" (Vista)
  | "bracket_content"   // 括弧とその中身（全種）
  | "num_kagi_or_round" // 【数字】または（数字）
  | "num_kagi"          // 【数字】
  | "num_round"         // （数字）
  | "num_lenticular";   // 〔数字〕

export type CaseConversion  = "capitalize" | "upper" | "lower";
export type KanaConversion  = "hira_to_kata" | "kata_to_hira"
                            | "hankaku_kata_to_zenkaku" | "zenkaku_kata_to_hankaku";
export type WidthConversion = "to_zenkaku" | "to_hankaku";
export type ExtConversion   = "upper" | "lower";

// ── マクロ ───────────────────────────────────────────────────
export interface Macro {
  id:         string;
  name:       string;
  steps:      RenameStep[];
  created_at: string;  // ISO 8601
  updated_at: string;
}

// ── UNDO ─────────────────────────────────────────────────────
// 1件 = 1回の execute_rename 呼び出し。複数ファイルをまとめて逆適用する。
export interface RenameOp {
  old_path: string;
  new_path: string;
}
export interface RenameRecord {
  id:        string;
  timestamp: string;
  ops:       RenameOp[];  // そのバッチで変更した全ファイルのペア
}
// スタック上限: 20件（処理単位）。1件の中に何千ファイルが含まれていても1件扱い。

// ── プレビュー行 ─────────────────────────────────────────────
// 表示カラムは「現在の名前」「新しい名前」「フォルダ」の 3 つ。
// folder は選択ルートからの相対パス（再帰時に階層を識別するため）。ルート直下なら "" 。
export interface PreviewItem {
  original:   string;   // 現在の名前
  renamed:    string;   // 新しい名前
  folder:     string;   // 選択ルートからの相対パス（"subdir1/subdir2" など）
  path:       string;   // ディスク上のフルパス（実行時に必要）
  is_changed: boolean;
}

// ── マクロステップ処理用アイテム ─────────────────────────────
// 1 ステップずつ進めるため、original_name（マクロ開始時点）と current_name（直前ステップ適用後）を分離保持する。
export interface StepItem {
  path:          string;   // ディスク上のフルパス
  original_name: string;   // マクロ開始時のファイル名（\orig で参照される値）
  current_name:  string;   // 直前ステップ適用後の名前
  folder:        string;   // 選択ルートからの相対パス
  size:          number;
  mtime:         string;   // ISO 8601
}

// マクロ実行の進行状態（クライアント保持）
export interface MacroExecState {
  macro_id:    string;
  step_index:  number;     // 0 = 未開始、N = N ステップ目まで適用済み
  items:       StepItem[]; // 各ファイルの現在の状態
}

// ── 連番カウンタ設定（グローバル）────────────────────────────
// advanced 全モード（regex/wildcard/char_convert）の ? ?? ??? ???? 変数に適用される。
// 定型ステップが個別に持つ start/step は、ここで設定したグローバル値より優先される。
export interface SequenceConfig {
  start:            number;                       // 開始値（0 以上）
  step:             number;                       // 増分（1 以上）
  reset_per_folder: boolean;                      // recursive=true 時、各フォルダ進入時にカウンタを start に戻す
  numbering:        "decimal" | "hex" | "alpha";  // 進数（10進 / 16進大文字 / 英大文字 Excel 列名スタイル）
}

// ── アプリ設定 ───────────────────────────────────────────────
export interface AppConfig {
  last_folder:    string;
  last_mode:      "builtin" | "advanced" | "macro";
  last_target:    TargetType;
  recursive:      boolean;    // サブフォルダ再帰の ON/OFF
  depth:          number;     // recursive=true 時のみ有効。0=無制限、N=N 階層まで
  filter:         string;     // 表示フィルタ。既定 "*"
  filter_history: string[];   // 直近フィルタ（最大 10 件）
  seq:            SequenceConfig;  // 連番カウンタのグローバル設定
  window:         { width: number; height: number; x?: number; y?: number };
  macros:         Macro[];
}
```

---

## コンポーネント構成

```
src/
├── App.tsx
├── components/
│   ├── Toolbar.tsx               # ターゲット切り替え・再帰チェックボックス・深さ入力・表示フィルタ入力
│   ├── FolderTree.tsx            # 左ペイン：フォルダツリー（前回パス記憶）
│   ├── ModePanel/
│   │   ├── ModePanel.tsx         # 中央ペイン：タブ切り替え
│   │   ├── builtin/
│   │   │   ├── BuiltinMenu.tsx    # カテゴリ折りたたみツリー
│   │   │   └── BuiltinParams.tsx  # 選択定型のパラメータフォーム（インライン）
│   │   ├── advanced/
│   │   │   ├── WildcardMode.tsx
│   │   │   ├── RegexMode.tsx
│   │   │   └── CharConvertMode.tsx
│   │   └── macro/
│   │       ├── MacroPanel.tsx    # マクロ実行画面（選択 + 進行 + 戻す/ステップ/すべて適用）
│   │       ├── MacroEditor.tsx   # 編集モーダル（ステップリスト dnd-kit で D&D 並べ替え）
│   │       └── MacroList.tsx     # 保存済みマクロ一覧（ドロップダウン用データソース）
│   ├── SequencePanel.tsx         # 中央ペイン下部：連番カウンタ設定（常時表示）
│   ├── SupportButton/
│   │   ├── SupportButton.tsx     # 検索/置換フィールド横の「サポート▶」ボタン + Popover
│   │   ├── support-items.ts      # モード×フィールド別の項目定義
│   │   └── insert-at-cursor.ts   # 入力欄のカーソル位置にテキスト挿入
│   ├── PreviewPanel.tsx          # 右ペイン：変更前後テーブル
│   └── ActionBar.tsx             # リネーム実行・UNDO・クリア
├── hooks/
│   ├── useRename.ts              # invoke("execute_rename") + UNDO スタック管理
│   ├── usePreview.ts             # invoke("preview_rename") → PreviewItem[]
│   └── useConfig.ts              # tauri-plugin-store で AppConfig 読み書き
└── types/
    └── rename.ts
```

---

## Tauri コマンド一覧

```rust
// src-tauri/src/commands.rs

// ── 定型・高度なリネーム用（一括適用） ─────────────────────

/// リネーム結果のプレビュー生成（ファイルは変更しない）
#[tauri::command]
pub async fn preview_rename(
    folder:           String,
    steps:            Vec<RenameStepDto>,    // 通常 1 ステップ。マクロは別系統で扱う
    target:           TargetType,
    recursive:        bool,
    depth:            u32,                   // recursive=true 時のみ有効。0=無制限、N=N 階層
    filter:           String,                // 表示フィルタ（"*" で全件）
    seq:              SequenceConfigDto,     // 連番カウンタ（advanced 全モードで使用）
    selected_indexes: Vec<usize>,            // 空 or 全件 → 全部対象、それ以外 → 該当インデックスのみ
) -> Result<Vec<PreviewItem>, String>

/// リネーム実行（UNDO 用レコードを返す）
#[tauri::command]
pub async fn execute_rename(
    folder:           String,
    steps:            Vec<RenameStepDto>,
    target:           TargetType,
    recursive:        bool,
    depth:            u32,
    filter:           String,
    seq:              SequenceConfigDto,
    selected_indexes: Vec<usize>,
) -> Result<RenameRecord, String>

// ── マクロ用（ステップ処理） ───────────────────────────────

/// マクロモードの初期化：選択フォルダ配下から StepItem 群を構築
#[tauri::command]
pub async fn init_macro_items(
    folder:    String,
    target:    TargetType,
    recursive: bool,
    depth:     u32,
    filter:    String,
) -> Result<Vec<StepItemDto>, String>

/// 1 ステップ適用してプレビューを更新（ディスクは変更しない）
/// 戻り値は各 item の新しい current_name
#[tauri::command]
pub async fn apply_macro_step(
    items:            Vec<StepItemDto>,
    step:             RenameStepDto,
    seq:              SequenceConfigDto,
    selected_indexes: Vec<usize>,
) -> Result<Vec<String>, String>

/// 残りステップをまとめて適用（[すべて適用]）。結果は apply_macro_step を
/// ステップ数だけ順に呼んだ場合と一致する。ステップごとの IPC 往復を避けるための一括版
#[tauri::command]
pub async fn apply_macro_steps(
    items:            Vec<StepItemDto>,
    steps:            Vec<RenameStepDto>,
    seq:              SequenceConfigDto,
    selected_indexes: Vec<usize>,
) -> Result<Vec<String>, String>

/// 確定したプレビュー結果をディスクに反映（マクロでも非マクロでも使う）
#[tauri::command]
pub async fn apply_rename_to_filesystem(
    items: Vec<RenameItemDto>,    // {path, new_name}
) -> Result<RenameRecord, String>

// ── 共通 ───────────────────────────────────────────────────

/// UNDO（RenameRecord の逆方向リネームをまとめて実行）
#[tauri::command]
pub async fn undo_rename(record: RenameRecord) -> Result<(), String>

/// フォルダ内エントリ一覧取得（filter で絞り込み済みのリストを返す）
#[tauri::command]
pub async fn list_entries(
    folder:    String,
    target:    TargetType,
    recursive: bool,
    depth:     u32,
    filter:    String,
) -> Result<Vec<String>, String>

/// マクロを JSON ファイルとしてエクスポート（保存ダイアログを開く）
/// 単一マクロ: Macro オブジェクト、複数: Macro[] を書き出す
#[tauri::command]
pub async fn export_macros(
    app:    tauri::AppHandle,
    macros: Vec<Macro>,        // 1件でも Vec で統一
) -> Result<(), String>

/// JSON ファイルからマクロをインポート（開くダイアログを開く）
/// 単一オブジェクト・配列どちらも受け付け、検証後に返す
#[tauri::command]
pub async fn import_macros(
    app: tauri::AppHandle,
) -> Result<Vec<Macro>, String>

// ── フォルダ集約（Phase 14） ─────────────────────────────────

/// 選択フォルダから共通プレフィックスとプレビュー情報を返す（FS は変更しない）
#[tauri::command]
pub async fn compute_group_preview(
    parent_folder:  String,
    selected_names: Vec<String>,
    rename:         Option<GroupRenameDto>,
) -> Result<GroupPreview, String>

/// 集約フォルダ作成 + 選択フォルダ移動 + 内部の連番リネームを実行する
#[tauri::command]
pub async fn execute_group(
    parent_folder:  String,
    selected_names: Vec<String>,
    group_name:     String,
    rename:         Option<GroupRenameDto>,
) -> Result<RenameRecord, String>
```

### Phase 14 関連 DTO

```rust
/// 集約後の連番リネーム指定（定型 #1 add_seq_str 相当）
#[derive(Serialize, Deserialize, Clone)]
pub struct GroupRenameDto {
    pub prefix: String,   // 既定 "" (空文字)
    pub suffix: String,   // 既定 "" (空文字)
    pub digits: u32,      // 既定 2
    pub start:  u64,      // 既定 1
    pub step:   u64,      // 既定 1
}

/// 集約プレビュー結果
#[derive(Serialize, Clone)]
pub struct GroupPreview {
    pub parent_folder:  String,
    pub common_prefix:  String,             // trim 後（半角/全角スペース）
    pub group_name:     String,             // = common_prefix（デフォルト値）
    pub conflict:       bool,               // parent/group_name が既存と衝突するか
    pub items:          Vec<GroupItemPreview>,  // フォルダ名昇順
    pub error:          Option<String>,     // 同一親違反など、ブロッキングエラー
}

#[derive(Serialize, Clone)]
pub struct GroupItemPreview {
    pub original_name: String,   // 移動前のフォルダ名
    pub renamed:       String,   // 連番リネーム後の名前（rename=None なら original_name と同値）
    pub final_path:    String,   // parent/group_name/renamed
}
```

---

## Rust モジュール構成

```
src-tauri/src/
├── main.rs
├── commands.rs           # Tauri コマンド定義
├── config.rs             # AppConfig 読み書き（tauri-plugin-store）
├── filter.rs             # 表示フィルタ（globset でセミコロン区切りパターン解析）
├── macro_io.rs           # マクロ JSON インポート／エクスポート
└── rename/
    ├── mod.rs            # エントリポイント・ステップ dispatch
    ├── builtin.rs         # 定型処理（全 46 種）
    ├── advanced.rs       # ワイルドカード・正規表現処理
    ├── convert.rs        # 文字変換（仮名・全半角・濁音除去）
    ├── macro_runner.rs   # マクロ：ステップを fold で順次適用
    ├── sequence.rs       # 連番フォーマッタ（10進/16進大文字/英大文字 Excel 列名）
    ├── variables.rs      # 置換変数展開（\f \e \t \Y\m\d \orig 等。日時はファイル mtime ベース）
    ├── undo.rs           # RenameRecord の逆適用（Rename / CreateDir op の逆適用）
    └── group.rs          # フォルダ集約（共通プレフィックス算出 + 集約 + 連番リネーム）
```

---

## 文字変換実装（Rust）

### `src-tauri/src/rename/convert.rs`

```rust
use unicode_normalization::UnicodeNormalization;

/// ひらがな → カタカナ（U+3041–U+3096 → U+30A1–U+30F6）
pub fn hiragana_to_katakana(s: &str) -> String {
    s.chars().map(|c| {
        if ('\u{3041}'..='\u{3096}').contains(&c) {
            char::from_u32(c as u32 + 0x60).unwrap_or(c)
        } else { c }
    }).collect()
}

/// カタカナ → ひらがな（U+30A1–U+30F6 → U+3041–U+3096）
pub fn katakana_to_hiragana(s: &str) -> String {
    s.chars().map(|c| {
        if ('\u{30A1}'..='\u{30F6}').contains(&c) {
            char::from_u32(c as u32 - 0x60).unwrap_or(c)
        } else { c }
    }).collect()
}

/// 全角英数記号 → 半角（U+FF01–U+FF5E → U+0021–U+007E）
pub fn zenkaku_to_hankaku_alnum(s: &str) -> String {
    s.chars().map(|c| {
        if ('\u{FF01}'..='\u{FF5E}').contains(&c) {
            char::from_u32(c as u32 - 0xFEE0).unwrap_or(c)
        } else { c }
    }).collect()
}

/// 濁音・半濁音除去（ひらがな・カタカナ共通）
///
/// 実装方針: NFD 正規化により合成済み仮名を「基底文字 + 結合文字」に分解し、
/// 結合濁点 U+3099 と 結合半濁点 U+309A を除去したあと NFC 再合成する。
///
/// 例: が(U+304C) --NFD--> か(U+304B) + ゛(U+3099) --strip--> か --NFC--> か
///     ぱ(U+3071) --NFD--> は(U+306F) + ゜(U+309A) --strip--> は --NFC--> は
///     ゔ(U+3094) --NFD--> う(U+3046) + ゛(U+3099) --strip--> う --NFC--> う
///     ガ(U+30AC) --NFD--> カ(U+30AB) + ゛(U+3099) --strip--> カ --NFC--> カ
pub fn remove_voiced_marks(s: &str) -> String {
    s.nfd()
        .filter(|&c| c != '\u{3099}' && c != '\u{309A}')
        .collect::<String>()
        .nfc()
        .collect()
}

/// ダイアクリティカルマーク除去（ラテン文字向け）
/// NFD → Mn（Non-spacing Mark）カテゴリを除去 → NFC
pub fn clear_diacritics(s: &str) -> String {
    s.nfd()
        .filter(|c| !unicode_normalization::char::is_combining_mark(*c))
        .collect::<String>()
        .nfc()
        .collect()
}

/// 拡張子を除いた部分にのみ変換を適用するラッパー
pub fn apply_skip_ext<F: Fn(&str) -> String>(filename: &str, f: F) -> String {
    match filename.rfind('.') {
        Some(dot) => format!("{}{}", f(&filename[..dot]), &filename[dot..]),
        None      => f(filename),
    }
}
```

---

## 高度なリネーム — 置換変数仕様

> **重要**: 日時系変数（`\Y \y \m \d \H \I \M \S \p \a \A \b \B`）は **対象ファイルの mtime（更新日時）** を参照する。「現在日時」ではない。Flexible Renamer の挙動と一致させるため、`std::fs::Metadata::modified()` で取得した値を `chrono::DateTime<Local>` に変換して展開する。

### ファイル関連

| 変数 | 意味 | Rust 実装 |
|------|------|-----------|
| `\0` | 現在のファイル名（拡張子含む） | そのまま |
| `\t` | ファイルタイトル（拡張子除く） | `Path::file_stem()` |
| `\e` | 現在の拡張子（ドット含む） | `Path::extension()` に `.` を付加 |
| `\f` | 所属フォルダ名 | `path.parent()?.file_name()` |
| `\F` | 親フォルダ名 | `path.parent()?.parent()?.file_name()` |
| `\;` | ファイルサイズ（桁区切りあり） | `Metadata::len()` を 3 桁区切りで整形 |
| `\:` | ファイルサイズ（桁区切りなし） | `Metadata::len()` をそのまま 10 進文字列化 |

### 連番

| 変数 | 意味 | Rust 実装 |
|------|------|-----------|
| `?` | 1桁連番 | カウンタ |
| `??` | 2桁連番 | カウンタ（`{:02}`） |
| `???` | 3桁連番 | カウンタ（`{:03}`） |
| `????` | 4桁連番 | カウンタ（`{:04}`） |

### 日時（**ファイルの mtime ベース**）

| 変数 | 意味 | Rust 実装 |
|------|------|-----------|
| `\Y` | 4桁西暦年 | `chrono` `%Y` |
| `\y` | 2桁西暦年（00-99） | `chrono` `%y` |
| `\m` | 月（01-12, 2桁） | `chrono` `%m` ※正規表現の `\d`（数字）と別物 |
| `\d` | 日（01-31, 2桁） | `chrono` `%d` |
| `\H` | 時（00-23, 24時間表記） | `chrono` `%H` |
| `\I` | 時（00-12, 12時間表記） | `chrono` `%I` |
| `\M` | 分（00-59） | `chrono` `%M` |
| `\S` | 秒（00-59） | `chrono` `%S` |
| `\p` | 午前 / 午後 | `chrono` `%p`（ロケール依存） |
| `\a` | 曜日の省略名 | `chrono` `%a`（ロケール依存：JA → 月、EN → Mon） |
| `\A` | 曜日の正式名 | `chrono` `%A`（ロケール依存：JA → 月曜日、EN → Monday） |
| `\b` | 月の省略名 | `chrono` `%b` |
| `\B` | 月の正式名 | `chrono` `%B` |

**修飾子**

| 表記 | 意味 |
|------|------|
| `\#X` | `X` の先行ゼロを削除（例: `\#m` = `5`、`\#d` = `9`）|

> `\a \A \b \B \p` のロケールは `chrono::format::Locale` で OS 環境変数（`LC_TIME` / Windows のロケール）から決定する。

### 正規表現キャプチャ・大文字小文字制御

| 変数 | 意味 | Rust 実装 |
|------|------|-----------|
| `\1`〜`\9` | キャプチャグループ | regex の `${1}`〜`${9}` |
| `\u` | 次の 1 文字を大文字 | 後処理で展開 |
| `\U` | `\E` まで大文字 | 後処理で展開 |
| `\l` | 次の 1 文字を小文字 | 後処理で展開 |
| `\L` | `\E` まで小文字 | 後処理で展開 |
| `\E` | `\U` `\L` の効果終了 | 後処理で展開 |

### マクロ専用

| 変数 | 意味 | Rust 実装 |
|------|------|-----------|
| `\orig` | **マクロ開始時点の元ファイル名** | `FileContext::original_full` |

> `\orig` はマクロのステップ内でのみ有効。非マクロモード（高度なリネーム単体）では展開されない。

### スコープ外（Flexible Renamer にあるが Naire では実装しない）

| 変数 | 意味 | 理由 |
|------|------|------|
| `*` | ランダム数字 | 再現性なし、用途が稀 |
| `..` `/` `\P` | フォルダ振り分け（パス操作） | Naire はリネームのみで移動・配置換えは行わない |
| 任意 strftime（`\j` 等） | `chrono::format::strftime` 互換 | 将来検討（`\#X` で日時用途は概ねカバー可能） |

**ワイルドカード → 正規表現 変換規則**

```
?  →  .      （任意の 1 文字）
*  →  .*     （任意の文字列）
.  →  \.     （ピリオドのエスケープ）
```

## 表示フィルタ仕様

ツールバーの「フィルタ」入力欄でファイル/フォルダ一覧の表示を絞り込む。リネームエンジンに渡される前段の絞り込みのため、フィルタを通過したエントリのみがプレビュー・実行対象になる。

### 構文

| 記法 | 意味 | 例 |
|------|------|-----|
| `*` | すべて表示（既定値） | `*` |
| `pattern` | グロブパターンに合致するもの | `*.jpg` |
| `pat1;pat2;pat3` | セミコロン区切りで OR | `*.jpg;*.png;*.gif` |
| `^(...)` | 否定（除外）| `^(*.tmp;*.bak)` |

`*` `?` のワイルドカード意味は他のモードと同じ。複数パターンと否定は組み合わせ不可（FR の仕様に合わせる）。

### 組み込みプリセット

ドロップダウンに以下のプリセットを表示する（ユーザーは編集可能、履歴と併存）。

| 名称 | パターン |
|------|---------|
| すべて | `*` |
| 画像 | `*.bmp;*.dib;*.gif;*.jpg;*.jpeg;*.jpe;*.png;*.ico;*.cur;*.webp;*.heic;*.heif` |
| 動画 | `*.mp4;*.mov;*.avi;*.mkv;*.wmv;*.flv;*.webm;*.m4v` |
| 音楽 | `*.mp3;*.wav;*.flac;*.aac;*.m4a;*.ogg;*.wma` |
| ドキュメント | `*.txt;*.doc;*.docx;*.xls;*.xlsx;*.ppt;*.pptx;*.pdf;*.md;*.rtf` |
| アーカイブ | `*.zip;*.rar;*.7z;*.tar;*.gz;*.bz2;*.xz` |
| 隠しファイル除外 | `^(.*)` |

### 履歴

`AppConfig.filter_history` に直近 10 件を保持。フィルタを変更してリネーム実行 or プレビュー確定したタイミングで先頭に追加（重複は削除して再追加）。

### Rust 実装方針

`globset` クレートを使用。

```rust
// src-tauri/src/filter.rs

use globset::{Glob, GlobSet, GlobSetBuilder};

pub struct DisplayFilter {
    matchers: GlobSet,
    negated:  bool,
}

impl DisplayFilter {
    pub fn parse(pattern: &str) -> Result<Self, String> {
        let trimmed = pattern.trim();
        let (pat, negated) = if let Some(inner) = trimmed.strip_prefix("^(").and_then(|s| s.strip_suffix(')')) {
            (inner, true)
        } else {
            (trimmed, false)
        };

        let mut builder = GlobSetBuilder::new();
        for token in pat.split(';').filter(|s| !s.trim().is_empty()) {
            let glob = Glob::new(token.trim()).map_err(|e| e.to_string())?;
            builder.add(glob);
        }
        Ok(Self { matchers: builder.build().map_err(|e| e.to_string())?, negated })
    }

    pub fn matches(&self, name: &str) -> bool {
        let hit = self.matchers.is_match(name);
        if self.negated { !hit } else { hit }
    }
}
```

`*`（既定値）は「すべて表示」に短絡（`is_match` を呼ばずに即 `true`）。

---

## サブフォルダ再帰仕様

ツールバーの「サブフォルダ再帰」チェックボックスと「深さ」数値入力で、リネーム対象に含めるサブフォルダの範囲を制御する。

### セマンティクス

| `recursive` | `depth` | 動作 |
|---|---|---|
| `false` | （無視） | 現フォルダのみ。サブフォルダには立ち入らない |
| `true` | `0` | **無制限**。すべての深さのサブフォルダを走査 |
| `true` | `1` | 直下のサブフォルダのみ（1 階層下） |
| `true` | `N` | N 階層下まで |

UI は `recursive=false` のとき「深さ」入力を disabled にする。値自体は保持して再有効化時に復元する。

### Rust 実装方針

`walkdir::WalkDir` の `max_depth(usize)` を利用する。`walkdir` の `depth` は「root を 0、直下を 1」として数えるため、Naire の指定値とは 1 つずれる。換算式は以下:

```rust
// recursive=false → 現フォルダのみ
// recursive=true, depth=0 → 無制限
// recursive=true, depth=N → N 階層下まで
let walker = WalkDir::new(&folder).min_depth(1);  // root 自身は除外
let walker = if !recursive {
    walker.max_depth(1)              // 直下ファイルのみ
} else if depth == 0 {
    walker                           // 無制限
} else {
    walker.max_depth(depth as usize) // N 階層下まで
};
```

---

## 連番カウンタ仕様

中央ペイン下部の「連番」設定パネルで、advanced 全モード（`高度な` / `マクロ` 内 advanced ステップ）の `?` `??` `???` `????` 変数のカウンタ動作を制御する。

### 設定項目

| 項目 | 型 | 既定 | 制約 |
|---|---|---|---|
| 開始値 (`start`) | u64 | `0` | 0 以上（負の値は不可） |
| ステップ (`step`) | u64 | `1` | 1 以上（負の値・0 は不可） |
| フォルダごとにリセット (`reset_per_folder`) | bool | `true` | — |
| 進数 (`numbering`) | enum | `"decimal"` | `decimal` / `hex` / `alpha` |

### 進数の動作

| 進数 | 値 → 文字列変換 | 例（??, start=0, step=1） |
|---|---|---|
| `decimal` (10進) | 通常の 10 進表記 | `00, 01, 02, ..., 99, 100, ...` |
| `hex` (16進) | **大文字** A-F、`0` パディング | `00, 01, ..., 0F, 10, ..., FF, 100, ...` |
| `alpha` (英大文字 Excel 列名) | A=0, B=1, ..., Z=25, AA=26, ..., ZZ=701, AAA=702, ... | `A, B, ..., Z, AA, ..., ZZ, AAA, ...` |

**桁指定（`?` の数）の意味**: 最小幅。指定桁未満は埋め文字で先頭埋め。
- `decimal` / `hex` は `0` で埋める
- `alpha` は bijective base-26 のため**パディングを行わない**。`?` `??` `???` `????` のどれを使っても、出力幅は値そのものに対応する自然な文字数になる（値 0 → `A`、値 26 → `AA`、値 702 → `AAA`）

桁を超える値は自然に拡張される（例: `??` で値 100 → `100`）。

### フォルダごとにリセットの挙動

`recursive=true` 時、各フォルダに進入するタイミングでカウンタを `start` に戻す。`reset_per_folder=false` の場合はバッチ全体で 1 つの連続カウンタを使う。

例: `folder1/{a, b}, folder2/{c, d}` を `??` で番号付け
- `reset_per_folder=true`:  `a→00, b→01, c→00, d→01`
- `reset_per_folder=false`: `a→00, b→01, c→02, d→03`

### 定型操作との関係

定型 #1（文字列+連番）/ #5（連番を先頭に追加）/ #6（連番を末尾に追加）/ #11（フォルダ名+連番）は op 内に独自の `start` / `step` / `digits` を持つ。**定型ステップでは op の値を優先**し、グローバル `SequenceConfig` は使用しない。

ただし `numbering` と `reset_per_folder` はグローバル値を共有する（定型 op が独自の進数を持たないため）。

### Rust 実装方針

```rust
// src-tauri/src/rename/sequence.rs

pub fn format_seq(value: u64, digits: usize, numbering: Numbering) -> String {
    match numbering {
        Numbering::Decimal => format!("{:0>width$}", value, width = digits),
        Numbering::Hex     => format!("{:0>width$X}", value, width = digits),
        Numbering::Alpha   => format_alpha(value, digits),
    }
}

/// Excel 列名スタイル（A=0, B=1, ..., Z=25, AA=26, AB=27, ..., AAA=702）
/// 0-indexed bijective base-26
fn format_alpha(mut value: u64, digits: usize) -> String {
    let mut chars = Vec::new();
    loop {
        chars.push((b'A' + (value % 26) as u8) as char);
        if value < 26 { break; }
        value = value / 26 - 1;
    }
    let mut s: String = chars.iter().rev().collect();
    while s.len() < digits {
        s.insert(0, 'A');
    }
    s
}
```

---

## サポートボタン仕様

検索 / 置換 入力フィールドそれぞれの右肩に「サポート▶」ボタンを設置する。クリックでドロップダウンメニューが表示され、項目選択時に **対応するフィールドのカーソル位置にテキストを挿入**（選択範囲があれば置換）する。

### 型定義

```typescript
export interface SupportItem {
  label: string;    // 表示ラベル（例: "任意の1文字"）
  insert: string;   // 挿入テキスト（例: "?"）
  hint?:  string;   // 右端のヒント表示（変数記号など）
}

export interface SupportItemGroup {
  items: SupportItem[];   // グループ間に区切り線が入る
}

export type SupportMenu = SupportItemGroup[];

export type SupportContext =
  | "wildcard.search" | "wildcard.replace"
  | "regex.search"    | "regex.replace"
  | "char.search"     | "char.replace";
```

### カーソル位置挿入ロジック

```typescript
// src/components/SupportButton/insert-at-cursor.ts

export function insertAtCursor(
  input: HTMLInputElement | HTMLTextAreaElement,
  text:  string,
): { value: string; cursor: number } {
  const start = input.selectionStart ?? input.value.length;
  const end   = input.selectionEnd   ?? input.value.length;
  const value = input.value.slice(0, start) + text + input.value.slice(end);
  const cursor = start + text.length;
  return { value, cursor };
}
```

呼び出し側で setState 後に `requestAnimationFrame(() => input.setSelectionRange(cursor, cursor))` を実行し、フォーカスとカーソル位置を復元する。

### メニュー項目定義

#### `wildcard.search`

| ラベル | 挿入 |
|---|---|
| 任意の1文字 | `?` |
| 任意の文字列 | `*` |

#### `regex.search`

| グループ | ラベル | 挿入 |
|---|---|---|
| 標準 | 任意の1文字 | `.` |
|  | 任意の文字列 | `.*` |
| 文字クラス | A から Z の範囲内 | `[A-Z]` |
|  | A から Z の範囲外 | `[^A-Z]` |
|  | 数字 | `\d` |
|  | 数字以外 | `\D` |
|  | 単語 | `\w` |
|  | 単語以外 | `\W` |
|  | 空白 | `\s` |
|  | 空白以外 | `\S` |
| メタ文字 | ピリオド | `\.` |
|  | 先頭 | `^` |
|  | 末尾 | `$` |
|  | または | `\|` |
|  | 直前の1文字、または空文字 | `?` |
|  | 0回以上の繰り返し | `*` |
|  | 1回以上の繰り返し | `+` |
|  | m回の繰り返し | `{m}` |
|  | m回以上の繰り返し | `{m,}` |
|  | m回以上n回以内の繰り返し | `{m,n}` |
| グループ | グループ化・キャプチャ | `()` |

#### `wildcard.replace` / `regex.replace`（共通）

| グループ | ラベル | 挿入 |
|---|---|---|
| ファイル | 現在の名前 | `\0` |
|  | 現在のファイルタイトル | `\t` |
|  | 現在の拡張子 | `\e` |
|  | フォルダ名 | `\f` |
|  | 親フォルダ名 | `\F` |
|  | ファイルサイズ（桁区切りあり） | `\;` |
|  | ファイルサイズ（桁区切りなし） | `\:` |
| 連番 | 1桁連番 | `?` |
|  | 2桁連番 | `??` |
|  | 3桁連番 | `???` |
|  | 4桁連番 | `????` |
| 日時（ファイル mtime） | ファイル日付（4桁西暦+月+日） | `\Y\m\d` |
|  | ファイル日付（2桁西暦+月+日） | `\y\m\d` |
|  | ファイル時刻（24時+分+秒） | `\H\M\S` |
|  | ファイル時刻（12時+分+秒） | `\I\M\S` |
|  | ファイル時刻（午前午後+時+分+秒） | `\p\H\M\S` |
|  | 曜日（省略名） | `\a` |
|  | 曜日（正式名） | `\A` |
|  | 月名（省略名） | `\b` |
|  | 月名（正式名） | `\B` |
|  | 先行ゼロ削除（次の日時変数に適用） | `\#` |
| キャプチャ | グループ1にマッチ | `\1` |
|  | グループ2にマッチ | `\2` |
|  | グループ3にマッチ | `\3` |
|  | グループ4にマッチ | `\4` |
|  | グループ5にマッチ | `\5` |
|  | グループ6にマッチ | `\6` |
|  | グループ7にマッチ | `\7` |
|  | グループ8にマッチ | `\8` |
|  | グループ9にマッチ | `\9` |
| 大文字小文字制御 | 次にくる1文字を大文字 | `\u` |
|  | 次にくる文字から `\E` までを大文字 | `\U` |
|  | 次にくる1文字を小文字 | `\l` |
|  | 次にくる文字から `\E` までを小文字 | `\L` |
|  | `\U` `\L` の効果終了 | `\E` |
| マクロ専用 | マクロ開始時の元ファイル名 | `\orig` |

> マクロ専用グループはマクロ編集中の advanced ステップでのみ表示する（`replace` メニューがマクロコンテキスト下で開かれた場合）。非マクロ時は出さない。

#### `char.search` / `char.replace`（共通）

| グループ | ラベル | 挿入 |
|---|---|---|
| 英字 | 小文字 | `a-z` |
|  | 大文字 | `A-Z` |
|  | 全角小文字 | `ａ-ｚ` |
|  | 全角大文字 | `Ａ-Ｚ` |
| 仮名 | ひらがな | `あ-ん` |
|  | カタカナ | `ア-ン` |
| 数字 | 数字 | `0-9` |
|  | 全角数字 | `０-９` |
|  | 漢数字 | `〇一二三四五六七八九十` |
|  | 大字表記 | `〇壱弐参四五六七八九拾` |
| ローマ数字 | ローマ数字[小] | `0,i,ii,iii,iv,v,vi,vii,viii,ix,x` |
|  | ローマ数字[大] | `0,I,II,III,IV,V,VI,VII,VIII,IX,X` |

文字変換モードは範囲記法（`a-z`）と列挙（カンマ区切り）の両方を受け付けるよう実装する（詳細は後続で仕様化）。

---

## 対象選択処理仕様

プレビューパネルで一部の行を選択している場合、リネーム処理は選択された行のみを対象にする。

### 挙動

| プレビューでの選択状態 | リネーム対象 |
|---|---|
| 何も選択していない | **全件**（暗黙の全選択扱い） |
| すべて選択している | **全件** |
| 一部選択している（部分選択） | **選択行のみ** |

部分選択時:
- 非選択行はプレビューに**残る**（`current_name = original_name` で表示）
- リネーム実行 (`apply_rename_to_filesystem`) では非選択行はスキップ
- 連番カウンタは**選択行のみで進む**（非選択行は連番を消費しない。連番が不連続にならない）
- フィルタを通過した行のうち、検索パターンで match しなくなった行は次回リスト更新時に消える（処理済み扱い）

### Tauri 側の実装

- `selected_indexes: Vec<usize>` を引数に取る
- 空 (`len == 0`) または全件 (`len == items.len()`) のとき → 全件対象
- それ以外 → 該当インデックスの行のみ対象
- 連番カウンタは「対象とみなした行を昇順に走査」して `start, start+step, start+2*step, ...` を割り当て

### マクロモードでの選択

マクロのステップ処理中も同様に動作する:
- ステップ進行中に行選択を変更すると、次の `[ステップ処理▶]` 押下から新しい選択が反映
- 過去ステップで適用済みの結果は変わらない（巻き戻したい場合は `[戻す]`）

---

### 正規表現エンジン — Boost.Regex (FR) との互換性

Naire は Rust の `regex` クレートを採用する。FR は Boost.Regex を使用しており、以下の構文に違いがある。

| 機能 | Boost.Regex (FR) | Rust `regex` (Naire) | Naire での対応 |
|---|---|---|---|
| `\<` 語の先頭位置 | ✅ | ❌ | `\b` で近似（前後の文字が語/非語の境界）|
| `\>` 語の末尾位置 | ✅ | ❌ | `\b` で近似 |
| 後方参照（パターン内）`(\d)\1` | ✅ | ❌ | **非対応**。マクロの複数ステップで分解する |
| 先読み・後読み `(?=)` `(?!)` `(?<=)` `(?<!)` | ✅ | ❌ | **非対応**。マクロの複数ステップで分解する |
| `\b` `\B` 語境界 / 非語境界 | ✅ | ✅ | 互換 |
| `\A` `\Z` 文字列先頭 / 末尾 | ✅ | ✅ | 互換 |
| 最小マッチ `*?` `+?` `??` `{m,n}?` | ✅ | ✅ | 互換 |
| 非キャプチャグループ `(?:...)` | ✅ | ✅ | 互換 |
| 標準文字クラス `\s \S \d \D \w \W` | ✅ | ✅ | 互換 |

> 後方参照と先読み・後読みの非対応は Rust `regex` クレートの設計（線形時間保証・ReDoS 耐性）に起因する。Naire では複雑なマッチをマクロの順次ステップに分解する方針で代替する。

---

## マクロシステム仕様

> **参考**: 旧 Flexible Renamer の「プリセット」機能（検索/置換ペアの保存スロット）はマクロの 1 ステップで完全に代替できるため、Naire では独立機能としては実装せずマクロに統合する。Naire の「定型」は Flexible Renamer の「定型リネームメニュー」に相当する。

### 概念

マクロ = 順序付きステップリスト。各ステップは「定型 1 個」または「高度なリネーム操作 1 個」。

**実行モデル: ステップ処理**。マクロは 1 ステップずつ進める。
- ユーザは `[ステップ処理▶]` を 1 回押すごとに 1 ステップが適用され、結果がプレビューに反映される
- 中断・確認・進行が可能。任意のタイミングで `[戻す]` 押下によりマクロ開始前（step 0）に巻き戻る
- ファイルへの書き込みは `[リネーム実行]` 押下時のみ（プレビュー = 書き込み前のメモリ上の状態）

定型・高度なリネーム単体（マクロを使わないモード）は従来通り**一括適用**（`preview_rename` → `execute_rename`）。

**`\orig` 変数**：ステップ処理は毎ステップで `current_name` を上書きするため、`StepItem` に `original_name`（マクロ開始時点 = step 0 の名前）を保持する。置換文字列の `\orig` はこの値に展開される。

```rust
// src-tauri/src/rename/variables.rs

/// 1 ファイルに対するリネームで参照されるコンテキスト。
/// 日時系変数（\Y \m \d 等）はすべてこの mtime ベースで展開される。
pub struct FileContext {
    pub original_full:      String,           // \orig（マクロ開始時点 = step 0 の名前）
    pub folder_name:        String,           // \f
    pub parent_folder_name: String,           // \F
    pub size:               u64,              // \; \:
    pub mtime:              DateTime<Local>,  // \Y \y \m \d \H \I \M \S \p \a \A \b \B
    pub seq_value:          u64,              // 連番 ? ?? ??? ????（advanced の global counter）
    pub seq_numbering:      Numbering,
    pub applied_index:      u64,              // 定型 add_seq_str / add_folder_seq 用の通し番号
}

// src-tauri/src/rename/macro_runner.rs

/// steps を順に items へ適用し、最終的な名前を items と同じ順で返す。
/// apply_macro_step（1 ステップ）と apply_macro_steps（[すべて適用]）の共通実装。
/// - 選択行のみに適用（selected_indexes が空または全件なら全行）
/// - 連番カウンタはステップごとに seq.start から数え直す（1 ステップずつ適用した場合と同じ）
/// - FileContext はファイルごとに 1 回だけ作り、original_full に StepItem.original_name を入れる
/// - size / mtime は StepItem の値を使い、ファイルシステムを読み直さない
pub fn run_macro(
    items: &[StepItem],
    steps: &[RenameStepDto],
    seq: &SequenceConfigDto,
    selected_indexes: &[usize],
) -> Result<Vec<String>, String>
```

`\0 \t \e` は直前ステップ適用後の名前（`current`）から、`\orig` だけは `FileContext::original_full` から展開する（`variables.rs::expand_template`）。ステップの dispatch は `commands.rs` の `compile_steps` → `CompiledStep::apply` が担い、非マクロの `build_preview` と共通。

### マクロタブ UI（実行画面）

```
┌──────────────────────────────────────────────────────┐
│ マクロ: [▼ 作者ソートキー追加          ]              │
│ [編集] [新規] [↑インポート]                          │
│ ──────────────────────────────────────              │
│ ステップ進行: 2 / 4                                   │
│ 現在のステップ: [定型] カタカナ → ひらがな             │
│                                                      │
│ [◀戻す]   [ステップ処理▶]   [すべて適用]             │
└──────────────────────────────────────────────────────┘
```

操作:
- `[▼ マクロ選択]` ドロップダウン: 保存済みマクロから 1 つ選択。**ステップ進行中（step_index > 0）はロック**（変更不可）
- `[編集]` `[新規]`: モーダルで MacroEditor を開く
- `[↑インポート]`: JSON ファイルから取り込み
- `[ステップ処理▶]`: 現在のステップ index を 1 進めて Rust に `apply_macro_step` を invoke。プレビュー更新
- `[◀戻す]`: 何ステップ進んでいてもマクロ開始前（step 0）に巻き戻す。`current_name` を `original_name` で上書きしプレビュー更新。`[リネーム実行]` でディスク反映前ならいつでも巻き戻せる
- `[すべて適用]`: 残りステップを `apply_macro_steps` で 1 回の invoke にまとめて適用（プレビューだけ更新、ディスクは未変更）。失敗したステップがあれば何も適用しない

### MacroEditor モーダル UI

```
┌──────────────────────────────────────────┐
│ マクロ名: [コミック整理________________]  │
│                                          │
│ ≡ Step 1  [定型▼] 先頭末尾フラグ除去   [×] │
│ ≡ Step 2  [定型▼] 先頭半角スペース除去 [×] │
│ ≡ Step 3  [正規表現  ▼]                   [×] │
│           検索: ^\[(.+)\] (.*)               │
│           置換: \f_\1_001                    │
│ ≡ Step 4  [定型▼] 全角→半角（拡張子除く）[×] │
│                                          │
│ [+ ステップ追加]    [保存]    [削除]    [↓エクスポート] │
└──────────────────────────────────────────┘
```

- ステップ追加: モード選択（定型 / ワイルドカード / 正規表現 / 文字変換）→ 選択後にパラメータが即展開
- 並び替え: `dnd-kit` による D&D
- 保存: `AppConfig.macros` に追記して `tauri-plugin-store` へ永続化
- `[↓エクスポート]`: 編集中のマクロ単体を JSON ファイルに書き出す

---

## マクロ JSON フォーマット仕様

### ファイル名規則

| 種別 | ファイル名 |
|---|---|
| 単一エクスポート | `naire_macro_{マクロ名}.json` |
| 複数エクスポート（全件） | `naire_macros.json` |

### JSON 構造

単一マクロ（`Macro` オブジェクト）と配列（`Macro[]`）の**どちらもインポート可能**。
Claude から渡す際は単一オブジェクト形式を推奨。

```json
{
  "id": "uuid-v4",
  "name": "作者ソートキー追加",
  "created_at": "2026-05-10T20:00:00+09:00",
  "updated_at": "2026-05-10T20:00:00+09:00",
  "steps": [
    {
      "kind": "regex",
      "search": "^\\[(.)(.*?)\\].*",
      "replace": "\\l\\1"
    },
    {
      "kind": "builtin",
      "op": { "type": "kana_convert", "conversion": "kata_to_hira", "skip_ext": false }
    },
    {
      "kind": "builtin",
      "op": { "type": "remove_voiced_mark", "skip_ext": false }
    },
    {
      "kind": "regex",
      "search": "^(.*)$",
      "replace": "\\1 \\orig"
    }
  ]
}
```

### インポート処理（`macro_io.rs`）

```rust
// src-tauri/src/macro_io.rs

use tauri_plugin_dialog::DialogExt;

/// インポート：単一オブジェクト・配列どちらも受け付ける
pub async fn import_macros_from_dialog(app: &tauri::AppHandle) -> Result<Vec<Macro>, String> {
    let path = app.dialog()
        .file()
        .add_filter("Naire Macro", &["json"])
        .blocking_pick_file()
        .ok_or("キャンセルされました")?;

    let text = std::fs::read_to_string(path.path).map_err(|e| e.to_string())?;

    // 配列・単一オブジェクト両対応
    let macros: Vec<Macro> = if text.trim_start().starts_with('[') {
        serde_json::from_str(&text).map_err(|e| e.to_string())?
    } else {
        let m: Macro = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        vec![m]
    };

    // id の重複を避けるため、インポート時に id を再生成
    Ok(macros.into_iter().map(|mut m| {
        m.id = uuid::Uuid::new_v4().to_string();
        m
    }).collect())
}

/// エクスポート：単一 or 複数を保存ダイアログで書き出す
pub async fn export_macros_to_dialog(
    app:    &tauri::AppHandle,
    macros: Vec<Macro>,
) -> Result<(), String> {
    let default_name = if macros.len() == 1 {
        format!("naire_macro_{}.json", macros[0].name)
    } else {
        "naire_macros.json".to_string()
    };

    let path = app.dialog()
        .file()
        .add_filter("Naire Macro", &["json"])
        .set_file_name(&default_name)
        .blocking_save_file()
        .ok_or("キャンセルされました")?;

    let json = serde_json::to_string_pretty(
        if macros.len() == 1 { &macros[0] as &dyn serde::Serialize }
        else                  { &macros     as &dyn serde::Serialize }
    ).map_err(|e| e.to_string())?;

    std::fs::write(path.path, json).map_err(|e| e.to_string())
}
```

> `uuid` クレートを `Cargo.toml` に追加: `uuid = { version = "1", features = ["v4"] }`

### マクロ活用例：作者名先頭文字をソートキーとして先頭に追加

`[ガタタン研究会] 芦別名物「ガタタン」のすべて`
→ `か [ガタタン研究会] 芦別名物「ガタタン」のすべて`

```
Step 1  [正規表現]  検索: ^\[(.)(.*)\].*   置換: \1
        → ファイル名が先頭1文字だけになる（例: ガ）
        ※ \orig には元の名前が保持されたまま

Step 2  [定型] カタカナ → ひらがな（拡張子を除く）
        → が

Step 3  [定型] 濁音・半濁音の除去
        → か

Step 4  [正規表現]  検索: ^(.*)$   置換: \1 \orig
        → か [ガタタン研究会] 芦別名物「ガタタン」のすべて
```

**アルファベット先頭の場合の補足**

カタカナ同様に `Step 2` の前段に条件分岐が必要だが、正規表現の OR マッチで
`Step 1` の置換を `\l\1` とすることで英字の場合も半角小文字に変換できる。

```
Step 1  [正規表現]  検索: ^\[(.)(.*)\].*   置換: \l\1
        → 英字（A→a）・カタカナはそのまま（\l は ASCII のみに作用）
```

---

## フォルダ集約仕様

> Naire の「リネームのみ」原則の **唯一の例外**。複数フォルダを共通プレフィックスから生成した新規親フォルダにまとめつつ、内部を連番リネームする機能。

### 概念図

```
集約前:                                    集約後:
parent/                                    parent/
├── [Author] Title Vol01                  └── [Author] Title/
├── [Author] Title Vol02                      ├── 01
├── [Author] Title Vol03                      ├── 02
└── （他のファイル/フォルダ）                  └── 03
                                           └── （他のファイル/フォルダ）
```

### 前提条件・バリデーション

| # | 条件 | 違反時の挙動 |
|---|---|---|
| 1 | `target == "folder"` | UI 側で集約タブを disabled |
| 2 | 選択フォルダ数 ≥ 2 | UI 側で「集約実行」を disabled |
| 3 | 全選択肢が **同じ親フォルダ直下** | エラー停止（再帰探索で異なる階層を選択している場合） |
| 4 | 共通プレフィックスが trim 後に非空 | エラー停止（共通要素なし） |
| 5 | 集約名がファイル名禁則文字を含まない | OS が `mkdir` で返すエラーをそのまま伝播 |
| 6 | 集約名が親フォルダ内で既存と衝突しない | エラー停止（既存名 `<group_name>` あり） |
| 7 | 異ボリュームへの移動を発生させない | 集約フォルダは選択フォルダと同じ親に作成 |

### 共通プレフィックス算出

```rust
// src-tauri/src/rename/group.rs

/// 文字（char）単位で最長共通先頭部分を抽出し、
/// 末尾の半角/全角スペースを trim する。
pub fn longest_common_prefix(names: &[&str]) -> String {
    if names.is_empty() { return String::new(); }
    let first = names[0];
    let mut max_chars = first.chars().count();
    for name in &names[1..] {
        let common = first.chars().zip(name.chars())
            .take_while(|(a, b)| a == b)
            .count();
        if common < max_chars { max_chars = common; }
    }
    let prefix: String = first.chars().take(max_chars).collect();
    prefix.trim_end_matches(|c: char| c == ' ' || c == '\u{3000}').to_string()
}
```

- **文字単位**: バイト境界ではなく Unicode char 単位で比較するため、日本語ファイル名で安全に動作
- **trim 対象**: 末尾の半角スペース `U+0020` と全角スペース `U+3000` のみ
- **trim 対象外**: 括弧類 `]`, `）`, `」`, 記号 `-` `_` 等は残す（ユーザが UI で編集可能）

### 連番リネーム

定型 #1 **`add_seq_str`（文字列＋連番＋文字列）** と同一動作。`GroupRenameDto` で指定。

| パラメータ | 既定値 | 説明 |
|---|---|---|
| `prefix` | `""` (空文字) | 連番の前に置く文字列 |
| `suffix` | `""` (空文字) | 連番の後に置く文字列 |
| `digits` | `2` | 連番桁数（ゼロパディング） |
| `start` | `1` | 開始値 |
| `step` | `1` | 増分 |

連番は `SequenceConfig.numbering` の進数設定（decimal / hex / alpha）を共有する。

**省略時の挙動**: `rename: None` の場合は集約後のリネームをスキップ（移動のみ）。

### 処理フロー（execute_group）

1. **バリデーション** — 前提条件 1〜7 を確認、違反時はエラー返却
2. **集約フォルダ作成** — `mkdir(parent/group_name)`、`CreateDir` op を記録
3. **各選択フォルダを移動** — `std::fs::rename(parent/<name>, parent/group_name/<name>)`、`Rename` op を記録
4. **連番リネーム** — `rename: Some` の場合、集約後の中身をフォルダ名昇順でソートし、`{prefix}{seq}{suffix}` で各フォルダを再リネーム、`Rename` op を追記
5. **RenameRecord 返却** — `CreateDir + Rename×N(移動) + Rename×N(連番)` をまとめて 1 件

### RenameOp 拡張

```rust
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type")]
pub enum RenameOp {
    #[serde(rename = "rename")]
    Rename { old_path: String, new_path: String },
    #[serde(rename = "create_dir")]
    CreateDir { path: String },
}
```

既存のリネーム系コマンド（`execute_rename` / `apply_rename_to_filesystem`）は `Rename` バリアントのみを生成する。`CreateDir` は `execute_group` 専用。

> **UNDO スタック互換性**: スタックは永続化していないため（HANDOFF UNDO 仕様）、enum 化によるシリアライズ形式変更の後方互換性は不要。アプリ再起動でスタックはクリアされる。

### UNDO 拡張

`undo_ops` を以下の通り拡張する。

- `Rename` op の逆: `new_path → old_path` でリネーム（既存挙動）
- `CreateDir` op の逆: `std::fs::remove_dir(path)`（**空フォルダのみ**削除。中身が残っていればエラー）

逆順実行のため、`[CreateDir, Move×N(=Rename), Rename×N]` の record は以下の順で巻き戻る:

1. 連番リネームを末尾から戻す（`Rename` 逆）
2. 移動を末尾から戻す（`Rename` 逆 = 元の親へ戻す）
3. 集約フォルダを削除（`CreateDir` 逆 = 空ディレクトリ削除）

### UI レイアウト

```
[定型] [高度な] [マクロ] [集約]   ← NEW タブ
─────────────────────────────────
ⓘ 選択フォルダ: 3 件  親: G:\Manga
集約フォルダ名: [[咲野日暮×ロウ] 中年魔術師の悠々自適な...]  [自動算出に戻す]

リネーム設定（チェックを外すと移動のみ）
☑ 連番リネームを実行する
  プレフィックス: [    ]   サフィックス: [    ]
  桁数: [2]  開始: [1]  ステップ: [1]

プレビュー（昇順ソート後）:
  [咲野...] 第01巻 → [咲野...]/01
  [咲野...] 第02巻 → [咲野...]/02
  [咲野...] 第03巻 → [咲野...]/03

[集約実行]
```

### 異ボリューム移動の扱い

`std::fs::rename` は Windows / macOS 共通で**同一ボリューム内のみ**動作する。集約フォルダを「選択フォルダと同じ親」に作成する仕様により異ボリューム移動は原理的に発生しないが、ネットワークドライブやマウントポイントを跨ぐエッジケース（同一論理パスでも物理ボリュームが異なる場合）は OS が返す `EXDEV` を文字列化してそのまま UI に表示する。

### CLAUDE 連携（マクロのような自動化）

Phase 14 ではマクロ JSON 連携は対象外。集約は UI からの 1 操作に閉じる。

---

## UNDO 仕様

| 項目 | 仕様 |
|---|---|
| スタック単位 | **処理（バッチ操作）1 回分** |
| 1件の内容 | `execute_rename` 1 回で変更した全ファイルの `RenameOp`（Rename / CreateDir）配列 |
| スタック上限 | **20 処理**（1処理に何千ファイルが含まれていても 1 件と数える） |
| UNDO 操作 | スタック最上位の `RenameRecord` を pop → `undo_rename(record)` で逆適用 |
| REDO | **実装しない** |
| 永続化 | **しない**（アプリ終了時にスタックはクリア） |
| RenameOp 種別 | `Rename { old_path, new_path }` または `CreateDir { path }`（Phase 14 で集約用に追加） |

---

## 定型一覧（46 種）

### 連番・文字列の追加（11 種）

| # | 定型名 | パラメータ |
|---|---|---|
| 1 | 文字列（日時）＋ 連番 | prefix、suffix、桁数、開始値、ステップ |
| 2 | 連番 ＋ 文字列（日時） | 同上 |
| 3 | 連番（日時）を先頭から n 文字に | n |
| 4 | 文字列（日時）を末尾から n 文字に | n |
| 5 | 連番を先頭に追加 | 桁数・開始値・ステップ |
| 6 | 連番を末尾に追加 | 桁数・開始値・ステップ |
| 7 | 日時 | 日時書式文字列 |
| 8 | 日時を先頭に追加 | 日時書式文字列 |
| 9 | 日時を末尾に追加 | 日時書式文字列 |
| 10 | フォルダ名を先頭に追加 | なし |
| 11 | フォルダ名 ＋ 連番 | 桁数・開始値・ステップ |

### 数字・文字列の削除（14 種）

| # | 定型名 | パラメータ |
|---|---|---|
| 12 | 先頭から n 文字目より n 文字を削除 | offset, count |
| 13 | 末尾から n 文字目より n 文字を削除 | offset, count |
| 14 | 先頭から n 文字目より前を削除 | n |
| 15 | 末尾から n 文字目より前を削除 | n |
| 16 | "コピー（数字）"〜" を削除 | なし |
| 17 | "ーコピー（数字）" を削除（Vista） | なし |
| 18 | 括弧とその中身を削除 | なし |
| 19 | 【数字】または（数字）を削除 | なし |
| 20 | 【数字】を削除 | なし |
| 21 | 〔数字〕を削除 | なし |
| 22 | （数字）を削除 | なし |
| 23 | "^へのショートカット" を削除 | なし |
| 24 | "ーショートカット" を削除（Vista） | なし |
| 25 | 8.3 形式化 | なし |

### 文字種の変換（**11 種**）

| # | 定型名 | パラメータ | 実装 |
|---|---|---|---|
| 26 | 語頭を大文字 | 拡張子を除くか | `str::to_uppercase` |
| 27 | 小文字 → 大文字 | 拡張子を除くか | 同上 |
| 28 | 大文字 → 小文字 | 拡張子を除くか | `str::to_lowercase` |
| 29 | 半角 → 全角（拡張子を除く） | なし | Unicode +0xFEE0 |
| 30 | 全角 → 半角（拡張子を除く） | なし | Unicode -0xFEE0 |
| 31 | ひらがな → カタカナ（拡張子を除く） | なし | Unicode +0x60 |
| 32 | カタカナ → ひらがな（拡張子を除く） | なし | Unicode -0x60 |
| 33 | ダイアクリティカルマークをクリア | なし | NFD → Mn 除去 → NFC |
| 34 | 半角カナ → 全角カナ | なし | lookup table |
| 35 | 全角カナ → 半角カナ | なし | lookup table |
| **36** | **濁音・半濁音の除去** | 拡張子を除くか | **NFD → U+3099/U+309A 除去 → NFC** |

> **定型 #36 の主な用途**：マクロの中間ステップとして使用する。
> 例）`作者名ソートキー追加マクロ`：正規表現で先頭1文字抽出 → カタカナ→ひらがな → 濁音除去 → `\orig` で元名に先頭付加。
> 詳細はマクロシステム仕様の活用例を参照。

### 文字列の置換（1 種）

| # | 定型名 | パラメータ |
|---|---|---|
| 37 | 文字列置換 | 検索文字列・置換文字列 |

### 数値の整理（4 種）

| # | 定型名 | パラメータ |
|---|---|---|
| 38 | 先頭から n 番目の数値の桁合わせ | n、桁数 |
| 39 | 末尾から n 番目の数値の桁合わせ | n、桁数 |
| 40 | 先頭から n 番目の数値を増減 | n、増減値 |
| 41 | 末尾から n 番目の数値を増減 | n、増減値 |

### 拡張子の変換（5 種）

| # | 定型名 | パラメータ |
|---|---|---|
| 42 | 拡張子を大文字 | なし |
| 43 | 拡張子を小文字 | なし |
| 44 | 拡張子を削除 | なし |
| 45 | 拡張子を追加 | 追加する拡張子文字列 |
| 46 | 拡張子を置換 | 新しい拡張子文字列 |

---

## 設定永続化

- ストレージ: `tauri-plugin-store`（`config.json`）
- 保存タイミング: フォルダ変更時・ウィンドウリサイズ時・マクロ保存/削除時・フィルタ確定時・連番設定変更時
- 保存項目: `AppConfig`（型定義参照）

---

## 実装優先順位

1. **骨格**: フォルダツリー + ファイル一覧表示 + プレビューパネル（3 カラム: 現在の名前 / 新しい名前 / フォルダ）
2. **表示フィルタ**（list_entries で絞り込み）
3. **対象選択処理**（プレビューでの行選択を反映）
4. **正規表現モード**（コア機能・最頻用途）
5. **サポートボタン**（検索/置換のスニペット挿入。最初は regex の最低限から）
6. **連番カウンタ**（10 進数のみ → 後続で 16 進数 / 英大文字を追加）
7. **UNDO 機構**
8. **定型実装**（カテゴリ順に順次追加）
9. **ワイルドカードモード**
10. **文字変換モード**
11. **マクロシステム**（ステップ処理 + `\orig` 変数）
12. **マクロ JSON インポート／エクスポート**
13. **設定永続化**（最終仕上げ）
14. **フォルダ集約**（Phase 14。共通プレフィックス算出 + 集約 + 連番リネーム。RenameOp の enum 化 + UNDO 拡張 + 新タブ実装）

---

## CLAUDE.md

```markdown
# CLAUDE.md — Naire

## プロジェクト概要
Flexible Renamer 後継の一括リネームツール（Tauri v2 + React + TypeScript）

## 絶対に実装しないこと
- タグリネーム（ID3 / EXIF）
- ファイル属性・タイムスタンプ変更
- 連番オブジェクト生成
- REDO
- 汎用フォルダ振り分け（「フォルダ集約」機能のみ唯一の例外）

## 命名規則
- Rust: snake_case
- TypeScript: camelCase（型は PascalCase）
- コンポーネント: PascalCase

## アーキテクチャ原則
- プレビュー計算は必ず Rust 側（commands.rs → preview_rename）で行う
  フロントエンドで文字列処理を行わない
- 文字変換は src-tauri/src/rename/convert.rs に集約する
- 表示フィルタは src-tauri/src/filter.rs に集約。`globset` を使用しセミコロン区切り＋ `^(...)` 否定をサポート
- フィルタ適用は list_entries / preview_rename / execute_rename の Rust 側で行い、フロントには絞り込み済みリストのみ返す
- 連番フォーマッタは src-tauri/src/rename/sequence.rs に集約。10進/16進大文字/英大文字 Excel 列名スタイルの 3 種をサポート
- `start` / `step` は 0 以上 / 1 以上に制約（負の値・0 ステップは UI 側でも入力ガード）
- グローバル `SequenceConfig` は advanced 系ステップのみに適用。定型 op 内 start/step/digits は op 側を優先する
- 検索/置換 入力欄のサポートボタンは src/components/SupportButton/ に集約。項目定義は support-items.ts、挿入ロジックは insert-at-cursor.ts に分離
- サポートメニュー項目はモード × フィールドの 6 コンテキストごとに定義（wildcard.search / .replace, regex.search / .replace, char.search / .replace）
- マクロ専用変数 `\orig` のサポート項目はマクロ編集時の advanced ステップでのみ表示する
- マクロ実行はステップ処理方式（1 クリック = 1 ステップ）。`apply_macro_step` を都度 invoke してプレビュー更新。`[すべて適用]` は `apply_macro_steps` で一括
- マクロの `[戻す]` は何ステップ進んでいてもマクロ開始前（step 0）に巻き戻す。途中ステップへの戻りは持たない
- マクロ進行中（step_index > 0）はマクロ選択ドロップダウンをロックする。差し替えたい場合はユーザに `[戻す]` を促す
- ファイルシステムへの実際のリネームは `apply_rename_to_filesystem` でのみ行う。プレビューはメモリ上の状態
- 部分選択時は対象を選択行に絞る。連番は選択行のみで進める。非選択行はプレビューに残す
- 濁音・半濁音除去は NFD → U+3099/U+309A 除去 → NFC（unicode-normalization クレート）
- `\orig` 変数はマクロ専用。`FileContext::original_full` に保持し `variables.rs` で展開する
- 日時系変数（`\Y \y \m \d \H \I \M \S \p \a \A \b \B`）は **ファイル mtime ベース**（`std::fs::Metadata::modified()` を `chrono::DateTime<Local>` に変換）。現在日時ではない
- ロケール依存変数（`\a \A \b \B \p`）は `chrono::format::Locale` で OS ロケールから決定
- UNDO スタック上限は 20 件（処理単位）。永続化しない。
- マクロの fold 実行は macro_runner.rs の run_macro に集約する（`apply_macro_step` / `apply_macro_steps` の両方が通る）
- プレビュー表（`PreviewPanel`）は仮想スクロール。表示範囲の行だけを描画し、上下は高さだけのスペーサー行で埋める。行の高さは CSS で 24px に固定し、描画後に実寸で補正する。行は `React.memo` の `Row` で描画する
- ファイルの size / mtime は列挙時（`enumerate_entries`）に WalkDir の `DirEntry::metadata()` から 1 回だけ取得する。プレビュー・マクロのステップ適用で `std::fs::metadata` を呼び直さない（マクロは `StepItem` の値を使う）
- ファイルシステムを読む Tauri コマンドは async にする。同期コマンドはメインスレッドで動き、その間 UI が固まる（`list_folder_tree` は `spawn_blocking` で実行）
- `usePreview` は条件変更から 150ms 待ってから `preview_rename` を呼ぶ。ステップが無いとき（マクロ・集約モードを含む）は `selectedIndexes` に空配列を渡し、行クリックで再取得しない
- マクロ IO（インポート／エクスポート）は macro_io.rs に集約する
- インポート時は id を必ず再生成する（重複防止）
- エクスポートは単一マクロ＝オブジェクト、複数＝配列で書き分ける
- フォルダ集約は src-tauri/src/rename/group.rs に集約。`longest_common_prefix` は char 単位比較 + 末尾 `' '` / `U+3000` のみ trim
- 集約フォルダは選択フォルダと同じ親直下に作成（異ボリューム移動を発生させないため）。選択フォルダが異なる親に分散している場合はエラー停止
- RenameOp は enum 化（Rename / CreateDir）。CreateDir op は execute_group のみが生成し、UNDO 時は空フォルダの remove_dir で逆適用する
- 集約後の連番リネームは定型 #1 add_seq_str と同一動作（`{prefix}{seq}{suffix}` で stem 置換）。フォルダ名昇順でソートしてから順に番号付け

## Cargo.toml 主要依存
regex = "1"
walkdir = "2"
globset = "0.4"  # 表示フィルタ（セミコロン区切りグロブ）
chrono = { version = "0.4", features = ["serde", "unstable-locales"] }  # \a \A \b \B \p のロケール対応
unicode-normalization = "0.1"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
uuid = { version = "1", features = ["v4"] }

## tauri.conf.json plugins
tauri-plugin-store
tauri-plugin-dialog
```
