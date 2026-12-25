/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What the deck's buttons show about the stream (shared/dock-live.js), out of
 * the data every screen has.
 */
export interface DeckLive {
  omnilayer?: any; layouts?: any[]; obsScene: string; onScreen: number;
  playing: boolean; alertsPaused: boolean; alertsHeld: number; speechPaused: boolean; speechOn: boolean; panic: boolean;
  recording: boolean; recordingPaused: boolean; light: boolean;
  timerRunning: boolean; countdownRunning: boolean; stopwatch?: any; countdown?: any;
  counters?: Record<string, number>; versus?: { shown: boolean; score: number[]; winnerUp?: { at: number } | null }; bracket?: { shown: boolean } | null; questionsWaiting: number;
  ticker?: { away: string[]; hand: Record<string, string> };
}

export function deckLive(data: any, track?: { isPlaying?: boolean } | null): DeckLive {
  const obs = data.obsData || {};
  // With OBS away, what it last said is not what is on.
  const there = obs.status === 'connected';
  return {
    omnilayer: data.omnilayer,
    layouts: data.layouts,
    obsScene: there ? obs.currentScene || '' : '',
    onScreen: Number(data.remotePlayers?.onScreen) || 0,
    playing: Boolean(track?.isPlaying),
    alertsPaused: Boolean(data.alertGate?.paused),
    alertsHeld: Number(data.alertGate?.held) || 0,
    speechPaused: Boolean(data.speech?.paused),
    speechOn: Boolean(data.speech?.settings?.on),
    panic: Boolean(data.panic?.on),
    recording: there && Boolean(obs.recordingStatus?.active),
    recordingPaused: there && Boolean(obs.recordingStatus?.active && obs.recordingStatus?.paused),
    light: Boolean(data.droidcamLight),
    timerRunning: data.stopwatch?.mode === 'running',
    countdownRunning: data.countdown?.mode === 'running',
    stopwatch: data.stopwatch,
    countdown: data.countdown,
    counters: data.counters,
    versus: data.versus,
    ticker: data.ticker,
    bracket: data.bracket,
    questionsWaiting: (data.questions?.items || []).filter((q: any) => q.status === 'approved' && q.id !== data.questions?.showingId).length,
  };
}
