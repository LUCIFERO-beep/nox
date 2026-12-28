# Hana — the Roamies waifu

The Project Riko loop implemented inside Roamies: **push-to-talk → ears → brain → voice → VRM avatar with lip-sync**, using Roamies' own Hana avatar and voice.

```
your voice -> ears (Whisper) -> text -> brain (OpenAI-compatible LLM) -> reply
           -> voice (Fish Audio or GPT-SoVITS) -> avatar page (Hana's VRM 1.0 + lip-sync)
```

## Run

Needs Node 22+ (Roamies already needs Node 24), a browser with WebGL, a microphone, and speakers or headphones.

1. Add keys. Copy `.env.example` to `.env` in this folder and paste:

   | Key | When | Where |
   | --- | --- | --- |
   | `OPENAI_API_KEY` | always | [platform.openai.com](https://platform.openai.com/api-keys) |
   | `GROQ_API_KEY` | `asr: groq` (default) | [console.groq.com/keys](https://console.groq.com/keys), free tier |
   | `FISH_API_KEY` | `tts: fish` (default) | [fish.audio](https://fish.audio) → API keys |

2. Start her from the repo root:

   ```powershell
   node showcase\waifu\main.mjs
   ```

   Flags override the config for one run:

   ```powershell
   node showcase\waifu\main.mjs --tts sovits
   node showcase\waifu\main.mjs --asr local
   node showcase\waifu\main.mjs --port 8080
   ```

3. Open **http://127.0.0.1:8080**, click once (browsers block audio until a click), then **hold Space or the Talk button**, speak, release. Or type to her. **Ctrl+C** quits.

## What she does

- **Ears:** `asr: groq` sends the recorded WAV to Groq Whisper. `asr: local` runs Faster-Whisper on this PC (`python -m pip install faster-whisper`, model/device in the config).
- **Brain:** OpenAI-compatible `/chat/completions`, personality from `system_prompt`, chat saved to `chat_history.json` after every turn and trimmed to `history_limit` messages.
- **Voice:** `tts: fish` uses Hana's Roamies voice (`cbc3add1f54546e6a4a1964bacb8b122`) over Fish Audio; `tts: sovits` posts to GPT-SoVITS at `127.0.0.1:9880` (`python api_v2.py -a 127.0.0.1 -p 9880`, ref clip and transcript in `sovits:`). WAV headers are repaired so the browser always fires `ended` and unlocks the next turn.
- **Face:** `vrm_model: ../roamies/aizxxen-art/hana.vrm` — the same VRM avatar the Roamies desktop app draws. Three.js + `@pixiv/three-vrm` (CDN import map) load it; `aa` mouth shape follows the real audio level through an `AnalyserNode`. Drag to rotate, scroll to zoom.

## Make her yours

Everything is in `character_config.yaml`:

| To change | Edit |
| --- | --- |
| Name / personality | `name`, `system_prompt` |
| Brain model / endpoint | `model`, `base_url` (or `OPENAI_BASE_URL` in `.env`) |
| Memory | `history_file`, `history_limit` |
| Avatar | `vrm_model` (any `.vrm`) |
| Ears / voice | `asr`, `tts`, `groq.model`, `local.model`, `fish.voice_id`, `sovits.*` |

Delete `chat_history.json` (or press **New chat** on the page) to start fresh.

## Files

```
showcase/waifu/
  character_config.yaml   Hana's personality, avatar, ears and voice
  main.mjs                entrypoint: config, checks, server
  src/config.mjs          YAML subset parser, .env loader
  src/asr.mjs             Groq Whisper or local Faster-Whisper
  src/transcribe.py       local Faster-Whisper helper
  src/llm.mjs             chat completions + chat_history.json
  src/tts.mjs             Fish Audio / GPT-SoVITS -> repaired WAV
  src/viewer.mjs          local HTTP server and the single-turn loop
  client/index.html       avatar page, mic recorder (16 kHz WAV), lip-sync
  test/run.mjs            offline smoke tests
```

## Tests

```powershell
node showcase\waifu\test\run.mjs
```

Covers config parsing, `.env`, WAV repair, TTS request shapes, brain history/trim/errors, Groq upload, and the full viewer loop against fake backends. No network or keys needed.

## Notes

- Server binds `127.0.0.1` only. Audio uploads are capped at 20 MB, typed text at 2000 characters, one turn at a time (a second request gets `409` while she is speaking).
- If a clip is never played (`/done` not received), a 60 s watchdog releases the turn instead of locking the page.
- Credit to [Just Rayen's Riko Project](https://github.com/rayenfeng/riko_project) (MIT) for the pipeline design.
