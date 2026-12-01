const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const source=name=>fs.readFileSync(path.join(__dirname,'../../',name),'utf8');
test('snapshot browser loading follows cursors, merges all tables and limits concurrent requests',async()=>{
 let active=0,maximum=0;const calls=[];
 const ctx={window:{},t:x=>x,requestImpl:async body=>{
  calls.push(body);active++;maximum=Math.max(maximum,active);await new Promise(r=>setTimeout(r,1));active--;
  return body.table==='jokalariak'?{rows:[{id_jokalaria:body.after?2:1}],next_after:body.after?null:{id_jokalaria:1}}:{rows:[],next_after:null};
 }};vm.createContext(ctx);vm.runInContext(source('paginated-data.js'),ctx);
 const result=await ctx.window.PagedData.snapshot({team_id:10});assert.deepEqual(JSON.parse(JSON.stringify(result.tables.jokalariak)),[{id_jokalaria:1},{id_jokalaria:2}]);
 assert(maximum<=4);assert(calls.every(c=>c.action==='team_snapshot_page'&&c.team_id===10));
});
