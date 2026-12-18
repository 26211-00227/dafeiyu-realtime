// One parser for the keyboard, action shortcuts and speech. Retain the order
// of compound requests. A repeated goodbye counts as a single gesture.
const vocabulary = [
  [/比(?:一?个|一?颗|个爱|个小|一?下)?[心芯]|爱心|比❤️/g, 'heart', '比心'],
  [/托腮|托着脸|撑着脸|托着下巴/g, 'rest', '托腮'],
  [/跳(?:一?个|支|一支|一?段)?舞|跳起来|舞蹈/g, 'dance', '跳舞'],
  [/飞吻|亲一个|亲亲|親親|亲我|吻我|吻一个/g, 'kiss', '飞吻'],
  [/挥(?:一?挥|个|一下)?手|招(?:招)?手|打[个声]招呼|拜拜|再见|拜了|bye\s*bye/gi, 'wave', '挥手'],
  [/转(?:个|一|一小)?圈|转个?身|转一转|旋转/g, 'spin', '转圈'],
  [/展(?:开|一下)?翅|打开翅膀|展开翅膀|扇扇翅膀|飞起来/g, 'wings', '展翅'],
  [/走(?:一?走|几步|过来|两步)|散步|过来一下/g, 'walk', '走两步'],
  [/点(?:点|个|一下)?头/g, 'nod', '点头'],
  [/眨(?:一?眨|个|一下)?眼|wink/gi, 'wink', '眨眼'],
  [/抱抱|抱我|拥抱|抱一下/g, 'hug', '拥抱'],
  [/行礼|鞠躬/g, 'bow', '行礼'],
  [/晚安|睡觉吧|睡吧|打个盹/g, 'sleep', '晚安'],
];
export const gestures = Object.fromEntries(vocabulary.map(([, id, label]) => [id, label]));
export const phrases = {
  heart: '给你比个心。',
  rest: '我在听呢，你慢慢说。',
  dance: '跳一段舞给你看。',
  kiss: '送你一个飞吻。',
  close: '那我靠近一点。',
  wave: '看见我挥手了吗？',
  bye: '拜拜，明天见。',
  spin: '我转一圈给你看。',
  wings: '看我的翅膀。',
  walk: '我向你走两步。',
  nod: '我也这么想。',
  wink: '刚才那一下，看见了吗？',
  hug: '来，抱抱你。',
  bow: '很高兴见到你。',
  sleep: '晚安，做个好梦。',
  together: '送你一个飞吻，拜拜。',
};
export const moodLead = { kind: '好呀，', lively: '来啦！', calm: '好，' };
export function parseGesture(raw, personality = 'kind') {
  const text = raw
    .replaceAll('個', '个')
    .replaceAll('揮', '挥')
    .replaceAll('飛', '飞')
    .replaceAll('見', '见')
    .replaceAll('愛', '爱')
    .replaceAll('轉', '转')
    .replaceAll('頭', '头');
  if (/不要|别跳|别挥|别比|别再|停止|停下|不用|别给|不想|先别|不许/.test(text)) return null;
  const matches = [];
  for (const [pattern, action, title] of vocabulary)
    for (const hit of text.matchAll(pattern)) matches.push({ action, title, index: hit.index });
  const queue = matches
    .sort((a, b) => a.index - b.index)
    .filter((a, i, list) => a.action !== list[i - 1]?.action)
    .slice(0, 5);
  if (!queue.length) return null;
  if (/认真|認真|靠近/.test(text))
    for (const item of queue) if (item.action === 'kiss') item.action = 'close';
  const actions = queue.map((x) => x.action);
  let key = actions.join(',') === 'kiss,wave' ? 'together' : actions.length === 1 ? actions[0] : null;
  if (key === 'wave' && /拜|再见|bye/i.test(text)) key = 'bye';
  const reply =
    (moodLead[personality] || '') + (key ? phrases[key] : queue.map((x) => x.title).join('，然后') + '。');
  const beats = key
    ? null
    : actions.map((name, i) => (i === 0 ? moodLead[personality] || '' : '') + phrases[name]);
  return { actions, reply, beats };
}
export const everyday = [
  '你好呀，我是白璃。今天想聊点什么？',
  '我在呢，今天过得怎么样？',
  '你回来啦，今天过得怎么样？',
  '我叫白璃，是你的白龙伙伴。',
  '你好，我叫白璃。',
  '你来啦，我等你好久了。',
  '嗯，我在呢。',
  '怎么啦？',
  '哎呀，有点痒。',
  '好，我停下来啦。',
  '记住了。',
  '已记到本地记忆簿。',
  '已设置提醒，记得保持窗口打开。',
  '先休息一下吧，我陪你。',
  '你慢慢说，我在听。',
  '我可以陪你聊一会儿，也可以跳个舞。',
  '今天也辛苦啦，喝点水吧。',
  '不客气，能帮上忙就好。',
  '我也很开心。',
  '早上好，今天想先做哪件事？',
  '昨天你提到今天有考试，考得怎么样？',
  '时间不早了，收个尾，早点休息吧。',
  '休息一下吧，起来走走，看看远处。',
  '我还没记下什么。',
  '我醒啦。',
  '现在一起学一会儿吧。',
  '给你一个拥抱。',
  '好呀，给你比个心。',
  '好呀，我在听呢，你慢慢说。',
  '好呀，送你一个飞吻，拜拜。',
  '今天一起去图书馆吧！',
];
