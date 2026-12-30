package addon_test

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	lua "github.com/yuin/gopher-lua"
)

func TestInstallableAddonZip(t *testing.T) {
	root := repoRoot(t)
	toc, err := os.ReadFile(filepath.Join(root, "addon", "OnyxiaPvE", "OnyxiaPvE.toc"))
	if err != nil {
		t.Fatal(err)
	}
	version := regexp.MustCompile(`(?m)^## Version: ([\d.]+)`).FindSubmatch(toc)
	if len(version) != 2 {
		t.Fatal("Missing addon version")
	}
	archive, err := zip.OpenReader(filepath.Join(root, "release", "OnyxiaPvE-"+string(version[1])+".zip"))
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	seen := map[string]bool{}
	for _, entry := range archive.File {
		if !strings.HasPrefix(entry.Name, "OnyxiaPvE/") || strings.Contains(entry.Name, "..") {
			t.Fatalf("Invalid installation path %s", entry.Name)
		}
		stream, err := entry.Open()
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(stream)
		stream.Close()
		if err != nil {
			t.Fatal(err)
		}
		original, err := os.ReadFile(filepath.Join(root, "addon", filepath.FromSlash(entry.Name)))
		if err != nil {
			t.Fatal(err)
		}
		if string(original) != string(data) {
			t.Fatalf("ZIP contains stale source for %s", entry.Name)
		}
		seen[entry.Name] = true
	}
	for _, name := range []string{"OnyxiaPvE.toc", "Core.lua", "Codec.lua", "Profile.lua", "Audit.lua", "Combat.lua", "UI.lua", "LICENSE", "CREDITS.md", "README.md"} {
		if !seen["OnyxiaPvE/"+name] {
			t.Errorf("Missing installation file %s", name)
		}
	}
}

func repoRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func runLua(t *testing.T, L *lua.LState, script string) {
	t.Helper()
	if err := L.DoString(script); err != nil {
		t.Fatal(err)
	}
}

func newVM(t *testing.T, loadAddon bool) *lua.LState {
	t.Helper()
	L := lua.NewState()
	t.Cleanup(L.Close)
	root := repoRoot(t)
	// FrameXML's bit library is present in the real client; provide the exact
	// used operation in this Lua 5.1 test VM without introducing Retail globals.
	bit := L.NewTable()
	L.SetField(bit, "band", L.NewFunction(func(L *lua.LState) int {
		v := ^uint32(0)
		for i := 1; i <= L.GetTop(); i++ {
			v &= uint32(L.CheckNumber(i))
		}
		L.Push(lua.LNumber(v))
		return 1
	}))
	L.SetGlobal("bit", bit)
	L.SetGlobal("dofile", L.NewFunction(func(L *lua.LState) int {
		name := L.CheckString(1)
		if !filepath.IsAbs(name) {
			name = filepath.Join(root, filepath.FromSlash(name))
		}
		if err := L.DoFile(name); err != nil {
			L.RaiseError("%s", err)
		}
		return 0
	}))
	if err := L.DoFile(filepath.Join(root, "addon", "tests", "legacy_mock.lua")); err != nil {
		t.Fatal(err)
	}
	if loadAddon {
		contents, err := os.ReadFile(filepath.Join(root, "addon", "OnyxiaPvE", "OnyxiaPvE.toc"))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(contents), "## Interface: 30300") || !strings.Contains(string(contents), "Poli93") {
			t.Fatal("TOC must target Interface 30300 and credit Poli93")
		}
		count := 0
		for _, row := range strings.Split(string(contents), "\n") {
			row = strings.TrimSpace(row)
			if row == "" || strings.HasPrefix(row, "#") {
				continue
			}
			if !strings.HasSuffix(row, ".lua") {
				t.Fatalf("Unexpected TOC entry: %q", row)
			}
			if err := L.DoFile(filepath.Join(root, "addon", "OnyxiaPvE", row)); err != nil {
				t.Fatal(err)
			}
			count++
		}
		if count != 6 {
			t.Fatalf("Expected six Lua files in verified load order, got %d", count)
		}
	}
	return L
}

func TestLegacyTOCLoadSlashCommandsAndProfileExport(t *testing.T) {
	L := newVM(t, true)
	runLua(t, L, `
assert(C_Timer == nil and C_AddOns == nil and CombatLogGetCurrentEventInfo == nil and GetSpecialization == nil)
TEST_FIRE("ADDON_LOADED", "AnotherAddon")
assert(OnyxiaPvE.saved == nil)
TEST_FIRE("ADDON_LOADED", "OnyxiaPvE")
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
assert(P.saved and P.window and not P.window:IsShown())
SlashCmdList.ONYXIAPVE("")
assert(P.window:IsShown() and P.body:GetText():find("Shadowscall", 1, true))
SlashCmdList.ONYXIAPVE("")
assert(not P.window:IsShown())
SlashCmdList.ONYXIAPVE("export")
assert(P.transfer:IsShown())
local profile = assert(P.JSONDecode(P.transfer.edit:GetText()))
assert(profile.format == "onyxia-pve-character" and profile.client.interface == 30300)
assert(#profile.equipment == 17 and profile.equipment[4].slot == 5)
assert(profile.equipment[1].gems[2] == 0 and profile.equipment[1].gems[3] == 49110)
assert(profile.glyphs[1].spellId == 56821)
assert(profile.professions[1].rank == 409 and profile.professions[2].rank == 72)
assert(profile.talents.activeGroup == 2)
P.tab = 4; P.RefreshUI()
assert(P.body:GetText():find("Poli93", 1, true) and P.body:GetText():find("WoWSims", 1, true))
`)
}

func TestProfileAndBoundedCodecFixture(t *testing.T) {
	L := newVM(t, false)
	if err := L.DoFile(filepath.Join(repoRoot(t), "tools", "tests", "addon_profile.lua")); err != nil {
		t.Fatal(err)
	}
}

func TestResultValidationAndEquipmentSnapshot(t *testing.T) {
	L := newVM(t, true)
	runLua(t, L, `
TEST_FIRE("ADDON_LOADED", "OnyxiaPvE")
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
local value, profile = TEST_RESULT()
assert(P.ValidateResult(value, profile))
assert(P.ProfileEquipmentMatches(profile, value.equipment))
value.equipment[1].gems[2] = 40112
assert(not P.ProfileEquipmentMatches(profile, value.equipment))
assert(P.ValidateResult(value, profile), "Alternative gear results must remain valid comparison records")
local invalid = {
 function(v) v.version = 2 end,
 function(v) v.character.name = "Other" end,
 function(v) v.character.class = "WARLOCK" end,
 function(v) v.character.realm = "Icecrown" end,
 function(v) v.result.dps = 0/0 end,
 function(v) v.result.dps = math.huge end,
 function(v) v.result.iterations = 2.5 end,
 function(v) v.result.duration = 0 end,
 function(v) v.result.targetArmor = -1 end,
 function(v) v.equipment[2].slot = 1 end,
 function(v) v.equipment[1].gems = {[2]=40112} end,
 function(v) v.equipment[1].gems[1] = -1 end,
 function(v) v.equipment[17] = nil end,
 function(v) v.notes[1] = {} end,
}

for i, mutate in ipairs(invalid) do
    local v = TEST_RESULT(); mutate(v)
    local result, err = P.ValidateResult(v, profile)
    assert(result == nil and type(err) == "string", "Invalid result accepted at case " .. i)
end
local hostile = assert(P.JSONDecode('{"text":"loadstring(\\\"owned=true\\\")()"}'))
assert(hostile.text and owned == nil, "Pasted strings must never execute")
`)
}

func TestLegacyCombatLogEffectiveDamagePetsAndPvPFiltering(t *testing.T) {
	L := newVM(t, true)
	runLua(t, L, `
TEST_FIRE("ADDON_LOADED", "OnyxiaPvE")
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
TEST_CLOCK = 20; TEST_FIRE("PLAYER_REGEN_DISABLED")
-- Exactly the old eight-field CLEU header. No hideCaster or raidFlags fields.
TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 20, "SWING_DAMAGE", "Player-1", "Shadowscall", 0x511,
    "Npc-1", "Boss", 0xA48, 100, 10, 1, 0, 0, 0, false, false, false)
TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 21, "SPELL_DAMAGE", "Player-1", "Shadowscall", 0x511,
    "Npc-1", "Boss", 0xA48, 48638, "Sinister Strike", 1, 200, -1, 1, 0, 0, 0, true, false, false)
TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 22, "SPELL_PERIODIC_DAMAGE", "Pet-1", "Pet", 0x1101,
    "Npc-1", "Boss", 0xA48, 123, "Pet DoT", 4, 50, 0, 4, 0, 0, 0, false, false, false)
TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 23, "SWING_DAMAGE", "Guardian-1", "Guardian", 0x2101,
    "Npc-1", "Boss", 0xA48, 40, 0, 1, 0, 0, 0, false, false, false)
assert(P.segment.damage == 380 and P.segment.playerDamage == 290 and P.segment.petDamage == 90)
-- Other players/pets, hostile players, and player-controlled NPCs are excluded.
for _, event in ipairs({
    {"Other-Player", 0x514, 0xA48}, {"Other-Pet", 0x1104, 0xA48},
    {"Player-1", 0x511, 0x548}, {"Player-1", 0x511, 0x948},
}) do
    TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 24, "SWING_DAMAGE", event[1], "Unit", event[2],
        "Target", "Target", event[3], 999, 0, 1, 0, 0, 0, false, false, false)
end
assert(P.segment.damage == 380)
TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 24, "SWING_MISSED", "Player-1", "Shadowscall", 0x511,
    "Npc-1", "Boss", 0xA48, "DODGE")
TEST_FIRE("COMBAT_LOG_EVENT_UNFILTERED", 24, "SPELL_MISSED", "Player-1", "Shadowscall", 0x511,
    "Npc-1", "Boss", 0xA48, 48638, "Sinister Strike", 1, "PARRY")
assert(P.segment.hits == 4 and P.segment.misses == 2 and P.segment.dodges == 1 and P.segment.parries == 1)
TEST_CLOCK = 30
local segment, duration, dps = P.GetCombat()
assert(duration == 10 and dps == 38)
TEST_FIRE("PLAYER_REGEN_ENABLED")
assert(P.segment == nil and P.saved.lastCombat.damage == 380 and P.saved.lastCombat.dps == 38)
P.tab = 2; P.RefreshUI()
assert(P.body:GetText():find("observed DPS", 1, true))
SlashCmdList.ONYXIAPVE("reset")
assert(P.GetCombat() == nil)
`)
}

func TestSegmentTransitionsAndAuditFinalStats(t *testing.T) {
	L := newVM(t, true)
	runLua(t, L, `
TEST_FIRE("ADDON_LOADED", "OnyxiaPvE")
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
-- A dummy can report damage without a prior PLAYER_REGEN_DISABLED event.
P.RecordCombatLog(1, "SWING_DAMAGE", "Player-1", "Shadowscall", 0x511, "Npc-1", "Dummy", 0xA48, 100, 0)
assert(P.segment and P.segment.damage == 100)
local first = P.segment
P.StartCombat(); assert(P.segment == first, "Duplicate combat-start events must not reset damage")
TEST_CLOCK = 15; P.EndCombat()
assert(P.saved.lastCombat.duration == 5 and P.saved.lastCombat.dps == 20)
P.StartCombat(); TEST_CLOCK = 17; P.EndCombat()
assert(P.saved.lastCombat.damage == 100, "Empty segments must not erase the last real segment")
local profile = assert(P.CaptureProfile())
local lines = table.concat(P.AuditProfile(profile), "\n")
assert(lines:find("37.0", 1, true) and lines:find("exceeds", 1, true), "Use final Expertise, including talents/racials")
assert(lines:find("below 350", 1, true), "Low profession skill must not receive maximum JC benefit")
assert(lines:find("Rating-derived hit", 1, true), "Rating bonus must not be presented as total hit")
`)
}

func TestCopyPasteResultWorkflowAndBoundedHistory(t *testing.T) {
	L := newVM(t, true)
	runLua(t, L, `
TEST_FIRE("ADDON_LOADED", "OnyxiaPvE")
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
SlashCmdList.ONYXIAPVE("import")
assert(P.transfer:IsShown())
P.transfer.onAction("not JSON")
assert(#P.saved.results == 0 and P.transfer.status:GetText() ~= "")
for i=1,12 do
    local value = TEST_RESULT(); value.result.dps = 9000+i
    P.ShowResultImport()
    P.transfer.onAction(assert(P.JSONEncode(value)))
end
assert(#P.saved.results == 10 and P.saved.results[1].result.dps == 9012)
assert(P.tab == 3 and P.window:IsShown())
assert(P.body:GetText():find("Equipment matches your current gear", 1, true))
TEST_ITEMS[1] = "item:47688:3817:41398:40112:49110:0:0:0:80"
P.RefreshUI()
assert(P.body:GetText():find("Different equipment", 1, true))
`)
}

func TestAdviceBuildKeyAndExactGearRecommendations(t *testing.T) {
	L := newVM(t, true)
	root := repoRoot(t)
	for _, entry := range []struct{ file, global string }{{"rogue-profile.json", "PROFILE_FIXTURE"}, {"rogue-profile-key.txt", "PROFILE_KEY_FIXTURE"}} {
		data, err := os.ReadFile(filepath.Join(root, "addon", "tests", "fixtures", entry.file))
		if err != nil {
			t.Fatal(err)
		}
		L.SetGlobal(entry.global, lua.LString(strings.TrimSpace(string(data))))
	}
	runLua(t, L, `
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
local fixture = assert(P.JSONDecode(PROFILE_FIXTURE))
assert(P.ProfileKey(fixture) == PROFILE_KEY_FIXTURE, "Lua and TypeScript build keys must be byte-identical")
local function copy(t) return assert(P.JSONDecode(assert(P.JSONEncode(t)))) end
local function advice()
    local value, profile = TEST_RESULT()
    local equipment = copy(value.equipment)
    equipment[16].gems[1] = 40117
    value.advice = {version=1, scope="gems", profileKey=assert(P.ProfileKey(profile)),
        assumptions=P.JSONArray({"Fixture only. Same frozen settings, independent seeds."}),
        comparisons=P.JSONArray({{label="Armor Penetration fixture",dps=9900,stdev=228,iterations=10000,equipment=equipment}})}
    return value, profile
end
local value, profile = advice()
local clean, err = P.ValidateResult(value, profile)
assert(clean, tostring(err))
assert(P.AdviceMatches(clean, profile))
local d, pct, margin, verdict = P.AdviceComparison(clean.result, clean.advice.comparisons[1])
assert(d > margin and pct > 0 and verdict == "Possible improvement")
assert(select(4, P.AdviceComparison(clean.result,{dps=9878,stdev=228,iterations=10000})) == "Inconclusive")
for _, mutate in ipairs({
    function(p) p.equipment[16].gems[1] = 40117 end,
    function(p) p.equipment[1].enchant = 0 end,
    function(p) p.talents.trees[1].talents[1].rank = 4 end,
    function(p) p.glyphs[1].spellId = 99999 end,
    function(p) p.professions[1].rank = 410 end,
    function(p) p.character.race = "Troll" end,
}) do
    local changed = copy(profile); mutate(changed)
    assert(not P.AdviceMatches(clean, changed), "Changed build must make recommendations stale")
end
for i, mutate in ipairs({
    function(v) v.advice.profileKey = "[]" end,
    function(v) v.advice.profileKey = string.rep("x",16385) end,
    function(v) v.advice.scope = "all-gear" end,
    function(v) v.advice.comparisons[1].dps = 0/0 end,
    function(v) v.advice.comparisons[1].iterations = 9999 end,
    function(v) v.advice.comparisons[1].equipment[16].id = 123 end,
    function(v) v.advice.comparisons[1].equipment[16].enchant = 0 end,
    function(v) v.advice.comparisons[1].equipment = copy(v.equipment) end,
    function(v) v.advice.assumptions[1] = string.rep("x",1001) end,
    function(v) v.equipment[1].gems[1] = 40112 end,
}) do
    local v, p = advice(); mutate(v)
    assert(not P.ValidateResult(v,p), "Malformed advice accepted: " .. i)
end
P.ShowResultImport(); P.transfer.onAction(assert(P.JSONEncode(value)))
SlashCmdList.ONYXIAPVE("advice")
assert(P.tab == 3 and P.body:GetText():find("CURRENT:",1,true))
assert(P.body:GetText():find("socket 1",1,true) and P.body:GetText():find("9900.0",1,true))
TEST_ITEMS[16] = "item:51916:3789:40117:0:0:0:0:0:80"
P.RefreshUI()
assert(P.body:GetText():find("STALE / UNVERIFIED",1,true))
assert(not P.AdviceMatches(clean,nil))
`)
}

func TestUpgradeAdviceKindsValidationAndDisplay(t *testing.T) {
	L := newVM(t, true)
	runLua(t, L, `
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
local function copy(t) return assert(P.JSONDecode(assert(P.JSONEncode(t)))) end
local function slot(items, nativeSlot)
    for _, item in ipairs(items) do if item.slot == nativeSlot then return item end end
    error("Missing fixture slot")
end
local function upgrade(kind)
    local value, profile = TEST_RESULT()
    local equipment = copy(value.equipment)
    local item = slot(equipment, 16)
    if kind == "gear" then item.id = 50654; item.enchant = 0; item.gems = P.JSONArray({40117})
    elseif kind == "enchant" then item.enchant = 3790
    else item.gems[1] = 40117 end
    value.advice = {version=2,scope="upgrades",profileKey=assert(P.ProfileKey(profile)),
        assumptions=P.JSONArray({"Fixture only. Same frozen settings."}),
        comparisons=P.JSONArray({{kind=kind,label="Fixture " .. kind .. " upgrade",source="Database candidate; availability needs checking.",
            dps=10000,stdev=228,iterations=10000,equipment=equipment,ignoredField="not stored"}})}
    return value, profile
end
for _, kind in ipairs({"gear","enchant","gems"}) do
    local value, profile = upgrade(kind)
    local clean, err = P.ValidateResult(value,profile)
    assert(clean,tostring(err))
    assert(clean.advice.version == 2 and clean.advice.scope == "upgrades")
    assert(clean.advice.comparisons[1].kind == kind and clean.advice.comparisons[1].ignoredField == nil)
    assert(P.AdviceMatches(clean,profile))
    local changed = copy(profile); changed.character.race = "Troll"
    assert(not P.AdviceMatches(clean,changed))
    P.ShowResultImport(); P.transfer.onAction(assert(P.JSONEncode(value)))
    SlashCmdList.ONYXIAPVE("advice")
    local body = P.body:GetText()
    assert(body:find("CURRENT:",1,true) and body:find("Database candidate",1,true))
    if kind == "gear" then
        assert(body:find("Item #51916 -> Item #50654",1,true) and body:find("Enchant #3789 -> No enchant",1,true))
    elseif kind == "enchant" then
        assert(body:find("Enchant #3789 -> Enchant #3790",1,true))
    else assert(body:find("socket 1",1,true)) end
end
for i, mutate in ipairs({
    function(v) v.advice.version = 3 end,
    function(v) v.advice.scope = "gems" end,
    function(v) v.advice.comparisons[1].kind = "any" end,
    function(v) v.advice.comparisons[1].kind = nil end,
    function(v) v.advice.comparisons[1].source = {} end,
    function(v) v.advice.comparisons[1].source = string.rep("x",601) end,
    function(v) slot(v.advice.comparisons[1].equipment,16).id = 0 end,
    function(v) slot(v.advice.comparisons[1].equipment,17).id = 99999 end,
    function(v) slot(v.advice.comparisons[1].equipment,17).enchant = 0 end,
    function(v) slot(v.advice.comparisons[1].equipment,17).gems[1] = 40117 end,
    function(v) v.advice.comparisons[1].equipment = copy(v.equipment) end,
    function(v) v.advice.comparisons[1].kind = "enchant" end,
    function(v) v.advice.comparisons[1].kind = "gems" end,
}) do
    local value, profile = upgrade("gear"); mutate(value)
    assert(not P.ValidateResult(value,profile),"Invalid gear payload accepted: " .. i)
end
for i, mutate in ipairs({
    function(v) slot(v.advice.comparisons[1].equipment,16).gems[1] = 40117 end,
    function(v) slot(v.advice.comparisons[1].equipment,16).id = 50654 end,
    function(v) slot(v.advice.comparisons[1].equipment,17).enchant = 3790 end,
}) do
    local value, profile = upgrade("enchant"); mutate(value)
    assert(not P.ValidateResult(value,profile),"Invalid enchant payload accepted: " .. i)
end
local value, profile = upgrade("gems")
value.advice.version=1; value.advice.scope="gems"; value.advice.comparisons[1].kind=nil
local old = assert(P.ValidateResult(value,profile))
assert(old.advice.version==1 and old.advice.comparisons[1].kind==nil,"Version 1 gem results remain supported")
local many = upgrade("gems")
local template = copy(many.advice.comparisons[1])
for i=2,12 do local row=copy(template); row.label="Fixture choice " .. i; many.advice.comparisons[i]=row end
assert(P.ValidateResult(many,profile),"Version 2 supports twelve comparisons")
many.advice.comparisons[13]=copy(template); many.advice.comparisons[13].label="Thirteenth"
assert(not P.ValidateResult(many,profile),"Version 2 comparison bound enforced")
many.advice.comparisons[13]=nil; many.advice.version=1; many.advice.scope="gems"
assert(not P.ValidateResult(many,profile),"Version 1 retains its eight-comparison bound")
`)
}
