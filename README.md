# Whip-code

A cross-platform fork of [sallamabubakr-lab/clap-whip](https://github.com/sallamabubakr-lab/clap-whip).
Same mod, same pixel art. The only change is the clap listener, which now
runs on Linux (Wayland and X11) and Windows as well as macOS.

A mod for Claude. Two pixel characters live above your prompt: the Claude
character on the left and a taskmaster with a whip on the right. Clap your
hands and the taskmaster cracks the whip. **CRACK!** Claude jumps and says
**OKAY OKAY OKAY**.

It is a joke. It does not change how Claude answers.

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
adds the Linux and Windows listener.
