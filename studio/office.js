// Browser export uses small, known-good Open XML templates. Only text nodes
// are filled in. Even lines beginning with '=' cannot create spreadsheet formulas.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'three/addons/libs/fflate.module.js';
import templates from './letterheads.js';

const xml = (s) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
function column(i) {
  let text = '';
  do {
    text = String.fromCharCode(65 + (i % 26)) + text;
    i = Math.floor(i / 26) - 1;
  } while (i >= 0);
  return text;
}
const split = (s, n) => {
  const a = Array.from(s);
  const out = [];
  for (let j = 0; j < a.length; j += n) out.push(a.slice(j, j + n).join(''));
  return out;
};
function para(doc, tag, marker, values) {
  const pivot = doc.indexOf('>' + marker + '<');
  if (pivot < 0) throw Error('文档模板不完整');
  const a = doc.lastIndexOf('<' + tag + '>', pivot);
  const close = '</' + tag + '>';
  const end = doc.indexOf(close, pivot) + close.length;
  const piece = doc.slice(a, end);
  return (
    doc.slice(0, a) +
    values.map((v) => piece.replace('>' + marker + '<', () => '>' + xml(v) + '<')).join('') +
    doc.slice(end)
  );
}
export function office(kind, notes) {
  const list = notes
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!list.length) throw Error('请先写笔记，或生成学习计划。');
  if (!Object.hasOwn(templates, kind)) throw Error('不支持的文件格式');
  const [title, ...body] = list;
  const files = unzipSync(Uint8Array.from(atob(templates[kind]), (c) => c.charCodeAt(0)));
  const read = (p) => strFromU8(files[p]);
  const edit = (p, fn) => (files[p] = strToU8(fn(read(p))));
  if (kind === 'docx') {
    edit('word/document.xml', (s) =>
      para(para(para(s, 'w:p', 'NEXT', []), 'w:p', 'BODY', body), 'w:p', 'TITLE', [title]),
    );
  } else if (kind === 'xlsx') {
    let width = 0;
    const rows = list
      .map((line, j) => {
        const cells = line.split(/[，,\t]/);
        width = Math.max(width, cells.length);
        const height = Math.min(365, Math.max(1, ...cells.map((c) => Math.ceil(c.length / 14))) * 22 + 8);
        return (
          '<row r="' +
          (j + 1) +
          '" ht="' +
          height +
          '" customHeight="1">' +
          cells
            .map(
              (cell, i) =>
                '<c r="' +
                column(i) +
                (j + 1) +
                '" s="' +
                (j === 0 ? 1 : 2 + ((j - 1) % 2)) +
                '" t="inlineStr"><is><t>' +
                xml(cell.trim()) +
                '</t></is></c>',
            )
            .join('') +
          '</row>'
        );
      })
      .join('');
    edit('xl/worksheets/sheet1.xml', (s) =>
      s
        .replace('ref="A1:A3"', 'ref="A1:' + column(width - 1) + list.length + '"')
        .replace('min="1" max="1"', 'min="1" max="' + width + '"')
        .replace(/<sheetData>.*?<\/sheetData>/s, () => '<sheetData>' + rows + '</sheetData>'),
    );
  } else {
    const [heading, ...overflow] = split(title, 22);
    const parts = [...overflow, ...body.flatMap((v) => split(v, 32))];
    const count = Math.max(1, Math.ceil(parts.length / 6));
    let index = '',
      refs = '',
      types = '';
    const tmpl = read('ppt/slides/slide1.xml');
    for (let j = 0; j < count; j++) {
      const chunk = parts.slice(j * 6, j * 6 + 6);
      const page = j + 1,
        rid = 'rId' + (7 + j);
      const view = tmpl.replace(/DAFEIYUN\s+\/\s+01/, 'DAFEIYUN    /    ' + String(page).padStart(2, '0'));
      const source = para(para(para(view, 'a:p', 'NEXT', []), 'a:p', 'BODY', chunk), 'a:p', 'TITLE', [
        heading,
      ]);
      files['ppt/slides/slide' + page + '.xml'] = strToU8(source);
      if (!j) continue;
      files['ppt/slides/_rels/slide' + page + '.xml.rels'] = files['ppt/slides/_rels/slide1.xml.rels'];
      index += '<p:sldId id="' + (256 + j) + '" r:id="' + rid + '"/>';
      refs +=
        '<Relationship Id="' +
        rid +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' +
        page +
        '.xml"/>';
      types +=
        '<Override PartName="/ppt/slides/slide' +
        page +
        '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
    }
    edit('ppt/presentation.xml', (s) => s.replace('</p:sldIdLst>', index + '</p:sldIdLst>'));
    edit('ppt/_rels/presentation.xml.rels', (s) => s.replace('</Relationships>', refs + '</Relationships>'));
    edit('[Content_Types].xml', (s) => s.replace('</Types>', types + '</Types>'));
  }
  return new Blob([zipSync(files, { level: 4 })], {
    type:
      'application/vnd.openxmlformats-officedocument.' +
      { docx: 'wordprocessingml.document', xlsx: 'spreadsheetml.sheet', pptx: 'presentationml.presentation' }[
        kind
      ],
  });
}
