// The clap detector of helper/clapd.swift and helper/clapd-rs, in JavaScript:
// a loud, broadband burst that starts abruptly and is nearly gone a tenth of
// a second later. Used by the audio worklet; chrome/tools/selftest.mjs runs
// the same cases as the other builds.

export class ClapDetector {
  constructor(sampleRate, threshold) {
    this.frameLength = Math.max(32, Math.floor(sampleRate * 0.005));
    this.threshold = threshold;
    this.count = 0;
    this.peak = 0;
    this.sumSquares = 0;
    this.crossings = 0;
    this.lastSample = 0;
    this.floor = 0.004;
    this.recent = [];
    this.frameIndex = 0;
    this.onsetFrame = -1;
    this.onsetRms = 0;
    this.tailSum = 0;
    this.tailCount = 0;
    this.quietUntil = 0;
  }

  /** Feeds one sample; true when a clap has just been confirmed. */
  feed(sample) {
    const magnitude = Math.abs(sample);
    if (magnitude > this.peak) this.peak = magnitude;
    this.sumSquares += sample * sample;
    if ((sample >= 0) !== (this.lastSample >= 0)) this.crossings += 1;
    this.lastSample = sample;
    this.count += 1;
    if (this.count < this.frameLength) return false;
    return this.endFrame();
  }

  endFrame() {
    const rms = Math.fround(Math.sqrt(this.sumSquares / this.count));
    const crossingRate = this.crossings / this.count;
    const framePeak = this.peak;
    this.count = 0;
    this.peak = 0;
    this.sumSquares = 0;
    this.crossings = 0;
    const heard = this.judge(rms, crossingRate, framePeak);
    this.recent.push(rms);
    if (this.recent.length > 6) this.recent.shift();
    this.frameIndex += 1;
    return heard;
  }

  judge(rms, crossingRate, framePeak) {
    if (this.onsetFrame >= 0) {
      const age = this.frameIndex - this.onsetFrame;
      if (age <= 4 && rms > this.onsetRms) this.onsetRms = rms;
      if (age >= 20 && age < 32) {
        this.tailSum += rms;
        this.tailCount += 1;
      }
      if (age === 32) {
        const tail = this.tailSum / Math.max(1, this.tailCount);
        this.onsetFrame = -1;
        if (tail <= 0.3 * this.onsetRms) {
          // Deaf for 0.7 s: long enough not to hear the whip sound this clap sets off.
          this.quietUntil = this.frameIndex + 140;
          return true;
        }
      }
      return false;
    }
    if (this.frameIndex < this.quietUntil) return false;

    const before = Math.max(this.recent.length > 1 ? Math.max(...this.recent.slice(0, -1)) : 0, 0.0005);
    const isLoud = framePeak >= this.threshold && rms >= Math.max(0.03, 6 * this.floor);
    const isSudden = rms >= 3 * before;
    const isBroadband = crossingRate >= 0.03;
    if (isLoud && isSudden && isBroadband) {
      this.onsetFrame = this.frameIndex;
      this.onsetRms = rms;
      this.tailSum = 0;
      this.tailCount = 0;
      return false;
    }
    this.floor = this.floor * 0.98 + rms * 0.02;
    return false;
  }
}

/** Sensitivity 1 (only very loud claps) to 10 (soft claps): the peak a clap must reach. */
export function thresholdFor(level) {
  const clamped = Math.min(10, Math.max(1, level));
  return 0.6 * Math.pow(0.8, clamped - 1);
}
