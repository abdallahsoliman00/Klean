import { fileType } from '../../lib/fileTypes';
import { useStore } from '../../store';
import { artifactPanelOpen, shownArtifact } from '../../store/selectors';
import type { SavedArtifact } from '../../types';
import { FileIcon } from '../common/icons';

/** The files a command made, one chip each. A chip opens the version the command made; a deleted artifact's chip stays, struck through. */
export function OutputChips({ saved }: { saved: SavedArtifact[] }) {
  return (
    <ul className="out-chips" aria-label="Files it made">
      {saved.map((s) => (
        <li key={s.artifactId + '@' + s.version}>
          <OutputChip saved={s} />
        </li>
      ))}
    </ul>
  );
}

function OutputChip({ saved: { artifactId: id, title, version } }: { saved: SavedArtifact }) {
  const live = useStore((s) => s.chat?.artifacts.find((a) => a.id === id));
  const current = useStore((s) => {
    const shown = artifactPanelOpen(s) ? shownArtifact(s) : undefined;
    return shown?.id === id && (s.art.version ?? shown.version) === version;
  });
  const openArtifact = useStore((s) => s.openArtifact);
  const gone = !live;
  return (
    <button
      type="button"
      className={'out-chip' + (gone ? ' gone' : '') + (current ? ' current' : '')}
      disabled={gone}
      title={gone ? `${title} was deleted` : `Open ${title}, version ${version}`}
      onClick={(e) => openArtifact(id, e.currentTarget, version)}
    >
      <FileIcon type={fileType(title, live?.file?.mediaType)} />
      <span className="out-name">{title}</span>
      <span className="out-ver">{'v' + version}</span>
    </button>
  );
}
