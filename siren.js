/**
 * FILE: siren.js
 * PURPOSE: Panic/siren audio handling and safe stop logic.
 *
 * NOTES:
 * - Defensive: guards against missing AudioContext, missing DOM nodes, and
 *   repeated stop calls that could throw on disconnected AudioNodes.
 * - Exposes: nudgeEscalationSiren_start(), nudgeEscalationSiren_stop()
 */

let nudgeEscalationOscillator = null;
let nudgeEscalationGain = null;
let nudgeEscalationAudioCtx = null;
let nudgeEscalationPlaying = false;

/**
 * Initialize AudioContext and nodes lazily.
 */
function ensureNudgeEscalationAudio() {
  if (nudgeEscalationAudioCtx) return true;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      console.warn("Web Audio API not supported in this browser.");
      return false;
    }
    nudgeEscalationAudioCtx = new AudioCtx();
    if (nudgeEscalationAudioCtx.state === "suspended")
      nudgeEscalationAudioCtx
        .resume()
        .then(() => console.log("PANIC: nudgeEscalationAudioCtx resumed"))
        .catch((e) => console.warn("PANIC: resume failed", e && e.message));
    nudgeEscalationGain = nudgeEscalationAudioCtx.createGain();
    nudgeEscalationGain.gain.value = 0.0;
    nudgeEscalationGain.connect(nudgeEscalationAudioCtx.destination);
    return true;
  } catch (e) {
    console.warn("Failed to initialize AudioContext:", e && e.message);
    nudgeEscalationAudioCtx = null;
    nudgeEscalationGain = null;
    return false;
  }
}

/**
 * Start a looping siren/chime. Safe to call multiple times; will no-op if already playing.
 */
window.nudgeEscalationSiren_start = function () {
  console.log("NUDGE: IN nudgeEscalationSiren_start()");
  if (nudgeEscalationPlaying) return;
  if (!ensureNudgeEscalationAudio()) return;

  try {
    nudgeEscalationOscillator = nudgeEscalationAudioCtx.createOscillator();
    nudgeEscalationOscillator.type = "sine";

    // Simple siren effect via periodic frequency modulation
    const lfo = nudgeEscalationAudioCtx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.5; // slow sweep

    const lfoGain = nudgeEscalationAudioCtx.createGain();
    lfoGain.gain.value = 400; // sweep range

    lfo.connect(lfoGain);
    lfoGain.connect(nudgeEscalationOscillator.frequency);

    nudgeEscalationOscillator.connect(nudgeEscalationGain);
    nudgeEscalationGain.gain.setValueAtTime(
      0.001,
      nudgeEscalationAudioCtx.currentTime,
    );
    nudgeEscalationGain.gain.linearRampToValueAtTime(
      0.6,
      nudgeEscalationAudioCtx.currentTime + 0.2,
    );

    lfo.start();
    nudgeEscalationOscillator.start();
    console.log("PANIC: WebAudio siren started", {
      state: nudgeEscalationAudioCtx && nudgeEscalationAudioCtx.state,
    });
    nudgeEscalationPlaying = true;

    // Store references for safe stop
    nudgeEscalationOscillator._lfo = lfo;
    nudgeEscalationOscillator._lfoGain = lfoGain;
  } catch (e) {
    console.warn("Failed to start panic oscillator:", e && e.message);
    // Clean up partially created nodes
    try {
      if (nudgeEscalationOscillator) {
        nudgeEscalationOscillator.disconnect();
        nudgeEscalationOscillator = null;
      }
    } catch (err) {}
    try {
      if (nudgeEscalationGain) {
        nudgeEscalationGain.disconnect();
      }
    } catch (err) {}
    nudgeEscalationPlaying = false;
  }
};

/**
 * Stop the siren/chime safely. Idempotent and tolerant of partially-initialized state.
 */
window.nudgeEscalationSiren_stop = function () {
  console.log("PANIC: WebAudio siren stopped");
  if (
    !nudgeEscalationPlaying &&
    !nudgeEscalationOscillator &&
    !nudgeEscalationGain
  )
    return;

  try {
    if (nudgeEscalationGain && nudgeEscalationAudioCtx) {
      // Smoothly ramp down volume to avoid clicks
      nudgeEscalationGain.gain.cancelScheduledValues(
        nudgeEscalationAudioCtx.currentTime,
      );
      nudgeEscalationGain.gain.setValueAtTime(
        nudgeEscalationGain.gain.value,
        nudgeEscalationAudioCtx.currentTime,
      );
      nudgeEscalationGain.gain.linearRampToValueAtTime(
        0.0,
        nudgeEscalationAudioCtx.currentTime + 0.15,
      );
    }
  } catch (e) {
    console.warn("Error ramping down panic gain:", e && e.message);
  }

  // Stop oscillator and LFO with try/catch to avoid "already stopped" exceptions
  try {
    if (nudgeEscalationOscillator) {
      if (nudgeEscalationOscillator._lfo) {
        try {
          nudgeEscalationOscillator._lfo.stop();
        } catch (e) {}
        try {
          nudgeEscalationOscillator._lfo.disconnect();
        } catch (e) {}
      }
      try {
        nudgeEscalationOscillator.stop();
      } catch (e) {}
      try {
        nudgeEscalationOscillator.disconnect();
      } catch (e) {}
      nudgeEscalationOscillator = null;
    }
  } catch (e) {
    console.warn("Error stopping panic oscillator:", e && e.message);
    nudgeEscalationOscillator = null;
  }

  // Disconnect gain node
  try {
    if (nudgeEscalationGain) {
      nudgeEscalationGain.disconnect();
      nudgeEscalationGain = null;
    }
  } catch (e) {
    nudgeEscalationGain = null;
  }

  // Optionally close the audio context if desired (commented out to avoid re-creation cost)
  // try { if (nudgeEscalationAudioCtx) { nudgeEscalationAudioCtx.close(); nudgeEscalationAudioCtx = null; } } catch (e) {}

  nudgeEscalationPlaying = false;
};

/**
 * Fallback: if the page uses a simple <audio id="sirenAudio"> element instead of WebAudio,
 * provide a safe helper to stop it.
 */
window.stopSirenAudioElement = function () {
  try {
    const el = document.getElementById("sirenAudio");
    if (el && typeof el.pause === "function") {
      el.pause();
      el.currentTime = 0;
    }
  } catch (e) {
    console.warn("Error stopping siren audio element:", e && e.message);
  }
};
