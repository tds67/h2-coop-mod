-- H2 Private Co-op by tds67 / diamondtds
-- Runs in H2's server Lua VM. Peers can supply positions, never game commands.
local mode = "__MODE__"
local combat = require("combat")
local avatars = require("avatars")
local directory = "mods/" .. (mode == "campaign" and "tds67_campaign" or mode) .. "/tds67_coop/"
local lobby_file = directory .. "lobby.json"
local position_file = directory .. "position.json"
local max_players = mode == "survival" and 4 or 2
local hud = {}
local wave_hud
local team = require("team")
local status_hud
local active_nonce
local frame = 0
local mission_finished = false
local disconnect_until = 0
local last_lobby_time = 0

local result_text = {
    team_wiped = "Everyone is down. The team lost.",
    partner_died = "A player died. Spec Ops failed.",
    host_ended = "The host ended the shared round.",
    host_finished = "The host finished the shared round.",
}

level:onnotify("special_op_terminated", function() mission_finished = true end)

local function read_lobby()
    if not io.fileexists(lobby_file) then return nil end
    local size = io.filesize(lobby_file)
    if size < 1 or size > 6144 then return nil end

    local ok, state = pcall(json.decode, io.readfile(lobby_file))
    if not ok or type(state) ~= "table" or state.started ~= true or state.mode ~= mode or
        type(state.players) ~= "table" or #state.players > max_players or
        type(state.time) ~= "number" or type(state.you) ~= "number" or
        type(state.nonce) ~= "string" or #state.nonce ~= 32 or not state.nonce:match("^[a-f0-9]+$") then
        return nil
    end

    local age = os.time() - state.time
    if age < 0 or age > 2 then return nil end
    return state
end

local function hud_for(slot)
    if hud[slot] then return hud[slot] end

    local text = game:newhudelem()
    text.alignx = "left"
    text.aligny = "top"
    text.horzalign = "left"
    text.vertalign = "middle"
    text.x = 16
    text.y = -55 + 16 * (slot - 1)
    text.fontscale = 1
    text.hidewhendead = true
    text.hidewheninmenu = true
    text.label = "Co-op P" .. slot .. " (m) "
    hud[slot] = text
    return text
end

local function valid_axis(value)
    return type(value) == "number" and value == math.floor(value) and math.abs(value) <= 1000000
end

local function is_true(value)
    return value == true or value == 1
end

local function update_wave(state, local_map)
    if mode ~= "survival" or state.you == 1 or type(state.wave) ~= "table" or
        not valid_axis(state.wave.number) or state.wave.number < 1 then return end
    for _, peer in ipairs(state.players) do
        if peer.slot == 1 and type(peer.position) == "table" and peer.position.map == local_map then
            if not wave_hud then
                wave_hud = game:newhudelem()
                wave_hud.alignx = "left"
                wave_hud.aligny = "top"
                wave_hud.horzalign = "left"
                wave_hud.vertalign = "middle"
                wave_hud.x = 16
                wave_hud.y = -72
                wave_hud.hidewheninmenu = true
            end
            local label = state.wave.intermission and "Host intermission, wave " or "Host wave "
            if wave_hud.label ~= label then wave_hud.label = label end
            wave_hud:setvalue(state.wave.number)
            wave_hud.alpha = 1
            return
        end
    end
end

local function clear_display()
    if combat then combat.clear() end
    for slot = 1, max_players do avatars.remove(slot) end
end

local function show_status(message)
    if not status_hud then
        status_hud = game:newhudelem()
        status_hud.alignx = "center"
        status_hud.aligny = "middle"
        status_hud.horzalign = "center"
        status_hud.vertalign = "middle"
        status_hud.y = 140
        status_hud.hidewheninmenu = true
    end
    status_hud:settext(message)
    status_hud.alpha = 1
end

local function update()
    local state = read_lobby()
    for _, text in pairs(hud) do text.alpha = 0 end
    if wave_hud then wave_hud.alpha = 0 end
    if status_hud then status_hud.alpha = 0 end

    if not state then
        if active_nonce and game:gettime() - last_lobby_time <= 150 then return end
        clear_display()
        if game:gettime() - last_lobby_time > 500 then team.clear() end
        if game:gettime() < disconnect_until then
            show_status("Co-op disconnected. Reload the map to resume solo play.")
        end
        return
    end
    last_lobby_time = game:gettime()
    if active_nonce ~= state.nonce then
        clear_display()
        active_nonce = state.nonce
        team.clear()
        if combat then combat.reset() end
    end
    if type(state.result) == "table" then
        clear_display()
        disconnect_until = 0
        team.clear(state.result.reason)
        local message = result_text[state.result.reason]
        if message then show_status(message) end
        return
    end

    local map = game:getdvar("mapname")
    if not map:match("^[a-z0-9_]+$") or #map > 64 then
        clear_display()
        return
    end

    if combat and state.combat and map == state.combat.map and state.you ~= 1 then
        if combat.needs_reload(state.nonce) then
            show_status("Reload this map to join shared combat.")
        else
            if combat.waiting_for_host(state) then show_status("Waiting for the host to load or resume.") end
            if combat.has_suppressed_waves(state.nonce) then disconnect_until = game:gettime() + 6500 end
        end
    end

    local local_player = game:getentbynum(0)
    local origin = local_player and local_player.origin
    if not origin then
        clear_display()
        return
    end

    local alive = is_true(game:isalive(local_player))
    local angles = local_player:getplayerangles()
    local position = {
        map = map,
        x = math.floor(origin.x + 0.5),
        y = math.floor(origin.y + 0.5),
        z = math.floor(origin.z + 0.5),
        yaw = angles and (math.floor(angles.y + 0.5) % 360) or 0,
        down = false
    }
    frame = (frame + 1) % 2147483647
    local sample = { nonce = state.nonce, time = os.time(), position = alive and position or nil, frame = frame, help = 0 }
    if mode == "survival" and state.you == 1 and valid_axis(level.current_wave) and level.current_wave >= 1 then
        local intermission = level.survival_wave_intermission
        sample.wave = { number = level.current_wave, intermission = intermission == true or intermission == 1 }
    end
    team.update(state, sample, position, alive)
    if alive then position.pose = avatars.sample(local_player, position.yaw, position.down, angles and angles.x or 0) end
    if state.combat and state.you == 1 and map == state.combat.map and mission_finished and mode == "survival" then
        sample.finished = true
        clear_display()
        io.writefile(position_file, json.encode(sample), false)
        return
    end
    local targets = combat and alive and combat.requested_targets(state) or {}
    local seen = {}
    for _, peer in ipairs(state.players) do
        if type(peer) == "table" and type(peer.slot) == "number" and peer.slot == math.floor(peer.slot) and
            peer.slot >= 1 and peer.slot <= max_players and peer.slot ~= state.you then
            local target = targets[peer.slot]
            local remote = target and target.position or peer.position
            if type(remote) == "table" and remote.map == map and
                valid_axis(remote.x) and valid_axis(remote.y) and valid_axis(remote.z) and
                valid_axis(remote.yaw) and remote.yaw >= 0 and remote.yaw < 360 then
                local dx, dy, dz = remote.x - origin.x, remote.y - origin.y, remote.z - origin.z
                local distance = math.floor(math.sqrt(dx * dx + dy * dy + dz * dz) * 0.0254 + 0.5)
                local text = hud_for(peer.slot)
                local label = "Co-op P" .. peer.slot .. (remote.dead and " OUT (m) " or (remote.down and " DOWN (m) " or " (m) "))
                if text.label ~= label then text.label = label end
                text:setvalue(distance)
                text.alpha = 1
                if not remote.dead and distance <= 200 then
                    seen[peer.slot] = true
                    avatars.show(peer.slot, remote, distance < 1, peer.frame)
                end
            elseif not remote then
                -- One missed bridge read shouldn't destroy the model. Keep
                -- the visual only, never a stale target or firing request.
                local view = avatars.view(peer.slot)
                if view and game:gettime() - view.seen <= 150 then seen[peer.slot] = true end
            end
        end
    end
    for slot in pairs(targets) do
        if not seen[slot] then targets[slot] = nil end
    end
    if combat then
        if alive then combat.update(state, local_player, position, sample, targets)
        else combat.clear() end
    end
    for slot = 1, max_players do
        if not seen[slot] then avatars.remove(slot) end
    end
    io.writefile(position_file, json.encode(sample), false)
    update_wave(state, map)
end

team.install(mode)
if combat then combat.install(read_lobby) end
game:oninterval(update, 50)
