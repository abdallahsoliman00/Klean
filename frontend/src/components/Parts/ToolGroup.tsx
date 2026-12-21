import { useState } from 'react';
import { callFailed, groupLabel, isWebGroup, newestVersions, runningLabel } from '../../lib/toolGroups';
import type { ToolPart } from '../../types';
import { EyeIcon, PageIcon, SearchIcon, SpinnerIcon, TerminalIcon } from '../common/icons';
import { OutputChips } from './OutputChips';
import { ToolCall } from './ToolCall';
import { ToolRow } from './ToolRow';

/** Calls of one family that came one after another, folded into one line that sums them up ("Ran 3 commands, looked
    at a file", "Searched the web 4 times, read 2 pages"), with a chip for each file made. Opening it shows each call's own row. While the reply streams, the line
    counts the calls as they finish and says what the running one is doing. */
export function ToolGroup({ parts }: { parts: ToolPart[] }) {
  const [open, setOpen] = useState(false);
  const active = parts.find((p) => !p.status);
  const failures = parts.filter(callFailed).length;
  const label = groupLabel(parts);
  const made = newestVersions(parts.flatMap((p) => (p.status ? (p.result?.artifacts ?? []) : [])));
  const icon = active ? <SpinnerIcon /> : finishedIcon(parts);
  return (
    <div className={'tool-group' + (open ? ' open' : '')}>
      <ToolRow icon={icon} open={open} onToggle={() => setOpen(!open)}>
        <span className="t-text">{label || (active && runningLabel(active))}</span>
        {label && active && <span className="t-aside">{runningLabel(active)}</span>}
        {failures > 0 && (
          <span className="cmd-badge" title={failures === 1 ? 'One call went wrong' : `${failures} calls went wrong`}>
            {failures} failed
          </span>
        )}
      </ToolRow>
      {!open && made.length > 0 && <OutputChips saved={made} />}
      {open && (
        <div className="tgroup-body">
          {parts.map((p) => (
            <ToolCall key={p.id} part={p} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The group's icon: a terminal or a magnifier when it ran commands or searches, else an eye or a page. */
function finishedIcon(parts: ToolPart[]) {
  const did = (name: string) => parts.some((p) => p.name === name);
  if (isWebGroup(parts)) return did('web_search') ? <SearchIcon /> : <PageIcon />;
  return did('run_command') ? <TerminalIcon /> : <EyeIcon />;
}
