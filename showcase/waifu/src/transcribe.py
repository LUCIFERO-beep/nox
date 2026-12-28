"""Local ears for the Roamies waifu: transcribe a WAV file with Faster-Whisper.

Usage: python transcribe.py <file.wav> [model] [device]
Needs:  python -m pip install faster-whisper
"""
import sys


def main():
    if len(sys.argv) < 2:
        sys.exit("usage: transcribe.py <file.wav> [model] [device]")
    wav, model_name, device = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "base.en", sys.argv[3] if len(sys.argv) > 3 else "cpu"
    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device=device, compute_type="int8")
    segments, _ = model.transcribe(wav)
    print("".join(seg.text for seg in segments).strip())


if __name__ == "__main__":
    main()
