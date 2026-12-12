import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { highlightBlock } from '../../lib/highlight';
import { commandFailure } from '../../lib/toolGroups';
import type { ToolPart, ToolResult } from '../../types';
import { CaretDownIcon, SpinnerIcon, TerminalIcon } from '../common/icons';
import { OutputChips } from './OutputChips';
import { ToolRow } from './ToolRow';

/** A command the model ran in its sandbox: one quiet line saying so, which opens a preview of the command, with a
    badge when it didn't end well, and a chip for each file it made. */
export function CommandCall({ part: p, running }: { part: ToolPart; running: boolean }) {
  const [open, setOpen] = useState(false);
  const command = p.args?.command;
  const result = running ? null : p.result;
  const badge = commandFailure(result);

  if (!command)
    return (
      <ToolRow icon={<SpinnerIcon />}>
        <span className="t-text">Writing a command…</span>
      </ToolRow>
    );
  return (
    <div className="cmd-call">
      <ToolRow icon={running ? <SpinnerIcon /> : <TerminalIcon />} open={open} onToggle={() => setOpen(!open)}>
        <span className="t-text">{running ? 'Running a command…' : 'Ran a command'}</span>
        {badge && <span className="cmd-badge">{badge}</span>}
      </ToolRow>
      {open && <CommandPreview command={command} result={result} failed={!!badge} />}
      {!!result?.artifacts?.length && <OutputChips saved={result.artifacts} />}
    </div>
  );
}

/** The command as code and, once it has ended, a button at the bottom that shows what it printed. */
function CommandPreview({ command, result, failed }: { command: string; result: ToolResult | null; failed: boolean }) {
  const [showOutput, setShowOutput] = useState(false);
  // highlight.js escapes its input, so its output is safe as HTML
  const html = useMemo(() => highlightBlock(command, 'bash'), [command]);
  const { stdout = '', stderr = '' } = result ?? {};
  return (
    <div className={'cmd' + (failed ? ' failed' : '')}>
      <pre className="cmd-line">
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
      {result && (
        <div className="cmd-foot">
          {stdout || stderr ? (
            <button type="button" className="cmd-toggle" aria-expanded={showOutput} onClick={() => setShowOutput(!showOutput)}>
              {showOutput ? 'Hide output' : 'Show output'}
              <CaretDownIcon />
            </button>
          ) : (
            <span className="cmd-none">No output</span>
          )}
        </div>
      )}
      {showOutput && <Output stdout={stdout} stderr={stderr} />}
    </div>
  );
}

/** What the command printed, scrolled to its end: that is where the result, or the error, usually is. */
function Output({ stdout, stderr }: { stdout: string; stderr: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, []);
  return (
    <pre className="cmd-out" ref={ref} tabIndex={0} aria-label="Output">
      {stdout}
      {stderr && <span className="t-stderr">{stderr}</span>}
    </pre>
  );
}
