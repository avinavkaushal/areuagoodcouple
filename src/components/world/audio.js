// src/components/world/audio.js
// Web Audio API sound system:
// AudioContext initialized only after user gesture (pointerdown/keydown).
// Procedural Ambience: brown-noise traffic murmur with slow gain wobble, bandpass pink-noise
// cafe murmur dynamically modulated by camera proximity, procedural night crickets fading in by time of day.
// Effects: honk, purr (cat), bark (dog), chime, footsteps (walk mode cadence), click, bounce, flicker, switch.
// Optional lofi music loop (skips silently if /audio/lofi.mp3 missing).
// Pause when document hidden, resume on return. Clean AudioContext close on dispose. Safe in Node test environments.

export function setupAudio(ctx) {
  let audioCtx = null;
  let masterGain = null;
  let isMuted = false;
  let userGestureOccurred = false;
  let isDisposed = false;

  const baseUrl = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL)
    ? import.meta.env.BASE_URL.replace(/\/$/, '')
    : '';
  const CAT_SFX_URL = `${baseUrl}/sfx/cat.mp3`;
  const DOG_SFX_URL = `${baseUrl}/sfx/dog.mp3`;
  const CLICK_SFX_URL = `${baseUrl}/sfx/click.mp3`;
  const DOOR_SFX_URL = `${baseUrl}/sfx/door.mp3`;

  let catAudio = null;
  let dogAudio = null;
  let clickAudio = null;
  let doorAudio = null;

  // Initializing AudioContext only after explicit user interaction
  function getAudioContext() {
    if (isDisposed) return null;
    if (audioCtx) return audioCtx;
    if (!userGestureOccurred) return null;

    const AudioContextClass = typeof window !== 'undefined'
      ? (window.AudioContext || window.webkitAudioContext)
      : null;
    if (!AudioContextClass) return null;

    try {
      audioCtx = new AudioContextClass();
      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(isMuted ? 0 : 0.4, audioCtx.currentTime);
      masterGain.connect(audioCtx.destination);

      initProceduralAmbience();
    } catch (e) {
      console.warn('[Audio] Could not create AudioContext:', e);
      audioCtx = null;
    }
    return audioCtx;
  }

  function ensureRunning() {
    const actx = getAudioContext();
    if (actx && actx.state === 'suspended') {
      actx.resume().catch(() => {});
    }
    return actx;
  }

  // 1. Procedural Ambience Generator (removed per user request: no background murmur)
  function initProceduralAmbience() {
    // Intentionally empty: 10 & 11 procedural background ambience noise removed
  }

  // User gesture listener: pointerdown or keydown
  const onFirstInteraction = () => {
    userGestureOccurred = true;
    ensureRunning();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onFirstInteraction);
      window.removeEventListener('keydown', onFirstInteraction);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onFirstInteraction, { passive: true });
    window.addEventListener('keydown', onFirstInteraction, { passive: true });
  }

  // Tab visibility management: pause when hidden, resume on return
  const onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      if (audioCtx && audioCtx.state === 'running') {
        audioCtx.suspend().catch(() => {});
      }
      if (catAudio) catAudio.pause();
      if (dogAudio) dogAudio.pause();
      if (clickAudio) clickAudio.pause();
      if (doorAudio) doorAudio.pause();
    } else {
      if (audioCtx && audioCtx.state === 'suspended' && userGestureOccurred) {
        audioCtx.resume().catch(() => {});
      }
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  // Time of Day and Distance Ambience Updater (10 & 11 procedural noise removed)
  ctx.addUpdater?.(() => {
    // No procedural ambience noise
  });

  // Sound Effects
  // 1. Soft Romantic Chime Chord (E major: E5, G#5, B5, E6)
  function playChime() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const freqs = [659.25, 830.61, 987.77, 1318.51];
    const delays = [0.0, 0.10, 0.22, 0.35];

    freqs.forEach((freq, idx) => {
      const startTime = now + delays[idx];
      const osc = actx.createOscillator();
      const noteGain = actx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime);

      noteGain.gain.setValueAtTime(0.0001, startTime);
      noteGain.gain.exponentialRampToValueAtTime(0.28, startTime + 0.04);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 2.2);

      osc.connect(noteGain);
      noteGain.connect(masterGain);

      osc.start(startTime);
      osc.stop(startTime + 2.3);
    });
  }

  function initAudioElements() {
    if (typeof Audio === 'undefined') return;
    try {
      if (!catAudio) {
        catAudio = new Audio(CAT_SFX_URL);
        catAudio.preload = 'auto';
      }
      if (!dogAudio) {
        dogAudio = new Audio(DOG_SFX_URL);
        dogAudio.preload = 'auto';
      }
      if (!clickAudio) {
        clickAudio = new Audio(CLICK_SFX_URL);
        clickAudio.preload = 'auto';
      }
      if (!doorAudio) {
        doorAudio = new Audio(DOOR_SFX_URL);
        doorAudio.preload = 'auto';
      }
    } catch {
      // Ignore
    }
  }

  // 2. Cat Sound (using /public/sfx/cat.mp3 with synth fallback)
  function playPurr() {
    if (isDisposed || isMuted) return;
    if (typeof Audio !== 'undefined') {
      try {
        if (!catAudio) initAudioElements();
        if (catAudio) {
          catAudio.currentTime = 0;
          catAudio.volume = 0.75;
          catAudio.play().catch(() => playPurrSynth());
          return;
        }
      } catch {
        // Fallback to synth
      }
    }
    playPurrSynth();
  }

  function playPurrSynth(duration = 1.8) {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const carrier = actx.createOscillator();
    const modulator = actx.createOscillator();
    const modGain = actx.createGain();
    const purrGain = actx.createGain();
    const filter = actx.createBiquadFilter();

    carrier.type = 'triangle';
    carrier.frequency.setValueAtTime(65, now);

    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(26, now);

    modGain.gain.setValueAtTime(40, now);
    modulator.connect(modGain);
    modGain.connect(carrier.frequency);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);

    purrGain.gain.setValueAtTime(0.001, now);
    purrGain.gain.linearRampToValueAtTime(0.35, now + 0.15);
    purrGain.gain.setValueAtTime(0.35, now + duration - 0.25);
    purrGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    carrier.connect(filter);
    filter.connect(purrGain);
    purrGain.connect(masterGain);

    carrier.start(now);
    modulator.start(now);
    carrier.stop(now + duration + 0.05);
    modulator.stop(now + duration + 0.05);
  }

  // 3. Dog Sound (using /public/sfx/dog.mp3 with synth fallback)
  function playBark() {
    if (isDisposed || isMuted) return;
    if (typeof Audio !== 'undefined') {
      try {
        if (!dogAudio) initAudioElements();
        if (dogAudio) {
          dogAudio.currentTime = 0;
          dogAudio.volume = 0.75;
          dogAudio.play().catch(() => playBarkSynth());
          return;
        }
      } catch {
        // Fallback to synth
      }
    }
    playBarkSynth();
  }

  function playBarkSynth() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const playWoof = (startOffset) => {
      const t = now + startOffset;
      const osc = actx.createOscillator();
      const gain = actx.createGain();
      const filter = actx.createBiquadFilter();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, t);
      osc.frequency.exponentialRampToValueAtTime(130, t + 0.14);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.32, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(masterGain);

      osc.start(t);
      osc.stop(t + 0.2);
    };

    playWoof(0);
    playWoof(0.24);
  }

  // 4. Tuk-Tuk Honk (Classic Indian auto-rickshaw dual-tone horn)
  function playHonk() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const playBeep = (startOffset, len = 0.11) => {
      const t = now + startOffset;
      [420, 470].forEach((freq) => {
        const osc = actx.createOscillator();
        const gain = actx.createGain();
        const filter = actx.createBiquadFilter();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1200, t);
        filter.Q.setValueAtTime(1.8, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.22, t + 0.015);
        gain.gain.setValueAtTime(0.22, t + len - 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + len);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(masterGain);

        osc.start(t);
        osc.stop(t + len + 0.02);
      });
    };

    playBeep(0.0, 0.11);
    playBeep(0.16, 0.13);
  }

  // 5. Cup Clink / Bounce
  function playBounce() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    [1950, 2480].forEach((freq, idx) => {
      const osc = actx.createOscillator();
      const gain = actx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.22 : 0.12, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

      osc.connect(gain);
      gain.connect(masterGain);

      osc.start(now);
      osc.stop(now + 0.2);
    });
  }

  // 6. Lamp Warm Flicker (sound effect removed per user request)
  function playFlicker() {
    // Intentionally silent
  }

  // 7. Counter Gate Latch / Door Sound (using /public/sfx/door.mp3 with synth fallback)
  function playDoor() {
    if (isDisposed || isMuted) return;
    if (typeof Audio !== 'undefined') {
      try {
        if (!doorAudio) initAudioElements();
        if (doorAudio) {
          doorAudio.currentTime = 0;
          doorAudio.volume = 0.75;
          doorAudio.play().catch(() => playDoorSynth());
          return;
        }
      } catch {
        // Fallback to synth
      }
    }
    playDoorSynth();
  }

  function playDoorSynth() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const osc = actx.createOscillator();
    const gain = actx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.06);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.25, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(masterGain);

    osc.start(now);
    osc.stop(now + 0.09);
  }

  const playSwitch = playDoor;

  // 8. Footsteps on Sidewalk while walking (short filtered noise bursts at step cadence)
  function playFootstep() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const duration = 0.045;
    const sampleRate = actx.sampleRate || 44100;
    const bufferSize = Math.floor(sampleRate * duration);
    const noiseBuffer = actx.createBuffer(1, bufferSize, sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.9;
    }

    const noiseSource = actx.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    const filter = actx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(550 + Math.random() * 120, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = actx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noiseSource.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);

    noiseSource.start(now);
    noiseSource.stop(now + duration + 0.01);
  }

  // 9. UI Click Sound (using /public/sfx/click.mp3 with synth fallback)
  function playClick() {
    if (isDisposed || isMuted) return;
    if (typeof Audio !== 'undefined') {
      try {
        if (!clickAudio) initAudioElements();
        if (clickAudio) {
          clickAudio.currentTime = 0;
          clickAudio.volume = 0.65;
          clickAudio.play().catch(() => playClickSynth());
          return;
        }
      } catch {
        // Fallback to synth
      }
    }
    playClickSynth();
  }

  function playClickSynth() {
    if (isMuted) return;
    const actx = ensureRunning();
    if (!actx || !masterGain) return;

    const now = actx.currentTime;
    const osc = actx.createOscillator();
    const gain = actx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1200, now);
    osc.frequency.exponentialRampToValueAtTime(450, now + 0.018);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

    osc.connect(gain);
    gain.connect(masterGain);

    osc.start(now);
    osc.stop(now + 0.022);
  }

  const audioApi = {
    playChime,
    playPurr,
    playCat: playPurr,
    playBark,
    playDog: playBark,
    playHonk,
    playBounce,
    playFlicker,
    playSwitch,
    playDoor,
    playFootstep,
    playClick,
    setTimeOfDay() {},
    toggleMute() {
      isMuted = !isMuted;
      if (masterGain && audioCtx) {
        masterGain.gain.setValueAtTime(isMuted ? 0 : 0.4, audioCtx.currentTime);
      }
      if (isMuted) {
        if (catAudio) catAudio.pause();
        if (dogAudio) dogAudio.pause();
        if (clickAudio) clickAudio.pause();
        if (doorAudio) doorAudio.pause();
      }
      if (ctx.vinyl?.setMuted) {
        ctx.vinyl.setMuted(isMuted);
      }
      if (typeof ctx.updateUiSound === 'function') {
        ctx.updateUiSound();
      }
      return isMuted;
    },
    isMuted: () => isMuted,
    getAudioContext: () => audioCtx
  };

  ctx.audio = audioApi;

  function disposeAudioEl(el) {
    if (!el) return null;
    try {
      el.pause();
      if (typeof el.removeAttribute === 'function') {
        el.removeAttribute('src');
      }
      if (typeof el.load === 'function') {
        el.load();
      }
    } catch {
      // ignore
    }
    return null;
  }

  // Cleanup on unmount
  ctx.addDisposer?.(() => {
    isDisposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onFirstInteraction);
      window.removeEventListener('keydown', onFirstInteraction);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    catAudio = disposeAudioEl(catAudio);
    dogAudio = disposeAudioEl(dogAudio);
    clickAudio = disposeAudioEl(clickAudio);
    doorAudio = disposeAudioEl(doorAudio);
    if (audioCtx) {
      try {
        if (typeof audioCtx.close === 'function') {
          audioCtx.close().catch(() => {});
        }
      } catch (e) {
        console.warn('[Audio] Disposer close error:', e);
      }
      audioCtx = null;
    }
    delete ctx.audio;
  });

  return audioApi;
}
