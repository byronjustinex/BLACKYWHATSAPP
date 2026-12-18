import sys
from faster_whisper import WhisperModel

audio_path = sys.argv[1]
model_name = sys.argv[2] if len(sys.argv) > 2 else "base"
model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=6)
segments, _ = model.transcribe(audio_path, beam_size=1, vad_filter=False)
print(" ".join(s.text.strip() for s in segments if s.text.strip()).strip())
