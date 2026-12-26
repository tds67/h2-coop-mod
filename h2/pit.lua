-- H2 Private Co-op by tds67 / diamondtds
local pit = {}
local panels = {}
local recorded = {}
local applied = {}
local applying
local state
local next_scan = 0
local complete = false
local clock_start
local progress_hud
local course = game:getdvar("mapname") == "trainer" and "Shared Training" or "Shared Pit"

local function plate_key(record)
    return string.format("%d:%d:%d:%s", record[1], record[2], record[3], record[4])
end

local function round(value)
    return math.floor(value + 0.5)
end

local function kind(entity)
    local notes = entity.script_noteworthy
    if notes == "target_friendly" then return "friendly" end
    if notes ~= "target_enemy" then return end
    return entity.script_parameters == "melee" and "melee" or "enemy"
end

local function scan()
    local now = game:gettime()
    if now < next_scan then return end
    next_scan = now + 1000
    for _, notes in ipairs({ "target_enemy", "target_friendly" }) do
        local list = game:getentarray(notes, "script_noteworthy")
        for i = 1, #list do
            local entity = list[i]
            local id = entity:getentitynumber()
            if not panels[id] and entity.origin then
                local base = entity._id_C940
                local origin = base and base.origin or entity.origin
                local record = { round(origin.x), round(origin.y), round(origin.z), kind(entity) }
                local panel = { entity = entity, record = record, key = plate_key(record) }
                panels[id] = panel
                entity:onnotify("hit", function()
                    if not state then return end
                    if state.you == 1 and panel.touched and game:gettime() - panel.touched < 750 then
                        recorded[panel.key] = panel.record
                    elseif state.you ~= 1 and panel.replaying then
                        applied[panel.key] = true
                    end
                    panel.touched = nil
                    panel.replaying = nil
                end)
            end
        end
    end
end

function pit.install()
    level:onnotify("test_cleared", function() complete = true end)
    level:onnotify("player_has_started_course", function() clock_start = game:gettime() end)
    game:onentitydamage(function(victim, _, attacker, _, mod)
        if not state or attacker ~= player then return end
        local panel = panels[victim:getentitynumber()]
        if not panel then return end
        if state.you == 1 then
            local melee = panel.record[4] == "melee"
            if not melee or mod == "MOD_MELEE" then panel.touched = game:gettime() end
        elseif applying ~= panel then
            return 0
        end
    end)
end

function pit.clear()
    state = nil
    if progress_hud then progress_hud.alpha = 0 end
end

function pit.reset()
    pit.clear()
    recorded = {}
    applied = {}
end

function pit.targets()
    scan()
    return panels
end

function pit.resolve(entity, panel, local_player, hit, attack)
    local melee = attack == "melee"
    if panel.record[4] == "melee" and not melee then return end
    panel.touched = game:gettime()
    entity:dodamage(10, hit, local_player, local_player, melee and "MOD_MELEE" or "MOD_RIFLE_BULLET")
end

function pit.progress()
    local plates = {}
    for _, record in pairs(recorded) do
        if #plates < 40 then plates[#plates + 1] = record end
    end
    local start = level.challenge_start_time or clock_start
    return {
        enemies = math.max(0, math.min(64, level._id_CEFF or 0)),
        civilians = math.max(0, math.min(64, level._id_AEA9 or 0)),
        elapsed = start and math.max(0, math.min(3600000, (level.challenge_end_time or game:gettime()) - start)) or 0,
        complete = complete,
        plates = plates,
    }
end

function pit.update(snapshot, local_player)
    state = snapshot
    scan()
    local progress = snapshot.combat.pit
    if snapshot.you == 1 or type(progress) ~= "table" then return end
    if not progress_hud then
        progress_hud = game:newhudelem()
        progress_hud.alignx = "left"
        progress_hud.aligny = "top"
        progress_hud.horzalign = "left"
        progress_hud.x = 16
        progress_hud.y = -78
        progress_hud.hidewheninmenu = true
    end
    progress_hud:settext(string.format("%s  %d targets  %d civilians  %.1fs",
        course, progress.enemies, progress.civilians, progress.elapsed / 1000))
    progress_hud.alpha = 1

    local hits = {}
    for _, record in ipairs(progress.plates) do hits[plate_key(record)] = true end
    local now = game:gettime()
    for _, panel in pairs(panels) do
        if hits[panel.key] and not applied[panel.key] and now >= (panel.next_try or 0) then
            -- A guest may reach the next group later. Retry until its own plate falls.
            applying = panel
            panel.replaying = true
            panel.next_try = now + 500
            local method = panel.record[4] == "melee" and "MOD_MELEE" or "MOD_RIFLE_BULLET"
            panel.entity:dodamage(10, panel.entity.origin, local_player, local_player, method)
            applying = nil
        end
    end
end

return pit
