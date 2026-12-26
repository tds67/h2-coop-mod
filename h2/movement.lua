-- H2 Private Co-op by tds67 / diamondtds
-- Track the sender's 50 ms samples separately from local animation time.
local movement = {}
local tick = 50
local relocation = 512
local lead_ticks = { 0.9, 1.45, 1.7 }

local function length(x, y, z)
    return math.sqrt(x * x + y * y + z * z)
end

function movement.new(point, frame, now)
    return { x = point.x, y = point.y, z = point.z, frame = frame, time = now,
        vx = 0, vy = 0, vz = 0, speed = 0 }
end

-- Return the destination for one H2 mover tick. Only the displayed model
-- uses this estimate. Firing and reviving still use the actual player sample.
function movement.step(track, current, point, frame, now, stopped)
    local dx, dy, dz = point.x - track.x, point.y - track.y, point.z - track.z
    local distance = length(dx, dy, dz)
    local fresh = (frame and frame ~= track.frame) or (not frame and distance > 0)
    local elapsed = math.max(1, (now - track.time) / tick)
    if distance > relocation then
        -- One bad position should never send a player across the map.
        local pending = track.pending
        if not pending or (frame and pending.frame == frame) or
            length(point.x - pending.x, point.y - pending.y, point.z - pending.z) > 96 then
            track.pending = { x = point.x, y = point.y, z = point.z, frame = frame }
            return current.x, current.y, current.z
        end
        return point.x, point.y, point.z, true
    end
    track.pending = nil

    local x, y, z = point.x, point.y, point.z
    if fresh then
        local ticks = frame and track.frame and frame - track.frame or elapsed
        if ticks < 1 or ticks > 10 then ticks = elapsed end
        local speed = math.min(25, distance / ticks)
        local factor = speed / math.max(1, distance)
        track.vx, track.vy, track.vz = dx * factor, dy * factor, dz * factor
        track.speed = speed
        track.x, track.y, track.z = x, y, z
        track.time, track.frame = now, frame
    elseif not stopped and frame then
        -- Cover a late update, but never keep running into a wall on a pause.
        local lead = lead_ticks[math.min(#lead_ticks, math.floor(elapsed))]
        x, y, z = x + track.vx * lead, y + track.vy * lead, z + track.vz * lead
    end

    local sx, sy, sz = x - current.x, y - current.y, z - current.z
    local gap = length(sx, sy, sz)
    -- Follow ordinary steps exactly. Spread a burst of late positions
    -- over several ticks without adding a buffer to normal play.
    local limit = math.min(30, math.max(4, track.speed * 1.35, gap * 0.35))
    if gap <= limit then return x, y, z end
    local scale = limit / gap
    return current.x + sx * scale, current.y + sy * scale, current.z + sz * scale
end

return movement
