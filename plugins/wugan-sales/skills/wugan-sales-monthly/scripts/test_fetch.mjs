// Synthetic page results only. Does not connect to a browser or a network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const original = fs.readFileSync(new URL('./fetch_month.js',import.meta.url),'utf8');
const code = original.replace(/^\/\/.*$/gm,'');
const source = original.replaceAll('__MONTH__','2026-10')
  .replace(/\/\* UI-BEGIN[\s\S]*?UI-END \*\//,'const createUi = () => fakeUi;');
const DAY='2026-10-05 10:00:00';
async function run(change=()=>{},{ready=true,ledgerRows=250,orderRows=150,src=source}={}) {
  const data={
    sales:{status:1,page_size:2500,total_list:[{title:'商品销售总额(元)',value:'75.00'}],
      list:[1,2,3].map(i=>({title:`product ${i}`,one_price:25,sum_num:1,sum_total:'25.00',real_num:1,real_total:'25.00',nickName:'secret-name'}))},
    report:{status:1,list:Array.from({length:31},(_,i)=>({date:`2026-10-${String(i+1).padStart(2,'0')}`,order_total:i?0:75,order_refund_total:0,order_count:i?0:3}))},
    ledger:Array.from({length:ledgerRows},(_,i)=>({id:i,add_time:DAY,amount:'1',amount_after:'1',remark:'购买商品',nickName:'secret-name',telphone:'secret-phone'})),
    orders:Array.from({length:orderRows},(_,i)=>({id:i,addTime:DAY,payTime:DAY,total:i===orderRows-1?'12000.00':'25.00',status_text:'已支付',admin_order:'0',goods_list:[],nickName:'secret-name'})),
  };
  const calls=[]; let page={},size={},closed=false;
  const reply=key=>{
    calls.push(key);
    let d;
    if(key==='sales'||key==='report') d=structuredClone(data[key]);
    else {const p=page[key],n=size[key];d={count:String(data[key].length),list:data[key].slice((p-1)*n,p*n)};if(key==='ledger')Object.assign(d,{status:1,statistics:{amount_before:'0'}});}
    const r={status:200,data:d}; change(key,r,page[key]||1); return r;
  };
  const fakeUi={ready:()=>ready,
    query:async key=>{page[key]=1;size[key]=10;return reply(key);},
    largestPage:async key=>{page[key]=1;size[key]=100;return reply(key);},
    next:async key=>{if(page[key]*size[key]>=data[key].length)return null;page[key]++;return reply(key);},
    close:()=>{closed=true;}};
  const result=await vm.runInNewContext(`(${src.slice(src.indexOf('async () => {'))})()`,{fakeUi,Date,console});
  assert.ok(!JSON.stringify(result).includes('secret-'));
  return {result,calls,closed:()=>closed};
}
let count=0;
async function check(name,test){await test();console.log(`PASS ${name}`);count++;}
const rejects=(name,change,pattern,options)=>check(name,async()=>{const {result,closed}=await run(change,options);assert.equal(result.error,'FETCH_FAILED');assert.match(result.reason,pattern);assert.ok(closed());});

await check('script never touches credentials or calls the API itself',async()=>{
  for(const word of ['cookie','token','localStorage','sessionStorage','fetch(','.send','setRequestHeader','storeid']) assert.ok(!code.toLowerCase().includes(word.toLowerCase()),word);
});
await check('all pages combined, customer fields dropped',async()=>{
  const {result,closed}=await run();
  assert.equal(result.error,undefined,JSON.stringify(result));
  assert.equal(result.list.length,3);assert.equal(result.total_count,3);assert.equal(result.ledger.length,250);
  assert.equal(result.fetch_meta.ledger.pages,3);assert.equal(result.fetch_meta.orders.scanned,150);
  assert.equal(result.big_orders.length,1);assert.equal(result.big_orders[0].total,'12000.00');assert.ok(closed());
});
for(const key of ['sales','report','ledger']) await rejects(`failed status ${key}`,(k,r)=>{if(k===key)r.data.status=0;},/API_STATUS/);
for(const key of ['sales','report','ledger','orders']) {
  await rejects(`HTTP failure ${key}`,(k,r)=>{if(k===key)r.status=503;},/HTTP_STATUS/);
  await rejects(`missing list ${key}`,(k,r)=>{if(k===key)delete r.data.list;},/API_SCHEMA/);
}
for(const key of ['ledger','orders']) {
  await rejects(`missing total ${key}`,(k,r)=>{if(k===key)delete r.data.count;},/TOTAL_MISSING/);
  await rejects(`changing total ${key}`,(k,r,p)=>{if(k===key&&p===2)r.data.count='999';},/TOTAL_CHANGED/);
}
await rejects('repeated page',(k,r,p)=>{if(k==='ledger'&&p===2)r.data.list=Array.from({length:100},(_,i)=>({id:i,add_time:DAY,amount:'1',amount_after:'1',remark:'购买商品',nickName:'secret-name',telphone:'secret-phone'}));},/PAGINATION_IGNORED/);
await rejects('pages end early',(k,r)=>{if(k==='orders')r.data.count='500';},/INCOMPLETE_PAGES/);
await rejects('sales page limit reached',(k,r)=>{if(k==='sales')r.data.page_size=3;},/INCOMPLETE_SALES/);
await rejects('sales detail differs from headline',(k,r)=>{if(k==='sales')r.data.list.pop();},/SALES_TOTAL_MISMATCH/);
await rejects('sales of another month',(k,r)=>{if(k==='report')r.data.list[0].order_total=9000;},/SALES_REPORT_MISMATCH/);
await rejects('missing report day',(k,r)=>{if(k==='report')r.data.list.shift();},/REPORT_DAYS/);
await rejects('ledger of another month',(k,r)=>{if(k==='ledger')r.data.list=r.data.list.map(x=>({...x,add_time:'2026-09-30 10:00:00'}));},/LEDGER_OUTSIDE_MONTH/);
await rejects('order list shorter than report',()=>{},/INCOMPLETE_ORDERS/,{orderRows:2});
await check('login missing opens no page',async()=>{const {result,calls}=await run(()=>{},{ready:false});assert.equal(result.error,'NOT_LOGGED_IN');assert.equal(calls.length,0);});
await check('bad month opens no page',async()=>{const {result,calls}=await run(()=>{},{src:source.replaceAll('2026-10','2026-13')});assert.equal(result.error,'BAD_MONTH');assert.equal(calls.length,0);});
console.log(`${count} fetch tests passed`);
