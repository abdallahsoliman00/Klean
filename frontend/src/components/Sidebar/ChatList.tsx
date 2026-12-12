import { Fragment, useRef } from 'react';
import { useReorderGlide } from '../../hooks/useReorderGlide';
import { useSlidingIndicator } from '../../hooks/useSlidingIndicator';
import { groupOf } from '../../lib/dates';
import { useStore } from '../../store';
import { ChatItem } from './ChatItem';

/** Chats matching the search: favourites first, then the rest newest first under date headings.
    One highlight slides to the open chat, and starring a chat glides it into or out of Favourites. */
export function ChatList() {
  const chats = useStore((s) => s.chats);
  const query = useStore((s) => s.query);
  const activeId = useStore((s) => s.chat?.id);
  const list = useRef<HTMLElement>(null);
  const q = query.toLowerCase();
  const matching = chats.filter((c) => !q || c.title.toLowerCase().includes(q));
  const groupFor = (c: (typeof chats)[number]) => (c.favorite ? 'Favourites' : groupOf(c.updatedAt));
  const items = [...matching.filter((c) => c.favorite), ...matching.filter((c) => !c.favorite)];
  useSlidingIndicator(list, '.chat-item.active', `${activeId}|${items.map((c) => c.id).join()}`);
  useReorderGlide(
    list,
    items
      .filter((c) => c.favorite)
      .map((c) => c.id)
      .join(),
  );

  return (
    <nav className="chat-list slider" ref={list}>
      {!items.length && <div className="empty-list">{q ? `No chats match “${query}”.` : 'Your chats will show up here.'}</div>}
      {items.map((c, i) => {
        const group = groupFor(c);
        const first = i === 0 || groupFor(items[i - 1]) !== group;
        return (
          <Fragment key={c.id}>
            {first && (
              <div className="group-label" data-flip={'group:' + group}>
                {group}
              </div>
            )}
            <ChatItem chat={c} />
          </Fragment>
        );
      })}
    </nav>
  );
}
