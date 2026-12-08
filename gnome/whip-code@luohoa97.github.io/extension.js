// Whip-code for GNOME: the clap-whip strip as an overlay that sits above the
// prompt of whichever Claude window is focused (Claude Code in a terminal,
// the Claude desktop app, or claude.ai in a browser).
//
// Left-click the panel icon to show or hide the whip; right-click for the menu.
// Claps come from the same clapd listener the Claude Code plugin uses, so one
// clap cracks the whip here and in every Claude Code session at once.
//
// Drawing: the sprites are still SVG layers exported from hooks/art.ts
// (gnome/tools/make-assets.py); everything that moves is a Clutter ease.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {G} from './art/geometry.js';

/** Drawing units to pixels: the strip is shown one and a half times as large. */
const S = G.SHOWN_W / G.WIDTH;
const CRACK_MS = 2600;
const MARGIN = 12;
const DEFAULT_OFFSET = 72;
const OFFSET_STEP = 12;

const SPARKS = [[-10, -8, '#FFD84A'], [4, -14, '#FFFFFF'], [14, -6, '#FFD84A'],
    [10, 6, '#FFFFFF'], [-6, 8, '#FFB020'], [20, 2, '#FFB020']];
const SWEAT = [[-7, 2], [39, 0], [42, 9]];
const SCURRY = [[0, 0], [-2, -1], [2, 0], [-2, -1]];

/** Is this window something Claude runs in? Its title or app class says so. */
function isClaudeWindow(win) {
    if (!win || win.minimized)
        return false;
    const name = `${win.get_title() ?? ''} ${win.get_wm_class() ?? ''}`;
    return /claude/i.test(name);
}

/** The strip: every layer is the full drawing, stacked at one origin. */
class Strip {
    constructor(artDir, soundFiles) {
        this._artDir = artDir;
        this._soundFiles = soundFiles;
        this._timers = new Set();
        this._crackId = 0;
        this.hint = false;

        this.actor = new St.Widget({
            reactive: false,
            width: G.SHOWN_W,
            height: G.SHOWN_H,
            visible: false,
        });

        this._critterBox = this._group();
        this._critter = this._layer('critter', this._critterBox, 255);
        this._flash = this._layer('critter-flash', this._critterBox);
        this._sweat = SWEAT.map(([dx, dy]) => this._block(
            G.CRITTER_X + dx, G.CRITTER_Y + dy, 3, 5, '#6EC3F4'));
        this._okay = this._layer('bubble-okay');
        this._rest = this._layer('whip-rest', this.actor, 255);
        this._twitch = this._layer('whip-twitch');
        this._windup = this._layer('whip-windup');
        this._windup.set_pivot_point(G.HAND_X / G.WIDTH, G.HAND_Y / G.HEIGHT);
        this._lash = this._layer('whip-lash');
        this._masterBox = this._group();
        this._layer('master', this._masterBox, 255);
        this._clapHint = this._layer('bubble-clap');
        this._faster = this._layer('bubble-faster');
        this._sparks = SPARKS.map(([dx, dy, color]) => ({
            dx, dy, actor: this._block(G.HIT_X - 2, G.HIT_Y - 2, 4, 4, color),
        }));
        this._word = this._layer('crack-word');

        this._idle();
    }

    _group() {
        const group = new St.Widget({width: G.SHOWN_W, height: G.SHOWN_H});
        this.actor.add_child(group);
        return group;
    }

    _layer(name, parent = this.actor, opacity = 0) {
        const path = GLib.build_filenamev([this._artDir, `${name}.png`]);
        const layer = new St.Widget({
            width: G.SHOWN_W,
            height: G.SHOWN_H,
            opacity,
            style: `background-image: url("file://${path}"); background-size: ${G.SHOWN_W}px ${G.SHOWN_H}px;`,
        });
        parent.add_child(layer);
        return layer;
    }

    _block(x, y, w, h, color) {
        const block = new St.Widget({
            x: x * S, y: y * S, width: w * S, height: h * S, opacity: 0,
            style: `background-color: ${color};`,
        });
        this.actor.add_child(block);
        return block;
    }

    _after(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timers.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
    }

    _every(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => fn() ? GLib.SOURCE_CONTINUE : (this._timers.delete(id), GLib.SOURCE_REMOVE));
        this._timers.add(id);
    }

    _clearTimers() {
        for (const id of this._timers)
            GLib.source_remove(id);
        this._timers.clear();
    }

    _stopAll() {
        this._clearTimers();
        for (const actor of [this.actor, ...this.actor.get_children(), ...this._critterBox.get_children(), ...this._masterBox.get_children()])
            actor.remove_all_transitions();
    }

    /** Between cracks: the critter bobs, the whip tip twitches, the taskmaster waits. */
    _idle() {
        this._stopAll();
        for (const layer of [this._okay, this._faster, this._word, this._windup, this._lash, this._flash, this._twitch])
            layer.opacity = 0;
        for (const {actor} of this._sparks)
            actor.opacity = 0;
        for (const drop of this._sweat)
            drop.opacity = 0;
        this._rest.opacity = 255;
        this._clapHint.opacity = this.hint ? 255 : 0;
        this._critterBox.set_translation(0, 0, 0);
        this._masterBox.set_translation(0, 0, 0);

        this._critterBox.ease({
            translation_y: -2 * S,
            duration: 800,
            mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            repeatCount: -1,
            autoReverse: true,
        });
        let twitched = false;
        this._every(1200, () => {
            twitched = !twitched;
            this._twitch.opacity = twitched ? 255 : 0;
            this._rest.opacity = twitched ? 0 : 255;
            return true;
        });
    }

    setHint(on) {
        this.hint = on;
        if (this._crackId === 0)
            this._clapHint.opacity = on ? 255 : 0;
    }

    /** One crack, on the original's timings: wind-up, lash, CRACK!, a very motivated critter. */
    crack(withSound) {
        if (withSound && this._soundFiles.length) {
            // clap-whip's own crack plus OpenWhip's five (MIT): a different one each time.
            const file = this._soundFiles[Math.floor(Math.random() * this._soundFiles.length)];
            try {
                global.display.get_sound_player().play_from_file(file, 'Whip crack', null);
            } catch (e) {
                // No sound is fine.
            }
        }

        // Mid-crack, skip the wind-up and go straight for the hit, so fast cracks land fast.
        const skip = this._crackId !== 0 ? 200 : 0;
        const at = (ms, fn) => (ms - skip <= 0 ? fn() : this._after(ms - skip, fn));

        this._stopAll();
        const id = ++this._crackId;
        this._critterBox.set_translation(0, 0, 0);
        this._clapHint.opacity = 0;
        this._faster.opacity = 255;
        this._rest.opacity = 0;
        this._twitch.opacity = 0;

        // 0 to 0.2 s: the wind-up swings over the taskmaster's head.
        this._windup.opacity = 0;
        this._lash.opacity = 0;
        if (!skip) {
            this._windup.opacity = 255;
            this._windup.rotation_angle_z = 14;
            this._windup.ease({rotation_angle_z: -10, duration: 200, mode: Clutter.AnimationMode.EASE_IN_QUAD});
        }
        this._masterBox.ease({
            translation_x: 2 * S, translation_y: -2 * S, duration: 300, mode: Clutter.AnimationMode.LINEAR,
            onComplete: () => this._masterBox.ease({
                translation_x: -2 * S, translation_y: 0, duration: 180, mode: Clutter.AnimationMode.LINEAR,
                onComplete: () => this._masterBox.ease({translation_x: 0, duration: 120, mode: Clutter.AnimationMode.LINEAR}),
            }),
        });

        // 0.2 s: the lash flies across the strip.
        at(200, () => {
            this._windup.opacity = 0;
            this._lash.opacity = 255;
            this._lash.ease({opacity: 0, delay: 200, duration: 100, mode: Clutter.AnimationMode.LINEAR});
        });

        // 0.3 s: the hit. Flash, jump, sparks, CRACK!
        at(300, () => {
            this._flash.opacity = 190;
            this._flash.ease({opacity: 0, delay: 80, duration: 1, mode: Clutter.AnimationMode.LINEAR});
            this._critterBox.ease({
                translation_y: -9 * S, duration: 130, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this._critterBox.ease({translation_y: 0, duration: 130, mode: Clutter.AnimationMode.EASE_IN_QUAD}),
            });
            for (const {dx, dy, actor} of this._sparks) {
                actor.set_translation(0, 0, 0);
                actor.opacity = 255;
                actor.ease({
                    translation_x: dx * 1.6 * S, translation_y: dy * 1.6 * S, duration: 450,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    onComplete: () => (actor.opacity = 0),
                });
            }
            this._word.opacity = 255;
            this._word.translation_y = 6 * S;
            this._word.ease({
                translation_y: -3 * S, duration: 110, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this._word.ease({translation_y: 0, duration: 110, mode: Clutter.AnimationMode.EASE_IN_QUAD}),
            });
            this._after(1250, () => (this._word.opacity = 0));
        });

        // 0.45 s: the critter answers.
        at(450, () => (this._okay.opacity = 255));

        // 0.5 s: the whip drops back to rest.
        at(500, () => (this._rest.opacity = 255));

        // 0.57 s to 2.57 s: frantic scurrying on the spot, and sweat.
        at(570, () => {
            let step = 0;
            this._every(50, () => {
                const [x, y] = SCURRY[step % SCURRY.length];
                this._critterBox.set_translation(x * S, y * S, 0);
                step += 1;
                if (step < 40)
                    return true;
                this._critterBox.set_translation(0, 0, 0);
                return false;
            });
        });
        SWEAT.forEach(([dx], i) => at(600 + i * 180, () => {
            const drop = this._sweat[i];
            drop.set_translation(0, 0, 0);
            drop.opacity = 255;
            drop.ease({
                translation_x: (dx < 0 ? -3 : 3) * S, translation_y: 6 * S, duration: 600,
                mode: Clutter.AnimationMode.LINEAR, repeatCount: 2,
                onComplete: () => (drop.opacity = 0),
            });
        }));

        this._after(CRACK_MS, () => {
            if (this._crackId === id) {
                this._crackId = 0;
                this._idle();
            }
        });
    }

    destroy() {
        this._stopAll();
        this.actor.destroy();
    }
}

/** Runs clapd and hands each line it writes to `onLine`. */
class ClapListener {
    constructor(binary, onLine) {
        this._binary = binary;
        this._onLine = onLine;
        this._process = null;
        this._cancel = null;
    }

    start() {
        if (this._process)
            return;
        try {
            this._process = Gio.Subprocess.new(
                [this._binary, '--session', 'gnome-shell'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            this._onLine('ERR cannot start clapd');
            return;
        }
        this._cancel = new Gio.Cancellable();
        const stream = new Gio.DataInputStream({base_stream: this._process.get_stdout_pipe()});
        this._read(stream, this._process);
    }

    _read(stream, process) {
        stream.read_line_async(GLib.PRIORITY_DEFAULT, this._cancel, (source, result) => {
            let line;
            try {
                [line] = source.read_line_finish_utf8(result);
            } catch (e) {
                return; // cancelled
            }
            if (line === null) {
                if (this._process === process) {
                    this._process = null;
                    this._onLine('GONE');
                }
                return;
            }
            if (line !== '')
                this._onLine(line);
            this._read(stream, process);
        });
    }

    /** One-shot commands: --trigger, --set on|off. */
    run(...args) {
        try {
            Gio.Subprocess.new([this._binary, ...args],
                Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            // Nothing to do without the helper.
        }
    }

    stop() {
        this._cancel?.cancel();
        this._cancel = null;
        this._process?.force_exit();
        this._process = null;
    }
}

const WhipButton = GObject.registerClass(
class WhipButton extends PanelMenu.Button {
    _init(extension) {
        super._init(0.5, 'Whip-code');
        this._ext = extension;

        const iconPath = GLib.build_filenamev([extension.path, 'icons', 'whip-symbolic.svg']);
        this.add_child(new St.Icon({
            gicon: Gio.icon_new_for_string(iconPath),
            style_class: 'system-status-icon',
        }));

        this._show = new PopupMenu.PopupSwitchMenuItem('Show the whip', false);
        this._show.connect('toggled', (_item, on) => extension.setShown(on));
        this.menu.addMenuItem(this._show);

        const crack = new PopupMenu.PopupMenuItem('Crack!');
        crack.connect('activate', () => extension.crackEverywhere());
        this.menu.addMenuItem(crack);

        this._listen = new PopupMenu.PopupSwitchMenuItem('Listen for claps', true);
        this._listen.connect('toggled', (_item, on) => extension.setListening(on));
        this.menu.addMenuItem(this._listen);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const up = new PopupMenu.PopupMenuItem('Move up');
        up.connect('activate', () => extension.nudge(OFFSET_STEP));
        this.menu.addMenuItem(up);
        const down = new PopupMenu.PopupMenuItem('Move down');
        down.connect('activate', () => extension.nudge(-OFFSET_STEP));
        this.menu.addMenuItem(down);
    }

    // Left-click shows or hides the whip; any other button opens the menu.
    vfunc_event(event) {
        if (event.type() === Clutter.EventType.BUTTON_PRESS && event.get_button() === Clutter.BUTTON_PRIMARY) {
            this._ext.setShown(!this._ext.shown);
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_event(event);
    }

    syncShown(on) {
        this._show.setToggleState(on);
    }

    syncListening(on) {
        this._listen.setToggleState(on);
    }
});

export default class WhipCodeExtension extends Extension {
    enable() {
        this.shown = false;
        this._listening = true;
        this._micOk = false;
        this._window = null;
        this._windowSignals = [];
        this._settingsFile = GLib.build_filenamev([GLib.get_user_config_dir(), 'whip-code', 'gnome.json']);
        this._offset = this._loadOffset();

        const sounds = ['crack', 'whip-1', 'whip-2', 'whip-3', 'whip-4', 'whip-5']
            .map(name => Gio.File.new_for_path(GLib.build_filenamev([this.path, 'sounds', `${name}.wav`])))
            .filter(file => file.query_exists(null));
        this._strip = new Strip(GLib.build_filenamev([this.path, 'art']), sounds);
        Main.layoutManager.uiGroup.add_child(this._strip.actor);

        this._clapd = new ClapListener(GLib.build_filenamev([this.path, 'bin', 'clapd']), line => this._onLine(line));

        this._button = new WhipButton(this);
        Main.panel.addToStatusArea(this.uuid, this._button);

        this._focusId = global.display.connect('notify::focus-window', () => this._follow());
        this._overviewIds = [
            Main.overview.connect('showing', () => this._place()),
            Main.overview.connect('hidden', () => this._place()),
        ];
    }

    disable() {
        global.display.disconnect(this._focusId);
        for (const id of this._overviewIds)
            Main.overview.disconnect(id);
        this._unwatchWindow();
        this._clapd.stop();
        this._clapd = null;
        this._button.destroy();
        this._button = null;
        this._strip.destroy();
        this._strip = null;
    }

    setShown(on) {
        this.shown = on;
        this._button.syncShown(on);
        if (on) {
            this._clapd.start();
            this._follow();
        } else {
            this._clapd.stop(); // the microphone is let go while the whip is hidden
            this._micOk = false;
            this._place();
        }
    }

    setListening(on) {
        this._clapd.run('--set', on ? 'on' : 'off');
    }

    /** Cracks here and in every Claude Code session: clapd passes it round. */
    crackEverywhere() {
        if (!this.shown)
            this.setShown(true);
        this._clapd.run('--trigger');
    }

    nudge(pixels) {
        this._offset = Math.max(0, this._offset + pixels);
        this._saveOffset();
        this._place();
    }

    _onLine(line) {
        if (line === 'CLAP owner') {
            this._strip.crack(true);
        } else if (line === 'CLAP') {
            // Another copy holds the microphone and plays the sound; without a microphone anywhere, play it here.
            this._strip.crack(!this._micOk);
        } else if (line === 'MIC') {
            this._micOk = true;
        } else if (line === 'READY on' || line === 'ON') {
            this._setListeningState(true);
        } else if (line === 'READY off' || line === 'OFF') {
            this._setListeningState(false);
        } else if (line === 'DENIED' || line === 'GONE') {
            this._micOk = false;
        }
    }

    _setListeningState(on) {
        this._listening = on;
        this._button.syncListening(on);
        this._strip.setHint(on);
    }

    /**
     * Watches whichever window is focused. The strip shows only while that
     * window is a Claude window, and the title is watched too: a browser tab or
     * a terminal can turn into Claude (and back) without the focus changing.
     */
    _follow() {
        const win = global.display.focus_window;
        if (win !== this._window) {
            this._unwatchWindow();
            if (win) {
                this._window = win;
                const place = () => this._place();
                this._windowSignals = [
                    win.connect('position-changed', place),
                    win.connect('size-changed', place),
                    win.connect('notify::title', place),
                    win.connect('notify::minimized', place),
                    win.connect('unmanaged', () => {
                        this._unwatchWindow();
                        this._place();
                    }),
                ];
            }
        }
        this._place();
    }

    _unwatchWindow() {
        if (this._window) {
            for (const id of this._windowSignals)
                this._window.disconnect(id);
        }
        this._window = null;
        this._windowSignals = [];
    }

    _place() {
        const strip = this._strip.actor;
        const win = this._window;
        if (!this.shown || !win || !isClaudeWindow(win) || Main.overview.visible) {
            strip.hide();
            return;
        }
        const rect = win.get_frame_rect();
        const scale = Math.min(1, (rect.width - 2 * MARGIN) / G.SHOWN_W);
        strip.set_scale(scale, scale);
        strip.set_position(
            rect.x + MARGIN,
            rect.y + rect.height - G.SHOWN_H * scale - this._offset);
        Main.layoutManager.uiGroup.set_child_above_sibling(strip, null);
        strip.show();
    }

    _loadOffset() {
        try {
            const [, bytes] = GLib.file_get_contents(this._settingsFile);
            const saved = JSON.parse(new TextDecoder().decode(bytes));
            if (Number.isFinite(saved.offset))
                return saved.offset;
        } catch (e) {
            // First run.
        }
        return DEFAULT_OFFSET;
    }

    _saveOffset() {
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(this._settingsFile), 0o755);
            GLib.file_set_contents(this._settingsFile, JSON.stringify({offset: this._offset}));
        } catch (e) {
            // Not saved; it still applies until logout.
        }
    }
}
