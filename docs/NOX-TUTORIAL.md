# Nox — User Tutorial

Nox is a desktop companion that lives on your screen, talks with you, sees what you see, controls your PC when allowed, and can build full websites with its coding agent.

## 1. Install

1. Go to **https://github.com/LUCIFERO-beep/nox/releases/latest**
2. Under **Assets**, download **`Nox_<version>_x64-setup.exe`**.
3. Double-click the file. If Windows SmartScreen appears, choose **More info → Run anyway**.
4. The installer adds **Nox** to your Start Menu and Desktop. Launch it.

The `.msi` is available if you prefer an MSI package. Source code archives are for developers and cannot be run directly.

## 2. Connect your AI model

1. Get a free Gemini key at **https://aistudio.google.com/apikey**.
2. Click the **Nox tray icon** to open the panel.
3. Go to **Model → Accounts → Add API key → Gemini**.
4. Paste the key and save. Nox selects a free Gemini model and rotates models automatically if one hits a rate limit.

You can also sign in with Claude/ChatGPT or connect a local model (Ollama, LM Studio, any OpenAI-compatible server).

## 3. First conversation

- Open **Home**, type `Remind me to call Alex at 3 PM`, press Enter.
- Choose **Show list** to tick it off.
- Ask `What is on my screen?` and allow screen capture if prompted.
- Choose **Ask about an area**, drag over a confusing part of any app, then ask a question about it.

## 4. Voice, wake word and hands-free

- **Speaking:** set **Voice and text**. Pick Gemini, Fish Audio (your own key), or local Pocket TTS for a free offline voice.
- **Listening:** select your microphone. The first time, Nox downloads its local speech model (about 670 MB).
- **Wake word:** say **“Hey Nox”**. Change the wake name or reset it under **Listening**.
- **Live conversation:** switch on **Live conversation**, then say “let’s talk”; say “bye” or press `Esc` to end.

### Shortcuts (Windows)

| Action | Keys |
| --- | --- |
| Hold to talk | `Ctrl + Alt` |
| Type beside cursor | `Ctrl + Shift` |
| Ask about an area | `Ctrl + Shift + A` |
| Show list | `Ctrl + Shift + L` |
| Show / hide Nox | `Ctrl + Shift + S` |
| Stop replying | `Esc` |

Change them under **Shortcuts**.

## 5. Build a website with the coding agent

In **Home**, describe what you want and where to put it:

> “Create a modern portfolio site for me in `C:\Users\me\Documents\portfolio`. Include a hero, projects grid, about section and contact form.”

Nox edits real files, runs `web_audit` to score the page, fixes issues such as placeholder URLs, lorem ipsum, missing alt text, missing title or viewport, thin content and broken layout signals, then reports the folder and files. Open `index.html` in a browser to preview.

Ask for changes the same way: “Make the hero darker and add a pricing section.”

## 6. Screen and app control

Turn on **General → Permissions → Allow file edits and commands** if you want Nox to write files, run commands, click or type in apps. It borrows your mouse and keyboard while acting and returns control when done. Leave it off for chat-only or screen-reading use.

## 7. Memory, routines and skills

- **Memory:** review, forget facts, manage reminders.
- **Abilities → Routines:** “Every weekday at 8, summarise the tech news” creates a scheduled background job.
- **Abilities → Skills:** “Remember how to do this” saves a workflow.
- **Abilities → Connections:** connect services through MCP, for example “Connect my Linear”.

## 8. Where data lives

`%USERPROFILE%\Roamies` — `Data\` (settings, memory, logs), `Agents\` (background coding work), `Skills\`.

If you used Roamies before, Nox reads the same folder, so your existing setup stays intact.

## 9. Troubleshooting

- **SmartScreen warning:** click **More info → Run anyway** — the installer is not code-signed.
- **Rate-limit message from Gemini:** wait a few seconds; Nox retries and rotates free models automatically.
- **Microphone not detected:** check Windows Settings → Privacy & security → Microphone and allow desktop apps.
- **Wake word ignored:** ensure the wake word is on and your mic is the selected input in **Listening**.
- **Stuck or frozen:** Quit from the tray icon, or end `Nox.exe` / `roamies.exe` in Task Manager, then relaunch.
- **Fresh start:** quit Nox, rename or delete `%USERPROFILE%\Roamies`, and launch again.
