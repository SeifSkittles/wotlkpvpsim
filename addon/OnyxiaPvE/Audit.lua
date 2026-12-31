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

local function array(value, maximum)
    if type(value) ~= "table" or #value > maximum then return false end
    local count = 0
    for k in pairs(value) do
        if not finite(k, 1, maximum) or k ~= math.floor(k) then return false end
        count = count + 1
    end
    return count == #value
end

local function integer(n, minimum, maximum)
    return finite(n, minimum, maximum) and n == math.floor(n)
end

local function validateEquipment(value)
    if not array(value, 17) or #value ~= 17 then return nil end
    local clean, slots = P.JSONArray(), {}
    for _, item in ipairs(value) do
        if type(item) ~= "table" or not integer(item.slot, 1, 18) or item.slot == 4 or slots[item.slot]
            or not integer(item.id, 0, 10000000) or not integer(item.enchant, 0, 10000000)
            or not array(item.gems, 4) then return nil end
        slots[item.slot] = true
        local gems = P.JSONArray()
        for i, gem in ipairs(item.gems) do
            if not integer(gem, 0, 10000000) then return nil end
            gems[i] = gem
        end
        clean[#clean + 1] = {slot = item.slot, id = item.id, enchant = item.enchant, gems = gems}
    end
    return clean
end

local function strings(value, maximum)
    if not array(value, maximum) then return nil end
    local clean = P.JSONArray()
    for i, s in ipairs(value) do
        if type(s) ~= "string" or #s > 1000 then return nil end
        clean[i] = s
    end
    return clean
end

-- Decode the portable key as data, then rebuild it to require one unambiguous
-- canonical representation. The signature must describe the baseline gear.
local function keyProfile(raw)
    if type(raw) ~= "string" or #raw > 16384 then return nil end
    local rows = P.JSONDecode(raw)
    if not array(rows, 10) or #rows ~= 10 or rows[1] ~= "opve-build-v1"
        or not array(rows[7], 17) or not array(rows[8], 3)
        or not array(rows[9], 6) or not array(rows[10], 2) then return nil end
    local p = {character = {name = rows[2], realm = rows[3], class = rows[4], race = rows[5], level = rows[6]},
        equipment = {}, talents = {trees = {}}, glyphs = {}, professions = {}}
    for _, row in ipairs(rows[7]) do
        if not array(row, 7) or #row ~= 7 then return nil end
        p.equipment[#p.equipment + 1] = {slot = row[1], id = row[2], enchant = row[3], gems = {row[4], row[5], row[6], row[7]}}
    end
    for _, tree in ipairs(rows[8]) do
        if not array(tree, 40) then return nil end
        local talents = {}
        for _, row in ipairs(tree) do
            if not array(row, 3) or #row ~= 3 then return nil end
            talents[#talents + 1] = {tier = row[1], column = row[2], rank = row[3]}
        end
        p.talents.trees[#p.talents.trees + 1] = {talents = talents}
    end
    for _, row in ipairs(rows[9]) do
        if not array(row, 3) or #row ~= 3 then return nil end
        p.glyphs[#p.glyphs + 1] = {socket = row[1], type = row[2], spellId = row[3]}
    end
    for _, row in ipairs(rows[10]) do
        if not array(row, 3) or #row ~= 3 then return nil end
        p.professions[#p.professions + 1] = {id = row[1], rank = row[2], maxRank = row[3]}
    end
    if P.ProfileKey(p) ~= raw then return nil end
    return p
end

function P.ResultMetric(result)
    return result.metric == nil and "dps" or result.metric
end

function P.ResultScore(result)
    return result[P.ResultMetric(result)]
end

local function healingMetrics(value)
    if type(value) ~= "table" then return nil end
    local clean = {}
    for _, field in ipairs({"raidDeaths", "unhealedPerSecond", "secondsBelow35"}) do
        if not finite(value[field], 0, 1000000000) then return nil end
        clean[field] = value[field]
    end
    for _, field in ipairs({"rawHps", "overhealPercent", "secondsOom", "playerDeaths", "playerDeathChance"}) do
        local maximum = field == "overhealPercent" and 100 or field == "playerDeathChance" and 1 or 1000000000
        if value[field] ~= nil then
            if not finite(value[field], 0, maximum) then return nil end
            clean[field] = value[field]
        end
    end
    return clean
end

local function validateAdvice(advice, equipment, character, baseline)
    if type(advice) ~= "table" then return nil end
    local legacy = advice.version == 1 and advice.scope == "gems"
    local upgrades = advice.version == 2 and advice.scope == "upgrades"
    if not (legacy or upgrades) or not array(advice.comparisons, legacy and 8 or 12)
        or (P.ResultMetric(baseline) == "dps" and baseline.dps <= 0) or baseline.iterations < 1000 then return nil end
    local sourceProfile = keyProfile(advice.profileKey)
    if not sourceProfile or sourceProfile.character.name ~= character.name or sourceProfile.character.class ~= character.class
        or sourceProfile.character.realm ~= character.realm or not P.ProfileEquipmentMatches(sourceProfile, equipment) then return nil end
    local assumptions = strings(advice.assumptions, 20)
    if not assumptions then return nil end
    local comparisons, labels = P.JSONArray(), {}
    for _, comparison in ipairs(advice.comparisons) do
        if type(comparison) ~= "table" or type(comparison.label) ~= "string" or #comparison.label < 1 or #comparison.label > 200
            or labels[comparison.label] or P.ResultMetric(comparison) ~= P.ResultMetric(baseline)
            or not finite(P.ResultScore(comparison), 0, 1000000000) or not finite(comparison.stdev, 0, 1000000000)
            or not integer(comparison.iterations, 1000, 10000000) or comparison.iterations ~= baseline.iterations then return nil end
        labels[comparison.label] = true
        local candidate = validateEquipment(comparison.equipment)
        if not candidate then return nil end
        local kind = legacy and "gems" or comparison.kind
        if kind ~= "gems" and kind ~= "gear" and kind ~= "enchant" then return nil end
        if comparison.source ~= nil and (type(comparison.source) ~= "string" or #comparison.source > 600) then return nil end
        local changedSlots, itemChanges, enchantChanges, gemChanges, bySlot = 0, 0, 0, 0, {}
        for _, item in ipairs(equipment) do bySlot[item.slot] = item end
        for _, item in ipairs(candidate) do
            local old = bySlot[item.slot]
            local changed = false
            if old.id ~= item.id then
                itemChanges = itemChanges + 1
                if item.id == 0 then return nil end
                changed = true
            end
            if old.enchant ~= item.enchant then enchantChanges = enchantChanges + 1; changed = true end
            for socket = 1, 4 do
                if (old.gems[socket] or 0) ~= (item.gems[socket] or 0) then gemChanges = gemChanges + 1; changed = true end
            end
            if changed then changedSlots = changedSlots + 1 end
        end
        if changedSlots == 0 then return nil end
        if kind == "gems" and (itemChanges ~= 0 or enchantChanges ~= 0 or gemChanges == 0) then return nil end
        if kind == "enchant" and (itemChanges ~= 0 or enchantChanges ~= 1 or gemChanges ~= 0) then return nil end
        if kind == "gear" and (itemChanges ~= 1 or changedSlots ~= 1) then return nil end
        local healing = comparison.healing and healingMetrics(comparison.healing)
        if P.ResultMetric(baseline) == "hps" and not healing then return nil end
        comparisons[#comparisons + 1] = {label = comparison.label, metric = P.ResultMetric(comparison),
            dps = P.ResultMetric(comparison) == "dps" and comparison.dps or nil,
            hps = P.ResultMetric(comparison) == "hps" and comparison.hps or nil, healing = healing, stdev = comparison.stdev,
            iterations = comparison.iterations, equipment = candidate,
            kind = upgrades and kind or nil, source = upgrades and comparison.source or nil}
    end
    table.sort(comparisons, function(a, b) return P.ResultScore(a) > P.ResultScore(b) end)
    return {version = advice.version, scope = advice.scope, profileKey = advice.profileKey, assumptions = assumptions, comparisons = comparisons}
end

function P.AdviceMatches(record, profile)
    return type(record) == "table" and type(record.advice) == "table"
        and type(record.advice.profileKey) == "string"
        and type(profile) == "table" and P.ProfileKey(profile) == record.advice.profileKey
        and P.ProfileEquipmentMatches(profile, record.equipment) or false
end

function P.AdviceComparison(baseline, candidate)
    local score = P.ResultScore(baseline)
    local delta = P.ResultScore(candidate) - score
    local margin = 1.96 * math.sqrt(baseline.stdev ^ 2 / baseline.iterations + candidate.stdev ^ 2 / candidate.iterations)
    local verdict = delta > margin and "Possible improvement" or delta < -margin and ("Likely lower " .. string.upper(P.ResultMetric(baseline))) or "Inconclusive"
    if P.ResultMetric(baseline) == "hps" then
        verdict = verdict .. " under this healing model"
        if candidate.healing and baseline.healing and candidate.healing.raidDeaths > baseline.healing.raidDeaths then
            verdict = "More modeled raid deaths; review survival before HPS"
        end
    end
    return delta, score > 0 and 100 * delta / score or 0, margin, verdict
end

function P.ValidateResult(value, profile)
    if type(value) ~= "table" or value.format ~= "onyxia-pve-result" or value.version ~= 1 then
        return nil, "Use Export > Onyxia PvE Addon Result in the simulator. Unsupported format/version."
    end
    local c, r = value.character, value.result
    if type(c) ~= "table" or type(r) ~= "table" or type(value.equipment) ~= "table" then return nil, "Missing character, equipment or result." end
    if c.name ~= profile.character.name or c.class ~= profile.character.class then return nil, "This result belongs to a different character/class." end
    if c.realm and c.realm ~= "" and c.realm ~= profile.character.realm then return nil, "This result belongs to a different realm." end
    local metric = P.ResultMetric(r)
    if (metric ~= "dps" and metric ~= "hps") or not finite(P.ResultScore(r), 0, 1000000000) or not finite(r.stdev, 0, 1000000000)
        or not finite(r.iterations, 1, 10000000) or r.iterations ~= math.floor(r.iterations)
        or not finite(r.duration, 1, 86400) or not finite(r.targetLevel, 1, 100)
        or not finite(r.targetArmor, 0, 10000000) or not finite(r.targets, 1, 100)
        or r.targetLevel ~= math.floor(r.targetLevel) or r.targets ~= math.floor(r.targets) then
        return nil, "Invalid or missing simulation metrics. Export a completed PvE simulation."
    end
    local healing = r.healing and healingMetrics(r.healing)
    if metric == "hps" and not healing then return nil, "Missing or invalid healing encounter diagnostics." end
    local equipment = validateEquipment(value.equipment)
    if not equipment then return nil, "Invalid equipment or gems. A complete 17-slot snapshot is required." end
    local notes = strings(value.notes or {}, 20)
    if not notes then return nil, "Invalid result notes." end
    local advice
    if value.advice ~= nil then
        advice = validateAdvice(value.advice, equipment, c, r)
        if not advice then return nil, "Invalid gear/enchant/gem advice or build signature. Export a completed Gear Advice comparison again." end
    end
    -- Store only the defined schema; never save executable strings or arbitrary payloads.
    local clean = { format = value.format, version = 1,
        character = { name = c.name, realm = c.realm, class = c.class },
        result = { metric = metric, dps = metric == "dps" and r.dps or nil, hps = metric == "hps" and r.hps or nil,
            healing = healing, stdev = r.stdev, iterations = r.iterations, duration = r.duration,
            targetLevel = r.targetLevel, targetArmor = r.targetArmor, targets = r.targets },
        equipment = equipment, notes = notes, advice = advice, importedAt = time(), exportedAt = value.exportedAt }
    return clean
end
