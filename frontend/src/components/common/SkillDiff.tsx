import { DIFF_CONTEXT_LINES } from '../../config';
import { diffLines, foldUnchanged } from '../../lib/lineDiff';
import type { SkillText } from '../../types';
import './SkillDiff.css';

/** One skill against another, as a change: the new name and description, and the instructions line by line. With no
    `before`, the skill is new and is shown whole. */
export function SkillDiff({ before, after }: { before?: SkillText; after: SkillText }) {
  if (!before) {
    return (
      <div className="sdiff">
        <p className="sd-desc" dir="auto">
          {after.description}
        </p>
        <pre className="sd-text" dir="auto">
          {after.instructions}
        </pre>
      </div>
    );
  }
  const renamed = before.name !== after.name;
  const described = before.description !== after.description;
  const instructed = before.instructions !== after.instructions;
  return (
    <div className="sdiff">
      {renamed && (
        <p className="sd-field">
          <span className="sd-label">Name</span>
          <del>{before.name}</del> <ins>{after.name}</ins>
        </p>
      )}
      {described && (
        <div className="sd-field">
          <span className="sd-label">Description</span>
          <del dir="auto">{before.description}</del>
          <ins dir="auto">{after.description}</ins>
        </div>
      )}
      {instructed && <LineDiff before={before.instructions} after={after.instructions} />}
      {!renamed && !described && !instructed && <p className="sd-same">No changes.</p>}
    </div>
  );
}

function LineDiff({ before, after }: { before: string; after: string }) {
  const items = foldUnchanged(diffLines(before, after), DIFF_CONTEXT_LINES);
  return (
    <div className="sd-lines">
      {items.map((item, i) =>
        item.kind === 'skip' ? (
          <div key={i} className="sd-line skip">
            {`${item.count} unchanged ${item.count === 1 ? 'line' : 'lines'}`}
          </div>
        ) : (
          <div key={i} className={'sd-line ' + item.kind} dir="auto">
            <span className="sd-mark" aria-label={item.kind === 'add' ? 'Added' : item.kind === 'del' ? 'Removed' : undefined}>
              {item.kind === 'add' ? '+' : item.kind === 'del' ? '−' : ''}
            </span>
            {item.text || ' '}
          </div>
        ),
      )}
    </div>
  );
}
