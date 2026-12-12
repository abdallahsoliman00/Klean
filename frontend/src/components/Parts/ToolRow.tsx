import type { ReactNode } from 'react';
import { CaretDownIcon } from '../common/icons';

interface Props {
  icon: ReactNode;
  error?: boolean;
  /** Given together with onToggle, the line is a button that opens and closes something under it. */
  open?: boolean;
  onToggle?: () => void;
  children: ReactNode;
}

/** One line for a tool call: an icon, then what happened. */
export function ToolRow({ icon, error, open, onToggle, children }: Props) {
  const className = 'trow' + (error ? ' err' : '');
  if (!onToggle)
    return (
      <div className={className}>
        {icon}
        {children}
      </div>
    );
  return (
    <button type="button" className={className} aria-expanded={open} onClick={onToggle}>
      {icon}
      {children}
      <CaretDownIcon className="t-caret" />
    </button>
  );
}
