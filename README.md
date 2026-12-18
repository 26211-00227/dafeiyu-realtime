# 大肥鱼 · 白璃 3D 网页版

## 从 GitHub 源码运行

安装 Node.js 22，下载并解压仓库，在包含 `package.json` 的文件夹打开终端，依次运行

```sh
npm ci
npm run preview-file
```

用 Edge 或 Chrome 打开生成的 `dafeiyun.html`，输入“挥挥手”试试。公开版使用浏览器提供的中文语音。仓库不含私人原声、音色包或 API 密钥。

## 使用含私人音色的离线包

在 Windows 中，右键压缩包选“全部解压”。进入解压后的文件夹，双击 dafeiyun.html，用新版 Edge 或 Chrome 打开。网页约 207 MB，首次打开稍等几秒。无需启动桌面程序。

先点“试听白璃”。在“形象与声音”里可以听日语原声对照，输入中文，点“朗读这句”。首次朗读新句子要载入音色，可能需要几十秒。常用动作已有配音，可以直接播放。中文音色根据原录音合成，部分用字的声调和发音会有差别。

试试输入“给我飞吻一个，然后拜拜”。点“更多动作”可看到全部动作。拖动人物旋转，滚轮缩放，也可以点“环绕”或用双指缩放。点 ↺ 回正。按 Esc 退出沉浸模式。若画面卡顿，在“形象与声音”将画面流畅度设为“流畅”，再点“重新载入”。看不到人物时请检查浏览器的图形加速是否开启。

“语音指令”一次听一句。“连续对话”在回复结束后继续听，点“停止”即可退出。识别功能受浏览器支持及麦克风权限影响，可能通过浏览器的联网服务处理。也可以直接打字。
本机可直接做动作、朗读、回应部分日常短句、记录记忆和设置提醒。提醒需要网页保持打开。自由问答与图片分析需要在对话页展开“自由对话与看图”，填写自己的兼容模型接口。仅使用你信任的服务，连接后会发送对话及启用的记忆，发送图片需另行确认。

网页内含原声片段和音色数据，建议仅供个人使用。请勿公开上传含私人音色的完整文件。

## 形象与声音

白璃根据提供的白龙形象和三视图重新建模。模型在浏览器内生成，支持旋转、近景、半身、全身和 14 个预设动作。手臂和腿用关节求解位置，手指分别弯曲。嘴型通过音量和声音频段估算。程序动画与真人动作捕捉有差异，个别角度可能出现布料相交。导入其他 VRM 人物后，触发专属动作会切回白璃。

## 项目构建

使用 Node.js 22，执行 `npm ci` 和 `npm run build`。本地已准备好音色资源时，执行 `npm run browser-file` 生成可独立打开的 dafeiyun.html。本地有音色包时，`npm run preview-file` 生成分文件版，需将 web/voice 整个目录复制到网页旁边。纯网页不需要运行服务端。

音色包和私人配音文件已列入 .gitignore。下载的完整单文件已包含资源。重新构建时使用自己的授权人声、ZipVoice distill int8 zh-en emilia、Vocos ONNX 和 onnxruntime-web 的 dist 目录。参考音频为单声道 24 kHz 16 位 WAV。以下命令所用路径仅为示例。生成步骤使用 Python、numpy、kaldi-native-fbank、sherpa-onnx 和 FFmpeg。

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
