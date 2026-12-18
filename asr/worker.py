"""ASR 常驻进程（sidecar）：Node 服务通过 stdio 喂 PCM 帧，这边吐 VAD 事件和识别文本。

协议（逐行 JSON，UTF-8）：
  Node → Python
    {"type":"config","model":"base","lang":"zh","silenceMs":400}
    {"type":"audio","seq":12,"pcm":"<base64 Int16LE>"}   浏览器 100ms 帧
    {"type":"reset"}                                     清空 VAD 缓冲
    {"type":"ping"}
  Python → Node
    {"type":"ready","model":"base","loadSeconds":1.2}
    {"type":"vad","event":"start"|"end","seq":12}
    {"type":"asr_final","seq":12,"text":"...","speechMs":1600,"asrSeconds":0.7,"rtf":0.44}
    {"type":"asr_empty","seq":12}
    {"type":"pong"}
    {"type":"error","message":"..."}
"""
from __future__ import annotations

import base64
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402

from asr.audio_decode import pcm16_bytes_to_float32  # noqa: E402
from asr.engine import AsrEngine  # noqa: E402
from asr.vad import EnergyVad, VadConfig  # noqa: E402

OUT = sys.stdout


def emit(obj: dict) -> None:
    OUT.write(json.dumps(obj, ensure_ascii=False) + "\n")
    OUT.flush()


# 中文/英文句末标点：只有出现这些才算“一句说完了”，否则把下一段接上
END_PUNCT = "。！？!?…~～"


def main() -> int:
    model = os.environ.get("ASR_MODEL", "base")
    lang = os.environ.get("ASR_LANG", "zh")
    silence_ms = int(os.environ.get("VAD_SILENCE_MS", "400"))

    engine = AsrEngine(model, lang)
    t0 = time.time()
    engine.load()
    emit({"type": "ready", "model": model, "lang": lang, "loadSeconds": round(time.time() - t0, 2)})

    vad = EnergyVad(VadConfig(end_silence_ms=silence_ms))
    pending_text = ""      # 没说完的句子先攒着
    last_seq = 0
    utt_start_ts: float | None = None

    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            emit({"type": "error", "message": "bad json"})
            continue

        kind = msg.get("type")

        if kind == "audio":
            last_seq = int(msg.get("seq") or last_seq + 1)
            pcm_bytes = base64.b64decode(msg.get("pcm") or "")
            frame = pcm16_bytes_to_float32(pcm_bytes)
            if frame.size == 0:
                continue
            was_in_speech = vad.st.in_speech
            utt = vad.push(frame)
            if not was_in_speech and vad.st.in_speech:
                utt_start_ts = time.time()
                emit({"type": "vad", "event": "start", "seq": last_seq})
            if utt:
                r = engine.transcribe(utt["pcm"])
                emit({"type": "vad", "event": "end", "seq": last_seq, "speechMs": utt["speech_ms"]})
                if not r.text:
                    emit({"type": "asr_empty", "seq": last_seq})
                    continue
                pending_text = (pending_text + r.text).strip()
                # 等一个句末标点；等不到就把 buffered 继续挂着（最多挂 2 段）
                if not pending_text or pending_text[-1] not in END_PUNCT and len(pending_text) < 60:
                    if vad.st.utterance_count and utt["reason"] == "silence":
                        # 短暂停顿：先不吐给上层，等下一段拼完整
                        continue
                emit({
                    "type": "asr_final",
                    "seq": last_seq,
                    "text": pending_text,
                    "segmentText": r.text,
                    "speechMs": utt["speech_ms"],
                    "asrSeconds": r.asr_seconds,
                    "rtf": r.rtf,
                    "totalMs": round((time.time() - utt_start_ts) * 1000) if utt_start_ts else None,
                    "reason": utt["reason"],
                })
                pending_text = ""
                utt_start_ts = None

        elif kind == "reset":
            vad = EnergyVad(VadConfig(end_silence_ms=silence_ms))
            pending_text = ""
            utt_start_ts = None
            emit({"type": "reset_ok"})

        elif kind == "config":
            if msg.get("model") and msg["model"] != engine.model_size:
                model = msg["model"]
                engine = AsrEngine(model, msg.get("lang") or lang)
                engine.load()
            if msg.get("silenceMs"):
                silence_ms = int(msg["silenceMs"])
                vad.cfg.end_silence_ms = silence_ms
            emit({"type": "config_ok", "model": engine.model_size, "silenceMs": silence_ms})

        elif kind == "ping":
            emit({"type": "pong"})

        elif kind == "shutdown":
            break

    return 0


if __name__ == "__main__":
    sys.exit(main())