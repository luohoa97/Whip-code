// Runs the clap detector on the audio thread; tells the page when it hears one.
import {ClapDetector} from './detector.js';

class ClapProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.detector = new ClapDetector(sampleRate, options.processorOptions.threshold);
    this.port.onmessage = event => {
      if (event.data.threshold)
        this.detector.threshold = event.data.threshold;
    };
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      for (let i = 0; i < channel.length; i += 1) {
        if (this.detector.feed(channel[i]))
          this.port.postMessage('clap');
      }
    }
    return true;
  }
}

registerProcessor('clap-detector', ClapProcessor);
