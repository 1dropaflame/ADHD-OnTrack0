/**
 * FILE: alarm.js
 * PURPOSE: Logic for the countdown timer, audio context management, and user "nudges."
 *
 * KEY DESIGN DECISIONS:
 * 1. Audio Unlocking: Forces a silent play/pause cycle on user interaction to comply with
 *    modern browser autoplay security policies.
 * 2. Zero-Seconds Fix: Hard-sets seconds to '0' on target times to prevent 59-second
 *    drift bugs in duration calculations.
 * 3. Decoupled Sync: Communicates with the main table via window.updateRow and DOM
 *    traversal (lastElementChild) to maintain ID-less stability.
 *
 * CORE LOGIC:
 * - ticker: Calculates the millisecond difference between 'now' and the target focus time.
 * - nudge: Periodic audio chirps to maintain cognitive engagement for ADD users.
 */
let checkInTimeout = null;
let lastNudgeSecond = -1; // Prevents multiple triggers in the same second
let nudgeEscalationAutoStopTimeout = null;
let initialTotalSecs = null;
let display = null;
let nudge = null;
let audio = null;

const ticker = () => {
  // CORRECT ORDERING: diff → totalSecs → initialTotalSecs → elapsedSecs
  const diff = window.target - new Date();
  const totalSecs = Math.ceil(diff / 1000);

  if (initialTotalSecs === null) initialTotalSecs = totalSecs;

  const elapsedSecs = initialTotalSecs - totalSecs;

  // FETCH CONFIGURABLE NUDGE
  const nudgeDropdown = document.getElementById("nudgeInterval");
  const nudgeMinutes = nudgeDropdown ? parseInt(nudgeDropdown.value, 10) : 0;
  const nudgeSeconds = nudgeMinutes * 60;

  if (diff <= 0) {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    audio.loop = true;
    audio.play().catch((e) => {
      console.warn("Alarm blocked by browser:", e && e.message);
      // show stop button anyway so user can manually stop
    });
    if (stopBtn) stopBtn.style.display = "inline";
    if (display) display.textContent = "00:00";
    if (statusEl) statusEl.textContent = "Status: idle";
    return;
  }

  // Nudge logic
  if (
    nudgeSeconds > 0 &&
    elapsedSecs > 0 &&
    elapsedSecs % nudgeSeconds === 0 &&
    elapsedSecs !== lastNudgeSecond
  ) {
    // Remember this second so we don't double‑fire
    lastNudgeSecond = elapsedSecs;

    console.log("[NUDGE] Fired at", new Date().toLocaleTimeString());

    // Play the soft nudge sound (may be blocked by browser autoplay rules)
    nudge.volume = 0.2;
    nudge.play().catch((e) => console.warn("Nudge blocked:", e && e.message));

    // Show the Flow Momentum check‑in UI
    const prompt = document.getElementById("check-in-prompt");
    if (prompt) {
      prompt.style.display = "block";
    } else {
      console.warn("[NUDGE] check-in-prompt element not found");
    }

    // First 60s timer: if user ignores the nudge, escalate to panic
    console.log("[TIMER 1] Starting 60s wait for panic…");
    if (!checkInTimeout) {
      checkInTimeout = setTimeout(() => {
        console.log(
          "[TIMER 1] Fired → Starting panic alarm at",
          new Date().toLocaleTimeString(),
        );

        // Start panic alarm (looping chime)
        if (typeof nudgeEscalationSiren_start === "function") {
          console.log("PANIC: calling nudgeEscalationSiren_start()");
          nudgeEscalationSiren_start();
        } else {
          console.warn("nudgeEscalationSiren_start is not defined");
        }
        if (stopBtn) {
          stopBtn.style.display = "inline";
        }

        // Second 60s timer: if user ignores panic, auto‑STOP
        console.log("[TIMER 2] Starting 60s panic window…");

        // Clear any previous panic timeout before setting a new one
        if (nudgeEscalationAutoStopTimeout) {
          clearTimeout(nudgeEscalationAutoStopTimeout);
          nudgeEscalationAutoStopTimeout = null;
        }

        nudgeEscalationAutoStopTimeout = setTimeout(() => {
          console.log(
            "[TIMER 2] Fired → Auto‑STOP at",
            new Date().toLocaleTimeString(),
          );

          // Kill the chime
          if (typeof nudgeEscalationSiren_stop === "function") {
            nudgeEscalationSiren_stop();
          }

          // Programmatic STOP: try stable ID first, then attribute selector
          const stopRadio =
            document.getElementById("stop") ||
            document.querySelector('input[name="category"][value="stop"]');

          if (stopRadio) {
            console.log("[STOP] Programmatic STOP triggered");
            stopRadio.checked = true;
            if (typeof handleRadioChange === "function") {
              handleRadioChange(stopRadio);
            } else if (typeof handleAutoStop === "function") {
              handleAutoStop();
            } else {
              console.warn("[STOP] No handler available to process STOP");
            }

            // hide and cleanup UI/timers/audio
            cleanupNudgeUI();

            // document.getElementById("check-in-prompt").style.display = "none";
          } else {
            console.warn("[STOP] ERROR: STOP radio not found");
          }

          // Apply distraction penalty if that counter exists
          if (typeof distractionPenaltyCount !== "undefined") {
            distractionPenaltyCount++;
            if (typeof updateRunningTotals === "function")
              updateRunningTotals();
            console.log("[PENALTY] distractionPenaltyCount incremented");
          } else {
            console.warn("[PENALTY] distractionPenaltyCount is undefined");
          }
        }, 60000); // second 1‑minute timer (panic window)
      }, 60000); // first 1‑minute timer (post‑nudge)
    }
  }

  if (display) {
    display.textContent = `${Math.floor(totalSecs / 60)}:${String(
      totalSecs % 60,
    ).padStart(2, "0")}`;
  }
  // Update status line with remaining time if an activity is pending/active
  try {
    const lastRow = document.getElementById("tableBody")?.lastElementChild;
    const activity = lastRow
      ? lastRow.querySelector('[data-field="activity"] span')?.textContent ||
        window.pendingActivity
      : window.pendingActivity || null;
    if (statusEl) {
      if (activity) statusEl.textContent = `Status: ${activity}`;
      else statusEl.textContent = `Status: idle`;
    }
  } catch (e) {
    // ignore DOM read errors
  }
};

function cleanupNudgeUI() {
  const promptEl = document.getElementById("check-in-prompt");
  if (promptEl) promptEl.style.display = "none";

  const stopBtnEl = document.getElementById("stopBtn");
  if (stopBtnEl) stopBtnEl.style.display = "none";

  if (checkInTimeout) {
    clearTimeout(checkInTimeout);
    checkInTimeout = null;
  }
  const alarmEl = document.getElementById("activity-duration-alarm");
  if (alarmEl && !alarmEl.paused) {
    alarmEl.pause();
    alarmEl.currentTime = 0;
  }
  if (typeof nudgeEscalationSiren_stop === "function")
    nudgeEscalationSiren_stop();
}

window.setAlarmFromPreset = function (minutes) {
  if (!minutes || minutes === "0") return;
  const alarmInput = document.getElementById("alarmTime");
  const now = new Date();
  const future = new Date(now.getTime() + parseInt(minutes) * 60000);

  // Format for the <input type="time"> (HH:MM)
  alarmInput.value = `${String(future.getHours()).padStart(2, "0")}:${String(
    future.getMinutes(),
  ).padStart(2, "0")}`;

  console.log("Preset time set to:", alarmInput.value);
};

let countdownInterval = null;
let currentTargetDate = null;
let statusEl = null;
// Prefer a DOM audio element for the nudge if present (safer for unlock/playback).
// Falls back to a new Audio instance if not present.
document.addEventListener("DOMContentLoaded", () => {
  audio = document.getElementById("activity-duration-alarm");
  const setBtn = document.getElementById("setUnlockBtn");
  const stopBtn = document.getElementById("stopBtn");
  const alarmInput = document.getElementById("alarmTime");
  statusEl = document.getElementById("statusLine");

  nudge = document.getElementById("ask-focusing-nudge");
  display = document.getElementById("countdown-timer");

  window.nudgeAudio = nudge;
  // Use addEventListener so other modules (beat-add-0.js) can also attach handlers safely.
  if (setBtn) {
    setBtn.addEventListener("click", () => {
      lastNudgeSecond = -1;
      [audio, nudge].forEach((track) => {
        track
          .play()
          .then(() => {
            track.pause();
            track.currentTime = 0;
          })
          .catch((e) => console.warn("Audio unlock failed for:", track.src));
      });

      // NEW: alarmTime is minutes, not HH:MM
      const minutes = parseInt(alarmInput.value, 10);

      if (isNaN(minutes) || minutes <= 0) {
        alert("Please enter a valid number of minutes.");
        return;
      }

      // Compute target as now + minutes
      window.target = new Date(Date.now() + minutes * 60000);

      // Show the countdown UI so the timer is visible
      const countdownContainer = document.getElementById("countdown-container");
      if (countdownContainer) countdownContainer.style.display = "block";

      // SYNC FIX: Immediately update table
      const tableBody = document.getElementById("tableBody");
      if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
      }
      // Run immediately and then every second
      ticker();
      countdownInterval = setInterval(ticker, 1000);
    });
  } // end if (setBtn)

  if (stopBtn) {
    stopBtn.addEventListener("click", () => {
      // Stop alarm only (safe)
      activityDurationAlarm_stop();

      // Programmatic STOP (creates STOP row + GAP row)
      const programmaticStop =
        document.getElementById("stop") ||
        document.querySelector('input[name="category"][value="stop"]');

      if (programmaticStop) {
        programmaticStop.checked = true;
        if (typeof handleRadioChange === "function") {
          handleRadioChange(programmaticStop);
        } else if (typeof handleAutoStop === "function") {
          handleAutoStop();
        }
      }
    });
  }
});
/* alarm.js */
window.activityDurationAlarm_stop = function () {
  const audio = document.getElementById("activity-duration-alarm");
  if (audio) {
    audio.loop = false;
    audio.pause();
    audio.currentTime = 0;
  }
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  if (nudgeEscalationAutoStopTimeout) {
    clearTimeout(nudgeEscalationAutoStopTimeout);
    nudgeEscalationAutoStopTimeout = null;
  }
  document.getElementById("stopBtn").style.display = "none";
  const countdownContainer = document.getElementById("countdown-container");
  if (countdownContainer) countdownContainer.style.display = "none";
  if (typeof window.stopPanicTimer === "function") {
    window.stopPanicTimer();
  }
  if (nudgeEscalationAutoStopTimeout) {
    clearTimeout(nudgeEscalationAutoStopTimeout);
    nudgeEscalationAutoStopTimeout = null;
  }
};
function scheduleNudge(intervalMinutes, activityLimit) {
  if (intervalMinutes < activityLimit) {
    let nudgeInterval = setInterval(() => {
      if (typeof currentTime !== "undefined" && currentTime >= activityLimit) {
        clearInterval(nudgeInterval);
        return;
      }
      if (typeof playNudgeSound === "function") {
        playNudgeSound();
      } else {
        console.warn("playNudgeSound is not defined");
      }
    }, intervalMinutes * 60000);
  }
}
window.stopPanicTimer = function () {
  cleanupNudgeUI();
};

window.snoozeNudge = function () {
  window.stopPanicTimer();
  // Hide prompt and wait 5 minutes before allowing another nudge
  const prompt = document.getElementById("check-in-prompt");
  if (prompt) prompt.style.display = "none";

  // Prevent immediate re-trigger
  lastNudgeSecond = Infinity;

  // We "trick" the lastNudgeSecond to prevent immediate re-triggering
  // and manually trigger a check-in 5 minutes from now.
  setTimeout(() => {
    // Re-trigger the nudge and UI after the 5m snooze
    lastNudgeSecond = -1;
    const nudgeDropdown = document.getElementById("nudgeInterval");
    if (nudgeDropdown && parseInt(nudgeDropdown.value, 10) > 0) {
      const prompt = document.getElementById("check-in-prompt");
      if (prompt) prompt.style.display = "block";
      // Re-run the panic timer logic here if desired
    }
  }, 300000);
};

function confirmFlow() {
  // Cancel the 1-minute panic timer only
  if (checkInTimeout) {
    clearTimeout(checkInTimeout);
    checkInTimeout = null;
  }

  // Prevent immediate re-nudge
  lastNudgeSecond =
    initialTotalSecs - Math.ceil((window.target - new Date()) / 1000);

  // Hide the prompt
  const prompt = document.getElementById("check-in-prompt");
  if (prompt) prompt.style.display = "none";
}

document.querySelectorAll(".presetBtn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const minutes = parseInt(btn.dataset.min, 10);

    // Set alarm time
    const alarmInput = document.getElementById("alarmTime");
    if (alarmInput) alarmInput.value = minutes;

    // Auto-set nudge to 1/5 of preset
    const nudgeSelect = document.getElementById("nudgeInterval");
    const autoNudge = Math.max(1, Math.floor(minutes / 5));

    if (
      nudgeSelect &&
      [...nudgeSelect.options].some((o) => o.value == autoNudge)
    ) {
      nudgeSelect.value = autoNudge;
    }
  });
});
document.addEventListener("DOMContentLoaded", () => {
  const extendBtn = document.getElementById("extendBtn");
  const extendModal = document.getElementById("extend-modal");
  const extendCancel = document.getElementById("extend-cancel");
  const extendCustom = document.getElementById("extend-custom");
  const extendConfirm = document.getElementById("extend-confirm");

  // Open modal
  if (extendBtn && extendModal) {
    extendBtn.addEventListener("click", () => {
      extendCustom.value = ""; // clear previous input
      extendModal.showModal();
    });
  }

  // Close modal
  if (extendCancel && extendModal) {
    extendCancel.addEventListener("click", () => {
      extendModal.close();
    });
  }

  // Preset buttons fill the custom field
  document.querySelectorAll(".extend-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      const min = parseInt(btn.dataset.min, 10);
      extendCustom.value = min;
    });
  });

  function applyExtension(minutes) {
    if (!window.target || !(window.target instanceof Date)) return;

    // Add minutes to the existing target
    window.target = new Date(window.target.getTime() + minutes * 60000);
    localStorage.setItem("beatadd_target", window.target.toISOString());

    // Reset nudge cycle so the next nudge is correctly spaced
    lastNudgeSecond = -1;
  }

  if (extendConfirm) {
    extendConfirm.addEventListener("click", () => {
      const extendCustom = document.getElementById("extend-custom");
      const minutes = parseInt(extendCustom.value, 10);

      if (!minutes || minutes <= 0) {
        alert("Enter a valid number of minutes.");
        return;
      }

      applyExtension(minutes);

      // Close modal
      const extendModal = document.getElementById("extend-modal");
      if (extendModal) extendModal.close();
    });
  }
});
