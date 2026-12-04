import type { WinTier } from '@jackpot/shared';
import type { WinSound } from './spin-machine';

/** Sample played for each kind of win (files in public/sounds). */
const WIN_SAMPLES: Record<WinSound, string> = { jackpot: 'jackpotwin', arcade: 'arcadewin' };

/**
 * Arcade sound effects on the Web Audio API: samples from public/sounds for the
 * reel loop and wins, synthesized blips for everything else. The context is
 * created lazily on the first user gesture (browsers block audio before one).
 */
class ArcadeSound {
  private ctx: AudioContext | null = null;
  private spinLoop: { stop: () => void } | null = null;
  private winPlaying: { stop: () => void } | null = null;
  private on = true;

  get enabled() {
    return this.on;
  }
  /** Muting also silences a spin that is already playing. */
  set enabled(value: boolean) {
    this.on = value;
    if (!value) {
      this.stopSpin();
      this.winPlaying?.stop();
      this.winPlaying = null;
    }
  }

  private audio(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, start: number, duration: number, type: OscillatorType = 'square', volume = 0.08) {
    const ctx = this.audio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + start;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  /** Mechanical button press. */
  press() {
    this.tone(220, 0, 0.05, 'square', 0.05);
  }

  /** Decoded samples by name, each fetched once. null = failed (fall back to synth). */
  private samples = new Map<string, Promise<AudioBuffer | null>>();
  private spinToken = 0;

  private sample(ctx: AudioContext, name: string) {
    let buffer = this.samples.get(name);
    if (!buffer) {
      buffer = fetch(`/sounds/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      this.samples.set(name, buffer);
    }
    return buffer;
  }

  /** Coin drop, then the spinner sample (looped) until stopSpin(). Falls back to synth ticks. */
  startSpin() {
    this.tone(1320, 0, 0.06, 'square', 0.05);
    const ctx = this.audio();
    if (!ctx) return;
    this.stopSpin();
    const token = ++this.spinToken;

    // Have the win sounds ready by the time the reels land.
    for (const name of Object.values(WIN_SAMPLES)) void this.sample(ctx, name);

    void this.sample(ctx, 'spinner').then((buffer) => {
      if (token !== this.spinToken || !this.enabled) return; // already stopped or muted
      if (!buffer) {
        let n = 0;
        const id = setInterval(() => this.tone(n++ % 2 ? 150 : 175, 0, 0.03, 'triangle', 0.035), 70);
        this.spinLoop = { stop: () => clearInterval(id) };
        return;
      }
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.setValueAtTime(0.55, ctx.currentTime);
      source.connect(gain).connect(ctx.destination);
      source.start();
      this.spinLoop = {
        stop: () => {
          // Short fade so the sample doesn't click when the last reel lands.
          const t = ctx.currentTime;
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(gain.gain.value, t);
          gain.gain.linearRampToValueAtTime(0.0001, t + 0.15);
          source.stop(t + 0.16);
        },
      };
    });
  }

  stopSpin() {
    this.spinToken++;
    this.spinLoop?.stop();
    this.spinLoop = null;
  }

  /** One reel locking into place. */
  reelStop(index: number) {
    this.tone(140 - index * 12, 0, 0.09, 'square', 0.1);
    this.tone(90, 0.02, 0.12, 'sine', 0.12);
  }

  /** Win fanfare: jackpotwin.mp3 for 7·7·7, arcadewin.mp3 for every other win. */
  win(kind: WinSound, tier: WinTier) {
    const ctx = this.audio();
    if (!ctx) return;
    void this.sample(ctx, WIN_SAMPLES[kind]).then((buffer) => {
      if (!this.enabled) return;
      if (!buffer) return this.synthWin(tier);
      this.winPlaying?.stop();
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.setValueAtTime(0.8, ctx.currentTime);
      source.connect(gain).connect(ctx.destination);
      source.start();
      const playing = { stop: () => source.stop() };
      source.onended = () => {
        if (this.winPlaying === playing) this.winPlaying = null;
      };
      this.winPlaying = playing;
    });
  }

  private synthWin(tier: WinTier) {
    const scale = [523, 659, 784, 1047, 1319, 1568];
    const notes = tier === 'JACKPOT' ? 14 : tier === 'BIG' ? 10 : tier === 'MEDIUM' ? 6 : 3;
    for (let i = 0; i < notes; i++) {
      this.tone(scale[i % scale.length]! * (i >= scale.length ? 2 : 1), i * 0.09, 0.16, 'square', 0.06);
    }
  }

  lose() {
    this.tone(196, 0, 0.14, 'triangle', 0.07);
    this.tone(147, 0.14, 0.22, 'triangle', 0.07);
  }

  error() {
    this.tone(110, 0, 0.25, 'sawtooth', 0.05);
  }
}

export const sound = new ArcadeSound();
