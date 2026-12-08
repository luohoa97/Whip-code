// Whip-code for Chrome: the switchboard.
//   Toolbar click   show or hide the whip on every claude.ai tab
//   Right-click     Crack!, Listen for claps, clap sensitivity
//   Alt+Shift+W     crack
// Claps are heard in an offscreen document (the only place an extension can
// keep a microphone open) and passed to every claude.ai tab from here.

const DEFAULTS = {shown: true, listening: false, sensitivity: 4};
const CLAUDE_TABS = {url: 'https://claude.ai/*'};
const SENSITIVITIES = [2, 4, 6, 8, 10];

async function state() {
  return {...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS)))};
}

async function broadcast(message) {
  for (const tab of await chrome.tabs.query(CLAUDE_TABS))
    chrome.tabs.sendMessage(tab.id, message).catch(() => {});
}

async function sync() {
  const s = await state();
  await chrome.action.setBadgeText({text: s.shown ? '' : 'off'});
  await chrome.action.setBadgeBackgroundColor({color: '#B5301F'});
  chrome.contextMenus.update('listen', {checked: s.listening}, () => void chrome.runtime.lastError);
  for (const level of SENSITIVITIES)
    chrome.contextMenus.update(`sens-${level}`, {checked: s.sensitivity === level}, () => void chrome.runtime.lastError);
  await broadcast({type: 'state', shown: s.shown, listening: s.listening});
  if (s.shown && s.listening)
    await startListening(s.sensitivity);
  else
    await stopListening(); // the microphone is let go whenever it is not needed
}

async function startListening(sensitivity) {
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Listens to the microphone for claps, to crack the whip.',
    });
  }
  chrome.runtime.sendMessage({type: 'sensitivity', level: sensitivity}).catch(() => {});
}

async function stopListening() {
  if (await chrome.offscreen.hasDocument())
    await chrome.offscreen.closeDocument();
}

async function crackEverywhere() {
  const s = await state();
  if (!s.shown) {
    await chrome.storage.local.set({shown: true});
    await sync();
  }
  await broadcast({type: 'crack'});
}

function buildMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({id: 'crack', title: 'Crack!', contexts: ['action']});
    chrome.contextMenus.create({id: 'listen', title: 'Listen for claps', type: 'checkbox', contexts: ['action']});
    chrome.contextMenus.create({id: 'sensitivity', title: 'Clap sensitivity', contexts: ['action']});
    for (const level of SENSITIVITIES) {
      chrome.contextMenus.create({
        id: `sens-${level}`, parentId: 'sensitivity', type: 'radio', contexts: ['action'],
        title: level === 2 ? '2: only loud claps' : level === 10 ? '10: soft claps' : String(level),
      });
    }
    sync();
  });
}

chrome.runtime.onInstalled.addListener(buildMenus);
chrome.runtime.onStartup.addListener(buildMenus);

chrome.action.onClicked.addListener(async () => {
  const s = await state();
  await chrome.storage.local.set({shown: !s.shown});
  await sync();
});

chrome.contextMenus.onClicked.addListener(async info => {
  if (info.menuItemId === 'crack') {
    await crackEverywhere();
  } else if (info.menuItemId === 'listen') {
    if (info.checked) {
      // Ask for the microphone on a page of our own; listening starts once it is allowed.
      await chrome.storage.local.set({listening: false});
      await sync();
      await chrome.tabs.create({url: chrome.runtime.getURL('permission.html')});
    } else {
      await chrome.storage.local.set({listening: false});
      await sync();
    }
  } else if (String(info.menuItemId).startsWith('sens-')) {
    await chrome.storage.local.set({sensitivity: Number(String(info.menuItemId).slice(5))});
    await sync();
  }
});

chrome.commands.onCommand.addListener(command => {
  if (command === 'crack')
    crackEverywhere();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type === 'hello') {
    state().then(s => reply({shown: s.shown, listening: s.listening}));
    return true;
  }
  if (message.type === 'clap' || message.type === 'crack-request') {
    crackEverywhere();
  } else if (message.type === 'mic-granted') {
    chrome.storage.local.set({listening: true, shown: true}).then(sync);
  } else if (message.type === 'mic-denied') {
    chrome.storage.local.set({listening: false}).then(sync);
  }
  return false;
});
