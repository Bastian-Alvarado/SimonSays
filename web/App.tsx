/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
*/
import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { VERSION } from '../shared/version.js';
import { 
  Layout, Package, MessageSquare, ListOrdered, MessageCircleQuestion, Menu, X, Terminal, Share2, Zap, Monitor, Bell, Settings as SettingsIcon, GitBranch, ShieldCheck, Tag, 
  Wifi, WifiOff, LogOut, Send, Bot, User, Check, Eye, EyeOff, Ghost, Link as LinkIcon, Loader2, Copy, ExternalLink,
  HelpCircle, Info, AlertTriangle, List, ChevronDown, Shield, Trash2, Clock, MousePointerClick, DoorOpen, GripHorizontal, Trophy, Newspaper, Coins, History
, Smile, LayoutGrid, Sword, Gem, Star, Video, Radio, Layers, Gamepad2, Palette, Users, BarChart3, Gift, Headphones, Megaphone, Mic, Music, Speech, Sparkles, Inbox, Cast, BookOpen, Tv, Globe2, Hash, Swords, Network, MessageSquareQuote
, SlidersHorizontal, Volume2, ShieldAlert } from 'lucide-react';
import { specIndex, NavSections, StatusRow, NavSearch, SearchButton, ScreenTabs, PhoneBar, type NavSection, type SearchEntry } from './components/NavMenu';
import { useReloadAfterUpdate } from './components/UpdatesPanel';
import { FirstRun } from './components/FirstRun';
import { formatLayout } from '../shared/layout-formats.js';
import { Button } from './components/Button';
import { NotFoundPage } from './components/NotFoundPage';
import { SignInPage } from './components/SignInPage';
import { ChatModes, AutomodQueue } from './components/ModTools';
import { PanicBar } from './components/PanicBar';
import { beginKeep, keepIfDue } from './keepCopy';
import { ViewerCard } from './components/ViewerCard';
import { pageLink, setLinkKey } from './page-link';

/** Back from Twitch's sign-in page with a token for signing in (components/SignInPage.tsx), read once as the page loads. */
/**
 * The streamer's own screens, which a moderator does not see (2.0.0): the
 * connections — their accounts — the PNGtuber and pixel avatar editors (the
 * avatars still show in the overlays), and the Guides, which are for setting
 * the app up.
 */
const MOD_HIDDEN_VIEWS = new Set<AppView>(['gallery', 'guides', 'pngtuber', 'pixel-avatars', 'moderators']);

const FINISHING_SIGN_IN = typeof window !== 'undefined' && /(?:^|&)state=signin/.test(`${window.location.hash.slice(1)}&${window.location.search.slice(1)}`);
import { EmojiPicker } from './components/EmojiPicker';
import { Omnibar } from './components/Omnibar';
import { TallOmnibar } from './components/TallOmnibar';
import { Countdown, countdownFor } from './components/Countdown';
import { ViewerCount } from './components/ViewerCount';
import { Stopwatch } from './components/Stopwatch';
import { OmnibarBarPicker } from './components/OmnibarBarPicker';
import { ProfileSwitcher } from './components/ProfileSwitcher';
import { LinkNotice } from './components/LinkNotice';
import { LinkCard, type ChatLink } from './components/LinkCard';
import { DockDevice, type Device } from './components/DockDevice';
import { DEVICE_KEY, cleanDevice, shownTabs, sizedChat } from '../shared/dock-device.js';
import { useMentions } from './hooks/useMentions';
import { DockNotice } from './components/DockNotice';
import { GuardBar } from './components/StreamGuard';
import { ChatLine, type LineActions } from './components/ChatLine';
import { AppView, Command, StreamAction, ActionStep, ActionTrigger, TriggerCategory, TriggerType, ActionStepType, AlertConfig, ActiveAlert, AlertType, ChatMessage } from './types';
import { THEMES, TRANSLATIONS, CHAT_THEMES, CHAT_RANKS } from './constants';
import { liveLayout } from '../shared/live-layout.js';
import { moveInTree } from '../shared/list-order.js';
import { DEFAULT_CHAT_TRIGGER } from '../shared/chat-match.js';
import { pngtuberFaceNames } from '../shared/avatar.js';
import { parseMessageWithEmotes, getRgbValues, insertAtCursor, safeJSONParse } from './utils';

// Import "The Brain"
import { useStreamSystem } from './hooks/useStreamSystem';

// Import Views
import { CommandEditorModal } from './components/CommandEditorModal';
import { DockDeck } from './components/DockDeck';
import { deckLive } from './deckLive';
import { DockPlan } from './components/DockPlan';
import { DockQuestions } from './components/DockQuestions';
import { SongList } from './components/SongList';
import { SpeechBar } from './components/SpeechBar';
import { AdBar } from './components/AdBar';
import { RedemptionQueue } from './components/TwitchRewards';
import { EventFeed } from './components/EventFeed';

/**
 * When the last YouTube message arrived, from the chat already on screen: the
 * server says what the connection is doing, and this says whether anything
 * has actually come through it.
 */
const lastYoutubeMessageAt = (messages: any[]) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.platform === 'youtube') return Number(messages[i].at) || 0;
  }
  return 0;
};
import { SendToPicker } from './components/SendToPicker';
import { refusalWords, fill } from './words';
import { DockTabs, DockTab } from './components/DockTabs';
import { DockMixer } from './components/DockMixer';
import { ScreenControls, HoldAwake, isTouchScreen } from './components/ScreenControls';
import { useSideways } from './hooks/useSideways';
import { relinkFonts } from './hooks/useCustomFonts';
import { DockPlayer } from './components/DockPlayer';
import { DockStreamInfo } from './components/DockStreamInfo';
import { DockBelow } from './components/DockBelow';
import type { GuidesTab } from './components/views/GuidesView';
/** The guides module, fetched by the dashboard when it opens (see `guides` below). */
type GuidesModule = typeof import('../shared/guides.js');
import { ChatMessageRow, ChatStyle, PlatformMark } from './components/ChatMessageRow';
import { SendBox } from './components/SendBox';
import { useChatFilter, ChatFilterButton, ChatFilterBar, ChatFilterEmpty } from './components/ChatFilter';
import { bareName } from '../shared/send-suggest.js';
import { AlertOverlay } from './components/AlertOverlay';
import { CanvasStage } from './components/CanvasStage';
import { SpotifyPlayer, SpotifyIcon as SpotifyIconComponent } from './components/SpotifyPlayer'; // Import Player for standalone mode

/*
  The dashboard's screens, loaded when the dashboard opens one rather than
  with the page. Every page OBS shows — the canvas, the alerts, the dock —
  is this same app, and before this each one downloaded every screen of the
  dashboard too: one 2.9 MB script for a page that draws a chat. The
  dashboard fetches the rest in the background once it is up (SCREENS),
  so moving between screens there stays instant.
*/
const SCREENS: Array<() => Promise<unknown>> = [];

/** What a screen shows for the moment it takes to arrive. */
const ScreenLoading = ({ t }: { t: any }) => (
  <div className="flex items-center justify-center gap-2 py-24 text-xs text-zinc-500" data-screen-loading>
    <Loader2 size={16} className="animate-spin" /> {t.screenLoading || 'Loading…'}
  </div>
);
/** A screen loaded on first use, typed as the screen it is, so its props are checked as before. */
function screen<M, K extends keyof M>(load: () => Promise<M>, name: K): M[K] {
  SCREENS.push(load);
  return lazy(() => load().then((m) => ({ default: m[name] as any }))) as unknown as M[K];
}
const ViewersView = screen(() => import('./components/views/ViewersView'), 'ViewersView');
const CountdownView = screen(() => import('./components/views/CountdownView'), 'CountdownView');
const TimerView = screen(() => import('./components/views/TimerView'), 'TimerView');
const OmnibarView = screen(() => import('./components/views/OmnibarView'), 'OmnibarView');
const LayoutsView = screen(() => import('./components/views/LayoutsView'), 'LayoutsView');
const AlertsView = screen(() => import('./components/views/AlertsView'), 'AlertsView');
const DashboardView = screen(() => import('./components/views/DashboardView'), 'DashboardView');
const SettingsView = screen(() => import('./components/views/SettingsView'), 'SettingsView');
const RoadmapView = screen(() => import('./components/views/RoadmapView'), 'RoadmapView');
const ModeratorsView = screen(() => import('./components/views/ModeratorsView'), 'ModeratorsView');
const CommunityView = screen(() => import('./components/views/CommunityView'), 'CommunityView');
const StudioView = screen(() => import('./components/views/StudioView'), 'StudioView');
const DockActionsView = screen(() => import('./components/views/DockActionsView'), 'DockActionsView');
const ActionsView = screen(() => import('./components/views/ActionsView'), 'ActionsView');
const ConnectionsView = screen(() => import('./components/views/ConnectionsView'), 'ConnectionsView');
const TagsView = screen(() => import('./components/views/TagsView'), 'TagsView');
const ChatDockView = screen(() => import('./components/views/ChatDockView'), 'ChatDockView');
const PlanView = screen(() => import('./components/views/PlanView'), 'PlanView');
const GameView = screen(() => import('./components/views/GameView'), 'GameView');
const PeopleView = screen(() => import('./components/views/PeopleView'), 'PeopleView');
const LibraryView = screen(() => import('./components/views/LibraryView'), 'LibraryView');
const QuestionsView = screen(() => import('./components/views/QuestionsView'), 'QuestionsView');
const PlayersView = screen(() => import('./components/views/PlayersView'), 'PlayersView');
const RemotePlayersView = screen(() => import('./components/views/RemotePlayersView'), 'RemotePlayersView');
const GuidesView = screen(() => import('./components/views/GuidesView'), 'GuidesView');
const PollsView = screen(() => import('./components/views/PollsView'), 'PollsView');
const GiveawayView = screen(() => import('./components/views/GiveawayView'), 'GiveawayView');
const DiscordPagesView = screen(() => import('./components/views/DiscordPagesView'), 'DiscordPagesView');
const QuotesView = screen(() => import('./components/views/QuotesView'), 'QuotesView');
const BracketView = screen(() => import('./components/views/BracketView'), 'BracketView');
const VersusView = screen(() => import('./components/views/VersusView'), 'VersusView');
const CountersView = screen(() => import('./components/views/CountersView'), 'CountersView');
const PointsView = screen(() => import('./components/views/PointsView'), 'PointsView');
const StreamsView = screen(() => import('./components/views/StreamsView'), 'StreamsView');
const RequestsView = screen(() => import('./components/views/RequestsView'), 'RequestsView');
const SongRequestsView = screen(() => import('./components/views/SongRequestsView'), 'SongRequestsView');
const ProtectionView = screen(() => import('./components/views/ProtectionView'), 'ProtectionView');
const SpeechView = screen(() => import('./components/views/SpeechView'), 'SpeechView');
const VoiceView = screen(() => import('./components/views/VoiceView'), 'VoiceView');
const GoLiveView = screen(() => import('./components/views/GoLiveView'), 'GoLiveView');
const PngtuberView = screen(() => import('./components/views/PngtuberView'), 'PngtuberView');
const PixelAvatarsView = screen(() => import('./components/views/PixelAvatarsView'), 'PixelAvatarsView');
const TwitchView = screen(() => import('./components/views/TwitchView'), 'TwitchView');
const EventsDockView = screen(() => import('./components/views/EventsDockView'), 'EventsDockView');
const RoleManagementViewConnected = screen(() => import('./components/views/RoleManagementView'), 'RoleManagementViewConnected');
const ReactionRolesView = screen(() => import('./components/views/ReactionRolesView'), 'ReactionRolesView');
const WelcomeGoodbyeView = screen(() => import('./components/views/WelcomeGoodbyeView'), 'WelcomeGoodbyeView');
const DiscordButtonsView = screen(() => import('./components/views/DiscordButtonsView'), 'DiscordButtonsView');
const SpotifyOverlayView = screen(() => import('./components/views/SpotifyOverlayView'), 'SpotifyOverlayView');
const LevelsView = screen(() => import('./components/views/LevelsView'), 'LevelsView');

// --- Custom Components ---
const Logo = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} width="24" height="24">
    <path d="M12 2l9 5v10l-9 5-9-5V7l9-5z" />
    <path d="M16 9H8a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h1l2 2 2-2h3a1 1 0 0 0 1-1v-4a1 1 0 0 0-1-1z" />
    <circle cx="10" cy="12" r="0.5" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="0.5" fill="currentColor" stroke="none" />
    <circle cx="14" cy="12" r="0.5" fill="currentColor" stroke="none" />
  </svg>
);
const TwitchIcon = ({ size = 24, className = "" }: { size?: number, className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} width={size} height={size}><path d="M21 2H3v16h5v4l4-4h5l4-4V2zm-10 9V7m5 4V7" /></svg>
);
const TikTokIcon = ({ size = 24, className = "" }: { size?: number, className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} xmlns="http://www.w3.org/2000/svg"><path d="M19.589 6.686a4.793 4.793 0 0 1-3.77-4.245V2h-3.445v13.672a2.896 2.896 0 0 1-5.201 1.743l-.002-.001.002.001a2.895 2.895 0 0 1 3.183-4.51v-3.5a6.329 6.329 0 0 0-5.394 10.692 6.33 6.33 0 0 0 10.857-4.424V8.687a8.182 8.182 0 0 0 4.773 1.526V6.79a4.831 4.831 0 0 1-1.003-.104z" /></svg>
);
const DiscordIcon = ({ size = 24, className = "" }: { size?: number, className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} xmlns="http://www.w3.org/2000/svg">
    <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6034.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.419-2.1569 2.419zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.419-2.1568 2.419z"/>
  </svg>
);

/**
 * Which profile group each screen belongs to.
 *
 * Commands, actions and dock actions share one entry on purpose: a dock
 * button names an action and an action names the command that triggers it, so
 * they are one profile between them and switching from any of the three moves
 * all three.
 *
 * A screen absent from here has no profiles, which is the answer for Discord —
 * reaction roles and the welcome message describe one server and do not change
 * with what is being streamed.
 */
const PROFILE_GROUP_FOR_VIEW: Record<string, string> = {
  studio: 'automation',
  actions: 'automation',
  'dock-actions': 'automation',
  alerts: 'alerts',
  layouts: 'overlays',
  omnibar: 'overlays',
  viewers: 'overlays',
  // The chat dock screen, called 'assets' for historical reasons, is in none:
  // the dock keeps its own settings, outside every profile.
};

/*
  Every page there is: the dashboard, at / with no mode, and the pages OBS
  shows, each by its ?mode=. Any other mode or path is a page that does not
  exist (NotFoundPage) — never the dashboard in its place.
*/
const PAGE_MODES = ['dashboard', 'alerts', 'dock-actions', 'timer', 'countdown', 'viewers', 'canvas', 'omnibar', 'spotify', 'overlay', 'dock'];
const APP_PATHS = ['/', '/index.html'];

/** A window wide enough at a desk (not a phone) to put the dock's stream beside its panels. */
const WIDE_DESK_QUERY = '(min-width: 900px) and (min-aspect-ratio: 4/3) and (hover: hover)';
function useWideDesk() {
  const [on, setOn] = useState(() => { try { return window.matchMedia(WIDE_DESK_QUERY).matches; } catch { return false; } });
  useEffect(() => {
    let q: MediaQueryList;
    try { q = window.matchMedia(WIDE_DESK_QUERY); } catch { return undefined; }
    const update = () => setOn(q.matches);
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return on;
}
/** The wide dock: the tabs across the top, then the stream, its handle and the panels in a row. */
const DOCK_WIDE_CSS = `[data-dock-layout="wide"] { display: grid; grid-template-columns: auto auto minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
[data-dock-layout="wide"] > [data-dock="tabs"] { grid-column: 1 / -1; }`;

export default function App() {
  // --- Initialize "The Brain" ---
  const system = useStreamSystem();
  // After an update started here, the page reloads into the new version once the server is back as it.
  useReloadAfterUpdate((system.data as any).serverVersion || '', (system.data as any).updates || null);
  /*
    This computer keeping copies of everything in a folder of its own
    (keepCopy.ts): looked at now and then while the streamer has the
    dashboard open here. Not in OBS or a page it shows, and not while live.
  */
  const away = (system.data as any).awayBackup;
  const keepNow = useRef({ every: 1, keep: 5, live: false });
  keepNow.current = { every: away?.every || 1, keep: away?.keep || 5, live: Boolean((system.data as any).streamNow) };
  const keepsHere = Boolean(away) && system.auth.me?.role !== 'mod' && !new URLSearchParams(window.location.search).get('mode');
  useEffect(() => {
    if (!keepsHere) return undefined;
    const look = () => { keepIfDue({ ...keepNow.current, tell: system.actions.awayBackup }).catch(() => {}); };
    beginKeep();
    const first = setTimeout(look, 60_000);
    const timer = setInterval(look, 10 * 60_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [keepsHere]);
  // Back from connecting Google Drive: to the screen it was asked from.
  useEffect(() => {
    const back = () => setView('settings');
    window.addEventListener('simonsays:drive', back);
    return () => window.removeEventListener('simonsays:drive', back);
  }, []);
  // A font added or taken away on the server: this page, OBS's included, links the font stylesheet again (hooks/useCustomFonts.ts).
  const fontsVersion = (system.data as any).fontsVersion;
  const seenFontsVersion = useRef<any>(null);
  useEffect(() => {
    if (fontsVersion == null) return;
    if (seenFontsVersion.current != null && seenFontsVersion.current !== fontsVersion) relinkFonts(fontsVersion);
    seenFontsVersion.current = fontsVersion;
  }, [fontsVersion]);
  
  // --- UI State (Non-Persistent / View-Specific) ---
  const [showIntro, setShowIntro] = useState(true);
  const [view, setView] = useState<AppView>('dashboard');
  // A moderator never lands on a screen that is the streamer's (MOD_HIDDEN_VIEWS), however it was asked for.
  useEffect(() => { if (system.auth.isMod && MOD_HIDDEN_VIEWS.has(view)) setView('dashboard'); }, [system.auth.isMod, view]);
  /** Which omnibar the Omnibar screen is editing: 'main', or another bar's id. */
  const [omnibarBar, setOmnibarBar] = useState('main');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [messageInput, setMessageInput] = useState('');
  // Emoji picker for the standalone dock, mirroring the in-app preview.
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

  // Modals & Forms UI State
  const [isCommandModalOpen, setIsCommandModalOpen] = useState(false);
  const [currentCommand, setCurrentCommand] = useState<Partial<Command>>({});
  const [tempTriggers, setTempTriggers] = useState('');

  const [isActionModalOpen, setIsActionModalOpen] = useState(false);
  const [currentAction, setCurrentAction] = useState<Partial<StreamAction>>({});

  const [activeAlertCategory, setActiveAlertCategory] = useState<string | null>('follows');
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 600 });

  const [showInsecureModal, setShowInsecureModal] = useState(false);
  const [insecureAcknowledgeMode, setInsecureAcknowledgeMode] = useState<'info' | 'guide' | 'nope'>('info');
  const [hasInsecureBlocked, setHasInsecureBlocked] = useState(false);

  // Derived Constants
  const searchParams = new URLSearchParams(window.location.search);
  const mode = searchParams.get('mode');
  const unknownPath = !APP_PATHS.includes(window.location.pathname);
  const notFound = unknownPath || (mode !== null && !PAGE_MODES.includes(mode));
  const activeTheme = useMemo(() => THEMES.find(t => t.id === system.settings.activeThemeId) || THEMES[0], [system.settings.activeThemeId]);
  // Which Simon Systems edition the reskin draws (ss-ui.css): paper for the light theme, zinc for the rest.
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-ss-edition', activeTheme.isLight ? 'paper' : 'zinc');
    // The Zerotype cartridges draw the concept on top (ss-concept.css).
    if (activeTheme.concept) root.setAttribute('data-ss-concept', activeTheme.concept);
    else root.removeAttribute('data-ss-concept');
  }, [activeTheme]);
  // The dashboard, once up, fetches every screen in the background so moving between them is instant;
  // the pages OBS shows never do.
  useEffect(() => {
    if (notFound || (mode && mode !== 'dashboard')) return undefined;
    const later = setTimeout(() => { for (const load of SCREENS) load().catch(() => {}); }, 1500);
    return () => clearTimeout(later);
  }, []);

  /**
   * Accent colour classes. Declared before the early returns because the
   * dock, overlay and alert modes return above the main render — they were
   * emitting `bg-current-accent` with no rule behind it, so anything using
   * the theme accent came out unstyled in OBS.
   */
  const accentStyles = <style>{` :root { --current-accent: ${activeTheme.primary}; } .text-current-accent { color: var(--current-accent); } .bg-current-accent { background-color: var(--current-accent); } .border-current-accent { border-color: var(--current-accent); } .bg-current-accent\\/10 { background-color: rgba(${getRgbValues(activeTheme.primary)}, 0.1); } `}</style>;
  const t = useMemo(() => TRANSLATIONS[system.settings.language], [system.settings.language]);
  // The pages OBS shows on stream speak the stream's language, whatever this device's is.
  const streamT = TRANSLATIONS.es;
  const viewNames: Record<AppView, string> = { 
    twitch: t.twitchNav || 'Twitch',
    dashboard: t.dashboard, 
    viewers: t.navViewerCount || 'Viewer count',
    layouts: t.layouts,
    alerts: t.alerts,
    assets: t.chatDock,
    plan: t.planNav || 'Stream plan',
    run: t.gameNav || 'Game',
    people: t.navPeopleOnStream || 'People on stream',
    library: t.navLooks || 'Looks',
    questions: t.questionsNav || 'Questions',
    players: t.navGameNight || 'Game night',
    'remote-players': t.remotePlayersNav || 'Remote players',
    polls: t.pollsNav || 'Polls', 
    giveaway: t.giveawayNav || 'Giveaways',
    counters: t.countersNav || 'Counters',
    versus: t.versusNav,
    bracket: t.bracketNav,
    quotes: t.quotesNav || 'Quotes',
    points: t.pointsNav || 'Points',
    streams: t.streamsNav || 'Streams',
    requests: t.requestsNav || 'Game requests',
    songs: t.songsNav || 'Song requests',
    speech: t.speechNav || 'Text-to-speech',
    protection: t.protectionNav || 'Chat protection',
    events: t.eventsDock, 
    studio: t.commands, 
    actions: t.actions, 
    gallery: t.connections,
    tags: t.navStreamLabels || 'Stream labels',
    settings: t.settings, 
    voice: t.voiceNav || 'Voice call',
    'go-live': t.goLiveNav || 'Go live',
    pngtuber: t.pngtuberNav || 'Avatar & mic',
    'pixel-avatars': t.pixelAvatarsNav || 'Pixel avatars',
    'role-management': t.roleManagement,
    'reaction-roles': t.reactionRoles,
    'discord-buttons': t.discordButtons || 'Discord Buttons',
    'welcome-goodbye': t.welcomeGoodbye || 'Welcome & Goodbye',
    'discord-pages': t.discordPagesNav || 'Discord pages',
    'spotify-overlay': t.spotifyOverlay || 'Spotify Overlay',
    'dock-actions': t.dockActions,
    countdown: t.countdown || 'Countdown',
    timer: t.timer || 'Timer',
    omnibar: t.omnibar || 'Omnibar',
    levels: t.levels || 'Levels & XP',
    guides: t.guidesNav || 'Guides',
    roadmap: t.roadmapNav || 'Roadmap',
    moderators: t.moderatorsNav || 'Moderators',
    'community-page': t.communityNav || 'Community page',
  };

  // The browser tab says which screen it is; a page OBS shows keeps the app's name.
  const screenTitle = notFound ? (t.notFoundTab || 'Page not found') : !mode || mode === 'dashboard' ? viewNames[view] : '';
  useEffect(() => {
    document.title = screenTitle ? `${screenTitle} · Simon Says` : 'Simon Says';
  }, [screenTitle]);

  // URL Generation Helpers
  const getBaseUrl = () => { const url = new URL(window.location.href); url.search = ''; return url; };
  const appendConfigToUrl = useCallback((url: URL, targetMode: 'dock' | 'alerts') => { 
      url.searchParams.set('mode', targetMode); 
      if (system.connections.twitchChannel) url.searchParams.set('channel', system.connections.twitchChannel); 
      // Security: Pass generic token params if needed, mostly handled by localStorage in real usage or new tab
      if (system.connections.tiktokUrl) url.searchParams.set('tiktokUser', system.connections.tiktokUrl); 
      if (system.connections.tiktokProxyUrl) url.searchParams.set('tiktokProxy', system.connections.tiktokProxyUrl); 
      
      /*
        Appearance is no longer spelled out here.

        It used to be, because each browser source had its own localStorage and
        anything absent from the URL simply never reached it. Now the dock's
        settings live on the server, and a URL carrying them would be a second,
        stale copy. The chat on stream is a layer with its own settings, which
        change with the overlay profile.
      */
      return url.toString();
  }, [system.connections, system.settings]);

  // The page key, for the links to the pages OBS shows (page-link.ts): set before anything below draws a link.
  const linkKey = system.auth.state?.pageKey || '';
  setLinkKey(linkKey);
  const dockUrl = useMemo(() => appendConfigToUrl(getBaseUrl(), 'dock'), [appendConfigToUrl]);
  const alertsUrl = useMemo(() => pageLink(appendConfigToUrl(getBaseUrl(), 'alerts')), [appendConfigToUrl, linkKey]);

  // Effects
  useEffect(() => { const timer = setTimeout(() => setShowIntro(false), 9000); return () => clearTimeout(timer); }, []);
  useEffect(() => { 
      if (system.status.obsError && (system.status.obsError.name === 'SecurityError' || system.status.obsError.message?.includes('insecure'))) {
          setShowInsecureModal(true); 
      } 
  }, [system.status.obsError]);

  // --- Handlers for UI Interaction ---

  /*
    Why the last message typed at the dock did not go, in words, or ''.

    The box clears the moment you send, the way a chat does; a message that
    fails comes back into it — unless you have started typing something else
    since — with the reason beside it, for long enough to read.
  */
  const [sendError, setSendError] = useState('');
  useEffect(() => {
    if (!sendError) return;
    const timer = setTimeout(() => setSendError(''), 8000);
    return () => clearTimeout(timer);
  }, [sendError]);
  const sendErrorWords = (err: any) => {
    switch (err?.code) {
      case 'twitch_command': return t.sendErrorCommand;
      case 'twitch_offline': return t.sendErrorOffline;
      case 'bot_offline': return t.sendErrorBotOffline;
      case 'too_long': return t.sendErrorTooLong;
      // YouTube's, through the same words every screen uses for a refusal.
      case 'youtube_offline': case 'youtube_sign_in_again': case 'youtube_not_live': case 'youtube_too_long': case 'youtube_quota':
        return refusalWords(t, err);
      default: return `${t.sendErrorOther} ${err?.message || ''}`.trim();
    }
  };
  /*
    Whether a message can go anywhere: to Twitch, or to YouTube when the box
    is set to send there and its live chat is open. It was Twitch or nothing,
    so a stream on YouTube alone had a box that could not be typed in.
  */
  const chatSendTo = (system.settings as any).sendTo || 'twitch';
  const chatSendable = system.status.twitch === 'connected' || (chatSendTo !== 'twitch' && Boolean((system.connections as any).youtubeLive));
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  // What the chat box suggests from while somebody types an @ or a ! (components/SendBox.tsx).
  const sendSuggest = { lines: system.data.chatMessages, commands: system.data.commands, actions: system.data.streamActions, isMod: Boolean(system.auth.isMod) };
  const handleSendMessage = () => {
    const text = messageInput;
    if (!text.trim()) return;
    setMessageInput('');
    setSendError('');
    system.actions.sendMessage(text).then((res: any) => {
      // Sent to both, and one of the two did not take it: said, with why.
      if (res?.failed) {
        // The one that did go, after why the other did not.
        const other = res.failed.platform === 'youtube' ? 'Twitch' : 'YouTube';
        setSendError(String(t.sendPartly || '{why} It did go to {other}.').split('{why}').join(sendErrorWords(res.failed)).split('{other}').join(other));
      }
    }).catch((err: any) => {
      setMessageInput((now: string) => (now ? now : text));
      setSendError(sendErrorWords(err));
    });
  };

  // Commands
  // Set when the editor is opened from somewhere that needs the result — the
  // Actions screen creating a command mid-edit wants to select it immediately,
  // and the id is known before the save because it is minted on open.
  const commandModalOnSaved = useRef<((id: string) => void) | null>(null);

  const handleOpenCommandModal = (cmd?: Command, onSaved?: (id: string) => void) => { commandModalOnSaved.current = onSaved ?? null; if (cmd) { setCurrentCommand(cmd); setTempTriggers(cmd.triggers.join('\n')); } else { setCurrentCommand({ id: Math.random().toString(36).substr(2, 9), name: 'New Command', triggers: [], permissions: { anyone: true, vips: true, subscribers: true, moderators: true, broadcaster: true }, enabled: true }); setTempTriggers(''); } setIsCommandModalOpen(true); };
  const handleCloseCommandModal = () => { commandModalOnSaved.current = null; setIsCommandModalOpen(false); };
  const handleSaveCommand = () => { if (!currentCommand.name) { alert(t.uiNeedCommandName || 'Give the command a name first.'); return; } const triggersArray = tempTriggers.split('\n').map((w) => w.trim().replace(/\s/g, '')).filter((w) => w.length > 0); if (triggersArray.length === 0) { alert(t.uiNeedTriggerWord || 'Write at least one trigger, such as !hello.'); return; } const finalCommand = { ...currentCommand, triggers: triggersArray } as Command; system.actions.saveCommand(finalCommand); const onSaved = commandModalOnSaved.current; commandModalOnSaved.current = null; setIsCommandModalOpen(false); onSaved?.(finalCommand.id); };
  
  // Actions
  const handleOpenActionModal = (action?: StreamAction) => { if (action) { setCurrentAction(action); } else { setCurrentAction({ id: Math.random().toString(36).substr(2, 9), name: 'New Interaction', enabled: true, trigger: { id: Math.random().toString(36).substr(2, 9), category: 'command', type: 'command_trigger', config: {} }, actions: [] }); } setIsActionModalOpen(true); };
  const handleSaveAction = () => { if (!currentAction.name) { alert(t.uiNeedActionName || 'Give the action a name first.'); return; } if (!currentAction.trigger) { alert(t.uiNeedActionTrigger || 'Choose what sets the action off.'); return; } system.actions.saveAction(currentAction as StreamAction); setIsActionModalOpen(false); };
  
  // Recursive Action Helpers
  const addActionStep = (type: ActionStepType, parentId?: string, branch?: 'then' | 'else') => {
    /**
     * A step whose editor SHOWS a default must be SAVED with it.
     *
     * The camera step's dropdown renders `config.droidcamOperation || 'torch'`,
     * so a freshly added step displayed "Toggle flash" while its config was
     * empty. Nobody changes a dropdown that already says what they want, so
     * onChange never fired, nothing was stored, and the step ran with no
     * operation at all — it looked configured and did nothing.
     */
    const defaultConfig: Partial<Record<ActionStepType, any>> = {
        // One check to start from, in the list form the editor shows and the server reads.
        condition: { logic: { matchType: 'AND', conditions: [{ id: 'c1', variable: 'user.isSub', operator: 'isTrue', value: '' }] } },
        droidcam_control: { droidcamOperation: 'torch' },
        // The run card steps start as a mod command would use them: whatever
        // follows the command word goes on the card.
        run_set_game: { value: '{input}' },
        run_set_platform: { value: '{input}' },
        run_set_year: { value: '{input}' },
        run_set_category: { value: '{input}' },
        run_set_estimate: { value: '{input}' },
        run_set_runner: { name: '{input}' },
        run_set_host: { name: '{input}' },
        run_set_commentator: { seat: 1, name: '{input}' },
        run_clear: { clearWhat: 'all' },
        plan_add: { text: '{input}', where: 'end' },
        text_layer_set: { text: '{input}' },
        goal_change: { value: '{input}', goalMode: 'auto' },
        deaths_change: { counter: 'deaths', value: '{input}', deathsOp: 'auto' },
        versus: { versusOp: 'add', versusWho: '{input}', versusText: '{input}' },
        ticker: { tickerOp: 'toggle', layoutId: '', sceneType: '', tickerSeconds: '' },
        timer_control: { timerOp: 'toggle' },
        countdown_control: { countdownOp: 'start', timer: '', value: '1:00' },
        layout_switch: { layoutId: '', transition: '' },
        remote_on_screen: { player: '1', sceneType: '' },
        question_add: { text: '{input}' },
        players_join: { name: '{user}', colour: '{input}' },
        players_state: { name: '{input}', playerState: 'out' },
        players_remove: { name: '{input}' },
        players_reset: {},
        players_clear: {},
        poll_open: { text: '{input}' },
        discord_send: { channelId: '', message: '', card: false },
        poll_close: {},
        poll_reset: {},
        avatar_face: { face: 'happy', seconds: 5 },
        avatar_action: { action: 'drink' },
        youtube_set_title: { title: '{input}' },
        youtube_set_description: { description: '' },
        youtube_toggle_category: { categoryA: '20', categoryB: '22' },
        wait: { seconds: 5 },
        repeat: { times: 3, waitSeconds: 1 },
        later: { mode: 'after', amount: 5, unit: 'minutes' },
        random_choice: { weight: 1 },
        play_sound: { soundUrl: '', soundVolume: 1 },
        speech_control: { speechOp: 'skip' },
        chat_panic: { panicOp: 'start' },
        quote: { quoteOp: 'show', quoteWhich: '{input}', quoteText: '{input}', quoteBy: '', quoteOnStream: true },
        twitch_start_raid: { raidOp: 'start', target: '{input}' },
        twitch_ads: { adOp: 'snooze', adSeconds: 60 },
        twitch_reward: { rewardOp: 'refund' },
        obs_record: { recordOp: 'toggle' },
        points_change: { pointsOp: 'give', pointsAmount: '100', pointsWho: '', pointsShort: 'stop' },
        web_request: { method: 'GET', url: '', body: '', headers: '' },
    };

    const stepId = () => Math.random().toString(36).substr(2, 9);
    const newStep: ActionStep = {
        id: stepId(),
        type,
        config: { ...(defaultConfig[type] || {}) },
    };
    // The steps that hold steps start with their list, and a random pick with two choices to pick from.
    if (type === 'repeat' || type === 'later' || type === 'random_choice') newStep.thenActions = [];
    if (type === 'random_pick') {
        newStep.thenActions = [1, 2].map(() => ({ id: stepId(), type: 'random_choice' as ActionStepType, config: { weight: 1 }, thenActions: [] }));
    }

    if (!parentId) {
        // Add to root
        setCurrentAction(prev => ({ ...prev, actions: [...(prev.actions || []), newStep] }));
        return;
    }

    // Add nested
    const addToTree = (steps: ActionStep[]): ActionStep[] => {
        return steps.map(step => {
            if (step.id === parentId) {
                if (branch === 'then') return { ...step, thenActions: [...(step.thenActions || []), newStep] };
                if (branch === 'else') return { ...step, elseActions: [...(step.elseActions || []), newStep] };
                return step;
            }
            return {
                ...step,
                thenActions: step.thenActions ? addToTree(step.thenActions) : undefined,
                elseActions: step.elseActions ? addToTree(step.elseActions) : undefined
            };
        });
    };
    setCurrentAction(prev => ({ ...prev, actions: prev.actions ? addToTree(prev.actions) : [] }));
  };

  const removeActionStep = (stepId: string) => {
      const removeFromTree = (steps: ActionStep[]): ActionStep[] => {
          return steps.filter(s => s.id !== stepId).map(s => ({
              ...s,
              thenActions: s.thenActions ? removeFromTree(s.thenActions) : undefined,
              elseActions: s.elseActions ? removeFromTree(s.elseActions) : undefined
          }));
      };
      setCurrentAction(prev => ({ ...prev, actions: prev.actions ? removeFromTree(prev.actions) : [] }));
  };

  /** A step dragged to a gap in its own list — the action's steps, or a condition's then or else. */
  const moveActionStep = (stepId: string, gap: number) => {
      setCurrentAction(prev => (prev.actions ? { ...prev, actions: moveInTree(prev.actions, stepId, gap) } : prev));
  };

  const updateActionStepConfig = (stepId: string, key: string, value: any) => {
      const updateTree = (steps: ActionStep[]): ActionStep[] => {
          return steps.map(s => {
              if (s.id === stepId) {
                  // Special handling for deep logic updates
                  if (key.startsWith('logic.')) {
                      const logicKey = key.split('.')[1];
                      return { ...s, config: { ...s.config, logic: { ...s.config.logic!, [logicKey]: value } } };
                  }
                  return { ...s, config: { ...s.config, [key]: value } };
              }
              return {
                  ...s,
                  thenActions: s.thenActions ? updateTree(s.thenActions) : undefined,
                  elseActions: s.elseActions ? updateTree(s.elseActions) : undefined
              };
          });
      };
      setCurrentAction(prev => ({ ...prev, actions: prev.actions ? updateTree(prev.actions) : [] }));
  };

  // A calendar trigger starts with its time zone: this browser's, since the phone the server runs on may keep UTC.
  // A chat message trigger starts as the server reads one with nothing set (shared/chat-match.js), so what shows is what is saved.
  const triggerDefaults = (type: TriggerType) => (type === 'timer_schedule'
    ? { days: [1], time: '18:00', tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }
    : type === 'chat_message'
      ? { ...DEFAULT_CHAT_TRIGGER } as ActionTrigger['config']
      : {});
  const updateTrigger = (category: TriggerCategory, type: TriggerType) => { setCurrentAction(prev => ({ ...prev, trigger: { ...prev.trigger!, category, type, config: triggerDefaults(type) } })); };
  const updateTriggerConfig = (key: string, value: any) => { setCurrentAction(prev => ({ ...prev, trigger: { ...prev.trigger!, config: { ...prev.trigger!.config, [key]: value } } })); };


  // Misc
  /*
    Which panel the dock is showing.

    Per browser rather than on the server: two docks open at once are two
    people at two desks, and the one watching chat should not be moved to
    the buttons because somebody else pressed one. Storage can be missing or
    refused outright in a browser source, so it is read behind a guard and a
    failure just means the dock opens on chat.
  */
  // What this device alone chose for its dock: its tabs, the size of the words, mentions (components/DockDevice.tsx).
  const [device, setDevice] = useState<Device>(() => cleanDevice(safeJSONParse(DEVICE_KEY, null)));
  const [deviceOpen, setDeviceOpen] = useState(false);
  const closeDevice = useCallback(() => setDeviceOpen(false), []);
  const changeDevice = (patch: Partial<Device>) => setDevice((was) => {
    const next: Device = cleanDevice({ ...was, ...patch });
    try { localStorage.setItem(DEVICE_KEY, JSON.stringify(next)); } catch { /* kept for this visit only */ }
    return next;
  });
  const [dockTab, setDockTabRaw] = useState<string>(() => {
    if (device.first) return device.first;
    try { return localStorage.getItem('dock_tab') || 'chat'; } catch { return 'chat'; }
  });
  // A phone held sideways: the dock's tabs stand in a column at the left (see DockTabs).
  const dockSideways = useSideways();
  const setDockTab = (id: string) => {
    setDockTabRaw(id);
    try { localStorage.setItem('dock_tab', id); } catch { /* nothing to do about it */ }
  };
  const waitingQuestions = (((system.data as any).questions?.items || []) as any[]).filter((q) => q.status === 'pending').length;

  /*
    Guides (shared/guides.js): which tab and guide are open, and the setup
    steps — worked out here, since the menu counts what is left of them and
    the dashboard shows them too. What is only true while something is open
    (the stream page in OBS, an account connected) stays ticked once seen;
    what the app cannot see is ticked by hand. Both are this browser's.
  */
  const [guidesTab, setGuidesTab] = useState<GuidesTab>('start');
  const [openGuide, setOpenGuide] = useState<string | null>(null);
  const GUIDES_SEEN = 'simonsays.guides-seen';
  const GUIDES_TICKED = 'simonsays.guides-ticked';
  const readIds = (key: string): string[] => {
    try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
  };
  const [guidesSeen, setGuidesSeen] = useState<string[]>(() => readIds(GUIDES_SEEN));
  const [guidesTicked, setGuidesTicked] = useState<string[]>(() => readIds(GUIDES_TICKED));
  const tickGuide = (id: string, done: boolean) => {
    const next = done ? [...new Set([...guidesTicked, id])] : guidesTicked.filter((x) => x !== id);
    setGuidesTicked(next);
    try { localStorage.setItem(GUIDES_TICKED, JSON.stringify(next)); } catch { /* this visit only */ }
  };
  /*
    The guides and their setup steps: the dashboard's, fetched when it opens
    rather than with every page OBS shows (71 KB of text none of them uses).
  */
  const [guides, setGuides] = useState<GuidesModule | null>(null);
  useEffect(() => {
    if (notFound || (mode && mode !== 'dashboard')) return undefined;
    let alive = true;
    import('../shared/guides.js').then((m) => { if (alive) setGuides(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  // Not before the server has said what it has: until then everything would read as not done.
  const guidesReady = Boolean((system.data as any).surfaces) && Boolean(guides);
  const setupProgress = guides
    ? guides.setupState({ status: system.status, data: system.data, connections: system.connections, auth: system.auth }, { seen: guidesSeen, ticked: guidesTicked })
    : { items: [] as ReturnType<GuidesModule['setupState']>['items'], left: 0, needed: 0 };
  const newlySeen = setupProgress.items.filter((i) => i.done && i.check.sticky && !guidesSeen.includes(i.check.id)).map((i) => i.check.id).join(',');
  useEffect(() => {
    if (!newlySeen) return;
    const next = [...new Set([...guidesSeen, ...newlySeen.split(',')])];
    setGuidesSeen(next);
    try { localStorage.setItem(GUIDES_SEEN, JSON.stringify(next)); } catch { /* this visit only */ }
  }, [newlySeen]);
  const openGuideAt = (id: string) => { setOpenGuide(id); setGuidesTab('guides'); setView('guides'); setIsMobileMenuOpen(false); };
  /*
    A screen gone to opens at its top. The screens share one scrolling area,
    so without this a "Go to" from far down the Guides landed halfway down
    the next screen, past its heading.
  */
  const mainRef = useRef<HTMLElement | null>(null);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [view]);
  // The guide a screen's "?" opens.
  const screenGuide = view === 'guides' || !guides || system.auth.isMod ? null : guides.guideForScreen(view);

  // --- The menu (components/NavMenu.tsx) ---
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Two screens that are one thing, as tabs: the menu goes back to whichever of them was last open.
  const PAIRS: Record<string, AppView[]> = { timers: ['countdown', 'timer'], roleMenus: ['reaction-roles', 'discord-buttons'] };
  const [lastOfPair, setLastOfPair] = useState<Record<string, AppView>>({});
  useEffect(() => {
    for (const [pair, views] of Object.entries(PAIRS)) if (views.includes(view)) setLastOfPair((p) => (p[pair] === view ? p : { ...p, [pair]: view }));
  }, [view]);
  // Requests posted since the board was last looked at.
  const REQUESTS_SEEN = 'simonsays.requests-seen';
  const [requestsSeen, setRequestsSeen] = useState<number>(() => {
    try {
      const known = Number(localStorage.getItem(REQUESTS_SEEN));
      if (known) return known;
      localStorage.setItem(REQUESTS_SEEN, String(Date.now()));
    } catch { /* counted from now, this visit */ }
    return Date.now();
  });
  const gameRequestList: any[] = (system.data as any).gameRequests?.requests || [];
  useEffect(() => {
    if (view !== 'requests') return;
    const now = Date.now();
    setRequestsSeen(now);
    try { localStorage.setItem(REQUESTS_SEEN, String(now)); } catch { /* this visit only */ }
    // On the server's copy, not the list taken from it: that is a new empty list on every draw before one arrives.
  }, [view, (system.data as any).gameRequests]);
  const newRequests = view === 'requests' ? 0 : gameRequestList.filter((r) => r.status === 'open' && Number(r.at) > requestsSeen).length;
  /*
    A connection that dropped: on earlier in this visit, off now. TikTok is
    left out — it is meant to go when the stream does. Seen on the
    Connections screen, what is off is taken as meant.
  */
  const WATCHED: [keyof typeof system.status, string][] = [['twitch', 'Twitch'], ['twitchBot', 'Twitch Bot'], ['discord', 'Discord'], ['obs', 'OBS'], ['spotify', 'Spotify'], ['youtube', 'YouTube']];
  const wasOn = useRef<Set<string>>(new Set());
  const [dropped, setDropped] = useState<string[]>([]);
  const statusKey = WATCHED.map(([k]) => system.status[k]).join('|');
  useEffect(() => {
    for (const [k] of WATCHED) if (system.status[k] === 'connected') wasOn.current.add(String(k));
    if (view === 'gallery') wasOn.current = new Set(WATCHED.filter(([k]) => system.status[k] === 'connected').map(([k]) => String(k)));
    const lost = WATCHED.filter(([k]) => wasOn.current.has(String(k)) && system.status[k] !== 'connected' && system.status[k] !== 'connecting').map(([, name]) => name);
    setDropped((prev) => (prev.join() === lost.join() ? prev : lost));
  }, [statusKey, view]);
  const songs = (system.data as any).songRequests;
  const songsWaiting = (songs?.list || []).filter((r: any) => r.status !== 'playing' && !r.dropped).length;
  const songsInUse = Boolean((songs?.list || []).length || system.status.spotify === 'connected' || system.connections.spotifyClientId);
  const toDecide = ((system.data as any).automodHeld || []).length + ((system.data as any).channelRewards?.queue || []).length;
  const ALL_TABS: DockTab[] = [
    // What waits there to be decided, held by AutoMod or redeemed, counted (DOCK_TABS leaves it out while the chat is open).
    { id: 'chat', label: t.chat || 'Chat', icon: MessageSquare, count: toDecide },
    { id: 'actions', label: t.dockTabActions || 'Actions', icon: Zap },
    // Where the stream has got to, and the two presses that move it.
    { id: 'plan', label: t.dockTabPlan || 'Plan', icon: ListOrdered },
    // The question queue, to run a Q&A without leaving OBS; the number is what is waiting.
    { id: 'questions', label: t.questionsNav || 'Questions', icon: MessageCircleQuestion, count: waitingQuestions },
    // What viewers have done, this stream's totals, and the presses that answer them.
    { id: 'events', label: t.dockTabEvents || 'Events', icon: List },
    // The songs viewers asked for, once Spotify is set up; the number is how many are to play.
    ...(songsInUse ? [{ id: 'songs', label: t.dockTabSongs || 'Songs', icon: Music, count: songsWaiting }] : []),
    // OBS's faders, once OBS is set up. The streamer's: a moderator's hand on the sound is not asked for.
    ...(!system.auth.isMod && (system.status.obs === 'connected' || system.connections.obsLastConnectedAt) ? [{ id: 'sound', label: t.dockTabSound || 'Sound', icon: Volume2 }] : []),
  ];
  // What is on, for the deck's buttons to show.
  const deck = deckLive(system.data, system.spotify?.state?.track);
  // And what its pencil changes it with.
  const deckEdit = {
    setDockButtons: system.actions.setDockButtons,
    counters: system.data.counterList,
    pixelAvatars: (system.data as any).pixelAvatars || [],
    listAssets: system.actions.listAssets,
    uploadAsset: system.actions.uploadAsset,
  };
  // Only what this device shows, in its order.
  const PLACED: DockTab[] = mode === 'dock' ? shownTabs(ALL_TABS, device) : ALL_TABS;
  const panel = PLACED.some((x) => x.id === dockTab) ? dockTab : PLACED[0].id;
  // Beside the very boxes it counts, no count.
  const DOCK_TABS = PLACED.map((x) => (x.id === 'chat' && panel === 'chat' ? { ...x, count: 0 } : x));
  /*
    What each of the dock's other panels draws, by its tab: the tab on the right, and
    the panel under the stream beside it (DockBelow), are the same thing; under the
    stream the deck is fitted to its short, wide box (DockDeck fitted).
  */
  const dockPanelBody = (id: string, under = false) => {
    switch (id) {
      case 'actions': return (
      <DockDeck
        grid={system.data.dockGrid}
        remember="dock_page_tab"
        live={deck}
        edit={deckEdit}
        fitted={under}
        buttons={system.data.dockButtons}
        streamActions={system.data.streamActions}
        runDockAction={system.actions.runDockAction}
        stats={(system.data as any).stats}
        columns={system.data.dockGrid.columns}
        rows={system.data.dockGrid.rows}
        compact
        t={t}
      />
      );
      case 'events': return (
      <EventFeed
        compact
        events={(system.data as any).viewerEvents || []}
        totals={(system.data as any).eventTotals}
        run={system.actions.events}
        shoutout={(login: string) => system.actions.twitchExtras({ op: 'shoutout', target: login })}
        language={system.settings.language}
        t={t}
      />
      );
      case 'songs': return <SongList compact state={songs} control={(system.actions as any).songRequests} t={t} />;
      case 'sound': return <DockMixer linked={system.link.connected} request={(system.actions as any).mixer} t={t} />;
      case 'questions': return (
      <DockQuestions
        questions={(system.data as any).questions}
        setStatus={system.actions.setQuestionStatus}
        show={system.actions.showQuestion}
        control={system.actions.questions}
        t={t}
      />
      );
      case 'plan': return (
      <DockPlan
        plan={(system.data as any).plan}
        planGoto={system.actions.planGoto}
        planAdd={system.actions.planAdd}
        runDockAction={system.actions.runDockAction}
        t={t}
      />
      );
      default: return null;
    }
  };
  /*
    The stream in the dock (components/DockPlayer.tsx): off unless switched on,
    and switched on this device only, so a moderator can watch on a phone and
    not at a desk where the stream is on another screen.
  */
  const [watching, setWatching] = useState(() => { try { return localStorage.getItem('dock_watch') === 'on'; } catch { return false; } });
  const flipWatching = () => setWatching((on) => {
    try { localStorage.setItem('dock_watch', on ? 'off' : 'on'); } catch { /* kept for this visit only */ }
    return !on;
  });
  /*
    A wide window at a desk, watching: the stream beside the panels, as on a
    phone held sideways, instead of a band across the top. A band as wide as a
    desk monitor is at most half the height, so most of its width was bars
    and the deck under it sat small in the middle. The tabs stay on top.
  */
  const dockWide = useWideDesk() && watching && !dockSideways;
  /*
    Which style the dock pages wear: Regular (the SS-APP look of ss-ui.css) or
    Simon Systems Minimal (ss-minimal.css), picked on the Chat dock screen and
    kept with the dock's settings on the server. Only an attribute: the markup
    is the same either way, so nothing a streamer uses can go missing from one.
  */
  const dockStyle = (system.settings as any).dockStyle === 'minimal' ? 'minimal' : 'regular';
  // Minimal's one title bar across the whole dock. Hidden unless ss-minimal.css shows it.
  const minimalBar = <div className="ss-min-bar hidden" aria-hidden="true"><i /><span>SS-APP // {t.ssDockWord || 'Dock'} · ドック</span><b /></div>;
  const watchLabel = t.dockWatch || 'Watch the stream here (this device only)';
  const watchButton = (
    <button
      type="button" onClick={flipWatching} aria-pressed={watching} title={watchLabel} aria-label={watchLabel} data-dock-watch={watching ? 'on' : 'off'}
      className={`${dockSideways ? 'w-9 h-9' : 'flex-none px-2 py-1'} shrink-0 rounded-md flex items-center justify-center transition-all ${watching ? 'bg-current-accent text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'}`}
    >
      <Tv size={dockSideways ? 16 : 11} />
    </button>
  );

  // Upright only: sideways, the column of tabs is already as tall as a phone.
  const deviceButton = (
    <button type="button" onClick={() => setDeviceOpen(true)} title={t.dockDevice} aria-label={t.dockDevice} data-dock-device-open
      className="flex-none px-2 py-1 shrink-0 rounded-md flex items-center justify-center transition-all text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800">
      <SlidersHorizontal size={11} />
    </button>
  );

  const handleAcknowledgeInsecure = (blocked: boolean) => { if (!blocked) { window.location.reload(); } else { setHasInsecureBlocked(false); localStorage.setItem('insecure_content_acknowledged', 'true'); setShowInsecureModal(false); } };

  /**
   * Whether the reader has scrolled back through the log, and how much has
   * arrived since they did.
   *
   * The list is `flex-col-reverse`, so the newest message sits at scrollTop 0
   * and scrolling back gives *negative* values — measured in Chromium, which
   * is what OBS embeds. The browser also re-anchors on its own as messages
   * arrive, so nothing here has to fight it: this only decides whether to
   * offer the way back.
   */
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const [chatPinned, setChatPinned] = useState(true);
  const [chatAwayAt, setChatAwayAt] = useState(0);
  const chatPinnedRef = useRef(true);

  // One platform, only what mentions you, or only questions (components/ChatFilter.tsx). A moderator's "you" is the moderator.
  const mine: any = system.connections;
  const chatFilter = useChatFilter({
    lines: system.data.chatMessages,
    status: system.status as any,
    names: [...new Map((system.auth.isMod
      ? [system.auth.me?.name, (system.auth.me as any)?.login]
      : [mine.twitchUser?.display_name, mine.twitchUser?.login, mine.twitchChannel, mine.youtubeChannel?.title, mine.tiktokUrl])
      .filter(Boolean).map((n: any) => [bareName(n).toLowerCase(), bareName(n)])).values()] as string[],
    questionWord: (system.data as any).questionSettings?.ask?.trigger || '',
    isMod: Boolean(system.auth.isMod),
  });

  const onChatScroll = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    // A few pixels of slack: a trackpad rarely lands exactly on zero.
    const pinned = el.scrollTop > -24;
    // The moment they leave the newest line is what "new" is counted from.
    if (!pinned && chatPinnedRef.current) setChatAwayAt(Date.now());
    chatPinnedRef.current = pinned;
    setChatPinned(pinned);
  }, []);

  const jumpToNewest = useCallback(() => {
    chatScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    chatPinnedRef.current = true;
    setChatPinned(true);
  }, []);

  // How much arrived while the reader is away, so the pill can say how far
  // behind they are: the lines stamped after they left. Not a running count of
  // the list's length, which stops at the 200 the dock keeps (so it never
  // counted on a real stream) and drops when a moderator deletes one.
  // Of the lines shown: one a filter hides is not waiting below.
  const missedCount = useMemo(() => (chatPinned || !chatAwayAt ? 0
    : chatFilter.shown.filter((m) => (m.localAt || 0) > chatAwayAt).length),
  [chatPinned, chatAwayAt, chatFilter.shown]);
  // Every line kept is newer than that, so there may have been more than the dock keeps.
  const missedMore = missedCount > 0 && system.data.chatMessages.every((m) => (m.localAt || 0) > chatAwayAt);
  // Another filter is another list: it starts at its newest line.
  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    chatPinnedRef.current = true;
    setChatPinned(true);
  }, [chatFilter.filter]);

  /**
   * Start a reply to whoever was clicked.
   *
   * Appends rather than replaces: half a sentence already typed is worth more
   * than the mention, and a second click should not wipe it. The trailing
   * space means you can carry on typing.
   */
  const mentionUser = (who: string) => {
    // YouTube's names come with their own @.
    const name = bareName(who);
    setMessageInput((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')} @${name} ` : `@${name} `));
  };

  /*
    Whose card is open: a tap on a name in the dock or on the Chat dock screen
    (components/ViewerCard.tsx). Its Reply button is what tapping a name did
    before, so nothing was lost.
  */
  const [cardFor, setCardFor] = useState<ChatMessage | null>(null);
  const closeCard = useCallback(() => setCardFor(null), []);
  // A link from chat, looked at before it is opened.
  const [linkFor, setLinkFor] = useState<ChatLink | null>(null);
  const closeLink = useCallback(() => setLinkFor(null), []);
  const viewerCard = linkFor ? <LinkCard link={linkFor} onClose={closeLink} t={t} /> : cardFor ? (
    <ViewerCard chat={cardFor} lines={system.data.chatMessages} ask={(payload) => (system.actions as any).profileCard('viewer', payload)}
      onMention={mentionUser} shoutout={(login: string) => system.actions.twitchExtras({ op: 'shoutout', target: login })}
      onClose={closeCard} language={system.settings.language} t={t} />
  ) : null;

  // Chat rendering moved to <ChatMessageRow/> so surfaces other than App can
  // draw a message. Kept as a function because ChatDockView takes it as a prop.
  // The newest of what a line can set off, for lines that are not drawn again for it (components/ChatLine.tsx).
  const mentioned = useMentions(system.data.chatMessages, { names: chatFilter.you, isMod: Boolean(system.auth.isMod), mark: device.mention, sound: mode === 'dock' && device.sound });
  const lineSettings = mode === 'dock' ? sizedChat(system.settings, device.text) : system.settings;
  const lineDoes = useRef<LineActions>(null as any);
  lineDoes.current = {
    mention: mentionUser,
    open: setCardFor,
    link: setLinkFor,
    moderate: system.actions.twitchMod,
    quote: (quote) => (system.actions as any).quotes('add', quote),
  };
  // With the moderation menu beside it, for a Twitch message (components/ModTools.tsx): the dock and the Chat dock screen only.
  const renderChatMessageHelper = (chat: ChatMessage) => (
    <ChatLine key={chat.id} chat={chat} settings={lineSettings} mentioned={Boolean(mentioned?.has(chat.id))} warnings={(system.data as any).warnSettings} does={lineDoes} t={t} />
  );
  // Whether anything is still on its way to being connected; if not, the dock says it is off rather than "Connecting…".
  const chatWaiting = !system.link.connected || !system.link.loaded || (['twitch', 'youtube', 'tiktok', 'discord'] as const).some((k) => system.status[k] === 'connecting');

  
  /*
    Who the chat box sends as. A moderator's "main account" is themselves
    (server/platforms/twitch.js sayAsUser), never the streamer's: so it says
    so, with their own name.
  */
  const chatT = system.auth.isMod ? { ...t, mainAccount: t.chatAsYou || 'You' } : t;
  const chatTwitchUser = system.auth.isMod ? { display_name: system.auth.me?.name || system.auth.me?.login || '' } : system.connections.twitchUser;

  // An address with no page behind it.
  if (notFound) return <>{accentStyles}<NotFoundPage asked={unknownPath ? window.location.pathname : `?mode=${mode}`} t={t} /></>;

  /*
    Signing in (server/api/auth.js): back from Twitch with a sign-in to
    finish, or a server that wants to know who this is first. The dashboard
    and the docks ask; a page OBS shows draws nothing until its key works,
    rather than a sign-in card on stream.
  */
  if (FINISHING_SIGN_IN || system.auth.signIn) {
    const asks = !mode || mode === 'dashboard' || mode === 'dock' || mode === 'dock-actions';
    if (!asks) return <style>{'body, html { background: transparent !important; }'}</style>;
    return <>{accentStyles}<SignInPage t={t} refused={!FINISHING_SIGN_IN && system.auth.signIn === 'refused'} optional={!system.auth.signIn} /></>;
  }

  // Standalone Modes
  if (mode === 'alerts') { return ( <div className="min-h-screen bg-transparent overflow-hidden relative"> <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; }`}</style>{accentStyles} {system.data.currentAlert && <AlertOverlay alert={system.data.currentAlert} playSound={Boolean(system.data.currentAlert.audible)} />} </div> ); }
  
  // Spotify Standalone Overlay
  // A standalone button grid: an OBS custom browser dock, a phone propped up
  // beside the keyboard, or a window on a second monitor.
  if (mode === 'dock-actions') {
    /*
      The shape comes from the server rather than from ?cols= on this URL.

      It was a URL parameter while this was the only place the grid was drawn.
      The chat dock draws it too now, and a number pinned into one browser
      source is a number the other cannot see — so the two would disagree and
      the screen where you set it could only ever fix one of them.
    */
    return (
      <div className={`h-dvh bg-[#0a0a0a] font-sans flex flex-col ${dockSideways ? 'overflow-hidden p-2' : 'overflow-auto p-3'}`} data-dock-style={dockStyle} data-dock-page="deck">
        <style>{'body, html { background-color: #0a0a0a !important; background-image: none !important; }'}</style>
        {accentStyles}
        <HoldAwake />
        <DockNotice connected={system.link.connected} dropped={dropped} className="shrink-0 mb-2" t={t} />
        <PanicBar panic={(system.data as any).panic} ask={(system.actions as any).panic} className="shrink-0 mb-2" t={t} />
        <GuardBar guard={(system.data as any).streamGuard} request={(system.actions as any).streamGuard} canHide={!system.auth.isMod} className="shrink-0 mb-2" t={t} />
        {/* The notice takes room of its own, so it never covers a button. */}
        <div className="flex-1 min-h-0">
        <DockDeck
          grid={system.data.dockGrid}
          remember="dock_page_deck"
          live={deck}
          edit={deckEdit}
          buttons={system.data.dockButtons}
          streamActions={system.data.streamActions}
          runDockAction={system.actions.runDockAction}
          stats={(system.data as any).stats}
          columns={system.data.dockGrid.columns}
          rows={system.data.dockGrid.rows}
          t={t}
          railExtras={<ScreenControls t={t} />}
        />
        </div>
      </div>
    );
  }

  // The run timer on its own, for a browser source outside a layout.
  if (mode === 'timer') {
    return (
      <div className="min-h-screen bg-transparent overflow-hidden flex items-center justify-center">
        <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; margin: 0; }`}</style>
        {accentStyles}
        <div className="w-screen h-screen"><Stopwatch state={(system.data as any).stopwatch} /></div>
      </div>
    );
  }

  if (mode === 'countdown') {
    return (
      <div className="min-h-screen bg-transparent overflow-hidden flex items-center justify-center">
        <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; margin: 0; }`}</style>
        {accentStyles}
        {/* ?timer= names a saved timer, as a countdown layer can. */}
        <Countdown state={countdownFor(system.data.countdown, searchParams.get('timer'))} t={streamT} />
      </div>
    );
  }

  if (mode === 'viewers') {
    return (
      <div className="min-h-screen bg-transparent overflow-hidden flex items-center justify-center">
        <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; margin: 0; }`}</style>
        {accentStyles}
        <ViewerCount
          config={(system.data as any).viewers}
          stats={(system.data as any).stats}
          status={system.status}
          t={streamT}
        />
      </div>
    );
  }

  /**
   * Several overlays on one canvas, for a single browser source.
   *
   * Two ways to choose what it shows. Naming a layout in the URL pins it, which
   * is what a second, special-purpose source wants. Naming nothing follows the
   * active OBS scene, which is the point of the whole thing: one source, added
   * to every scene, showing whatever that scene is bound to — instead of a
   * browser source per overlay per scene.
   */
  if (mode === 'canvas') {
    const layouts = (system.data as any).layouts || [];
    const wanted = searchParams.get('layout');
    const currentScene = system.connections.obsData?.currentScene || '';
    const omni = (system.data as any).omnilayer;

    // In order: an explicit layout always wins; then whichever is on stream —
    // the scene binding, or the first layout while nobody binds any (liveLayout).
    const chosenLayout = wanted
      ? layouts.find((l: any) => l.id === wanted)
      : liveLayout(layouts, currentScene, omni);
    // On OBS's vertical canvas, the same layout's vertical side (shared/layout-formats.js).
    const layout = formatLayout(chosenLayout, searchParams.get('format') === 'vertical' ? 'vertical' : 'horizontal');
    return (
      <div className="min-h-screen bg-transparent overflow-hidden">
        <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; margin: 0; height: 100%; }`}</style>
        {accentStyles}
        <div className="fixed inset-0">
          {layout ? (
            <CanvasStage
              layout={layout} system={system} t={t} showGuides={searchParams.get('guides') === 'true'}
              // The Omnilayer wipe, on the source that follows what is live — not on one pinned to a layout.
              moving={!wanted && omni?.enabled ? omni.moving : null}
            />
          ) : null}
        </div>
      </div>
    );
  }

  if (mode === 'omnibar') {
    const wantedBar = searchParams.get('bar');
    const omni = (wantedBar && ((system.data as any).omnibars || []).find((b: any) => b.id === wantedBar)) || system.data.omnibar;
    return (
      <div className="min-h-screen bg-transparent overflow-hidden">
        <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; margin: 0; }`}</style>
        {accentStyles}
        <div className={`fixed inset-x-0 ${omni?.style?.position === 'top' ? 'top-0' : 'bottom-0'}`}>
          {/* Drawn by whichever component the bar's kind says. */}
          {React.createElement((omni as any)?.kind === 'tall' ? TallOmnibar : Omnibar, {
            config: omni as any,
            stats: (system.data as any).stats,
            tags: system.data.streamTags,
            leaderboard: system.data.leaderboard,
            track: system.spotify.state.track,
            upNext: system.spotify.state.upNext,
            countdown: system.data.countdown,
            commands: system.data.commands,
            subscribers: (system.data as any).subscribers,
            events: (system.data as any).viewerEvents,
            t: streamT,
          } as any)}
        </div>
      </div>
    );
  }

  if (mode === 'spotify') {
      const showProgress = searchParams.get('showProgress') !== 'false';
      const showControls = searchParams.get('showControls') !== 'false';
      const showBlur = searchParams.get('showBlur') !== 'false';
      const transparentCard = searchParams.get('transparentCard') === 'true';
      const enableAnimation = searchParams.get('enableAnimation') !== 'false';

      return (
          <div className="min-h-screen bg-transparent overflow-hidden relative flex items-center justify-center">
              <style>{`body, html { background-color: transparent !important; background-image: none !important; overflow: hidden; }`}</style>{accentStyles}
              <div className="w-full max-w-sm p-4">
                  <SpotifyPlayer t={t} 
                      spotify={system.spotify}
                      config={{
                          showProgress,
                          showControls,
                          showBlur,
                          transparentCard,
                          enableAnimation
                      }}
                  />
              </div>
          </div>
      );
  }

  /*
    The chat overlay page, retired: every chat on stream is a layer on a layout
    now, with its own settings. A browser source still pointed here draws
    nothing rather than the whole dashboard, on stream.
  */
  if (mode === 'overlay') return <style>{'body, html { background: transparent !important; }'}</style>;

  if (mode === 'dock') { return ( <div className={`min-h-dvh font-sans ${system.settings.transparentBackground ? 'bg-transparent' : 'ss-dock'} overflow-hidden`} style={{ backgroundColor: system.settings.transparentBackground ? 'transparent' : system.settings.dockBackgroundColor }} data-dock-style={dockStyle} data-dock-page="chat"> <style>{` body, html { background-color: ${system.settings.transparentBackground ? 'transparent' : system.settings.dockBackgroundColor} !important; ${system.settings.transparentBackground ? 'background-image: none !important;' : ''} height: 100%; overflow: hidden; } `}</style> {accentStyles}<div className={`${dockWide ? '' : `flex ${dockSideways ? 'flex-row gap-2' : 'flex-col'}`} h-dvh p-2 relative`} data-dock-layout={dockWide ? 'wide' : dockSideways ? 'sideways' : 'upright'}> {dockWide && <style>{DOCK_WIDE_CSS}</style>} {minimalBar} <HoldAwake /> {viewerCard} {deviceOpen && <DockDevice device={device} change={changeDevice} tabs={ALL_TABS} names={chatFilter} onClose={closeDevice} t={t} />} {pickerState && (<><div className="fixed inset-0 z-[9990] bg-transparent" onClick={() => setPickerState(null)} /><EmojiPicker t={t} style={{ top: pickerState.top, left: pickerState.left }} onSelect={(emoji: string) => setMessageInput(insertAtCursor(chatInputRef.current, messageInput, emoji))} onClose={() => setPickerState(null)} /></>)}
      {mode === 'dock' && <DockTabs tabs={DOCK_TABS} active={panel} onPick={setDockTab} vertical={dockSideways} footer={dockSideways ? <ScreenControls t={t} /> : null} extra={dockSideways ? watchButton : <>{watchButton}{deviceButton}{isTouchScreen() && <ScreenControls t={t} row />}</>} extraWidth={isTouchScreen() ? 133 : 69} />}
      {mode === 'dock' && watching && (
        <DockPlayer channel={system.connections.twitchChannel} beside={dockSideways || dockWide} topRoom={dockWide ? 56 : 16} t={t}>
          {/* Beside the panels, the room under the picture: the stream's line, and another tab when it fits. */}
          {(dockSideways || dockWide) && <DockStreamInfo streamNow={(system.data as any).streamNow} stats={(system.data as any).stats} t={t} />}
          {(dockSideways || dockWide) && <DockBelow tabs={DOCK_TABS} body={(id) => dockPanelBody(id, true)} t={t} />}
        </DockPlayer>
      )}
      {/* The panels, in a column of their own: beside the tabs when the phone is sideways, under them otherwise. */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col" data-dock-window={panel === 'chat' ? '' : undefined}>
      {panel === 'chat' && <div className="ss-winbar hidden"><MessageSquare size={14} /><span>CHAT.LOG // {t.ssAllPlatforms || 'All platforms'} チャット</span></div>} {/* No alerts here: the dock is chat. Alerts belong to the alerts page and the alerts layer on a layout. */} <div className="flex-1 min-h-0 flex relative" style={mode === 'dock' && panel !== 'chat' ? { display: 'none' } : undefined}><div className="flex-1 overflow-y-auto flex flex-col-reverse relative scroll-smooth" ref={chatScrollRef} onScroll={onChatScroll} style={{ gap: `${system.settings.messageGap}px` }}> {<ChatStyle settings={system.settings} />} {/* The placeholders are for somebody looking at the dock. On stream they were a caption nobody asked for, in English, and "Connecting…" took the place of the whole chat whenever the page loaded or the server restarted. */}{(mode === 'dock' && system.status.twitch === 'disconnected' && system.status.tiktok === 'disconnected' && system.status.discord === 'disconnected' && system.status.youtube !== 'connected') ? ( <div className="flex flex-col items-center justify-center h-full text-center p-4"> <div className="w-12 h-12 bg-zinc-800/50 rounded-full flex items-center justify-center mb-4 border border-zinc-700/50"> <WifiOff size={24} className="text-zinc-500" /> </div> <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider">{chatWaiting ? t.connecting : t.dockNothingOn}</p> </div> ) : (mode === 'dock' && system.data.chatMessages.length === 0) ? ( <div className="flex flex-col items-center justify-center h-full text-center p-4"> <MessageSquare className="w-8 h-8 text-zinc-600 mb-4" /> <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">{t.noMessages}</p> </div> ) : chatFilter.shown.length === 0 && chatFilter.on ? <ChatFilterEmpty t={t} /> : ( chatFilter.shown.map((chat) => renderChatMessageHelper(chat)) )} </div> {mode === 'dock' && !chatPinned && (
        <button onClick={jumpToNewest} className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-full bg-current-accent text-white text-[10px] font-black uppercase tracking-widest shadow-lg flex items-center gap-1.5 hover:brightness-110 transition-all">
          <ChevronDown size={12} />
          {/* Every line kept is new: the one they were reading is gone, and more may have come than the dock keeps. */}
          {missedCount > 0 ? `${missedCount}${missedMore ? '+' : ''} ${t.newMessages}` : t.jumpToNewest}
        </button>
      )}</div>
      {mode === 'dock' && panel === 'actions' && (
        <div className="flex-1 min-h-0 overflow-y-auto" data-dock="panel" data-dock-panel="actions">
          {dockPanelBody('actions')}
        </div>
      )}
      {mode === 'dock' && panel === 'events' && (
        <div className="flex-1 min-h-0 flex flex-col p-1" data-dock="panel" data-dock-panel="events">
          {dockPanelBody('events')}
        </div>
      )}
      {mode === 'dock' && panel === 'questions' && (
        <div className="flex-1 min-h-0 overflow-y-auto" data-dock="panel" data-dock-panel="questions">
          {dockPanelBody('questions')}
        </div>
      )}
      {mode === 'dock' && panel === 'songs' && (
        <div className="flex-1 min-h-0 overflow-y-auto" data-dock="panel" data-dock-panel="songs">
          {dockPanelBody('songs')}
        </div>
      )}
      {mode === 'dock' && panel === 'sound' && (
        <div className="flex-1 min-h-0 overflow-y-auto" data-dock="panel" data-dock-panel="sound">
          {dockPanelBody('sound')}
        </div>
      )}
      {mode === 'dock' && panel === 'plan' && (
        <div className="flex-1 min-h-0 overflow-y-auto" data-dock="panel" data-dock-panel="plan">
          {dockPanelBody('plan')}
        </div>
      )}
      {/* On every tab, while something is being read: stopping it cannot wait for the right tab. */}
      {mode === 'dock' && <SpeechBar state={(system.data as any).speech} control={(system.actions as any).speech} t={t} />}
      {/* On every tab: a dock that lost the server, or Twitch, looks just like a quiet chat. */}
      {mode === 'dock' && <DockNotice connected={system.link.connected} dropped={dropped} t={t} />}
      {/* Chat hidden and everything held: nobody should forget it is on, and the way out is here. */}
      {mode === 'dock' && <PanicBar panic={(system.data as any).panic} ask={(system.actions as any).panic} t={t} />}
      {/* What goes wrong with the stream itself: a muted microphone is worth more than any tab. */}
      {mode === 'dock' && <GuardBar guard={(system.data as any).streamGuard} request={(system.actions as any).streamGuard} canHide={!system.auth.isMod} t={t} />}
      {/* Ads coming or running, on every tab too: putting them off is only possible before they start. */}
      {mode === 'dock' && <AdBar ads={(system.data as any).adBreaks} request={(system.actions as any).twitchExtras} t={t} />}
      {mode === 'dock' && panel === 'chat' && ( <div className="relative mt-2 pt-3 border-t border-white/10 flex flex-col" data-dock-footer> <ChatFilterBar state={chatFilter} t={t} /> <div className="mb-2"><AutomodQueue held={(system.data as any).automodHeld || []} ask={system.actions.twitchMod} t={t} /></div> <div className="mb-2"><RedemptionQueue queue={(system.data as any).channelRewards?.queue || []} ask={(system.actions as any).twitchRewards} t={t} most={3} /></div> <div className="flex items-center gap-2 px-1 mb-1.5"> <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 opacity-60">{t.sendingAs}:</span>{system.status.twitchBot === 'connected' ? ( <div className="flex bg-zinc-900/80 p-0.5 rounded-lg border border-zinc-800 shadow-sm"> <button onClick={() => system.settings.setSenderRole('main')} data-dock-sender="main" className={`px-3 py-1 rounded-md text-[7px] font-black uppercase tracking-widest transition-all ${system.settings.senderRole === 'main' ? 'bg-current-accent text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}> {chatT.mainAccount} </button> <button onClick={() => system.settings.setSenderRole('bot')} data-dock-sender="bot" className={`px-3 py-1 rounded-md text-[7px] font-black uppercase tracking-widest transition-all ${system.settings.senderRole === 'bot' ? 'bg-blue-600 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}> {t.botAccount} </button> </div> ) : ( <span className="text-[8px] font-black uppercase tracking-widest text-current-accent opacity-60"> {chatT.mainAccount} {chatTwitchUser?.display_name ? `(${chatTwitchUser.display_name})` : ''} </span> )} <SendToPicker value={(system.settings as any).sendTo} set={(system.settings as any).setSendTo} authorised={Boolean((system.connections as any).youtubeAuthorised)} live={Boolean((system.connections as any).youtubeLive)} unitsUsed={(system.data as any).stats?.youtubeUnitsUsed} t={t} /> <div className="ml-auto flex items-center gap-1"><ChatFilterButton state={chatFilter} t={t} /><ChatModes ask={system.actions.twitchMod} t={t} panic={(system.data as any).panic} askPanic={(system.actions as any).panic} />
          <button onClick={system.data.clearChat} title={t.clearChat} data-dock-clear className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5 transition-colors"><Trash2 size={13} /></button>
        </div> </div> {sendError && <p role="alert" data-dock="send-error" className="px-1 mb-1.5 text-[10px] font-bold leading-snug text-red-400">{sendError}</p>} <div className="flex gap-2 items-stretch"> <div className="flex-1 bg-zinc-900/50 rounded-xl border border-zinc-800 flex items-center px-4 pr-1 relative"> <SendBox boxRef={chatInputRef} value={messageInput} setValue={setMessageInput} onSend={handleSendMessage} from={sendSuggest} t={t} placeholder={chatSendable ? t.typeGlobal : chatWaiting ? t.connecting : t.refuseTwitchOffline} disabled={!chatSendable} className="bg-transparent border-none outline-none w-full text-xs font-bold text-zinc-400 disabled:opacity-50 pr-8 py-3" /> <button onClick={handlePickerOpen} data-dock-emoji className="p-2 text-zinc-500 hover:text-white transition-colors" title={t.addEmoji || 'Add emoji'}> <Smile size={14} /> </button> </div> <Button onClick={handleSendMessage} icon={<Send size={16} />} className="font-extrabold px-4" disabled={!chatSendable || !messageInput.trim()}> <span className="hidden xs:inline">{t.send}</span> </Button> </div> </div> )} </div> </div> </div> ); }

  /**
   * The sidebar's markup — a plain function that is called, rather than a
   * component rendered as an element.
   *
   * As a component it was declared inside App, so every App render produced a
   * new component type. React cannot know the new type is "the same" as the
   * old one, so it unmounted the whole sidebar and built it again from
   * scratch — and a fresh DOM node has scrollTop 0. With the server pushing a
   * frame every few seconds, the nav scrolled itself back to the top roughly
   * once a second, and again on every click.
   *
   * Called as a function, the elements are reconciled in place and the
   * scroller keeps its DOM node, and therefore its scroll position. It must
   * stay hook-free for that reason: hooks here would belong to App.
   */
  const goTo = (next: AppView) => { setView(next); setIsMobileMenuOpen(false); };
  const pollOpen = (system.data as any).poll?.mode === 'open';
  const giveawayOpen = (system.data as any).giveaway?.mode === 'open';
  const remoteSending = ((system.data as any).remotePlayers?.seats || []).some((s: any) => s.status?.state === 'live');
  // A newer version out (server/engine/updater.js), unless it is the one that would not start.
  const updates = (system.data as any).updates;
  const updateOut = updates?.enabled && updates.available && updates.latest && !(updates.failed || []).includes(updates.latest.version) ? updates.latest.version : '';
  const I = 18;
  /*
    By when a screen is used: live, the community, what is on screen,
    Discord, automation, setup. Each is the screen's own name and icon; a
    pair that is one thing (the clocks, the role menus) is one entry, opened
    on whichever of the two was last used, with tabs between them.
  */
  const navSections: NavSection[] = [
    { id: 'live', label: t.navLive || 'Live', items: [
      { view: 'dashboard', label: t.dashboard, icon: <Layout size={I} /> },
      { view: 'assets', label: t.chatDock, icon: <Package size={I} />, keywords: 'chat' },
      { view: 'events', label: t.eventsDock, icon: <List size={I} />, keywords: 'events thank eventos' },
      { view: 'plan', label: t.planNav || 'Stream plan', icon: <ListOrdered size={I} /> },
      { view: 'questions', label: t.questionsNav || 'Questions', icon: <MessageCircleQuestion size={I} />, number: waitingQuestions || undefined },
      { view: 'polls', label: t.pollsNav || 'Polls', icon: <BarChart3 size={I} />, dot: pollOpen ? 'on' : undefined, hint: pollOpen ? (t.navRunning || 'Running now') : undefined },
      { view: 'giveaway', label: t.giveawayNav || 'Giveaways', icon: <Gift size={I} />, dot: giveawayOpen ? 'on' : undefined, hint: giveawayOpen ? (t.navRunning || 'Running now') : undefined },
      { view: 'run', label: t.gameNav || 'Game', icon: <Gamepad2 size={I} />, keywords: 'run title category juego' },
      { view: 'counters', label: t.countersNav || 'Counters', icon: <Hash size={I} />, keywords: 'deaths muertes count contar jumpscares sustos número' },
      { view: 'versus', label: t.versusNav, icon: <Swords size={I} />, keywords: 'versus vs score scoreboard match points marcador partida puntos duelo best of', dot: (system.data as any).versus?.shown ? 'on' : undefined, hint: (system.data as any).versus?.shown ? t.versusShown : undefined },
      { view: 'bracket', label: t.bracketNav, icon: <Network size={I} />, keywords: 'tournament bracket torneo llaves llave eliminatoria cup copa final', dot: (system.data as any).bracket?.shown ? 'on' : undefined, hint: (system.data as any).bracket?.shown ? t.versusShown : undefined },
      { view: 'people', label: t.navPeopleOnStream || 'People on stream', icon: <Video size={I} />, keywords: `who host guests commentators nameplates ${t.peopleNav || ''}` },
      { view: 'players', label: t.navGameNight || 'Game night', icon: <Users size={I} />, keywords: `players among us ${t.playersNav || ''}` },
      { view: 'remote-players', label: t.remotePlayersNav || 'Remote players', icon: <Cast size={I} />, keywords: 'vdo ninja co-op guests 4 players jugadores remotos invite', dot: remoteSending ? 'on' : undefined, hint: remoteSending ? (t.remoteNavSending || 'Somebody is sending') : undefined },
    ] },
    { id: 'community', label: t.navCommunity || 'Community', items: [
      { view: 'levels', label: t.levels || 'Levels & XP', icon: <Trophy size={I} />, keywords: 'xp ranks niveles' },
      { view: 'points', label: t.pointsNav || 'Points', icon: <Coins size={I} />, keywords: 'shop tienda puntos' },
      { view: 'requests', label: t.requestsNav || 'Game requests', icon: <Inbox size={I} />, number: newRequests || undefined, hint: newRequests ? fill(t.navNewRequests || '{count} new since you last looked', { count: newRequests }) : undefined },
      { view: 'songs', label: t.songsNav || 'Song requests', icon: <Music size={I} />, number: songsWaiting || undefined, keywords: 'spotify music queue sr canciones música pedir' },
      { view: 'quotes', label: t.quotesNav || 'Quotes', icon: <MessageSquareQuote size={I} />, keywords: 'quote frases citas dichos said' },
      { view: 'streams', label: t.streamsNav || 'Streams', icon: <History size={I} />, keywords: 'history vod chapters historial' },
      // The viewers' own page, a program of its own (server/engine/community.js).
      { view: 'community-page', label: t.communityNav || 'Community page', icon: <Globe2 size={I} />, keywords: 'viewers page website web sign in signin comunidad página espectadores' },
    ] },
    { id: 'screen', label: t.navOnScreen || 'On screen', items: [
      { view: 'layouts', label: t.layouts || 'Overlays', icon: <Layers size={I} />, keywords: 'layouts canvas scenes' },
      { view: 'alerts', label: t.alerts || 'Alerts', icon: <Bell size={I} /> },
      { view: 'omnibar', label: t.omnibar || 'Omnibar', icon: <Radio size={I} /> },
      { view: 'viewers', label: t.navViewerCount || 'Viewer count', icon: <Eye size={I} />, keywords: `viewers ${t.viewers || ''}` },
      { view: 'tags', label: t.navStreamLabels || 'Stream labels', icon: <Tag size={I} />, keywords: `tags latest follower subscriber donation ${t.tags || ''}` },
      { view: 'spotify-overlay', label: t.spotifyOverlay || 'Spotify Overlay', icon: <SpotifyIconComponent size={I} />, keywords: 'music song' },
      { view: lastOfPair.timers || 'countdown', also: ['countdown', 'timer'], label: t.navTimers || 'Timers', icon: <Clock size={I} />, keywords: `${t.countdown || 'countdown'} ${t.timer || 'timer'} clock` },
      { view: 'pngtuber', label: t.pngtuberNav || 'Avatar & mic', icon: <Mic size={I} />, keywords: 'pngtuber avatar voice microphone faces moves micrófono' },
      { view: 'pixel-avatars', label: t.pixelAvatarsNav || 'Pixel avatars', icon: <Sparkles size={I} /> },
      { view: 'library', label: t.navLooks || 'Looks', icon: <Palette size={I} />, keywords: `library styles css ${t.libraryNav || ''}` },
    ] },
    { id: 'discord', label: t.navDiscord || 'Discord', items: [
      { view: 'welcome-goodbye', label: t.welcomeGoodbye || 'Welcome & Goodbye', icon: <DoorOpen size={I} /> },
      { view: 'discord-pages', label: t.discordPagesNav || 'Discord pages', icon: <Newspaper size={I} /> },
      { view: 'role-management', label: t.roleManagement, icon: <Shield size={I} />, keywords: 'link accounts loyalty mod log' },
      { view: lastOfPair.roleMenus || 'reaction-roles', also: ['reaction-roles', 'discord-buttons'], label: t.navRoleMenus || 'Role menus', icon: <MousePointerClick size={I} />, keywords: `${t.reactionRoles || ''} ${t.discordButtons || ''}` },
      { view: 'speech', label: t.speechNav || 'Text-to-speech', icon: <Speech size={I} />, keywords: 'tts voz leer hablar stop pause pausar read aloud blocked words palabras' },
      { view: 'voice', label: t.voiceNav || 'Voice call', icon: <Headphones size={I} /> },
      { view: 'go-live', label: t.goLiveNav || 'Go live', icon: <Megaphone size={I} />, keywords: 'announce highlights dms anuncio' },
    ] },
    { id: 'automation', label: t.navAutomation || 'Automation', items: [
      { view: 'studio', label: t.commands, icon: <Terminal size={I} /> },
      { view: 'actions', label: t.actions, icon: <Zap size={I} /> },
      { view: 'dock-actions', label: t.dockActions, icon: <LayoutGrid size={I} /> },
    ] },
    { id: 'setup', label: t.navSetup || 'Setup', items: [
      { view: 'gallery', label: t.connections, icon: <Share2 size={I} />, keywords: 'obs stream guard warnings mic muted disk avisos micrófono silencio disco', dot: dropped.length ? 'alert' : undefined, hint: dropped.length ? fill(t.navDropped || '{names} dropped since it was on', { names: dropped.join(', ') }) : undefined },
      { view: 'twitch', label: t.twitchNav || 'Twitch', icon: <TwitchIcon size={I} />, keywords: 'raid shoutout hype clips schedule horario calendario vacation vacaciones ads anuncios rewards recompensas puntos canje warnings avisos advertencias' },
      // The chat filter and the panic button (server/engine/chat-protection.js).
      { view: 'protection', label: t.protectionNav || 'Chat protection', icon: <ShieldAlert size={I} />, keywords: 'spam filter links caps banned words panic hate raid filtro enlaces mayúsculas palabras prohibidas pánico botón emergencia permit', dot: (system.data as any).panic?.on ? 'alert' : undefined, hint: (system.data as any).panic?.on ? t.panicTitle : undefined },
      // Who has signed in as a moderator, and what they did: the streamer's own (server/api/ws.js MODERATORS).
      { view: 'moderators', label: t.moderatorsNav || 'Moderators', icon: <ShieldCheck size={I} />, keywords: 'mods moderadores sign in access sesión acceso log' },
      // Where the app has been and is going: every release, and the major updates planned.
      { view: 'roadmap', label: t.roadmapNav || 'Roadmap', icon: <GitBranch size={I} />, keywords: 'changelog changes updates versions what new novedades cambios versiones hoja de ruta plan' },
      { view: 'settings', label: t.settings, icon: <SettingsIcon size={I} />, keywords: 'language theme idioma version versión about acerca backup update actualizar', dot: updateOut ? 'news' : undefined, hint: updateOut ? fill(t.updatesAvailable || 'Version {version} is out', { version: updateOut }) : undefined },
      // Last in the menu: where somebody new starts, counting the setup steps still to do.
      { view: 'guides', label: t.guidesNav || 'Guides', icon: <BookOpen size={I} />, keywords: 'help ayuda tutorial start empezar setup configurar how como glossary glosario',
        number: guidesReady && setupProgress.left ? setupProgress.left : undefined,
        hint: guidesReady && setupProgress.left ? fill(t.guidesNavLeft || '{count} setup steps left', { count: setupProgress.left }) : undefined },
    ] },
  ];
  // A moderator's menu: without the streamer's own screens.
  const shownSections = system.auth.isMod
    ? navSections.map((sec) => ({ ...sec, items: sec.items.filter((item) => !MOD_HIDDEN_VIEWS.has(item.view)) })).filter((sec) => sec.items.length)
    : navSections;
  // Every screen for the search, the paired ones each under its own name too.
  const searchEntries: SearchEntry[] = [
    ...shownSections.flatMap((sec) => sec.items.map((item) => ({ view: item.view, label: item.label, section: sec.label, icon: item.icon, keywords: item.keywords }))),
    { view: 'countdown', label: t.countdown || 'Countdown', section: t.navOnScreen || 'On screen', icon: <Clock size={I} /> },
    { view: 'timer', label: t.timer || 'Timer', section: t.navOnScreen || 'On screen', icon: <Clock size={I} />, keywords: 'run' },
    { view: 'reaction-roles', label: t.reactionRoles, section: t.navDiscord || 'Discord', icon: <MousePointerClick size={I} /> },
    { view: 'discord-buttons', label: t.discordButtons || 'Discord Buttons', section: t.navDiscord || 'Discord', icon: <GripHorizontal size={I} /> },
    // Each guide by its title, opened where it is.
    ...(system.auth.isMod ? [] : guides?.GUIDES || []).map((g: any) => ({
      view: 'guides' as AppView,
      label: (system.settings.language === 'es' ? g.es : g.en).title,
      section: t.guidesNav || 'Guides',
      icon: <BookOpen size={I} />,
      // Found by its name in either language, the screens it is about, and what it is ("omnilayer", "remote players").
      keywords: `${g.id.split('-').join(' ')} ${g.en.title} ${g.es.title} ${g.screens.map((s: string) => viewNames[s as AppView] || '').join(' ')}`,
      onChoose: () => openGuideAt(g.id),
    })),
  ];
  const statusMarks = [
    { id: 'twitch', name: 'Twitch', icon: <TwitchIcon size={13} />, ok: system.status.twitch === 'connected' },
    { id: 'twitchBot', name: 'Twitch Bot', icon: <Bot size={13} />, ok: system.status.twitchBot === 'connected' },
    { id: 'tiktok', name: 'TikTok', icon: <TikTokIcon size={13} />, ok: system.status.tiktok === 'connected' },
    { id: 'discord', name: 'Discord', icon: <DiscordIcon size={13} />, ok: system.status.discord === 'connected' },
    { id: 'obs', name: 'OBS', icon: <Monitor size={13} />, ok: system.status.obs === 'connected' },
    { id: 'spotify', name: 'Spotify', icon: <SpotifyIconComponent size={13} />, ok: system.status.spotify === 'connected' },
    { id: 'youtube', name: 'YouTube', icon: <PlatformMark platform="youtube" size={13} plain />, ok: system.status.youtube === 'connected' },
  ];
  // The phone's bar: what is pressed mid-stream.
  const phoneItems = [
    navSections[0].items[0],
    { ...navSections[0].items[1], label: t.chat || 'Chat' },
    { ...navSections[0].items[3], label: t.dockTabPlan || 'Plan' },
    navSections[0].items[4],
  ];

  const renderSidebar = (isMobile?: boolean) => (
    <>
      <div className={`shrink-0 p-6 flex items-center gap-3 ${isMobile ? 'justify-between' : ''}`}>
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-gradient-to-tr from-rose-500 to-rose-600 rounded-lg flex items-center justify-center text-white shadow-lg shadow-rose-500/20">
            <Logo className="w-5 h-5" />
          </div>
          <span className={`font-black tracking-tight text-lg ${activeTheme.id === 'light' ? 'text-zinc-900' : 'text-white'}`}>SIMON SAYS</span>
        </div>
        {isMobile && ( <button onClick={() => setIsMobileMenuOpen(false)} className="text-zinc-500 hover:text-white transition-colors"> <X size={24} /> </button> )}
      </div>
      <div className="shrink-0 px-4 pb-2">
        <SearchButton onOpen={() => { setSearchOpen(true); }} t={t} light={activeTheme.id === 'light'} />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2 scrollbar-thin scrollbar-thumb-zinc-800" data-nav>
        <NavSections sections={shownSections} view={view} go={goTo} />
      </div>
      <div className="shrink-0 p-4 border-t border-zinc-800/50">
        <StatusRow marks={statusMarks} onOpen={() => { if (!system.auth.isMod) goTo('gallery'); }} label={t.connections} light={activeTheme.id === 'light'} />
      </div>
    </>
  );

  return (
    <div className={`ss-root h-dvh ${activeTheme.bgClass} ${activeTheme.textClass} font-sans flex overflow-hidden relative transition-colors duration-500`}>
      {accentStyles}
      {/* The hardware bar across the top. Desktop only: a phone has its own bar. Shown by ss-ui.css. */}
      <div className="ss-topbar hidden">
        <span className="ss-marks" aria-hidden="true"><i /><i /><i /></span>
        <span className="ss-topbar-name">SIMONSAYS.EXE // {t.ssConsole || 'Control console'}</span>
        <span className={`ss-onair ${(system.data as any).streamNow ? 'is-live' : ''}`}><i aria-hidden="true" />{(system.data as any).streamNow ? (t.ssOnAir || 'On air') : (t.ssOffAir || 'Off air')}</span>
        <span className="ss-topbar-spec">V{VERSION} · {window.location.host}</span>
      </div>

      {/* The link to the server: down, still loading, or something it refused. */}
      <LinkNotice link={system.link} t={t} />

      {/* Rendered above the view switch so the Actions screen can open it too. */}
      <CommandEditorModal
        isCommandModalOpen={isCommandModalOpen}
        setIsCommandModalOpen={handleCloseCommandModal}
        currentCommand={currentCommand}
        setCurrentCommand={setCurrentCommand}
        tempTriggers={tempTriggers}
        setTempTriggers={setTempTriggers}
        handleSaveCommand={handleSaveCommand}
        activeTheme={activeTheme}
        t={t}
      />

      {showIntro && ( <div className="ss-intro fixed inset-0 z-50 bg-[#050505] flex items-center justify-center font-sans overflow-hidden"> <div className="relative flex items-center justify-center"> <div className="absolute inset-0 bg-rose-500/20 blur-[100px] rounded-full animate-pulse"></div> <div className="relative z-10 flex flex-col items-center"> <div className="relative w-32 h-32 mb-8"> <div className="absolute inset-0 border-4 border-rose-500/30 rounded-full animate-[spin_3s_linear_infinite]"></div> <div className="absolute inset-2 border-4 border-rose-500/50 rounded-full border-t-transparent animate-[spin_2s_linear_infinite_reverse]"></div> <div className="absolute inset-0 flex items-center justify-center"> <Logo className="w-16 h-16 text-rose-500 animate-[pulse_2s_ease-in-out_infinite]" /> </div> </div> <h1 className="text-4xl md:text-6xl font-black tracking-tighter text-white mb-4 animate-[slide-up_0.8s_ease-out]"> SIMON SAYS </h1> <div className="h-1 w-24 bg-gradient-to-r from-transparent via-rose-500 to-transparent rounded-full animate-[width_1s_ease-out]"></div> </div> </div> </div> )}
      {/* A new install's first-run setup (engine/first-run.js): the streamer's, once, over everything else. */}
      {!system.auth.isMod && !showIntro && (system.data as any).firstRun?.done === false && (
        <FirstRun
          act={system.actions.firstRun}
          installAct={system.actions.install}
          language={system.settings.language}
          setLanguage={system.settings.setLanguage}
          onFinish={(toSetupSteps) => { if (toSetupSteps) { setGuidesTab('start'); setView('guides'); } }}
          t={t}
        />
      )}
      {isMobileMenuOpen && ( <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm md:hidden animate-fade-in" onClick={() => setIsMobileMenuOpen(false)} /> )}
      
      <aside className={`ss-nav fixed inset-y-0 left-0 z-[70] w-72 ${activeTheme.bgClass} border-r ${activeTheme.borderClass} md:hidden transform transition-transform duration-300 ease-out flex flex-col ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full shadow-none'}`}> {renderSidebar(true)} </aside>
      <aside className={`ss-nav w-64 shrink-0 h-full min-h-0 border-r ${activeTheme.borderClass} ${activeTheme.id === 'light' ? 'bg-white' : 'bg-zinc-950/50'} hidden md:flex flex-col transition-colors duration-300`}> {renderSidebar()} </aside>

      <main ref={mainRef} className="flex-1 overflow-y-auto relative pt-0">
        <PanicBar panic={(system.data as any).panic} ask={(system.actions as any).panic} className="mx-4 md:mx-8 mt-3" t={t} />
        {/*
          The bar is for phones only.

          All it holds is the menu button and the name of the screen you are
          on. On a desktop the sidebar is already open beside you with that
          screen lit up, so the bar was 64px of height repeating it. On a phone
          the sidebar is hidden behind that menu button, so both earn their
          place there.
        */}
        <div className={`md:hidden sticky top-0 z-40 h-16 ${activeTheme.bgClass}/80 backdrop-blur-md border-b ${activeTheme.borderClass} flex items-center justify-between px-4 md:px-8 transition-colors duration-300`}>
           <div className="flex items-center gap-4">
              <button onClick={() => setIsMobileMenuOpen(true)} className="md:hidden p-2 -ml-2 text-zinc-400 hover:text-white transition-colors" aria-label={t.uiOpenMenu || 'Open Menu'}> <Menu size={24} /> </button>
              <div className={`text-sm ${activeTheme.id === 'light' ? 'text-zinc-500' : 'text-zinc-400'} breadcrumbs truncate`}> <span className="opacity-50 uppercase tracking-widest text-[10px] font-bold hidden xs:inline">{t.commandCenter}</span> <span className="mx-2 hidden xs:inline">/</span> <span className={`${activeTheme.id === 'light' ? 'text-zinc-900' : 'text-white'} font-extrabold uppercase tracking-tight`}>{viewNames[view]}</span> </div>
           </div>
           {screenGuide && (
             <button type="button" onClick={() => openGuideAt(screenGuide.id)} className="p-2 -mr-2 text-zinc-500 hover:text-white" title={fill(t.guidesForScreen || 'Guide: {title}', { title: (system.settings.language === 'es' ? screenGuide.es : screenGuide.en).title })} data-screen-guide-phone={screenGuide.id}>
               <HelpCircle size={20} />
             </button>
           )}
        </div>

        {/*
          The width cap is for reading, not for editing.

          Long lines of form are hard to read, which is what max-w-7xl is for
          on every other screen. The overlay editor is a canvas, and capping it
          left 379px of a 1659px area — 23% — as empty margin either side while
          the canvas it was squeezing sat at 42% scale. The pixel avatar
          editor is a canvas too.
        */}
        {/* The 4rem is the bar above, which only a phone still has. */}
        <div className={`${view === 'layouts' || view === 'pixel-avatars' ? '' : 'max-w-7xl'} relative mx-auto p-4 sm:p-6 md:p-10 h-[calc(100dvh-4rem)] md:h-dvh`}>
          {/* The page line, in the empty margin above the screen, so nothing moves. Shown by ss-ui.css. */}
          <div className="ss-pagehead hidden">{specIndex(shownSections, view)?.code} // {viewNames[view]}<span className="ss-pagehead-twin" aria-hidden="true">{specIndex(shownSections, view)?.twin}</span></div>
          {/*
            The screen's guide, a press away: in the margin above it, where no
            screen puts anything, so it never covers a screen's own buttons.
          */}
          {screenGuide && (
            <button
              type="button"
              onClick={() => openGuideAt(screenGuide.id)}
              className="hidden md:flex absolute top-2 right-10 h-7 items-center gap-1.5 px-2.5 rounded-full text-[10px] font-bold text-zinc-500 hover:text-white hover:bg-zinc-900/60 transition-colors z-10"
              title={t.guidesHelpHint || 'How this screen works'}
              data-screen-guide={screenGuide.id}
            >
              <HelpCircle size={13} />
              {fill(t.guidesForScreen || 'Guide: {title}', { title: (system.settings.language === 'es' ? screenGuide.es : screenGuide.en).title })}
            </button>
          )}
          {/*
            The profile bar for whichever section is open.

            Rendered here rather than inside each view because one group spans
            several screens — commands, actions and dock actions share a profile
            — and because a view should not have to know profiles exist to have
            one. Views not in the map simply get no bar.
          */}
          {/* Two screens that are one thing: tabs between them, at the top of each. */}
          {(view === 'countdown' || view === 'timer') && (
            <ScreenTabs view={view} go={goTo} tabs={[{ view: 'countdown', label: t.countdown || 'Countdown' }, { view: 'timer', label: t.timer || 'Timer' }]} />
          )}
          {(view === 'reaction-roles' || view === 'discord-buttons') && (
            <ScreenTabs view={view} go={goTo} tabs={[{ view: 'reaction-roles', label: t.reactionRoles }, { view: 'discord-buttons', label: t.discordButtons || 'Discord Buttons' }]} />
          )}
          {/* A moderator's dock and deck are their own (server/engine/mod-decks.js): said where they are changed. */}
          {system.auth.isMod && (view === 'assets' || view === 'dock-actions') && (
            <p className="mb-6 glass-panel rounded-2xl border border-current-accent/30 px-4 py-3 text-[11px] text-zinc-300 leading-relaxed" data-mod-own-dock>
              {t.modOwnDock || 'This dock is your own: what you change here changes yours only, and the streamer’s stays as it is.'}
            </p>
          )}
          {PROFILE_GROUP_FOR_VIEW[view] && (
            <div className="mb-6">
              <ProfileSwitcher
                group={PROFILE_GROUP_FOR_VIEW[view]}
                profiles={(system.data as any).profiles || []}
                actions={system.actions}
                looking={system.auth.isMod ? (PROFILE_GROUP_FOR_VIEW[view] === 'overlays' ? 'browse' : 'fixed') : undefined}
                link={system.link}
                t={t}
              />
            </div>
          )}
          <Suspense fallback={<ScreenLoading t={t} />}>
           {view === 'settings' && ( 
             <SettingsView 
               activeTheme={activeTheme} 
               activeThemeId={system.settings.activeThemeId} 
               setActiveThemeId={system.settings.setActiveThemeId} 
               language={system.settings.language} 
               setLanguage={system.settings.setLanguage} 
               exportConfig={system.actions.exportConfig}
               importConfig={system.actions.importConfig}
               serverVersion={(system.data as any).serverVersion}
               updates={(system.data as any).updates}
               updatesAct={system.actions.updates}
               installAct={system.actions.install}
               backupsAct={system.actions.backups}
               awayAct={system.actions.awayBackup}
               driveLogin={system.youtube.driveLogin}
               openConnections={() => goTo('gallery')}
               firstRunAct={system.actions.firstRun}
               openRoadmap={() => goTo('roadmap')}
               auth={system.auth}
               t={t} 
             /> 
           )}
           {view === 'community-page' && (
             <CommunityView
               ask={system.actions.community}
               isMod={system.auth.isMod}
               language={system.settings.language}
               light={activeTheme.id === 'light'}
               openConnections={() => goTo('gallery')}
               t={t}
             />
           )}
           {view === 'moderators' && (
             <ModeratorsView
               ask={system.auth.moderators}
               language={system.settings.language}
               light={activeTheme.id === 'light'}
               openSettings={() => goTo('settings')}
               t={t}
             />
           )}
           {view === 'roadmap' && (
             <RoadmapView
               t={t}
               activeTheme={activeTheme}
               language={system.settings.language}
               updates={(system.data as any).updates}
               openUpdates={() => goTo('settings')}
             />
           )}
           {view === 'dashboard' && ( <DashboardView activeTheme={activeTheme} t={t} setView={setView} spotify={system.spotify} setup={guidesReady ? setupProgress : null} isMod={system.auth.isMod} system={system} language={system.settings.language} openGuide={openGuideAt} dropped={dropped} updateOut={updateOut} /> )}
           {view === 'guides' && (
             <GuidesView
               t={t}
               system={system}
               go={goTo}
               screens={viewNames}
               progress={setupProgress}
               ticked={guidesTicked}
               setTicked={tickGuide}
               tab={guidesTab}
               setTab={setGuidesTab}
               openGuide={openGuide}
               setOpenGuide={setOpenGuide}
             />
           )}
           
           {view === 'studio' && (
             <StudioView
               commands={system.data.commands}
               setCommands={() => {}} // CRUD actions are used instead
               handleDeleteCommand={system.actions.deleteCommand}
               handleOpenCommandModal={handleOpenCommandModal}
               activeTheme={activeTheme}
               words={(system.data as any).streamWords}
               saveWords={(settings) => (system.actions as any).streamWords(settings).catch(() => null)}
               t={t}
             />
           )}

           {view === 'actions' && (
             <ActionsView
                counters={system.data.counterList}
                avatarActions={((system.data as any).pixelAvatars || []).flatMap((p: any) => (p.actions || []).map((a: any) => a.name))}
                omnibarSlots={(() => {
                  const bars: any[] = (system.data as any).omnibars || [];
                  const named = (bar: string, i: any) => (bars.length ? { ...i, name: `${bar}: ${i.name || i.label || i.text || i.id}` } : i);
                  return [
                    ...(system.data.omnibar?.items || []).filter((i: any) => i.type === 'text').map((i: any) => named(t.omnibarBarMain || 'Main', i)),
                    ...bars.flatMap((b) => (b.items || []).filter((i: any) => i.type === 'text').map((i: any) => named(b.name, i))),
                  ];
                })()}
                layouts={(system.data as any).layouts || []}
                sceneTypes={(system.data as any).omnilayer?.types || []}
                goalSlots={(() => {
                  // Every goal slot on every bar, named by bar and by what it is for.
                  const bars: any[] = [{ name: t.omnibarBarMain || 'Main', items: system.data.omnibar?.items || [] }, ...((system.data as any).omnibars || [])];
                  return bars.flatMap((b) => (b.items || []).filter((i: any) => i.type === 'goal').map((i: any) => ({
                    id: i.id, bar: b.name, name: i.text || i.name || i.label || i.id, source: i.goalSource || 'followers',
                  })));
                })()}
                countdownPresets={((system.data as any).countdown?.presets || []).map((p: any) => ({ id: p.id, name: p.name }))}
                seatNames={((system.data as any).remotePlayers?.seats || []).map((s: any) => s.name || '')}
                voice={(system.data as any).voice}
                regulars={(system.data as any).people?.regulars || []}
                listServerMembers={system.status.discord === 'connected' ? (system.actions as any).listServerMembers : undefined}
                streamActions={system.data.streamActions}
                laterSteps={(system.data as any).laterSteps || []}
                laterControl={(system.actions as any).laterControl}
                uploadAsset={system.actions.uploadAsset}
                setStreamActions={() => {}} // CRUD
                isActionModalOpen={isActionModalOpen}
                setIsActionModalOpen={setIsActionModalOpen}
                currentAction={currentAction}
                setCurrentAction={setCurrentAction}
                commands={system.data.commands}
                obsData={system.connections.obsData}
                availableRewards={system.connections.availableRewards}
                ownRewards={((system.data as any).channelRewards?.list || []).filter((r: any) => r.ours)}
                fetchTwitchRewards={system.actions.fetchTwitchRewards}
                handleSaveAction={handleSaveAction}
                handleDeleteAction={system.actions.deleteAction}
                handleTestAction={system.actions.testAction}
                handleOpenActionModal={handleOpenActionModal}
                handleOpenCommandModal={handleOpenCommandModal}
                addActionStep={addActionStep}
                removeActionStep={removeActionStep}
                moveActionStep={moveActionStep}
                updateActionStepConfig={updateActionStepConfig}
                updateTrigger={updateTrigger}
                updateTriggerConfig={updateTriggerConfig}
                activeTheme={activeTheme}
                discordEmojis={system.connections.discordEmojis} 
                discordChannels={system.connections.discordChannels}
                discordRoles={(system.data as any).discordRoles}
                t={t}
                searchCategories={system.actions.searchCategories} // Updated
             />
           )}



           {view === 'tags' && (
             <TagsView 
               streamTags={system.data.streamTags}
               tagOutputs={system.data.tagOutputs}
               setTagOutputs={system.actions.setTagOutputs}
               fetchTwitchTags={system.actions.fetchTwitchTags}
               syncTagOutputs={system.actions.syncTagOutputs}
               obsStatus={system.status.obs}
               obsData={system.connections.obsData}
               setView={setView}
               activeTheme={activeTheme}
               t={t}
             />
           )}

           {view === 'twitch' && (
             <TwitchView
               settings={(system.data as any).twitchExtras}
               hype={(system.data as any).hypeTrain}
               schedule={(system.data as any).twitchSchedule}
               searchCategories={system.actions.searchCategories}
               scopes={(system.data as any).twitchScopes}
               request={(system.actions as any).twitchExtras}
               ads={(system.data as any).adBreaks}
               adSettings={(system.data as any).adSettings}
               rewards={(system.data as any).channelRewards}
               rewardsAsk={(system.actions as any).twitchRewards}
               warnSettings={(system.data as any).warnSettings}
               warned={(system.data as any).chatWarnings}
               modAsk={system.actions.twitchMod}
               isMod={Boolean(system.auth.isMod)}
               language={system.settings.language}
               t={t}
             />
           )}

           {view === 'pngtuber' && (
             <PngtuberView
               settings={(system.data as any).micSettings}
               talk={(system.data as any).micTalk}
               level={(system.data as any).micLevel}
               asked={(system.data as any).avatarFace}
               sources={(system.connections as any).obsData?.sources || []}
               obsConnected={system.status.obs === 'connected'}
               save={(system.actions as any).setMic}
               meter={(system.actions as any).micMeter}
               listen={(system.actions as any).micListen}
               face={(system.actions as any).avatarFace}
               dress={(system.actions as any).avatarDress}
               undress={(system.actions as any).avatarUndress}
               dressed={(system.data as any).avatarDress}
               act={(system.actions as any).avatarAction}
               acted={(system.data as any).avatarAction}
               pixelAvatars={(system.data as any).pixelAvatars || []}
               layerFaces={pngtuberFaceNames((system.data as any).layouts)}
               t={t}
             />
           )}

           {view === 'go-live' && (
             <GoLiveView
               settings={(system.data as any).announce}
               channels={system.connections.discordChannels}
               roles={(system.data as any).discordRoles}
               save={(system.actions as any).setAnnounce}
               test={(system.actions as any).testAnnounce}
               testRecap={(system.actions as any).testRecap}
               scheduleEvents={(system.data as any).scheduleEvents}
               saveScheduleEvents={(system.actions as any).setScheduleEvents}
               syncScheduleEvents={(system.actions as any).syncScheduleEvents}
               streamsOnSchedule={((system.data as any).twitchSchedule?.segments || []).length}
               listAssets={system.actions.listAssets}
               uploadAsset={system.actions.uploadAsset}
               botConnected={system.status.discord === 'connected'}
               highlights={(system.data as any).highlights}
               highlightsControl={(system.actions as any).highlights}
               liveDms={(system.data as any).liveDms}
               liveDmsControl={(system.actions as any).liveDms}
               t={t}
             />
           )}

           {view === 'voice' && (
             <VoiceView
               pixelAvatars={(system.data as any).pixelAvatars || []}
               voice={(system.data as any).voice}
               channels={system.connections.discordChannels}
               setVoice={(system.actions as any).setVoice}
               botConnected={system.status.discord === 'connected'}
               listAssets={system.actions.listAssets}
               uploadAsset={system.actions.uploadAsset}
               layouts={(system.data as any).layouts || []}
               listServerMembers={(system.actions as any).listServerMembers}
               t={t}
             />
           )}

           {view === 'role-management' && (
             <RoleManagementViewConnected 
               activeTheme={activeTheme}
               t={t}
               system={system}
             />
           )}

           {view === 'reaction-roles' && (
             <ReactionRolesView
               activeTheme={activeTheme}
               t={t}
               system={system}
             />
           )}

           {view === 'discord-buttons' && (
             <DiscordButtonsView 
               activeTheme={activeTheme}
               t={t}
               system={system}
             />
           )}

           {view === 'welcome-goodbye' && (
             <WelcomeGoodbyeView
               activeTheme={activeTheme}
               t={t}
               system={system}
             />
           )}

           {view === 'discord-pages' && (
             <DiscordPagesView
               pages={(system.data as any).discordPages || []}
               control={(system.actions as any).discordPages}
               channels={system.connections.discordChannels || []}
               roles={(system.data as any).discordRoles || []}
               emojis={system.connections.discordEmojis || []}
               testChannelId={(system.data as any).welcomeGoodbyeConfig?.testChannelId}
               listAssets={system.actions.listAssets}
               uploadAsset={system.actions.uploadAsset}
               botConnected={system.status.discord === 'connected'}
               botName={(() => { const m: any = system.connections.botMember; return m?.nick || m?.user?.global_name || m?.user?.username; })()}
               botAvatar={(() => { const u: any = (system.connections.botMember as any)?.user; return u?.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=80` : undefined; })()}
               t={t}
             />
           )}

           {view === 'timer' && (
             <TimerView
                state={(system.data as any).stopwatch}
                control={(system.actions as any).stopwatch}
                activeTheme={activeTheme}
                t={t}
             />
           )}

           {view === 'countdown' && (
             <CountdownView
                state={system.data.countdown}
                control={system.actions.countdown}
                activeTheme={activeTheme}
                t={t}
             />
           )}

           {view === 'viewers' && (
             <ViewersView
                config={(system.data as any).viewers}
                setViewers={(system.actions as any).setViewers}
                stats={(system.data as any).stats}
                status={system.status}
                activeTheme={activeTheme}
                t={t}
             />
           )}

           {view === 'omnibar' && (() => {
             const bars: any[] = (system.data as any).omnibars || [];
             const bar = omnibarBar === 'main' ? null : bars.find((b) => b.id === omnibarBar) || null;
             // How many layers show each bar, so deleting one can say what it changes.
             const usedBy: Record<string, number> = {};
             for (const layout of ((system.data as any).layouts || [])) {
               for (const layer of (layout.layers || [])) {
                 if (layer.type === 'omnibar' && layer.config?.bar) usedBy[layer.config.bar] = (usedBy[layer.config.bar] || 0) + 1;
               }
             }
             return (
             <>
             <OmnibarBarPicker
                main={system.data.omnibar}
                bars={bars}
                selected={bar ? bar.id : 'main'}
                onSelect={setOmnibarBar}
                setOmnibars={system.actions.setOmnibars}
                usedBy={usedBy}
                t={t}
             />
             <OmnibarView
                /* A different bar is a different screen's worth of open rows and drafts. */
                key={bar ? bar.id : 'main'}
                barId={bar?.id}
                config={bar || system.data.omnibar}
                stats={(system.data as any).stats}
                setOmnibar={bar
                  ? (next: any) => system.actions.setOmnibars(bars.map((b) => (b.id === bar.id ? { ...next, id: b.id, name: b.name } : b)))
                  : system.actions.setOmnibar}
                tags={system.data.streamTags}
                leaderboard={system.data.leaderboard}
                track={system.spotify.state.track}
                upNext={system.spotify.state.upNext}
                countdown={system.data.countdown}
                commands={system.data.commands}
                subscribers={(system.data as any).subscribers}
                events={(system.data as any).viewerEvents}
                listAssets={system.actions.listAssets}
                uploadAsset={system.actions.uploadAsset}
                activeTheme={activeTheme}
                t={t}
             />
             </>
             );
           })()}

           {view === 'alerts' && (
             <AlertsView
                counters={system.data.counterList}
                alerts={system.data.alertConfigs}
                saveAlert={system.actions.saveAlertConfig}
                deleteAlert={system.actions.deleteAlert}
                testAlert={system.actions.testAlert}
                viewerEvents={(system.data as any).viewerEvents}
                alertGate={(system.data as any).alertGate}
                alertControl={(system.actions as any).alertControl}
                rewards={system.connections.availableRewards}
                fetchRewards={system.actions.fetchTwitchRewards}
                uploadAsset={system.actions.uploadAsset}
                activeTheme={activeTheme}
                t={t}
             />
           )}

           {view === 'pixel-avatars' && (
             <PixelAvatarsView
               avatars={(system.data as any).pixelAvatars || []}
               request={(system.actions as any).pixelAvatars}
               listAssets={system.actions.listAssets}
               uploadAsset={system.actions.uploadAsset}
               t={t}
             />
           )}

           {view === 'library' && (
             <LibraryView
               layouts={(system.data as any).layouts || []}
               setLayouts={system.actions.setLayouts}
               system={system}
               readOnly={system.auth.isMod}
               t={t}
             />
           )}

           {view === 'layouts' && (
             <LayoutsView
                listAssets={system.actions.listAssets}
                uploadAsset={system.actions.uploadAsset}
                layouts={(system.data as any).layouts || []}
                setLayouts={system.actions.setLayouts}
                system={system}
                readOnly={system.auth.isMod}
                obsScenes={(system.connections.obsData?.scenes || []).map((s: any) => s.sceneName).filter(Boolean)}
                obsCurrentScene={system.connections.obsData?.currentScene || ''}
                obsConnected={system.status.obs === 'connected'}
                activeTheme={activeTheme}
                t={t}
             />
           )}

           {view === 'dock-actions' && (
             <DockActionsView
                counters={system.data.counterList}
                pixelAvatars={(system.data as any).pixelAvatars || []}
                dockButtons={system.data.dockButtons}
                streamActions={system.data.streamActions}
                setDockButtons={system.actions.setDockButtons}
                dockGrid={system.data.dockGrid}
                setDockGrid={system.actions.setDockGrid}
                runDockAction={system.actions.runDockAction}
                stats={(system.data as any).stats}
                live={deck}
                listAssets={system.actions.listAssets}
                uploadAsset={system.actions.uploadAsset}
                activeTheme={activeTheme}
                t={t}
             />
           )}

           {view === 'spotify-overlay' && (
             <SpotifyOverlayView
                activeTheme={activeTheme}
                t={t}
                spotify={system.spotify}
             />
           )}

           {view === 'levels' && (
             <LevelsView 
                activeTheme={activeTheme}
                t={t}
                system={system}
             />
           )}

           {view === 'gallery' && (
              <ConnectionsView
                guard={{ settings: (system.data as any).guardSettings, layouts: system.data.layouts, types: (system.data as any).omnilayer?.types, request: (system.actions as any).streamGuard }}
                tips={{ state: (system.data as any).tips, request: (system.actions as any).tips, openPage: () => setView('community-page'), lang: system.settings.language }}
                droidcamSettings={(system.connections as any).droidcam}
                droidcamProbe={(system.actions as any).droidcamProbe}
                setDroidcamSettings={(system.actions as any).setDroidcamSettings}
                youtube={(system as any).youtube}
                youtubeStatus={(system.status as any).youtube}
                youtubeClientId={(system.connections as any).youtubeClientId}
                youtubeHasSecret={(system.connections as any).youtubeHasSecret}
                youtubeAuthorised={(system.connections as any).youtubeAuthorised}
                youtubeCanEdit={(system.connections as any).youtubeCanEdit}
                youtubeHealth={(system.connections as any).youtubeHealth}
                youtubeLastMessageAt={lastYoutubeMessageAt(system.data.chatMessages)}
                youtubeChannel={(system.connections as any).youtubeChannel}
                twitchUser={system.connections.twitchUser}
                twitchStatus={system.status.twitch}
                handleTwitchLogin={system.actions.handleTwitchLogin}
                handleTwitchConnect={system.actions.handleTwitchConnect}
                handleTwitchLogout={system.actions.handleTwitchLogout}
                twitchBotUser={system.connections.twitchBotUser}
                twitchBotStatus={system.status.twitchBot}
                handleTwitchBotConnect={system.actions.handleTwitchBotConnect}
                handleTwitchBotLogout={system.actions.handleTwitchBotLogout}
                tiktokUrl={system.connections.tiktokUrl}
                setTiktokUrl={system.actions.setTiktokUrl}
                tiktokProxyUrl={system.connections.tiktokProxyUrl}
                setProxyUrl={system.actions.setTiktokProxyUrl}
                tiktokStatus={system.status.tiktok}
                handleTikTokConnect={system.actions.handleTikTokConnect}
                tiktokError={system.status.tiktokError}
                tiktokWatch={(system.status as any).tiktokWatch}
                
                // Discord Props
                discordToken={system.connections.discordToken}
                setDiscordToken={system.actions.setDiscordToken}
                discordChannelId={system.connections.discordChannelId}
                setDiscordChannelId={system.actions.setDiscordChannelId}
                discordStatus={system.status.discord}
                connectDiscord={system.actions.connectDiscord}
                disconnectDiscord={system.actions.disconnectDiscord}
                discordUser={system.connections.discordUser}
                discordProblem={(system.connections as any).discordProblem}
                discordCheck={(system.actions as any).discordCheck}
                openView={(next) => goTo(next as AppView)}
                
                // Passed from useDiscord hook via useStreamSystem
                guilds={system.connections.discordGuilds} 
                channels={system.connections.discordChannels}
                fetchChannels={system.actions.fetchDiscordChannels}
                // NEW: Connect specific channel
                handleDiscordConnect={system.actions.connectDiscordChannel}
                discordCommandsEverywhere={(system.connections as any).discordCommandsEverywhere !== false}
                setDiscordCommandsEverywhere={(system.actions as any).setDiscordCommandsEverywhere}
                discordGuildId={system.connections.discordGuildId}
                setDiscordGuildId={system.actions.setDiscordGuildId}

                relayConfig={system.settings.relayConfig}
                setRelayConfig={system.settings.setRelayConfig}

                obsStatus={system.status.obs}
                obsHost={system.connections.obsHost}
                setObsHost={system.actions.setObsHost}
                obsPort={system.connections.obsPort}
                setObsPort={system.actions.setObsPort}
                obsPassword={system.connections.obsPassword}
                setObsPassword={system.actions.setObsPassword}
                handleObsConnect={system.actions.handleObsConnect}
                obsData={system.connections.obsData}
                obsError={system.status.obsError}
                hasInsecureBlocked={hasInsecureBlocked}
                setInsecureAcknowledgeMode={setInsecureAcknowledgeMode}
                setShowInsecureModal={setShowInsecureModal}
                
                spotify={system.spotify}
                spotifyClientId={system.connections.spotifyClientId}
                setSpotifyClientId={system.actions.setSpotifyClientId}
                spotifyClientSecret={system.connections.spotifyClientSecret}
                setSpotifyClientSecret={system.actions.setSpotifyClientSecret}
                spotifyHasSecret={system.connections.spotifyHasSecret}
                discordBotToken={system.connections.discordBotToken} setDiscordBotToken={system.actions.setDiscordBotToken}
                discordHasBotToken={system.connections.discordHasBotToken}
                discordClientSecret={system.connections.discordClientSecret} setDiscordClientSecret={system.actions.setDiscordClientSecret}
                discordHasClientSecret={system.connections.discordHasClientSecret}
                tiktokSignKey={system.connections.tiktokSignKey} setTiktokSignKey={system.actions.setTiktokSignKey}
                tiktokHasSignKey={system.connections.tiktokHasSignKey}
                geminiKey={system.connections.geminiKey} setGeminiKey={system.actions.setGeminiKey}
                hasGeminiKey={system.connections.hasGeminiKey}

                twitchClientId={system.connections.twitchClientId}
                setTwitchClientId={system.actions.setTwitchClientId}

                activeTheme={activeTheme}
                t={t}
              />
           )}
           
           {view === 'questions' && (
              <QuestionsView
                questions={(system.data as any).questions || { items: [], showingId: '' }}
                settings={(system.data as any).questionSettings}
                setStatus={system.actions.setQuestionStatus}
                show={system.actions.showQuestion}
                clear={system.actions.clearQuestions}
                control={system.actions.questions}
                fromDiscord={(system.data as any).discordQuestions}
                setFromDiscord={(system.actions as any).setDiscordQuestions}
                channels={system.connections.discordChannels || []}
                language={system.settings.language}
                t={t}
              />
            )}

           {view === 'polls' && (
              <PollsView
                settings={(system.data as any).pollSettings}
                history={(system.data as any).pollHistory}
                language={system.settings.language}
                poll={(system.data as any).poll}
                control={(system.actions as any).poll}
                players={(system.data as any).players}
                t={t}
              />
            )}

           {view === 'bracket' && (
              <BracketView
                bracket={(system.data as any).bracket}
                match={(system.data as any).versus}
                control={(system.actions as any).bracket}
                players={((system.data as any).players?.items || []).filter((p: any) => p.state === 'in').map((p: any) => p.name)}
                layouts={(system.data as any).layouts || []}
                setLayouts={system.actions.setLayouts}
                dockButtons={system.data.dockButtons}
                setDockButtons={system.actions.setDockButtons}
                dockPages={system.data.dockGrid?.pages}
                listAssets={system.actions.listAssets}
                uploadAsset={system.actions.uploadAsset}
                openVersus={() => setView('versus')}
                readOnly={system.auth.isMod}
                t={t}
              />
           )}

           {view === 'versus' && (
              <VersusView
                match={(system.data as any).versus}
                settings={(system.data as any).versusSettings}
                control={(system.actions as any).versus}
                bracket={(system.data as any).bracket}
                bracketControl={(system.actions as any).bracket}
                known={[...new Set<string>([
                  ...((system.data as any).people?.regulars || []).map((p: any) => p.name),
                  ...((system.data as any).players?.items || []).map((p: any) => p.name),
                  ...((system.data as any).remotePlayers?.seats || []).map((p: any) => p.name),
                  ...(system.data.chatMessages || []).slice(-80).map((m: any) => m.user),
                ].filter(Boolean))].slice(0, 80)}
                commands={system.data.commands}
                layouts={(system.data as any).layouts || []}
                setLayouts={system.actions.setLayouts}
                dockButtons={system.data.dockButtons}
                setDockButtons={system.actions.setDockButtons}
                dockPages={system.data.dockGrid?.pages}
                listAssets={system.actions.listAssets}
                uploadAsset={system.actions.uploadAsset}
                readOnly={system.auth.isMod}
                t={t}
              />
           )}

           {view === 'counters' && (
              <CountersView
                counters={system.data.counters}
                list={system.data.counterList}
                control={(system.actions as any).counterControl}
                layouts={(system.data as any).layouts || []}
                setLayouts={system.actions.setLayouts}
                dockButtons={system.data.dockButtons}
                setDockButtons={system.actions.setDockButtons}
                dockPages={system.data.dockGrid?.pages}
                emojis={system.connections.discordEmojis || []}
                readOnly={system.auth.isMod}
                t={t}
              />
           )}

           {view === 'protection' && (
              <ProtectionView
                settings={(system.data as any).protection}
                caught={(system.data as any).protectionCaught}
                panic={(system.data as any).panic}
                layouts={(system.data as any).layouts}
                types={(system.data as any).omnilayer?.types}
                isMod={Boolean(system.auth.isMod)}
                ask={(system.actions as any).protection}
                askPanic={(system.actions as any).panic}
                t={t}
              />
           )}

           {view === 'speech' && (
              <SpeechView state={(system.data as any).speech} control={(system.actions as any).speech} t={t} />
           )}

           {view === 'quotes' && (
              <QuotesView
                quotes={(system.data as any).quotes}
                settings={(system.data as any).quoteSettings}
                shown={(system.data as any).quoteShown}
                control={(system.actions as any).quotes}
                commands={system.data.commands}
                onOverlay={((system.data as any).layouts || []).some((l: any) => [l, l.vertical].some((side: any) => (side?.layers || []).some((x: any) => x.type === 'quote')))}
                language={system.settings.language}
                t={t}
              />
           )}

           {view === 'songs' && (
              <SongRequestsView state={songs} control={(system.actions as any).songRequests} connected={system.status.spotify === 'connected'} t={t} />
           )}

           {view === 'requests' && (
              <RequestsView state={(system.data as any).gameRequests} control={(system.actions as any).gameRequests} channels={system.connections.discordChannels || []} botConnected={system.status.discord === 'connected'} t={t} />
           )}

           {view === 'streams' && (
              <StreamsView streams={(system.actions as any).streams} t={t} />
           )}

           {view === 'points' && (
              <PointsView
                settings={(system.data as any).pointsSettings}
                control={(system.actions as any).points}
                slash={(system.data as any).slashCommands}
                slashControl={(system.actions as any).slashCommands}
                clientId={system.connections.discordToken}
                actions={(system.data.streamActions || []).map((a: any) => ({ id: a.id, name: a.name }))}
                channels={system.connections.discordChannels || []}
                emojis={system.connections.discordEmojis || []}
                botConnected={system.status.discord === 'connected'}
                t={t}
              />
           )}

           {view === 'giveaway' && (
              <GiveawayView
                giveaway={(system.data as any).giveaway}
                settings={(system.data as any).giveawaySettings}
                control={(system.actions as any).giveaway}
                channels={system.connections.discordChannels}
                roles={(system.data as any).discordRoles}
                botConnected={system.status.discord === 'connected'}
                t={t}
              />
            )}

           {view === 'remote-players' && (
              <RemotePlayersView
                remote={(system.data as any).remotePlayers}
                control={(system.actions as any).remotePlayers}
                obsConnected={system.status.obs === 'connected'}
                obsSources={(((system.connections as any)?.obsData?.sources || []) as any[]).map((i) => i.inputName).filter(Boolean)}
                discordConnected={system.status.discord === 'connected'}
                voice={(system.data as any).voice}
                regulars={(system.data as any).people?.regulars || []}
                listServerMembers={system.status.discord === 'connected' ? (system.actions as any).listServerMembers : undefined}
                t={t}
              />
            )}

           {view === 'players' && (
              <PlayersView
                players={(system.data as any).players || { items: [] }}
                setPlayers={(system.actions as any).setPlayers}
                t={t}
              />
            )}

           {/* Two screens, one record: both edit the run the card, the plates and the couch read. */}
           {view === 'run' && (
             <GameView
               run={(system.data as any).run || {}}
               setRun={system.actions.setRun}
               deaths={(system.data as any).counters?.deaths ?? 0}
               changeDeaths={(op, value) => system.actions.counter('deaths', op, value)}
               layouts={(system.data as any).layouts || []}
               t={t}
             />
           )}
           {view === 'people' && (
             <PeopleView
               run={(system.data as any).run || {}}
               setRun={system.actions.setRun}
               layouts={(system.data as any).layouts || []}
               people={(system.data as any).people}
               peopleControl={system.actions.people}
               voice={(system.data as any).voice}
               shoutout={(login: string) => system.actions.twitchExtras({ op: 'shoutout', target: login })}
               t={t}
             />
           )}

           {view === 'plan' && (
              <PlanView
                plan={(system.data as any).plan || { items: [], currentId: '', showDone: true }}
                setPlan={system.actions.setPlan}
                planGoto={system.actions.planGoto}
                saved={(system.data as any).planSaved || []}
                savedControl={system.actions.planSaved}
                searchCategories={system.actions.searchCategories}
                language={system.settings.language}
                t={t}
              />
            )}

           {view === 'assets' && viewerCard}
           {view === 'assets' && (
              <ChatDockView
                chat={system.settings}
                patchChat={(system.settings as any).patchChat}
                dockUrl={dockUrl}
                twitchStatus={system.status.twitch}
                tiktokStatus={system.status.tiktok}
                chatMessages={system.data.chatMessages}
                senderRole={system.settings.senderRole} setSenderRole={system.settings.setSenderRole}
                sendToPicker={<SendToPicker value={(system.settings as any).sendTo} set={(system.settings as any).setSendTo} authorised={Boolean((system.connections as any).youtubeAuthorised)} live={Boolean((system.connections as any).youtubeLive)} unitsUsed={(system.data as any).stats?.youtubeUnitsUsed} t={t} />}
                twitchBotStatus={system.status.twitchBot}
                twitchUser={chatTwitchUser}
                messageInput={messageInput} setMessageInput={setMessageInput} sendSuggest={sendSuggest} chatFilter={chatFilter}
                handleSendMessage={handleSendMessage}
                renderChatMessageHelper={renderChatMessageHelper}
                setView={setView}
                activeTheme={activeTheme}
                discordStatus={system.status.discord}
                youtubeStatus={system.status.youtube}
                canSend={chatSendable || system.status.discord === 'connected'}
                sendError={sendError}
                modTools={{ held: (system.data as any).automodHeld || [], ask: system.actions.twitchMod, panic: (system.data as any).panic, askPanic: (system.actions as any).panic }}
                t={chatT}
              />
           )}

           {view === 'events' && (
              <EventsDockView
                events={(system.data as any).viewerEvents || []}
                totals={(system.data as any).eventTotals}
                settings={(system.data as any).eventsDockSettings}
                run={system.actions.events}
                shoutout={(login: string) => system.actions.twitchExtras({ op: 'shoutout', target: login })}
                clearHistory={system.actions.clearEventHistory}
                activeTheme={activeTheme}
                language={system.settings.language}
                t={t}
              />
           )}
          </Suspense>
          {/* Room at the end of every screen for the phone's bar, so it never covers the last of it. */}
          <div className="h-20 md:hidden" aria-hidden data-phone-bar-room />
        </div>
      </main>
      <PhoneBar items={phoneItems} view={view} go={goTo} onMenu={() => setIsMobileMenuOpen(true)} t={t} />
      {searchOpen && <NavSearch entries={searchEntries} go={goTo} onClose={() => setSearchOpen(false)} t={t} />}
    </div>
  );
}
