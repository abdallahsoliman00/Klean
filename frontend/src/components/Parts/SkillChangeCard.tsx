import { useState } from 'react';
import { api } from '../../api';
import { getStore, useStore } from '../../store';
import type { SkillText, ToolPart } from '../../types';
import { SkillIcon, SpinnerIcon } from '../common/icons';
import { SkillDiff } from '../common/SkillDiff';
import { ToolRow } from './ToolRow';
import './SkillChangeCard.css';

/** The model proposed a new skill (create_skill) or a change to one (edit_skill). While it waits: the change, with
    Approve and Reject. Afterwards: a line saying what became of it, which opens the change, and Revert once saved. */
export function SkillChangeCard({ part: p, running }: { part: ToolPart; running: boolean }) {
  const r = p.result;
  const isNew = p.name === 'create_skill';
  if (running || !r?.after) {
    const name = p.args?.name;
    return (
      <ToolRow icon={<SpinnerIcon />}>
        <span className="t-text">
          {isNew ? 'Writing a skill' : 'Drafting a change to'} {name ? <code>{name}</code> : isNew ? '' : 'a skill'}…
        </span>
      </ToolRow>
    );
  }
  if (p.status === 'pending') return <SkillProposal part={p} before={r.before} after={r.after} />;
  return <SkillDecided part={p} before={r.before} after={r.after} />;
}

interface Change {
  part: ToolPart;
  before?: SkillText;
  after: SkillText;
}

function SkillProposal({ part, before, after }: Change) {
  const send = useStore((s) => s.send);
  const decide = (approved: boolean) => {
    if (!getStore().streaming) void send({ answer: { callId: part.id, approved } });
  };
  return (
    <div className="skc">
      <div className="skc-head">
        <SkillIcon />
        <span>
          {before ? 'Change to ' : 'New skill '}
          <code>{before?.name ?? after.name}</code>
        </span>
      </div>
      <p className="skc-how">
        {before ? 'The assistant suggests changing this skill.' : 'The assistant suggests saving this as a skill it can use in later chats.'} Nothing is saved until
        you approve.
      </p>
      <SkillDiff before={before} after={after} />
      <div className="skc-foot">
        <button className="btn primary" type="button" onClick={() => decide(true)}>
          {before ? 'Approve change' : 'Save skill'}
        </button>
        <button className="btn" type="button" onClick={() => decide(false)}>
          Reject
        </button>
        <span className="skc-hint">Or keep chatting to leave it unsaved.</span>
      </div>
    </div>
  );
}

/** How a decided change is said: before the skill's name, and beside it. */
function summary(decision: string | undefined, isNew: boolean, version?: number): [string, string] {
  if (decision === 'approved') return isNew ? ['Created skill', ''] : ['Updated skill', version ? `v${version}` : ''];
  if (decision === 'rejected') return [isNew ? 'Rejected the new skill' : 'Rejected a change to', 'Not saved'];
  return [isNew ? 'Didn’t save the new skill' : 'Didn’t save a change to', 'Skipped'];
}

function SkillDecided({ part: p, before, after }: Change) {
  const [open, setOpen] = useState(false);
  const [reverted, setReverted] = useState(false);
  const r = p.result!;
  const approved = r.decision === 'approved';
  const [said, aside] = summary(r.decision, !before, r.version);
  const name = approved || !before ? after.name : before.name;
  return (
    <div className="skc-done">
      <div className="skc-line">
        <ToolRow icon={<SkillIcon />} open={open} onToggle={() => setOpen(!open)}>
          <span className="t-text">
            {said} <code>{name}</code>
          </span>
          {(reverted || aside) && <span className="t-aside">{reverted ? 'Reverted' : aside}</span>}
        </ToolRow>
        {approved && !reverted && r.skillId && (
          <button className="btn small skc-revert" type="button" onClick={() => revert(r.skillId!, after.name, !before, r.version ?? 1, () => setReverted(true))}>
            Revert
          </button>
        )}
      </div>
      {open && (
        <div className="skc-body">
          <SkillDiff before={before} after={after} />
        </div>
      )}
    </div>
  );
}

/** Undoes an approved change, after asking: a new skill is deleted; a changed one goes back to the version before the
    change, as a new version, so nothing is lost from its history. */
async function revert(id: string, name: string, isNew: boolean, version: number, done: () => void) {
  const { confirm, toast } = getStore();
  const attempt = (act: () => Promise<void>) => () => void act().catch((e: Error) => toast(e.message));
  if (isNew) {
    return confirm({
      title: `Delete ${name}?`,
      text: 'This undoes creating the skill. The assistant can no longer use it.',
      okLabel: 'Delete',
      ok: attempt(async () => {
        await api.skills.remove(id);
        toast(`Deleted ${name}`);
        done();
      }),
    });
  }
  let current;
  try {
    current = (await api.skills.list()).find((s) => s.id === id);
  } catch (e) {
    return toast((e as Error).message);
  }
  if (!current) return toast(`${name} has been deleted, so there is nothing to revert.`);
  const later = current.version - version;
  confirm({
    title: `Revert ${current.name}?`,
    text:
      (later > 0
        ? `It has changed ${later === 1 ? 'once' : `${later} times`} since. Reverting takes it back to before this change and undoes those too. `
        : 'It goes back to how it was before this change. ') + 'Every version stays in its history in Settings, so you can restore this one later.',
    okLabel: 'Revert',
    ok: attempt(async () => {
      const restored = await api.skills.restore(id, version - 1);
      toast(`Reverted ${restored.name}`);
      done();
    }),
  });
}
