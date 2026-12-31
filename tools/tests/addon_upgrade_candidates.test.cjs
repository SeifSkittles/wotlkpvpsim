const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const root = path.resolve(__dirname, '../..');
const bundle = buildSync({ stdin: { contents: `
export * from './ui/core/addon_upgrade_candidates.ts';
export { parseAddonCharacter } from './ui/core/addon_bridge.ts';
export { Gear } from './ui/core/proto_utils/gear.ts';
export { EquippedItem } from './ui/core/proto_utils/equipped_item.ts';
export { Database } from './ui/core/proto_utils/database.ts';
export { canEquipItem, enchantAppliesToItem } from './ui/core/proto_utils/utils.ts';
export { ArmorType, Class, EnchantType, Faction, GemColor, HandType, ItemSlot, ItemType, Profession, Spec, WeaponType } from './ui/core/proto/common.ts';
export { UIDatabase, UIItem, UIGem, UIEnchant, UIItem_FactionRestriction } from './ui/core/proto/ui.ts';
`, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', tsconfig: path.join(__dirname, 'tsconfig.json'), external: ['bootstrap'], write: false });
const mod = { exports: {} };
vm.runInNewContext(bundle.outputFiles[0].text, { module: mod, exports: mod.exports, require: n => n === 'bootstrap' ? {} : require(n), console, URL, TextEncoder, TextDecoder,
 window: { location: new URL('http://localhost:3333/wotlk/rogue/') } });
const a = mod.exports;
const rawDb = JSON.parse(fs.readFileSync(path.join(root, 'assets/database/db.json'), 'utf8'));
const db = new a.Database(a.UIDatabase.fromJson(rawDb));
const fixture = a.parseAddonCharacter(fs.readFileSync(path.join(root, 'addon/tests/fixtures/rogue-profile.json'), 'utf8'), id => db.glyphSpellToItemId(id));
const importedGear = db.lookupEquipmentSpec(fixture.equipment);
const plain = v => JSON.parse(JSON.stringify(v));
const chest = a.ItemSlot.ItemSlotChest;
const head = a.ItemSlot.ItemSlotHead;
const mh = a.ItemSlot.ItemSlotMainHand;
const oh = a.ItemSlot.ItemSlotOffHand;
const basic = (id, patch = {}) => a.UIItem.create({ id, name: `Item ${id}`, type: a.ItemType.ItemTypeChest, armorType: a.ArmorType.ArmorTypeLeather, phase: 1, ilvl: 200, ...patch });
const fakeDb = (items = [], enchants = []) => ({ getItems: () => items, getEnchants: () => enchants, getNpc: () => null, getZone: () => null });
const build = (gear, slot, kind, candidateDb, professions = [], phase = 5, faction = a.Faction.Horde, spec = a.Spec.SpecRogue) =>
 a.buildAddonUpgradeCandidates(gear, spec, slot, kind, candidateDb, professions, phase, faction);

test('real database gear alternatives retain every other slot and can be reproduced without mutating the equipped set', () => {
 const before = plain(importedGear.asSpec());
 const result = build(importedGear, chest, 'gear', db, fixture.professions);
 assert.ok(result.length > 10);
 for (const candidate of result) {
  assert.equal(candidate.kind, 'gear');
  assert.ok(candidate.label.includes('(ilvl '));
  assert.ok(candidate.source.includes('new empty sockets are not filled'));
  assert.ok(candidate.source.length <= 600);
  const replacement = candidate.gear.getEquippedItem(chest);
  assert.ok(a.canEquipItem(replacement.item, a.Spec.SpecRogue, chest));
  assert.equal(candidate.gear.hasInactiveMetaGem(false), false);
  assert.equal(candidate.gear.getFailedProfessionRequirements(fixture.professions).length, 0);
  candidate.gear.getItemSlots().filter(slot => slot !== chest).forEach(slot => assert.deepEqual(plain(candidate.gear.asSpec().items[slot]), before.items[slot]));
 }
 assert.deepEqual(plain(importedGear.asSpec()), before);
});

test('phase, faction, class, armor and profession gates reject unavailable alternatives', () => {
 const current = new a.Gear({ [chest]: new a.EquippedItem(basic(1)) });
 const candidates = [basic(2), basic(3, { phase: 5 }), basic(4, { factionRestriction: a.UIItem_FactionRestriction.ALLIANCE_ONLY }),
  basic(5, { requiredProfession: a.Profession.Engineering }), basic(6, { classAllowlist: [a.Class.ClassMage] }),
  basic(7, { armorType: a.ArmorType.ArmorTypePlate }), basic(8, { factionRestriction: a.UIItem_FactionRestriction.HORDE_ONLY })];
 assert.deepEqual(plain(build(current, chest, 'gear', fakeDb(candidates), [], 3).map(c => c.label)), ['Chest: Item 2 (ilvl 200)', 'Chest: Item 8 (ilvl 200)']);
 const qualified = build(current, chest, 'gear', fakeDb(candidates), [a.Profession.Engineering], 5, a.Faction.Alliance);
 assert.ok(qualified.some(c => c.gear.getEquippedItem(chest).id === 3));
 assert.ok(qualified.some(c => c.gear.getEquippedItem(chest).id === 4));
 assert.ok(qualified.some(c => c.gear.getEquippedItem(chest).id === 5));
 assert.ok(qualified.every(c => c.gear.getEquippedItem(chest).id !== 8));
 assert.ok(build(current, chest, 'gear', fakeDb(candidates), [], 5, a.Faction.Unknown).every(c => ![4, 8].includes(c.gear.getEquippedItem(chest).id)));
});

test('gear comparisons preserve compatible enchants and gems but do not fill new sockets', () => {
 const gem = a.UIGem.fromJson(rawDb.gems.find(g => g.id === 40112));
 const enchant = a.UIEnchant.create({ effectId: 3832, name: 'Powerful Stats', type: a.ItemType.ItemTypeChest });
 const current = new a.Gear({ [chest]: new a.EquippedItem(basic(1, { gemSockets: [a.GemColor.GemColorRed] }), enchant, [gem]) });
 const result = build(current, chest, 'gear', fakeDb([basic(2, { gemSockets: [a.GemColor.GemColorRed, a.GemColor.GemColorYellow] })]));
 assert.equal(result.length, 1);
 assert.equal(result[0].gear.getEquippedItem(chest).enchant.effectId, 3832);
 assert.deepEqual(plain(result[0].gear.getEquippedItem(chest).asSpec().gems), [40112, 0]);
});

test('weapon family and hands stay fixed and duplicate unique items cannot remove another slot', () => {
 const weapon = (id, hand = a.HandType.HandTypeOneHand, type = a.WeaponType.WeaponTypeAxe) => basic(id, { type: a.ItemType.ItemTypeWeapon, weaponType: type, handType: hand });
 const current = new a.Gear({ [mh]: new a.EquippedItem(weapon(1)), [oh]: new a.EquippedItem(weapon(2)) });
 const result = build(current, mh, 'gear', fakeDb([weapon(3), weapon(4, a.HandType.HandTypeTwoHand), weapon(5, a.HandType.HandTypeOneHand, a.WeaponType.WeaponTypeSword)]));
 assert.equal(result.length, 1);
 assert.equal(result[0].gear.getEquippedItem(mh).id, 3);
 assert.equal(result[0].gear.getEquippedItem(oh).id, 2);
 const ring = basic(6, { type: a.ItemType.ItemTypeFinger, unique: true });
 const rings = new a.Gear({ [a.ItemSlot.ItemSlotFinger1]: new a.EquippedItem(basic(7, { type: a.ItemType.ItemTypeFinger })), [a.ItemSlot.ItemSlotFinger2]: new a.EquippedItem(ring) });
 assert.equal(build(rings, a.ItemSlot.ItemSlotFinger1, 'gear', fakeDb([ring])).length, 0);
 const otherVersion = basic(8, { type: a.ItemType.ItemTypeFinger, unique: true, name: ring.name.toUpperCase() });
 assert.equal(build(rings, a.ItemSlot.ItemSlotFinger1, 'gear', fakeDb([otherVersion])).length, 0);
});

test('normal and heroic versions of a unique real trinket cannot be paired', () => {
 const normal = rawDb.items.find(i => i.id === 50362);
 const heroic = rawDb.items.find(i => i.id === 50363);
 assert.ok(normal.unique && heroic.unique && normal.name.toLowerCase() === heroic.name.toLowerCase());
 const t1 = a.ItemSlot.ItemSlotTrinket1, t2 = a.ItemSlot.ItemSlotTrinket2;
 const gear = new a.Gear({ [t1]: new a.EquippedItem(basic(90001, { type: a.ItemType.ItemTypeTrinket })), [t2]: new a.EquippedItem(a.UIItem.fromJson(normal)) });
 assert.equal(build(gear, t1, 'gear', fakeDb([a.UIItem.fromJson(heroic)])).length, 0);
});

test('real enchants include missing-enchant repairs and reject profession, class and item incompatibility', () => {
 const current = new a.Gear({ [mh]: importedGear.getEquippedItem(mh).withEnchant(null) });
 const result = build(current, mh, 'enchant', db, []);
 assert.ok(result.some(c => c.gear.getEquippedItem(mh).enchant.effectId === 3789));
 for (const candidate of result) {
  assert.equal(candidate.kind, 'enchant');
  assert.equal(candidate.gear.getEquippedItem(mh).id, current.getEquippedItem(mh).id);
  assert.deepEqual(plain(candidate.gear.getEquippedItem(mh).asSpec().gems), plain(current.getEquippedItem(mh).asSpec().gems));
  assert.ok(a.enchantAppliesToItem(candidate.gear.getEquippedItem(mh).enchant, current.getEquippedItem(mh).item));
 }
 const e = patch => a.UIEnchant.create({ effectId: 1, name: 'Test enchant', type: a.ItemType.ItemTypeWeapon, ...patch });
 const enchants = [e({}), e({ effectId: 1, itemId: 123 }), e({ effectId: 2, requiredProfession: a.Profession.Engineering }),
  e({ effectId: 3, enchantType: a.EnchantType.EnchantTypeTwoHand }), e({ effectId: 4, phase: 5 }), e({ effectId: 5, classAllowlist: [a.Class.ClassDeathknight] })];
 const filtered = build(current, mh, 'enchant', fakeDb([], enchants), [], 3);
 assert.equal(filtered.length, 1);
 assert.equal(filtered[0].gear.getEquippedItem(mh).enchant.effectId, 1);
 assert.equal(build(current, mh, 'enchant', fakeDb([], enchants), [a.Profession.Engineering], 5).length, 3);
});

test('inactive metas and unavailable blacksmith sockets prevent misleading comparisons', () => {
 const meta = a.UIGem.fromJson(rawDb.gems.find(g => g.id === 41398));
 const agi = a.UIGem.fromJson(rawDb.gems.find(g => g.id === 40112));
 const inactive = new a.Gear({ [head]: new a.EquippedItem(basic(1, { type: a.ItemType.ItemTypeHead, gemSockets: [a.GemColor.GemColorMeta, a.GemColor.GemColorRed] }), null, [meta, agi]) });
 assert.equal(build(inactive, head, 'gear', fakeDb([basic(2, { type: a.ItemType.ItemTypeHead })])).length, 0);
 const wrist = a.ItemSlot.ItemSlotWrist;
 const extra = new a.Gear({ [wrist]: new a.EquippedItem(basic(1, { type: a.ItemType.ItemTypeWrist }), null, [agi]) });
 assert.equal(build(extra, wrist, 'gear', fakeDb([basic(2, { type: a.ItemType.ItemTypeWrist })])).length, 0);
 assert.equal(build(extra, wrist, 'gear', fakeDb([basic(2, { type: a.ItemType.ItemTypeWrist })]), [a.Profession.Blacksmithing]).length, 1);
});
