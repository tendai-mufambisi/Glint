# Glint

> Catch sensitive data before it reaches ChatGPT, Claude, Gemini, and other LLMs.

Glint is a Chrome extension that scans your prompts in real time and warns you before you accidentally paste an API key, password, access token, or other secret into an AI chat. Everything runs locally in your browser — no server, no telemetry, no account.

![Glint detecting a leaked API key]

## Why


Developers, analysts, and knowledge workers paste secrets into LLMs every day — sometimes deliberately ("debug this stack trace"), sometimes accidentally (a config file with embedded credentials). Once that data hits OpenAI, Anthropic, or Google's servers, you can't pull it back.

Glint sits between you and the send button.

## What it detects

Glint recognizes 35+ sensitive data patterns, including:

- **Cloud credentials**: AWS access keys, GCP API keys, Stripe keys
- **AI provider keys**: OpenAI, Anthropic, Hugging Face, Cohere
- **Developer tokens**: GitHub PATs (classic + fine-grained), GitLab tokens, npm tokens, Slack tokens
- **Authentication**: JWTs, bearer tokens, Authorization headers, OAuth client secrets
- **Structural secrets**: PEM private key blocks, URLs with embedded credentials, database connection strings
- **Labeled values**: anything written as `password: ...`, `api_key = ...`, `secret is ...`
- **Personal data**: email addresses, US-format SSNs, card-like number sequences

Full detector list in [`content.js`](content.js).

## How it works

1. You type or paste into a supported LLM chat field.
2. A small shield icon appears next to the field. Green = clean. Red = sensitive data detected.
3. If you try to send a prompt containing sensitive data, Glint intercepts the send action and shows a modal listing what it found.
4. You choose: **Send Anyway** (override) or **Replace and Send** (Glint redacts the secrets with `[REDACTED_*]` placeholders and sends the cleaned version).

![Shield in action](screenshots/01-shield.png)

## Supported sites

ChatGPT, Claude, Gemini, AI Studio, NotebookLM, Copilot, Grok, Perplexity, Mistral, DeepSeek, Poe, You.com, Hugging Face Chat, Meta AI, Pi, Blackbox, v0.dev, OpenRouter, Phind, Qwen, Kimi, Z.AI, and more. Full list in [`manifest.json`](manifest.json).

## Privacy

Glint runs entirely in your browser. No data is collected, transmitted, or stored. No analytics. No accounts. No server exists.

Full policy: [glint.digitsdigital.co.zw/privacy](https://glint.digitsdigital.co.zw/privacy)

Source code is here. Verify it yourself.

## Install

**From Chrome Web Store** (recommended): [Install Glint](https://chromewebstore.google.com/detail/YOUR-EXTENSION-ID)

**From source** (developers):

```bash
git clone https://github.com/YOUR-GITHUB-USERNAME/glint.git
```

Then in Chrome: `chrome://extensions` → enable Developer mode → Load unpacked → select the `glint` folder.

## Limitations

Glint uses pattern matching, not machine learning. It catches things that *look* like secrets. It will:

- **Miss** confidential prose, proprietary business logic, or unstructured customer data.
- **Occasionally flag** strings that look like credentials but aren't (long order numbers, hashes used as IDs, etc.).

Use Glint as a safety net, not a guarantee. If you handle regulated data (POPIA, GDPR, HIPAA), pair it with organizational policy.

## Roadmap

- Configurable detectors (enable/disable per pattern)
- Per-site allowlists
- Local statistics dashboard (still no telemetry)
- Custom regex patterns
- Team / admin console (paid)

Open issues with feature requests.

## Built by

[Digits Digital](https://digitsdigital.co.zw) — Harare, Zimbabwe.

By [Tendai Mufambisi](https://github.com/tendai-mufambisi). Reach me on [LinkedIn](https://www.linkedin.com/in/tendai-mufambisi/).

## License

MIT — see [LICENSE](LICENSE).
