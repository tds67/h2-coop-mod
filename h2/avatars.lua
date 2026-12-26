-- H2 Private Co-op by tds67 / diamondtds
local avatars = {}
local movement = require("movement")
local slots = {}
local wardrobe
local weapon_models
local world_models = {}
local selected, selected_id
local effects = {}
local fire = 0
local melee = 0
local swinging = false
local warned = false
local weapon_tag = "tag_weapon_right"
local pose_script = "scripts/tds67_coop_pose"

-- Only attach weapon models already loaded by this map. The network carries
-- a number, never a filename or a console command.
local function model_id(name)
    local id = 0
    for i = 1, #name do id = (id * 131 + name:byte(i)) % 2147483647 end
    return id
end

local function load_effects()
    local loaded = {}
    for _, name in ipairs(game:assetlist("fx")) do loaded[name] = true end
    local function add(key, name)
        if not loaded[name] then return end
        local ok, index = pcall(function() return game:loadfx(name) end)
        if ok then effects[key] = index end
    end
    add("pistol", "fx/muzzleflashes/beretta_flash_wv")
    add("rifle", "fx/muzzleflashes/m16_flash_wv")
    for _, material in ipairs({ "wood", "metalhit", "brick", "glass", "dirt", "sand", "plaster", "concrete", "rock", "water" }) do
        add(material, "vfx/weaponimpact/small_" .. material .. "_1")
    end
    add("flesh", "vfx/weaponimpact/flesh_impact_noblood")
    add("wood_mark", "vfx/weaponimpact/small_wood_1_decal_1")
    add("mud_mark", "vfx/weaponimpact/small_mud_decal")
    effects.metal = effects.metalhit
end

load_effects()

-- These counters drive visuals only. Damage still needs a separate host trace.
player:onnotify("weapon_fired", function() fire = (fire + 1) % 2147483647 end)

local function first_loaded(available, choices)
    for _, name in ipairs(choices) do
        if available[name] then return name end
    end
end

local function choose_models()
    if wardrobe then return end

    local available = {}
    for _, name in ipairs(game:assetlist("xmodel")) do
        available[name] = true
        if name:match("^h2_weapon_") or name:match("^weapon_") or name:match("^wpn_h1_.+_npc") then
            world_models[model_id(name)] = name
        end
    end
    local choices = {
        { "body_us_army_assault_a", "head_us_army_a" },
        { "body_us_army_assault_b", "head_us_army_b" },
        { "body_us_army_assault_c", "head_us_army_c" },
        { "body_forest_tf141_assault_b", "head_tf141_scarecrow" },
        { "body_ally_arab_trn_smg_a", "head_trn_hamed" },
        { "body_us_army_assault_a_unarmed", "head_us_army_a" },
    }
    wardrobe = {}
    for _, outfit in ipairs(choices) do
        if available[outfit[1]] and available[outfit[2]] then wardrobe[#wardrobe + 1] = outfit end
    end
    weapon_models = {
        rifle = first_loaded(available, { "h2_weapon_m4_grunt", "h2_weapon_m4", "h2_weapon_ak47", "weapon_m4", "weapon_ak47" }),
        pistol = first_loaded(available, { "h2_weapon_usp", "h2_weapon_beretta", "weapon_usp", "h2_weapon_beretta_base" }),
        knife = first_loaded(available, { "weapon_parabolic_knife" }),
    }
end

function avatars.motion(x, y, yaw)
    local speed = math.min(500, math.floor(math.sqrt(x * x + y * y) + 0.5))
    local angle = math.rad(yaw)
    local forward = x * math.cos(angle) + y * math.sin(angle)
    local left = -x * math.sin(angle) + y * math.cos(angle)
    local direction = "move_f"
    if math.abs(left) > math.abs(forward) then
        direction = left > 0 and "move_l" or "move_r"
    elseif forward < 0 then
        direction = "move_b"
    end

    return speed, direction
end

function avatars.sample(player, yaw, down, pitch)
    local stance = down and "prone" or player:getstance()
    if stance ~= "crouch" and stance ~= "prone" then stance = "stand" end
    local velocity = player:getvelocity()
    local speed, direction = avatars.motion(velocity and velocity.x or 0, velocity and velocity.y or 0, yaw)
    local active = player:ismeleeing()
    active = active == true or active == 1
    if active and not swinging then melee = (melee + 1) % 2147483647 end
    swinging = active
    pitch = (math.floor(pitch + 0.5) + 180) % 360 - 180
    local weapon = player:getcurrentweapon()
    if weapon ~= selected then
        selected, selected_id = weapon, nil
        if type(weapon) == "string" and weapon ~= "none" and weapon ~= "" then
            choose_models()
            local ok, model = pcall(function() return game:getweaponmodel(weapon) end)
            if ok and type(model) == "string" and world_models[model_id(model)] == model then
                selected_id = model_id(model)
            end
        end
    end
    local gear = "none"
    if type(weapon) == "string" and weapon ~= "none" and weapon ~= "" then
        gear = game:weaponclass(weapon) == "pistol" and "pistol" or "rifle"
    end
    return { stance = stance, speed = speed, direction = direction, gear = gear, weapon = selected_id,
        pitch = math.max(-90, math.min(90, pitch)), fire = fire, melee = melee }
end

function avatars.destroy(view)
    view.entity:unlink()
    view.entity:delete()
    view.mover:delete()
end

function avatars.remove(slot)
    local view = slots[slot]
    if view then
        avatars.destroy(view)
        slots[slot] = nil
    end
end

local function move(view, origin, yaw, frame, stopped)
    local now = game:gettime()
    local current = view.mover.origin
    local x, y, z, reset = movement.step(view.track, current, origin, frame, now, stopped)
    if reset then
        view.mover.origin = origin
        view.track = movement.new(origin, frame, now)
    elseif math.abs(x - current.x) + math.abs(y - current.y) + math.abs(z - current.z) > 0.01 then
        view.mover:moveto(vector:new(x, y, z), 0.05)
    end
    if view.track.pending then return end
    view.target = origin
    if view.yaw ~= yaw then
        local angle = view.mover.angles.y
        local turn = (yaw - angle + 180) % 360 - 180
        view.mover:rotateto(vector:new(0, angle + turn, 0), 0.05)
        view.yaw = yaw
    end
end

local function equip(view, gear, weapon)
    local model = weapon_models[gear]
    if gear == "pistol" or gear == "rifle" then model = world_models[weapon] or model end
    if model == view.weapon then return end
    if view.weapon then view.entity:detach(view.weapon, view.tag) end
    view.tag = gear == "knife" and "tag_inhand" or weapon_tag
    if model then view.entity:attach(model, view.tag, 1) end
    view.weapon = model
end

-- Cosmetic only. The host resolves hits separately, so replaying a shot
-- can't hurt a second enemy or damage the other player.
local function fire_effect(view, pose)
    local direction = game:anglestoforward(vector:new(pose.pitch or 0, view.yaw, 0))
    local height = pose.stance == "prone" and 14 or (pose.stance == "crouch" and 40 or 60)
    local eye = view.target + vector:new(0, 0, height)
    local muzzle = eye + direction * 22
    if view.weapon then
        local ok, flash = pcall(function() return view.entity:gettagorigin("tag_flash") end)
        if ok and flash and game:distancesquared(eye, flash) < 90 * 90 then muzzle = flash end
    end
    local effect = effects[pose.gear]
    if effect then game:playfx(effect, muzzle, direction) end
    local hit = game:bullettrace(eye, eye + direction * 4096, 1, view.entity)
    if not hit or not hit.position then return end
    game:bullettracer(muzzle, hit.position, 1)
    if hit.fraction and hit.fraction < 1 and hit.normal then
        -- H2 reports material variants such as wood_solid.
        local surface = type(hit.surfacetype) == "string" and hit.surfacetype:match("^[a-z]+")
        if hit.entity and (hit.entity == player or game:isai(hit.entity) == 1) then surface = "flesh" end
        local impact = effects[surface] or effects.concrete
        if impact then game:playfx(impact, hit.position, hit.normal) end
        local mark = surface and effects[surface .. "_mark"]
        if mark and not hit.entity then game:playfx(mark, hit.position, hit.normal) end
    end
end

local function animate(view, pose, down)
    local now = game:gettime()
    local fired = view.fire and pose.fire and pose.fire > view.fire
    local swung = view.melee and pose.melee and pose.melee > view.melee
    view.fire, view.melee = pose.fire, pose.melee

    local action = ""
    if down then
        view.knife_until = nil
        view.recoil_until = nil
    elseif swung and not view.knife_until then
        action = "melee"
        view.knife_until = now + 550
        view.recoil_until = nil
    elseif view.knife_until and now < view.knife_until then
        return
    else
        view.knife_until = nil
        if fired then
            action = "fire"
            view.recoil_until = now + 200
        elseif view.recoil_until and now >= view.recoil_until then
            action = "release"
            view.recoil_until = nil
        end
    end

    local stance = down and "prone" or (pose.stance or "stand")
    local speed = pose.speed or 0
    local direction = pose.direction or "move_f"
    local pitch = down and 0 or (pose.pitch or 0)
    -- Short kick on each new shot, even when several updates repeat the counter.
    if view.recoil_until and view.recoil_until - now > 100 then pitch = pitch - 5 end
    local gear = view.knife_until and "knife" or pose.gear
    equip(view, gear, pose.weapon)
    if fired and not down and gear ~= "none" then pcall(fire_effect, view, pose) end
    if action == "" and view.stance == stance and view.speed == speed and view.gear == gear and
        view.pitch == pitch and view.direction == direction then return end
    view.stance, view.speed, view.gear = stance, speed, gear
    view.pitch, view.direction = pitch, direction
    view.entity:scriptcall(pose_script, "apply", stance, speed, direction, gear == "pistol", pitch, action)
end

-- Guests render host infantry with the same rig and motion as teammates.
function avatars.render(view, outfit, origin, yaw, pose, down, frame)
    choose_models()
    if not view then
        -- A running animation moves its own root in H2, overriding moveto.
        -- Move a plain parent so the feet stay with the network position.
        local mover = game:spawn("script_model", origin)
        mover:setmodel("tag_origin")
        mover:setcontents(0)
        mover.angles = vector:new(0, yaw, 0)
        local entity = game:spawn("script_model", origin)
        entity:setmodel(outfit[1])
        entity:attach(outfit[2], "", 1)
        local contents = entity:setcontents(0)
        entity.angles = vector:new(0, yaw, 0)
        entity:linkto(mover)
        view = { entity = entity, mover = mover, contents = contents, target = origin, yaw = yaw,
            track = movement.new(origin, frame, game:gettime()) }
    else
        move(view, origin, yaw, frame, down or pose.speed == 0)
    end
    if game:gettime() - view.track.time >= 200 then pose.speed = 0 end
    if not view.fallback then
        local ok, reason = pcall(animate, view, pose, down)
        if not ok then
            if not warned then
                print("[H2 Co-op] Animation failed: " .. tostring(reason))
                warned = true
            end
            view.fallback = true
            local idle = pcall(function() view.entity:scriptcall(pose_script, "idle") end)
            if not idle then view.entity:hide() end
        end
    end
    return view
end

function avatars.show(slot, position, hidden, frame)
    choose_models()
    if #wardrobe == 0 then return end
    local outfit = wardrobe[(slot - 1) % #wardrobe + 1]
    local origin = vector:new(position.x, position.y, position.z)
    slots[slot] = avatars.render(slots[slot], outfit, origin, position.yaw, position.pose or {}, position.down, frame)
    local view = slots[slot]
    view.seen = game:gettime()
    if hidden and not view.hidden then view.entity:hide()
    elseif not hidden and view.hidden and not view.fallback then view.entity:show() end
    view.hidden = hidden
end

function avatars.view(slot)
    return slots[slot]
end

return avatars
