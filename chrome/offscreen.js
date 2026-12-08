// Holds the microphone while clap listening is on, and runs the detector on it
// in an audio worklet. Sound is only measured for loudness, in memory.
import {thresholdFor} from './detector.js';

let node = null;
let pendingLevel = 4;

async function start() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false},
    });
  } catch (e) {
    chrome.runtime.sendMessage({type: 'mic-denied', reason: String(e)});
    return;
  }
  const context = new AudioContext();
  await context.audioWorklet.addModule('clap-worklet.js');
  node = new AudioWorkletNode(context, 'clap-detector', {
    numberOfInputs: 1, numberOfOutputs: 0,
    processorOptions: {threshold: thresholdFor(pendingLevel)},
  });
  node.port.onmessage = event => {
    if (event.data === 'clap')
      chrome.runtime.sendMessage({type: 'clap'});
  };
  context.createMediaStreamSource(stream).connect(node);
}

chrome.runtime.onMessage.addListener(message => {
  if (message.type === 'sensitivity') {
    pendingLevel = message.level;
    node?.port.postMessage({threshold: thresholdFor(message.level)});
  }
});

start();
