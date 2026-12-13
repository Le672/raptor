import {readFile,writeFile} from 'node:fs/promises';
const path='mailbox/mail-vue/src/router/index.js';
const source=await readFile(path,'utf8');
const needle='createWebHistory(import.meta.env.BASE_URL)';
if(source.split(needle).length!==2)throw Error('Mailbox router changed; refusing an unchecked locale patch');
await writeFile(path,source.replace(needle,"createWebHistory(location.pathname.match(/^\\/(cn|en|jp)(?=\\/|$)/)?.[0] || import.meta.env.BASE_URL)"));
console.log('Mailbox navigation base supports cn/en/jp without changing its API or account storage.');
