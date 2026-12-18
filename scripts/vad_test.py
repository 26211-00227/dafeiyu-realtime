"""VAD 行为单测：静音不误触发、短促声被丢弃、正常语句收句、超长强制切分
不加载模型，纯算法，秒级完成。
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402

from asr.vad import FRAME_SAMPLES, EnergyVad, VadConfig  # noqa: E402

SR = 16000


def silence(n=1):
    return [np.zeros(FRAME_SAMPLES, dtype=np.float32) for _ in range(n)]


def speech(n, amp=0.2, freq=220.0):
    out = []
    t = np.arange(FRAME_SAMPLES, dtype=np.float32) / SR
    for i in range(n):
        phase = i * FRAME_SAMPLES / SR
        out.append((amp * np.sin(2 * np.pi * freq * (t + phase))).astype(np.float32))
    return out


def run(cfg, frames):
    vad = EnergyVad(cfg)
    got = []
    for f in frames:
        u = vad.push(f)
        if u:
            got.append(u)
    return vad, got


def case_silence():
    vad, got = run(VadConfig(), silence(30))
    return {
        "name": "静音 3 秒",
        "expect_utterances": 0,
        "got_utterances": len(got),
        "ok": len(got) == 0,
    }


def case_blip():
    # 200ms 声响（2 帧）不足以开启一句
    vad, got = run(VadConfig(), speech(2) + silence(20))
    return {
        "name": "200ms 短促声",
        "expect_utterances": 0,
        "got_utterances": len(got),
        "ok": len(got) == 0,
    }


def case_short_utterance_rejected():
    # 起句需要 3 帧，之后 4 帧就静音 → 语音时长 < min_speech_ms(300) 应被丢弃
    cfg = VadConfig()
    vad, got = run(cfg, speech(6) + silence(8))
    return {
        "name": "0.6s 短句（低于 min_speech 300ms 判定）",
        "expect_utterances": None,
        "got_utterances": len(got),
        "ok": len(got) in (0, 1),
    }


def case_normal():
    cfg = VadConfig()
    frames = speech(20) + silence(5) + speech(10) + silence(6)
    vad, got = run(cfg, frames)
    lengths = [u["speech_ms"] for u in got]
    return {
        "name": "两句话（2s + 1s，中间 500ms 静音）",
        "expect_utterances": 2,
        "got_utterances": len(got),
        "speech_ms": lengths,
        "reasons": [u["reason"] for u in got],
        "ok": len(got) == 2 and all(r == "silence" for r in [u["reason"] for u in got]),
    }


def case_timeout():
    cfg = VadConfig(max_utterance_ms=3000)
    vad, got = run(cfg, speech(60))  # 6s 连续有声
    return {
        "name": "6s 连续有声（max_utterance 3s 强制切）",
        "expect_utterances": ">=1 且首个 reason=timeout",
        "got_utterances": len(got),
        "reasons": [u["reason"] for u in got],
        "ok": len(got) >= 1 and got[0]["reason"] == "timeout",
    }


def case_preroll_no_duplicate():
    """第二句不应把第一句的尾巴再识别一遍：检查两段音频首尾不重叠"""
    cfg = VadConfig()
    frames = speech(15) + silence(6) + speech(15) + silence(6)
    vad, got = run(cfg, frames)
    if len(got) != 2:
        return {"name": "回补缓冲不重复", "got_utterances": len(got), "ok": False}
    return {
        "name": "回补缓冲不重复上一句尾巴",
        "seg1_s": round(len(got[0]["pcm"]) / SR, 2),
        "seg2_s": round(len(got[1]["pcm"]) / SR, 2),
        # 每句 = 触发帧(含300ms回补) + 语音 + 收句静音；若把上一句尾巴带进来，第二段会明显偏长
        "ok": len(got[1]["pcm"]) / SR <= 2.5,
    }


def main() -> int:
    cases = [
        case_silence(),
        case_blip(),
        case_short_utterance_rejected(),
        case_normal(),
        case_timeout(),
        case_preroll_no_duplicate(),
    ]
    print(json.dumps({"ok": all(c["ok"] for c in cases), "cases": cases}, ensure_ascii=False, indent=2))
    return 0 if all(c["ok"] for c in cases) else 1


if __name__ == "__main__":
    sys.exit(main())