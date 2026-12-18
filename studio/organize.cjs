const fs = require('node:fs/promises');
const path = require('node:path');
const groups = {
  文档: ['.doc', '.docx', '.pdf', '.txt', '.md', '.ppt', '.pptx', '.xls', '.xlsx', '.csv'],
  图片: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'],
  影音: ['.mp4', '.mp3', '.wav', '.mov', '.avi'],
  压缩包: ['.zip', '.rar', '.7z'],
};
async function plan(folder) {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .flatMap((e) => {
      const group = Object.keys(groups).find((k) => groups[k].includes(path.extname(e.name).toLowerCase()));
      return group ? [{ name: e.name, group }] : [];
    });
}
async function copy(folder, list) {
  const dest = await fs.mkdtemp(path.join(folder, '白璃分类-'));
  let count = 0;
  for (const item of list) {
    const source = path.join(folder, item.name);
    if (!(await fs.lstat(source)).isFile()) continue;
    const dir = path.join(dest, item.group);
    await fs.mkdir(dir, { recursive: true });
    await fs.copyFile(source, path.join(dir, item.name), fs.constants.COPYFILE_EXCL);
    count++;
  }
  return { count, dest };
}
module.exports = { plan, copy };
