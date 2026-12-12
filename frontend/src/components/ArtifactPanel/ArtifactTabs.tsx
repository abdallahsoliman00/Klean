import { useStore } from '../../store';
import type { ArtifactTab } from '../../store/artifacts';
import { Seg } from '../common/Seg';

const TABS: { id: ArtifactTab; label: string }[] = [
  { id: 'preview', label: 'Preview' },
  { id: 'code', label: 'Code' },
];

/** Preview / Code. Arrow keys switch between them. Hidden for artifacts with one view: code (only code) and reports (only pages). */
export function ArtifactTabs({ tab, hidden }: { tab: ArtifactTab; hidden: boolean }) {
  const setTab = useStore((s) => s.setArtifactTab);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setTab(tab === 'preview' ? 'code' : 'preview');
    // focus follows the selection once it has rendered
    const box = e.currentTarget;
    requestAnimationFrame(() => box.querySelector<HTMLElement>('.on')?.focus());
  };
  return (
    <Seg selected={tab} className="small" role="tablist" aria-label="View" hidden={hidden} onKeyDown={onKeyDown}>
      {TABS.map((t) => (
        <button key={t.id} role="tab" className={tab === t.id ? 'on' : ''} aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}>
          {t.label}
        </button>
      ))}
    </Seg>
  );
}
