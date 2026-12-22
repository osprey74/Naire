# Naire v1.1.1 Release Notes

**Release Date:** 2026-12-22

Naire v1.1.1 is a performance release. Folders with thousands of files now open, scroll, and respond to selection without stalling, and macros run noticeably faster on large file lists.

No breaking changes. Existing settings, macro libraries, and undo stack semantics are unchanged.

---

## English

### Highlights

#### ⚡ Responsive preview list for large folders

- **Virtual scrolling** — The preview table now renders only the rows currently in view instead of every file. Opening, scrolling, and resizing columns stay smooth even with thousands of entries.
- **Lighter selection** — Clicking, Shift-clicking, and Ctrl-clicking rows no longer re-reads the folder when no rename step is active (including Macro and Group modes).
- **Debounced preview** — Typing in search / replace fields waits briefly (150 ms) before recalculating the preview, instead of recalculating on every keystroke.

#### ⚡ Faster macros

- **Apply all in one pass** — `[すべて適用]` now applies all remaining steps in a single call to the backend instead of one round-trip per step.
- **No repeated file metadata reads** — File size and modification time are read once when the folder is listed and reused by every preview and macro step.

In our measurements with about 3,500 files, a single regex step (e.g. folder name + sequence number) dropped from about 63 ms to about 8–12 ms on the backend.

#### 🔧 Folder tree no longer blocks the window

Listing subfolders in the folder tree now runs off the UI thread, so expanding a folder that contains many files no longer freezes the window.

### Internal changes

- **New Tauri command**: `apply_macro_steps(items, steps, seq, selected_indexes)` — batch version of `apply_macro_step`; the result is identical to applying the steps one by one
- **`macro_runner::run_macro`**: shared implementation for `apply_macro_step` and `apply_macro_steps`
- **`list_folder_tree`**: now an async command running on a blocking thread

### Compatibility

- `AppConfig`, macro JSON, `RenameRecord`, and existing Tauri commands are unchanged
- Rename results are identical to v1.1.0

### System Requirements

| | Windows | macOS |
| --- | --- | --- |
| OS | Windows 10 or later | macOS 10.15 (Catalina) or later |
| Architecture | x86_64 | x86_64, Apple Silicon (ARM) |

### Migration from v1.1.0

No action required.

---

## 日本語

### ハイライト

#### ⚡ 大量ファイルのフォルダでもプレビュー一覧が軽快に

- **仮想スクロール** — プレビュー一覧は、全件ではなく画面に見えている行だけを描画するようになりました。数千件のフォルダでも、表示・スクロール・列幅の変更が滑らかに動きます
- **行選択の軽量化** — リネーム操作が未指定のとき（マクロ・集約モードを含む）は、行のクリック・Shift＋クリック・Ctrl＋クリックでフォルダを読み直さなくなりました
- **プレビュー更新の間引き** — 検索・置換の入力中は、1 文字ごとではなく、入力が落ち着いてから（150ms 後に）プレビューを再計算します

#### ⚡ マクロの高速化

- **[すべて適用] を一括処理** — 残りのステップを、ステップごとに往復せず 1 回の処理でまとめて適用するようになりました
- **ファイル情報の読み直しを廃止** — ファイルサイズと更新日時はフォルダの読み込み時に 1 回だけ取得し、プレビューとマクロの各ステップで使い回します

約 3,500 ファイルでの計測では、正規表現 1 ステップ（フォルダ名＋連番など）のバックエンド処理が約 63ms から約 8〜12ms に短縮されました。

#### 🔧 フォルダツリーで画面が固まらないように

フォルダツリーのサブフォルダ一覧の取得を UI スレッドの外で行うようにしました。ファイルの多いフォルダを展開しても、画面が固まりません。

### 内部変更

- **新規 Tauri コマンド**: `apply_macro_steps(items, steps, seq, selected_indexes)` — `apply_macro_step` の一括版。結果はステップを 1 つずつ適用した場合と同じです
- **`macro_runner::run_macro`**: `apply_macro_step` と `apply_macro_steps` の共通実装
- **`list_folder_tree`**: ブロッキングスレッドで実行する async コマンドに変更

### 互換性

- `AppConfig`、マクロ JSON、`RenameRecord`、既存の Tauri コマンドに変更はありません
- リネーム結果は v1.1.0 と同じです

### 動作環境

| | Windows | macOS |
| --- | --- | --- |
| OS | Windows 10 以降 | macOS 10.15 (Catalina) 以降 |
| アーキテクチャ | x86_64 | x86_64、Apple Silicon (ARM) |

### v1.1.0 からの移行

移行作業は不要です。
