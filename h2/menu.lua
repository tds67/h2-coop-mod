-- H2 Private Co-op by tds67 / diamondtds
local mode = "__MODE__"
local release = "__RELEASE__"
local max_players = mode == "survival" and 4 or 2
local directory = "mods/" .. (mode == "campaign" and "tds67_campaign" or mode) .. "/tds67_coop/"
local main_id = "tds67_private_coop"
local lobby_id = "tds67_private_coop_lobby"
local maps_id = "tds67_private_coop_maps"
local guest_id = "tds67_private_coop_guests"
local revoke_id = "tds67_private_coop_revoke"
local local_maps_id = "tds67_local_coop_maps"
local local_seats_id = "tds67_local_coop_seats"
local sequence = 0
local local_map
local local_window = io.fileexists(directory .. "local-session.json")
local load_hint

local maps = mode == "campaign" and {
    { "S.S.D.D. Training Range", "trainer", "trainer" },
} or mode == "specops" and {
    { "The Pit", "pit", "so_killspree_trainer" },
} or {
    { "Estate", "estate", "so_survival_estate" },
    { "Favela Escape", "favela", "so_survival_favela_escape" },
    { "Backlot", "backlot", "so_survival_mp_backlot" },
    { "Broadcast", "broadcast", "so_survival_mp_broadcast" },
    { "Chinatown", "carentan", "so_survival_mp_carentan" },
    { "Crash", "crash", "so_survival_mp_crash" },
    { "Vacant", "vacant", "so_survival_mp_vacant" },
}

local function read(name)
    local path = directory .. name
    if not io.fileexists(path) then return end
    local contents = io.readfile(path)
    if #contents > 6500 then return end
    local ok, data = pcall(json.decode, contents)
    if not ok or type(data) ~= "table" or data.mode ~= mode or
        type(data.nonce) ~= "string" or #data.nonce ~= 32 or not data.nonce:match("^[a-f0-9]+$") then return end
    if name == "control.json" and (type(data.ticket) ~= "string" or #data.ticket ~= 13 or
        not data.ticket:match("^%d+$")) then return end
    return data
end

local function send(command, value)
    load_hint = nil
    local control = read("control.json")
    if not control then return end
    sequence = (sequence + 1) % 1000
    io.writefile(directory .. "control-request.json", json.encode({
        nonce = control.nonce, id = control.ticket .. string.format("_%03d", sequence),
        ticket = control.ticket, command = command, value = value,
    }), false)
end

local function action(command, value)
    return function() send(command, value) end
end

local function open(menu_id)
    return function() LUI.FlowManager.RequestAddMenu(nil, menu_id) end
end

local function create(controller, title)
    return LUI.MenuTemplate.new(controller, {
        menu_title = title,
        exclusiveController = 0,
        menu_width = 280,
        menu_height = 560,
        menu_top_indent = LUI.MenuTemplate.spMenuOffset,
        showTopRightSmallBar = true,
    })
end

local function finish(menu)
    menu:AddBackButton(function(element)
        Engine.PlaySound(CoD.SFX.MenuBack)
        LUI.FlowManager.RequestLeaveMenu(element)
    end)
    menu.optionTextInfo = LUI.Options.AddOptionTextInfo(menu)
    LUI.Options.InitScrollingList(menu.list)
    return menu
end

local function text(menu, top)
    local label = LUI.UIText.new({
        leftAnchor = true, rightAnchor = false, topAnchor = true, bottomAnchor = false,
        left = 340, right = 735, top = top, bottom = top + 25,
        font = CoD.TextSettings.Font24.Font, alignment = LUI.Alignment.Left,
        color = { r = 1, g = 1, b = 1 }, alpha = 1,
    })
    menu:addElement(label)
    return label
end

local function selected_map(key)
    for _, entry in ipairs(maps) do
        if entry[3] == key then return entry end
    end
end

local function map_available(map)
    if not game:fastfileexists(map[3]) then return false end
    if mode ~= "survival" then return true end
    return game:fastfileexists(map[3]:sub(#"so_survival_" + 1))
end

local function add_status(menu)
    local phase = text(menu, 96)
    local rows = {}
    for slot = 1, max_players do rows[slot] = text(menu, 105 + slot * 29) end
    local notice = text(menu, 135 + max_players * 29)
    local ticket
    local stale_ticks = 0
    local function refresh()
        for _, row in ipairs(rows) do row:setText("") end
        local control = read("control.json")
        if local_window then
            -- Each split-screen window has a game state file and no online menu service.
            local state = read("lobby.json")
            if state then
                control = { role = "local", lobby = state, ticket = state.time,
                    message = "Close one game window to end local play for everyone." }
            end
        end
        local next_ticket = control and control.ticket
        stale_ticks = next_ticket == ticket and stale_ticks + 1 or 0
        ticket = next_ticket
        if not control or stale_ticks >= 12 then
            phase:setText("Companion unavailable")
            notice:setText("Open the game with Play H2 Private Co-op.")
            return
        end
        local lobby = control.lobby
        local heading = control.role == "idle" and ("Private Co-op  " .. release) or
            control.role == "join" and "Joining private lobby…" or
            (control.role == "local" and "Local co-op" or "Private lobby")
        if type(lobby) == "table" and type(lobby.players) == "table" then
            local map = lobby.combat and selected_map(lobby.combat.map)
            if lobby.result and lobby.result.reason == "team_wiped" then heading = "Everyone is down"
            elseif lobby.result and lobby.result.reason == "partner_died" then heading = "Spec Ops failed"
            elseif lobby.result then heading = "Shared round ended"
            elseif lobby.started then heading = map and map[1] or (mode == "survival" and "Position sharing" or "Other missions")
            else heading = "Lobby  " .. #lobby.players .. "/" .. max_players end
            for _, player in ipairs(lobby.players) do
                local row = rows[player.slot]
                if row then
                    local name = player.slot == 1 and "Host" or "Guest " .. player.slot
                    if player.slot == lobby.you then name = name .. " (you)" end
                    local value = player.ready and "Ready" or "Not ready"
                    if lobby.started then
                        value = player.reload and "Reload map" or (player.position and "In mission" or "Waiting")
                        -- A paused host stops producing position updates, but the lobby stays connected.
                        if not Engine.InFrontend() and not player.reload then
                            value = player.slot == lobby.you and "Paused" or "Connected"
                        end
                        if player.position and player.position.down then
                            value = player.position.dead and "Out" or "Needs help"
                        end
                        if lobby.result then value = "Finished" end
                    end
                    row:setText(name .. "   " .. value)
                end
            end
        end
        phase:setText(heading)
        local message = type(control.message) == "string" and control.message or ""
        if lobby and lobby.result then
            if lobby.result.wave then
                message = "Last host wave " .. lobby.result.wave.number
            elseif lobby.result.pit then
                message = string.format("Training  %d targets  %d civilians",
                    lobby.result.pit.enemies, lobby.result.pit.civilians)
            end
        end
        if load_hint and lobby and not lobby.result and load_hint.started == lobby.started then
            message = load_hint.text
            load_hint.ticks = load_hint.ticks - 1
            if load_hint.ticks <= 0 then load_hint = nil end
        end
        notice:setText(message)
    end
    menu:addElement(LUI.UITimer.new(250, "tds67_status_refresh"))
    menu:registerEventHandler("tds67_status_refresh", refresh)
    refresh()
end

local function load_shared()
    local control = read("control.json")
    local lobby = control and control.lobby
    local map = lobby and lobby.combat and selected_map(lobby.combat.map)
    if not map or not Engine.InFrontend() or not map_available(map) then
        local message = "Wait for the host to select a shared map."
        if map then message = "Install " .. map[1] .. " and restart H2."
        elseif lobby and lobby.started then message = "Choose the same mission from the game menu." end
        load_hint = { started = lobby and lobby.started, text = message, ticks = 16 }
        return
    end
    load_hint = nil
    if mode == "survival" then
        Engine.SetDvarBool("cl_disableMapMovies", true)
        Engine.SetDvarInt("g_gameskill", 1)
        Engine.Exec("difficultyMedium")
    end
    Engine.Exec("map " .. map[3])
end

LUI.MenuBuilder.registerType(main_id, function(controller)
    local menu = create(controller, "Private Co-op")
    load_hint = nil
    if local_window then
        menu:AddButton("Back", function(element) LUI.FlowManager.RequestLeaveMenu(element) end)
        add_status(menu)
        return finish(menu)
    end
    if Engine.InFrontend() then
        menu:AddButton("Host a private lobby", action("host"))
        menu:AddButton("Join from clipboard", action("join"))
        menu:AddButton("Copy my Tailscale IP", action("copy"))
        local control = read("control.json")
        if not control or control.role == "idle" then
            menu:AddButton("Split screen on this PC", open(local_maps_id))
            menu:AddButton("Change co-op mode", function()
                local latest = read("control.json")
                if not latest or latest.role == "idle" then LUI.FlowManager.RequestAddMenu(nil, "tds67_coop_modes") end
            end)
        end
        if control and control.role == "local" then menu:AddButton("Close local co-op", action("leave")) end
    end
    menu:AddButton("Lobby controls", open(lobby_id))
    add_status(menu)
    return finish(menu)
end)

LUI.MenuBuilder.registerType(local_maps_id, function(controller)
    local menu = create(controller, "Local Co-op")
    for _, map in ipairs(maps) do
        if map_available(map) then
            local key = map[2]
            menu:AddButton(map[1], function()
                local_map = key
                LUI.FlowManager.RequestAddMenu(nil, local_seats_id)
            end)
        end
    end
    menu:AddButton("Choose a mission on each screen", function()
        local_map = false
        LUI.FlowManager.RequestAddMenu(nil, local_seats_id)
    end)
    add_status(menu)
    return finish(menu)
end)

LUI.MenuBuilder.registerType(local_seats_id, function(controller)
    local menu = create(controller, "Local Players")
    for count = 2, max_players do
        local players = count
        menu:AddButton(players .. " players", function(element)
            send("local", { players = players, map = local_map })
            LUI.FlowManager.RequestLeaveMenu(element)
        end)
    end
    add_status(menu)
    return finish(menu)
end)

LUI.MenuBuilder.registerType(lobby_id, function(controller)
    local menu = create(controller, "Lobby Controls")
    load_hint = nil
    local control = read("control.json")
    if control and control.role == "host" then
        if Engine.InFrontend() then
            menu:AddButton("Invite copied Tailscale IP", action("invite"), nil, nil, nil, {
                desc_text = "Copy a guest's IP, then select this to copy their one-use invite.",
            })
            menu:AddButton("Revoke a pending invite", open(revoke_id))
            menu:AddButton(mode == "survival" and "Start position sharing" or "Play other missions", action("start"))
            menu:AddButton("Select shared map", open(maps_id))
        end
        menu:AddButton("Remove a guest", open(guest_id))
        menu:AddButton("End shared round", action("end"))
        menu:AddButton("Close lobby", action("leave"))
    elseif control and control.role == "join" then
        menu:AddButton("Ready", action("ready"))
        menu:AddButton("Clear ready", action("unready"))
        menu:AddButton("Leave lobby", action("leave"))
    end
    if Engine.InFrontend() and control and (control.role == "host" or control.role == "join") then
        menu:AddButton("Load shared map", load_shared)
    end
    add_status(menu)
    return finish(menu)
end)

LUI.MenuBuilder.registerType(maps_id, function(controller)
    local menu = create(controller, "Shared Maps")
    for _, map in ipairs(maps) do
        if map_available(map) then
            local key = map[2]
            menu:AddButton(map[1], function(element)
                send("combat", key)
                LUI.FlowManager.RequestLeaveMenu(element)
            end)
        end
    end
    return finish(menu)
end)

LUI.MenuBuilder.registerType(guest_id, function(controller)
    local menu = create(controller, "Remove a Guest")
    local control = read("control.json")
    local lobby = control and control.lobby
    for _, player in ipairs(lobby and lobby.players or {}) do
        if player.slot > 1 then menu:AddButton("Remove guest " .. player.slot, action("kick", player.slot)) end
    end
    return finish(menu)
end)

LUI.MenuBuilder.registerType(revoke_id, function(controller)
    local menu = create(controller, "Pending Invites")
    local control = read("control.json")
    for _, ip in ipairs(control and control.invites or {}) do
        menu:AddButton("Revoke " .. ip, action("revoke", ip))
    end
    return finish(menu)
end)

if Engine.InFrontend() then
    LUI.addmenubutton("main_campaign", {
        text = "Private Co-op",
        description = "Host, join or manage a private lobby.",
        callback = open(main_id),
    })
else
    -- The pause screen wraps its button list in a child menu.
    LUI.onmenuopen("sp_pause_menu", function(screen)
        local menu = screen:getFirstChild()
        if not menu or not menu.list then return end
        local button = menu:AddButton("Private Co-op", open(main_id))
        menu.list:removeElement(button)
        menu.list:insertElement(button, 2)
    end)
end
