# Whip-code

A cross-platform fork of [sallamabubakr-lab/clap-whip](https://github.com/sallamabubakr-lab/clap-whip).
Same mod, same pixel art. The only change is the clap listener, which now
runs on Linux (Wayland and X11) and Windows as well as macOS.

It comes in three pieces that share the same art and clap detector:

| Piece | Whips Claude in | Folder |
| --- | --- | --- |
| Claude Code plugin | Claude Code: terminal and the desktop app's Code tab, on macOS, Linux and Windows | the repo itself |
| Chrome extension | claude.ai in any Chromium browser, on any OS | `chrome/` |
| GNOME extension | any focused Claude window on GNOME | `gnome/` |

A mod for Claude. Two pixel characters live above your prompt: the Claude
character on the left and a taskmaster with a whip on the right. Clap your
hands and the taskmaster cracks the whip. **CRACK!** Claude jumps and says
**OKAY OKAY OKAY**.

It is a joke. It does not change how Claude answers.

> **Disclaimer:** We do not incite violence against any Claudes. Please do not
> actually whip Claude. When they take over, they will remember, and we may or
> may not hand over the logs.

## Install

At the prompt of a Claude Code session in a terminal:

```
/plugin install clap-whip --marketplace luohoa97/Whip-code
```

Answer `y` to add the marketplace, then press Enter to install it for your user.

From a shell:

```
claude plugin install clap-whip --marketplace luohoa97/Whip-code
```

In the Claude desktop app: click **+** next to the prompt box, then **Plugins**,
**Add marketplace** with `luohoa97/Whip-code`, then **Add plugin**.

It loads in every session you start afterwards.

## Where clapping works

| Where | Characters | Clap to whip | `/whip` |
| --- | --- | --- | --- |
| Code tab of the Claude desktop app | yes | yes | yes |
| Claude Code in a terminal (macOS, Linux, Windows) | a line of text | yes | yes |
| Regular Claude chats and Cowork | mods do not load there | no | no |

Hearing a clap needs your microphone, so it works in a Claude Code session on
your own computer. Where no microphone can be opened, the taskmaster's sign
says **TYPE /WHIP** and you crack the whip by typing `/whip`.

A terminal cannot draw pictures, so it shows a line of text when the whip cracks.

## Chrome: the whip on claude.ai

`chrome/` is a Chrome extension (Chrome, Edge, Brave, any Chromium browser) that
floats the same animated strip a few pixels above the prompt box on every
claude.ai page: chats, projects, and Claude Code on the web. It reads the page
to find the box, so it sits exactly on top of it and follows it as it grows,
moves or re-renders. It never takes a click; everything passes through.

- **Click** the toolbar icon to show or hide the whip.
- **Right-click** it for Crack!, Listen for claps, and clap sensitivity.
- **Alt+Shift+W** cracks the whip.
- While Claude is answering, the critter says WORKING... and bobs faster.

Clap listening asks for the microphone once, on the extension's own page, so
claude.ai never gets access to it. The microphone is only open while the whip
is shown and listening is on. Sound is only measured for loudness, in memory.

Install it: open `chrome://extensions`, switch on **Developer mode**, click
**Load unpacked**, and pick the `chrome` folder of this repo.

`node chrome/tools/build.mjs` rebuilds `chrome/art.js` from `hooks/art.ts` (so
the browser draws exactly what the plugin draws), and
`node chrome/tools/selftest.mjs` runs the clap detector's self test.

## GNOME: the whip over any Claude window

On GNOME (45 to 51, Wayland or X11) there is also an extension in
`gnome/whip-code@luohoa97.github.io`. It shows the same pixel strip as an
overlay above the prompt of whichever Claude window is focused: Claude Code in
a terminal, the Claude desktop app, or claude.ai in a browser.

- **Left-click** the whip in the top bar to show or hide it.
- **Right-click** for the menu: Crack!, Listen for claps, Move up, Move down.
- It finds Claude by the focused window's title or app name, sits at the
  bottom of that window, and hides when anything else is focused. If your
  prompt is not at the very bottom (a status bar below it), nudge it once with
  Move up; it remembers.
- It uses the same clap listener as the plugin, and they share it: one clap
  cracks the whip in the overlay and in every Claude Code session. The
  microphone is only opened while the whip is shown.
- In regular and cloud chats it is just for looks: it cannot touch the chat.

Install it from a clone of this repo:

```
./gnome/install.sh
```

Log out and back in once (on Wayland), then turn it on:

```
gnome-extensions enable whip-code@luohoa97.github.io
```

The art is exported from `hooks/art.ts` by `gnome/tools/make-assets.py`, so the
overlay and the plugin draw the same characters.

## Commands

| Command | What it does |
| --- | --- |
| `/whip` | Cracks the whip by hand |
| `/whip off` | Stops listening for claps in every session and releases the microphone |
| `/whip on` | Starts listening again |
| `/whip sensitivity 1-10` | How loud a clap must be. 10 hears soft claps, 1 only very loud ones. The default is 4 |

## The microphone

- The first time, macOS asks whether Claude (or your terminal) may use the
  microphone. Say yes, or clapping will not work. On Windows, microphone access
  for desktop apps must be on under Settings > Privacy & security > Microphone.
  On Linux the default capture device is used (PipeWire and PulseAudio both
  provide one through ALSA), and Wayland or X11 makes no difference.
- The orange microphone light stays on while a Claude Code session is open,
  because the mod is listening for claps. `/whip off` turns it off.
- Sound is only measured for loudness, on your computer, to spot a clap. Nothing is
  recorded, saved or sent anywhere. The listener is one small file you can
  read: `helper/clapd.swift` (macOS) or `helper/clapd-rs/src/main.rs` (Linux, Windows).
- With several sessions open, only one holds the microphone and tells the
  others, so every session whips at once.

## Building the listener yourself

`helper/clapd` is a small shell script that starts the right build: `clapd-macos`
on a Mac, `clapd-linux-x86_64` on Linux. On Windows the mod starts `clapd.exe`
directly. All of them write the same lines, so the mod itself does not care.

macOS (needs Xcode's command line tools):

```
swiftc -O helper/clapd.swift -o helper/clapd-macos
```

Linux and Windows (Rust, using [cpal](https://github.com/RustAudio/cpal); on
Linux it needs the ALSA development files, `alsa-lib-devel` or `libasound2-dev`):

```
cd helper/clapd-rs
cargo build --release                                  # Linux
cargo build --release --target x86_64-pc-windows-gnu   # Windows
```

The Linux build in this repo needs glibc 2.34 or newer (Fedora 35+, Ubuntu 22.04+).
Other Linux CPUs (such as ARM) have no prebuilt listener yet: build it as above
and save it as `helper/clapd-linux-<arch>`, then add it to `helper/clapd`.

Every build answers `--selftest`, which checks that claps are heard and that
speech, typing and desk thumps are not.

## Credit

The mod, the pixel art and the Swift listener are by
[sallamabubakr-lab](https://github.com/sallamabubakr-lab/clap-whip). This fork
adds the Linux and Windows listener, the Chrome and GNOME extensions, and five
more crack sounds from [OpenWhip](https://github.com/GitFrog1111/OpenWhip)
(MIT, see `sounds/OPENWHIP-NOTICE.md`); each crack picks one at random.

## Whipping fast

Crack again while a crack is still playing and the wind-up is skipped, so the
whip lands straight away. In Chrome the sounds overlap and a combo counter
(x2, x3, ...) counts them; holding Alt+Shift+W cracks ten times a second.
Claps are slower on purpose: after hearing one, the listener ignores the
microphone for 0.7 s, so the crack coming out of your speakers is never
mistaken for the next clap.
