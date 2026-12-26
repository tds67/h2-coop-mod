-- H2 Private Co-op by tds67 / diamondtds
if not Engine.InFrontend() then return end
local loaded = (game:getloadedmod() or ""):lower():gsub("\\", "/")
if loaded ~= "mods/tds67_campaign" and loaded ~= "mods/specops" and loaded ~= "mods/survival" then return end
local path = loaded .. "/tds67_coop/local-session.json"
if not io.fileexists(path) then return end
local ok, session = pcall(json.decode, io.readfile(path))
if not ok or type(session) ~= "table" then return end
local function assign_input()
    if session.input == "keyboard" then
        Engine.ExecNow("profile_toggleEnableGamepad 0")
    elseif session.input == "controller" then
        Engine.ExecNow("profile_toggleEnableGamepad 1")
    end
end
assign_input()
LUI.onmenuopen("main_lockout", assign_input)
Engine.SetDvarBool("ui_skipMainLockout", true)
local map_modes = {
    trainer = "campaign", so_killspree_trainer = "specops",
    so_survival_estate = "survival", so_survival_favela_escape = "survival",
    so_survival_mp_backlot = "survival", so_survival_mp_broadcast = "survival",
    so_survival_mp_carentan = "survival", so_survival_mp_crash = "survival",
    so_survival_mp_vacant = "survival",
}
if type(session.map) ~= "string" or map_modes[session.map] ~= session.mode then return end
Engine.SetDvarBool("cl_disableMapMovies", true)

local started = false
local function load_local_map(menu)
    menu:addElement(LUI.UITimer.new(350, "tds67_start_local"))
    menu:registerEventHandler("tds67_start_local", function()
        if started then return end
        started = true
        Engine.SetDvarBool("cl_disableMapMovies", true)
        if session.mode == "survival" then
            Engine.SetDvarInt("g_gameskill", 1)
            Engine.Exec("difficultyMedium")
        end
        Engine.Exec("map " .. session.map)
    end)
end
LUI.onmenuopen("main_lockout", load_local_map)
LUI.onmenuopen("main_campaign", load_local_map)
