import type { ReactNode } from 'react';
import { launchData, telegram } from './api';

export function ExternalLink({href, className, children}: {href: string; className?: string; children: ReactNode}) {
  return <a href={href} className={className} target="_blank" rel="noopener noreferrer" onClick={event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !launchData()) return;
    const app = telegram();
    if (!app?.openLink) return;
    try {
      app.openLink(href);
      event.preventDefault();
    } catch {
      // The anchor can still open the source in a separate tab.
    }
  }}>{children}</a>;
}
