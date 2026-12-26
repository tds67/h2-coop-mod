-- H2 Private Co-op by tds67 / diamondtds
local combat = {}
local avatars = require("avatars")
local threats = require("threats")
local pit = require("pit")
local pit_map = "so_killspree_trainer"
local survival_maps = {
    so_survival_estate = true, so_survival_favela_escape = true, so_survival_mp_backlot = true,
    so_survival_mp_broadcast = true, so_survival_mp_carentan = true, so_survival_mp_crash = true,
    so_survival_mp_vacant = true,
}
local current_map = game:getdvar("mapname")
local on_pit = current_map == pit_map or current_map == "trainer"
local on_survival = survival_maps[current_map] == true
local enemy_outfits = {
    { "body_opforce_merc_shotgun_a", "head_opforce_merc_f" },
    { "body_militia_assault_aa_blk", "head_militia_ba_blk" },
    { "body_militia_assault_aa_wht", "head_militia_a_wht" },
}
local replicas = {}
local previous_actors = {}
local last_shots = {}
local confirmed_hits = {}
local local_trigger
local trigger_time
local shot_number = 0
local guest_active = false
local enemy_outfit
local checked_enemy_models = false
local hit_hud
local shown_hit = 0
local hit_flash_until = 0
local life
local damage_source_life
local damage_received = 0
local wave_decided = false
local wave_session
local last_melee
local completed_wave = 0
local started_wave = 1

local function is_true(value)
    return value == true or value == 1
end

local function round(number)
    return math.floor(number + 0.5)
end

local function axis(number)
    return type(number) == "number" and number == math.floor(number) and math.abs(number) <= 1000000
end

local function active_on_map(state)
    return state and type(state.combat) == "table" and state.combat.map == current_map
end

function combat.waiting_for_host(state)
    if state.you == 1 or not active_on_map(state) then return false end
    for _, peer in ipairs(state.players) do
        if peer.slot == 1 then
            return not peer.position or peer.position.map ~= current_map
        end
    end
    return true
end

local function install_survival(read_lobby)
    local waves
    waves = game:detour("maps/_so_survival", "survival_wave", function()
        local state = read_lobby()
        wave_decided = true
        if active_on_map(state) and state.you ~= 1 then
            wave_session = state.nonce
            -- The stock credit initializer treats a wave below one as a debug run.
            level.current_wave = 1
            return
        end
        wave_session = nil
        waves.invoke(level)
    end)
    threats.install()
end

local function capture_shot(attack)
    if not guest_active then return end
    local angles = player:getplayerangles()
    if not angles then return end
    local pitch = (round(angles.x) + 180) % 360 - 180
    if math.abs(pitch) > 90 then return end
    shot_number = shot_number + 1
    local_trigger = { shot_number, pitch, round(angles.y) % 360, attack }
    trigger_time = game:gettime()
end

function combat.install(read_lobby)
    if not on_pit and not on_survival then return end
    life = require("team").life()
    if on_survival then install_survival(read_lobby) else pit.install() end
    player:onnotify("weapon_fired", function() capture_shot() end)
end

function combat.clear()
    threats.clear()
    pit.clear()
    if next(previous_actors) then previous_actors = {} end
    for id, view in pairs(replicas) do
        avatars.destroy(view)
        replicas[id] = nil
    end
    guest_active = false
    local_trigger = nil
    last_melee = nil
    if hit_hud then hit_hud.alpha = 0 end
end

function combat.reset()
    combat.clear()
    threats.reset()
    pit.reset()
    last_shots = {}
    confirmed_hits = {}
    shown_hit = 0
    hit_flash_until = 0
    damage_source_life = nil
    damage_received = 0
end

function combat.needs_reload(nonce)
    return wave_decided and wave_session ~= nonce
end

function combat.has_suppressed_waves(nonce)
    return wave_session ~= nil and wave_session == nonce
end

local function show_hit(id)
    local now = game:gettime()
    if type(id) == "number" and id > shown_hit then
        shown_hit = id
        hit_flash_until = now + 400
        if not hit_hud then
            hit_hud = game:newhudelem()
            hit_hud.alignx = "center"
            hit_hud.aligny = "middle"
            hit_hud.horzalign = "center"
            hit_hud.vertalign = "middle"
            hit_hud.y = 24
            hit_hud.hidewheninmenu = true
            hit_hud:settext("Hit")
        end
    end
    if hit_hud then hit_hud.alpha = now < hit_flash_until and 1 or 0 end
end

local function update_replica(record, local_origin, players, frame)
    local id, x, y, z, yaw, speed, direction, stance, fire, slot = table.unpack(record)
    if not axis(id) or id < 1 or id > 2047 or not axis(x) or not axis(y) or not axis(z) or
        not axis(yaw) or yaw < 0 or yaw >= 360 then return end

    local origin = vector:new(x, y, z)
    if game:distancesquared(origin, local_origin) > 8000 * 8000 then return end
    local pose = { gear = "rifle", speed = speed, direction = direction, stance = stance, fire = fire or 0 }
    local victim = players[slot]
    if victim then
        local height = stance == "crouch" and 40 or (stance == "prone" and 14 or 60)
        local aim = game:vectortoangles(victim - (origin + vector:new(0, 0, height)))
        pose.pitch = (round(aim.x) + 180) % 360 - 180
        yaw = round(aim.y) % 360
    end
    replicas[id] = avatars.render(replicas[id], enemy_outfit, origin, yaw, pose, false, frame)
    return id
end

local function show_enemies(enemies, local_origin, state)
    if not checked_enemy_models then
        checked_enemy_models = true
        local models = {}
        for _, name in ipairs(game:assetlist("xmodel")) do models[name] = true end
        local favela = enemy_outfits[2]
        if current_map == "so_survival_favela_escape" and models[favela[1]] and models[favela[2]] then
            enemy_outfit = favela
        else
            for _, outfit in ipairs(enemy_outfits) do
                if models[outfit[1]] and models[outfit[2]] then
                    enemy_outfit = outfit
                    break
                end
            end
        end
    end
    if not enemy_outfit then return end

    local players, host_frame = {}, nil
    for _, peer in ipairs(state.players) do
        if peer.slot == 1 then host_frame = peer.frame end
        local position = peer.position
        if position then
            local stance = position.pose and position.pose.stance
            local height = stance == "prone" and 12 or (stance == "crouch" and 30 or 45)
            players[peer.slot] = vector:new(position.x, position.y, position.z + height)
        end
    end

    local seen = {}
    for _, enemy in ipairs(enemies) do
        if type(enemy) == "table" then
            local id = update_replica(enemy, local_origin, players, host_frame)
            if id then seen[id] = true end
        end
    end
    for id, view in pairs(replicas) do
        if not seen[id] then
            avatars.destroy(view)
            replicas[id] = nil
        end
    end
end

local function gather_enemies()
    local enemies = {}
    local actors = {}
    local now = game:gettime()
    local current = {}
    local axis_actors = game:getaiarray("axis")
    for i = 1, #axis_actors do
        local actor = axis_actors[i]
        if is_true(game:isalive(actor)) then
            local origin = actor.origin
            local angles = actor.angles
            local id = actor:getentitynumber()
            if origin and angles and id >= 1 and id <= 2047 then
                actors[id] = actor
                if #enemies < 24 then
                    local yaw = round(angles.y) % 360
                    local last = previous_actors[id]
                    local speed, direction = 0, "move_f"
                    if last and now > last.time and now - last.time <= 250 then
                        local scale = 1000 / (now - last.time)
                        speed, direction = avatars.motion((origin.x - last.x) * scale, (origin.y - last.y) * scale, yaw)
                    end
                    current[id] = { x = origin.x, y = origin.y, time = now }
                    local height = actor:geteye().z - origin.z
                    local stance = height < 24 and "prone" or (height < 48 and "crouch" or "stand")
                    enemies[#enemies + 1] = { id, round(origin.x), round(origin.y), round(origin.z), yaw,
                        speed, direction, stance, threats.shot(id, now) }
                end
            end
        end
    end
    previous_actors = current
    return enemies, actors
end

local function accept_shot(local_player, guest, shot, actors)
    local position = guest and guest.position
    if type(position) ~= "table" or position.map ~= current_map or position.down then return end

    local _, serial, pitch, yaw, x, y, z, body_yaw, stance, attack = table.unpack(shot)
    if not axis(x) or not axis(y) or not axis(z) or not axis(body_yaw) then return end
    local pose = vector:new(x, y, z)
    if game:distancesquared(local_player.origin, pose) > 2500 * 2500 then return end

    if not axis(pitch) or not axis(yaw) or math.abs(pitch) > 90 or yaw < 0 or yaw >= 360 or
        math.abs((yaw - body_yaw + 180) % 360 - 180) > 70 then return end
    local slot = guest.slot
    if type(serial) ~= "number" or serial <= (last_shots[slot] or 0) then return end
    last_shots[slot] = serial

    -- Resolve damage in the host world from the pose saved with this fire request.
    local height = 60
    if stance == "crouch" then height = 40 end
    if stance == "prone" then height = 14 end
    local start = pose + vector:new(0, 0, height)
    local direction = game:anglestoforward(vector:new(pitch, yaw, 0))
    local reach = attack == "melee" and 100 or 4096
    local hit = game:bullettrace(start, start + direction * reach, 1, threats.entity(slot) or local_player)
    local target = hit and hit.entity
    if target and actors[target:getentitynumber()] then
        if on_pit then
            pit.resolve(target, actors[target:getentitynumber()], local_player, hit.position, attack)
            return
        end
        local previous_health = target.health
        local melee = attack == "melee"
        target:dodamage(melee and 100 or 35, hit.position, local_player, local_player,
            melee and "MOD_MELEE" or "MOD_RIFLE_BULLET")
        if type(previous_health) == "number" and type(target.health) == "number" and target.health < previous_health then
            confirmed_hits[slot] = { id = serial, time = game:gettime() }
        end
    end
end

function combat.requested_targets(state)
    local targets = {}
    if on_survival and active_on_map(state) and state.you == 1 and type(state.targets) == "table" then
        for _, target in ipairs(state.targets) do targets[target.slot] = target end
    end
    return targets
end

-- The guest doesn't run a second wave spawner. Send the normal end-of-wave
-- event once so that its local weapon shops unlock as the host progresses.
local function guest_wave(wave, local_player)
    if type(wave) ~= "table" or type(local_player.survival_credit) ~= "number" then return end
    local won = wave.intermission and wave.number or wave.number - 1
    if wave.number == started_wave + 1 and completed_wave == started_wave then
        started_wave = wave.number
        level.current_wave = started_wave
        level:notify("wave_started", started_wave)
    end
    if won ~= completed_wave + 1 then return end
    completed_wave = won
    level:notify("wave_ended", won)
    local_player:scriptcall("maps/_so_survival_h2mod", "add_score", 1000)
end

local function apply_incoming(record, player, position)
    if type(record) ~= "table" or record[1] ~= life then return end
    local _, host_life, total, id = table.unpack(record)
    if type(host_life) ~= "string" or type(total) ~= "number" then return end
    if damage_source_life ~= host_life then
        damage_source_life = host_life
        damage_received = 0
    end
    if total <= damage_received then return end
    local amount = math.min(180, total - damage_received)
    -- Snapshots repeat the total so that a skipped bridge read cannot lose a hit.
    damage_received = total
    if position.down then return end
    local attacker = replicas[id] and replicas[id].entity or player
    player:dodamage(amount, player.origin, attacker, attacker, "MOD_RIFLE_BULLET")
end

function combat.update(state, local_player, position, sample, requested)
    if not life or not active_on_map(state) or position.map ~= current_map then
        combat.clear()
        return
    end
    sample.life = sample.life or life
    if on_pit then pit.update(state, local_player) end
    if state.you ~= 1 then
        if on_pit then sample.combatReady = true
        elseif wave_decided then sample.combatReady = combat.has_suppressed_waves(state.nonce) end
        if not sample.combatReady then
            combat.clear()
            return
        end
        if combat.waiting_for_host(state) then
            -- H2 stops sending positions when the host pauses. Keep the
            -- soldiers in place and discard attacks made during the pause.
            if guest_active then
                for _, view in pairs(replicas) do
                    avatars.render(view, enemy_outfit, view.target, view.yaw,
                        { gear = "rifle", speed = 0, stance = view.stance }, false)
                end
            end
            guest_active = false
            local_trigger = nil
            last_melee = nil
            if hit_hud then hit_hud.alpha = 0 end
            return
        end
        guest_active = not position.down
        if position.down then local_trigger = nil end
        local melee = position.pose.melee
        if last_melee and melee > last_melee then capture_shot("melee") end
        last_melee = melee
        if local_trigger and game:gettime() - trigger_time < 450 then sample.shot = local_trigger end
        if on_survival and type(state.combat.enemies) == "table" and #state.combat.enemies <= 24 then
            guest_wave(state.wave, local_player)
            show_enemies(state.combat.enemies, local_player.origin, state)
        end
        apply_incoming(state.incoming, local_player, position)
        show_hit(state.hit)
        return
    end

    local actors
    if on_pit then
        actors = pit.targets()
        sample.pit = pit.progress()
        if sample.pit.complete then sample.finished = true end
    else
        local enemies
        enemies, actors = gather_enemies()
        sample.enemies = enemies
        sample.damage = threats.update(requested, actors, local_player, position.down, avatars.view)
    end
    if type(state.shots) ~= "table" then return end
    local guests = {}
    for _, entry in ipairs(state.players) do guests[entry.slot] = entry end
    for _, shot in ipairs(state.shots) do
        if type(shot) == "table" and shot[1] ~= 1 then accept_shot(local_player, guests[shot[1]], shot, actors) end
    end
    local hits = {}
    for slot, confirmation in pairs(confirmed_hits) do
        if game:gettime() - confirmation.time < 700 then hits[#hits + 1] = { slot, confirmation.id } end
    end
    sample.hits = hits
end

return combat
