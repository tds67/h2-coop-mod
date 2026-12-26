-- Run from the project folder with lua test/movement.lua.
local movement = dofile("h2/movement.lua")

local function point(x, y, z)
    return { x = x, y = y or 0, z = z or 0 }
end

local function follow(start)
    local track = movement.new(start, 0, 0)
    local current = start
    local now = 0
    return function(frame, position, stopped)
        now = now + 50
        local x, y, z, reset = movement.step(track, current, position, frame, now, stopped)
        if reset then track = movement.new(position, frame, now) end
        current = point(x, y, z)
        return current, reset
    end
end

-- Normal motion doesn't need an extra interpolation frame.
local step = follow(point(0))
for i = 1, 100 do
    local p = step(i, point(8 * i, -6 * i, i))
    assert(p.x == 8 * i and p.y == -6 * i and p.z == i)
end

-- The sender continues sprinting while three updates are delayed.
step = follow(point(0))
local previous = 0
for i = 1, 40 do
    local source = i >= 10 and i <= 12 and 9 or i
    local p = step(source, point(source * 13))
    assert(p.x > previous and p.x - previous <= 18, "stalled or jumped during sprint")
    previous = p.x
end
assert(previous == 520)

-- Repeated frames eventually stop predicting. A fresh stop settles exactly.
for i = 1, 50 do
    local p = step(40, point(520))
    assert(p.x <= 543)
    if i > 3 then assert(p.x == previous) end
    previous = p.x
end
for i = 41, 54 do previous = step(i, point(520), true).x end
assert(previous == 520)
assert(step(55, point(507)).x == 507)

-- A repeated copy of one bad frame is not confirmation of a relocation.
step = follow(point(0))
for i = 1, 4 do assert(step(1, point(800)).x == 0) end
assert(step(2, point(4)).x == 4)
assert(step(3, point(-900)).x == 4)
local p, reset = step(4, point(-905))
assert(reset and p.x == -905)
assert(step(5, point(-910)).x == -910)

-- Older senders can omit the frame number. Never extrapolate from them.
step = follow(point(0))
assert(step(nil, point(10)).x == 10)
assert(step(nil, point(10)).x == 10)
print("Movement checks passed")
