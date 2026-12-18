"""TTS 常驻进程（sidecar）：用免费 edge-tts 合成，按句返回 mp3 + 词边界（给第 6 步口型用）

协议（逐行 JSON，UTF-8）：
  Node → Python
    {"type":"config","voice":"zh-CN-XiaoyiNeural","rate":"+0%","pitch":"+0Hz"}
    {"id":1,"text":"要说的话"}
    {"type":"ping"}
  Python → Node
    {"type":"ready","voice":"...","importMs":320}
    {"id":1,"type":"start"}
    {"id":1,"type":"audio","b64":"<mp3 base64>","bytes":12345,"ms":520,"marks":[{"t":0,"d":180,"w":"你好"}]}
    {"id":1,"type":"error","message":"..."}
    {"type":"pong"}
"""
from __future__ import annotations

import asyncio
import base64
import json
import os
import sys
import time

import edge_tts

OUT = sys.stdout
VOICE = os.environ.get("TTS_VOICE", "zh-CN-XiaoyiNeural")
RATE = os.environ.get("TTS_RATE", "+8%")
PITCH = os.environ.get("TTS_PITCH", "+0Hz")


def emit(obj: dict) -> None:
    OUT.write(json.dumps(obj, ensure_ascii=False) + "\n")
    OUT.flush()


async def synth(text: str, voice: str, rate: str, pitch: str) -> tuple[bytes, list[dict]]:
    comm = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    audio = bytearray()
    marks: list[dict] = []
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
        elif chunk["type"] in ("WordBoundary", "SentenceBoundary"):
            marks.append({
                "t": int(chunk.get("offset", 0) / 10000),      # 100ns → ms
                "d": int(chunk.get("duration", 0) / 10000),
                "w": chunk.get("text", ""),
            })
    return bytes(audio), marks


def main() -> int:
    t_import = time.time()
    emit({"type": "ready", "voice": VOICE, "rate": RATE, "importMs": int((time.time() - t_import) * 1000)})

    voice, rate, pitch = VOICE, RATE, PITCH
    loop = asyncio.new_event_loop()

    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            emit({"type": "error", "id": None, "message": "bad json"})
            continue

        if msg.get("type") == "config":
            voice = msg.get("voice") or voice
            rate = msg.get("rate") or rate
            pitch = msg.get("pitch") or pitch
            emit({"type": "config_ok", "voice": voice, "rate": rate, "pitch": pitch})
            continue
        if msg.get("type") == "ping":
            emit({"type": "pong"})
            continue
        if msg.get("type") == "shutdown":
            break

        rid = msg.get("id")
        text = (msg.get("text") or "").strip()
        if not text:
            emit({"id": rid, "type": "error", "message": "empty text"})
            continue

        emit({"id": rid, "type": "start", "text": text})
        t0 = time.time()
        try:
            # Change cadence slightly per sentence, preserving custom base rate and pitch.
            playful = any(word in text for word in ("哈哈", "太好了", "好呀", "！"))
            gentle = any(word in text for word in ("辛苦", "累了", "休息", "晚安"))
            delta = 4 if playful else -10 if gentle else 0
            speed = f"{int(rate.rstrip('%')) + delta:+d}%"
            tone = f"{int(pitch.removesuffix('Hz')) + (5 if playful else -3 if gentle else 0):+d}Hz"
            audio, marks = loop.run_until_complete(synth(text, voice, speed, tone))
        except Exception as exc:  # noqa: BLE001
            emit({"id": rid, "type": "error", "message": f"{type(exc).__name__}: {exc}"})
            continue
        ms = int((time.time() - t0) * 1000)
        emit({
            "id": rid,
            "type": "audio",
            "b64": base64.b64encode(audio).decode("ascii"),
            "bytes": len(audio),
            "ms": ms,
            "chars": len(text),
            "marks": marks,
        })

    return 0


if __name__ == "__main__":
    sys.exit(main())