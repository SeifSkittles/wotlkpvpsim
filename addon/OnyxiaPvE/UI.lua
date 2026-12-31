local P = OnyxiaPvE
local gold = "|cffd6b46a"
local white = "|cfff0eee6"
local muted = "|cff9ba5ac"
local function safe(value) return (tostring(value or ""):gsub("|", "||")) end
local function number(n) return string.format("%.1f", tonumber(n) or 0) end
local function text(parent, size, x, y, width, template)
    local label = parent:CreateFontString(nil, "OVERLAY", template or "GameFontNormal")
    label:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
    label:SetWidth(width)
    label:SetJustifyH("LEFT")
    label:SetJustifyV("TOP")
    if size then label:SetFont(label:GetFont(), size) end
    return label
end
local function button(parent, label, width, x, y, callback)
    local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
    b:SetSize(width, 25)
    b:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
    b:SetText(label)
    b:SetScript("OnClick", callback)
    return b
end
local function backdrop(frame)
    frame:SetBackdrop({ bgFile = "Interface\\Tooltips\\UI-Tooltip-Background", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
        tile = true, tileSize = 16, edgeSize = 16, insets = { left = 4, right = 4, top = 4, bottom = 4 } })
    frame:SetBackdropColor(0.035, 0.045, 0.055, 0.98)
    frame:SetBackdropBorderColor(0.62, 0.48, 0.25, 1)
end

local function profileText()
    local profile, err = P.CaptureProfile()
    if not profile then return "Character capture failed: " .. safe(err) end
    local c = profile.character
    local lines = { gold .. safe(c.name) .. " - " .. safe(c.realm) .. "|r",
        white .. "Level " .. c.level .. " " .. safe(c.race) .. " " .. safe(c.class) .. "|r", "" }
    local points = {}
    for _, tree in ipairs(profile.talents.trees) do points[#points + 1] = tostring(tree.points) end
    lines[#lines + 1] = "Active talents: " .. table.concat(points, "/")
    for _, profession in ipairs(profile.professions) do
        lines[#lines + 1] = safe(profession.name) .. ": " .. profession.rank .. "/" .. profession.maxRank
    end
    lines[#lines + 1] = ""
    lines[#lines + 1] = gold .. "Character checks|r"
    for _, line in ipairs(P.AuditProfile(profile)) do lines[#lines + 1] = "- " .. safe(line) end
    lines[#lines + 1] = ""
    lines[#lines + 1] = muted .. "Export your profile, import it into the web simulator, then compare complete gear sets. The addon does not infer a DPS upgrade from item level alone.|r"
    return table.concat(lines, "\n")
end

local function combatText()
    local segment, duration, dps = P.GetCombat()
    if not segment then return gold .. "Observed PvE damage|r\n\nAttack an NPC or training dummy to record a segment. Player-controlled opponents are excluded.\n\nThis meter records real damage. Full predictive simulations run in the companion web app." end
    local lines = { gold .. (P.segment and "Current PvE segment" or "Last PvE segment") .. "|r", "",
        white .. number(dps) .. " observed DPS|r", "Effective damage: " .. number(segment.damage),
        "Elapsed: " .. number(duration) .. " seconds", "Player: " .. number(segment.playerDamage) .. "  /  Pets: " .. number(segment.petDamage),
        "Hits: " .. segment.hits .. "  Miss outcomes: " .. segment.misses .. "  Dodged: " .. segment.dodges .. "  Parried: " .. segment.parries,
        "", gold .. "Damage breakdown|r" }
    local rows = {}
    for _, spell in pairs(segment.spells) do rows[#rows + 1] = spell end
    table.sort(rows, function(a, b) return a.damage > b.damage end)
    for i = 1, math.min(10, #rows) do
        local row = rows[i]
        lines[#lines + 1] = string.format("%s%s: %.0f (%.1f%%)", row.pet and "Pet / " or "", safe(row.name), row.damage,
            segment.damage > 0 and 100 * row.damage / segment.damage or 0)
    end
    lines[#lines + 1] = ""
    lines[#lines + 1] = muted .. "Segment time includes downtime while you remain in combat. Overkill is excluded. Observed DPS and full-uptime raid simulations use different conditions.|r"
    return table.concat(lines, "\n")
end

local slotNames = {[1] = "Head", [2] = "Neck", [3] = "Shoulders", [5] = "Chest", [6] = "Waist", [7] = "Legs", [8] = "Feet",
    [9] = "Wrists", [10] = "Hands", [11] = "Ring 1", [12] = "Ring 2", [13] = "Trinket 1", [14] = "Trinket 2",
    [15] = "Back", [16] = "Main hand", [17] = "Off hand", [18] = "Ranged"}
local function gemName(id)
    if not id or id == 0 then return "Empty" end
    local name = GetItemInfo and GetItemInfo(id)
    return name and (safe(name) .. " (#" .. id .. ")") or ("Gem #" .. id)
end
local function itemName(id)
    if not id or id == 0 then return "Empty" end
    local name = GetItemInfo and GetItemInfo(id)
    return name and (safe(name) .. " (#" .. id .. ")") or ("Item #" .. id)
end
local function enchantName(id)
    return id and id > 0 and ("Enchant #" .. id) or "No enchant"
end
local adviceKinds = {gear = "Gear", enchant = "Enchant", gems = "Gems"}

local function appendHealing(lines, result)
    local h = result.healing
    if P.ResultMetric(result) ~= "hps" or not h then return end
    lines[#lines + 1] = string.format("Modeled raid: %.2f would-die events/iteration / %.1f ending missing health per second / %.1f total raid seconds below 35%%", h.raidDeaths, h.unhealedPerSecond, h.secondsBelow35)
    if h.overhealPercent then lines[#lines + 1] = string.format("Overhealing: %.1f%%", h.overhealPercent) end
    if h.secondsOom then lines[#lines + 1] = string.format("Player out of mana: %.1fs/iteration", h.secondsOom) end
    if h.playerDeaths then lines[#lines + 1] = string.format("Player would-die events: %.2f/iteration", h.playerDeaths) end
end

local function appendAdvice(lines, record, profile)
    local advice, base = record.advice, record.result
    local current = P.AdviceMatches(record, profile)
    lines[#lines + 1] = gold .. "Latest simulated upgrade advice|r"
    lines[#lines + 1] = current and "CURRENT: equipment, talents, glyphs, race and profession skill match."
        or "STALE / UNVERIFIED: your build changed or could not be captured. Export and run Gear Advice again before buying or replacing gear, enchants or gems."
    local metric = string.upper(P.ResultMetric(base))
    lines[#lines + 1] = string.format("Current-gear baseline: %.1f %s / %d iterations / %.0fs / %d targets", P.ResultScore(base), metric, base.iterations, base.duration, base.targets)
    appendHealing(lines, base)
    if metric == "HPS" then lines[#lines + 1] = "Effective HPS depends on incoming damage, healing assignments and co-healers. Review survival and mana before choosing gear. Would-die events count lethal damage while the model keeps targets active." end
    lines[#lines + 1] = string.format("Target: level %d / armor %.0f. All comparisons use the same web simulation conditions.", base.targetLevel, base.targetArmor)
    lines[#lines + 1] = "Only the returned gear, enchant and gem choices were tested. This is not an exhaustive gear or rotation optimizer."
    local baselineBySlot = {}
    for _, item in ipairs(record.equipment) do baselineBySlot[item.slot] = item end
    if #advice.comparisons == 0 then lines[#lines + 1] = "No alternative setups were returned for this gear." end
    for i, comparison in ipairs(advice.comparisons) do
        local delta, percent, margin, verdict = P.AdviceComparison(base, comparison)
        lines[#lines + 1] = ""
        lines[#lines + 1] = white .. "#" .. i .. " [" .. (adviceKinds[comparison.kind or "gems"] or "Upgrade") .. "] " .. safe(comparison.label) .. "|r"
        local percentage = P.ResultScore(base) > 0 and string.format("%+.2f%%", percent) or "baseline zero; percent unavailable"
        lines[#lines + 1] = string.format("%.1f %s / %+.1f (%s) vs current / approx. 95%% margin +/- %.1f %s", P.ResultScore(comparison), metric, delta, percentage, margin, metric)
        appendHealing(lines, comparison)
        lines[#lines + 1] = current and verdict or ("Historical comparison: " .. verdict)
        if comparison.source and comparison.source ~= "" then lines[#lines + 1] = muted .. safe(comparison.source) .. "|r" end
        for _, item in ipairs(comparison.equipment) do
            local old = baselineBySlot[item.slot]
            local slot = slotNames[item.slot] or ("Slot " .. item.slot)
            if old.id ~= item.id then
                lines[#lines + 1] = "  " .. slot .. ": " .. itemName(old.id) .. " -> " .. itemName(item.id)
            end
            if old.enchant ~= item.enchant then
                lines[#lines + 1] = "  " .. slot .. " enchant: " .. enchantName(old.enchant) .. " -> " .. enchantName(item.enchant)
            end
            for socket = 1, 4 do
                local before, after = old.gems[socket] or 0, item.gems[socket] or 0
                if before ~= after then
                    lines[#lines + 1] = "  " .. slot .. " / socket " .. socket .. ": " .. gemName(before) .. " -> " .. gemName(after)
                end
            end
        end
    end
    lines[#lines + 1] = ""
    lines[#lines + 1] = muted .. "Inconclusive means the apparent difference fits simulation noise. Margins are approximate, unadjusted for testing several candidates; recheck the best set with more iterations before spending gold.|r"
    for _, note in ipairs(advice.assumptions) do lines[#lines + 1] = muted .. safe(note) .. "|r" end
    lines[#lines + 1] = ""
end

local function resultsText()
    local lines = { gold .. "Gear advice & saved simulations|r", "" }
    local results = P.saved.results
    if #results == 0 then return table.concat(lines, "\n") .. "No results imported.\n\n1. Export your character below.\n2. In the web sim, choose Import > Onyxia PvE Addon.\n3. Review raid buffs, rotation and encounter, then open Gear Advice and run comparisons.\n4. Copy the completed advice result back with Import Result below.\n\nGear Advice runs the full simulator in the companion app and returns gear, enchant and gem changes for the tested choices. The addon cannot execute the Go/WebAssembly engine or make web requests inside WoW. Transfers use copy/paste." end
    local profile = P.CaptureProfile()
    local latestAdvice
    for _, record in ipairs(results) do if record.advice then latestAdvice = record; break end end
    if latestAdvice then appendAdvice(lines, latestAdvice, profile)
    else
        lines[#lines + 1] = "No upgrade advice imported. Export this character, then run Gear Advice in the companion simulator and paste its completed result here."
        lines[#lines + 1] = ""
    end
    lines[#lines + 1] = gold .. "Saved web simulations|r"
    for i, record in ipairs(results) do
        local r = record.result
        local matches = profile and P.ProfileEquipmentMatches(profile, record.equipment)
        lines[#lines + 1] = white .. "#" .. i .. ": " .. number(P.ResultScore(r)) .. " simulated " .. string.upper(P.ResultMetric(r)) .. "|r"
        appendHealing(lines, r)
        lines[#lines + 1] = string.format("%d iterations / %.0fs / %d targets / level %d / armor %.0f", r.iterations, r.duration, r.targets, r.targetLevel, r.targetArmor)
        lines[#lines + 1] = matches and "Equipment matches your current gear." or "Different equipment: a comparison set or an older gear snapshot."
        lines[#lines + 1] = "Talents, buffs, consumes and rotation belong to the exported sim setup; review them in the web app."
        for _, note in ipairs(record.notes or {}) do lines[#lines + 1] = muted .. safe(note) .. "|r" end
        lines[#lines + 1] = ""
    end
    return table.concat(lines, "\n")
end

local function aboutText()
    return gold .. "Onyxia PvE " .. P.VERSION .. "|r\n\nNative Lua addon for Warmane Wrath 3.3.5a, Interface 30300.\n\n"
        .. white .. "Original simulator: Poli93|r\nhttps://github.com/Poli93/wotlkpvpsim\n\n"
        .. white .. "Simulation framework: the WoWSims team|r\nhttps://github.com/wowsims/wotlk\n\n"
        .. "Warmane addon integration: SeifSkittles fork\nhttps://github.com/SeifSkittles/wotlkpvpsim\n\n"
        .. "MIT license and original copyright notices are included.\n\n"
        .. "In game: capture your active talents, glyphs, equipment and professions; check PvE stats; track your own and your pets' damage.\n\n"
        .. "Web app: run the existing DPS or healing engine, compare gear, enchants and gems, and copy a completed result back here. Healing runs use modeled incoming damage and co-healers.\n\n"
        .. "All transfers use copy/paste. No network connection, casting automation or live modification of your character is performed."
end

function P.RefreshUI()
    if not P.window then return end
    local body
    if P.tab == 2 then body = combatText()
    elseif P.tab == 3 then body = resultsText()
    elseif P.tab == 4 then body = aboutText()
    else body = profileText() end
    P.body:SetText(body)
    P.scrollChild:SetHeight(math.max(320, P.body:GetStringHeight() + 16))
    P.scroll:UpdateScrollChildRect()
end

local function showTransfer(title, description, initial, actionLabel, action)
    if not P.transfer then
        local f = CreateFrame("Frame", "OnyxiaPvETransfer", UIParent)
        f:SetSize(650, 435)
        f:SetPoint("CENTER")
        f:SetFrameStrata("DIALOG")
        f:SetMovable(true)
        f:EnableMouse(true)
        f:RegisterForDrag("LeftButton")
        f:SetScript("OnDragStart", function(self) self:StartMoving() end)
        f:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
        backdrop(f)
        f.title = text(f, 17, 18, -17, 570)
        f.description = text(f, 12, 18, -48, 605)
        local close = CreateFrame("Button", nil, f, "UIPanelCloseButton")
        close:SetPoint("TOPRIGHT", -4, -4)
        local scroll = CreateFrame("ScrollFrame", "OnyxiaPvETransferScroll", f, "UIPanelScrollFrameTemplate")
        scroll:SetPoint("TOPLEFT", 20, -100)
        scroll:SetPoint("BOTTOMRIGHT", -42, 63)
        local edit = CreateFrame("EditBox", nil, scroll)
        edit:SetMultiLine(true)
        edit:SetAutoFocus(false)
        edit:SetFontObject(ChatFontNormal)
        edit:SetWidth(578)
        edit:SetHeight(250)
        edit:SetMaxLetters(131072)
        edit:SetScript("OnEscapePressed", function() f:Hide() end)
        edit:SetScript("OnTextChanged", function() scroll:UpdateScrollChildRect() end)
        scroll:SetScrollChild(edit)
        f.edit = edit
        f.action = button(f, "Save result", 125, 18, -386, function() if f.onAction then f.onAction(edit:GetText()) end end)
        f.status = text(f, 11, 155, -390, 458)
        f:Hide()
        P.transfer = f
        table.insert(UISpecialFrames, "OnyxiaPvETransfer")
    end
    local f = P.transfer
    f.title:SetText(gold .. title .. "|r")
    f.description:SetText(description)
    f.edit:SetText(initial or "")
    f.edit:SetCursorPosition(0)
    f.onAction = action
    f.status:SetText("")
    if action then f.action:SetText(actionLabel); f.action:Show() else f.action:Hide() end
    f:Show()
    f.edit:SetFocus()
    if initial and initial ~= "" then f.edit:HighlightText() end
end

function P.ShowProfileExport()
    local profile, err = P.CaptureProfile()
    if not profile then P.Print(err); return end
    local data, encodeError = P.JSONEncode(profile)
    if not data then P.Print(encodeError); return end
    showTransfer("Export character", "Press Ctrl+C. In the web simulator select Import > Onyxia PvE Addon. Review raid buffs before simulating.", data)
end

function P.ShowResultImport()
    showTransfer("Import advice / result", "Paste Copy Advice JSON or Export > Onyxia PvE Addon Result from a completed web run. Saved for this character.", "", "Save result", function(raw)
        local value, err = P.JSONDecode(raw)
        if not value then P.transfer.status:SetText(safe(err)); return end
        local profile, captureError = P.CaptureProfile()
        if not profile then P.transfer.status:SetText(safe(captureError)); return end
        local clean, validationError = P.ValidateResult(value, profile)
        if not clean then P.transfer.status:SetText(safe(validationError)); return end
        table.insert(P.saved.results, 1, clean)
        while #P.saved.results > P.MAX_RESULTS do table.remove(P.saved.results) end
        P.transfer:Hide()
        P.tab = 3
        P.window:Show()
        P.RefreshUI()
        P.Print(clean.advice and "Upgrade advice saved. /opve advice shows gear, enchant and socket changes and checks whether your build still matches."
            or "Simulation result saved. Different equipment is shown as a comparison set.")
    end)
end

function P.CreateUI()
    local f = CreateFrame("Frame", "OnyxiaPvEWindow", UIParent)
    f:SetSize(650, 515)
    local pos = OnyxiaPvEDB.position
    if type(pos) == "table" and type(pos.x) == "number" and type(pos.y) == "number" then
        f:SetPoint("CENTER", UIParent, "CENTER", math.max(-500, math.min(500, pos.x)), math.max(-300, math.min(300, pos.y)))
    else f:SetPoint("CENTER") end
    f:SetFrameStrata("HIGH")
    f:SetMovable(true)
    f:SetClampedToScreen(true)
    f:EnableMouse(true)
    f:RegisterForDrag("LeftButton")
    f:SetScript("OnDragStart", function(self) self:StartMoving() end)
    f:SetScript("OnDragStop", function(self)
        self:StopMovingOrSizing()
        local x, y = self:GetCenter()
        local px, py = UIParent:GetCenter()
        OnyxiaPvEDB.position = { x = x - px, y = y - py }
    end)
    backdrop(f)
    text(f, 19, 20, -17, 500):SetText(gold .. "ONYXIA PvE|r  " .. muted .. "3.3.5a|r")
    text(f, 11, 20, -44, 595):SetText("Inspect your character. Compare in the simulator. Track real PvE damage.")
    local close = CreateFrame("Button", nil, f, "UIPanelCloseButton")
    close:SetPoint("TOPRIGHT", -4, -4)
    P.tab = 1
    for i, label in ipairs({ "Character", "Combat", "Advice / Sims", "Credits" }) do
        local index = i
        button(f, label, 145, 18 + (i - 1) * 153, -69, function()
            P.tab = index
            P.scroll:SetVerticalScroll(0)
            P.RefreshUI()
        end)
    end
    local scroll = CreateFrame("ScrollFrame", "OnyxiaPvEBodyScroll", f, "UIPanelScrollFrameTemplate")
    scroll:SetPoint("TOPLEFT", 23, -107)
    scroll:SetPoint("BOTTOMRIGHT", -42, 87)
    local child = CreateFrame("Frame", nil, scroll)
    child:SetSize(575, 320)
    scroll:SetScrollChild(child)
    P.body = text(child, 12, 0, 0, 570, "GameFontHighlightSmall")
    P.body:SetSpacing(4)
    P.scroll, P.scrollChild = scroll, child
    button(f, "Export Character", 148, 18, -438, P.ShowProfileExport)
    button(f, "Import Result", 148, 176, -438, P.ShowResultImport)
    button(f, "Refresh", 128, 334, -438, P.RefreshUI)
    button(f, "Reset Combat", 148, 472, -438, P.ResetCombat)
    text(f, 11, 20, -478, 610):SetText(muted .. "Original simulator: Poli93 / WoWSims  |  Warmane addon: SeifSkittles fork|r")
    f:SetScript("OnShow", P.RefreshUI)
    local elapsed = 0
    f:SetScript("OnUpdate", function(self, dt)
        elapsed = elapsed + dt
        if elapsed >= 0.5 then
            elapsed = 0
            if P.tab == 2 and P.segment then P.RefreshUI() end
        end
    end)
    f:Hide()
    P.window = f
    table.insert(UISpecialFrames, "OnyxiaPvEWindow")
end
