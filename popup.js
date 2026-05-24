(() => {
  const logo = document.getElementById("logo");
  const toggle = document.getElementById("enabled-toggle");
  const statBlocked = document.getElementById("stat-blocked");
  const statRedacted = document.getElementById("stat-redacted");
  const resetBtn = document.getElementById("reset-btn");

  logo.src = chrome.runtime.getURL("glint_logo.png");

  function applyEnabledState(enabled) {
    document.body.classList.toggle("protection-off", !enabled);
    toggle.checked = enabled;
  }

  function renderStats(stats) {
    statBlocked.textContent = stats.blocked ?? 0;
    statRedacted.textContent = stats.redacted ?? 0;
  }

  // Load saved state
  chrome.storage.local.get(["enabled", "stats"], (data) => {
    const enabled = data.enabled !== false; // default on
    const stats = data.stats ?? { blocked: 0, redacted: 0 };
    applyEnabledState(enabled);
    renderStats(stats);
  });

  toggle.addEventListener("change", () => {
    const enabled = toggle.checked;
    applyEnabledState(enabled);
    chrome.storage.local.set({ enabled });
  });

  resetBtn.addEventListener("click", () => {
    const stats = { blocked: 0, redacted: 0 };
    chrome.storage.local.set({ stats });
    renderStats(stats);
  });
})();
