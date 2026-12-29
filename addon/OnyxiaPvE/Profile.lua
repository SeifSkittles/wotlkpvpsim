-- WoW 3.3.5a profile capture: the active player and active talent group only.
local P = OnyxiaPvE
local slots = {1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18}
local professions = {
    {171, 2259}, {164, 2018}, {333, 7411}, {202, 4036}, {182, 9134},
    {773, 45357}, {755, 25229}, {165, 2108}, {186, 2575}, {393, 8613}, {197, 3908},
}

local function integer(value, fallback)
    value = tonumber(value)
    if not value or value < 0 or value ~= math.floor(value) then return fallback or 0 end
    return value
end

local function parseItem(link)
    local raw = type(link) == "string" and link:match("item:([%d:%-]+)")
    if not raw then return nil end
    local fields = {}
    for field in (raw .. ":"):gmatch("([^:]*):") do fields[#fields + 1] = field end
    local id = integer(fields[1])
    if id == 0 then return nil end
    return id, integer(fields[2]), P.JSONArray({integer(fields[3]), integer(fields[4]), integer(fields[5]), integer(fields[6])})
end

local function captureEquipment(warnings)
    local equipment = P.JSONArray()
    for _, slot in ipairs(slots) do
        local link = GetInventoryItemLink("player", slot)
        local item = {slot = slot, id = 0, enchant = 0, gems = P.JSONArray({0, 0, 0, 0})}
        if link then
            local id, enchant, gemEnchants = parseItem(link)
            if not id then return nil, "Cannot read the item in inventory slot " .. slot .. ". Reopen your character window and export again." end
            item.id, item.enchant, item.link = id, enchant, link
            -- Item hyperlinks store socket enchant IDs, not gem item IDs.
            -- Resolve actual gem item links using the native legacy API. A
            -- nonempty but unresolved socket must never become an empty gem.
            for socket = 1, 4 do
                if gemEnchants[socket] > 0 then
                    if not GetItemGem then return nil, "GetItemGem is unavailable; socketed gems cannot be exported accurately." end
                    local ok, _, gemLink = pcall(GetItemGem, link, socket)
                    local gemID = ok and type(gemLink) == "string" and tonumber((gemLink:match("item:(%d+)")))
                    if not gemID or gemID < 1 then
                        return nil, "Gem " .. socket .. " in inventory slot " .. slot .. " is not cached yet. Open its tooltip and export again."
                    end
                    item.gems[socket] = gemID
                end
            end
        elseif GetInventoryItemTexture and GetInventoryItemTexture("player", slot) then
            -- Do not silently turn a worn but uncached item into an empty slot.
            return nil, "The item in inventory slot " .. slot .. " is not cached yet. Open your character window and export again."
        end
        equipment[#equipment + 1] = item
    end
    return equipment
end

local function captureTalents(group, warnings)
    local result = {activeGroup = group, trees = P.JSONArray()}
    if not GetNumTalentTabs or not GetTalentTabInfo or not GetTalentInfo or not GetNumTalents then
        return nil, "The legacy talent APIs are unavailable on this client."
    end
    for tab = 1, GetNumTalentTabs(false, false) do
        local name, _, points = GetTalentTabInfo(tab, false, false, group)
        local tree = {name = name or ("Tree " .. tab), points = integer(points), talents = P.JSONArray()}
        for index = 1, GetNumTalents(tab, false, false) do
            local talentName, _, tier, column, rank = GetTalentInfo(tab, index, false, false, group)
            if not talentName or not tier or not column or rank == nil then
                return nil, "Talent data is not ready. Open Talents once and export again."
            end
            local talent = {tier = integer(tier), column = integer(column), rank = integer(rank)}
            if GetTalentLink then
                local link = GetTalentLink(tab, index, false, false, group)
                local spell
                -- A talent hyperlink encodes a talent identifier and rank, not a spell ID.
                -- Only accept explicit spell hyperlinks; tier/column is authoritative.
                if type(link) == "string" then spell = tonumber((link:match("spell:(%d+)"))) end
                if spell and spell > 0 then talent.spellId = spell end
            end
            tree.talents[#tree.talents + 1] = talent
        end
        result.trees[#result.trees + 1] = tree
    end
    if #result.trees ~= 3 then return nil, "This export requires the three WotLK talent trees." end
    return result
end

local function captureGlyphs(group, warnings)
    local glyphs = P.JSONArray()
    if not GetGlyphSocketInfo then
        warnings[#warnings + 1] = "Glyph APIs are unavailable; verify glyphs after importing."
        return glyphs
    end
    for socket = 1, 6 do
        -- Blizzard 3.3.5 GlyphUI uses enabled, glyphType, glyphSpell, iconFilename.
        -- Retail's extra tooltip-index return value does not exist on 3.3.5a.
        local enabled, glyphType, spell = GetGlyphSocketInfo(socket, group)
        if enabled and spell and spell > 0 then
            glyphs[#glyphs + 1] = {socket = socket, type = integer(glyphType), spellId = integer(spell)}
        end
    end
    return glyphs
end

local function captureProfessions(warnings)
    local result, names = P.JSONArray(), {}
    if not GetNumSkillLines or not GetSkillLineInfo or not GetSpellInfo then
        warnings[#warnings + 1] = "Profession APIs are unavailable; verify profession bonuses in the simulator."
        return result
    end
    -- GetProfessions is a later API. Match localized skill names to localized
    -- profession spells instead of assuming an English game client. Herbalism
    -- uses the Herbalism skill-bonus spell: the gathering spell is named
    -- "Herb Gathering", which does not match the skill header's name.
    for _, profession in ipairs(professions) do
        local name = GetSpellInfo(profession[2])
        if name then names[name] = profession[1] end
    end
    local seen = {}
    for index = 1, GetNumSkillLines() do
        local name, isHeader, _, rank, _, _, maxRank = GetSkillLineInfo(index)
        local id = names[name]
        if not isHeader and id and not seen[id] then
            result[#result + 1] = {id = id, name = name, rank = integer(rank), maxRank = integer(maxRank)}
            seen[id] = true
        end
    end
    -- Collapsed profession headers hide their children from GetNumSkillLines.
    -- Do not expand the user's skill pane or falsely claim no profession.
    if #result < 2 then warnings[#warnings + 1] = "Fewer than two primary professions were visible. If a profession is missing, expand the profession header in Skills and export again." end
    return result
end

function P.CaptureProfile()
    if not UnitName or not UnitClass or not UnitRace or not UnitLevel or not GetInventoryItemLink then
        return nil, "Player APIs are not ready. Log in to your character first."
    end
    local function capture()
        local warnings = P.JSONArray()
        local _, class = UnitClass("player")
        local _, race = UnitRace("player")
        local name = UnitName("player")
        local level = UnitLevel("player")
        if not name or not class or not race or not level or level < 1 then return nil, "Character data is not ready yet." end
        local equipment, equipmentError = captureEquipment(warnings)
        if not equipment then return nil, equipmentError end
        local group = GetActiveTalentGroup and GetActiveTalentGroup() or 1
        local talents, talentError = captureTalents(group, warnings)
        if not talents then return nil, talentError end
        local version, build, _, interface = GetBuildInfo()
        if integer(interface) ~= 30300 then warnings[#warnings + 1] = "This addon targets the original 3.3.5a interface 30300. Verify this export on other clients." end
        return {
            format = "onyxia-pve-character", version = 1,
            client = {version = tostring(version or ""), build = tostring(build or ""), interface = integer(interface)},
            exportedAt = time(),
            character = {name = name, realm = GetRealmName() or "", level = level, class = class, race = race, faction = UnitFactionGroup("player") or ""},
            equipment = equipment, talents = talents,
            glyphs = captureGlyphs(group, warnings), professions = captureProfessions(warnings), warnings = warnings,
        }
    end
    local ok, result, detail = pcall(capture)
    if ok then return result, detail end
    return nil, "Profile data could not be read: " .. tostring(result)
end

-- Compare actual gear/enchant/gem values, not names, hyperlinks, or item cache.
-- Both arrays use explicit native WoW inventory slot numbers.
function P.ProfileEquipmentMatches(profile, equipment)
    if type(profile) ~= "table" or type(profile.equipment) ~= "table" or type(equipment) ~= "table" then return false end
    local expected, found = {}, {}
    for _, item in ipairs(profile.equipment) do
        if type(item) ~= "table" then return false end
        local slot = integer(item.slot)
        if slot == 0 or expected[slot] then return false end
        expected[slot] = item
    end
    for _, item in ipairs(equipment) do
        if type(item) ~= "table" then return false end
        local slot = integer(item.slot)
        if slot == 0 or found[slot] or not expected[slot] then return false end
        found[slot] = true
        local actual = expected[slot]
        if integer(actual.id) ~= integer(item.id) or integer(actual.enchant) ~= integer(item.enchant) then return false end
        for gem = 1, 4 do
            if integer(actual.gems and actual.gems[gem]) ~= integer(item.gems and item.gems[gem]) then return false end
        end
    end
    for _, slot in ipairs(slots) do if not expected[slot] or not found[slot] then return false end end
    return true
end
