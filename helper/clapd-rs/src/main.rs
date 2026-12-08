//! clapd: the clap listener of the Whip-code mod, for Linux (Wayland or X11)
//! and Windows. A port of `helper/clapd.swift`, which stays the macOS build.
//!
//! One copy runs per Claude session. Only one of them (the "owner") opens the
//! microphone; when it hears a clap it tells every other copy, so each session
//! cracks its whip while the microphone is opened just once.
//!
//! Lines written to stdout, one per event (the same as the Swift build):
//!   READY on|off   started; whether clap listening is switched on
//!   ON / OFF       the switch changed (from any session)
//!   MIC            this copy now holds the microphone
//!   CLAP owner     a clap was heard, and this copy holds the microphone
//!   CLAP           a clap was heard by another copy
//!   DENIED         the microphone could not be opened
//!   DUPLICATE      another copy already serves this session; this one exits
//!   ERR <text>     something failed
//!
//! Sound is only measured for loudness, in memory, to spot a clap. Nothing is
//! recorded, saved or sent anywhere, and there is no network code.
//!
//! Copies talk through small files in ~/.claude/clap-whip (macOS uses
//! distributed notifications instead): whoever has news writes a fresh token
//! into `clap` or `config`, and every copy checks those files 20 times a second.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

// MARK: - Output

static OUT: Mutex<()> = Mutex::new(());

/// Writes one line; when the session that started us is gone the pipe is
/// closed, the write fails, and there is nobody left to listen for, so exit.
fn out(line: &str) {
    let _guard = OUT.lock().unwrap_or_else(|e| e.into_inner());
    let mut stdout = std::io::stdout().lock();
    let ok = stdout
        .write_all(line.as_bytes())
        .and_then(|_| stdout.write_all(b"\n"))
        .and_then(|_| stdout.flush());
    if ok.is_err() {
        std::process::exit(0);
    }
}

// MARK: - Clap detection

/// Finds claps in a stream of samples: a loud, broadband burst that starts
/// abruptly and is nearly gone a tenth of a second later.
struct ClapDetector {
    frame_length: usize,
    threshold: f32,
    count: usize,
    peak: f32,
    sum_squares: f32,
    crossings: usize,
    last_sample: f32,
    floor: f32,
    recent: Vec<f32>,
    frame_index: i64,
    onset_frame: i64,
    onset_rms: f32,
    tail_sum: f32,
    tail_count: i64,
    quiet_until: i64,
}

impl ClapDetector {
    fn new(sample_rate: f64, threshold: f32) -> Self {
        ClapDetector {
            frame_length: 32.max((sample_rate * 0.005) as usize),
            threshold,
            count: 0,
            peak: 0.0,
            sum_squares: 0.0,
            crossings: 0,
            last_sample: 0.0,
            floor: 0.004,
            recent: Vec::with_capacity(7),
            frame_index: 0,
            onset_frame: -1,
            onset_rms: 0.0,
            tail_sum: 0.0,
            tail_count: 0,
            quiet_until: 0,
        }
    }

    /// Feeds one sample; true when a clap has just been confirmed.
    fn feed(&mut self, sample: f32) -> bool {
        let magnitude = sample.abs();
        if magnitude > self.peak {
            self.peak = magnitude;
        }
        self.sum_squares += sample * sample;
        if (sample >= 0.0) != (self.last_sample >= 0.0) {
            self.crossings += 1;
        }
        self.last_sample = sample;
        self.count += 1;
        if self.count < self.frame_length {
            return false;
        }
        self.end_frame()
    }

    fn end_frame(&mut self) -> bool {
        let rms = (self.sum_squares / self.count as f32).sqrt();
        let crossing_rate = self.crossings as f32 / self.count as f32;
        let frame_peak = self.peak;
        self.count = 0;
        self.peak = 0.0;
        self.sum_squares = 0.0;
        self.crossings = 0;

        let heard = self.judge(rms, crossing_rate, frame_peak);

        self.recent.push(rms);
        if self.recent.len() > 6 {
            self.recent.remove(0);
        }
        self.frame_index += 1;
        heard
    }

    fn judge(&mut self, rms: f32, crossing_rate: f32, frame_peak: f32) -> bool {
        if self.onset_frame >= 0 {
            let age = self.frame_index - self.onset_frame;
            if age <= 4 && rms > self.onset_rms {
                self.onset_rms = rms;
            }
            if (20..32).contains(&age) {
                self.tail_sum += rms;
                self.tail_count += 1;
            }
            if age == 32 {
                let tail = self.tail_sum / self.tail_count.max(1) as f32;
                self.onset_frame = -1;
                if tail <= 0.3 * self.onset_rms {
                    // Deaf for 0.7 s: long enough not to hear the whip sound this clap sets off.
                    self.quiet_until = self.frame_index + 140;
                    return true;
                }
            }
            return false;
        }

        if self.frame_index < self.quiet_until {
            return false;
        }

        let earlier = &self.recent[..self.recent.len().saturating_sub(1)];
        let before = earlier.iter().cloned().fold(0.0f32, f32::max).max(0.0005);
        let is_loud = frame_peak >= self.threshold && rms >= 0.03f32.max(6.0 * self.floor);
        let is_sudden = rms >= 3.0 * before;
        let is_broadband = crossing_rate >= 0.03;
        if is_loud && is_sudden && is_broadband {
            self.onset_frame = self.frame_index;
            self.onset_rms = rms;
            self.tail_sum = 0.0;
            self.tail_count = 0;
            return false;
        }

        self.floor = self.floor * 0.98 + rms * 0.02;
        false
    }
}

/// Sensitivity 1 (only very loud claps) to 10 (soft claps): the peak a clap must reach.
fn threshold_for(level: i32) -> f32 {
    let clamped = level.clamp(1, 10) as f32;
    0.6 * 0.8f32.powf(clamped - 1.0)
}

// MARK: - Files shared by every copy

fn state_dir() -> &'static Path {
    static DIR: OnceLock<PathBuf> = OnceLock::new();
    DIR.get_or_init(|| {
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        let dir = home.join(".claude").join("clap-whip");
        let _ = fs::create_dir_all(&dir);
        dir
    })
}

fn state(name: &str) -> PathBuf {
    state_dir().join(name)
}

fn is_switched_on() -> bool {
    !state("off").exists()
}

fn stored_sensitivity() -> i32 {
    fs::read_to_string(state("sensitivity"))
        .ok()
        .and_then(|text| text.trim().parse::<i32>().ok())
        .map(|level| level.clamp(1, 10))
        .unwrap_or(4)
}

fn my_id() -> String {
    std::process::id().to_string()
}

/// Tells every copy something happened, by writing a fresh token into `name`.
fn post(name: &str) {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let token = format!("{} {}", my_id(), nanos);
    let tmp = state(&format!("{}.{}", name, my_id()));
    if fs::write(&tmp, &token).is_err() {
        return;
    }
    // Windows refuses to replace a file another copy is reading at that instant: try again.
    for _ in 0..20 {
        if fs::rename(&tmp, state(name)).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    let _ = fs::remove_file(&tmp);
}

/// The token in `name`, or None when it cannot be read right now.
fn read_token(name: &str) -> Option<String> {
    match File::open(state(name)) {
        Ok(mut file) => {
            let mut text = String::new();
            file.read_to_string(&mut text).ok().map(|_| text)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(String::new()),
        Err(_) => None,
    }
}

/// Takes an exclusive lock on a file in the state folder; None when another process holds it.
fn lock(name: &str) -> Option<File> {
    let file = OpenOptions::new().create(true).truncate(false).read(true).write(true).open(state(name)).ok()?;
    file.try_lock().ok().map(|_| file)
}

// MARK: - Self test (the same cases as the Swift build)

fn self_test() -> ! {
    let rate = 48000.0f64;
    let mut seed: u64 = 42;
    let mut noise = move || -> f32 {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        ((seed as i64) >> 40) as f32 / (1u32 << 23) as f32
    };
    let silence = |seconds: f64, noise: &mut dyn FnMut() -> f32| -> Vec<f32> {
        (0..(rate * seconds) as usize).map(|_| noise() * 0.002).collect()
    };
    let burst = |amplitude: f32, decay: f64, seconds: f64, noise: &mut dyn FnMut() -> f32| -> Vec<f32> {
        (0..(rate * seconds) as usize)
            .map(|i| noise() * amplitude * (-(i as f64) / rate / decay).exp() as f32)
            .collect()
    };
    let tone = |hz: f64, amplitude: f32, attack: f64, seconds: f64| -> Vec<f32> {
        (0..(rate * seconds) as usize)
            .map(|i| {
                let t = i as f64 / rate;
                let envelope = ((t / attack).min(1.0) * ((seconds - t) / attack).min(1.0)) as f32;
                let tau = 2.0 * std::f64::consts::PI * hz * t;
                let wave = tau.sin() + 0.5 * (2.0 * tau).sin() + 0.3 * (3.0 * tau).sin();
                wave as f32 * 0.55 * amplitude * envelope
            })
            .collect()
    };
    let n = &mut noise;
    let clap = burst(0.9, 0.012, 0.3, n);
    let soft_clap = burst(0.45, 0.02, 0.3, n);
    let cat = |parts: Vec<Vec<f32>>| -> Vec<f32> { parts.concat() };

    let cases: Vec<(&str, Vec<f32>, usize)> = vec![
        ("one clap", cat(vec![silence(0.5, n), clap.clone(), silence(1.0, n)]), 1),
        ("softer clap in a roomy space", cat(vec![silence(0.5, n), soft_clap.clone(), silence(1.0, n)]), 1),
        ("two claps two seconds apart", cat(vec![silence(0.5, n), clap.clone(), silence(1.7, n), clap.clone(), silence(1.0, n)]), 2),
        ("two claps a second apart", cat(vec![silence(0.5, n), clap.clone(), silence(0.7, n), clap.clone(), silence(1.0, n)]), 2),
        ("an echo right after a clap counts once", cat(vec![silence(0.5, n), clap.clone(), silence(0.1, n), clap.clone(), silence(1.0, n)]), 1),
        ("speech-like tone", cat(vec![silence(0.5, n), tone(180.0, 1.0, 0.05, 0.5), silence(1.0, n)]), 0),
        ("shout with a hard start", cat(vec![silence(0.5, n), tone(300.0, 1.2, 0.002, 0.6), silence(1.0, n)]), 0),
        ("key press", cat(vec![silence(0.5, n), burst(0.12, 0.006, 0.2, n), silence(1.0, n)]), 0),
        ("desk thump", cat(vec![silence(0.5, n), tone(70.0, 1.4, 0.001, 0.12), silence(1.0, n)]), 0),
        ("music starting", cat(vec![silence(0.5, n), burst(0.7, 5.0, 1.5, n), silence(1.0, n)]), 0),
        ("quiet room", silence(3.0, n), 0),
    ];

    let mut failures = 0;
    for (name, samples, expected) in cases {
        let mut detector = ClapDetector::new(rate, threshold_for(4));
        let heard = samples.iter().filter(|&&s| detector.feed(s)).count();
        let verdict = if heard == expected { "ok  " } else { "FAIL" };
        if heard != expected {
            failures += 1;
        }
        println!("{verdict} {name}: heard {heard}, expected {expected}");
    }
    std::process::exit(if failures == 0 { 0 } else { 1 });
}

// MARK: - Microphone

/// What the audio thread tells the main loop.
#[derive(Default)]
struct Shared {
    claps: AtomicU32,
    level_peak_bits: AtomicU32,
}

enum Source {
    Mic(#[allow(dead_code)] cpal::Stream),
    /// CLAPD_TEST_INPUT: raw 32-bit float mono samples played in real time, for tests.
    TestFile(Arc<AtomicU32>),
}

fn open_microphone(shared: Arc<Shared>, level_meter: bool) -> Result<Source, String> {
    let sensitivity = threshold_for(stored_sensitivity());

    if let Some(path) = std::env::var_os("CLAPD_TEST_INPUT") {
        let bytes = fs::read(&path).map_err(|e| format!("test input: {e}"))?;
        let stop = Arc::new(AtomicU32::new(0));
        let stopped = stop.clone();
        std::thread::spawn(move || {
            let mut detector = ClapDetector::new(48000.0, sensitivity);
            for block in bytes.chunks(4 * 2400) {
                if stopped.load(Ordering::Relaxed) != 0 {
                    return;
                }
                for s in block.chunks_exact(4) {
                    let sample = f32::from_le_bytes([s[0], s[1], s[2], s[3]]);
                    note_level(&shared, sample, level_meter);
                    if detector.feed(sample) {
                        shared.claps.fetch_add(1, Ordering::Relaxed);
                    }
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        });
        return Ok(Source::TestFile(stop));
    }

    let host = cpal::default_host();
    let device = host.default_input_device().ok_or("no microphone found")?;
    let supported = device.default_input_config().map_err(|e| e.to_string())?;
    let format = supported.sample_format();
    let config: cpal::StreamConfig = supported.into();
    let channels = config.channels.max(1) as usize;
    let rate = config.sample_rate as f64;

    let on_error = |e: cpal::Error| out(&format!("ERR {e}"));

    macro_rules! stream_of {
        ($t:ty, $to_f32:expr) => {{
            let shared = shared.clone();
            let mut detector = ClapDetector::new(rate, sensitivity);
            let to_f32 = $to_f32;
            device.build_input_stream::<$t, _, _>(
                config.clone(),
                move |data: &[$t], _| {
                    // The first channel is enough to hear a clap.
                    for frame in data.chunks(channels) {
                        let sample: f32 = to_f32(frame[0]);
                        note_level(&shared, sample, level_meter);
                        if detector.feed(sample) {
                            shared.claps.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                },
                on_error,
                None,
            )
        }};
    }

    let stream = match format {
        cpal::SampleFormat::F32 => stream_of!(f32, |s: f32| s),
        cpal::SampleFormat::F64 => stream_of!(f64, |s: f64| s as f32),
        cpal::SampleFormat::I16 => stream_of!(i16, |s: i16| s as f32 / 32768.0),
        cpal::SampleFormat::I32 => stream_of!(i32, |s: i32| s as f32 / 2_147_483_648.0),
        cpal::SampleFormat::U16 => stream_of!(u16, |s: u16| (s as f32 - 32768.0) / 32768.0),
        cpal::SampleFormat::U8 => stream_of!(u8, |s: u8| (s as f32 - 128.0) / 128.0),
        cpal::SampleFormat::I8 => stream_of!(i8, |s: i8| s as f32 / 128.0),
        other => return Err(format!("unsupported sample format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(Source::Mic(stream))
}

fn note_level(shared: &Shared, sample: f32, level_meter: bool) {
    if level_meter {
        let current = f32::from_bits(shared.level_peak_bits.load(Ordering::Relaxed));
        if sample.abs() > current {
            shared.level_peak_bits.store(sample.abs().to_bits(), Ordering::Relaxed);
        }
    }
}

struct Listener {
    level_meter: bool,
    mic_lock: Option<File>,
    source: Option<Source>,
    shared: Arc<Shared>,
    has_reported_denied: bool,
}

impl Listener {
    fn is_owner(&self) -> bool {
        self.mic_lock.is_some()
    }

    /// Tries to become the one copy that holds the microphone.
    fn claim_microphone(&mut self) {
        if self.mic_lock.is_none() {
            self.mic_lock = lock("mic.lock");
            if self.mic_lock.is_some() {
                self.apply();
            }
        }
    }

    /// Starts or stops listening to match the on/off switch.
    fn apply(&mut self) {
        if !(self.is_owner() || self.level_meter) {
            return;
        }
        if is_switched_on() || self.level_meter {
            if self.source.is_none() {
                self.start();
            }
        } else {
            self.stop();
        }
    }

    fn start(&mut self) {
        match open_microphone(self.shared.clone(), self.level_meter) {
            Ok(source) => {
                self.source = Some(source);
                self.has_reported_denied = false;
                out("MIC");
            }
            Err(why) => {
                if !self.has_reported_denied {
                    self.has_reported_denied = true;
                    out(&format!("ERR {why}"));
                    out("DENIED");
                }
            }
        }
    }

    fn stop(&mut self) {
        if let Some(Source::TestFile(stop)) = &self.source {
            stop.store(1, Ordering::Relaxed);
        }
        self.source = None; // dropping a cpal stream closes the microphone
    }
}

// MARK: - Main

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let value_after = |flag: &str| -> Option<String> {
        let index = arguments.iter().position(|a| a == flag)?;
        arguments.get(index + 1).cloned()
    };

    if arguments.iter().any(|a| a == "--selftest") {
        self_test();
    }

    if let Some(setting) = value_after("--set") {
        if setting == "off" {
            let _ = File::create(state("off"));
        } else {
            let _ = fs::remove_file(state("off"));
        }
        post("config");
        out(if is_switched_on() { "ON" } else { "OFF" });
        return;
    }

    if let Some(level) = value_after("--set-sensitivity") {
        let clamped = level.parse::<i32>().unwrap_or(4).clamp(1, 10);
        let _ = fs::write(state("sensitivity"), clamped.to_string());
        post("config");
        out(&format!("SENSITIVITY {clamped}"));
        return;
    }

    if arguments.iter().any(|a| a == "--trigger") {
        post("clap");
        return;
    }

    let level_meter = arguments.iter().any(|a| a == "--levels");
    #[cfg(unix)]
    let parent = std::os::unix::process::parent_id();
    #[cfg(not(unix))]
    let parent = 0u32;
    // Without a session id, the process that started this copy stands for the session.
    let session: String = value_after("--session")
        .unwrap_or_else(|| format!("pid-{parent}"))
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-')
        .collect();

    // One copy per session: a second one (the same mod loaded twice) bows out.
    // An earlier copy being replaced needs a moment to let go, so wait briefly.
    let mut _session_lock = None;
    if !level_meter {
        for _ in 0..40 {
            _session_lock = lock(&format!("session-{session}.lock"));
            if _session_lock.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        if _session_lock.is_none() {
            out("DUPLICATE");
            return;
        }
    }

    let mut listener = Listener {
        level_meter,
        mic_lock: None,
        source: None,
        shared: Arc::new(Shared::default()),
        has_reported_denied: false,
    };

    out(&format!("READY {}", if is_switched_on() { "on" } else { "off" }));

    if level_meter {
        let seconds = value_after("--levels").and_then(|v| v.parse::<f64>().ok()).unwrap_or(3.0);
        listener.apply();
        let until = Instant::now() + Duration::from_secs_f64(seconds);
        while Instant::now() < until {
            std::thread::sleep(Duration::from_millis(250));
            let peak = f32::from_bits(listener.shared.level_peak_bits.swap(0, Ordering::Relaxed));
            out(&format!("LEVEL {peak:.3}"));
        }
        return;
    }

    listener.claim_microphone();

    let mut last_clap = read_token("clap").unwrap_or_default();
    let mut last_config = read_token("config").unwrap_or_default();
    let mut tick: u64 = 0;
    loop {
        std::thread::sleep(Duration::from_millis(50));
        tick += 1;

        // Claps this copy heard itself.
        let heard = listener.shared.claps.swap(0, Ordering::Relaxed);
        for _ in 0..heard {
            out("CLAP owner");
            post("clap");
        }
        if heard > 0 {
            last_clap = read_token("clap").unwrap_or(last_clap);
        }

        // Claps heard by another copy, or a /whip --trigger.
        if let Some(token) = read_token("clap") {
            if token != last_clap {
                let from_me = token.starts_with(&format!("{} ", my_id()));
                last_clap = token;
                if !from_me {
                    out(if listener.is_owner() { "CLAP owner" } else { "CLAP" });
                }
            }
        }

        // The switch or the sensitivity changed.
        if let Some(token) = read_token("config") {
            if token != last_config {
                last_config = token;
                out(if is_switched_on() { "ON" } else { "OFF" });
                listener.stop();
                listener.apply();
            }
        }

        // Every two seconds: leave when the session that started this copy is
        // gone, and take the microphone over when the copy that held it has left.
        if tick % 40 == 0 {
            #[cfg(unix)]
            if std::os::unix::process::parent_id() != parent {
                return;
            }
            out(""); // an empty line the mod ignores; fails once the session has closed our pipe
            listener.claim_microphone();
        }
    }
}
