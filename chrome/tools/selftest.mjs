// The detector self test, the same cases as `clapd --selftest`.
import {ClapDetector, thresholdFor} from '../detector.js';

const rate = 48000;
let seed = 42n;
const mask = (1n << 64n) - 1n;
function noise() {
  seed = (seed * 6364136223846793005n + 1442695040888963407n) & mask;
  const signed = BigInt.asIntN(64, seed);
  return Math.fround(Number(signed >> 40n) / (1 << 23));
}
const silence = s => Array.from({length: Math.floor(rate * s)}, () => Math.fround(noise() * 0.002));
const burst = (a, decay, s) => Array.from({length: Math.floor(rate * s)}, (_, i) => Math.fround(noise() * a * Math.fround(Math.exp(-i / rate / decay))));
const tone = (hz, a, attack, s) => Array.from({length: Math.floor(rate * s)}, (_, i) => {
  const t = i / rate;
  const env = Math.fround(Math.min(1, t / attack) * Math.min(1, (s - t) / attack));
  const tau = 2 * Math.PI * hz * t;
  const w = Math.sin(tau) + 0.5 * Math.sin(2 * tau) + 0.3 * Math.sin(3 * tau);
  return Math.fround(Math.fround(w) * 0.55 * a * env);
});
const clap = burst(0.9, 0.012, 0.3);
const soft = burst(0.45, 0.02, 0.3);
const cases = [
  ['one clap', [silence(0.5), clap, silence(1)], 1],
  ['softer clap in a roomy space', [silence(0.5), soft, silence(1)], 1],
  ['two claps two seconds apart', [silence(0.5), clap, silence(1.7), clap, silence(1)], 2],
  ['two claps a second apart', [silence(0.5), clap, silence(0.7), clap, silence(1)], 2],
  ['an echo right after a clap counts once', [silence(0.5), clap, silence(0.1), clap, silence(1)], 1],
  ['speech-like tone', [silence(0.5), tone(180, 1, 0.05, 0.5), silence(1)], 0],
  ['shout with a hard start', [silence(0.5), tone(300, 1.2, 0.002, 0.6), silence(1)], 0],
  ['key press', [silence(0.5), burst(0.12, 0.006, 0.2), silence(1)], 0],
  ['desk thump', [silence(0.5), tone(70, 1.4, 0.001, 0.12), silence(1)], 0],
  ['music starting', [silence(0.5), burst(0.7, 5, 1.5), silence(1)], 0],
  ['quiet room', [silence(3)], 0],
];
let failures = 0;
for (const [name, parts, expected] of cases) {
  const d = new ClapDetector(rate, thresholdFor(4));
  let heard = 0;
  for (const part of parts) for (const s of part) if (d.feed(s)) heard += 1;
  if (heard !== expected) failures += 1;
  console.log(`${heard === expected ? 'ok  ' : 'FAIL'} ${name}: heard ${heard}, expected ${expected}`);
}
process.exit(failures ? 1 : 0);
