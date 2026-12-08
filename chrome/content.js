// Whip-code on claude.ai: the plugin's own pixel strip, floating a few pixels
// above the prompt box. It follows the box as it grows, moves and re-renders,
// and never takes a click (everything passes through to the page).

(() => {
  const Art = globalThis.WhipArt;
  const GAP = 4; // pixels between the strip and the top edge of the prompt box
  const INSET = 8; // pixels in from the box's left edge

  let shown = true;
  let listening = false;
  let cracking = 0;
  let crackTimer = null;
  let lastIdle = '';

  // A shadow root keeps the page's styles off the strip and ours off the page.
  const host = document.createElement('div');
  host.id = 'whip-code';
  host.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;' +
    'transform-origin:0 0;display:none;contain:layout style;';
  const shadow = host.attachShadow({mode: 'closed'});
  const stage = document.createElement('div');
  stage.style.cssText = `width:${Art.SHOWN_WIDTH}px;height:${Art.SHOWN_HEIGHT}px;line-height:0;`;
  shadow.appendChild(stage);
  document.documentElement.appendChild(host);

  // clap-whip's own crack plus OpenWhip's five (MIT): a different one each time.
  const SOUNDS = ['crack', 'whip-1', 'whip-2', 'whip-3', 'whip-4', 'whip-5']
    .map(name => chrome.runtime.getURL(`sounds/${name}.wav`));
  const COMBO_WINDOW = 1200; // ms: cracks closer together than this build a combo
  const HIT_AT = 0.25; // s into the crack scene: the lash is out, about to land
  let combo = 0;
  let lastCrackAt = 0;

  const comboBadge = document.createElement('div');
  comboBadge.style.cssText = 'position:absolute;left:300px;top:6px;font:italic 900 26px/1 "Arial Black",Arial,sans-serif;' +
    'color:#FFD84A;-webkit-text-stroke:2px #5A3A00;paint-order:stroke;opacity:0;transform-origin:50% 60%;' +
    'transition:opacity .25s;';
  stage.style.position = 'relative';
  stage.appendChild(comboBadge);

  const isVisible = el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  };

  /** The prompt: Claude's editor, or failing that the biggest text box low on the page. */
  function findPrompt() {
    const editor = [...document.querySelectorAll('.ProseMirror[contenteditable="true"]')].find(isVisible);
    if (editor)
      return editor;
    const fields = [...document.querySelectorAll('[contenteditable="true"], textarea')]
      .filter(el => isVisible(el) && el.getBoundingClientRect().width >= 240);
    fields.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    return fields[0] ?? null;
  }

  const hasEdge = el => {
    const cs = getComputedStyle(el);
    return parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none' ||
      (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(cs.borderTopLeftRadius) > 0);
  };

  /** The visible box around the prompt: the widest framed ancestor that still hugs it. */
  function boxAround(field) {
    const width = field.getBoundingClientRect().width;
    let box = field;
    let el = field;
    for (let i = 0; i < 10 && el.parentElement; i += 1) {
      el = el.parentElement;
      if (el === document.body)
        break;
      const r = el.getBoundingClientRect();
      if (r.width > Math.max(width * 1.35, width + 160))
        break;
      if (hasEdge(el) || el.tagName === 'FIELDSET')
        box = el;
    }
    return box;
  }

  const isWorking = () => !!document.querySelector('button[aria-label*="Stop" i]');

  function renderIdle() {
    if (cracking)
      return;
    const working = isWorking();
    const key = `${working}|${listening}`;
    if (key === lastIdle)
      return;
    lastIdle = key;
    stage.innerHTML = Art.idleScene(working, listening ? 'CLAP TO WHIP' : 'ALT+SHIFT+W');
  }

  function place() {
    if (!shown) {
      host.style.display = 'none';
      return;
    }
    const field = findPrompt();
    if (!field) {
      host.style.display = 'none';
      return;
    }
    const boxEl = boxAround(field);
    watch(boxEl);
    const box = boxEl.getBoundingClientRect();
    const scale = Math.min(1, (box.width - 2 * INSET) / Art.SHOWN_WIDTH);
    const height = Art.SHOWN_HEIGHT * scale;
    const top = box.top - height - GAP;
    if (top < 0) {
      host.style.display = 'none';
      return;
    }
    host.style.transform = `translate(${Math.round(box.left + INSET)}px, ${Math.round(top)}px) scale(${scale})`;
    host.style.display = 'block';
    renderIdle();
  }

  function crack() {
    if (!shown)
      return;
    const now = performance.now();
    const rapid = cracking > 0 && now - lastCrackAt < COMBO_WINDOW;
    combo = now - lastCrackAt < COMBO_WINDOW ? combo + 1 : 1;
    lastCrackAt = now;
    cracking += 1;

    // A fresh drawing per crack, so its animations always play from the start;
    // mid-crack, skip the wind-up and go straight for the hit.
    stage.innerHTML = Art.crackScene(cracking);
    stage.appendChild(comboBadge);
    const svg = stage.querySelector('svg');
    if (rapid && svg?.setCurrentTime)
      svg.setCurrentTime(HIT_AT);
    host.dataset.state = 'crack';
    host.dataset.combo = String(combo);

    if (combo > 1) {
      comboBadge.textContent = `x${combo}`;
      comboBadge.style.opacity = '1';
      comboBadge.animate([{transform: 'scale(1.6) rotate(-8deg)'}, {transform: 'scale(1) rotate(-8deg)'}], {duration: 160, easing: 'ease-out'});
    }

    if (document.visibilityState === 'visible' && document.hasFocus()) {
      // A new player each time, so fast cracks overlap instead of cutting each other off.
      const sound = new Audio(SOUNDS[Math.floor(Math.random() * SOUNDS.length)]);
      sound.volume = 0.9;
      sound.play().catch(() => {});
    }

    clearTimeout(crackTimer);
    crackTimer = setTimeout(() => {
      cracking = 0;
      combo = 0;
      comboBadge.style.opacity = '0';
      host.dataset.state = 'idle';
      lastIdle = '';
      renderIdle();
    }, Art.CRACK_SECONDS * 1000);
    place();
  }

  // Follow the box: claude.ai re-renders and resizes it all the time.
  let queued = false;
  const schedule = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        place();
      });
    }
  };
  addEventListener('resize', schedule, {passive: true});
  addEventListener('scroll', schedule, {passive: true, capture: true});
  new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true});
  // The box grows as you type and shrinks when you send: follow it exactly.
  const resized = new ResizeObserver(schedule);
  let watched = null;
  const watch = el => {
    if (el !== watched) {
      if (watched)
        resized.unobserve(watched);
      watched = el;
      if (el)
        resized.observe(el);
    }
  };
  setInterval(place, 500);

  let lastKeyAt = 0;
  // Alt+Shift+W, caught on the page itself: Chrome's own shortcut is often left
  // unassigned (unpacked installs, or another extension holding the keys).
  addEventListener('keydown', event => {
    if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyW') {
      event.preventDefault();
      event.stopPropagation();
      if (performance.now() - lastKeyAt < 100)
        return; // hold the keys for a flurry, at most ten a second
      lastKeyAt = performance.now();
      chrome.runtime.sendMessage({type: 'crack-request'}).catch(() => crack());
    }
  }, true);

  chrome.runtime.onMessage.addListener(message => {
    if (message.type === 'crack') {
      crack();
    } else if (message.type === 'state') {
      shown = message.shown;
      listening = message.listening;
      lastIdle = '';
      place();
    }
  });

  chrome.runtime.sendMessage({type: 'hello'}).then(s => {
    if (s) {
      shown = s.shown;
      listening = s.listening;
    }
    lastIdle = '';
    place();
  }).catch(() => place());
})();
