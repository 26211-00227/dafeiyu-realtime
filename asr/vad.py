"""本地 VAD：能量 + 自适应噪声底，判定「一句说完」
不依赖模型、不联网，延迟可控（默认 300ms 静音收句）。
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

FRAME_MS = 100          # 与前端 AudioWorklet 的 100ms 帧对齐
SR = 16000
FRAME_SAMPLES = SR * FRAME_MS // 1000  # 1600


@dataclass
class VadConfig:
    frame_ms: int = FRAME_MS
    start_voiced_frames: int = 3      # 连续 3 帧(300ms)有语音才开始一句
    end_silence_ms: int = 400         # 静音 400ms 判用户说完
    min_speech_ms: int = 300          # 太短的丢弃（咳嗽/敲键盘）
    max_utterance_ms: int = 20000     # 一句话最长 20s，超时强切
    speech_ratio: float = 3.0         # 高于噪声底 3 倍算有语音
    abs_floor: float = 0.004          # 绝对下限，避免安静环境把底噪当语音
    preroll_frames: int = 3           # 起句前回补 300ms，防止吞掉字头


@dataclass
class VadState:
    noise_floor: float = 0.01
    ring: list = field(default_factory=list)
    voiced_run: int = 0
    in_speech: bool = False
    buf: list = field(default_factory=list)
    speech_ms: int = 0
    silence_ms: int = 0
    utterance_count: int = 0


class EnergyVad:
    def __init__(self, cfg: VadConfig | None = None) -> None:
        self.cfg = cfg or VadConfig()
        self.st = VadState()
        self.end_silence_ms = 0

    # ---- 内部 ----
    def _is_voiced(self, rms: float) -> bool:
        thr = max(self.st.noise_floor * self.cfg.speech_ratio, self.cfg.abs_floor)
        return rms > thr

    def _update_floor(self, rms: float, voiced: bool) -> None:
        # 只在非语音时更新噪声底（指数平滑）
        if not voiced:
            self.st.noise_floor = 0.98 * self.st.noise_floor + 0.02 * rms

    # ---- 对外 ----
    def push(self, frame: np.ndarray) -> dict | None:
        """喂一个 100ms 帧（float32, 1600 点）。
        返回 None 表示还没成句；
        返回 {"pcm": np.ndarray, "speech_ms": int, "reason": "silence"|"timeout"} 表示一句结束。
        """
        cfg = self.cfg
        rms = float(np.sqrt(np.mean(frame * frame)) + 1e-12)
        voiced = self._is_voiced(rms)

        if not self.st.in_speech:
            # 回补缓冲：保留起句前的原始帧（含触发那几帧语音），否则会吞掉字头
            self.st.ring.append(frame)
            if len(self.st.ring) > cfg.preroll_frames:
                self.st.ring.pop(0)
            self.st.voiced_run = self.st.voiced_run + 1 if voiced else 0
            self._update_floor(rms, voiced)
            if self.st.voiced_run >= cfg.start_voiced_frames:
                self.st.in_speech = True
                self.st.buf = list(self.st.ring)
                self.st.speech_ms = len(self.st.buf) * cfg.frame_ms
                self.st.silence_ms = 0
                self.st.ring = []
            return None

        self.st.buf.append(frame)
        self.st.speech_ms += cfg.frame_ms
        self.st.silence_ms = 0 if voiced else self.st.silence_ms + cfg.frame_ms

        if self.st.silence_ms >= cfg.end_silence_ms:
            return self._finish("silence")
        if self.st.speech_ms >= cfg.max_utterance_ms:
            return self._finish("timeout")
        return None

    def _finish(self, reason: str) -> dict | None:
        pcm = np.concatenate(self.st.buf) if self.st.buf else np.zeros(0, dtype=np.float32)
        speech_ms = self.st.speech_ms - self.st.silence_ms
        self.st.in_speech = False
        self.st.buf = []
        self.st.ring = []          # 关键：清掉回补缓冲，避免上一句的旧帧被下一句重复识别
        self.st.speech_ms = 0
        self.st.silence_ms = 0
        self.st.voiced_run = 0
        if speech_ms < self.cfg.min_speech_ms:
            return None
        self.st.utterance_count += 1
        return {"pcm": pcm, "speech_ms": speech_ms, "reason": reason, "index": self.st.utterance_count}