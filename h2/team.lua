-- H2 Private Co-op by tds67 / diamondtds
local team = {}
local mode, session, prompt, last_text
local down_at, shield, dead, release_key, hold_buy
local last_ticket, paid, hold_slot, hold_since
local bleed_ms = 25000
local map = game:getdvar("mapname")
local life = string.format("%d_%d", os.time(), game:gettime())
function team.life() return life end

local function yes(value)
    return value == true or value == 1
end

local function show(text)
    if not prompt then
        prompt = game:newhudelem()
        prompt.alignx = "center"
        prompt.aligny = "middle"
        prompt.horzalign = "center"
        prompt.vertalign = "middle"
        prompt.y = 95
        prompt.hidewheninmenu = true
    end
    if last_text ~= text then
        prompt:settext(text)
        last_text = text
    end
    prompt.alpha = 1
end

local function go_down()
    if down_at or not yes(game:isalive(player)) then return end
    down_at = game:gettime()
    player:enableinvulnerability()
    player.ignoreme = true
    player:freezecontrols(true)
    player:disableweapons()
    player:setstance("prone")
    if mode == "survival" then
        player:notify("player_downed")
        if player.placingSentry then player:notify("sentry_placement_canceled") end
    end
end

local function stand_up()
    if not down_at then return end
    down_at, dead = nil, nil
    player:freezecontrols(false)
    player.ignoreme = false
    if not yes(game:isalive(player)) then return end
    player.health = player.maxhealth
    player:setstance("stand")
    player:enableweapons()
    player:disableinvulnerability()
    if mode == "survival" then
        player.laststand_revive_time = game:gettime()
        player:notify("revived")
        player:notify("not_in_last_stand")
    end
end

function team.install(name)
    mode = name
    if mode == "survival" and map:match("^so_survival_") then
        -- Keep the game's armor and lethal hit checks. Replace the solo
        -- last-stand decision only while playing a shared Survival wave.
        local original
        original = game:detour("maps/_laststand", "player_laststand_force_down", function(victim)
            if session and victim == player then go_down()
            else original.invoke(victim) end
        end)
    elseif mode == "campaign" then
        player:onnotify("deathshield", function()
            if session and shield then go_down() end
        end)
    elseif mode == "specops" then
        player:onnotify("death", function()
            if session then dead = true end
        end)
    end
end

function team.clear(reason)
    if prompt then prompt.alpha = 0 end
    if not session then return end
    local lost = (reason == "team_wiped" and down_at) or (reason == "partner_died" and mode == "specops")
    session = nil
    stand_up()
    if shield then player:enabledeathshield(false) end
    shield, hold_slot, release_key, last_ticket, paid = nil, nil, nil, nil, nil
    if lost then
        if yes(game:isalive(player)) then
            player:enabledeathshield(false)
            player:enablehealthshield(false)
            player:disableinvulnerability()
            player:kill()
        end
    end
    dead = nil
end

local function reachable(remote)
    local origin = vector:new(remote.x, remote.y, remote.z)
    if game:distancesquared(player.origin, origin) > 96 * 96 then return false end
    return yes(game:bullettracepassed(player:geteye(), origin + vector:new(0, 0, 24), 0, player))
end

local function wallet(state, sample)
    local cash = player.survival_credit
    if type(cash) ~= "number" then return end
    local order = state.order
    if type(order) == "table" and order.host == sample.life and sample.wave and sample.wave.intermission
        and order.wave == sample.wave.number and order.id > (paid or 0) and cash >= 500 then
        player:scriptcall("maps/_so_survival_h2mod", "add_score", -500)
        if player.survival_credit == cash - 500 then paid = order.id end
    end
    sample.paid = paid
    sample.cash = math.floor(player.survival_credit)
end

local function held()
    return yes(player:usebuttonpressed()) or yes(player:buttonpressed("BUTTON_X"))
end

local function offer(sample, slot, buy)
    local pressed = held()
    local action = buy and (mode == "survival" and "buy back P" or "bring back P") or "revive P"
    local price = buy and mode == "survival" and " ($500)" or ""
    if pressed and hold_slot and (slot ~= hold_slot or buy ~= hold_buy) then release_key = true end
    if not pressed or release_key then
        if not pressed then release_key = nil end
        hold_slot = nil
        local label = release_key and "Release, then hold" or "Hold"
        show(label .. " F / X (pad) to " .. action .. slot .. price)
        return
    end
    if slot ~= hold_slot then hold_since, hold_slot, hold_buy = game:gettime(), slot, buy end
    local progress = math.min(8, math.floor((game:gettime() - hold_since) / 200))
    show("Keep holding F / X (pad)  [" .. string.rep("|", progress) .. string.rep(".", 8 - progress) .. "]")
    sample.help = slot
    if buy then sample.buy = true end
end

function team.update(state, sample, position, alive)
    if prompt then prompt.alpha = 0 end
    local shared = state.combat and state.combat.map == map
    if (state.combat and not shared) or (mode == "survival" and not shared) then
        team.clear()
        return
    end
    local peers = {}
    for _, peer in ipairs(state.players) do
        if peer.slot ~= state.you and peer.position and peer.position.map == map then
            peers[peer.slot] = peer.position
        end
    end
    if not session and not next(peers) then return end
    session = state.nonce
    sample.life = sample.life or life
    if mode == "specops" then
        if dead or not alive then
            position.down, position.dead = true, true
            sample.position = position
        end
        return
    end
    if not alive then return end
    if mode == "campaign" then
        if not shield then
            player:enabledeathshield(true)
            shield = true
        end
        sample.checkpoint = level.lastautosavetime or 0
    elseif state.you == 1 then
        wallet(state, sample)
    end
    if down_at then
        local remaining = bleed_ms - (game:gettime() - down_at)
        local ticket = state.revive
        if ticket and ticket.id ~= last_ticket then
            local helper = peers[ticket.helper]
            if (ticket.returned and dead) or (not ticket.returned and not dead and helper and
                not helper.down and reachable(helper)) then
                last_ticket = ticket.id
                stand_up()
                return
            end
        end
        if remaining <= 0 then dead = true end
        position.down, position.dead = true, dead
        if not dead then show("Down! Get a teammate to revive you  " .. math.ceil(remaining / 1000) .. "s")
        elseif mode == "survival" then show("Out. A teammate can buy you back between waves.")
        else show("Out. Wait for your teammate to bring you back.") end
        return
    end
    local out
    for slot = 1, 4 do
        local peer = peers[slot]
        if peer and peer.down then
            if peer.dead then out = out or slot
            elseif reachable(peer) then return offer(sample, slot, false) end
        end
    end
    if state.recall and peers[state.recall] and peers[state.recall].dead then
        return offer(sample, state.recall, true)
    end
    release_key = held()
    hold_slot = nil
    if out and mode == "campaign" then show("P" .. out .. " can return at your next checkpoint or after 30s.")
    elseif out and state.wave and state.wave.intermission then show("Buyback needs $500 in host cash.") end
end

return team
