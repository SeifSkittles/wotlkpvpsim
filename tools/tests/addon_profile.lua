-- Run from the repository root with a Lua 5.1-compatible interpreter.
-- Uses real addon codec/capture functions and legacy API signatures.
local names = {
    "OnyxiaPvE", "UnitName", "UnitClass", "UnitRace", "UnitLevel", "UnitFactionGroup",
    "GetRealmName", "GetBuildInfo", "GetInventoryItemLink", "GetInventoryItemTexture", "GetItemGem",
    "GetActiveTalentGroup", "GetNumTalentTabs", "GetTalentTabInfo", "GetNumTalents",
    "GetTalentInfo", "GetTalentLink", "GetGlyphSocketInfo", "GetNumSkillLines",
    "GetSkillLineInfo", "GetSpellInfo", "time",
}
local originals = {}
for _, name in ipairs(names) do originals[name] = _G[name] end
OnyxiaPvE = {}
dofile("addon/OnyxiaPvE/Codec.lua")
dofile("addon/OnyxiaPvE/Profile.lua")
local P = OnyxiaPvE
local checks = 0
local function check(value, message)
    checks = checks + 1
    assert(value, message)
end

local result = assert(P.JSONDecode('{"a":[0,false,null,"\\u00e9\\ud83d\\ude00"],"b":{}}'))
check(result.a[1] == 0 and result.a[2] == false and result.a[3] == P.JSONNull, "false/null array positions must survive")
check(result.a[4] == "\195\169\240\159\152\128", "Unicode escape and surrogate pair must become UTF-8")
local roundtrip = assert(P.JSONDecode(assert(P.JSONEncode(result))))
check(roundtrip.a[4] == result.a[4], "Unicode JSON roundtrip")
check(P.JSONEncode(P.JSONArray()) == "[]" and P.JSONEncode({}) == "{}", "empty array/object distinction")
local controls = '\000\001\b\f\n\r\t"\\'
check(assert(P.JSONDecode(assert(P.JSONEncode(controls)))) == controls, "control and quote escaping")
for _, bad in ipairs({'{"a":1,"a":2}', '[1,]', '{"a":}', '01', '-01', '1.', '1e', '1e9999', '"\\ud800"', '"\\udc00"', '"\\x10"', '"\001"', 'true false', '{a:1}', '"\192\128"'}) do
    check(P.JSONDecode(bad) == nil, "malformed JSON must be rejected: " .. bad)
end
check(P.JSONDecode(string.rep("[", 40) .. string.rep("]", 40)) == nil, "depth limit")
check(P.JSONDecode('"' .. string.rep("a", 131073) .. '"') == nil, "input size limit")
check(P.JSONDecode("[" .. string.rep("0,", 5000) .. "0]") == nil, "array entry limit")
local cycle = {}; cycle.self = cycle
check(P.JSONEncode(cycle) == nil, "table cycles rejected")
check(P.JSONEncode(math.huge) == nil, "nonfinite numbers rejected")
check(P.JSONEncode(P.JSONArray({[2] = 4})) == nil, "sparse arrays rejected")

UnitName = function() return "Shadowscall" end
UnitClass = function() return "Voleur", "ROGUE" end
UnitRace = function() return "Orc", "Orc" end
UnitLevel = function() return 80 end
UnitFactionGroup = function() return "Horde" end
GetRealmName = function() return "Onyxia" end
GetBuildInfo = function() return "3.3.5", "12340", "Jun 24 2010", 30300 end
time = function() return 1800000000 end
GetInventoryItemLink = function(_, slot)
    if slot == 1 then return "|cffa335ee|Hitem:47688:3817:3628:0:3879:0:0:0:80|h[Localized item]|h|r" end
end
GetInventoryItemTexture = function(_, slot) if slot == 1 then return "texture" end end
GetItemGem = function(_, socket)
    if socket == 1 then return "Relentless", "|Hitem:41398:0:0:0:0:0:0:0|h[Meta]|h" end
    if socket == 3 then return "Nightmare", "|Hitem:49110:0:0:0:0:0:0:0|h[Tear]|h" end
end
GetActiveTalentGroup = function() return 2 end
GetNumTalentTabs = function() return 3 end
GetTalentTabInfo = function(tab, inspect, pet, group)
    check(inspect == false and pet == false and group == 2, "active talent group passed to tab API")
    return "Tree " .. tab, "icon", tab == 1 and 5 or 0
end
GetNumTalents = function() return 1 end
GetTalentInfo = function(tab, index, inspect, pet, group)
    check(inspect == false and pet == false and group == 2, "active talent group passed to talent API")
    return "Localized Talent", "icon", 1, 3, tab == 1 and 5 or 0, 5
end
GetTalentLink = function() return "|Htalent:1234:4|h[Malice]|h" end
GetGlyphSocketInfo = function(socket, group)
    check(group == 2, "active talent group passed to glyph API")
    if socket == 1 then return true, 1, 56821, "THIS_IS_AN_ICON_NOT_A_SPELL" end
    return true, socket % 2 == 0 and 2 or 1, nil, nil
end
GetSpellInfo = function(id)
    if id == 4036 then return "Ingenierie" elseif id == 25229 then return "Joaillerie" end
end
GetNumSkillLines = function() return 3 end
GetSkillLineInfo = function(index)
    if index == 1 then return "Professions", true, true, 0, 0, 0, 0 end
    if index == 2 then return "Ingenierie", false, false, 409, 0, 0, 450 end
    return "Joaillerie", false, false, 72, 0, 0, 150
end

local profile = assert(P.CaptureProfile())
check(profile.character.class == "ROGUE" and profile.character.race == "Orc", "English character tokens despite localized names")
check(profile.client.interface == 30300 and profile.talents.activeGroup == 2, "original 3.3.5 interface and active group")
check(#profile.equipment == 17 and profile.equipment[4].slot == 5, "native inventory slots omit shirt/tabard")
check(profile.equipment[1].id == 47688 and profile.equipment[1].enchant == 3817, "item and enchant parsed without GetItemInfo")
check(profile.equipment[1].gems[2] == 0 and profile.equipment[1].gems[3] == 49110, "empty gem position retained")
check(profile.equipment[1].gems[1] == 41398, "socket enchant ID resolved to actual gem item ID")
check(profile.glyphs[1].spellId == 56821, "legacy glyph spell is third API return")
check(profile.talents.trees[1].talents[1].spellId == nil, "talent link identifier/rank is not a spell ID")
check(profile.professions[1].id == 202 and profile.professions[1].rank == 409, "localized engineering recognized")
check(profile.professions[2].id == 755 and profile.professions[2].rank == 72, "low JC rank retained honestly")
check(P.ProfileEquipmentMatches(profile, profile.equipment), "identical equipment matches")
local copied = assert(P.JSONDecode(assert(P.JSONEncode(profile.equipment))))
copied[1].gems[2] = 40112
check(not P.ProfileEquipmentMatches(profile, copied), "gem change invalidates prior result")
copied = assert(P.JSONDecode(assert(P.JSONEncode(profile.equipment))))
copied[1].enchant = 0
check(not P.ProfileEquipmentMatches(profile, copied), "enchant change invalidates prior result")
copied = assert(P.JSONDecode(assert(P.JSONEncode(profile.equipment))))
copied[#copied] = nil
check(not P.ProfileEquipmentMatches(profile, copied), "missing equipment slot cannot match")
GetItemGem = function() return nil, nil end
local unresolved, gemError = P.CaptureProfile()
check(unresolved == nil and gemError:find("Gem", 1, true), "uncached gem must not silently become zero or an enchant ID")
GetInventoryItemLink = function() return nil end
GetInventoryItemTexture = function(_, slot) return slot == 1 and "uncached" or nil end
local absent, message = P.CaptureProfile()
check(absent == nil and message:find("not cached", 1, true), "uncached worn item must not be silently exported as empty")
for _, name in ipairs(names) do _G[name] = originals[name] end
print("addon_profile.lua: " .. checks .. " checks passed")
