import { storage } from './storage.js';
import { complete, currentModel } from './online.js';
const $ = (id) => document.getElementById(id);
const read = (key, fallback) => {
  try {
    return JSON.parse(storage.getItem('lan.' + key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => storage.setItem('lan.' + key, JSON.stringify(value));
const day = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('/');
const date = () => day(new Date());
const button = (title, onclick) =>
  Object.assign(document.createElement('button'), { textContent: title, onclick });
const row = (...items) => {
  const node = document.createElement('div');
  node.className = 'row';
  node.append(...items);
  return node;
};
const note = (id, text) => ($(id).textContent = text);
export function tab(name) {
  for (const node of document.querySelectorAll('[data-tab]')) {
    const on = node.dataset.tab === name;
    node.classList.toggle('selected', on);
    $(node.dataset.tab).hidden = !on;
  }
  if (name !== 'dialogue' && document.body.classList.contains('immersive')) $('immerse').click();
}
for (const el of document.querySelectorAll('[data-tab]')) {
  el.onclick = () => tab(el.dataset.tab);
  if (el.dataset.tab === 'dialogue') el.classList.add('selected');
}
for (const id of ['remember', 'extract', 'frequency', 'quiet', 'speed', 'intonation', 'cycle', 'clips']) {
  const el = $(id),
    key = el.type === 'checkbox' ? 'checked' : 'value';
  el[key] = read(id, el[key]);
  el.addEventListener('change', () => save(id, el[key]));
}

let facts = read('facts', []),
  history = read('past', []),
  agenda = read('tasks', []),
  pending = '';
function redraw() {
  $('facts').replaceChildren();
  $('agenda').replaceChildren();
  $('extract').disabled = !$('remember').checked;
  for (const [index, f] of facts.entries()) {
    const input = Object.assign(document.createElement('input'), {
      value: f.text,
      maxLength: 220,
      title: f.day,
    });
    $('facts').append(
      row(
        input,
        button('保存', () => {
          if (input.value.trim()) {
            facts[index] = { text: input.value.trim(), day: date() };
            save('facts', facts);
            redraw();
          }
        }),
        button('删除', () => {
          facts.splice(index, 1);
          save('facts', facts);
          redraw();
        }),
      ),
    );
  }
  note(
    'past',
    history.map((m) => (m.role === 'user' ? '我' : '白璃') + ' · ' + m.content).join('\n') || '暂无对话',
  );
  for (const [index, task] of agenda.entries()) {
    const label = document.createElement('span');
    label.textContent = new Date(task.time).toLocaleString() + ' · ' + task.text;
    $('agenda').append(
      row(
        label,
        button('取消', () => {
          agenda.splice(index, 1);
          save('tasks', agenda);
          redraw();
        }),
      ),
    );
  }
}
function addFact(text) {
  if (!text || facts.some((f) => f.text === text)) return;
  facts.push({ text: text.slice(0, 220), day: date() });
  save('facts', facts);
  redraw();
}
$('saveFact').onclick = () => {
  addFact($('fact').value.trim());
  $('fact').value = '';
};
$('remember').addEventListener('change', () => {
  if (!$('remember').checked) {
    history = [];
    pending = '';
  } else history = read('past', []);
  redraw();
});
$('erase').onclick = () => {
  if (!confirm('清空本地记忆和对话？已设置的提醒会保留。')) return;
  facts = [];
  history = [];
  pending = '';
  save('facts', []);
  save('past', []);
  for (const id of ['subReply', 'subUser', 'reply', 'transcript', 'log', 'nudge', 'petHint'])
    $(id)?.replaceChildren();
  redraw();
};
function schedule(time, text) {
  if (!(time > Date.now()) || !text) return false;
  agenda.push({ time, text });
  agenda.sort((a, b) => a.time - b.time);
  save('tasks', agenda);
  redraw();
  return true;
}
$('addTask').onclick = () => {
  if (schedule(new Date($('when').value).getTime(), $('todo').value.trim())) $('todo').value = '';
  else alert('请填写未来的日期、时间和提醒内容。');
};
redraw();
export function question(text) {
  pending = text;
  const remember = $('remember').checked;
  if (
    remember &&
    $('extract').checked &&
    !/[?？]|密码|验证码|密钥|卡号|分钟后提醒我/.test(text) &&
    /记住|我叫|我喜欢|我的专业|我是|考试|课表|上课|作业|高数|我明天/.test(text)
  ) {
    addFact(text.replace(/^请?记住[，： ]*/, ''));
  }
  return {
    history: history.slice(-24).map(({ role, content }) => ({ role, content })),
    facts: remember ? facts.slice(-30).map((f) => f.day + ' ' + f.text) : [],
  };
}
export function answered(text) {
  if (pending) {
    history.push({ role: 'user', content: pending }, { role: 'assistant', content: text });
    pending = '';
    history = history.slice(-400);
    if ($('remember').checked) save('past', history);
    redraw();
  }
}
export function cancelTurn() {
  pending = '';
}
export function command(raw) {
  const text = raw.replace(/^(大肥鱼|白璃)[，, ]*/, '').replace(/[。！]$/, '');
  const match = text.match(/^(\d{1,4})分钟后提醒我(.+)$/);
  if (match && schedule(Date.now() + Number(match[1]) * 60000, match[2]))
    return '已设置提醒，记得保持窗口打开。';
  if (/^记住[，： ]*.+/.test(text)) {
    addFact(text.replace(/^记住[，： ]*/, ''));
    return $('remember').checked ? '记住了。' : '已记到本地记忆簿。打开跨会话记忆后，我会在聊天时参考它。';
  }
  if (/^(帮我)?看(一下|看)?(我的)?屏幕$/.test(text)) {
    tab('eyes');
    return '请点截取窗口，选择想让我看的内容。';
  }
  return '';
}

let last = Date.now(),
  lastCycle = '';
function cycle() {
  if (!$('cycle').checked) return;
  const hour = new Date().getHours();
  const phase = hour >= 19 || hour < 6 ? 'night' : hour < 12 ? 'room' : 'sea';
  if (phase === lastCycle) return;
  lastCycle = phase;
  for (const [id, v] of [
    ['place', phase],
    ['palette', { night: 'lilac', room: 'lagoon', sea: 'jade' }[phase]],
  ]) {
    $(id).value = v;
    $(id).dispatchEvent(new Event('change'));
  }
}
$('cycle').addEventListener('change', () => {
  lastCycle = '';
  cycle();
});
export function startCare(idle, speak) {
  const hint = document.createElement('div');
  hint.id = 'petHint';
  document.body.append(hint);
  let timer;
  function tell(text) {
    note('nudge', text);
    hint.textContent = text;
    last = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => (hint.textContent = ''), 15000);
    if (document.hasFocus()) speak(text);
  }
  function check() {
    cycle();
    if ($('quiet').checked || !idle() || document.fullscreenElement || document.hidden) return;
    if (agenda[0]?.time <= Date.now()) {
      const task = agenda.shift();
      save('tasks', agenda);
      redraw();
      tell('提醒你，' + task.text);
      return;
    }
    const freq = Number($('frequency').value);
    if (!freq || !document.hasFocus()) return;
    const now = new Date(),
      hour = now.getHours(),
      today = date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const exam =
      $('remember').checked &&
      facts.find((f) => f.day === day(yesterday) && /明天.*(高数|考试|考)/.test(f.text));
    if (hour >= 6 && hour < 11 && read('hello', '') !== today) {
      save('hello', today);
      tell('早上好，今天想先做哪件事？');
    } else if (hour >= 17 && exam && read('exam', '') !== today) {
      save('exam', today);
      tell('昨天你提到今天有考试，考得怎么样？');
    } else if (hour >= 23 && read('night', '') !== today) {
      save('night', today);
      tell('时间不早了，收个尾，早点休息吧。');
    } else if (hour >= 7 && hour < 23 && Date.now() - last >= freq * 60000)
      tell('休息一下吧，起来走走，看看远处。');
  }
  setTimeout(check, 3000);
  setInterval(check, 10000);
}

let service,
  frame = '',
  request;
if (window.BUNDLED) {
  note('visionInfo', '选择窗口、拍照或上传图片，一次只截取一帧，先在本机预览。');
  $('configureModel').hidden = false;
  note('officeInfo', '填写科目后点生成学习计划。文档由浏览器保存到下载文件夹。');
} else
  fetch('/health')
    .then((r) => r.json())
    .then((h) => {
      service = h.vision;
      note(
        'visionInfo',
        (service
          ? '分析服务 · ' + service.origin + ' / ' + service.model
          : '未配置视觉模型，仅可在本机预览。') + ' 只取一帧，随即停止采集。',
      );
    })
    .catch(() => note('visionInfo', '本地服务未连接'));
function display(url) {
  frame = url;
  $('capture').hidden = !url;
  if (url) $('capture').src = url;
  else $('capture').removeAttribute('src');
  $('analyse').disabled = !url;
  note('visionResult', '');
}
function snapshot(source, w, h) {
  const ratio = Math.min(1, 1680 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  display(canvas.toDataURL('image/jpeg', 0.88));
}
async function capture(camera) {
  let stream;
  request?.abort();
  display('');
  try {
    stream = await (camera
      ? navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      : navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }));
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    snapshot(video, video.videoWidth, video.videoHeight);
  } catch {
    note('visionResult', '采集已取消或浏览器不支持，可选择一张本地图片。');
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}
$('screenShot').onclick = () => capture(false);
$('cameraShot').onclick = () => capture(true);
$('choose').onclick = () => $('picture').click();
$('picture').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  request?.abort();
  display('');
  try {
    const bitmap = await createImageBitmap(file);
    snapshot(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
  } catch {
    note('visionResult', '图片读取失败');
  } finally {
    e.target.value = '';
  }
};
$('discard').onclick = () => {
  request?.abort();
  display('');
};
$('analyse').onclick = async () => {
  const dest = window.BUNDLED ? currentModel() : service;
  if (!dest) return note('visionResult', '这里可以本地预览。需要分析时，请先连接支持看图的模型。');
  if (!frame || !confirm('将这张图片和问题发送到 ' + dest.origin + '？请先遮住个人隐私。')) return;
  $('analyse').disabled = true;
  note('visionResult', '正在分析…');
  request = new AbortController();
  try {
    if (window.BUNDLED) {
      const text = await complete(
        [
          {
            role: 'user',
            content: [
              { type: 'text', text: $('question').value },
              { type: 'image_url', image_url: { url: frame } },
            ],
          },
        ],
        { vision: true, signal: request.signal },
      );
      note('visionResult', text);
      return;
    }
    const response = await fetch('/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: $('question').value, image: frame }),
      signal: request.signal,
    });
    note('visionResult', await response.text());
  } catch (e) {
    if (e.name !== 'AbortError') note('visionResult', e.message || '网络异常，请重试');
  } finally {
    $('analyse').disabled = !frame;
  }
};

$('search').onclick = () => {
  const q = $('query').value.trim();
  if (!q) return note('toolResult', '请先填写搜索内容。');
  window.open('https://www.bing.com/search?q=' + encodeURIComponent(q), '_blank', 'noopener,noreferrer');
};
$('copyReply').onclick = () => {
  $('notes').value = $('reply').textContent;
};
$('plan').onclick = () => {
  const subject = $('query').value.trim() || '今日学习';
  $('notes').value = [
    '阶段，任务，分钟',
    '预习，梳理' + subject + '的知识点，10',
    '专注，完成练习并标记疑问，25',
    '休息，起身走动，5',
    '复盘，整理错题和明天的目标，15',
  ].join('\n');
};
for (const el of document.querySelectorAll('[data-kind]'))
  el.onclick = async () => {
    const kind = el.dataset.kind;
    el.disabled = true;
    try {
      const { office } = await import('../vendor/office.js');
      const blob = office(kind, $('notes').value);
      const link = document.createElement('a');
      link.download = '白璃笔记.' + kind;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      note('toolResult', '已生成 ' + link.download);
    } catch (err) {
      note('toolResult', err.message || '导出失败，请检查内容。');
    } finally {
      el.disabled = false;
    }
  };
