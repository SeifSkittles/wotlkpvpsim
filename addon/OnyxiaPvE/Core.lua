-- Original simulator: Poli93/wotlkpvpsim, based on the WoWSims team's MIT project.
-- Native addon integration for Warmane Wrath 3.3.5a. See LICENSE and CREDITS.md.
OnyxiaPvE = { VERSION = "1.3.0", MAX_RESULTS = 10 }
local P = OnyxiaPvE

function P.Print(message)
    DEFAULT_CHAT_FRAME:AddMessage("|cffd6b46aOnyxia PvE|r: " .. tostring(message))
end

function P.Changed()
    if P.RefreshUI and P.window and P.window:IsShown() then P.RefreshUI() end
end

function P.CharacterKey()
    return (GetRealmName() or "Unknown") .. ":" .. (UnitName("player") or "Unknown")
end

function P.Initialize()
    if P.saved then return end
    if type(OnyxiaPvEDB) ~= "table" or OnyxiaPvEDB.version ~= 1 then
        OnyxiaPvEDB = { version = 1, characters = {}, position = {} }
    end
    local db = OnyxiaPvEDB
    db.characters = type(db.characters) == "table" and db.characters or {}
    local key = P.CharacterKey()
    db.characters[key] = type(db.characters[key]) == "table" and db.characters[key] or {}
    P.saved = db.characters[key]
    P.saved.results = type(P.saved.results) == "table" and P.saved.results or {}
    local _, class = UnitClass("player")
    local profile = { character = { name = UnitName("player"), realm = GetRealmName(), class = class } }
    local validResults = {}
    if profile then
        for i = 1, math.min(#P.saved.results, P.MAX_RESULTS) do
            local clean = P.ValidateResult(P.saved.results[i], profile)
            if clean then validResults[#validResults + 1] = clean end
        end
    end
    P.saved.results = validResults
    if type(P.saved.lastCombat) ~= "table" or type(P.saved.lastCombat.damage) ~= "number"
        or type(P.saved.lastCombat.duration) ~= "number" or type(P.saved.lastCombat.spells) ~= "table" then
        P.saved.lastCombat = nil
    end
    if P.saved.lastCombat then
        for _, field in ipairs({ "damage", "duration", "playerDamage", "petDamage", "hits", "misses", "dodges", "parries" }) do
            local value = P.saved.lastCombat[field]
            if type(value) ~= "number" or value ~= value or value < 0 or value == math.huge then P.saved.lastCombat = nil; break end
        end
    end
    if P.saved.lastCombat then
        for _, row in pairs(P.saved.lastCombat.spells) do
            if type(row) ~= "table" or type(row.name) ~= "string" or type(row.damage) ~= "number" or row.damage ~= row.damage
                or row.damage < 0 or row.damage == math.huge then P.saved.lastCombat = nil; break end
        end
    end
    while #P.saved.results > P.MAX_RESULTS do table.remove(P.saved.results) end
    P.CreateUI()
    P.Print("Loaded for 3.3.5a. Type /opve. Original simulator: Poli93 and WoWSims.")
end

local events = CreateFrame("Frame")
events:RegisterEvent("ADDON_LOADED")
events:RegisterEvent("PLAYER_LOGIN")
events:RegisterEvent("PLAYER_REGEN_DISABLED")
events:RegisterEvent("PLAYER_REGEN_ENABLED")
events:RegisterEvent("COMBAT_LOG_EVENT_UNFILTERED")
events:RegisterEvent("PLAYER_EQUIPMENT_CHANGED")
events:RegisterEvent("PLAYER_TALENT_UPDATE")
events:RegisterEvent("ACTIVE_TALENT_GROUP_CHANGED")
events:RegisterEvent("GLYPH_ADDED")
events:RegisterEvent("GLYPH_REMOVED")
events:RegisterEvent("GLYPH_UPDATED")
events:RegisterEvent("SKILL_LINES_CHANGED")
events:RegisterEvent("UNIT_LEVEL")
events:RegisterEvent("UNIT_PET")
events:SetScript("OnEvent", function(self, event, ...)
    if event == "ADDON_LOADED" then
        if (...) == "OnyxiaPvE" and IsLoggedIn and IsLoggedIn() then P.Initialize() end
    elseif event == "PLAYER_LOGIN" then
        P.Initialize()
    elseif not P.saved then
        return
    elseif event == "PLAYER_REGEN_DISABLED" then
        P.StartCombat()
    elseif event == "PLAYER_REGEN_ENABLED" then
        P.EndCombat()
    elseif event == "COMBAT_LOG_EVENT_UNFILTERED" then
        -- Original 3.3.5a passes the combat payload directly to OnEvent.
        P.RecordCombatLog(...)
    elseif event == "UNIT_PET" then
        P.UpdatePet()
    else
        P.Changed()
    end
end)

SLASH_ONYXIAPVE1 = "/opve"
SLASH_ONYXIAPVE2 = "/onyxiapve"
SlashCmdList.ONYXIAPVE = function(command)
    if not P.window then return end
    command = string.lower(string.match(command or "", "^%s*(.-)%s*$"))
    if command == "export" then
        P.ShowProfileExport()
    elseif command == "import" then
        P.ShowResultImport()
    elseif command == "advice" then
        P.tab = 3
        P.window:Show()
        P.RefreshUI()
    elseif command == "reset" then
        P.ResetCombat()
        P.Print("Combat segment cleared.")
    elseif command == "help" then
        P.Print("/opve opens the panel; /opve advice shows gear advice; /opve export copies your profile; /opve import saves web results/advice; /opve reset clears the damage segment.")
    else
        if P.window:IsShown() then P.window:Hide() else P.window:Show() end
    end
end
