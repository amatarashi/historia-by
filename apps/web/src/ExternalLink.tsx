import type { ReactNode } from 'react';
import { launchData, telegram } from './api';

export function telegramShareHref(link:string,message:string) {
  // Telegram clients can preserve '+' literally, so encode spaces as %20.
  return `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(message)}`;
}

export function ExternalLink({href, className, children, telegramShare=false}:
  {href:string;className?:string;children:ReactNode;telegramShare?:boolean}) {
  return <a href={href} className={className} target="_blank" rel="noopener noreferrer" onClick={event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !launchData()) return;
    const app = telegram();
    try {
      if (telegramShare && app?.openTelegramLink) app.openTelegramLink(href);
      else if (app?.openLink) app.openLink(href);
      else return;
      event.preventDefault();
    } catch {
      // The anchor can still open the link in a separate tab.
    }
  }}>{children}</a>;
}
