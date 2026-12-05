import { useState } from 'react';
import type { ToolPart } from '../../types';
import { ChevronIcon, SpinnerIcon, TerminalIcon } from '../common/icons';
import { ToolRow } from './ToolRow';

/** "Running `ls`…", then "Ran `ls`" with how it ended, which expands into its output. */
export function CommandCall({ part: p, running }: { part: ToolPart; running: boolean }) {
  const [open, setOpen] = useState(false);
  const command = <code>{p.args?.command || ''}</code>;
  if (running) {
    return (
      <ToolRow icon={<SpinnerIcon />}>
        <span className="t-text">Running {command}…</span>
      </ToolRow>
    );
  }
  const { stdout = '', stderr = '', exitCode, signal } = p.result ?? {};
  const ended = exitCode != null ? `exit ${exitCode}` : signal != null ? `killed (signal ${signal})` : '';
  return (
    <div className="tsearch">
      <button className="trow" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <TerminalIcon />
        <span className="t-text">Ran {command}</span>
        <span className="t-aside">{ended}</span>
        <ChevronIcon />
      </button>
      {open && (
        <pre className="t-output">
          {stdout}
          {stderr && <span className="t-stderr">{stderr}</span>}
          {!stdout && !stderr && <span className="t-stderr">No output</span>}
        </pre>
      )}
    </div>
  );
}
