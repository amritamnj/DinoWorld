import type { DinoSpec } from '../types/dino'

/**
 * Tiny Web Audio synthesiser for dino sounds — no audio files required.
 *
 * Every sound varies across three axes so each species is distinct:
 *   1. base frequency  — scaled by body length (bigger ⇒ deeper)
 *   2. character        — varies by diet (carnivore/herbivore/omnivore)
 *   3. envelope         — varies by speed (fast/medium/slow)
 *
 * A single shared AudioContext is created lazily on the first call (always a
 * user gesture — a button click — so autoplay policies are satisfied).
 */

let ctx: AudioContext | null = null

function audio(): AudioContext {
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new Ctor()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

/** Base frequency from body length: ~35 Hz for a 35 m sauropod, ~130 Hz for a 2 m raptor. */
function sizeHz(spec: DinoSpec): number {
  return 30 + 200 / Math.max(1, spec.lengthM)
}

/** Attack/decay envelope shaped by locomotion speed. */
const ENVELOPE: Record<DinoSpec['speed'], { attack: number; decay: number }> = {
  fast: { attack: 0.01, decay: 0.4 }, // quick bark
  medium: { attack: 0.05, decay: 0.8 },
  slow: { attack: 0.15, decay: 1.5 }, // ponderous
}

function applyEnvelope(
  gain: GainNode,
  now: number,
  attack: number,
  end: number,
  peak: number,
): void {
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(peak, now + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
}

/** Roar — size-scaled, diet shapes the pitch contour, speed shapes the envelope. */
export function playRoar(spec: DinoSpec): void {
  const ac = audio()
  const now = ac.currentTime
  const base = sizeHz(spec)
  const { attack, decay } = ENVELOPE[spec.speed]
  const end = now + attack + decay

  const osc = ac.createOscillator()
  osc.type = 'sawtooth'

  if (spec.diet === 'carnivore') {
    // Aggressive rising tone: sweeps up 40% over 0.3 s.
    osc.frequency.setValueAtTime(base, now)
    osc.frequency.linearRampToValueAtTime(base * 1.4, now + 0.3)
  } else if (spec.diet === 'herbivore') {
    // Mournful bellow: starts higher and sweeps down 30%.
    osc.frequency.setValueAtTime(base * 1.5, now)
    osc.frequency.linearRampToValueAtTime(base * 1.5 * 0.7, end)
  } else {
    // Omnivore: flat with an uncertain chitter (tremolo added below).
    osc.frequency.setValueAtTime(base, now)
  }

  const gain = ac.createGain()
  applyEnvelope(gain, now, attack, end, 0.4)
  osc.connect(gain)

  let output: AudioNode = gain
  let lfo: OscillatorNode | null = null
  if (spec.diet === 'omnivore') {
    const tremolo = ac.createGain()
    tremolo.gain.setValueAtTime(0.6, now)
    lfo = ac.createOscillator()
    lfo.frequency.setValueAtTime(8, now) // 8 Hz chitter
    const lfoGain = ac.createGain()
    lfoGain.gain.setValueAtTime(0.4, now)
    lfo.connect(lfoGain).connect(tremolo.gain)
    gain.connect(tremolo)
    output = tremolo
  }
  output.connect(ac.destination)

  osc.start(now)
  osc.stop(end + 0.05)
  if (lfo) {
    lfo.start(now)
    lfo.stop(end + 0.05)
  }
}

/** Call — a fundamental plus a diet-dependent overtone (dissonant for carnivores). */
export function playCall(spec: DinoSpec): void {
  const ac = audio()
  const now = ac.currentTime
  const base = sizeHz(spec)
  const { attack, decay } = ENVELOPE[spec.speed]
  const end = now + attack + decay
  const overtone =
    spec.diet === 'carnivore' ? 2.8 : spec.diet === 'herbivore' ? 2.0 : 2.5

  const fundamental = ac.createOscillator()
  fundamental.type = 'triangle'
  fundamental.frequency.setValueAtTime(base, now)

  const harmonic = ac.createOscillator()
  harmonic.type = 'sine'
  harmonic.frequency.setValueAtTime(base * overtone, now)

  const g1 = ac.createGain()
  applyEnvelope(g1, now, attack, end, 0.35)
  const g2 = ac.createGain()
  applyEnvelope(g2, now, attack, end, 0.175) // half gain

  fundamental.connect(g1).connect(ac.destination)
  harmonic.connect(g2).connect(ac.destination)

  fundamental.start(now)
  harmonic.start(now)
  fundamental.stop(end + 0.05)
  harmonic.stop(end + 0.05)
}

/** Footstep — filtered noise thud whose length scales with body weight. */
export function playFootstep(spec: DinoSpec): void {
  const ac = audio()
  const now = ac.currentTime
  // 0.45 s for an 80-tonne sauropod, ~0.05 s for a 10 kg ornithopod.
  const duration = 0.05 + spec.weightKg / 200000

  const length = Math.max(1, Math.floor(ac.sampleRate * (duration + 0.05)))
  const buffer = ac.createBuffer(1, length, ac.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1

  const src = ac.createBufferSource()
  src.buffer = buffer

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(Math.max(50, Math.min(250, sizeHz(spec) * 2)), now)
  filter.Q.setValueAtTime(4, now)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.6, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  src.connect(filter).connect(gain).connect(ac.destination)
  src.start(now)
  src.stop(now + duration + 0.05)
}
