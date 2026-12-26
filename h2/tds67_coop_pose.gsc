// H2 Private Co-op by tds67 / diamondtds
#using_animtree("generic_human");

main()
{
}

apply(stance, speed, direction, pistol, pitch, action)
{
    if (!isdefined(self.tds67_clip))
        self useanimtree(#animtree);

    if (action == "melee")
    {
        self setanimknoballrestart(%melee_1, %body, 1, 0.04, 1.25);
        self.tds67_clip = %melee_1;
        self.tds67_anim_rate = 1.25;
        return;
    }

    clip = %exposed_aim_5;
    rate = 1;
    if (pistol)
        clip = %pistol_stand_aim_5;

    if (stance == "prone")
    {
        clip = %prone_aim_5;
        if (speed >= 12)
        {
            clip = %prone_crawl;
            rate = min(1.6, max(0.55, speed / 45));
        }
    }
    else if (stance == "crouch")
    {
        clip = %exposed_crouch_aim_5;
        if (speed >= 12)
        {
            clip = first_clip(get_movement_clip("walk", "crouch"), clip);
            rate = min(1.7, max(0.55, speed / 95));
        }
    }
    else if (speed >= 12)
    {
        gait = "walk";
        normal_speed = 100;
        if (speed >= 150)
        {
            gait = "run";
            normal_speed = 200;
        }

        selected_clip = get_movement_clip(gait, direction);
        if (!isdefined(selected_clip))
            selected_clip = get_movement_clip(gait, "straight");

        clip = first_clip(selected_clip, %patrol_bored_patrolwalk);
        rate = min(1.7, max(0.55, speed / normal_speed));
    }

    if (!isdefined(self.tds67_clip) || self.tds67_clip != clip)
    {
        blend = 0.08;
        if (!isdefined(self.tds67_clip))
            blend = 0;
        self setanimknoball(clip, %body, 1, blend, rate);
        self.tds67_clip = clip;
        self.tds67_anim_rate = rate;
    }
    else if (abs(rate - self.tds67_anim_rate) > 0.12)
    {
        self setanimknoball(clip, %body, 1, 0, rate);
        self.tds67_anim_rate = rate;
    }

    if (isdefined(pitch) && (pitch != 0 || isdefined(self.tds67_aimed)))
    {
        self aim(stance, pitch, pistol);
        self.tds67_aimed = true;
    }

    if (action == "fire")
        self setanimrestart(%exposed_shoot_semi1, 1, 0.01, 1);
    else if (action == "release")
        self clearanim(%exposed_shoot_semi1, 0.05);
}

// H2 uses negative pitch for looking up. Blend the upper body over the current gait.
aim(stance, pitch, pistol)
{
    up = %exposed_aim_8;
    down = %exposed_aim_2;
    if (stance == "crouch")
    {
        up = %exposed_crouch_aim_8;
        down = %exposed_crouch_aim_2;
    }
    else if (stance == "prone")
    {
        up = %prone_aim_8_add;
        down = %prone_aim_2_add;
    }
    else if (pistol)
    {
        up = %pistol_stand_aim_8_add;
        down = %pistol_stand_aim_2_add;
    }
    self setanimknoblimited(up, 1, 0.05);
    self setanimknoblimited(down, 1, 0.05);
    self setanim(%aim_8, min(1, max(0, -pitch / 55.0)), 0.05);
    self setanim(%aim_2, min(1, max(0, pitch / 55.0)), 0.05);
}

idle()
{
    self useanimtree(#animtree);
    self setanimknoball(%cqb_stand_idle, %body, 1, 0);
}

get_movement_clip(gait, direction)
{
    if (isdefined(anim.archetypes) && isdefined(anim.archetypes["soldier"][gait]) &&
        isdefined(anim.archetypes["soldier"][gait][direction]))
        return anim.archetypes["soldier"][gait][direction];
    return undefined;
}

first_clip(clip, fallback)
{
    if (!isdefined(clip))
        return fallback;
    if (isarray(clip))
    {
        if (isdefined(clip[0]))
            return clip[0];
        return fallback;
    }
    return clip;
}
