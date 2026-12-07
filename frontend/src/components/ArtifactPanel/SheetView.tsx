import { useRef, useState } from 'react';
import { SHEET_CELL_TOOLTIP_CHARS, SHEET_PREVIEW_LIMITS } from '../../config';
import type { SheetPreview } from '../../types';

/** A1, B1…: the column letters of a zero-based index. */
export function columnName(i: number): string {
  let name = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Numbers, money, percentages and the like read best right-aligned. */
const NUMERIC = /^[(+-]?[$€£¥]?\s?\d[\d,]*(\.\d+)?(e[+-]?\d+)?\s?%?\)?$/i;

const LIMITS_NOTE = `Showing the first ${SHEET_PREVIEW_LIMITS.rows.toLocaleString('en-US')} rows and ${SHEET_PREVIEW_LIMITS.cols} columns. Download the file to see the rest.`;

/** A workbook's sheets as a grid: column letters and row numbers that stay in view, and a tab per sheet. */
export function SheetView({ preview }: { preview: SheetPreview }) {
  const [index, setIndex] = useState(0);
  const tabs = useRef<HTMLDivElement>(null);
  const sheets = preview.sheets;
  if (!sheets.length) return <div className="art-loading">This workbook has no sheets.</div>;
  const sheet = sheets[Math.min(index, sheets.length - 1)];
  const cols = Math.max(0, ...sheet.rows.map((r) => r.length));

  const pick = (i: number) => {
    setIndex(i);
    requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    pick((index + step + sheets.length) % sheets.length);
  };

  return (
    <div className="wb">
      {sheet.truncated && <div className="wb-note">{LIMITS_NOTE}</div>}
      {/* a new key per sheet: switching starts at A1 */}
      <div className="wb-scroll" key={index} tabIndex={0} role="tabpanel" aria-label={sheet.name}>
        <table className="wb-grid">
          <thead>
            <tr>
              <th className="corner" />
              {Array.from({ length: cols }, (_, c) => (
                <th key={c} scope="col">
                  {columnName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, r) => (
              <tr key={r}>
                <th scope="row">{r + 1}</th>
                {Array.from({ length: cols }, (_, c) => {
                  const v = row[c] ?? '';
                  return (
                    <td key={c} className={NUMERIC.test(v) ? 'num' : undefined} title={v.length > SHEET_CELL_TOOLTIP_CHARS ? v : undefined}>
                      {v}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="wb-tabs" role="tablist" aria-label="Sheets" ref={tabs} onKeyDown={onKeyDown}>
        {sheets.map((s, i) => (
          <button key={i} type="button" role="tab" aria-selected={i === index} tabIndex={i === index ? 0 : -1} onClick={() => pick(i)}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}
