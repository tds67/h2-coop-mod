-- H2 Private Co-op by tds67 / diamondtds
local threats = {}
local targets = {}
local assignments = {}
local totals = {}
local shots = {}
local range_squared = 2400 * 2400
local next_scan = 0

local function is_true(value)
    return value == true or value == 1
end

local function restore_enemy(assignment)
    local actor = assignment.actor
    if is_true(game:isalive(actor)) and actor.favoriteenemy == assignment.target then
        actor.favoriteenemy = assignment.original
    end
end

local function remove_target(slot)
    next_scan = 0
    local target = targets[slot]
    for id, assignment in pairs(assignments) do
        if assignment.target == target.entity then
            restore_enemy(assignment)
            assignments[id] = nil
        end
    end
    target.entity:setcandamage(false)
    target.entity:freeentitysentient()
    target.entity:setcontents(0)
    targets[slot] = nil
end

function threats.clear()
    shots = {}
    for slot in pairs(targets) do remove_target(slot) end
    for id, assignment in pairs(assignments) do
        restore_enemy(assignment)
        assignments[id] = nil
    end
end

function threats.reset()
    threats.clear()
    totals = {}
end

function threats.install()
    local function record(attacker, slot, cause)
        if cause ~= "MOD_RIFLE_BULLET" and cause ~= "MOD_PISTOL_BULLET" then return end
        if attacker and is_true(game:isai(attacker)) then
            shots[attacker:getentitynumber()] = { time = game:gettime(), slot = slot }
        end
    end
    player:onnotify("damage", function(_, attacker, _, _, cause)
        record(attacker, 1, cause)
    end)
    game:onentitydamage(function(victim, _, attacker, amount, cause)
        for slot, target in pairs(targets) do
            if victim == target.entity then
                if attacker and is_true(game:isai(attacker)) and attacker.team == "axis" and amount > 0 then
                    local id = attacker:getentitynumber()
                    record(attacker, slot, cause)
                    local entry = totals[slot]
                    entry[3] = math.min(2147483647, entry[3] + math.min(amount, 60))
                    entry[4] = id
                end
                -- The host model represents a guest. Apply the damage to the guest player only.
                return 0
            end
        end
    end)
end

function threats.shot(id, now)
    local shot = shots[id]
    if shot and now - shot.time <= 200 then return shot.time, shot.slot end
end

function threats.entity(slot)
    local target = targets[slot]
    return target and target.entity
end

-- Start with soldiers who can see just one player. Give the others to
-- the least targeted visible player, keeping their current target on ties.
local function distribute(actors, player, host_down)
    local choices, loads, selected = {}, {}, {}
    if not next(targets) then return selected end
    local candidates = {}
    if not host_down then candidates[1] = { entity = player, eye = player:geteye() } end
    for slot, target in pairs(targets) do
        candidates[slot] = { entity = target.entity, eye = target.entity.origin + vector:new(0, 0, target.height) }
    end
    for id, actor in pairs(actors) do
        local name = actor.classname
        if type(name) == "string" and name:match("^actor_enemy_so_") then
            local eye, visible = actor:geteye(), {}
            for slot, candidate in pairs(candidates) do
                local distance = game:distancesquared(eye, candidate.eye)
                if distance < range_squared and is_true(game:bullettracepassed(eye, candidate.eye, 0, actor)) then
                    visible[#visible + 1] = { slot = slot, entity = candidate.entity, distance = distance }
                end
            end
            if #visible > 0 then choices[#choices + 1] = { id = id, visible = visible } end
        end
    end
    table.sort(choices, function(a, b)
        if #a.visible == #b.visible then return a.id < b.id end
        return #a.visible < #b.visible
    end)
    for _, choice in ipairs(choices) do
        local prior = assignments[choice.id]
        local best, count, cost
        for _, option in ipairs(choice.visible) do
            local taken = loads[option.slot] or 0
            local distance = prior and prior.target == option.entity and -1 or option.distance
            if not best or taken < count or (taken == count and distance < cost) then
                best, count, cost = option, taken, distance
            end
        end
        selected[choice.id] = best.entity
        loads[best.slot] = count + 1
    end
    return selected
end

function threats.update(requested, actors, player, host_down, avatar_view)
    for slot, target in pairs(targets) do
        if not requested[slot] or requested[slot].life ~= target.life then remove_target(slot) end
    end
    for slot, request in pairs(requested) do
        local view = avatar_view(slot)
        if view then
            if not targets[slot] then
                next_scan = 0
                local entity = view.entity
                if not totals[slot] or totals[slot][2] ~= request.life then totals[slot] = { slot, request.life, 0, 0 } end
                entity.health = 100000
                entity:setcontents(view.contents)
                entity:makeentitysentient("allies")
                entity:setcandamage(true)
                targets[slot] = { entity = entity, life = request.life }
            end
            local pose = request.position.pose or {}
            targets[slot].height = pose.stance == "prone" and 14 or (pose.stance == "crouch" and 35 or 55)
        elseif targets[slot] then
            remove_target(slot)
        end
    end

    for id, assignment in pairs(assignments) do
        if not actors[id] then
            restore_enemy(assignment)
            assignments[id] = nil
        end
    end
    -- Keep expensive visibility traces at 5 Hz while the models move at 20 Hz.
    local now = game:gettime()
    if now >= next_scan then
        next_scan = now + 200
        local selected = distribute(actors, player, host_down)
        for id, actor in pairs(actors) do
            local chosen = selected[id]
            local assignment = assignments[id]
            if assignment and (assignment.actor ~= actor or assignment.target ~= chosen) then
                restore_enemy(assignment)
                assignments[id] = nil
            end
            if chosen then
                if not assignments[id] then
                    assignments[id] = { actor = actor, target = chosen, original = actor.favoriteenemy }
                    actor:getenemyinfo(chosen)
                end
                actor.favoriteenemy = chosen
            end
        end
    end

    local damage = {}
    for _, entry in pairs(totals) do
        if entry[3] > 0 then damage[#damage + 1] = entry end
    end
    return damage
end

return threats
