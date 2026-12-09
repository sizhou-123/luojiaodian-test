import {mkdir,copyFile,writeFile,readdir} from 'node:fs/promises';
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});
const files=['index.html','style.css','app.mjs','core.mjs','map.mjs','config.mjs','storage.mjs','ai-contract.mjs','ai-ui.mjs','demo.mjs','viewing.mjs','viewing-ui.mjs'];
const unknown=(await readdir(new URL('../dist/',import.meta.url))).filter(f=>!files.includes(f));
if(unknown.length)throw Error('dist 包含非预期文件，请检查后再构建');
let apiBase=process.env.PUBLIC_API_BASE||'';
if(process.argv.includes('--require-public-api')&&!apiBase)throw Error('在线发布必须先设置 PUBLIC_API_BASE，禁止发布依赖访客本地服务的构建');
if(apiBase){const u=new URL(apiBase);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||!u.hostname.includes('.')||/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname.includes(':'))throw Error('PUBLIC_API_BASE 必须是无路径、无凭据的公网 HTTPS 后端地址');apiBase=u.origin;}
for(const file of files)if(file!=='config.mjs')await copyFile(new URL('../web/'+file,import.meta.url),new URL('../dist/'+file,import.meta.url));
await writeFile(new URL('../dist/config.mjs',import.meta.url),'export const API_BASE = '+JSON.stringify(apiBase)+';\n');
console.log('构建完成：dist 仅包含 '+files.length+' 个前端文件。后端地址'+(apiBase?'已配置。':'未配置；当前构建仅供本地验证。'));
