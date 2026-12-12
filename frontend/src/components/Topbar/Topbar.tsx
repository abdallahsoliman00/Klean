import { SlidersIcon } from '../common/icons';
import { SwapText } from '../common/SwapText';
import { useStore } from '../../store';
import { SidebarToggle } from '../Sidebar/SidebarToggle';
import { ArtifactsButton } from './ArtifactsButton';
import { ContextButton } from './ContextButton';
import { ModelPill } from './ModelPill';

/** Sidebar toggle (while the sidebar is hidden), model, the chat's title, artifacts, context and chat settings. */
export function Topbar() {
  const openChatPanel = useStore((s) => s.openChatPanel);
  const title = useStore((s) => (s.chat?.messages.length ? s.chat.title : ''));
  return (
    <header className="topbar">
      <SidebarToggle className="topbar-toggle" />
      <ModelPill />
      <div className="topbar-title" aria-hidden="true">
        <SwapText text={title} />
      </div>
      <div className="spacer" />
      <ArtifactsButton />
      <ContextButton />
      <button className="icon-btn" aria-label="Chat settings" title="Chat settings" onClick={openChatPanel}>
        <SlidersIcon />
      </button>
    </header>
  );
}
