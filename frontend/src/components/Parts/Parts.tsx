import { partsOf } from '../../lib/parts';
import { groupParts } from '../../lib/toolGroups';
import type { Message, Part } from '../../types';
import { PartView } from './PartView';
import { ToolGroup } from './ToolGroup';

/** A finished message's prose and tool calls, in the order they happened. */
export function Parts({ message }: { message: Message }) {
  return (
    <div className="parts">
      <PartItems parts={partsOf(message)} />
    </div>
  );
}

/** The parts, with each run of sandbox calls or of web searches folded into one group. A group is keyed by its first call, so it keeps
    whether it is open while more calls join it. `caretAt` is the part that shows the streaming caret. */
export function PartItems({ parts, streaming, caretAt }: { parts: Part[]; streaming?: boolean; caretAt?: number }) {
  return groupParts(parts).map((item) =>
    item.kind === 'group' ? (
      <ToolGroup key={'group-' + item.parts[0].id} parts={item.parts} />
    ) : (
      <PartView key={item.part.type === 'tool' ? item.part.id : item.index} part={item.part} streaming={streaming} caret={item.index === caretAt} />
    ),
  );
}
