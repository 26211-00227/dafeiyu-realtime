# 大肥鱼 · 网页版实时语音交互（方案A）

本地 faster-whisper 负责语音识别，LLM 支持 DeepSeek 或本地 mock，TTS 支持 Edge 或系统语音。

## 在 Windows 解压后运行

安装 Node.js 22 和 Python 3.14。在解压目录执行：

```powershell
npm.cmd ci
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\start.bat
```

默认访问 `http://127.0.0.1:8765`。若原项目正在使用这个端口，请先修改**新副本** `.env` 的 `PORT`。也可用 `npm.cmd run server` 前台启动，按 Ctrl+C 停止；启动器启动的副本可双击 `stop.bat` 停止。`LLM_API_KEY` 留空时使用本地 mock；首次使用 faster-whisper 可能需下载模型。

原录音和测试输出不随包。普通麦克风不依赖样例。如需 `/test.wav`、`?selftest=asr` 或 CLI 默认样例，用固定文本合成（edge-tts 需联网）：

```powershell
.\.venv\Scripts\python.exe -m edge_tts --voice zh-CN-XiaoyiNeural --text "你好，这是一段合成的语音识别测试。请检查字幕是否正常显示。" --write-media data\asr_fixture.mp3
.\.venv\Scripts\python.exe scripts\to_wav16k.py data\asr_fixture.mp3 data\asr_fixture.wav
```

`data/` 仅保留三张审核后的立绘。`scripts/split_layers.py` 默认使用附带的网页版立绘；`scripts/make_mouth_patch.py` 需设置 `AVATAR_SOURCE` 指向原尺寸立绘，项目目录之外的原图不随包。

Live2D 模型与许可说明保留。源目录缺少索引引用的可选 `Hiyori.userdata3.json`，此副本移除了无效引用。分享素材前请核对 `web/assets/live2d/LICENSE-README.txt` 及所列官方条款。

## 当前进度

- [x] **第 1 步：环境与账号骨架**
  - 最小后端：`server/server.mjs`（HTTP 静态 + `/health` + `ws://127.0.0.1:8765/ws` 回声，15s 心跳，空闲 5 分钟才断）
  - 最小前端：`web/`（左形象占位 / 右字幕区 / 底部麦克风状态，WS 自动重连）
  - 冒烟测试通过：`scripts/ws_smoke.mjs` → open/hello/ready/echo/pong/audio_ack 全绿
- [x] **第 2 步：麦克风采集 + 回声播放**
  - `web/pcm-worklet.js`：AudioWorklet 把输入切成 **1600 采样 / 100ms / 16bit / 单声道** 帧
  - `web/app.js`：AudioContext 固定 16kHz（Chrome 自动重采样），帧走 WS 二进制推给后端；本地同时攒帧编码 WAV 回放
  - 后端 `server.mjs`：解 Int16 帧算 rms/peak，每 5 帧回一次 `audio_metric`，`audio_summary` 回累计帧数/秒数
  - 自检模式 `?selftest=1`：用 220Hz 正弦 + 音量包络代替麦克风，无需真人说话即可验证整链
  - **实测（浏览器内）**：29 帧 / 2.90s / 92800 字节，末帧 rms=0.206，WAV 90.7KB，回放正常结束
  - **实测（服务端算法）**：`scripts/audio_math_test.mjs` 送 440Hz/0.5 幅度 → 测到 rms 0.3535（理论 0.3536）、peak 0.5、10 帧/1.00s，全绿
- [x] **第 3 步：本地语音识别（faster-whisper + 自研 VAD）**
  - `asr/audio_decode.py`：PyAV 解码任意音频 → 16k 单声道 float32（绕开 faster-whisper 自带 decode 与 av19 的 `metadata_errors` 不兼容）
  - `asr/vad.py`：能量 + 自适应噪声底 VAD，100ms 帧，连续 3 帧判起句、静音 400ms 收句、`min_speech 300ms` 丢杂音、`max_utterance 20s` 强切、起句回补 300ms 防吞字头（收句时清空回补缓冲，避免上一句尾巴被重复识别）
  - `asr/engine.py`：faster-whisper 封装（int8/CPU，`initial_prompt` 戴紧箍）
  - `asr/worker.py`：Python 常驻 sidecar，stdio 逐行 JSON（audio/ping/reset/config），Node 端 spawn 并转发
  - `server/server.mjs`：二进制帧同时喂 ASR；`/health` 里带 ASR 状态；worker 挂了按 1s→15s 退避重启
  - 前端：`vad start` 亮光环、`asr_final` 出字幕行、状态栏显示 RTF
  - **基准（7.25s 音频，int8/CPU）**：tiny RTF 0.16（错字多）、base RTF 0.19–0.26（默认）、small RTF 0.77–1.0（几乎全对但延迟 3s+）；线程 4/6/8 实测无差别（1.38s→1.41s），默认 4
  - **VAD 单测** `scripts/vad_test.py`：静音 3s 不误触发、200ms 短促声丢弃、两句话正确切分、连续有声按 3s 强切、回补不重复——6 项全绿
  - ⚠️ 教训：**不要同时加载多个模型做对比**（曾一次性建 4 个 WhisperModel，叠加 sidecar 里那个，把 16G 内存和 CPU 打满，机器直接硬崩，见下条硬件事件）
- [x] **第 4 步：接大模型（DeepSeek 流式）**
  - `server/env.mjs`：极简 .env 加载器（零依赖，不覆盖已有环境变量）
  - `server/llm.mjs`：`streamChat()` 抽象——有 `LLM_API_KEY` 走 DeepSeek `/chat/completions` SSE 流；没有 key 自动降级成本地 mock（逐字吐，链路照样能测）
  - `server.mjs`：WS 新增 `ask` / `llm_status`；`llm_start` / `llm_delta` / `llm_done`（带 `firstTokenMs`、`totalMs`、`provider`）回推；每连接保留最近 10 条上下文
  - 前端：识别完自动提问（可关），回答区逐字流式显示，状态栏显示首字/总耗时
  - 人设 prompt：口语化、1–2 句、≤60 字（为第 5 步 TTS 做准备）
  - 说明：这一步不加载任何本地模型，只发 HTTPS 请求，机器负载比第 3 步更低
- [x] **第 5 步：流式 TTS + 播放队列**
  - `tts/worker.py`：edge-tts 常驻进程（免费、音色自然），逐行 JSON，返回 mp3 + 词边界（给第 6 步口型）
  - `tts/sapi_worker.ps1`：Windows 自带 SAPI 版本（离线、单句 40~90ms），ASCII-only 源码 + UTF-8 管道（PS 5.1 读无 BOM 中文会乱码报错）
  - `server/tts.mjs`：引擎抽象（`TTS_ENGINE=edge|sapi`）、串行队列、超时与退出重启
  - `server.mjs`：LLM 流式文本按标点切句（无标点时按逗号/22 字强切）→ 逐句合成 → `tts_audio` 推给前端；每次提问 `gen+1` 让旧音频作废（最基础的打断）
  - 前端三种语音模式可选：**系统·本地音（慧慧）/ 系统·自然音（晓晓·晓伊）/ 云端 edge**；浏览器 `speechSynthesis` 走 `AudioContext` 队列播放服务端 mp3
  - **实测**：
    - 云端 edge：单句合成 2.1–2.7s，首段音频 3.1–3.3s（可用但偏慢）
    - 系统·本地音（Huihui）：起声 **262ms**，端到端「提问→出声」**925ms**（LLM 首字 699ms + 本地音 226ms）
    - 系统·自然音（Xiaoxiao/晓伊 Online）：冷启动 2.6s、预热后 0.4–1.3s
  - ⚠️ 沙箱限制：node 拉起的子进程拿不到 SAPI 语音（`No voice installed ... security setting`），所以本机 TTS 走浏览器 speechSynthesis；`sapi` 引擎留给"手动在沙箱外启动服务"的场景
- [x] **第 6 步：2D 形象 + 口型 + 眨眼**
  - `web/assets/avatar.jpg`：立绘（原图 1728×2304 → 网页版 864×1152，170KB）
  - `web/avatar.js`：canvas 渲染层，纯前端做局部形变，不依赖切图
    - 口型：把**下唇及以下**按音量向下推（0~0.55 唇高），中间填口腔暗影 + 一条牙齿高光；上唇保持不动，避免整张嘴被拉伸
    - 眨眼：把眼部区域纵向压扁到 4%，再压一条肤色眼皮；2.4~6 秒随机一次
    - 状态：`idle / listening / thinking / speaking`，配呼吸浮动、说话时头部轻颤、边缘光环脉冲（听=绿、想=黄、说=蓝）
  - 驱动：服务端 mp3 走 `AnalyserNode` 取 RMS；系统语音拿不到音量，改用 `utterance.onboundary`（每个字/词打一节拍）
  - **实测**（7 秒采样 78 次）：说话期间嘴型幅度 0.12~0.82 波动、27 帧处于张口态、眨眼峰值 0.99、状态机 `thinking → speaking → idle` 正常
- [x] **第 7 步：打断（barge-in）与状态机**
  - 前端状态机 `idle → listening → thinking → speaking`，转移表写在 `TRANSITIONS` 里，越界转移会被拦下并记日志
  - 打断：她说话时 VAD 一检测到你开口 → `bargeIn()`：停播、清队列、`speechSynthesis.cancel()`、给服务端发 `interrupt`，状态回到 `listening`
  - 服务端 `interrupt`：`speaker.gen += 1` 作废该连接所有未发出的 TTS 片段，同时 `abort` 正在进行的 LLM 流
  - 半双工门控：她在说话时把喂给 ASR 的能量门限抬到 `rms ≥ 0.045`，只放行明显更响的真人语音，避免把自己的回声当输入（浏览器端已开 `echoCancellation`，这是第二层）
  - 播完自动回到 `listening`（若麦克风还在录），否则回 `idle`
  - **实测**：4.2s 时状态 `speaking / playing=true`，调 `__app.bargeIn()` 后 → 服务端回 `interrupted`、`playing=false`、状态 `speaking → listening`、标签变「在听」，不再被拉回 idle
  - 调试口：控制台 `__app.bargeIn()` / `__app.getState()`
- [x] **第 8 步：稳定性与自愈**
  - 应用层心跳：15s 一次 ping，`pong` 超过 60s 未回主动断开触发重连；rtt > 800ms 记告警
  - 断线重连：指数退避（0.8s → 30s 上限），重连后**自动恢复现场**（重发 `asr_status` / `llm_status` / 当前 state / 录制中的 `asr_on`，并冲掉积压的音频 outbox）
  - 自愈：ASR worker 与 TTS worker 都有退出钩子 + 1s→8s 退避重启；`/health` 暴露 `counters.asrRestarts / llmErrors / ttsErrors / turns` 与 `rssMB`
  - 超时与降级：LLM 25s 硬超时 → 自动降级话术（"网络有点卡，你再说一遍"）；TTS 失败 → 该轮改用浏览器系统音继续播（`ttsDegraded`）；ASR 掉线 → 页面提示并等待重启
  - **实测（温和压测 8 轮 / 约 30 秒）**：0 超时、0 断线、rss 48MB → 51MB（+3MB），8 轮全部有回答
  - **实测（自愈）**：手动 kill 掉所有 python worker → 日志出现 `worker 退出` → 两个引擎都自动拉起，`asr.ready=true`、`tts.ready=true`，计数 `asrRestarts=1`
  - **实测（断线重连）**：重启 node 服务两次，页面自动重连回「已连接本地后端」、绿点恢复，未刷新页面
- [x] **第 9 步：一键启动 / 开机自启**
  - `start.bat`（→ `start.ps1`）：查端口 → 缺依赖自动 npm install → 隐藏窗口拉起后端 → 轮询 `/health` 最多 20s → 打开页面；`-NoBrowser` 只启动不开浏览器
  - `stop.bat`（→ `stop.ps1`）：先读 `data\server.pid` 精确停，再按命令行兜底匹配（不用 `Stop-Process -Name node`，避免误杀 DSH 自己）
  - `install-autostart.bat` / `uninstall-autostart.bat`：在「启动」文件夹放/删快捷方式（`start.bat -NoBrowser`，最小化运行）
  - 注意：PowerShell 5.1 只认 UTF-8 BOM，无 BOM 的中文脚本会被当 ANSI 解析并报 Missing terminator —— 四个 .ps1 均已转为带 BOM
  - **实测**：stop 立即释放端口并清 PID 文件；模拟双击 start 12s 内就绪；**关掉启动器窗口后端仍在跑**；不带 -NoBrowser 时浏览器进程 17→32（页面自动打开）；自启快捷方式 target=`start.bat` args=`-NoBrowser` 已核对
  - 上传音频试识别（追加）：页面「📁 上传音频试识别」→ 任意格式（wav/mp3/m4a/ogg）浏览器解码 → OfflineAudioContext 重采样 16k 单声道 → 走同一条 ASR 链路（`streamFileToAsr()`），用于绕开"麦克风权限/设备"这一层做验证

## 成本策略（用户要求：能用免费/低成本就不用付费）

| 环节 | 现在用 | 花钱备选 | 备注 |
|---|---|---|---|
| TTS | **edge-tts（免费，无需 key）** | 火山/豆包音色 | 先跑通，音色不满意再换 |
| ASR | 本地 faster-whisper small/base（免费）或各家免费额度 | 阿里/腾讯实时 ASR | 先离线短包试通，别买大套餐 |
| LLM | DeepSeek `deepseek-chat`（有缓存命中折扣） | — | 控制上下文只留最近 3–5 轮 |

## 环境坑（已绕过，记下来免得再踩）

- 清华 PyPI 镜像查不到 `edge-tts`（返回 none）→ 用官方 `--index-url https://pypi.org/simple` 装成功。
- `registry.npmmirror.com` 连接超时；`nodejs.org`、`pypi.org`、`api.deepseek.com` 可直连。

## 还需要用户提供的

1. **LLM key**（DeepSeek）：`LLM_API_KEY` —— 没有也能先跑“本地回声 + 免费 TTS”的假对话。
2. 麦克风授权：浏览器首次会弹窗，需要点一次「允许」。
3. 耳机（调试时避免回声啸叫）。

## 方案C：分层微动作（2026-11-18 追加）
- `scripts/split_layers.py`：从单张立绘半自动切出 `head` / `hair_l` / `hair_r` 三块（椭圆 + 内侧渐变羽化），输出 `web/assets/layers/*.webp` + `layers.json`（含各层归一化位置与锚点）；整图先缩到 864 宽，三块合计 **186KB**
- `web/avatar.js`：渲染顺序 base → 头部层（绕颈部锚点微旋转，嘴型/眨眼在同一变换里做，避免嘴和脸脱节）→ 左右发梢（各自绕上部锚点微旋）
- 微动作参数：呼吸 `sin(t/1500)*2.8px`；说话点头 `sin(t/130)*2.4*音量`；头部微转 `±0.02rad + 说话 ±0.032rad*音量`；发梢 `±4px + 说话 ±3.2*音量`；`nod()` 一次性点头脉冲（`e^{-t/220}` 衰减，900ms 内有效）
- 触发：`asr_final` → `nod(1.1)`（听到你说完点一下头）；`llm_start` → `nod(0.6)`
- **实测**：说话中 `amplitude 0→0.9`、`headRot -0.032~0.042 rad（约 ±2.3°）`、`hairSway -1.5~6.4px`；`nod()` 后 600ms 内 rot 从 0.042 衰减到 0.017；截图无接缝（旋转角度小 + 羽化掩膜）
- 性能：每帧多 3 次 `drawImage`，无新增进程；后端 rss 仍 45MB 级
- 局限：只有头部/发梢能动，做不到抬手、转身、侧身——那需要完整拆层或 Live2D 绑骨（方案B）

## 方案G：Live2D（2026-11-18 追加，替换掉方案C 的贴片形变）
- 模型：**桃瀬ひより（Hiyori）**，Live2D Inc. 官方示例数据，取自官方示例仓库 `Live2D/CubismWebSamples`
- 运行时：`web/vendor/` 下三个文件 —— `live2dcubismcore.min.js`（官方分发）、`pixi.min.js`（MIT）、`pixi-live2d-display-cubism4.min.js`（MIT）
- 渲染：`web/live2d.js` —— PIXI Application + Live2DModel，上半身取景（scale = 容器高×1.9 / 模型高，anchor 顶部居中）
- 驱动：音量 → `ParamMouthOpenY`（×1.35 上限 1）；说话 → `ParamAngleX/Y/Z` 微摆 + 点头脉冲；思考/倾听 → `ParamEyeBallX/Y`；眨眼交给模型自带 EyeBlink
- 关键坑：参数必须在 `coreModel.update()` **之前**写入，否则被模型自带 motion/物理覆盖 —— 做法是包一层 `cm.update = function(){ 写参数; return orig(...) }`
- 兜底：Live2D 加载失败自动退回第 6 步的 canvas 贴片版（`avatar.js`）
- 版权：页面页脚固定显示 “This content uses sample data owned and copyrighted by Live2D Inc.”；`web/assets/live2d/LICENSE-README.txt` 存了来源、条款链接与限制摘要
- **实测**：模型 2.5MB / 纹理 2 张；说话时 `ParamMouthOpenY` 在 0~1 间跳动（13/50 帧张口）、`ParamAngleZ` 随动作摆动；首字到出声不变（仍是 0.3~0.7s）
- 说明：这一步不加载任何本地模型，WebGL 由核显渲染，CPU/内存开销与之前持平
- 点触互动（追加）：`live2d.js` 在 pixi canvas 上监听 `pointerdown` → `model.hitTest()` 命中 Body 才响应 → 播放模型自带 `TapBody` 动作 + 一次性点头；`app.js` 再补一句随机短话（哎？/嗯？你戳我干嘛/嘿，痒！/在呢在呢/别老点我啦）用系统音念出来
- 细节：TapBody 播放期间**让出头部角度参数**，否则我们每帧写的 `ParamAngleZ` 会把动作压平
- 点触改成**模型现生成**（追加）：点击 → 前端发 `{type:"reaction"}` → 服务端注入一条"（用户用手指戳了你一下…20 字以内、口语化）"的指令走正常 LLM 流；历史里只存短标记「（戳了她一下）」，前端日志显示同样的短标记，不暴露提示词
- 保护：她正在说话时点她不响应；1.2 秒防连点；后端断开时自动退回本地固定短语，不会哑巴
- 成本：每次点击约等于一次普通对话（几百 token），DeepSeek 计费可忽略
- 视线跟随 + 随机待机动作（追加）：
  - `pointermove` 映射到 `ParamEyeBallX/Y`（-0.7~0.7），带平滑（dt×9）和阻尼；思考时眼睛往右上瞟，说话时回中 40%
  - 每 8~15 秒随机挑一个 Idle 动作（共 9 个），只在当前不在别的动作时切换
  - 重新划了参数归属：**只有说话时**才由我们写 `ParamAngleX/Y/Z`，其余时间把头部让给模型 motion，动作不会被压平
  - **实测**：光标移到左侧 → 瞳孔和头一起往左（截图对比）；9 秒内待机动作自动换了 `Idle#0 → Idle#5 → Idle#2`

## 音色切换（2026-11-19 追加）
- 页面新增「音色」下拉：**系统音（本机 11 个中文音色）** + **云端 edge（8 个）**，按 optgroup 分组
- 选系统音 → 存 `localStorage.tts.systemVoice`，`pickVoice()` 优先用它；同时若当前是云端模式会自动切回系统音引擎
- 选云端音色 → 存 `tts.edgeVoice`、自动切到 server 模式、发 `{type:"tts_voice"}` 给后端；`server/tts.mjs` 新增 `setVoice()`，写 config 给 edge worker 即时生效
- 日志会显示实际用了哪个音色：`系统语音念（Microsoft Yunxi Online …）：「…」`
- **实测**：下拉 20 个选项（11 本机 + 8 云端 + 1 默认）；选康康/云希后系统语音确实换人；选 `edge:zh-CN-YunxiNeural` → 服务端日志 `[tts] 切换音色 -> zh-CN-YunxiNeural`，合成 4168ms / 首段 3819ms（云端慢，符合预期）
- 试听按钮（追加）：音色旁「🔊 试听」——系统音直接念样本句；云端音色发 `{type:"say", text, voice}` 给后端即时合成（`server.mjs` 的 say 分支补了 `bumpSpeaker` + `tts.setVoice`，否则没有 speaker 就不会合成）
- **实测**：系统音试听 → 日志「系统语音念（Microsoft Kangkang …）」，0.3s 起声；云端试听（云健）→ 合成 2255ms / 首段 2260ms，正常播放
