
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
*/
import React, { useRef, useState } from 'react';
import { insertAtCursor } from '../../utils';
import { ChatMessage, ThemeConfig } from '../../types';
import { Button } from '../Button';
import { Layout, Loader2, MessageSquare, Send, SlidersHorizontal, WifiOff, Smile } from 'lucide-react';
import { EmojiPicker } from '../EmojiPicker';
import { ChatStyle } from '../ChatMessageRow';
import { SendBox, SendBoxSuggest } from '../SendBox';
import { ChatFilterBar, ChatFilterButton, ChatFilterEmpty, useChatFilter } from '../ChatFilter';
import { ChatDockSettings } from '../ChatDockSettings';
import { ChatModes, AutomodQueue } from '../ModTools';

/**
 * The chat dock's own screen: its settings, and a working copy of the dock.
 *
 * Only the dock. The chat on stream is a layer on a layout now, with its
 * settings on the Overlays screen beside the layout it is part of, so this
 * screen no longer has a second surface to switch between.
 */
interface ChatDockViewProps {
  /** Moderating Twitch chat from here (components/ModTools.tsx): what AutoMod holds, and the way to ask the server. */
  modTools?: { held: any[]; ask: (payload: any) => Promise<any>; panic?: any; askPanic?: (op: string) => Promise<any> };
  /** The dock's whole set of chat settings, as the server holds them. */
  chat: Record<string, any>;
  /** Change one or more of them. */
  patchChat: (patch: Record<string, any>) => void;
  dockUrl: string;
  twitchStatus: string;
  tiktokStatus: string;

  discordStatus: string;
  /** YouTube's, so a stream on YouTube alone is not "nothing connected". */
  youtubeStatus?: string;
  /** Whether a message can go anywhere now (App works it out with the dock's). */
  canSend?: boolean;
  chatMessages: ChatMessage[];
  senderRole: 'main' | 'bot';
  /** Where the box sends — Twitch, YouTube or both — once YouTube is signed in. */
  sendToPicker?: React.ReactNode;
  setSenderRole: (role: 'main' | 'bot') => void;
  twitchBotStatus: string;
  twitchUser: any;
  messageInput: string;
  setMessageInput: (val: string) => void;
  /** What the box suggests from, as the dock's does. */
  sendSuggest: SendBoxSuggest;
  /** The chat's filter, the same one the dock has. */
  chatFilter: ReturnType<typeof useChatFilter>;
  handleSendMessage: () => void;
  renderChatMessageHelper: (chat: ChatMessage) => React.ReactNode;
  setView: (view: any) => void;
  activeTheme: ThemeConfig;
  /** Why the last message typed here did not go, or ''. */
  sendError?: string;
  t: any;
}


export const ChatDockView: React.FC<ChatDockViewProps> = ({
  chat, patchChat,
  dockUrl,
  twitchStatus, tiktokStatus, discordStatus,
  chatMessages,
  senderRole, setSenderRole, sendToPicker,
  twitchBotStatus, twitchUser, modTools,
  messageInput, setMessageInput, sendSuggest, chatFilter,
  handleSendMessage, youtubeStatus, canSend,
  renderChatMessageHelper,
  setView,
  activeTheme,
  sendError,
  t
}) => {
  const [pickerState, setPickerState] = useState<{ open: boolean, top: number, left: number } | null>(null);

  const handlePickerOpen = (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();

      // Keep the picker on screen. It is 320x400, and anchoring it to the
      // button's left edge pushed it off the right side of a narrow dock, so
      // clamp both axes and fall back to opening downwards if there is no room
      // above.
      const W = 320, H = 400, M = 8;

      let top = rect.top - H - M;
      if (top < M) top = Math.min(rect.bottom + M, window.innerHeight - H - M);
      top = Math.max(M, top);

      let left = rect.left;
      if (left + W > window.innerWidth - M) left = window.innerWidth - W - M;
      left = Math.max(M, left);

      setPickerState({ open: true, top, left });
  };

  // Where the cursor is, not on the end.
  const inputRef = useRef<HTMLInputElement | null>(null);
  const handleEmojiSelect = (emoji: string) => {
      setMessageInput(insertAtCursor(inputRef.current, messageInput, emoji));
  };

  return (
    <div className="animate-fade-in h-[calc(100dvh-12rem)] flex flex-col md:flex-row gap-6 relative">
      {/* Picker Portal */}
      {pickerState && (
          <>
            <div className="fixed inset-0 z-[9990] bg-transparent" onClick={() => setPickerState(null)} />
            <EmojiPicker t={t} 
                style={{ top: pickerState.top, left: pickerState.left }}
                onSelect={handleEmojiSelect}
                onClose={() => setPickerState(null)}
            />
          </>
      )}

      <aside className="w-full md:w-80 xl:w-96 flex-shrink-0 flex flex-col gap-6 md:h-full">
        <div className={`glass-panel p-6 rounded-3xl flex flex-col h-full border ${activeTheme.borderClass} ${activeTheme.panelClass} overflow-hidden`}>
          <div className="ss-winbar hidden"><SlidersHorizontal size={14} /><span>DOCK.CFG // {t.settings} 設定</span></div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ChatDockSettings values={chat} patch={patchChat} dockUrl={dockUrl} t={t} />
          </div>
        </div>
      </aside>
      <div className={`flex-1 flex flex-col glass-panel rounded-3xl overflow-hidden border ${activeTheme.borderClass} relative ${activeTheme.id === 'light' ? 'bg-white' : 'bg-zinc-950/20'} min-h-[400px] transition-all`} data-dock-style={chat.dockStyle === 'minimal' ? 'minimal' : 'regular'} data-dock-page="preview"> <div className="ss-winbar ss-winbar--flush hidden"><MessageSquare size={14} /><span>CHAT.LOG // {t.ssAllPlatforms || 'All platforms'} チャット</span></div> {/* Minimal's bar, after the regular one: that one is shown by being the panel's first child. */} <div className="ss-min-bar hidden" aria-hidden="true"><i /><span>SS-APP // {t.ssDockWord || 'Dock'} · ドック</span><b /></div> <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col-reverse relative" style={{ gap: `${chat.messageGap || 0}px` }}> {<ChatStyle settings={chat} />} {twitchStatus === 'disconnected' && tiktokStatus === 'disconnected' && discordStatus === 'disconnected' && youtubeStatus !== 'connected' ? (<div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center animate-fade-in"> <div className="w-16 h-16 bg-zinc-900 rounded-full flex items-center justify-center mb-6 border border-zinc-800 text-zinc-500"> <WifiOff size={32} /> </div> <h3 className="text-xl font-extrabold mb-2 uppercase tracking-tight">{t.platformsDisconnected}</h3> <p className="text-xs text-zinc-500 max-w-xs mb-8">{t.connectToStart}</p> <Button icon={<Layout size={16} />} onClick={() => setView('gallery')}> {t.connectPlatforms} </Button> </div>) : chatMessages.length === 0 ? (<div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center animate-fade-in"> <Loader2 className="w-8 h-8 text-current-accent animate-spin mb-4" /> <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">{t.noMessages}</p> </div>) : chatFilter.on && chatFilter.shown.length === 0 ? <ChatFilterEmpty t={t} /> : (chatFilter.shown.map((chat) => renderChatMessageHelper(chat)))} </div> {(<div className={`relative min-h-24 border-t ${activeTheme.borderClass} p-4 flex flex-col bg-zinc-900/10`}> <ChatFilterBar state={chatFilter} t={t} /> {modTools && <div className="mb-2"><AutomodQueue held={modTools.held} ask={modTools.ask} t={t} /></div>} <div className="flex flex-wrap items-center justify-between gap-y-1 px-2 mb-1.5"> <span className="order-last ml-auto flex items-center gap-1"><ChatFilterButton state={chatFilter} t={t} />{modTools && <ChatModes ask={modTools.ask} t={t} panic={modTools.panic} askPanic={modTools.askPanic} />}</span> <div className="flex flex-wrap items-center gap-2 min-w-0"> <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 opacity-60">{t.sendingAs}:</span> {twitchBotStatus === 'connected' ? (<div className="flex bg-zinc-900/80 p-0.5 rounded-lg border border-zinc-800 shadow-sm"> <button onClick={() => setSenderRole('main')} className={`px-3 py-1 rounded-md text-[7px] font-black uppercase tracking-widest transition-all ${senderRole === 'main' ? 'bg-current-accent text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}> {t.mainAccount} </button> <button onClick={() => setSenderRole('bot')} className={`px-3 py-1 rounded-md text-[7px] font-black uppercase tracking-widest transition-all ${senderRole === 'bot' ? 'bg-blue-600 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}> {t.botAccount} </button> </div>) : (<span className={`text-[8px] font-black uppercase tracking-widest text-current-accent opacity-60`}> {t.mainAccount} {twitchUser?.display_name ? `(${twitchUser.display_name})` : ''} </span>)} {sendToPicker} </div> </div> {sendError && <p role="alert" className="px-2 mb-1.5 text-[10px] font-bold leading-snug text-red-400">{sendError}</p>} <div className="flex gap-2 flex-1 items-stretch"> <div className="flex-1 bg-zinc-900/50 rounded-xl border border-zinc-800 flex items-center px-4 pr-1 relative"> <SendBox boxRef={inputRef} value={messageInput} setValue={setMessageInput} onSend={handleSendMessage} from={sendSuggest} t={t} placeholder={canSend ? t.typeGlobal : t.connectToStart} disabled={!canSend} className="bg-transparent border-none outline-none w-full text-xs font-bold text-zinc-400 disabled:opacity-50 pr-8" /> <button onClick={handlePickerOpen} className="p-2 text-zinc-500 hover:text-white transition-colors" title={t.addEmoji || 'Add emoji'}> <Smile size={14} /> </button> </div> <Button onClick={handleSendMessage} icon={<Send size={16} />} className="font-extrabold px-4 sm:px-6 h-full" disabled={!canSend || !messageInput.trim()}> <span className="hidden xs:inline">{t.send}</span> </Button> </div> </div>)} </div>
    </div>
  );
};
