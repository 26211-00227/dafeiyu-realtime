"""音频解码：任何格式 → 16kHz / 单声道 / float32 numpy
绕开 faster-whisper 自带 decode_audio 与 av19 的 `metadata_errors` 不兼容问题。
"""
from __future__ import annotations

import av
import numpy as np

TARGET_SR = 16000


def decode_16k_mono(path: str) -> np.ndarray:
    """解码为 float32 [-1, 1]，16000Hz，单声道。"""
    with av.open(path) as container:
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="flt", layout="mono", rate=TARGET_SR)
        chunks: list[np.ndarray] = []
        for frame in container.decode(stream):
            for out in resampler.resample(frame):
                chunks.append(out.to_ndarray().reshape(-1))
        for out in resampler.resample(None):
            chunks.append(out.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32)


def pcm16_bytes_to_float32(buf: bytes) -> np.ndarray:
    """浏览器端送来的 Int16 小端 PCM → float32"""
    ints = np.frombuffer(buf, dtype="<i2")
    return (ints.astype(np.float32) / 32768.0)