-- PvE observations, not predicted simulation output. Legacy 3.3.5a CLEU layout.
local P = OnyxiaPvE
local band = bit.band
local NPC = COMBATLOG_OBJECT_TYPE_NPC or 0x800
local PLAYER_CONTROL = COMBATLOG_OBJECT_CONTROL_PLAYER or 0x100
local MINE = COMBATLOG_OBJECT_AFFILIATION_MINE or 0x1
local PET = COMBATLOG_OBJECT_TYPE_PET or 0x1000
local GUARDIAN = COMBATLOG_OBJECT_TYPE_GUARDIAN or 0x2000

function P.UpdatePet()
    P.petGUID = UnitGUID("pet")
end

function P.StartCombat()
    if P.segment then return end
    P.playerGUID = UnitGUID("player")
    P.UpdatePet()
    P.segment = { started = GetTime(), damage = 0, playerDamage = 0, petDamage = 0,
        spells = {}, spellCount = 0, hits = 0, misses = 0, dodges = 0, parries = 0 }
    P.Changed()
end

function P.EndCombat()
    if not P.segment then return end
    local segment = P.segment
    segment.duration = math.max(0.001, GetTime() - segment.started)
    segment.dps = segment.damage / segment.duration
    if segment.damage > 0 then P.saved.lastCombat = segment end
    P.segment = nil
    P.Changed()
end

function P.ResetCombat()
    P.segment = nil
    if P.saved then P.saved.lastCombat = nil end
    P.Changed()
end

function P.GetCombat()
    local segment = P.segment or (P.saved and P.saved.lastCombat)
    if not segment then return nil end
    local duration = segment.duration or math.max(0.001, GetTime() - segment.started)
    return segment, duration, segment.damage / duration
end

function P.RecordCombatLog(timestamp, event, sourceGUID, sourceName, sourceFlags, destGUID, destName, destFlags, ...)
    if not sourceGUID or not destFlags or band(destFlags, NPC) == 0 or band(destFlags, PLAYER_CONTROL) ~= 0 then return end
    local playerGUID = P.playerGUID or UnitGUID("player")
    local isPlayer = sourceGUID == playerGUID
    local isPet = sourceGUID == P.petGUID or (sourceFlags and band(sourceFlags, MINE) ~= 0
        and (band(sourceFlags, PET) ~= 0 or band(sourceFlags, GUARDIAN) ~= 0))
    if not isPlayer and not isPet then return end
    local damageEvent = event == "SWING_DAMAGE" or event == "SPELL_DAMAGE" or event == "RANGE_DAMAGE"
        or event == "SPELL_PERIODIC_DAMAGE" or event == "DAMAGE_SHIELD" or event == "DAMAGE_SPLIT"
    local missedEvent = event == "SWING_MISSED" or event == "SPELL_MISSED" or event == "RANGE_MISSED"
        or event == "SPELL_PERIODIC_MISSED"
    if not damageEvent and not missedEvent then return end
    if not P.segment then P.StartCombat() end
    local segment = P.segment
    if missedEvent then
        local missType = event == "SWING_MISSED" and (...) or select(4, ...)
        segment.misses = segment.misses + 1
        if missType == "DODGE" then segment.dodges = segment.dodges + 1 end
        if missType == "PARRY" then segment.parries = segment.parries + 1 end
        return
    end
    local id, name, amount, overkill
    if event == "SWING_DAMAGE" then
        id, name = 6603, "Melee"
        amount, overkill = ...
    else
        id, name = ...
        amount, overkill = select(4, ...)
    end
    if type(amount) ~= "number" or amount ~= amount or amount < 0 or amount == math.huge then return end
    amount = math.max(0, amount - math.max(0, tonumber(overkill) or 0))
    segment.damage = segment.damage + amount
    if isPlayer then segment.playerDamage = segment.playerDamage + amount
    else segment.petDamage = segment.petDamage + amount end
    segment.hits = segment.hits + 1
    local key = (isPlayer and "player:" or "pet:") .. tostring(id)
    if not segment.spells[key] and segment.spellCount < 200 then
        segment.spells[key] = { name = tostring(name or id), damage = 0, pet = not isPlayer }
        segment.spellCount = segment.spellCount + 1
    end
    if segment.spells[key] then segment.spells[key].damage = segment.spells[key].damage + amount end
end
