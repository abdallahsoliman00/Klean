import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { highlightBlock } from '../../lib/highlight';
import type { ToolPart, ToolResult } from '../../types';
import { ChevronIcon, SpinnerIcon, TerminalIcon } from '../common/icons';
import { OutputChips } from './OutputChips';
import { ToolRow } from './ToolRow';

/** "Writing a command…", "Running a command…", then "Ran a command", with a badge only when it didn't end well.
    The row opens a box with the command and, once it has ended, its output. The files it made show as chips under it. */
export function CommandCall({ part: p, running }: { part: ToolPart; running: boolean }) {
  const [open, setOpen] = useState(false);
  const command = p.args?.command;
  const result = running ? null : p.result;
  const badge = result ? failureBadge(result) : '';

  if (!command) {
    return (
      <ToolRow icon={<SpinnerIcon />}>
        <span className="t-text">Writing a command…</span>
      </ToolRow>
    );
  }
  return (
    <div className="tcmd">
      <button className="trow" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {running ? <SpinnerIcon /> : <TerminalIcon />}
        <span className="t-text">{running ? 'Running a command…' : 'Ran a command'}</span>
        {badge && <span className="t-badge">{badge}</span>}
        <ChevronIcon />
      </button>
      {open && <CommandBox command={command} result={result} failed={!!badge} />}
      {!!result?.artifacts?.length && <OutputChips saved={result.artifacts} />}
    </div>
  );
}

/** "Exit code 2", "Timed out", "Stopped (signal 9)", or "" when the command succeeded. */
function failureBadge({ exitCode, signal, timedOut }: ToolResult): string {
  if (timedOut) return 'Timed out';
  if (exitCode != null && exitCode !== 0) return `Exit code ${exitCode}`;
  if (exitCode == null && signal != null) return `Stopped (signal ${signal})`;
  return '';
}

/** The command, highlighted, and a footer that shows its output (scrolled to the end, where results and errors are). */
function CommandBox({ command, result, failed }: { command: string; result: ToolResult | null; failed: boolean }) {
  const [showOutput, setShowOutput] = useState(false);
  const out = useRef<HTMLPreElement>(null);
  // highlight.js escapes its input, so its output is safe as HTML
  const html = useMemo(() => highlightBlock(command, 'bash'), [command]);
  useLayoutEffect(() => {
    if (showOutput && out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [showOutput]);
  const { stdout = '', stderr = '' } = result ?? {};

  return (
    <div className={'cmd-box' + (failed ? ' failed' : '')}>
      <pre className="cmd-code">
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
      {result && (
        <div className="cmd-foot">
          {stdout || stderr ? (
            <button type="button" className="cmd-toggle" aria-expanded={showOutput} onClick={() => setShowOutput(!showOutput)}>
              {showOutput ? 'Hide output' : 'Show output'}
              <ChevronIcon />
            </button>
          ) : (
            <span className="cmd-none">No output</span>
          )}
        </div>
      )}
      {showOutput && (
        <pre className="cmd-out" ref={out} tabIndex={0} aria-label="Output">
          {stdout}
          {stderr && <span className="t-stderr">{stderr}</span>}
        </pre>
      )}
    </div>
  );
}
