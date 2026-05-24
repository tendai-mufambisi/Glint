(() => {
  "use strict";

  const MAX_SAMPLE_MATCHES = 8;
  const MAX_TEXT_LENGTH = 50000;
  const DETECTION_DEBOUNCE_MS = 300;

  /** Labeled secrets: "keyword … value" so group 2 is the sensitive fragment. */
  const VALUE_DETECTORS = [
    {
      key: "password_value",
      label: "Password value",
      regex: /(\b(?:password|passwd|passwrd)\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "passphrase_value",
      label: "Passphrase value",
      regex: /(\bpassphrase\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "api_key_value",
      label: "API key value",
      regex: /(\bapi\s*key\s*(?:[:=]|is)\s*)([a-zA-Z0-9\-_.]{4,})/gi
    },
    {
      key: "secret_value",
      label: "Secret value",
      regex: /(\bsecret\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "access_token_value",
      label: "Access token",
      regex: /(\baccess\s*token\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "refresh_token_value",
      label: "Refresh token",
      regex: /(\brefresh\s*token\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "id_token_value",
      label: "ID token",
      regex: /(\bid\s*token\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "client_secret_value",
      label: "Client secret",
      regex: /(\bclient\s*secret\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "auth_token_value",
      label: "Auth token",
      regex: /(\bauth\s*token\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "bearer_prefix_only",
      label: "Bearer token",
      regex: /(\bbearer\s+)([^\s,;\n]+)/gi
    },
    {
      key: "authorization_header_value",
      label: "Authorization header",
      regex: /(\bauthorization\s*:\s*)([^\n,;]{1,500})/gi
    },
    {
      key: "aws_secret_access_key_value",
      label: "AWS secret access key",
      regex: /(\baws_secret_access_key\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "aws_access_key_id_value",
      label: "AWS access key ID value",
      regex: /(\baws_access_key_id\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "private_key_inline_value",
      label: "Private key snippet",
      regex: /(\bprivate\s*key\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "database_password_value",
      label: "Database password",
      regex: /(\bdatabase\s+password\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "database_url_value",
      label: "Database URL",
      regex: /(\bdatabase_url\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    },
    {
      key: "connection_string_value",
      label: "Connection string",
      regex: /(\bconnection\s*string\s*(?:[:=]|is)\s*)([^\s,;\n]+)/gi
    }
  ];

  /**
   * Distinctive credential shapes (whole match is sensitive). Order matters for replace:
   * larger / structural patterns first (PEM, URLs), then high-entropy tokens.
   */
  const WHOLE_MATCH_DETECTORS = [
    {
      key: "pem_private_key",
      label: "Private key block (PEM)",
      regex:
        /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]{0,100000}?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/gm
    },
    {
      key: "url_with_credentials",
      label: "URL with username/password",
      regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s"'`,)>\]]+/gi
    },
    {
      key: "jwt",
      label: "JWT (JSON Web Token)",
      regex: /\bey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g
    },
    {
      key: "aws_access_key_id",
      label: "AWS access key id",
      regex: /\b(?:A3T[A-Z0-9]|AKIA|ASIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA)[A-Z0-9]{16}\b/g
    },
    {
      key: "gcp_api_key",
      label: "Google API key",
      regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g
    },
    {
      key: "github_classic_pat",
      label: "GitHub token",
      regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{36,100}(?=\s|$|[,;:\n])/g
    },
    {
      key: "github_fine_grained_pat",
      label: "GitHub fine-grained PAT",
      regex: /\bgithub_pat_[A-Za-z0-9_]{20,80}(?=\s|$|[,;:\n])/g
    },
    {
      key: "gitlab_pat",
      label: "GitLab personal access token",
      regex: /\bglpat-[A-Za-z0-9_-]{20,80}(?=\s|$|[,;:\n])/g
    },
    {
      key: "slack_token",
      label: "Slack token",
      regex: /\bxox[bapros]-[0-9A-Za-z-]{20,100}(?=\s|$|[,;:\n])/gi
    },
    {
      key: "stripe_secret_key",
      label: "Stripe secret key",
      regex: /\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{24,}\b/g
    },
    {
      key: "anthropic_key",
      label: "Anthropic API key",
      regex: /\bsk-ant-[A-Za-z0-9_-]{20,80}(?=\s|$|[,;:\n])/g
    },
    {
      key: "openai_style_key",
      label: "OpenAI-style API key",
      regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,80}(?=\s|$|[,;:\n])/g
    },
    {
      key: "huggingface_token",
      label: "Hugging Face token",
      regex: /\bhf_[A-Za-z0-9]{30,80}(?=\s|$|[,;:\n])/g
    },
    {
      key: "npm_token",
      label: "npm token",
      regex: /\bnpm_[A-Za-z0-9]{36}\b/g
    },
    {
      key: "sendgrid_api_key",
      label: "SendGrid API key",
      regex: /\bSG\.[A-Za-z0-9_-]{20,40}\.[A-Za-z0-9_-]{20,60}(?=\s|$|[,;:\n])/g
    },
    {
      key: "telegram_bot_token",
      label: "Telegram bot token",
      regex: /\b\d{8,10}:[A-Za-z0-9_-]{30,40}\b/g
    },
    {
      key: "databricks_pat",
      label: "Databricks token",
      regex: /\bdapi[a-f0-9]{32}\b/g
    },
    {
      key: "ssn_us_format",
      label: "Possible SSN (US format)",
      regex: /\b(?!(?:0\d\d|666|9\d\d))\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g
    },
    {
      key: "email",
      label: "Email address",
      regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,6}/gi
    },
    { key: "card_like_number", label: "Long number sequence", regex: /\b\d{13,19}(?:[\s-]?\d{1,4})*\b/g }
  ];

  // Values that are obviously non-sensitive (tutorials, templates, error messages)
  const VALUE_DENYLIST = new Set([
    "unknown", "none", "null", "undefined",
    "xxx", "***", "****", "*****",
    "redacted", "[redacted]", "<redacted>",
    "example", "test", "placeholder", "changeme",
    "n/a", "na", "true", "false",
    "your_password", "<password>", "<secret>", "<token>", "<api_key>",
    "fill_in", "insert_here", "todo"
  ]);

  // Luhn algorithm — validates credit/debit card numbers
  function luhnCheck(value) {
    const digits = value.replace(/[\s-]/g, "");
    if (!/^\d+$/.test(digits)) return false;
    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = parseInt(digits[i], 10);
      if (shouldDouble) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
      shouldDouble = !shouldDouble;
    }
    return sum % 10 === 0;
  }

  let activeField = null;
  let modalEl = null;
  let modalVisible = false;
  let currentFindings = [];
  let skipNextIntercept = false;
  let glintEnabled = true;

  // Read enabled flag; default to on
  chrome.storage.local.get(["enabled"], (data) => {
    glintEnabled = data.enabled !== false;
  });

  function bumpStat(key) {
    chrome.storage.local.get(["stats"], (data) => {
      const stats = data.stats ?? { blocked: 0, redacted: 0 };
      stats[key] = (stats[key] ?? 0) + 1;
      chrome.storage.local.set({ stats });
    });
  }

  // Shield icon management
  let shieldEl = null;
  let shieldVisible = false;
  let shieldHideTimeoutId = null;
  const SHIELD_HIDE_DELAY_MS = 3000; // Hide shield after 3 seconds of inactivity
  let lastDetectedHasSensitiveData = false;

  /**
   * Optimized single-pass redaction engine with overlap resolution.
   * Prevents pattern conflicts, reduces processing from 40+ passes to 1.
   */
  class RedactionEngine {
    constructor() {
      this.prioritizedPatterns = this.buildPrioritizedPatterns();
      this.placeholderMap = {
        password_value: "[REDACTED_PASSWORD]",
        passphrase_value: "[REDACTED_PASSPHRASE]",
        api_key_value: "[REDACTED_API_KEY]",
        secret_value: "[REDACTED_SECRET]",
        access_token_value: "[REDACTED_ACCESS_TOKEN]",
        refresh_token_value: "[REDACTED_REFRESH_TOKEN]",
        id_token_value: "[REDACTED_ID_TOKEN]",
        client_secret_value: "[REDACTED_CLIENT_SECRET]",
        auth_token_value: "[REDACTED_AUTH_TOKEN]",
        bearer_prefix_only: "[REDACTED_BEARER]",
        authorization_header_value: "[REDACTED_AUTHORIZATION]",
        aws_secret_access_key_value: "[REDACTED_AWS_SECRET]",
        aws_access_key_id_value: "[REDACTED_AWS_KEY_ID]",
        private_key_inline_value: "[REDACTED_PRIVATE_KEY]",
        database_password_value: "[REDACTED_DATABASE_PASSWORD]",
        database_url_value: "[REDACTED_DATABASE_URL]",
        connection_string_value: "[REDACTED_CONNECTION_STRING]",
        pem_private_key: "[REDACTED_PRIVATE_KEY_BLOCK]",
        url_with_credentials: "[REDACTED_URL]",
        jwt: "[REDACTED_JWT]",
        aws_access_key_id: "[REDACTED_AWS_ACCESS_KEY_ID]",
        gcp_api_key: "[REDACTED_GCP_KEY]",
        github_classic_pat: "[REDACTED_GITHUB_TOKEN]",
        github_fine_grained_pat: "[REDACTED_GITHUB_TOKEN]",
        gitlab_pat: "[REDACTED_GITLAB_TOKEN]",
        slack_token: "[REDACTED_SLACK_TOKEN]",
        stripe_secret_key: "[REDACTED_STRIPE_KEY]",
        anthropic_key: "[REDACTED_ANTHROPIC_KEY]",
        openai_style_key: "[REDACTED_OPENAI_KEY]",
        huggingface_token: "[REDACTED_HF_TOKEN]",
        npm_token: "[REDACTED_NPM_TOKEN]",
        sendgrid_api_key: "[REDACTED_SENDGRID_KEY]",
        telegram_bot_token: "[REDACTED_TELEGRAM_BOT_TOKEN]",
        databricks_pat: "[REDACTED_DATABRICKS_TOKEN]",
        ssn_us_format: "[REDACTED_TAX_ID]",
        email: "[REDACTED_EMAIL]",
        card_like_number: "[REDACTED_NUMBER]"
      };
    }

    ensureGlobalRegex(regex) {
      if (regex.global) return regex;
      const flags = `${regex.flags}g`;
      return new RegExp(regex.source, flags);
    }

    buildPrioritizedPatterns() {
      // Combine all patterns and prioritize by structural importance
      // Priority 1: Large structural patterns first (PEM blocks, URLs)
      const structuralPatterns = WHOLE_MATCH_DETECTORS.filter(
        (p) => p.key.includes("pem") || p.key.includes("url")
      );

      // Priority 2: High-entropy tokens (JWT, API keys, etc.)
      const tokenPatterns = WHOLE_MATCH_DETECTORS.filter(
        (p) => !p.key.includes("pem") && !p.key.includes("url")
      );

      // Priority 3: Value patterns (keyword + value)
      const valuePatterns = VALUE_DETECTORS;

      return [...structuralPatterns, ...tokenPatterns, ...valuePatterns].map((pattern) => ({
        ...pattern,
        regex: this.ensureGlobalRegex(pattern.regex)
      }));
    }

    detectAndRedact(text) {
      if (!text) {
        return { redactedText: text, findings: [], count: 0 };
      }

      // Performance: Limit text size to prevent freezing on massive pastes
      const textToProcess = text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text;

      // Step 1: Find all matches with their positions
      const matches = [];
      const MAX_MATCHES = 200; // Hard limit to prevent memory issues
      
      for (const pattern of this.prioritizedPatterns) {
        if (matches.length >= MAX_MATCHES) break; // Stop if we've found enough
        
        pattern.regex.lastIndex = 0;
        let match;
        while ((match = pattern.regex.exec(textToProcess)) !== null) {
          if (matches.length >= MAX_MATCHES) break;
          
          // For VALUE_DETECTORS, group 2 is the sensitive fragment
          const isValueDetector = VALUE_DETECTORS.some((p) => p.key === pattern.key);
          const sensitiveValue = isValueDetector ? match[2] : match[0];
          const fullMatch = match[0];

          // Skip obviously non-sensitive values and very short ones
          if (isValueDetector && (sensitiveValue.length < 4 || VALUE_DENYLIST.has(sensitiveValue.toLowerCase()))) continue;

          // Card numbers must pass Luhn validation to avoid flagging order IDs, timestamps, etc.
          if (pattern.key === "card_like_number" && !luhnCheck(fullMatch)) continue;

          matches.push({
            start: match.index,
            end: match.index + fullMatch.length,
            text: sensitiveValue,
            fullMatch: fullMatch,
            type: pattern.key,
            label: pattern.label,
            isValueDetector: isValueDetector,
            matchGroups: { prefix: isValueDetector ? match[1] : null, value: sensitiveValue }
          });
        }
      }

      // Step 2: Resolve overlaps - longest match wins
      const resolved = this.resolveOverlaps(matches);

      // Step 3: Build findings for modal display
      const findings = resolved.map((match) => ({
        key: match.type,
        label: match.label,
        match: match.text
      }));

      // Step 4: Build redacted text in single pass, then re-append anything past the cap
      const redactedText = this.performRedaction(textToProcess, resolved) + text.slice(textToProcess.length);

      return {
        redactedText,
        findings,
        count: resolved.length,
        details: resolved
      };
    }

    resolveOverlaps(matches) {
      if (matches.length === 0) return [];

      // Sort by match length (longest first) for resolution, then by position
      const sorted = matches.sort((a, b) => {
        const lenDiff = b.end - b.start - (a.end - a.start);
        if (lenDiff !== 0) return lenDiff;
        return a.start - b.start;
      });

      const resolved = [];
      const usedRanges = []; // Track [start, end] pairs instead of individual positions

      for (const match of sorted) {
        let overlaps = false;
        
        // Check only against already-resolved ranges (much faster)
        for (const range of usedRanges) {
          // Check if ranges overlap
          if (!(match.end <= range.start || match.start >= range.end)) {
            overlaps = true;
            break;
          }
        }
        
        if (!overlaps) {
          usedRanges.push({ start: match.start, end: match.end });
          resolved.push(match);
        }
      }

      // Re-sort by position for redaction
      return resolved.sort((a, b) => a.start - b.start);
    }

    performRedaction(text, resolvedMatches) {
      let result = "";
      let lastIndex = 0;

      for (const match of resolvedMatches) {
        result += text.slice(lastIndex, match.start);
        const placeholder = this.getPlaceholder(match);
        result += placeholder;
        lastIndex = match.end;
      }
      result += text.slice(lastIndex);

      return result;
    }

    getPlaceholder(match) {
      const { type, isValueDetector, matchGroups } = match;
      const baseplaceholder = this.placeholderMap[type] || "[REDACTED]";

      // For VALUE_DETECTORS, preserve the prefix (keyword part)
      if (isValueDetector && matchGroups.prefix) {
        return `${matchGroups.prefix}${baseplaceholder}`;
      }

      return baseplaceholder;
    }
  }

  const redactionEngine = new RedactionEngine();

  /**
   * @type {null | {
   *   type: 'click',
   *   control: HTMLElement,
   *   composerField: HTMLElement | null
   * } | {
   *   type: 'submit',
   *   form: HTMLFormElement,
   *   composerField: HTMLElement | null
   * } | {
   *   type: 'enter',
   *   field: HTMLElement,
   *   composerField: HTMLElement | null
   * }}
   */
  let pendingSendReplay = null;

  /**
   * Returns true when the node supports text entry.
   * @param {EventTarget | null} node
   * @returns {boolean}
   */
  /**
   * @param {HTMLElement} el
   */
  function isContentEditableField(el) {
    const c = el.getAttribute("contenteditable");
    return c === "true" || c === "plaintext-only";
  }

  function isEditableNode(node) {
    if (!(node instanceof HTMLElement)) return false;
    if (node instanceof HTMLTextAreaElement) return true;
    if (node instanceof HTMLInputElement && node.type === "text" && !node.disabled) return true;
    return isContentEditableField(node);
  }

  /**
   * Reads text value from supported editable fields.
   * @param {HTMLElement | null} field
   * @returns {string}
   */
  function getFieldText(field) {
    if (!field) return "";
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
      return field.value || "";
    }
    if (isContentEditableField(field)) {
      return field.textContent || "";
    }
    return "";
  }

  /**
   * Extracts matched sensitive fragments with labels.
   * Now uses optimized single-pass engine for consistency.
   * @param {string} text
   * @returns {Array<{ key: string, label: string, match: string }>}
   */
  function detectSensitiveMatches(text) {
    if (!text) return [];

    const result = redactionEngine.detectAndRedact(text);
    // Limit sample findings like before
    return result.findings.slice(0, MAX_SAMPLE_MATCHES * 2);
  }

  /**
   * Debounced version of detection for paste/input events.
   * Prevents excessive processing on rapid events.
   */
  let detectionTimeoutId = null;
  function detectSensitiveMatchesDebounced(text, callback) {
    clearTimeout(detectionTimeoutId);
    detectionTimeoutId = setTimeout(() => {
      const findings = detectSensitiveMatches(text);
      callback(findings);
    }, DETECTION_DEBOUNCE_MS);
  }

  function escapeHtml(raw) {
    return raw
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function truncateText(value, max = 36) {
    if (value.length <= max) return value;
    return `${value.slice(0, max - 3)}...`;
  }

  function ensureShield() {
    if (shieldEl) return shieldEl;

    const shield = document.createElement("div");
    shield.className = "glint-shield safe";
    shield.innerHTML = `
      <div class="glint-shield-icon" style="background-image: url('${chrome.runtime.getURL(
        'shield_icon.png'
      )}');"></div>
    `;

    document.body.appendChild(shield);
    shieldEl = shield;
    return shieldEl;
  }


  function showShield() {
    const shield = ensureShield();
    if (!shieldVisible) {
      shield.classList.add("active");
      shieldVisible = true;
    }

    // Clear any pending hide timeout
    if (shieldHideTimeoutId !== null) {
      clearTimeout(shieldHideTimeoutId);
      shieldHideTimeoutId = null;
    }
  }

  function hideShield() {
    if (!shieldEl) return;
    shieldEl.classList.remove("active");
    shieldVisible = false;
    shieldHideTimeoutId = null;
  }

  function scheduleHideShield() {
    // Clear any existing timeout
    if (shieldHideTimeoutId !== null) {
      clearTimeout(shieldHideTimeoutId);
    }
    // Schedule hide after delay
    shieldHideTimeoutId = setTimeout(() => {
      hideShield();
      shieldHideTimeoutId = null;
    }, SHIELD_HIDE_DELAY_MS);
  }

  function updateShieldStatus(hasSensitiveData) {
    const shield = ensureShield();
    lastDetectedHasSensitiveData = hasSensitiveData;

    if (hasSensitiveData) {
      // Show shield only when danger detected
      shield.classList.remove("safe");
      shield.classList.add("danger");
      showShield();
    } else {
      // Hide shield when safe - no need to display it
      hideShield();
    }
  }

  function ensureModal() {
    if (modalEl) return modalEl;

    const wrapper = document.createElement("div");
    wrapper.className = "pf-modal-backdrop";
    wrapper.innerHTML = `
      <div class="pf-modal" role="dialog" aria-modal="true" aria-labelledby="pf-title">
        <img src="${chrome.runtime.getURL('glint_logo.png')}" alt="Glint Logo" class="pf-modal__logo" />
        <h2 id="pf-title" class="pf-modal__title">Sensitive Data Detected</h2>
        <p class="pf-modal__subtitle">
          You may be sharing sensitive information with an AI tool.
        </p>
        <div class="pf-modal__list-wrap">
          <ul class="pf-modal__list" id="pf-findings"></ul>
        </div>
        <div class="pf-modal__actions">
          <button type="button" class="pf-btn pf-btn--ghost" id="pf-cancel">Edit my message</button>
          <button type="button" class="pf-btn pf-btn--danger" id="pf-send-anyway">Send Anyway</button>
          <button type="button" class="pf-btn pf-btn--success" id="pf-replace-send">Replace and Send</button>
        </div>
      </div>
    `;

    // Backdrop click dismisses
    wrapper.addEventListener("click", (e) => {
      if (e.target === wrapper) dismissModalWithoutSending();
    });

    wrapper.querySelector("#pf-cancel")?.addEventListener("click", () => {
      dismissModalWithoutSending();
    });
    wrapper.querySelector("#pf-send-anyway")?.addEventListener("click", () => {
      replayPendingSend();
    });
    wrapper.querySelector("#pf-replace-send")?.addEventListener("click", () => {
      replaceSensitiveInActiveField();
      bumpStat("redacted");
      replayPendingSend();
    });

    document.body.appendChild(wrapper);
    modalEl = wrapper;
    return modalEl;
  }

  function renderFindings(findings) {
    const modal = ensureModal();
    const list = modal.querySelector("#pf-findings");
    if (!list) return;

    const unique = [];
    const seen = new Set();
    for (const item of findings) {
      const id = `${item.key}:${item.match.toLowerCase()}`;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(item);
      if (unique.length >= 18) break;
    }

    list.innerHTML = unique
      .map((item) => {
        return `<li><span class="pf-chip">${escapeHtml(item.label)}</span> <code>${escapeHtml(
          truncateText(item.match)
        )}</code></li>`;
      })
      .join("");
  }

  function showModal(findings) {
    renderFindings(findings);
    const modal = ensureModal();
    modal.classList.add("pf-visible");
    modalVisible = true;
    requestAnimationFrame(() => {
      modal.querySelector("#pf-cancel")?.focus();
    });
  }

  function hideModal() {
    if (!modalEl) return;
    modalEl.classList.remove("pf-visible");
    modalVisible = false;
  }

  /**
   * React/Vue controlled inputs often ignore plain `el.value = x`. Use the native
   * value descriptor, then dispatch input events so framework state matches the DOM.
   * @param {HTMLElement} field
   * @param {string} text
   */
  function setFieldText(field, text) {
    if (!field) return;
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
      const proto =
        field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, "value");
      if (desc && desc.set) {
        desc.set.call(field, text);
      } else {
        field.value = text;
      }
      field.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertText" }));
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    if (isContentEditableField(field)) {
      field.focus();
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(field);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      // execCommand integrates with the browser's undo stack and React/Vue event systems
      const inserted = document.execCommand("insertText", false, text);
      if (!inserted || field.textContent !== text) {
        field.textContent = text;
      }
      field.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertText" }));
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  /**
   * Replaces sensitive data in the active field using optimized single-pass engine.
   * This ensures consistency between what was detected and what gets redacted.
   */
  function replaceSensitiveInActiveField() {
    const field =
      pendingSendReplay && pendingSendReplay.composerField instanceof HTMLElement
        ? pendingSendReplay.composerField
        : activeField;
    if (!field || !field.isConnected) return;

    const text = getFieldText(field);
    if (!text) return;

    // Single pass detection + redaction
    const result = redactionEngine.detectAndRedact(text);

    if (result.count === 0) return;

    field.focus();
    setFieldText(field, result.redactedText);
    activeField = field;
  }

  function updateActiveFieldFromEvent(event) {
    const target = event.target;
    if (!isEditableNode(target)) return;
    activeField = target;
  }

  /**
   * Handles typing events to show/update shield icon and check for sensitive data
   */
  function onFieldTyping(event) {
    const target = event.target;
    if (!isEditableNode(target)) return;

    const text = getFieldText(target);

    if (text.length === 0) {
      hideShield();
      return;
    }

    detectSensitiveMatchesDebounced(text, (findings) => {
      const hasSensitiveData = findings.length > 0;
      updateShieldStatus(hasSensitiveData);
      if (hasSensitiveData) scheduleHideShield();
    });
  }

  /**
   * @param {Element} root
   * @returns {HTMLElement[]}
   */
  function collectEditableIn(root) {
    if (!(root instanceof Element)) return [];
    const out = [];
    const sel = "textarea:not([readonly]), input[type='text']:not([readonly]), [contenteditable]";
    root.querySelectorAll(sel).forEach((node) => {
      if (node instanceof HTMLElement && isEditableNode(node) && node.isConnected) out.push(node);
    });
    return out;
  }

  /**
   * @param {HTMLElement} el
   */
  function isVisibleComposer(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const st = window.getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none" || Number(st.opacity) === 0) return false;
    return true;
  }

  /**
   * Prefer focused field, then known chat ids, then largest visible composer (avoids hidden duplicates).
   * @param {HTMLElement[]} candidates
   * @param {Element} _sendAnchor
   */
  function pickBestComposerField(candidates, _sendAnchor) {
    if (candidates.length === 0) return null;
    const visible = candidates.filter(isVisibleComposer);
    const pool = visible.length ? visible : candidates;
    const ae = document.activeElement;
    if (ae instanceof HTMLElement && pool.includes(ae)) return ae;
    const byPrompt = pool.find((n) => n.id === "prompt-textarea");
    if (byPrompt) return byPrompt;
    const byRole = pool.find((n) => n.getAttribute("role") === "textbox");
    if (byRole) return byRole;
    let best = pool[0];
    let bestArea = -1;
    for (const n of pool) {
      const r = n.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = n;
      }
    }
    return best;
  }

  function fallbackActiveComposer() {
    if (activeField instanceof HTMLElement && activeField.isConnected) return activeField;
    const hint = document.querySelector("#prompt-textarea");
    if (hint instanceof HTMLElement && isEditableNode(hint)) return hint;
    const ce = document.querySelector('[role="textbox"][contenteditable="true"]');
    if (ce instanceof HTMLElement) return ce;
    return null;
  }

  /**
   * Walks up from the send control and picks the visible composer that actually belongs
   * to this chat (not the first textarea on the page).
   * @param {EventTarget | null} fromEl
   * @returns {HTMLElement | null}
   */
  function findComposerFieldNear(fromEl) {
    if (!(fromEl instanceof Element)) return fallbackActiveComposer();
    let scope = fromEl;
    for (let depth = 0; depth < 28 && scope instanceof HTMLElement; depth++) {
      const candidates = collectEditableIn(scope);
      if (candidates.length) {
        const best = pickBestComposerField(candidates, fromEl);
        if (best) return best;
      }
      scope = scope.parentElement;
    }
    return fallbackActiveComposer();
  }

  /**
   * @param {Element} el
   * @returns {boolean}
   */
  function isLikelySendControl(el) {
    if (!(el instanceof Element) || el.closest(".pf-modal-backdrop")) return false;

    const control = el.closest("button, [role='button'], input[type='submit']");
    const node = control instanceof Element ? control : el.matches("button, [role='button'], input[type='submit']") ? el : null;
    if (!node) return false;
    if (node instanceof HTMLButtonElement && node.disabled) return false;
    if (node instanceof HTMLInputElement && (node.disabled || node.type !== "submit")) return false;
    if (node.getAttribute("aria-disabled") === "true") return false;

    if (node instanceof HTMLInputElement && node.type === "submit") return true;

    const label = `${node.getAttribute("aria-label") || ""} ${node.getAttribute("title") || ""}`;
    if (/\b(send|submit|chat|respond|generate)\b/i.test(label)) return true;

    const tid = node.getAttribute("data-testid") || "";
    if (/send|submit|composer-submit/i.test(tid)) return true;

    const nid = node.id || "";
    if (/send|submit|composer-submit/i.test(nid)) return true;

    const text = (node.textContent || "").trim().slice(0, 64);
    if (text && /^(send|submit|respond|chat|ask|→|➤|▶|go)$/i.test(text)) return true;

    return false;
  }

  /**
   * @param {KeyboardEvent} event
   * @returns {boolean}
   */
  function isEnterSendShortcut(event) {
    if (event.key !== "Enter" || event.shiftKey) return false;
    const t = event.target;
    if (!(t instanceof HTMLElement)) return false;
    if (t.closest(".pf-modal-backdrop")) return false;
    if (t instanceof HTMLTextAreaElement) return true;
    if (t instanceof HTMLInputElement && t.type === "text") return true;
    if (isContentEditableField(t)) return true;
    return false;
  }

  /**
   * @param {Element} el
   * @returns {HTMLElement | null}
   */
  function getSendControlNode(el) {
    if (!(el instanceof Element)) return null;
    const node = el.closest("button, [role='button'], input[type='submit']");
    return node instanceof HTMLElement ? node : null;
  }

  /**
   * @param {HTMLElement} field
   * @returns {HTMLElement | null}
   */
  function findSendButtonNear(field) {
    if (!(field instanceof Element)) return null;
    let scope = field.parentElement;
    for (let i = 0; i < 28 && scope instanceof HTMLElement; i++) {
      const nodes = scope.querySelectorAll("button, [role='button'], input[type='submit']");
      for (const node of nodes) {
        if (node instanceof HTMLElement && isLikelySendControl(node)) return node;
      }
      scope = scope.parentElement;
    }
    return null;
  }

  /**
   * @param {Event} event
   * @param {HTMLElement | null} field
   */
  function capturePendingReplay(event, field) {
    const composerField = field instanceof HTMLElement ? field : null;
    if (event.type === "click") {
      const t = event.target;
      if (!(t instanceof Element)) return;
      const control = getSendControlNode(t);
      if (control) pendingSendReplay = { type: "click", control, composerField };
      return;
    }
    if (event.type === "submit") {
      const form = event.target;
      if (form instanceof HTMLFormElement) pendingSendReplay = { type: "submit", form, composerField };
      return;
    }
    if (event.type === "keydown" && field instanceof HTMLElement) {
      pendingSendReplay = { type: "enter", field, composerField };
    }
  }

  /**
   * @param {typeof pendingSendReplay} pending
   */
  function replaySendAction(pending) {
    if (!pending) return;
    if (pending.type === "click" && pending.control instanceof HTMLElement) {
      pending.control.click();
    } else if (pending.type === "submit" && pending.form instanceof HTMLFormElement) {
      if (typeof pending.form.requestSubmit === "function") {
        pending.form.requestSubmit();
      } else {
        pending.form.submit();
      }
    } else if (pending.type === "enter" && pending.field instanceof HTMLElement) {
      const btn = findSendButtonNear(pending.field);
      if (btn) {
        btn.click();
      } else {
        pending.field.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
        );
      }
    }
  }

  function replayPendingSend() {
    const pending = pendingSendReplay;
    pendingSendReplay = null;
    hideModal();
    skipNextIntercept = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          replaySendAction(pending);
        } finally {
          queueMicrotask(() => {
            skipNextIntercept = false;
          });
        }
      });
    });
  }

  function dismissModalWithoutSending() {
    pendingSendReplay = null;
    hideModal();
  }

  /**
   * @param {Event} event
   */
  function onBeforeSendAttempt(event) {
    if (skipNextIntercept) return;
    if (!glintEnabled) return;

    if (event.type === "keydown" && modalVisible) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        dismissModalWithoutSending();
        return;
      }
      if (event.key === "Tab" && modalEl) {
        const focusable = Array.from(modalEl.querySelectorAll("button:not([disabled])"));
        if (focusable.length) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }
    }

    if (activeField && !activeField.isConnected) activeField = null;

    let field = activeField;
    if (event.type === "click") {
      const t = event.target;
      if (!(t instanceof Element) || !isLikelySendControl(t)) return;
      field = findComposerFieldNear(t);
    } else if (event.type === "submit") {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const inForm = collectEditableIn(form);
      field =
        pickBestComposerField(inForm, form) ||
        form.querySelector("textarea:not([readonly])") ||
        form.querySelector('[contenteditable="true"]') ||
        form.querySelector("input[type='text']:not([readonly])") ||
        activeField;
    } else if (event.type === "keydown") {
      if (!isEnterSendShortcut(event)) return;
      field = event.target instanceof HTMLElement ? event.target : activeField;
    } else {
      return;
    }

    if (field instanceof HTMLElement) activeField = field;
    if (!activeField) return;

    const text = getFieldText(activeField);
    currentFindings = detectSensitiveMatches(text);
    if (currentFindings.length === 0) return;

    capturePendingReplay(event, field instanceof HTMLElement ? field : null);
    if (!pendingSendReplay) return;

    showModal(currentFindings);
    bumpStat("blocked");
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  document.addEventListener(
    "focusin",
    (event) => {
      updateActiveFieldFromEvent(event);
    },
    true
  );

  document.addEventListener(
    "input",
    (event) => {
      updateActiveFieldFromEvent(event);
      onFieldTyping(event);
    },
    true
  );

  document.addEventListener(
    "paste",
    (event) => {
      updateActiveFieldFromEvent(event);
      // Handle paste event after content is inserted
      setTimeout(() => {
        if (event.target instanceof HTMLElement) {
          onFieldTyping({ target: event.target, type: "paste" });
        }
      }, 0);
    },
    true
  );

  document.addEventListener("click", onBeforeSendAttempt, true);
  document.addEventListener("submit", onBeforeSendAttempt, true);
  document.addEventListener("keydown", onBeforeSendAttempt, true);

  // Hide shield when clicking away from input fields
  document.addEventListener(
    "focusout",
    (event) => {
      if (event.target instanceof HTMLElement && isEditableNode(event.target)) {
        // Schedule hide after a brief delay to allow for focus switching
        setTimeout(() => {
          if (document.activeElement !== event.target) {
            scheduleHideShield();
          }
        }, 100);
      }
    },
    true
  );

  // Clear stale modal state on SPA navigation
  window.addEventListener("popstate", () => {
    if (modalVisible) dismissModalWithoutSending();
    pendingSendReplay = null;
  });

  function initActiveFieldHint() {
    activeField = document.querySelector("#prompt-textarea") || activeField;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initActiveFieldHint, { once: true });
  } else {
    initActiveFieldHint();
  }
})();
