# V45 — Harley-Davidson V-Twin Audio Synth Sandbox

## Tujuan

Web sandbox real-time untuk mereplika suara mesin Harley-Davidson 45° V-twin (Twin Cam & Milwaukee-Eight) beserta variasi knalpot dan tuning stage. Target ganda: eksplorasi audio real-time dan generator aset suara (.wav) untuk game.

## Scope Fitur

- **Generasi mesin:** Twin Cam (2 katup, mekanis lebih berisik, jitter lebih besar) vs. Milwaukee-Eight / M8 (4 katup, counterbalancer, pembakaran lebih padat dan halus).
- **Topologi knalpot:** True Dual (2 jalur pipa + delay terpisah, stereo separation tipis) vs. 2-into-1 (sum ke collector sebelum saturasi & muffler).
- **Karakter muffler:** Deep Bass (cutoff rendah, bass tebal, soft clipping) vs. Blaring (asymmetric clipping, filter terbuka & resonansi mid saat throttle dibuka).
- **Tuning Stage:**
  - Stage 0 (Stock): karakter standar pabrikan.
  - Stage 1: intake lebih plong, saturasi naik, decel pop/burble aktif.
  - Stage 2: cam agresif, valve overlap lebar -> idle pincang (lope + idle hunting) di bawah ~1550 RPM.
  - Stage 3: bore up CC menengah + kompresi lebih tinggi.
  - Stage 4: max bore up (hingga 131 ci) + cam & kompresi tinggi.
- **Kontrol runtime:** RPM (dengan inersia flywheel), throttle (slider / shortcut keyboard), idle RPM, kapasitas CC, dan intensitas cam overlap manual.
- **Output:** Live playback, visualizer Canvas 2D (waveform/FFT), dan export `.wav` (manual RIFF header, plus opsi seamless loop kelipatan 720°).

## Stack & Arsitektur

- **Audio Engine:** Web Audio API + `AudioWorklet` (self-contained di `public/worklets/` agar aman dari quirk bundler Vite & Vercel).
- **Build & Bahasa:** Vite + TypeScript + React.
- **Visualisasi:** HTML5 `<canvas>` 2D + `AnalyserNode`.
- **Export Audio:** Pure TS WAV encoder (PCM 16-bit) tanpa library eksternal.
- **Prinsip data:** Nilai kontinu (RPM, throttle, gain) lewat `AudioParam`. Perubahan spek/preset lewat `MessagePort` berupa angka flat `ResolvedDspParams` dari `harleySpec.ts`. Nilai 60fps tidak disimpan di React state.

## Struktur Folder

- `CONTEXT.md` — sumber kebenaran arsitektur & progres.
- `public/worklets/v45-processor.js` — AudioWorklet DSP real-time (zero import).
- `src/types/engine.ts` — tipe data konfigurasi, preset, dan parameter DSP.
- `src/dsp/harleySpec.ts` — konversi spek mekanis Harley -> `ResolvedDspParams`.
- `src/audio/engineHost.ts` — (belum) lifecycle `AudioContext`, node graph, `AnalyserNode`, dan simulasi flywheel RPM.
- `src/audio/wavEncoder.ts` — (belum) encoder `.wav` & render loop.
- `src/components/` — (belum) UI menunggu arahan visual.

## Aturan Kode & Gaya

- Tanpa dependency berat (skip Tone.js, Howler, FFmpeg.wasm, WASM dulu).
- Tanpa emoji di kode, komentar, maupun pesan commit.
- File dijaga ringkas (target di bawah ~500 baris per file).
- Logika DSP terpisah dari DOM/React.

## Keputusan Desain

- AudioWorklet dibuat JS murni di `public/worklets/` dan hanya menerima parameter numerik flat dari `harleySpec.ts` supaya tidak ada duplikasi logika TS/JS.
- Topologi True Dual vs 2-into-1 dibedakan di routing sinyal (dua jalur filter/shaper terpisah vs sum sebelum shaper collector).
- Efek cam lope disimulasikan lewat pola reversion per siklus (weak fire -> rich surge + idle RPM hunting), bukan random noise polos.

## Roadmap

- [x] Tahap 1: Tipe data, mapping spek Harley -> DSP, dan AudioWorklet core.
- [ ] Tahap 2: `engineHost.ts` (AudioContext + flywheel + keyboard blip) & smoke test suara.
- [ ] Tahap 3: UI kontrol, preset, & Canvas FFT/waveform (tunggu arahan visual).
- [ ] Tahap 4: Export `.wav` & mode seamless loop kelipatan 720°.
