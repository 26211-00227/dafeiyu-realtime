# 大肥鱼 · 白璃 3D 网页版

## 在线版

[打开白璃](https://dafeiyun-baili.finalgame16.chatgpt.site) 即可使用。公开网站包含白璃的合成音色和常用配音，不包含上传的原始录音。试试“试听白璃”和“挥手”。

1. 使用最新版 Edge 或 Chrome，点“启用本机 AI”。首次从 Hugging Face 下载约 491 MB 的[千问模型](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/main/qwen2.5-0.5b-instruct-q4_k_m.gguf)。如果下载不通，展开“下载说明与文件导入”，可选择从其他设备下载好的同一文件，网页会校验文件。缓存可用时，之后打开会自动加载。
2. 看到“本机问答已就绪”后，点“实时对话”，同意语音识别、允许麦克风。也可以输入问题。浏览器语音识别可能使用在线服务。默认她说完再收音。需要插话时，提前戴上耳机并勾选“允许语音插话”，或在她回答时点“打断提问”。点“停止”或切走标签页可停止收音。
3. 常用动作有预先合成的语音，其他句子首次需要下载约 155 MB 音色资源。可在“形象与声音”预载音色。速度取决于设备性能，设备较慢时可以切换系统语音。
4. 本机小模型支持文字问答，重要结论请核对。图片分析需先关闭本机 AI，在“外部 AI 与图片分析”连接支持看图的服务，再打开“视觉”。图片发送前会逐张确认。

## 从 GitHub 下载运行

仓库的 `docs/` 是完整的网页目录，包含白璃的 92 句合成配音、音色数据和浏览器问答程序。原始录音、私人记忆、密钥不会随仓库发布。千问的模型文件在用户首次启用时下载。

如果电脑安装了 Python 3，在项目根目录打开终端，运行下面的命令，然后用 Edge 或 Chrome 访问 [http://localhost:8080/](http://localhost:8080/)。按 Ctrl+C 即可关闭服务。

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory docs
```

请通过网址使用 `docs/`。直接双击 `docs/index.html` 时，浏览器可能会阻止读取配音和模型文件。

## 重新打包

使用 Node.js 22 或更高版本，在项目根目录执行以下命令。无需准备私人音频文件。

```sh
npm ci
npm run site
```

- `npm run site` 从源码和已公开的音色资源生成 `dist/`。
- `npm run pages` 更新 GitHub Pages 使用的 `docs/`。发布源为 `main` 分支的 `/docs` 目录。
- `npm run browser-file` 生成可双击的 `dafeiyun.html`，适合离线动作和白璃语音。要用浏览器内置的千问问答，请打开在线版或本地服务。若本机有私人音色包，打包会优先使用本机版本，可能包含私人原声，请勿上传生成的单文件。
- `npm run preview-file` 可生成轻量预览，未准备私人素材时使用系统语音。

## 形象与声音

白璃根据提供的白龙形象和三视图重新建模。模型在浏览器内生成，支持旋转、近景、半身、全身和 14 个预设动作。手臂和腿用关节求解位置，手指分别弯曲。嘴型通过音量和声音频段估算。程序动画与真人动作捕捉有差异，个别角度可能出现布料相交。导入其他 VRM 人物后，触发专属动作会切回白璃。

## 可选的个人音色制作

使用 Node.js 22，执行 `npm ci` 和 `npm run build`。本地已准备好音色资源时，执行 `npm run browser-file` 生成可独立打开的 dafeiyun.html。本地有音色包时，`npm run preview-file` 生成分文件版，需将 web/voice 整个目录复制到网页旁边。纯网页不需要运行服务端。

用于制作音色的本机文件已列入 .gitignore。重新构建时使用自己的授权人声、ZipVoice distill int8 zh-en emilia、Vocos ONNX 和 onnxruntime-web 的 dist 目录。参考音频为单声道 24 kHz 16 位 WAV。以下命令所用路径仅为示例。生成步骤使用 Python、numpy、kaldi-native-fbank、sherpa-onnx 和 FFmpeg。

```sh
python scripts/voicepack.py --model ./model --vocos ./vocos.onnx --reference ./sample.wav --text "与录音对应的文字" --ort ./node_modules/onnxruntime-web/dist --out web/voice
python scripts/voice_bank.py --model ./model --vocos ./vocos.onnx --reference ./sample.wav --text "与录音对应的文字"
node scripts/animation_test.mjs
node scripts/browser_test.mjs
node scripts/gesture_test.mjs
```

第三方说明见 studio/THIRD-PARTY.txt。服务版是独立的旧版运行方式，不是本次网页包的一部分。

## 旧版服务启动记录


1. 进入解压包里的「服务版」目录。先退出旧的语音助手并运行旧目录的 stop.bat，避免两个版本占用同一端口。请保留旧目录及其 .env，别覆盖密钥。
2. 安装 Node.js 22 或更新版本和 Python 3.12。第一次双击 install-and-start.bat，会联网安装项目依赖并打开浏览器。以后使用 start.bat，停止服务用 stop.bat。初次启动语音识别需要联网下载模型。
3. 默认使用本机演示回复。需要自由聊天时，在新版 .env 填入自己的 LLM_API_KEY 并重启。可将原来使用的 LLM 配置复制到新版，密钥只留在本机。不要把填好密钥的 .env 发给其他人。
4. 桌面悬浮窗可选。保持本地服务开启，再运行 desktop.bat，首次会提示通过 npm 安装 Electron。悬停时拖左上角移动窗口，点右下角「对话与设置」，按 Alt+F4 关闭。单文件、服务版和桌面窗口分别保存偏好与记忆，互不自动同步。一次只在一个窗口开麦。桌面窗口尚未支持鼠标穿透。
5. 如果安装失败，确认 Node.js、Python、npm 在命令行可用。浏览器需支持 WebGL 2 并开启图形加速。若未显示人物，请检查浏览器是否启用了图形加速。
