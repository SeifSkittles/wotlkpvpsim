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
export { ArmorType, EnchantType, Faction, GemColor, ItemSlot, ItemType, Profession, Spec, Class, Race, EquipmentSpec, SimDatabase } from './ui/core/proto/common.ts';
export { UIGem, UIItem, UIEnchant, UIItem_FactionRestriction } from './ui/core/proto/ui.ts';
export { Player, Party, Raid, RaidSimRequest, RaidSimResult, RaidMetrics, PartyMetrics, UnitMetrics, DistributionMetrics, SimOptions } from './ui/core/proto/api.ts';
`, resolveDir: root, loader: 'ts' }, bundle:true, platform:'node', format:'cjs', tsconfig:path.join(__dirname,'tsconfig.json'), external:['bootstrap'], write:false });
const mod = {exports:{}};
vm.runInNewContext(bundle.outputFiles[0].text, { module:mod, exports:mod.exports, require:n => n==='bootstrap'?{}:require(n), console, URL, TextEncoder, TextDecoder,
window:{location:new URL('http://localhost:3333/wotlk/rogue/')} });
const api=mod.exports;
const gems=JSON.parse(fs.readFileSync(path.join(root,'assets/database/db.json'),'utf8')).gems.map(g=>api.UIGem.fromJson(g));

function setup(healerSpec) {
 const healer = healerSpec === undefined ? undefined : {
  [api.Spec.SpecHolyPaladin]: ['PALADIN',api.Class.ClassPaladin,'holyPaladin'],
  [api.Spec.SpecRestorationDruid]: ['DRUID',api.Class.ClassDruid,'restorationDruid'],
  [api.Spec.SpecRestorationShaman]: ['SHAMAN',api.Class.ClassShaman,'restorationShaman'],
  [api.Spec.SpecHealingPriest]: ['PRIEST',api.Class.ClassPriest,'healingPriest'],
 }[healerSpec];
 const gem=gems.find(g=>g.id===(healer?40123:40112));
 const gear=new api.Gear({[api.ItemSlot.ItemSlotChest]:new api.EquippedItem(api.UIItem.create({id:900001,type:api.ItemType.ItemTypeChest,gemSockets:[api.GemColor.GemColorRed]}),null,[gem])});
 const imported={identity:{name:'Fixture',realm:'Onyxia',class:healer?healer[0]:'ROGUE'},charClass:healer?healer[1]:api.Class.ClassRogue,race:api.Race.RaceOrc,equipment:gear.asSpec(),talentsString:'--',glyphs:{major1:0,major2:0,major3:0,minor1:0,minor2:0,minor3:0},professions:[],profileKey:'fixture-only',warnings:[]};
 const p=api.Player.create({name:'Fixture',class:imported.charClass,race:imported.race,equipment:gear.asSpec(),glyphs:imported.glyphs,talentsString:'--',database:api.SimDatabase.create({items:[{id:777777}]}),...(healer?{spec:{oneofKind:healer[2],[healer[2]]:{}}}:{})});
 const request=api.RaidSimRequest.create({raid:api.Raid.create({parties:[api.Party.create({players:[api.Player.create({name:'Other'}),p]})],...(healer?{healingEncounter:{phase:5,events:[{amount:25000,periodSeconds:2}]},coHealers:[{name:'Fixture co-healer',class:api.Class.ClassPaladin,talentsString:'51--'}]}:{})}),encounter:{duration:300,targets:[{level:83,stats:[]}]},simOptions:api.SimOptions.create({iterations:3000})});
 const calls=[],catalogue={items:[],enchants:[]},databaseReads={items:[],enchants:[]};
 const sim={waitForInit:async()=>{},makeRaidSimRequest:()=>api.RaidSimRequest.clone(request),db:{getGems:()=>gems,
 getItems:slot=>{databaseReads.items.push(slot);return catalogue.items;},getEnchants:slot=>{databaseReads.enchants.push(slot);return catalogue.enchants;},
 getNpc:()=>({name:'Fixture Boss'}),getZone:()=>({name:'Fixture Raid'})},getPhase:()=>5,getIterations:()=>3000,
 getModifiedRaidProto:()=>request.raid,encounter:{toProto:()=>request.encounter},getHostileBatching:()=>true,getBatchPeriodMs:()=>0,getBatchDriftMs:()=>0,getSpellQueueWindow:()=>true,getSpellQueueWindowMs:()=>0,getPingMs:()=>0,
 runFrozenRaidSim:async(req,signal,progress)=>{
  calls.push(api.RaidSimRequest.clone(req));progress(req.simOptions.iterations,req.simOptions.iterations);
  return api.RaidSimResult.create({iterationsDone:req.simOptions.iterations,avgIterationDuration:300,raidMetrics:api.RaidMetrics.create({parties:[api.PartyMetrics.create({players:[api.UnitMetrics.create({dps:{avg:999999},hps:{avg:999999}}),api.UnitMetrics.create({dps:api.DistributionMetrics.create({avg:10000+calls.length,stdev:100}),...(healer?{hps:{avg:20000+calls.length,stdev:200},rawHps:{avg:30000+calls.length},secondsOomAvg:2,chanceOfDeath:0.01}:{})})]})]}),...(healer?{healingEncounterMetrics:{damageTaken:{avg:100000},deaths:{avg:0.2},unhealedPerSecond:12,secondsBelow35:5}}:{})});
 }};
 const player={getRaidIndex:()=>1,getGear:()=>gear,isBlacksmithing:()=>false,getFaction:()=>api.Faction.Horde,spec:healer?healerSpec:api.Spec.SpecRogue};
 return {sim,player,imported,request,calls,catalogue,databaseReads};
}

const gearOptions=(overrides={})=>({kind:'gear',slot:api.ItemSlot.ItemSlotChest,minItemLevel:0,nameFilter:'',phase:5,...overrides});
const chest=(id,name=`Upgrade ${id}`,extra={})=>api.UIItem.create({id,name,type:api.ItemType.ItemTypeChest,armorType:api.ArmorType.ArmorTypeLeather,
 ilvl:264,phase:3,gemSockets:[api.GemColor.GemColorRed],sources:[{source:{oneofKind:'soldBy',soldBy:{npcId:123,npcName:'Fixture Vendor'}}}],...extra});
const enchant=(effectId,name=`Enchant ${effectId}`,extra={})=>api.UIEnchant.create({effectId,itemId:600000+effectId,spellId:610000+effectId,
 name,type:api.ItemType.ItemTypeChest,phase:3,...extra});
const selected=request=>request.raid.parties[0].players[1];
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

test('gear pools larger than eight use screening only for selection, then independent full reruns',async()=>{
 const f=setup(),before=api.RaidSimRequest.toJsonString(f.request),updates=[];
 f.catalogue.items=Array.from({length:10},(_,i)=>chest(910000+i));
 const run=f.sim.runFrozenRaidSim;
 f.sim.runFrozenRaidSim=async(...args)=>{
  const result=await run(...args),request=args[0],id=selected(request).equipment.items[api.ItemSlot.ItemSlotChest].id;
  // Deliberately separate screening means from full means so leaking a screen
  // result into returned advice is observable, even for the same candidate.
  result.raidMetrics.parties[0].players[1].dps.avg=request.simOptions.iterations===1000?50000+id:10000+(id===900001?0:id-910000);
  return result;
 };
 const complete=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,x=>updates.push(x),gearOptions());
 const screens=f.calls.filter(c=>c.simOptions.iterations===1000),full=f.calls.filter(c=>c.simOptions.iterations===10000);
 assert.equal(screens.length,10);assert.equal(full.length,9);assert.equal(f.calls.length,19);
 assert.equal(new Set(f.calls.map(c=>c.simOptions.randomSeed.toString())).size,19,'baseline, screen and rerun seeds are distinct');
 assert.equal(complete.payload.result.dps,10000);assert.equal(complete.payload.advice.version,2);assert.equal(complete.payload.advice.scope,'upgrades');
 assert.equal(complete.payload.advice.comparisons.length,8);
 const selectedIds=Array.from(complete.payload.advice.comparisons,c=>c.equipment.find(i=>i.slot===5).id).sort((a,b)=>a-b);
 assert.deepEqual(selectedIds,[910002,910003,910004,910005,910006,910007,910008,910009]);
 for(const comparison of complete.payload.advice.comparisons){
  assert.equal(comparison.kind,'gear');assert.equal(comparison.iterations,10000);assert.ok(comparison.dps>=10002&&comparison.dps<=10009);
  assert.match(comparison.source,/Fixture Vendor/);assert.match(comparison.source,/check Warmane availability/);
 }
 for(const request of f.calls.slice(1)){
  const player=selected(request),candidate=player.equipment.items[api.ItemSlot.ItemSlotChest];
  assert.ok(player.database.items.some(i=>i.id===candidate.id),'candidate item definition is sent to fresh workers');
  assert.ok(player.database.items.some(i=>i.id===777777),'previous custom definitions remain');
  assert.ok(player.database.gems.some(g=>g.id===40112),'transferred gem definition is sent');
 }
 assert.match(complete.payload.advice.assumptions.join(' '),/screened at 1,000.*rerun independently/);
 assert.ok(updates.some(text=>text.startsWith('Screening')));
 assert.equal(api.RaidSimRequest.toJsonString(f.request),before,'screening never changes the live baseline');
});

test('gear requests honor selected slot, minimum item level, name, phase and faction filters',async()=>{
 const f=setup();
 f.catalogue.items=[
  chest(910001,'Keep Eligible',{ilvl:245}),chest(910002,'Keep Low',{ilvl:200}),
  chest(910003,'Keep Future',{phase:5}),chest(910004,'Different Name'),
  chest(910005,'Keep Alliance',{factionRestriction:api.UIItem_FactionRestriction.ALLIANCE_ONLY}),
  chest(910006,'Keep Head',{type:api.ItemType.ItemTypeHead}),
 ];
 const result=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{},gearOptions({minItemLevel:240,nameFilter:'  kEeP  ',phase:3}));
 assert.equal(f.calls.length,2,'only one compatible matching candidate reaches full simulation');
 assert.equal(result.payload.advice.comparisons[0].equipment.find(i=>i.slot===5).id,910001);
 assert.deepEqual(f.databaseReads.items,[api.ItemSlot.ItemSlotChest]);
 assert.match(result.payload.advice.assumptions.join(' '),/1 compatible alternatives matched.*WoW slot 5, phase <= 3, minimum ilvl 240/);
 const candidate=selected(f.calls[1]).equipment;
 assert.ok(candidate.items.every((item,i)=>i===api.ItemSlot.ItemSlotChest||api.EquipmentSpec.equals(api.EquipmentSpec.create({items:[item]}),api.EquipmentSpec.create({items:[selected(f.calls[0]).equipment.items[i]]}))));
});

test('cancellation during screening produces no partial advice or candidate full runs',async()=>{
 const f=setup(),abort=new AbortController();f.catalogue.items=Array.from({length:10},(_,i)=>chest(910000+i));
 const run=f.sim.runFrozenRaidSim;
 f.sim.runFrozenRaidSim=async(...args)=>{const result=await run(...args);if(f.calls.length===4)abort.abort();return result;};
 await assert.rejects(api.runAddonAdvice(f.sim,f.player,f.imported,abort.signal,()=>{},gearOptions()),/cancelled/);
 assert.equal(f.calls.length,4);assert.equal(f.calls[0].simOptions.iterations,10000);
 assert.ok(f.calls.slice(1).every(c=>c.simOptions.iterations===1000),'uncompleted screening cannot publish or rerun a partial winner');
});

test('unbounded gear pools and empty filter matches fail before any engine work',async()=>{
 const many=setup();many.catalogue.items=Array.from({length:121},(_,i)=>chest(910000+i));
 await assert.rejects(api.runAddonAdvice(many.sim,many.player,many.imported,new AbortController().signal,()=>{},gearOptions()),/120 or fewer/);
 assert.equal(many.calls.length,0);
 const none=setup();none.catalogue.items=[chest(910001,'Available Candidate')];
 await assert.rejects(api.runAddonAdvice(none.sim,none.player,none.imported,new AbortController().signal,()=>{},gearOptions({nameFilter:'Does not exist'})),/No compatible alternatives/);
 assert.equal(none.calls.length,0);
});

test('enchant advice changes only one effect and sends complete item, gem and enchant definitions',async()=>{
 const f=setup(),before=api.RaidSimRequest.toJsonString(f.request);
 f.catalogue.enchants=[enchant(5001,'Fixture Agility'),enchant(5002,'Fixture Attack Power'),enchant(5002,'Duplicate effect'),
  enchant(5003,'Future enchant',{phase:5}),enchant(5004,'Engineering only',{requiredProfession:api.Profession.Engineering})];
 const result=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{},gearOptions({kind:'enchant',phase:3}));
 assert.equal(result.payload.advice.version,2);assert.equal(result.payload.advice.scope,'upgrades');
 assert.equal(result.payload.advice.comparisons.length,2);assert.equal(f.calls.length,3);
 assert.deepEqual(f.databaseReads.enchants,[api.ItemSlot.ItemSlotChest]);
 for(const request of f.calls.slice(1)){
  const player=selected(request),equipment=player.equipment,base=selected(f.calls[0]).equipment;
  assert.ok(equipment.items.every((item,i)=>item.id===base.items[i].id&&JSON.stringify(item.gems)===JSON.stringify(base.items[i].gems)));
  assert.equal(equipment.items.filter((item,i)=>item.enchant!==base.items[i].enchant).length,1);
  const effect=equipment.items[api.ItemSlot.ItemSlotChest].enchant;
  assert.ok([5001,5002].includes(effect));assert.ok(player.database.enchants.some(e=>e.effectId===effect));
  assert.ok(player.database.items.some(i=>i.id===900001)&&player.database.items.some(i=>i.id===777777));
  assert.ok(player.database.gems.some(g=>g.id===40112));
 }
 for(const comparison of result.payload.advice.comparisons){assert.equal(comparison.kind,'enchant');assert.match(comparison.source,/recipe, reputation, profession/);assert.equal(comparison.iterations,10000);}
 assert.equal(api.RaidSimRequest.toJsonString(f.request),before);
});

test('all four healer workflows export effective HPS and diagnostics with the fixed healing model',async()=>{
 for(const spec of [api.Spec.SpecHolyPaladin,api.Spec.SpecRestorationDruid,api.Spec.SpecRestorationShaman,api.Spec.SpecHealingPriest]) {
  const f=setup(spec),before=api.RaidSimRequest.toJsonString(f.request);
  const complete=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{});
  assert.equal(complete.payload.result.metric,'hps');assert.equal(complete.payload.result.hps,20001);
  assert.equal(complete.payload.result.dps,undefined,'incidental healer damage must not become the recommendation score');
  assert.equal(complete.payload.result.healing.raidDeaths,0.2);
  assert.ok(complete.payload.advice.comparisons.length>=3);
  for(const candidate of complete.payload.advice.comparisons) {
   assert.equal(candidate.metric,'hps');assert.ok(candidate.hps>20001);assert.equal(candidate.dps,undefined);
   assert.equal(candidate.healing.secondsOom,2);assert.equal(candidate.healing.unhealedPerSecond,12);
  }
  const assumptions=complete.payload.advice.assumptions.join(' ');
  assert.match(assumptions,/effective HPS.*overheal excluded/);assert.match(assumptions,/not universal best gear/);
  assert.match(assumptions,/Fixed healing encounter summary:.*activeEvents\":1/);assert.match(assumptions,/Fixed co-healer roster:.*Fixture co-healer/);
  assert.ok(complete.payload.advice.assumptions.length<=20);
  assert.ok(complete.payload.advice.assumptions.every(text=>text.length<=1000));
  assert.equal(api.RaidSimRequest.toJsonString(f.request),before);
  for(const trial of f.calls) {
   assert.deepEqual(trial.raid.healingEncounter,f.request.raid.healingEncounter);
   assert.deepEqual(trial.raid.coHealers,f.request.raid.coHealers);
  }
 }
});

test('custom healing model assumptions remain bounded without pretending to serialize full event data',()=>{
 const f=setup(api.Spec.SpecHealingPriest);
 f.request.raid.healingEncounter.events=Array.from({length:1000},()=>({amount:25000,periodSeconds:2,label:'Detailed custom event'.repeat(100)}));
 f.request.raid.coHealers=Array.from({length:4},()=>api.Player.create({name:'\\\"'.repeat(100),class:api.Class.ClassPaladin,talentsString:'1234567890'.repeat(100),spec:{oneofKind:'holyPaladin',holyPaladin:{}}}));
 const assumptions=api.addonHealingModelAssumptions(f.request,api.RaidSimResult.create({healingEncounterMetrics:{units:Array.from({length:30},()=>({}))}}));
 assert.equal(assumptions.length,3);assert.ok(assumptions.every(text=>text.length<=1000));
 assert.match(assumptions[1],/friendlyUnits\":30.*activeEvents\":1000/);
 assert.match(assumptions[1],/Full custom events.*retained in the saved simulator setup/);
 assert.match(assumptions[2],/Names and talents are abbreviated/);
});

test('healer screening and final ordering follow HPS even when DPS ranks candidates in reverse',async()=>{
 const f=setup(api.Spec.SpecHealingPriest);
 f.catalogue.items=Array.from({length:10},(_,i)=>chest(910000+i,`Healer ${i}`,{armorType:api.ArmorType.ArmorTypeCloth}));
 const run=f.sim.runFrozenRaidSim;
 f.sim.runFrozenRaidSim=async(...args)=>{
  const result=await run(...args),request=args[0],id=selected(request).equipment.items[api.ItemSlot.ItemSlotChest].id;
  const offset=id===900001?0:id-910000,metrics=result.raidMetrics.parties[0].players[1];
  metrics.dps.avg=100000-offset*1000;
  metrics.hps.avg=(request.simOptions.iterations===1000?50000:20000)+offset;
  metrics.rawHps.avg=metrics.hps.avg*1.25;
  return result;
 };
 const complete=await api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{},gearOptions());
 const candidates=complete.payload.advice.comparisons;
 assert.deepEqual(Array.from(candidates,c=>c.equipment.find(i=>i.slot===5).id),[910009,910008,910007,910006,910005,910004,910003,910002]);
 assert.equal(f.calls.filter(c=>c.simOptions.iterations===1000).length,10);
 for(const candidate of candidates) {assert.ok(candidate.hps>=20002&&candidate.hps<=20009);assert.equal(candidate.dps,undefined);}
 assert.equal(complete.payload.result.hps,20000);
});

test('healer advice refuses missing healing metrics and stale incoming damage or roster',async()=>{
 const bad=setup(api.Spec.SpecHolyPaladin),run=bad.sim.runFrozenRaidSim;
 bad.sim.runFrozenRaidSim=async(...args)=>{const result=await run(...args);result.raidMetrics.parties[0].players[1].hps=undefined;return result;};
 await assert.rejects(api.runAddonAdvice(bad.sim,bad.player,bad.imported,new AbortController().signal,()=>{}),/complete simulation/);
 assert.equal(bad.calls.length,1);
 for(const mutate of [request=>request.raid.healingEncounter.events[0].amount++,request=>request.raid.coHealers[0].name='Changed co-healer']) {
  const f=setup(api.Spec.SpecHolyPaladin),run=f.sim.runFrozenRaidSim;
  f.sim.runFrozenRaidSim=async(...args)=>{const result=await run(...args);mutate(f.request);return result;};
  await assert.rejects(api.runAddonAdvice(f.sim,f.player,f.imported,new AbortController().signal,()=>{}),/Settings changed/);
 }
});
