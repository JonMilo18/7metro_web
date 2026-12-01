const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const ctx={setTimeout,clearTimeout,TextDecoder,Uint8Array};vm.createContext(ctx);
vm.runInContext(stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'../request-security.ts'),'utf8')).replace(/export /g,'')+'\nthis.read=readBoundedJson;',ctx);
const request=body=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
test('request reader enforces actual streamed bytes even without Content-Length and rejects unsafe structures',async()=>{
 assert.equal((await ctx.read(request({action:'login'}))).action,'login');
 for(const [req,status] of [[request({value:'x'.repeat(500)}),413],[request(null),400],[request(JSON.parse('{"__proto__":{"polluted":true}}')),400],
  [new Request('https://example.test',{method:'POST',body:'{}'}),415]]) await assert.rejects(ctx.read(req,100),e=>e.status===status);
 let nested={};for(let i=0;i<40;i++)nested={child:nested};await assert.rejects(ctx.read(request(nested)),e=>e.status===413);
 const slow=new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},duplex:'half',body:new ReadableStream({start(){}})});
 await assert.rejects(ctx.read(slow,100,5),e=>e.status===408);
 let cancelled=false;
 const large=new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json','content-length':'1000'},duplex:'half',body:new ReadableStream({cancel(){cancelled=true;}})});
 await assert.rejects(ctx.read(large,100),e=>e.status===413);assert.equal(cancelled,true);
});
