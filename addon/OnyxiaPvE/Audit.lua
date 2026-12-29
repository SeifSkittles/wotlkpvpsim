local P = OnyxiaPvE
local meleeClasses = { ROGUE = true, WARRIOR = true, DEATHKNIGHT = true, PALADIN = true, SHAMAN = true, DRUID = true }
local enchantSlots = { [1] = "head", [3] = "shoulders", [5] = "chest", [7] = "legs", [8] = "boots",
    [9] = "wrists", [10] = "gloves", [15] = "cloak", [16] = "main hand" }

function P.AuditProfile(profile)
    local lines = {}
    local function add(s) lines[#lines + 1] = s end
    local _, _, _, interface = GetBuildInfo()
    if tonumber(interface) ~= 30300 then add("Client differs from the targeted 3.3.5a / Interface 30300. Check compatibility before exporting.") end
    if profile.character.level ~= 80 then add("The raid-boss comparisons target level 80 characters. Level up before using level 83 caps.") end
    local class = profile.character.class
    add("PvE reference: level 83 boss; attack from behind. Caps are not stat weights.")
    if meleeClasses[class] and GetExpertise then
        local mh, oh = GetExpertise()
        mh, oh = tonumber(mh) or 0, tonumber(oh) or 0
        add(string.format("Current Expertise: main hand %.1f / off hand %.1f. Behind a raid boss: 26 eliminates dodge.", mh, oh))
        if mh > 26 then add("Main-hand Expertise exceeds the rear dodge cap. Compare gear that trades the excess for damage stats.") end
        if mh < 26 then add("Below the rear Expertise cap; simulate the tradeoff before buying Expertise gems.") end
    end
    if GetArmorPenetration then add(string.format("Current Armor Penetration: %.2f%%. Level 80 rating cap is about 1,400; procs and talents can change the required gear.", GetArmorPenetration() or 0)) end
    if GetCombatRatingBonus then
        add(string.format("Rating-derived hit: melee %.2f%% / spells %.2f%%. Talents and raid hit debuffs must be considered separately.",
            GetCombatRatingBonus(CR_HIT_MELEE or 6) or 0, GetCombatRatingBonus(CR_HIT_SPELL or 8) or 0))
    end
    for _, profession in ipairs(profile.professions or {}) do
        if profession.id == 755 and profession.rank < 350 then
            add("Jewelcrafting is below 350: Dragon's Eye gems are not yet usable (370 to learn the cutting recipe).")
        elseif profession.id == 202 and profession.rank < 400 then
            add("Engineering is below 400: Hyperspeed Accelerators need further skill.")
        end
    end
    for _, item in ipairs(profile.equipment or {}) do
        local label = enchantSlots[item.slot]
        if label and item.id > 0 and item.enchant == 0 then
            add("No enchant recorded for " .. label .. ". Check the item's usable enchant options.")
        end
    end
    for _, warning in ipairs(profile.warnings or {}) do add(warning) end
    add("Gear changes interact. Re-sim whole combinations; a higher item level alone does not establish an upgrade.")
    return lines
end

local function finite(n, minimum, maximum)
    return type(n) == "number" and n == n and n >= minimum and n <= maximum
end

function P.ValidateResult(value, profile)
    if type(value) ~= "table" or value.format ~= "onyxia-pve-result" or value.version ~= 1 then
        return nil, "Use Export > Onyxia PvE Addon Result in the simulator. Unsupported format/version."
    end
    local c, r = value.character, value.result
    if type(c) ~= "table" or type(r) ~= "table" or type(value.equipment) ~= "table" then return nil, "Missing character, equipment or result." end
    if c.name ~= profile.character.name or c.class ~= profile.character.class then return nil, "This result belongs to a different character/class." end
    if c.realm and c.realm ~= "" and c.realm ~= profile.character.realm then return nil, "This result belongs to a different realm." end
    if not finite(r.dps, 0, 1000000000) or not finite(r.stdev, 0, 1000000000)
        or not finite(r.iterations, 1, 10000000) or r.iterations ~= math.floor(r.iterations)
        or not finite(r.duration, 1, 86400) or not finite(r.targetLevel, 1, 100)
        or not finite(r.targetArmor, 0, 10000000) or not finite(r.targets, 1, 100)
        or r.targetLevel ~= math.floor(r.targetLevel) or r.targets ~= math.floor(r.targets) then
        return nil, "Invalid or missing simulation metrics. Export a completed PvE simulation."
    end
    local slots, count = {}, 0
    for key, item in pairs(value.equipment) do
        if type(key) ~= "number" or key < 1 or key ~= math.floor(key) or type(item) ~= "table"
            or not finite(item.slot, 1, 18) or item.slot == 4 or item.slot ~= math.floor(item.slot) or slots[item.slot]
            or not finite(item.id, 0, 10000000) or item.id ~= math.floor(item.id)
            or not finite(item.enchant, 0, 10000000) or item.enchant ~= math.floor(item.enchant) or type(item.gems) ~= "table" then
            return nil, "Invalid or duplicate equipment slots in this result."
        end
        slots[item.slot] = true
        count = count + 1
        local gemCount = 0
        for gk, gem in pairs(item.gems) do
            if type(gk) ~= "number" or gk ~= math.floor(gk) or gk < 1 or gk > 4 or not finite(gem, 0, 10000000) or gem ~= math.floor(gem) then
                return nil, "Invalid gem data in this result."
            end
            gemCount = gemCount + 1
        end
        if gemCount ~= #item.gems then return nil, "Sparse gem data in this result." end
    end
    if count ~= 17 or #value.equipment ~= 17 then return nil, "A full 17-slot equipment snapshot is required." end
    if value.notes ~= nil then
        if type(value.notes) ~= "table" or #value.notes > 20 then return nil, "Invalid result notes." end
        for _, note in pairs(value.notes) do if type(note) ~= "string" or #note > 1000 then return nil, "Invalid result note." end end
    end
    -- Store only the defined schema; never save executable strings or arbitrary payloads.
    local clean = { format = value.format, version = 1,
        character = { name = c.name, realm = c.realm, class = c.class },
        result = { dps = r.dps, stdev = r.stdev, iterations = r.iterations, duration = r.duration,
            targetLevel = r.targetLevel, targetArmor = r.targetArmor, targets = r.targets },
        equipment = value.equipment, notes = value.notes or P.JSONArray({}), importedAt = time(), exportedAt = value.exportedAt }
    return clean
end
