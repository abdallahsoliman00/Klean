import { useStore } from '../../store';
import type { ToolPart } from '../../types';
import { CopyIcon, SpinnerIcon } from '../common/icons';
import { ToolRow } from './ToolRow';

/** "Copying <title> into the sandbox…", then "Copied <title> into the sandbox", with the path it went to. */
export function CopyCall({ part: p, running }: { part: ToolPart; running: boolean }) {
  const id = p.result?.artifactId || p.args?.id;
  const known = useStore((s) => s.chat?.artifacts.find((a) => a.id === id)?.title);
  const title = p.result?.title || known;
  return (
    <ToolRow icon={running ? <SpinnerIcon /> : <CopyIcon />}>
      <span className="t-text">
        {running ? 'Copying' : 'Copied'} {title ? <b className="t-name">{title}</b> : 'an artifact'} into the sandbox{running ? '…' : ''}
      </span>
      {!running && p.result?.path && <span className="t-aside">{p.result.path}</span>}
    </ToolRow>
  );
}
