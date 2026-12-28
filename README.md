<h1 align="center">Nox</h1>

<p align="center">
  <strong>Your desktop companion for Windows.</strong><br>
  Talks, sees your screen, remembers what matters, controls your PC, and builds full websites with a coding agent.
</p>

<p align="center">
  <a href="https://github.com/LUCIFERO-beep/nox/releases/latest"><img src="https://img.shields.io/github/v/release/LUCIFERO-beep/nox?style=for-the-badge&label=Download&color=78ffe2" alt="Nox desktop release"></a>
  <a href="https://github.com/LUCIFERO-beep/nox/stargazers"><img src="https://img.shields.io/github/stars/LUCIFERO-beep/nox?style=for-the-badge&label=Stars&color=yellow" alt="Star Nox on GitHub"></a>
  <a href="https://github.com/LUCIFERO-beep"><img src="https://img.shields.io/badge/GitHub-LUCIFERO--beep-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub: LUCIFERO-beep"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=for-the-badge" alt="AGPL-3.0 License"></a>
</p>

<p align="center">
  <a href="#install-on-windows"><strong>Install</strong></a> ·
  <a href="#first-run"><strong>First run</strong></a> ·
  <a href="#daily-use"><strong>Daily use</strong></a> ·
  <a href="#coding-agent"><strong>Coding agent</strong></a> ·
  <a href="#voice-and-wake-word"><strong>Voice</strong></a> ·
  <a href="#troubleshooting"><strong>Fix it</strong></a>
</p>

> Nox is the renamed and expanded fork of Roamies. Existing installs keep their data in `%USERPROFILE%\Roamies`, so your settings, memory and API keys carry over untouched.

## Install on Windows

1. Open the latest release page: **https://github.com/LUCIFERO-beep/nox/releases/latest**
2. Download **`Nox_<version>_x64-setup.exe`** from the **Assets** list (pick the `.exe`; the `.msi` is an alternative for managed PCs, and the source zips are not the app).
3. Run the setup file. It installs Nox for your Windows user and creates a Desktop / Start Menu shortcut.
4. Windows SmartScreen may show a warning because the installer is not code-signed yet: click **More info → Run anyway**.
5. Launch **Nox**.

Requirements: Windows 10 or 11 (64-bit), internet connection for the AI provider, about 1 GB free for the app and local voice model.

## First run

The setup guide opens on first launch:

1. **Pick a look** — choose the on-screen companion and its size.
2. **Connect a model** — pick **Gemini** and paste your free API key, or sign in with another provider.
3. **Set your shortcuts** — keep the defaults or choose your own.
4. Finish the guide. Nox appears on your desktop and in the system tray.

### Get a free Gemini API key

1. Go to **https://aistudio.google.com/apikey** and sign in with a Google account.
2. Click **Create API key**, copy it.
3. In Nox open the panel from the tray icon → **Model → Accounts → Add API key → Gemini**, paste the key and save.

Nox rotates across the available free Gemini models automatically when one is rate-limited, so the free tier keeps working.

## Daily use

Open the panel by clicking the **Nox tray icon**. From there:

- **Home** — type a request and press Enter, or use the quick actions. Try “Remind me to stretch in 10 minutes” or “What is on my screen?”
- **Ask about an area** — select part of any app; Nox reads it and can draw steps on top that wait for your click.
- **Memory** — see and forget what Nox remembers; manage reminders under **Commitments**.
- **Abilities** — schedule recurring jobs (**Routines**), save reusable workflows (**Skills**) and connect external tools over MCP (**Connections**).
- **Appearance** — switch companion, size and on-screen position.
- **Speaking / Listening** — choose text-only or voice replies, microphone, wake word and live conversation.
- **Shortcuts** — every global hotkey lives here.
- **General → Permissions** — enable or disable file edits, commands and app control (off by default).

### Default shortcuts

| Action | Windows |
| --- | --- |
| Talk (hold to speak) | `Ctrl + Alt` |
| Type beside cursor | `Ctrl + Shift` |
| Ask about an area | `Ctrl + Shift + A` |
| Show list | `Ctrl + Shift + L` |
| Show / hide Nox | `Ctrl + Shift + S` |
| Stop a reply | `Esc` |

## Coding agent

Ask Nox to build or fix a site in plain language:

> “Build a polished storefront for my coffee shop in `C:\Users\me\Documents\coffee-site` with products, cart and a contact section.”

Nox works in the background under `%USERPROFILE%\Roamies\Agents`, writes the files itself, runs `web_audit` to score the result (placeholder URLs, lorem ipsum, missing alt text/title/viewport, thin content and more), fixes what it finds, and reports back with the folder path and files created. Open `index.html` in a browser to see it. It uses the free Gemini models by default and rotates on rate limits.

## Voice and wake word

- **Speaking:** choose **Voice and text**, then pick a voice source — Gemini, Fish Audio with your own key, or the local Pocket TTS model (free, runs on your PC).
- **Listening:** select your microphone. On Windows Nox uses the local Parakeet speech model (about 670 MB, downloaded once when you enable voice input).
- **Wake word:** say **“Hey Nox”** by default. Change the name under **Listening**, or reset it back to Nox.
- **Hands-free:** turn on **Live conversation** to talk back and forth; say “bye” or press `Esc` to stop.

## Privacy

- Chat messages and screenshots go only to the AI provider you choose.
- API keys are stored locally: provider sign-ins in `%USERPROFILE%\.gg\auth.json`, voice keys in Windows DPAPI / `%USERPROFILE%\Roamies\Data\secrets.json`.
- No analytics or telemetry. Nox sends nothing to the developer.
- Your data lives in `%USERPROFILE%\Roamies` (`Data\`, `Agents\`, `Skills\`).

## Troubleshooting

- **No installer response / SmartScreen blocks it:** click **More info → Run anyway**.
- **Free Gemini says rate-limited:** wait a moment; Nox retries and rotates models automatically.
- **I can’t hear it / it can’t hear me:** check **Speaking** and **Listening**, then Windows sound settings; make sure the microphone is allowed for desktop apps in Windows Privacy settings.
- **Wake word does nothing:** enable the microphone permission and turn the wake word on under **Listening**.
- **Nox is stuck:** quit from the tray icon or Task Manager (`Nox.exe` / `roamies.exe`), then start Nox again.
- **Uninstall:** Settings → Apps → Nox → Uninstall. To remove personal data too, delete `%USERPROFILE%\Roamies`.

## Build from source

With Rust, Node.js 24+, the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and Git for Windows (Git Bash) installed:

```bash
git clone https://github.com/LUCIFERO-beep/nox.git
cd nox/showcase/tauri
(cd sidecar && npm ci && npm test)
./build.sh          # release installer for this OS
./build.sh dev      # debug build
```

Windows output lands in `showcase/tauri/src-tauri/target/release/bundle/nsis/Nox_<version>_x64-setup.exe`.

## License

[AGPL-3.0](LICENSE). Built on the gg-framework agent stack by KenKai; Nox fork maintained at [LUCIFERO-beep/nox](https://github.com/LUCIFERO-beep/nox).
