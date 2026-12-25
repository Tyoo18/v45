# V45 — Harley-Davidson V-Twin Audio Synth Sandbox

## Tujuan

Web sandbox real-time untuk mereplika suara mesin Harley-Davidson 45° V-twin (Twin Cam & Milwaukee-Eight) beserta variasi knalpot, tuning stage, starter cranking, dan drivetrain 6-speed. Target ganda: eksplorasi audio real-time dan generator aset suara (.wav) untuk game.

## Scope Fitur

- **Generasi mesin:** Twin Cam (2 katup, busi tunggal, mekanis lebih berisik, jitter lebih besar) vs. Milwaukee-Eight / M8 (4 katup, busi ganda, counterbalancer, pembakaran lebih padat dan halus).
- **Topologi knalpot:** True Dual (2 jalur pipa + delay/shaper/SVF terpisah, stereo pan tipis) vs. 2-into-1 (sum ke collector sebelum saturasi & muffler).
- **Karakter muffler:** Deep Bass (cutoff rendah, bass tebal, soft clipping) vs. Blaring (asymmetric clipping, filter terbuka & resonansi mid saat load naik).
- **Tuning Stage:**
  - Stage 0 (Stock): karakter standar pabrikan.
  - Stage 1: intake lebih plong, saturasi naik, decel pop/burble aktif.
  - Stage 2: cam agresif, valve overlap lebar -> idle pincang (lope + idle hunting) di bawah ~1420–1740 RPM.
  - Stage 3: bore up CC menengah + kompresi lebih tinggi.
  - Stage 4: max bore up (hingga 131 ci) + cam & kompresi tinggi.
- **Starter cranking realistis:** Peluang `NORMAL` / `HEAVY` / `STUBBORN` (dipengaruhi generasi mesin, kapasitas CC, dan stage). Urutan audio: klik solenoid -> chug kompresi udara paksa -> ledakan catch -> raungan & lonjakan RPM (`surge`) -> `settle` ke idle.
- **Drivetrain & transmisi 6-speed:** Kopling dengan impulse coupling solver, gigi `N`/`1`–`6`, rem, efek lugging di gigi tinggi pada RPM rendah, deteksi stall, aturan wajib kopling `N -> 1`, dan toggle Quickshifter (`QS ON/OFF`: ignition cut + pop saat upshift, auto-blip saat downshift).
- **Kontrol runtime:** RPM (flywheel physics + opsi Lock Dyno RPM), throttle (grip vertikal silinder pointer-capture mode Spring/Hold atau keyboard `W`/`Space`), kopling/rem/gigi via mouse dan keyboard bersamaan, kapasitas CC, idle RPM, dan cam overlap manual.
- **Output & visualisasi:** Live playback, simulasi penampang 45° V-twin 1:1 (default) / 1:4 / 1:16 dengan efek ledakan ruang bakar dan motion-blur ghost frames, scope FFT + waveform Canvas 2D, dan rencana export `.wav` (Tahap 4).

## Stack & Arsitektur

- **Audio Engine:** Web Audio API + `AudioWorklet` (self-contained di `public/worklets/v45-processor.js` agar aman dari quirk bundler Vite & Vercel).
- **Build & Bahasa:** Vite + TypeScript + React.
- **Tipografi & Visual:** Palet monokrom obsidian-putih kapur (`#070707` / `#0c0c0c` / `#efefef`), sudut tajam `0px`, siku L-bracket CSS tanpa neon/glow, font `IBM Plex Sans` dan `IBM Plex Mono`, layout desktop `100dvh` fit-to-viewport tanpa scroll global.
- **Visualisasi:** HTML5 `<canvas>` 2D + `AnalyserNode` (`fftSize: 2048`, `smoothingTimeConstant: 0.78`).
- **Export Audio (Tahap 4):** Pure TS WAV encoder (PCM 16-bit, header RIFF 44 bytes) tanpa library eksternal.
- **Prinsip data:** Nilai kontinu (`rpm`, `throttle`, `load`, `gain`, `cranking`, `shiftCut`) lewat `AudioParam` (`k-rate`, di-update via `.value`). Perubahan konfigurasi spek (`ResolvedDspParams`) dan event `'ignite'` lewat `MessagePort`. Telemetry worklet (`crankDeg`, `rpmOffset`, `fireF`, `fireR`) dikirim ~60 Hz ke `HarleyEngineHost`. Nilai 60 fps tidak disimpan di React state (update DOM langsung via `ref` + `requestAnimationFrame`).

## Struktur Folder

- `CONTEXT.md` — sumber kebenaran arsitektur, keputusan desain, dan progres.
- `index.html` — metadata halaman `V45 — 45° V-Twin Engine Synth` dan Google Fonts (`IBM Plex Sans`, `IBM Plex Mono`).
- `public/worklets/v45-processor.js` — `V45Processor` (`v45-processor`), AudioWorklet DSP real-time (zero import):
  - `AudioParam`: `rpm`, `throttle`, `load`, `gain`, `cranking`, `shiftCut`.
  - Pesan masuk: `'config'` (`ResolvedDspParams`), `'ignite'` (`strength`).
  - Pesan keluar: `'telemetry'` (`crankDeg`, `rpmOffset`, `fireF`, `fireR`).
  - Fitur: crank `[0, 315]`, pulse pool 3-slot/silinder, pitch-drop kick drum, jalur sub-thump terpisah di luar clipper, resonansi bodi, blip bloom, cam lope reversion, routing `true-dual` vs `two-into-one`, valvetrain tick, intake noise, decel pop & shift-cut pop, solenoid click, air-chug cranking (`triggerAirChug`/`sampleAirChugs`), ignite explosion burst, `dcBlock` `0.9985`, `softLimit`.
- `src/types/engine.ts` — tipe `EngineGeneration`, `ExhaustTopology`, `MufflerProfile`, `TuningStage`, `EngineConfig`, `EnginePreset`, `ResolvedDspParams` (35 field numerik/topologi).
- `src/dsp/harleySpec.ts` — `DISPLACEMENT_LIMITS` (`twin-cam`: 88–120 ci default 103; `m8`: 107–135 ci default 114), `DEFAULT_CONFIG`, `ENGINE_PRESETS` (`tc-103-stock`, `tc-103-stage2-blar`, `m8-114-stock`, `m8-114-stage2-lope`, `m8-131-stage4`), `stageDefaultCamOverlap`, `resolveDspParams`.
- `src/dsp/drivetrain.ts` — `Gear` (`0 | 1 | 2 | 3 | 4 | 5 | 6`), `GEAR_RATIOS` (`[0, 3.34, 2.31, 1.72, 1.39, 1.19, 1.0]`), `getOverallRatio`, `computeClutchLock`, `speedMsToKmh`, `computeEngineTorqueNm`, `stepDrivetrain` (clamped impulse solver, 4 sub-step/frame, lugging load di RPM rendah + gigi tinggi).
- `src/dsp/starter.ts` — `StartBehavior` (`'NORMAL' | 'HEAVY' | 'STUBBORN'`), `StartSequenceProfile`, `rollStartSequence`, `evaluateCrankRpm`.
- `src/audio/engineHost.ts` — `EngineTelemetry`, `HarleyEngineHost` (`start`, `stop`, `updateConfig`, `setThrottle`, `setClutchPull`, `setBrake`, `setPointerClutch`, `setPointerBrake`, `setGear`, `shiftGear`, `setQuickshifter`, `setGain`, `setManualRpm`, `getAnalyser`, `getSnapshot`, `bindThrottleKeys`, `dispose`). Mengatur lifecycle `AudioContext`, fase starter `cranking -> surge -> settle`, aturan kopling `N -> 1`, QS cut/auto-blip, stall detection, rev limiter (`revCutTimer = 85 ms`), dan shortcut keyboard.
- `src/index.css` — token palet monokrom, `.panel` dengan L-bracket `inset: 0`, layout desktop `100dvh`, `.control-scroll` scrollbar gelap 4px, styling throttle grip silinder, responsif `1120px` dan `820px`.
- `src/components/ControlPanel.tsx` — panel kiri spek mesin (segmented button Generation/Exhaust/Muffler/Stage, slider Displacement/Idle RPM/Cam Overlap, Lock Dyno RPM, catatan preset) dalam `.control-scroll`.
- `src/components/EngineSimCanvas.tsx` — Canvas 2D kinematika 45° V-twin eksak (single crankpin, bore ikut CI, beda visual Twin Cam 2V vs M8 4V + counterbalancer wheel, katup + pegas ikut `camOverlap`, pushrod tubes, baut crankcase, ledakan ruang bakar + semburan exhaust lurus tanpa pipa melengkung, getaran blok, motion-blur ghost frames, timebase `1:1`/`1:4`/`1:16`, indikator `R CYL 315` dan `F CYL 000`).
- `src/components/AudioScopeCanvas.tsx` — Canvas 2D FFT spectrum bar logaritmik (`32 Hz–6 kHz`, 48 bar) + overlay waveform (`both` / `fft` / `wave`).
- `src/components/ThrottleGrip.tsx` — slider vertikal bentuk handle/grip throttle silinder bertekstur knurl karet (`GRIP_HEIGHT_PX = 64`), `Pointer Capture`, mode `Spring`/`Hold`, `tabIndex={-1}`.
- `src/components/DrivetrainDeck.tsx` — gigi `N`/`1`–`6`, toggle `QS ON/OFF` + readout `shiftNotice`, pointer hold `Clutch`/`Brake`, slider `Clutch Lever` + bar progres, ringkasan shortcut.
- `src/App.tsx` — topbar (`V45`, preset strip, `VOL`, `Ignite`/`Stop`/`Restart`), workspace 3 kolom, telemetry strip (RPM + arc tachometer SVG, Speed, Gear, Engine Load), loop RAF telemetri langsung ke ref DOM.
- `src/audio/wavEncoder.ts` — (belum, target Tahap 4) pure TS WAV encoder + render loop offline.

## Keymap Kontrol

- `W` / `Space`: Gas (throttle)
- `Shift` (kiri) / `C`: Kopling
- `S`: Rem
- `E` / `ArrowUp`: Gigi +
- `Q` / `ArrowDown`: Gigi -
- `N`: Netral (clutch atau gigi <= 2 dengan speed < 16 km/h)

## Aturan Kode & Gaya

- Tanpa dependency berat (skip Tone.js, Howler, FFmpeg.wasm, WASM dulu).
- Tanpa emoji di kode, komentar, dokumen proyek, maupun pesan commit.
- File dijaga ringkas (target di bawah ~500 baris per file). Catatan: `public/worklets/v45-processor.js` dan `src/components/EngineSimCanvas.tsx` sudah mendekati/menyentuh ~500 baris; pertimbangkan pemecahan modul sebelum menambah fitur besar di kedua file tersebut (tanya dulu sebelum memecah).
- Logika DSP terpisah dari DOM/React.
- Gunakan conventional commits singkat tanpa emoji.

## Keputusan Desain

- AudioWorklet dibuat JS murni di `public/worklets/` dan hanya menerima parameter numerik flat dari `harleySpec.ts` supaya tidak ada duplikasi logika TS/JS.
- Topologi True Dual vs 2-into-1 dibedakan di routing sinyal (dua jalur filter/shaper terpisah vs sum sebelum shaper collector).
- Jalur sub-thump (36–54 Hz) dipisah sebelum saturasi knalpot agar hentakan bass tidak gepeng oleh `tanh`; koefisien `dcBlock` diset `0.9985` untuk menjaga sub-bass utuh.
- Efek cam lope disimulasikan lewat pola reversion per siklus (weak fire -> rich surge + idle RPM hunting), bukan random noise polos.
- Kopling memakai clamped impulse solver 4 sub-step per frame agar bebas osilasi/jitter; `N -> 1` wajib kopling; `QS` dipisah menjadi ignition cut (upshift, `72 ms`) dan auto-blip (downshift, `105 ms`).
- Starter cranking menggabungkan klik solenoid, air-chug kompresi udara paksa, dan event `'ignite'` yang diikuti fase `surge` berbasis torsi nyata (bukan lompat instan ke idle).
- `bindThrottleKeys` memakai `isTextEntryElement` (bukan `isEditableElement`), `Space` selalu di-`preventDefault()` di luar input teks, dan `pointerClutchPull`/`pointerBrake` dipisah dari slider agar cursor dan keyboard berjalan bersamaan.
- `.panel::before` memakai `inset: 0` (bukan `-1px`) dan scroll panel kiri dipindah ke `.control-scroll` agar tidak memunculkan scrollbar ganda.
- Simulasi `EngineSimCanvas` default `1:1` real-speed dengan ghost frames agar putaran 1000+ RPM terasa cepat dan minim efek strobe; kurva pipa melengkung dihapus dan diganti semburan gas buang lurus.

## Status Git & Roadmap

Commit terakhir mencakup selesai Tahap 1 sampai Tahap 3.5 (worklet, DSP Harley, drivetrain, starter air-chug, QS, UI monokrom `100dvh`, simulasi V45, throttle grip silinder, scope FFT/wave, fix scrollbar).

- [x] Tahap 1: Tipe data, mapping spek Harley -> DSP, dan AudioWorklet core.
- [x] Tahap 2: `engineHost.ts` (AudioContext + flywheel + keyboard blip) & smoke test suara.
- [x] Tahap 2.5: Upgrade sub-thump/pitch-drop/body resonance & `drivetrain.ts` (kopling + 6-speed + beban lugging).
- [x] Tahap 3: UI monokrom bracket border, `EngineSimCanvas`, `AudioScopeCanvas`, `ThrottleGrip` silinder, kontrol cursor + keyboard bersamaan.
- [x] Tahap 3.5: Fit-to-viewport `100dvh`, fix scrollbar, simulasi `1:1` + ledakan + ghost blur, starter air-chug + surge flare, wajib kopling `N -> 1`, dan toggle QS (cut / auto-blip).
- [ ] Tahap 4: `src/audio/wavEncoder.ts` (export `.wav` PCM 16-bit manual, live capture dan/atau `OfflineAudioContext` mode seamless loop kelipatan `720°`) + tombol export ringkas di UI tanpa merusak layout `100dvh`.
