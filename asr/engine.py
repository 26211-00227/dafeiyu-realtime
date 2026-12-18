"""faster-whisper 封装：懒加载 + 单例 + 计时，模型缓存默认放项目 data/.cache"""
from __future__ import annotations

import os
import time
from pathlib import Path
from dataclasses import dataclass

import numpy as np

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parents[1] / "data" / ".cache" / "hf"))
os.environ.setdefault("HF_HUB_CACHE", str(Path(os.environ["HF_HOME"]) / "hub"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

DEFAULT_MODEL = os.environ.get("ASR_MODEL", "base")
DEFAULT_LANG = os.environ.get("ASR_LANG", "zh")
# 提示词能给 base 模型戴“紧箍”：实测同样音频下「大肥宇/教护」→「大肥鱼/交互」
DEFAULT_PROMPT = os.environ.get(
    "ASR_PROMPT",
    "以下是普通话对话。大肥鱼、白璃、比个心、托腮、跳个舞、挥挥手、飞吻、拜拜、语音助手。",
)


DEFAULT_THREADS = int(os.environ.get("ASR_THREADS", "4"))


@dataclass
class AsrResult:
    text: str
    lang: str
    duration: float
    asr_seconds: float
    rtf: float


class AsrEngine:
    def __init__(self, model_size: str = DEFAULT_MODEL, lang: str = DEFAULT_LANG, threads: int | None = None,
                 prompt: str | None = None) -> None:
        self.model_size = model_size
        self.lang = lang
        self.threads = DEFAULT_THREADS if threads is None else threads
        self.prompt = DEFAULT_PROMPT if prompt is None else prompt
        self._model = None
        self.load_seconds = 0.0

    def load(self) -> None:
        if self._model is not None:
            return
        from faster_whisper import WhisperModel  # 延迟 import，避免无谓开销
        t0 = time.time()
        self._model = WhisperModel(self.model_size, device="cpu", compute_type="int8",
                                   cpu_threads=self.threads)
        self.load_seconds = time.time() - t0

    def transcribe(self, pcm: np.ndarray, lang: str | None = None) -> AsrResult:
        """pcm: float32 16kHz 单声道"""
        self.load()
        assert self._model is not None
        dur = len(pcm) / 16000.0
        t0 = time.time()
        segments, info = self._model.transcribe(
            pcm.astype(np.float32),
            language=lang or self.lang,
            beam_size=1,
            condition_on_previous_text=False,
            without_timestamps=True,
            temperature=0.0,
            initial_prompt=self.prompt or None,
            no_speech_threshold=0.6,        # 判为"没人说话"时直接丢弃，抑制气泡音幻觉
            log_prob_threshold=-1.0,
            compression_ratio_threshold=2.4,
        )
        text = "".join(s.text for s in segments).strip()
        text = clean_text(text)
        cost = time.time() - t0
        return AsrResult(
            text=text,
            lang=getattr(info, "language", "") or (lang or self.lang),
            duration=round(dur, 3),
            asr_seconds=round(cost, 3),
            rtf=round(cost / dur, 3) if dur else 0.0,
        )


def clean_text(text: str) -> str:
    """过滤 whisper 在噪声/静音上的典型幻觉（单字疯狂重复、"谢谢观看"之类）"""
    if not text:
        return ""
    # 同一个字连续重复 8 次以上
    for ch in set(text):
        if ch.strip() and text.count(ch) >= 8 and len(set(text.replace(ch, ""))) <= 2:
            return ""
    if text.replace(" ", "") in {"谢谢观看", "谢谢大家观看", "字幕由", "请不吝点赞"}:
        return ""
    return text