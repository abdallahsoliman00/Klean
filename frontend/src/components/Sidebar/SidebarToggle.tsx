import { SidebarIcon } from '../common/icons';
import { useStore } from '../../store';

/** Hides or shows the sidebar (Ctrl+B). It sits by the logo, and in the top bar while the sidebar is hidden. */
export function SidebarToggle({ className = '' }: { className?: string }) {
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  return (
    <button className={('icon-btn ' + className).trim()} aria-label="Toggle sidebar" title="Toggle sidebar (Ctrl+B)" onClick={toggleSidebar}>
      <SidebarIcon />
    </button>
  );
}
