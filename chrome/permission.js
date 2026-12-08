document.getElementById('allow').addEventListener('click', async () => {
  const status = document.getElementById('status');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    stream.getTracks().forEach(track => track.stop());
    chrome.runtime.sendMessage({type: 'mic-granted'});
    status.textContent = 'Done. Clap at Claude. This tab closes itself.';
    setTimeout(() => window.close(), 1500);
  } catch (e) {
    chrome.runtime.sendMessage({type: 'mic-denied'});
    status.textContent = 'The microphone was not allowed, so the whip only cracks by hand (right-click the icon, then Crack!).';
  }
});
