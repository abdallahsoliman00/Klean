import { Fragment, useRef, useState } from 'react';
import { FAVOURITES_SHOWN } from '../../config';
import { useReorderGlide } from '../../hooks/useReorderGlide';
import { useSlidingIndicator } from '../../hooks/useSlidingIndicator';
import { groupOf } from '../../lib/dates';
import { useStore } from '../../store';
import { selectedChatId } from '../../store/selectors';
import { CaretDownIcon } from '../common/icons';
import { ChatItem } from './ChatItem';

/** Chats matching the search: favourites first, then the rest newest first under date headings.
    Past FAVOURITES_SHOWN favourites, the rest fold away behind "Show more" (a search, or the open chat, shows them anyway).
    One highlight slides to the open chat, and starring a chat glides it into or out of Favourites. */
export function ChatList() {
  const chats = useStore((s) => s.chats);
  const query = useStore((s) => s.query);
  const activeId = useStore(selectedChatId);
  const [allFavourites, setAllFavourites] = useState(false);
  const list = useRef<HTMLElement>(null);
  const q = query.toLowerCase();
  const matching = chats.filter((c) => !q || c.title.toLowerCase().includes(q));
  const favourites = matching.filter((c) => c.favorite);
  const folding = !q && favourites.length > FAVOURITES_SHOWN;
  const shownFavourites = folding && !allFavourites ? favourites.filter((c, i) => i < FAVOURITES_SHOWN || c.id === activeId) : favourites;
  const hiddenCount = favourites.length - shownFavourites.length;
  const items = [...shownFavourites, ...matching.filter((c) => !c.favorite)];
  const groupFor = (c: (typeof chats)[number]) => (c.favorite ? 'Favourites' : groupOf(c.updatedAt));
  useSlidingIndicator(list, '.chat-item.active', `${activeId}|${items.map((c) => c.id).join()}`);
  useReorderGlide(list, shownFavourites.map((c) => c.id).join());

  const more = (
    <button className="fav-more" data-flip="fav-more" aria-expanded={allFavourites} onClick={() => setAllFavourites(!allFavourites)}>
      <CaretDownIcon />
      {allFavourites ? 'Show less' : `Show ${hiddenCount} more`}
    </button>
  );
  return (
    <nav className="chat-list slider" ref={list}>
      {!items.length && <div className="empty-list">{q ? `No chats match “${query}”.` : 'Your chats will show up here.'}</div>}
      {items.map((c, i) => {
        const group = groupFor(c);
        const first = i === 0 || groupFor(items[i - 1]) !== group;
        const lastFavourite = c.favorite && !items[i + 1]?.favorite;
        return (
          <Fragment key={c.id}>
            {first && (
              <div className="group-label" data-flip={'group:' + group}>
                {group}
              </div>
            )}
            <ChatItem chat={c} />
            {lastFavourite && folding && (allFavourites || hiddenCount > 0) && more}
          </Fragment>
        );
      })}
    </nav>
  );
}
