"""麦克风硬件自检：录 2 秒默认输入设备，报告电平与设备信息（不依赖浏览器）"""
import json
import sys
import time

import numpy as np
import sounddevice as sd


def main() -> int:
    info = sd.query_devices()
    inputs = [
        {
            "index": i,
            "name": d["name"],
            "channels": d["max_input_channels"],
            "default_sr": int(d["default_samplerate"]),
        }
        for i, d in enumerate(info)
        if d["max_input_channels"] > 0
    ]
    try:
        default_in = sd.default.device[0]
    except Exception:
        default_in = None

    seconds, rate = 2.0, 16000
    t0 = time.time()
    rec = sd.rec(int(seconds * rate), samplerate=rate, channels=1, dtype="int16")
    sd.wait()
    elapsed = time.time() - t0

    x = rec[:, 0].astype(np.float32) / 32768.0
    rms = float(np.sqrt(np.mean(x * x)))
    peak = float(np.max(np.abs(x))) if x.size else 0.0
    dbfs = 20 * np.log10(rms + 1e-12)

    print(
        json.dumps(
            {
                "ok": bool(x.size and (peak > 0)),
                "audio_inputs": inputs,
                "default_input_index": default_in,
                "recording": {
                    "seconds": round(elapsed, 2),
                    "samples": int(x.size),
                    "sample_rate": rate,
                    "rms": round(rms, 5),
                    "peak": round(peak, 5),
                    "dbfs": round(float(dbfs), 1),
                    "silent": bool(rms < 0.0005),
                },
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())