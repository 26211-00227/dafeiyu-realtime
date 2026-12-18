import { parseGesture } from '../web/assets/actions.js';
import assert from 'node:assert/strict';
for (const [text, steps] of [
  ['Hello 小雅，比个心吧', ['heart']],
  ['白璃，跳个舞', ['dance']],
  ['托腮', ['rest']],
  ['给我飞吻一个，然后拜拜', ['kiss', 'wave']],
  ['认真地吻一个', ['close']],
  ['好啦拜拜拜拜', ['wave']],
  ['飛吻一個，然後揮手', ['kiss', 'wave']],
  ['挥挥手再比心然后跳支舞', ['wave', 'heart', 'dance']],
  ['别再跳舞了', null],
  ['30分钟后提醒我交作业', null],
])
  assert.deepEqual(parseGesture(text, 'kind')?.actions ?? null, steps, text);
console.log('PASS gesture prompts, combined actions and stopping');
