const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const root = path.resolve(__dirname, '../..');
const bundle = buildSync({ stdin: { contents: `
export * from './ui/core/addon_advisor_runner.ts';
export * from './ui/core/addon_bridge.ts';
export { Gear } from './ui/core/proto_utils/gear.ts';
export { EquippedItem } from './ui/core/proto_utils/equipped_item.ts';
export { GemColor, ItemSlot, ItemType, Spec, Class, Race, EquipmentSpec, SimDatabase } from './ui/core/proto/common.ts';
export { UIGem, UIItem } from './ui/core/proto/ui.ts';
export { Player, Party, Raid, RaidSimRequest, RaidSimResult, RaidMetrics, PartyMetrics, UnitMetrics, DistributionMetrics, SimOptions } from './ui/core/proto/api.ts';
`, resolveDir: root, loader: 'ts' }, bundle:true, platform:'node', format:'cjs', tsconfig:path.join(__dirname,'tsconfig.json'), external:['bootstrap'], write:false });
const mod = {exports:{}};
vm.runInNewContext(bundle.outputFiles[0].text, { module:mod, exports:mod.exports, require:n => n==='bootstrap'?{}:require(n), console, URL, TextEncoder, TextDecoder,
window:{location:new URL('http://localhost:3333/wotlk/rogue/')} });
const api=mod.exports;
const gems=JSON.parse(fs.readFileSync(path.join(root,'assets/database/db.json'),'utf8')).gems.map(g=>api.UIGem.fromJson(g));

function setup() {
 const gem=gems.find(g=>g.id===40112);
 const gear=new api.Gear({[api.ItemSlot.ItemSlotChest]:new api.EquippedItem(api.UIItem.create({id:900001,type:api.ItemType.ItemTypeChest,gemSockets:[api.GemColor.GemColorRed]}),null,[gem])});
 const imported={identity:{name:'Fixture',realm:'Onyxia',class:'ROGUE'},charClass:api.Class.ClassRogue,race:api.Race.RaceOrc,equipment:gear.asSpec(),talentsString:'--',glyphs:{major1:0,major2:0,major3:0,minor1:0,minor2:0,minor3:0},professions:[],profileKey:'fixture-only',warnings:[]};
 const p=api.Player.create({name:'Fixture',class:imported.charClass,race:imported.race,equipment:gear.asSpec(),glyphs:imported.glyphs,talentsString:'--',database:api.SimDatabase.create({items:[{id:777777}]})});
 const request=api.RaidSimRequest.create({raid:api.Raid.create({parties:[api.Party.create({players:[api.Player.create({name:'Other'}),p]})]}),encounter:{duration:300,targets:[{level:83,stats:[]}]},simOptions:api.SimOptions.create({iterations:3000})});
 const calls=[];
 const sim={waitForInit:async()=>{},makeRaidSimRequest:()=>api.RaidSimRequest.clone(request),db:{getGems:()=>gems},getPhase:()=>5,getIterations:()=>3000,
 getModifiedRaidProto:()=>request.raid,encounter:{toProto:()=>request.encounter},getHostileBatching:()=>true,getBatchPeriodMs:()=>0,getBatchDriftMs:()=>0,getSpellQueueWindow:()=>true,getSpellQueueWindowMs:()=>0,getPingMs:()=>0,
 runFrozenRaidSim:async(req,signal,progress)=>{
  calls.push(api.RaidSimRequest.clone(req));progress(req.simOptions.iterations,req.simOptions.iterations);
  return api.RaidSimResult.create({iterationsDone:req.simOptions.iterations,avgIterationDuration:300,raidMetrics:api.RaidMetrics.create({parties:[api.PartyMetrics.create({players:[api.UnitMetrics.create({dps:{avg:999999}}),api.UnitMetrics.create({dps:api.DistributionMetrics.create({avg:10000+calls.length,stdev:100})})]})]})});
 }};
 const player={getRaidIndex:()=>1,getGear:()=>gear,isBlacksmithing:()=>false,spec:api.Spec.SpecRogue};
 return {sim,player,imported,request,calls};
}
test('advisor freezes inputs, uses actual selected-player metrics and complete candidate databases',async()=>{
 const f=setup(), before=api.RaidSimRequest.toJsonString(f.request), updates=[];
 const result=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,x=>updates.push(x));
 assert.equal(f.calls.length,4); assert.equal(result.payload.result.dps,10001); assert.equal(result.payload.advice.comparisons.length,3);
 assert.equal(result.payload.advice.comparisons[0].dps,10004); assert.equal(result.payload.result.iterations,10000);
 assert.ok(f.calls.every(c=>c.simOptions.iterations===10000));
 assert.equal(new Set(f.calls.map(c=>c.simOptions.randomSeed.toString())).size,4);
 for(const trial of f.calls.slice(1)){
  const p=trial.raid.parties[0].players[1];assert.ok(p.database.items.some(i=>i.id===777777));
  assert.ok(p.database.gems.some(g=>g.id===p.equipment.items[4].gems[0]));
  assert.equal(p.equipment.items[4].id,900001);
 }
 assert.equal(api.RaidSimRequest.toJsonString(f.request),before);assert.ok(updates.length===4);
});
test('advisor refuses changed builds, PvP, synthetic stats and swap setups before simulating',async()=>{
 for(const mutate of [f=>f.request.raid.parties[0].players[1].race++,f=>f.request.encounter.targets[0].pvpMode=true,
  f=>f.request.raid.parties[0].players[1].bonusStats={stats:[1],pseudoStats:[]},f=>f.request.raid.parties[0].players[1].enableItemSwap=true,
  f=>f.request.raid.parties[0].players[1].metaGemWeave={enabled:true}]) {
  const f=setup();mutate(f);await assert.rejects(api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{}));assert.equal(f.calls.length,0);
 }
});
test('advisor cancels without partial output and rejects changed raid conditions after comparisons',async()=>{
 const f=setup(),abort=new AbortController();const run=f.sim.runFrozenRaidSim;f.sim.runFrozenRaidSim=async(...args)=>{const r=await run(...args);abort.abort();return r;};
 await assert.rejects(api.runAddonAdvice(f.sim,f.player,f.imported,abort.signal,()=>{}),/cancelled/);assert.equal(f.calls.length,1);
 const changed=setup();const run2=changed.sim.runFrozenRaidSim;changed.sim.runFrozenRaidSim=async(...args)=>{const r=await run2(...args);changed.request.encounter.duration=120;return r;};
 await assert.rejects(api.runAddonAdvice(changed.sim,changed.player,changed.imported,new AbortController().signal,()=>{}),/Settings changed/);
});
test('advisor rejects incomplete engine results and honors higher iteration counts',async()=>{
 const f=setup();f.sim.getIterations=()=>20000;
 const result=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{});assert.equal(result.payload.result.iterations,20000);
 const bad=setup();const run=bad.sim.runFrozenRaidSim;bad.sim.runFrozenRaidSim=async(...args)=>{const r=await run(...args);r.iterationsDone=1;return r;};
 await assert.rejects(api.runAddonAdvice(bad.sim,bad.player,bad.imported,new AbortController().signal,()=>{}),/complete simulation/);
});
