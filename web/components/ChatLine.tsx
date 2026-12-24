/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * One message in the chat dock (and on the Chat dock screen): the message, and
 * its menu for quoting and moderating.
 *
 * Drawn again only when something it shows changes. The page is redrawn for
 * every message, viewer count and song, and two hundred lines each time kept a
 * phone busy the whole while a chat was fast, on every tab.
 */
import React from 'react';
import { ChatMessageRow } from './ChatMessageRow';
import { MessageModMenu, type ModAsk } from './ModTools';
import type { WarnSettings } from './ChatWarnings';
import type { ChatLink } from './LinkCard';
import type { ChatMessage } from '../types';

/** What a line can set off: always the newest of each, without being drawn again for it. */
export interface LineActions {
  mention: (who: string) => void;
  open: (chat: ChatMessage) => void;
  link: (link: ChatLink) => void;
  moderate: ModAsk;
  quote: (quote: { text: string; by: string }) => Promise<any>;
}

interface Props {
  chat: ChatMessage;
  settings: any;
  warnings?: WarnSettings;
  /** Says one of your names: it stands out. */
  mentioned?: boolean;
  /** Kept in a ref: the page makes new functions every time it is drawn. */
  does: React.MutableRefObject<LineActions>;
  t: any;
}

/** The same settings, whatever functions came along with them: a line shows none of those. */
export function sameLook(a: any, b: any) {
  if (a === b) return true;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((k) => a[k] === b[k] || (typeof a[k] === 'function' && typeof b[k] === 'function'));
}

const Line = ({ chat, settings, warnings, mentioned = false, does, t }: Props) => (
  <div className={`group relative flex items-start gap-1 ${mentioned ? 'border-l-4 border-current-accent bg-current-accent/15' : ''}`} data-chat-line data-mentions={mentioned ? 'you' : undefined}>
    <div className="flex-1 min-w-0">
      <ChatMessageRow
        chat={chat}
        idx={0}
        settings={settings}
        t={t}
        onMention={(who) => does.current.mention(who)}
        onName={(of) => does.current.open(of)}
        onLink={(link) => does.current.link(link)}
        // The dock: nothing expires, since a message disappearing out from under
        // you while you read it would be a bug, and it speaks this device's language.
        // The chat on stream is a layer, drawn by the canvas with its own settings.
        autoHide={false}
        onStream={false}
        // Who is new, or back after a long time: said here, at the desk, and never on stream.
        arrivals
      />
    </div>
    <MessageModMenu chat={chat} ask={(payload) => does.current.moderate(payload)} warnings={warnings} saveQuote={(quote) => does.current.quote(quote)} t={t} />
  </div>
);

export const ChatLine = React.memo(Line, (was, now) => was.chat === now.chat && was.t === now.t && was.does === now.does
  && was.warnings === now.warnings && was.mentioned === now.mentioned && sameLook(was.settings, now.settings));
