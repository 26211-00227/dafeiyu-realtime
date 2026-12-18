// Local tests, never send a real screenshot or access personal folders.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {plan,copy} from '../studio/organize.cjs';
import {handleTool} from '../server/tools.mjs';
const dir=await mkdtemp(path.join(tmpdir(),'lan-test-'));
await writeFile(path.join(dir,'test.docx'),'fake');
await writeFile(path.join(dir,'.env'),'fake');
const files=await plan(dir);
assert.equal(files.length,1);
const result=await copy(dir,files);
for(const root of [dir,path.join(result.dest,'文档')])assert.equal(await readFile(path.join(root,'test.docx'),'utf8'),'fake');
let seen=0;
const mock=http.createServer(async(req,res)=>{
 let data='';for await (const chunk of req)data+=chunk;
 const json=JSON.parse(data);
 assert.equal(json.messages[1].content[1].image_url.url,'data:image/jpeg;base64,YQ==');
 assert.equal(json.messages[1].content[0].text,'example');
 seen++;res.end(JSON.stringify({choices:[{message:{content:'看到了'}}]}));
});
const tool=http.createServer((req,res)=>handleTool(req,res,'/vision','python'));
async function start(s){
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+s.address().port;
}
try{
 process.env.VISION_BASE_URL=await start(mock);
 process.env.VISION_API_KEY='test';
 process.env.VISION_MODEL='test';
 const origin=await start(tool);
 const send=(originHeader)=>fetch(origin+'/vision',{method:'POST',headers:{Origin:originHeader,'Content-Type':'application/json'},body:JSON.stringify({text:'example',image:'data:image/jpeg;base64,YQ=='})});
 assert.equal((await send('https://example.com')).status,403);
 assert.equal(seen,0);
 assert.equal(await (await send(origin)).text(),'看到了');
 assert.equal(seen,1);
 console.log('PASS: local vision mock, origin guard, non-destructive file organization');
}finally{mock.close();tool.close()}
