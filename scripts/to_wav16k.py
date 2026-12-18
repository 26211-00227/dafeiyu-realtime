"""把任意音频转成 16kHz/单声道/16bit WAV（给 Node 侧测试与浏览器回放准备素材）
用法：python scripts/to_wav16k.py <in> <out.wav>
"""
from __future__ import annotations

import os
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402

from asr.audio_decode import decode_16k_mono  # noqa: E402


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: to_wav16k.py <in> <out.wav>", file=sys.stderr)
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    pcm = decode_16k_mono(src)
    ints = np.clip(pcm, -1.0, 1.0)
    ints = (ints * 32767.0).astype("<i2")
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    with wave.open(dst, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(ints.tobytes())
    print(f"{dst} {len(ints)} samples {len(ints)/16000:.2f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())