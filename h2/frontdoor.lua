-- H2 Private Co-op by tds67 / diamondtds
if not Engine.InFrontend() then return end
local loaded = (game:getloadedmod() or ""):lower():gsub("\\", "/")

local menu_id = "tds67_coop_modes"
LUI.MenuBuilder.registerType(menu_id, function(controller)
    local menu = LUI.MenuTemplate.new(controller, {
        menu_title = "Private Co-op",
        exclusiveController = 0,
        menu_width = 290,
        menu_height = 520,
        menu_top_indent = LUI.MenuTemplate.spMenuOffset,
        showTopRightSmallBar = true,
    })
    if loaded ~= "mods/tds67_campaign" and io.fileexists("mods/tds67_campaign/ui_scripts/tds67_coop/__init__.lua") then
        menu:AddButton("Campaign", function() Engine.Exec("loadmod mods/tds67_campaign") end)
    end
    if loaded ~= "mods/specops" and io.fileexists("mods/specops/ui_scripts/tds67_coop/__init__.lua") then
        menu:AddButton("Spec Ops", function() Engine.Exec("loadmod mods/specops") end)
    end
    if loaded ~= "mods/survival" and io.fileexists("mods/survival/ui_scripts/tds67_coop/__init__.lua") then
        menu:AddButton("Survival", function() Engine.Exec("loadmod mods/survival") end)
    end
    menu:AddBackButton(function(element) LUI.FlowManager.RequestLeaveMenu(element) end)
    menu.optionTextInfo = LUI.Options.AddOptionTextInfo(menu)
    LUI.Options.InitScrollingList(menu.list)
    return menu
end)

if loaded == "mods/tds67_campaign" or loaded == "mods/specops" or loaded == "mods/survival" then return end
LUI.addmenubutton("main_campaign", {
    index = 2,
    text = "Private Co-op",
    description = "Choose Campaign, Spec Ops or Survival.",
    callback = function() LUI.FlowManager.RequestAddMenu(nil, menu_id) end,
})
