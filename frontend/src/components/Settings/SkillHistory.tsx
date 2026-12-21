import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { timeAgo } from '../../lib/dates';
import { getStore } from '../../store';
import type { Skill, SkillVersion } from '../../types';
import { CaretDownIcon } from '../common/icons';
import { SkillDiff } from '../common/SkillDiff';

interface Props {
  skillId: string;
  /** Whether the editor holds edits that restoring would replace. */
  dirty: boolean;
  restore(id: string, version: number): Promise<Skill>;
  onRestored(skill: Skill): void;
}

/** Every version of a skill, newest first: who saved it and when, what it changed, and Restore for the older ones. */
export function SkillHistory({ skillId, dirty, restore, onRestored }: Props) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<SkillVersion[] | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState<number | null>(null);

  const load = useCallback(() => {
    api.skills.versions(skillId).then(
      (list) => {
        setVersions(list);
        setError('');
      },
      (e: Error) => setError(e.message),
    );
  }, [skillId]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const ask = (v: SkillVersion) => {
    const { confirm, toast } = getStore();
    confirm({
      title: `Restore version ${v.version}?`,
      text: `The skill goes back to how it was then, as a new version, so nothing in its history is lost.${dirty ? ' Your unsaved edits here are replaced.' : ''}`,
      okLabel: 'Restore',
      ok: () =>
        void restore(skillId, v.version).then(
          (skill) => {
            toast(`Restored version ${v.version} of ${skill.name}`);
            setShown(null);
            onRestored(skill);
            load();
          },
          (e: Error) => toast(e.message),
        ),
    });
  };

  return (
    <section className="skill-history">
      <button type="button" className="sh-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        Version history
        <CaretDownIcon className="sh-caret" />
      </button>
      {open &&
        (error ? (
          <p className="sub problem">{error}</p>
        ) : !versions ? (
          <p className="sub loading">Loading…</p>
        ) : (
          <ol className="sh-list">
            {versions.map((v, i) => {
              const prev = versions[i + 1];
              const expanded = shown === v.version;
              return (
                <li key={v.version} className="sh-row">
                  <div className="sh-line">
                    <span className="sh-what">
                      <b>{`Version ${v.version}`}</b>
                      <span>{`${v.source === 'assistant' ? 'By the assistant' : 'By you'} · ${timeAgo(v.createdAt)}`}</span>
                    </span>
                    {i === 0 && <span className="sh-current">Current</span>}
                    <button type="button" className="btn small" aria-expanded={expanded} onClick={() => setShown(expanded ? null : v.version)}>
                      {prev ? 'Changes' : 'View'}
                    </button>
                    {i > 0 && (
                      <button type="button" className="btn small" onClick={() => ask(v)}>
                        Restore
                      </button>
                    )}
                  </div>
                  {expanded && <SkillDiff before={prev} after={v} />}
                </li>
              );
            })}
          </ol>
        ))}
    </section>
  );
}
