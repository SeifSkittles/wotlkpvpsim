-- Native Lua 5.1 JSON codec. Imported text is data and is never executed.
local P = OnyxiaPvE
local arrayTag = {}
local null = {}
local MAX_BYTES, MAX_DEPTH, MAX_NODES, MAX_ARRAY = 131072, 32, 12000, 5000
P.JSONNull = null

function P.JSONArray(value)
    return setmetatable(value or {}, arrayTag)
end

local function finite(value)
    return value == value and value ~= math.huge and value ~= -math.huge
end

local function validUTF8(value)
    local i, size = 1, #value
    while i <= size do
        local a = value:byte(i)
        if a < 128 then
            i = i + 1
        else
            local count, low, high
            if a >= 194 and a <= 223 then count, low, high = 1, 128, 191
            elseif a == 224 then count, low, high = 2, 160, 191
            elseif a >= 225 and a <= 236 then count, low, high = 2, 128, 191
            elseif a == 237 then count, low, high = 2, 128, 159
            elseif a >= 238 and a <= 239 then count, low, high = 2, 128, 191
            elseif a == 240 then count, low, high = 3, 144, 191
            elseif a >= 241 and a <= 243 then count, low, high = 3, 128, 191
            elseif a == 244 then count, low, high = 3, 128, 143
            else return false end
            if i + count > size then return false end
            local b = value:byte(i + 1)
            if b < low or b > high then return false end
            for offset = 2, count do
                b = value:byte(i + offset)
                if b < 128 or b > 191 then return false end
            end
            i = i + count + 1
        end
    end
    return true
end

local escapes = {['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t'}
local function quote(value)
    if #value > MAX_BYTES then error("JSON string exceeds 128 KiB", 0) end
    if not validUTF8(value) then error("String contains invalid UTF-8", 0) end
    return '"' .. value:gsub('[%z\1-\31\\"]', function(char)
        return escapes[char] or string.format("\\u%04x", char:byte())
    end) .. '"'
end

function P.JSONEncode(value)
    local function encodeAll()
        local active, nodes = {}, 0
        local function encode(item, depth)
            nodes = nodes + 1
            if nodes > MAX_NODES or depth > MAX_DEPTH then error("JSON structure is too large or deeply nested", 0) end
            if item == null then return "null" end
            local kind = type(item)
            if kind == "string" then return quote(item)
            elseif kind == "number" then
                if not finite(item) then error("JSON cannot contain an infinite or NaN number", 0) end
                return string.format("%.17g", item)
            elseif kind == "boolean" then return item and "true" or "false"
            elseif kind ~= "table" then error("Unsupported JSON value: " .. kind, 0) end
            if active[item] then error("JSON cannot contain a table cycle", 0) end
            active[item] = true
            local size, keys, numeric = 0, {}, true
            for key in pairs(item) do
                size = size + 1
                if size > MAX_ARRAY then error("JSON table has too many entries", 0) end
                keys[size] = key
                if type(key) ~= "number" or key < 1 or key ~= math.floor(key) then numeric = false end
            end
            local isArray = getmetatable(item) == arrayTag or (size > 0 and numeric)
            local parts = {}
            if isArray then
                if not numeric or #item ~= size then error("JSON arrays must have consecutive integer keys", 0) end
                for i = 1, size do parts[i] = encode(item[i], depth + 1) end
            else
                for i = 1, size do
                    if type(keys[i]) ~= "string" then error("JSON object keys must be strings", 0) end
                end
                table.sort(keys)
                for i = 1, size do parts[i] = quote(keys[i]) .. ":" .. encode(item[keys[i]], depth + 1) end
            end
            active[item] = nil
            return (isArray and "[" or "{") .. table.concat(parts, ",") .. (isArray and "]" or "}")
        end
        local result = encode(value, 0)
        if #result > MAX_BYTES then error("JSON exceeds 128 KiB", 0) end
        return result
    end
    local ok, result = pcall(encodeAll)
    if ok then return result end
    return nil, tostring(result)
end

local function utf8(code)
    if code < 128 then return string.char(code)
    elseif code < 2048 then return string.char(192 + math.floor(code / 64), 128 + code % 64)
    elseif code < 65536 then return string.char(224 + math.floor(code / 4096), 128 + math.floor(code / 64) % 64, 128 + code % 64)
    else return string.char(240 + math.floor(code / 262144), 128 + math.floor(code / 4096) % 64, 128 + math.floor(code / 64) % 64, 128 + code % 64) end
end

function P.JSONDecode(text)
    if type(text) ~= "string" then return nil, "Paste JSON text first" end
    if #text > MAX_BYTES then return nil, "JSON exceeds 128 KiB" end
    local function decodeAll()
        local position, size, nodes = 1, #text, 0
        local function fail(message) error(message .. " at byte " .. position, 0) end
        local function space()
            while position <= size do
                local b = text:byte(position)
                if b == 32 or b == 9 or b == 10 or b == 13 then position = position + 1 else break end
            end
        end
        local function hex4()
            local digits = text:sub(position, position + 3)
            if #digits ~= 4 or digits:find("[^0-9a-fA-F]") then fail("Invalid Unicode escape") end
            position = position + 4
            return tonumber(digits, 16)
        end
        local unescape = {['"'] = '"', ['\\'] = '\\', ['/'] = '/', b = '\b', f = '\f', n = '\n', r = '\r', t = '\t'}
        local function parseString()
            position = position + 1
            local parts, start = {}, position
            while position <= size do
                local b = text:byte(position)
                if b == 34 then
                    parts[#parts + 1] = text:sub(start, position - 1)
                    position = position + 1
                    local value = table.concat(parts)
                    if not validUTF8(value) then fail("Invalid UTF-8 string") end
                    return value
                elseif b == 92 then
                    parts[#parts + 1] = text:sub(start, position - 1)
                    position = position + 1
                    local escape = text:sub(position, position)
                    position = position + 1
                    if escape == "u" then
                        local code = hex4()
                        if code >= 55296 and code <= 56319 then
                            if text:sub(position, position + 1) ~= "\\u" then fail("Missing low Unicode surrogate") end
                            position = position + 2
                            local low = hex4()
                            if low < 56320 or low > 57343 then fail("Invalid low Unicode surrogate") end
                            code = 65536 + (code - 55296) * 1024 + low - 56320
                        elseif code >= 56320 and code <= 57343 then fail("Unexpected low Unicode surrogate") end
                        parts[#parts + 1] = utf8(code)
                    else
                        if not unescape[escape] then fail("Invalid string escape") end
                        parts[#parts + 1] = unescape[escape]
                    end
                    start = position
                elseif b < 32 then fail("Unescaped control character")
                else position = position + 1 end
            end
            fail("Unterminated string")
        end
        local function digit(b) return b and b >= 48 and b <= 57 end
        local function parseNumber()
            local start = position
            if text:byte(position) == 45 then position = position + 1 end
            if text:byte(position) == 48 then position = position + 1
            elseif digit(text:byte(position)) then
                repeat position = position + 1 until not digit(text:byte(position))
            else fail("Invalid number") end
            if text:byte(position) == 46 then
                position = position + 1
                if not digit(text:byte(position)) then fail("Missing fractional digits") end
                repeat position = position + 1 until not digit(text:byte(position))
            end
            local b = text:byte(position)
            if b == 101 or b == 69 then
                position = position + 1
                b = text:byte(position)
                if b == 43 or b == 45 then position = position + 1 end
                if not digit(text:byte(position)) then fail("Missing exponent digits") end
                repeat position = position + 1 until not digit(text:byte(position))
            end
            local value = tonumber(text:sub(start, position - 1))
            if not value or not finite(value) then fail("Number is outside the supported range") end
            return value
        end
        local parse
        parse = function(depth)
            nodes = nodes + 1
            if nodes > MAX_NODES or depth > MAX_DEPTH then fail("JSON structure is too large or deeply nested") end
            space()
            local char = text:sub(position, position)
            if char == '"' then return parseString()
            elseif char == "{" then
                position = position + 1
                local value, seen = {}, {}
                space()
                if text:sub(position, position) == "}" then position = position + 1; return value end
                while true do
                    space()
                    if text:sub(position, position) ~= '"' then fail("Expected an object key") end
                    local key = parseString()
                    if seen[key] then fail("Duplicate object key") end
                    seen[key] = true
                    space()
                    if text:sub(position, position) ~= ":" then fail("Expected a colon") end
                    position = position + 1
                    value[key] = parse(depth + 1)
                    space()
                    char = text:sub(position, position)
                    position = position + 1
                    if char == "}" then return value elseif char ~= "," then fail("Expected a comma or closing brace") end
                end
            elseif char == "[" then
                position = position + 1
                local value = P.JSONArray()
                space()
                if text:sub(position, position) == "]" then position = position + 1; return value end
                while true do
                    if #value >= MAX_ARRAY then fail("JSON array has too many entries") end
                    value[#value + 1] = parse(depth + 1)
                    space()
                    char = text:sub(position, position)
                    position = position + 1
                    if char == "]" then return value elseif char ~= "," then fail("Expected a comma or closing bracket") end
                end
            elseif char == "-" or digit(text:byte(position)) then return parseNumber()
            elseif text:sub(position, position + 3) == "true" then position = position + 4; return true
            elseif text:sub(position, position + 4) == "false" then position = position + 5; return false
            elseif text:sub(position, position + 3) == "null" then position = position + 4; return null
            end
            fail("Expected a JSON value")
        end
        local result = parse(0)
        space()
        if position <= size then fail("Unexpected text after JSON") end
        return result
    end
    local ok, result = pcall(decodeAll)
    if ok then return result end
    return nil, tostring(result)
end
