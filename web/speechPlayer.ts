/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What this page reads aloud, one line at a time: messages the server hands
 * over (server/engine/speech.js), alerts read out, and voices made on the
 * server. It says when each begins and ends, and stops one or all, or holds
 * its place, when told.
 *
 * Its own line rather than the browser's, which can only be emptied whole and
 * knows nothing of a voice that arrives as a sound: the two used to talk over
 * each other.
 */

/**
 * The browser's voice list, waiting for it if it is not ready yet.
 *
 * `speechSynthesis.getVoices()` is populated asynchronously: the first call on
 * a freshly loaded document returns an empty array, and `voiceschanged` fires
 * once the list arrives. Looking the voice up at speak time therefore found
 * nothing for the very first utterance after the dock opened, left
 * `utterance.voice` unset, and the browser used its own default — which is
 * en-US regardless of what was selected. Every later utterance matched,
 * because that first call is itself what kicks the load off. Hence "the first
 * one of the day is in English".
 *
 * Uses addEventListener rather than assigning `onvoiceschanged`, which the
 * Actions editor also sets — assigning would silently unhook whichever loaded
 * second.
 */
let voiceListPromise: Promise<SpeechSynthesisVoice[]> | null = null;

export const getVoicesWhenReady = (): Promise<SpeechSynthesisVoice[]> => {
  if (!window.speechSynthesis) return Promise.resolve([]);

  const ready = window.speechSynthesis.getVoices();
  if (ready.length) return Promise.resolve(ready);

  // Cached so several utterances arriving at once share one wait.
  if (!voiceListPromise) {
    voiceListPromise = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.speechSynthesis.removeEventListener('voiceschanged', finish);
        clearTimeout(timer);
        voiceListPromise = null;
        resolve(window.speechSynthesis.getVoices());
      };
      // A browser with genuinely no voices never fires the event. Speak with
      // the default rather than swallowing the message.
      const timer = setTimeout(finish, 2000);
      window.speechSynthesis.addEventListener('voiceschanged', finish);
    });
  }
  return voiceListPromise;
};

/**
 * Find the chosen voice, tolerating engines that disagree about how to name it.
 *
 * Matched on `voiceURI` first, then on `name`. The URI is captured in whichever
 * browser authored the action, but the speaking surface is usually a different
 * one — the chat dock inside OBS runs CEF, not Chrome — and the two do not
 * always spell the identifier the same way for the same underlying voice.
 * `name` is what the operating system reports, so it travels better.
 *
 * If it is still missing, the list may not have finished arriving: some engines
 * fire `voiceschanged` more than once, adding voices each time. Rather than
 * silently falling back to the default and speaking the wrong language, wait
 * for one more round and look again.
 */
const resolveVoice = async (wanted: string): Promise<SpeechSynthesisVoice | undefined> => {
  const match = (list: SpeechSynthesisVoice[]) =>
    list.find((v) => v.voiceURI === wanted) || list.find((v) => v.name === wanted);

  let found = match(await getVoicesWhenReady());
  if (found) return found;

  found = await new Promise<SpeechSynthesisVoice | undefined>((resolve) => {
    const finish = () => {
      window.speechSynthesis.removeEventListener('voiceschanged', onChange);
      clearTimeout(timer);
      resolve(match(window.speechSynthesis.getVoices()));
    };
    const onChange = () => { if (match(window.speechSynthesis.getVoices())) finish(); };
    const timer = setTimeout(finish, 1500);
    window.speechSynthesis.addEventListener('voiceschanged', onChange);
  });

  if (!found) {
    // Leave a breadcrumb naming what was asked for and what this surface
    // actually has — the difference is the whole answer when speech comes out
    // in the wrong language.
    console.warn(
      `[tts] voice "${wanted}" is not available on this surface; speaking with the default. Available:`,
      window.speechSynthesis.getVoices().map((v) => v.name),
    );
  }
  return found;
};

export type Said = { id?: string; text?: string; voiceURI?: string; rate?: number; pitch?: number; volume?: number; audioBase64?: string };
type Line = Said & { stopped?: boolean; stop?: () => void; hold?: () => void; goOn?: () => void };

const lines: Line[] = [];
let reading = false;
let paused = false;
let report: (id: string, state: 'queued' | 'start' | 'end', error?: string) => void = () => {};
/** Who is told as each line begins and ends: the server. */
export const onSpeechReport = (fn: typeof report) => { report = fn; };

/** How often a line being read is looked at: some browsers never say that they finished. */
const LOOK_MS = 700;
/** A browser told to stop needs a moment before it speaks again. */
const BREATH_MS = 80;

/** A browser voice can hang half way and never say so: given up on, long after the line should have ended. */
let limit: ReturnType<typeof setTimeout> | undefined;
const watch = (line: Line) => {
  clearTimeout(limit);
  limit = setTimeout(() => { console.warn('[tts] gave up on a line that never ended'); line.stopped = true; line.stop?.(); }, ((line.text?.length || 200) / 13 / (line.rate || 1)) * 3000 + 20_000);
};

/** Settles once reading is not paused, or this line is stopped. */
const going = async (line: Line) => {
  while (paused && !line.stopped) await new Promise<void>((go) => { line.stop = go; line.goOn = go; });
};

/** Reads one line; settles when it ends, fails or is stopped. Answers what went wrong, if anything. */
async function read(line: Line): Promise<string> {
  await going(line);
  if (line.stopped) return '';
  const begun = () => { if (line.id) report(line.id, 'start'); };
  if (line.audioBase64) {
    const audio = new Audio(`data:audio/wav;base64,${line.audioBase64}`);
    if (line.rate) audio.playbackRate = line.rate;
    audio.volume = Math.min(1, Math.max(0, line.volume ?? 1));
    return new Promise((resolve) => {
      line.stop = () => { audio.pause(); resolve(''); };
      audio.onended = () => resolve('');
      audio.onerror = () => resolve('the audio could not be played');
      const play = () => {
        audio.play().then(begun).catch((err) => {
          // Paused before it had begun.
          if (err?.name === 'AbortError') return;
          console.error('audio playback failed:', err);
          resolve(String(err?.name || err));
        });
      };
      line.hold = () => audio.pause();
      line.goOn = play;
      play();
    });
  }
  if (!window.speechSynthesis) return 'no voices here';
  const voice = line.voiceURI ? await resolveVoice(line.voiceURI) : undefined;
  await going(line);
  if (line.stopped) return '';
  const text = String(line.text ?? '');
  return new Promise((resolve) => {
    /*
      Paused by stopping the voice and later speaking what is left, from the
      word it was on: a browser's own pause is ignored by some voices, and
      others never come back from a long one. A voice that does not say which
      word it is on begins the message again.
    */
    let u: SpeechSynthesisUtterance | null = null;
    let from = 0;
    let at = 0;
    let quiet = 0;
    const look = setInterval(() => {
      quiet = !u || window.speechSynthesis.speaking || window.speechSynthesis.pending ? 0 : quiet + 1;
      if (quiet >= 2) done('');
    }, LOOK_MS);
    const done = (error: string) => { clearInterval(look); resolve(error); };
    const speak = () => {
      const mine = new SpeechSynthesisUtterance(text.slice(from));
      mine.rate = line.rate ?? 1;
      mine.pitch = line.pitch ?? 1;
      mine.volume = line.volume ?? 1;
      if (voice) {
        mine.voice = voice;
        // Set alongside the voice: an unset `lang` defaults to the document's,
        // which is `en` here, and some engines weigh that in selection rather
        // than taking `voice` as final.
        mine.lang = voice.lang;
      }
      const start = from;
      mine.onstart = begun;
      mine.onboundary = (e) => { if (u === mine) at = start + (e.charIndex || 0); };
      mine.onend = () => { if (u === mine) done(''); };
      // Stopping is an "error" to the browser too.
      mine.onerror = (e) => { if (u === mine) done(line.stopped ? '' : String((e as any)?.error || 'error')); };
      u = mine;
      window.speechSynthesis.speak(mine);
    };
    line.stop = () => { window.speechSynthesis.cancel(); done(''); };
    line.hold = () => { u = null; from = at; window.speechSynthesis.cancel(); };
    line.goOn = () => { setTimeout(() => { if (!u && !paused && !line.stopped) speak(); }, BREATH_MS); };
    speak();
  });
}

async function readOn() {
  if (reading) return;
  reading = true;
  while (lines.length) {
    const line = lines[0];
    let error = '';
    if (!paused) watch(line);
    try { error = await read(line); } catch (err: any) { error = String(err?.message || err); }
    clearTimeout(limit);
    const at = lines.indexOf(line);
    if (at >= 0) lines.splice(at, 1);
    if (line.id) report(line.id, 'end', error || undefined);
    if (line.stopped) await new Promise((r) => setTimeout(r, BREATH_MS));
  }
  reading = false;
}

/** Read this aloud, after whatever is being read: a message and an alert never talk over each other. */
export const speakAloud = (said: Said) => {
  if (!said?.text && !said?.audioBase64) return;
  lines.push({ ...said });
  // The server's clock for it waits: an alert may be read first.
  if (said.id) report(said.id, 'queued');
  readOn();
};

function stopLine(line: Line | undefined) {
  if (!line) return;
  line.stopped = true;
  if (lines[0] === line) line.stop?.();
  // One that has not begun simply never does.
  else lines.splice(lines.indexOf(line), 1);
}

/** Stop reading this one, or, unnamed, whatever is being read; the rest goes on. */
export const stopReading = (id?: string) => stopLine(id ? lines.find((l) => l.id === id) : lines[0]);

/** Stop, and read nothing of what was waiting. */
export const stopAllReading = () => { lines.splice(1); stopLine(lines[0]); };

/** Hold the line being read where it is, and begin no other. */
export const pauseReading = () => {
  if (paused) return;
  paused = true;
  clearTimeout(limit);
  lines[0]?.hold?.();
};

/** Go on from there. */
export const resumeReading = () => {
  if (!paused) return;
  paused = false;
  if (!lines[0]) return;
  watch(lines[0]);
  lines[0].goOn?.();
};

/** The server is gone, or has begun again, and will give out what was held here itself: dropped without a word to it. */
export const forgetHeldReading = () => {
  if (!paused) return;
  for (const l of lines) l.id = undefined;
  stopAllReading();
  paused = false;
};
