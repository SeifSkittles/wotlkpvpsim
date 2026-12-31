-- Deliberately only original 3.3.5a globals. Retail C_* / C_Timer / bit32 APIs do not exist.
TEST_CLOCK = 10
TEST_FRAMES = {}
TEST_CHAT = {}
SlashCmdList = {}
UISpecialFrames = {}
ChatFontNormal = {}
COMBATLOG_OBJECT_TYPE_NPC = 0x800
COMBATLOG_OBJECT_CONTROL_PLAYER = 0x100
COMBATLOG_OBJECT_AFFILIATION_MINE = 0x1
COMBATLOG_OBJECT_TYPE_PET = 0x1000
COMBATLOG_OBJECT_TYPE_GUARDIAN = 0x2000
CR_HIT_MELEE = 6
CR_HIT_SPELL = 8

local methods = {}
function methods:SetScript(event, handler) self.scripts[event] = handler end
function methods:GetScript(event) return self.scripts[event] end
function methods:RegisterEvent(event) self.events[event] = true end
function methods:SetText(value)
    self.value = value
    if self.scripts.OnTextChanged then self.scripts.OnTextChanged(self) end
end
function methods:GetText() return self.value or "" end
function methods:Show()
    local wasShown = self.shown
    self.shown = true
    if not wasShown and self.scripts.OnShow then self.scripts.OnShow(self) end
end
function methods:Hide() self.shown = false end
function methods:IsShown() return self.shown end
function methods:SetSize(w, h) self.width, self.height = w, h end
function methods:SetWidth(w) self.width = w end
function methods:SetHeight(h) self.height = h end
function methods:GetFont() return "Fonts\\FRIZQT__.TTF", 12, "" end
function methods:GetCenter() return 512, 384 end
function methods:GetStringHeight() return math.max(12, #tostring(self.value or "") / 7) end
function methods:SetScrollChild(child) self.scrollChild = child end
function methods:CreateFontString(name, layer, template)
    return CreateFrame("FontString", name, self, template)
end
for _, method in ipairs({"SetPoint", "SetJustifyH", "SetJustifyV", "SetFont", "SetSpacing",
    "SetFrameStrata", "SetMovable", "SetClampedToScreen", "EnableMouse", "RegisterForDrag",
    "StartMoving", "StopMovingOrSizing", "SetBackdrop", "SetBackdropColor", "SetBackdropBorderColor",
    "SetMultiLine", "SetAutoFocus", "SetFontObject", "SetMaxLetters", "SetCursorPosition",
    "SetFocus", "HighlightText", "UpdateScrollChildRect", "SetVerticalScroll"}) do
    methods[method] = function() end
end
function CreateFrame(kind, name, parent, template)
    assert(template ~= "BackdropTemplate", "BackdropTemplate is a Retail API")
    local f = setmetatable({kind = kind, name = name, parent = parent, template = template,
        scripts = {}, events = {}, shown = true}, {__index = methods})
    TEST_FRAMES[#TEST_FRAMES + 1] = f
    if name then _G[name] = f end
    return f
end
UIParent = CreateFrame("Frame", "UIParent")
DEFAULT_CHAT_FRAME = {AddMessage = function(_, text) TEST_CHAT[#TEST_CHAT + 1] = text end}
function TEST_FIRE(event, ...)
    for _, frame in ipairs(TEST_FRAMES) do
        if frame.events[event] and frame.scripts.OnEvent then frame.scripts.OnEvent(frame, event, ...) end
    end
end
function GetTime() return TEST_CLOCK end
function time() return 1800000000 end
function UnitGUID(unit) if unit == "player" then return "Player-1" elseif unit == "pet" then return "Pet-1" end end
function UnitName() return "Shadowscall" end
function UnitClass() return "Rogue", "ROGUE" end
function UnitRace() return "Orc", "Orc" end
function UnitLevel() return 80 end
function UnitFactionGroup() return "Horde" end
function GetRealmName() return "Onyxia" end
function GetBuildInfo() return "3.3.5a", "12340", "Jun 24 2010", 30300 end
TEST_ITEMS = {
    [1] = "|cffa335ee|Hitem:47688:3817:41398:0:49110:0:0:0:80|h[Mask]|h|r",
    [16] = "|cffa335ee|Hitem:51916:3789:40112:0:0:0:0:0:80|h[Axe]|h|r",
    [17] = "|cffa335ee|Hitem:47266:3789:0:0:0:0:0:0:80|h[Offhand]|h|r",
}
function GetInventoryItemLink(_, slot) return TEST_ITEMS[slot] end
function GetInventoryItemTexture(_, slot) return TEST_ITEMS[slot] and "texture" or nil end
function GetItemGem(link, socket)
    local raw = link:match("item:([%d:]+)")
    local fields = {}
    for field in (raw .. ":"):gmatch("([^:]*):") do fields[#fields + 1] = field end
    local id = tonumber(fields[socket + 2]) or 0
    if id > 0 then return "Gem", "item:" .. id .. ":0:0:0:0:0" end
end
function GetActiveTalentGroup() return 2 end
function GetNumTalentTabs() return 3 end
function GetTalentTabInfo(tab, inspect, pet, group)
    assert(inspect == false and pet == false and group == 2)
    return "Tree " .. tab, "icon", tab == 1 and 5 or 0
end
function GetNumTalents() return 1 end
function GetTalentInfo(_, _, inspect, pet, group)
    assert(inspect == false and pet == false and group == 2)
    return "Malice", "icon", 1, 3, 5, 5
end
function GetTalentLink() return "|Htalent:1234:4|h[Malice]|h" end
function GetGlyphSocketInfo(socket, group)
    assert(group == 2)
    if socket == 1 then return true, 1, 56821, "GlyphIcon" end
    return true, socket % 2 == 0 and 2 or 1, nil, nil
end
function GetSpellInfo(id)
    if id == 4036 then return "Engineering" elseif id == 25229 then return "Jewelcrafting" end
    return "Spell " .. id
end
function GetNumSkillLines() return 3 end
function GetSkillLineInfo(index)
    if index == 1 then return "Professions", true, true, 0, 0, 0, 0 end
    if index == 2 then return "Engineering", false, false, 409, 0, 0, 450 end
    return "Jewelcrafting", false, false, 72, 0, 0, 150
end
function GetExpertise() return 37, 37 end
function GetArmorPenetration() return 50.03 end
function GetCombatRatingBonus(id) return id == 6 and 9 or 11 end

function TEST_RESULT()
    local P = OnyxiaPvE
    local profile = assert(P.CaptureProfile())
    return {
        format = "onyxia-pve-result", version = 1,
        character = {name = "Shadowscall", realm = "Onyxia", class = "ROGUE"},
        equipment = assert(P.JSONDecode(assert(P.JSONEncode(profile.equipment)))),
        result = {dps = 9877.6, stdev = 228.6, iterations = 10000, duration = 300,
            targetLevel = 83, targetArmor = 10643, targets = 1},
        notes = P.JSONArray({"Same raid buffs and Combat talents."}), exportedAt = time(),
    }, profile
end
