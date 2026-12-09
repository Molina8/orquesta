# Transcriptor local de notas de voz para Orquesta (faster-whisper, todo en la máquina).
# Protocolo: una línea JSON por petición en stdin {"id", "file"}; responde una línea {"id", "text"} o {"id", "error"}.
import json
import os
import subprocess
import sys

import numpy as np

MODEL = os.environ.get("ORQ_VOZ_MODELO", "small")
from faster_whisper import WhisperModel  # noqa: E402

model = WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=min(6, os.cpu_count() or 4))
print(json.dumps({"ready": True, "model": MODEL}), flush=True)


def load(path):
    # ffmpeg a PCM 16 kHz mono: vale para webm/opus (Chrome), mp4/aac (Safari) y wav.
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0


for line in sys.stdin:
    try:
        req = json.loads(line)
    except ValueError:
        continue
    try:
        segs, _ = model.transcribe(load(req["file"]), language=req.get("lang") or "es", vad_filter=True, beam_size=1)
        text = " ".join(s.text.strip() for s in segs).strip()
        print(json.dumps({"id": req.get("id"), "text": text}), flush=True)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"id": req.get("id"), "error": str(e)}), flush=True)
