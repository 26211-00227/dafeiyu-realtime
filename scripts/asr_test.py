"""ASR 自测：解码任意音频 → VAD 切片 → faster-whisper 转录，输出文本/耗时/实时率
用法：python scripts/asr_test.py data/asr_fixture.mp3 base
"""
from __future__ import annotations

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402

from asr.audio_decode import decode_16k_mono, pcm16_bytes_to_float32  # noqa: E402
from asr.engine import AsrEngine  # noqa: E402
from asr.vad import FRAME_SAMPLES, EnergyVad  # noqa: E402


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: asr_test.py <audio_file> [model_size] [--no-vad]", file=sys.stderr)
        return 2
    audio = sys.argv[1]
    size = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith("--") else "base"
    use_vad = "--no-vad" not in sys.argv

    t0 = time.time()
    pcm = decode_16k_mono(audio)
    decode_s = time.time() - t0
    duration = len(pcm) / 16000.0

    engine = AsrEngine(size)
    t_load = time.time()
    engine.load()
    load_s = time.time() - t_load

    utterances: list[dict] = []
    total_asr = 0.0
    if use_vad:
        vad = EnergyVad()
        # 模拟浏览器推流：按 1600 采样一帧推进
        for i in range(0, len(pcm) - FRAME_SAMPLES + 1, FRAME_SAMPLES):
            frame = pcm[i:i + FRAME_SAMPLES]
            got = vad.push(frame)
            if got:
                r = engine.transcribe(got["pcm"])
                total_asr += r.asr_seconds
                utterances.append({
                    "index": got["index"], "reason": got["reason"], "speech_ms": got["speech_ms"],
                    "audio_s": round(len(got["pcm"]) / 16000.0, 2), "text": r.text, "rtf": r.rtf,
                })
        # 尾部若还在说话，补一刀
        if vad.st.in_speech and vad.st.buf:
            got = vad._finish("flush")
            if got:
                r = engine.transcribe(got["pcm"])
                total_asr += r.asr_seconds
                utterances.append({
                    "index": got["index"], "reason": "flush", "speech_ms": got["speech_ms"],
                    "audio_s": round(len(got["pcm"]) / 16000.0, 2), "text": r.text, "rtf": r.rtf,
                })
        noise_floor = round(vad.st.noise_floor, 5)
    else:
        r = engine.transcribe(pcm)
        total_asr = r.asr_seconds
        utterances.append({"index": 1, "reason": "whole", "audio_s": round(duration, 2),
                           "text": r.text, "rtf": r.rtf})
        noise_floor = None

    text = "".join(u["text"] for u in utterances)
    print(json.dumps({
        "ok": bool(text.strip()),
        "model": size,
        "vad": use_vad,
        "file": os.path.basename(audio),
        "duration": round(duration, 2),
        "decode_seconds": round(decode_s, 2),
        "model_load_seconds": round(load_s, 2),
        "asr_total_seconds": round(total_asr, 2),
        "rtf": round(total_asr / duration, 3) if duration else None,
        "noise_floor": noise_floor,
        "utterances": utterances,
        "text": text.strip(),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())