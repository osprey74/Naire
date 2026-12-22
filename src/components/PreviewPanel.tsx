import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { PreviewColumnWidths, PreviewItem } from "../types/rename";
import styles from "./PreviewPanel.module.css";

export interface PreviewPanelProps {
  items: PreviewItem[];
  loading: boolean;
  error: string | null;
  selectedPaths: Set<string>;
  onSelectionChange: (next: Set<string>) => void;
  columnWidths: PreviewColumnWidths;
  onColumnWidthsChange: (next: PreviewColumnWidths) => void;
}

const MIN_COL_WIDTH = 60;

// ── 仮想スクロール ──────────────────────────────────────────
// 全件の <tr> を描画すると数千件で WebView の描画が詰まるため、表示範囲の
// 行だけを描画し、上下は高さだけを持つスペーサー行で埋める。
// 行の高さは CSS（.row / .cell）で固定し、描画後に実寸を測って補正する。
const DEFAULT_ROW_HEIGHT = 24;
// 表示範囲の上下に余分に描画する行数（高速スクロール時のちらつき防止）
const OVERSCAN = 10;

interface RowProps {
  item: PreviewItem;
  index: number;
  selected: boolean;
  onRowClick: (index: number, e: React.MouseEvent) => void;
}

const Row = memo(function Row({ item, index, selected, onRowClick }: RowProps) {
  return (
    <tr
      className={[
        styles.row,
        item.is_changed ? styles.changed : "",
        selected ? styles.selected : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={(e) => onRowClick(index, e)}
    >
      <td className={styles.cell}>{item.original}</td>
      <td className={styles.cell}>{item.renamed}</td>
      <td className={styles.cell}>{item.folder}</td>
    </tr>
  );
});

export default function PreviewPanel(props: PreviewPanelProps) {
  const {
    items,
    loading,
    error,
    selectedPaths,
    onSelectionChange,
    columnWidths,
    onColumnWidthsChange,
  } = props;
  const anchorRef = useRef<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [rowHeight, setRowHeight] = useState(DEFAULT_ROW_HEIGHT);

  // items が変化したら、現在の items に存在しないパスを selectedPaths から間引く。
  useEffect(() => {
    if (selectedPaths.size === 0) return;
    const present = new Set(items.map((i) => i.path));
    let changed = false;
    const next = new Set<string>();
    for (const p of selectedPaths) {
      if (present.has(p)) next.add(p);
      else changed = true;
    }
    if (changed) onSelectionChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // スクロール領域の高さを追従する。
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 実際の行の高さを測って補正する（フォントやズーム率で CSS の想定とずれる場合に備える）。
  useLayoutEffect(() => {
    const row = tbodyRef.current?.querySelector<HTMLTableRowElement>(
      `tr.${styles.row}`,
    );
    if (!row) return;
    const h = row.getBoundingClientRect().height;
    if (h > 0 && Math.abs(h - rowHeight) > 0.5) setRowHeight(h);
  });

  // 行クリックのハンドラは参照を固定し、memo 化した Row が再描画されないようにする。
  // 最新の items / selectedPaths は ref 経由で読む。
  const latestRef = useRef({ items, selectedPaths, onSelectionChange });
  latestRef.current = { items, selectedPaths, onSelectionChange };

  const handleRowClick = useCallback((index: number, e: React.MouseEvent) => {
    const { items, selectedPaths, onSelectionChange } = latestRef.current;
    const path = items[index].path;
    if (e.shiftKey && anchorRef.current !== null) {
      const from = Math.min(anchorRef.current, index);
      const to = Math.max(anchorRef.current, index);
      const next = new Set<string>();
      for (let i = from; i <= to; i++) next.add(items[i].path);
      onSelectionChange(next);
    } else if (e.ctrlKey || e.metaKey) {
      const next = new Set(selectedPaths);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      onSelectionChange(next);
      anchorRef.current = index;
    } else {
      onSelectionChange(new Set([path]));
      anchorRef.current = index;
    }
  }, []);

  const handleWrapClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onSelectionChange(new Set());
      anchorRef.current = null;
    }
  };

  const selectAll = () => {
    onSelectionChange(new Set(items.map((i) => i.path)));
  };

  // ── カラムリサイズ ────────────────────────────────────────
  const startResize = (col: keyof PreviewColumnWidths, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = columnWidths[col];

    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      const newWidth = Math.max(MIN_COL_WIDTH, startWidth + delta);
      onColumnWidthsChange({ ...columnWidths, [col]: newWidth });
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  // ── 表示範囲の算出 ────────────────────────────────────────
  // ヘッダ（sticky）の分は OVERSCAN で吸収する。
  const total = items.length;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const last = Math.min(
    total,
    Math.ceil((scrollTop + viewportHeight) / rowHeight) + OVERSCAN,
  );
  const topPad = first * rowHeight;
  const bottomPad = (total - last) * rowHeight;

  const selectedCount = selectedPaths.size;
  const allSelected = items.length > 0 && selectedCount === items.length;

  return (
    <div className={styles.panel}>
      <div
        ref={wrapRef}
        className={styles.tableWrap}
        onClick={handleWrapClick}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <table className={styles.table}>
          <colgroup>
            {/* 動的なカラム幅のため inline style を使う（リサイズ機能の本質） */}
            {/* eslint-disable-next-line react/forbid-dom-props */}
            <col style={{ width: `${columnWidths.original}px` }} />
            {/* eslint-disable-next-line react/forbid-dom-props */}
            <col style={{ width: `${columnWidths.renamed}px` }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th className={styles.col}>
                <span className={styles.colLabel}>現在の名前</span>
                <span
                  className={styles.resizer}
                  onMouseDown={(e) => startResize("original", e)}
                  role="separator"
                  aria-label="現在の名前カラムの幅を調整"
                />
              </th>
              <th className={styles.col}>
                <span className={styles.colLabel}>新しい名前</span>
                <span
                  className={styles.resizer}
                  onMouseDown={(e) => startResize("renamed", e)}
                  role="separator"
                  aria-label="新しい名前カラムの幅を調整"
                />
              </th>
              <th className={styles.col}>
                <span className={styles.colLabel}>フォルダ</span>
              </th>
            </tr>
          </thead>
          <tbody ref={tbodyRef}>
            {topPad > 0 && (
              <tr className={styles.spacer} aria-hidden="true">
                {/* 仮想スクロールのスペーサー。高さは動的なため inline style を使う */}
                {/* eslint-disable-next-line react/forbid-dom-props */}
                <td colSpan={3} style={{ height: `${topPad}px` }} />
              </tr>
            )}
            {items.slice(first, last).map((item, offset) => {
              const i = first + offset;
              return (
                <Row
                  key={item.path}
                  item={item}
                  index={i}
                  selected={selectedPaths.has(item.path)}
                  onRowClick={handleRowClick}
                />
              );
            })}
            {bottomPad > 0 && (
              <tr className={styles.spacer} aria-hidden="true">
                {/* eslint-disable-next-line react/forbid-dom-props */}
                <td colSpan={3} style={{ height: `${bottomPad}px` }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className={styles.statusBar}>
        {error ? (
          <span className={styles.error}>エラー: {error}</span>
        ) : loading ? (
          <span>読み込み中...</span>
        ) : selectedCount > 0 ? (
          <span className={styles.statusGroup}>
            <span>
              {items.length} 件中 <strong>{selectedCount} 件</strong> 選択
            </span>
            {!allSelected && (
              <button
                type="button"
                className={styles.linkBtn}
                onClick={selectAll}
              >
                すべて選択
              </button>
            )}
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => onSelectionChange(new Set())}
            >
              選択解除
            </button>
          </span>
        ) : (
          <span>{items.length} 件</span>
        )}
      </div>
    </div>
  );
}
