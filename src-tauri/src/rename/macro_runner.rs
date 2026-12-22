//! マクロのステップ処理の fold 実行。
//!
//! 1 クリック = 1 ステップの `apply_macro_step` も、「すべて適用」の
//! `apply_macro_steps` も、ここの `run_macro` を通る。ステップごとに連番カウンタを
//! `seq.start` から数え直す点は、ステップを 1 つずつ適用した場合と同じ。

use std::collections::HashSet;
use std::path::Path;

use crate::commands::{compile_steps, RenameStepDto, SequenceConfigDto, StepItem};
use crate::rename::sequence::Numbering;
use crate::rename::variables::FileContext;

/// `steps` を順に `items` へ適用し、最終的な名前を items と同じ順で返す。
///
/// - 選択行（`selected_indexes`）のみに適用する。空または全件なら全行に適用する。
/// - 連番カウンタとフォルダごとのリセットは `build_preview` と同じ挙動。
/// - `\orig` は `item.original_name`（step 0 名）を指す。`\0 \t \e` は直前ステップ
///   適用後の名前から導出される。
/// - size / mtime は `StepItem` に保持済みの値を使い、ファイルシステムを読み直さない。
pub fn run_macro(
    items: &[StepItem],
    steps: &[RenameStepDto],
    seq: &SequenceConfigDto,
    selected_indexes: &[usize],
) -> Result<Vec<String>, String> {
    let mut names: Vec<String> = items.iter().map(|i| i.current_name.clone()).collect();

    // 不正なステップがあれば、どのステップも適用しないうちにエラーにする。
    let mut compiled_steps = Vec::with_capacity(steps.len());
    for step in steps {
        compiled_steps.push(compile_steps(std::slice::from_ref(step))?);
    }
    if compiled_steps.iter().all(|c| c.is_empty()) {
        return Ok(names);
    }

    let apply_to_all = selected_indexes.is_empty() || selected_indexes.len() == items.len();
    let selected: HashSet<usize> = if apply_to_all {
        HashSet::new()
    } else {
        selected_indexes.iter().copied().collect()
    };

    // ファイルごとのコンテキストはステップをまたいで共通なので 1 回だけ作る。
    let mut contexts: Vec<Option<FileContext>> = items
        .iter()
        .enumerate()
        .map(|(idx, item)| {
            if !apply_to_all && !selected.contains(&idx) {
                return None;
            }
            let mut ctx = FileContext::from_path(Path::new(&item.path));
            // マクロセマンティクス: \orig は step 0 名を指す
            ctx.original_full = item.original_name.clone();
            ctx.size = item.size;
            if let Ok(t) = chrono::DateTime::parse_from_rfc3339(&item.mtime) {
                ctx.mtime = t.with_timezone(&chrono::Local);
            }
            Some(ctx)
        })
        .collect();

    let numbering = Numbering::parse(&seq.numbering);
    let step_size = seq.step.max(1);

    for compiled in &compiled_steps {
        if compiled.is_empty() {
            continue;
        }
        let mut counter = seq.start;
        let mut applied_index: u64 = 0;
        let mut last_folder: Option<&str> = None;

        for (idx, item) in items.iter().enumerate() {
            let Some(ctx) = contexts[idx].as_mut() else {
                continue;
            };

            if seq.reset_per_folder && last_folder != Some(item.folder.as_str()) {
                counter = seq.start;
                applied_index = 0;
            }

            ctx.seq_value = counter;
            ctx.seq_numbering = numbering;
            ctx.applied_index = applied_index;

            let mut current = std::mem::take(&mut names[idx]);
            for s in compiled {
                current = s.apply(&current, ctx);
            }
            names[idx] = current;

            last_folder = Some(item.folder.as_str());
            counter = counter.saturating_add(step_size);
            applied_index = applied_index.saturating_add(1);
        }
    }

    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(path: &str, folder: &str) -> StepItem {
        let name = Path::new(path)
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        StepItem {
            path: path.into(),
            original_name: name.clone(),
            current_name: name,
            folder: folder.into(),
            size: 0,
            mtime: String::new(),
        }
    }

    fn seq() -> SequenceConfigDto {
        SequenceConfigDto {
            start: 1,
            step: 1,
            reset_per_folder: true,
            numbering: "decimal".into(),
        }
    }

    fn regex(search: &str, replace: &str) -> RenameStepDto {
        RenameStepDto {
            kind: "regex".into(),
            search: Some(search.into()),
            replace: Some(replace.into()),
            from: None,
            to: None,
            op: None,
        }
    }

    fn items() -> Vec<StepItem> {
        vec![
            item("/root/A/x.jpg", "A"),
            item("/root/A/y.jpg", "A"),
            item("/root/B/z.png", "B"),
        ]
    }

    #[test]
    fn folder_name_and_seq_resets_per_folder() {
        let out = run_macro(&items(), &[regex(r"(.*)\.(...)", r"\f _???\e")], &seq(), &[]).unwrap();
        assert_eq!(out, vec!["A _001.jpg", "A _002.jpg", "B _001.png"]);
    }

    /// 一括適用の結果は、1 ステップずつ適用した結果と一致する。
    #[test]
    fn batch_equals_step_by_step() {
        let steps = vec![regex(r"^(.*)$", r"\1_?"), regex(r"^", r"\orig-")];
        let batch = run_macro(&items(), &steps, &seq(), &[0, 2]).unwrap();

        let mut cur = items();
        for s in &steps {
            let names = run_macro(&cur, std::slice::from_ref(s), &seq(), &[0, 2]).unwrap();
            for (it, n) in cur.iter_mut().zip(names) {
                it.current_name = n;
            }
        }
        let stepwise: Vec<String> = cur.into_iter().map(|i| i.current_name).collect();
        assert_eq!(batch, stepwise);
        // 非選択行（index 1）はそのまま
        assert_eq!(batch[1], "y.jpg");
    }

    #[test]
    fn invalid_step_errors_before_applying() {
        let steps = vec![regex("a", "b"), regex("(", "x")];
        assert!(run_macro(&items(), &steps, &seq(), &[]).is_err());
    }
}
