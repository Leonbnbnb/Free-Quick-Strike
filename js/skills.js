// ==================== 主动技能 · 宠物技能（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：主动技能（updateSkills / useSkill / setSkillBtn / renderSkillButtons）与宠物技能（petPowerOf / petCdOf / petElem /
//      castPetSkill / updatePetSkills / updatePetFx 及各技能特效与判定）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：数值表在 js/data.js（SKILL_DEFS / PET_SKILLS / PET_TREES / PET_DEFS）；新宠物技能放这里的 updatePetFx / castPetSkill。

// ==================== 主动技能 ====================
function updateSkills(dt) {
  if (skills.slow.cd > 0) skills.slow.cd = Math.max(0, skills.slow.cd - dt);
  if (enemySlowT > 0) enemySlowT = Math.max(0, enemySlowT - dt);
  if (slowFxT > 0) slowFxT = Math.max(0, slowFxT - dt);
}

function useSkill(name) {
  if (!isLive()) return;
  const s = skills[name];
  if (!s || !s.owned || s.cd > 0) return;

  enemySlowT = s.duration;
  slowFxT = 0.6;
  s.cd = s.cdMax;
  spawnParticles(squad.x, squad.y, '#9de0ff', 18);
  shake = Math.min(10, shake + 2);
  sfxSlow();
  learnTag('主动技能：时缓（Q / 技能键）');
  guideAdvance('skill');       // 首局引导第 5 步
}

// 技能按钮（DOM）：显示冷却进度
function setSkillBtn(btn, key) {
  const s = skills[key];
  const label = s.cd > 0 ? String(Math.ceil(s.cd)) : SKILL_DEFS[key].name;
  if (btn.dataset.txt !== label) {
    btn.dataset.txt = label;
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10M7 20h10M8 4c0 4 4 5 4 8 0-3 4-4 4-8M8 20c0-4 4-5 4-8 0 3 4 4 4 8"/></svg><span class="skill-label">' + label + '</span>';
  }
  const p = s.cdMax > 0 ? Math.max(0, Math.min(1, s.cd / s.cdMax)).toFixed(2) : '0';
  if (btn.dataset.p !== p) { btn.dataset.p = p; btn.style.setProperty('--p', p); }
}

let slowSkillBtnEl = null;
function renderSkillButtons() {
  if (!slowSkillBtnEl) slowSkillBtnEl = document.getElementById('skill-slow');
  const slowBtn = slowSkillBtnEl;
  const playing = state === 'playing';
  const hide = !playing || !skills.slow.owned;
  // V1.59：只在显隐真的变化时才改 class（避免每帧无谓的 DOM 写入）
  if (slowBtn.classList.contains('hidden') !== hide) slowBtn.classList.toggle('hidden', hide);
  if (!playing) return;
  if (skills.slow.owned) setSkillBtn(slowBtn, 'slow');
}

// 武器系统：攻击间隔作为 CD
// 射速加成封顶 +100%（`WEAPON_RATE_CAP`）：超过上限的射速卡不再加速，但减益仍照常生效
function weaponRateMul(w) { return Math.min(WEAPON_RATE_CAP, w.rateMul || 1); }
// V1.38 机枪狂暴：狂暴状态在常规射速之上再给一档独立乘区（不占射速卡上限）
function effectiveWeaponRate(w) { return weaponRateMul(w) * (w.berserkT > 0 ? LASER_BERZERK.rate : 1); }

function updateWeapons(dt) {
  if ((squad.paralyzeT || 0) > 0) return;   // V1.79 麻痹：暂停武器攻击计时（只打断武器，不打断召唤物 / 持续效果）
  weapons.forEach(w => {
    const def = WEAPON_DEFS[w.type];
    if (w.flashT > 0) w.flashT = Math.max(0, w.flashT - dt);   // V1.63 美术：枪口火光计时
    if (w.berserkT > 0) w.berserkT = Math.max(0, w.berserkT - dt);
    // V1.54：散弹「贴脸连喷」的追加一轮改为短暂延迟后的第二喷（不再是同一帧叠着打出）
    if (w.twinT > 0) {
      w.twinT = Math.max(0, w.twinT - dt);
      if (w.twinT <= 0 && w.twinPending) {
        w.twinPending = false;
        const tt = pickTarget(squad.x, squad.y, playerWeaponRange(w, def));
        if (tt) {
          const twinTag = { spent: false };
          soldiers.forEach(s => fireWeapon(w, s.x, s.y, tt, twinTag));
        }
      }
    }
    w.cd -= dt;
    if (w.cd <= 0) {
      // 自动攻击取目标统一走 pickTarget()：这样「最近 / 最强 / 首领优先 / 精英优先」对武器也生效
      const target = pickTarget(squad.x, squad.y, playerWeaponRange(w, def));
      if (target) {
        // 「一轮」= 武器的一次开火，而不是每个小兵各一轮：所有小兵共用一个 volley 标记，
        // 于是「增援」提高的是总弹量，而不是闪电的判定次数
        const volleyTag = { spent: false };
        soldiers.forEach(s => fireWeapon(w, s.x, s.y, target, volleyTag));
        // V1.54 散弹「贴脸连喷」：正常开火时判定一次，触发后 0.14s 再快速补喷一轮（不再连锁）
        // V1.82：远距也可触发（概率 20% → 8% 随距离线性降低），近距离仍保持最高 20%
        if (w.closeBlast && rngCombat() < shotgunTwinChance(target)) {
          w.twinT = SHOTGUN_BLAST.followUp;
          w.twinPending = true;
          spawnFloatText(squad.x, squad.y - 38, '连喷！', '#9be060');
        }
        // V1.38 机枪狂暴：开火时概率进入狂暴 3s（狂暴期间不重复触发、不刷新）
        if (w.berserk && w.berserkT <= 0 && rngCombat() < LASER_BERZERK.chance) {
          w.berserkT = LASER_BERZERK.time;
          spawnFloatText(squad.x, squad.y - 40, '狂暴！', '#ff7a52');
          spawnParticles(squad.x, squad.y, '#ff7b52', 12);
        }
        w.cd = def.reload / effectiveWeaponRate(w);
      }
    }
  });
}

function fireWeapon(w, x, y, target, volleyTag) {
  const def = WEAPON_DEFS[w.type];
  w.flashT = MUZZLE_FLASH_TIME;   // V1.63 美术：开火瞬间的枪口火光
  const cnt = def.baseCount + w.extraCount;
  // V1.70 血契「玻璃大炮」：枪械（武器子弹）伤害独立乘区（不再走全局 altarDamageMul）
  const dmg = def.dmg * w.dmgMul * stats.bulletDamage * (stats.gunDamageMul || 1);
  let pierce = w.pierce || 0;
  // V1.45 过热：开火时目标已满层 → 该发子弹穿透 +2
  if (w.overheat && target && (target.heat || 0) >= LASER_OVERHEAT.maxLayers) pierce += LASER_OVERHEAT.fullPierce;
  const split = w.splitChance || 0;
  const splitCount = w.splitCount || 2;
  const fogK = playerFogActive() ? 0.8 : 1;   // V1.79 浓雾：雾区内弹速 -20%、散布 +15%
  const speed = def.speed * (w.speedMul || 1) * weatherBulletMul() * fogK;
  const spread = (def.spread || 0) * (w.spreadMul === undefined ? 1 : w.spreadMul) * (playerFogActive() ? 1.15 : 1);
  sfxShoot();
  const baseAng = Math.atan2(target.y - y, target.x - x);
  const volley = spread ? baseAng + (rngCombat() - 0.5) * spread : baseAng;   // 整轮共用一次散布
  const offStep = def.offset || 8;
  // 相邻弹丸的角间隔。抖动幅度必须小于它的一半，否则远处会出现「顺序反转」＝弹道交叉
  const baseCnt = Math.max(1, def.baseCount || 1);
  const groups = Math.max(1, Math.ceil(cnt / baseCnt));   // V1.62：按「组」排布（每次弹丸 +N 叠一组同宽扇形）
  const gap = baseCnt > 1 ? spread / (baseCnt - 1) : 0;
  // V1.80：祭焰炮「熔炉核心」每第 3 发大爆炸（半径 ×1.5、伤害 +40%）；普通 / 核心爆炸半径
  let shotDmg = dmg;
  let shotAoe = def.aoe || 0;
  let pyreBig = false;
  if (w.type === 'pyre') {
    w.shotN = (w.shotN || 0) + 1;
    if (w.furnaceCore) shotAoe *= PYRE_CFG.coreRadiusMul;
    pyreBig = !!w.furnaceCore && (w.shotN % PYRE_CFG.coreEvery === 0);
    if (pyreBig) { shotDmg *= PYRE_CFG.bigDmg; shotAoe *= PYRE_CFG.bigR; }
  }
  for (let i = 0; i < cnt; i++) {
    // 多发弹道：每颗弹丸在散布锥里占一个**固定角度**（按编号从一侧排到另一侧），同时沿垂直方向错开枪口位置，
    // 两者同号 → 弹丸自枪口起就是发散的扇形，编号顺序永远不变、**彼此不会交叉**。
    // （V1.23 修：旧版每颗弹丸都瞄向 converge 距离处的一个点，弹道会「先交叉再分散」，
    //   收束距离内 5 颗挤成一束、贴脸必吃满伤害，观感上也像子弹互相穿过。）
    const g = Math.floor(i / baseCnt);
    const j = i % baseCnt;
    const t = baseCnt > 1 ? (j / (baseCnt - 1)) - 0.5 : 0;       // 组内固定角 -0.5 ~ +0.5
    const gOff = groups > 1 ? (g - (groups - 1) / 2) * gap * 0.85 : 0;   // 组间整体错开，扩大散弹云
    const off = baseCnt > 1
      ? (j - (baseCnt - 1) / 2) * offStep + (groups > 1 ? (g - (groups - 1) / 2) * offStep * 0.35 : 0)   // 枪口只按组内排列，不随总弹数拉成长线
      : (i - (cnt - 1) / 2) * offStep;   // 单发武器（步枪 / 机枪 / 狙击多弹丸）保持原枪口错位
    const bx = x + Math.cos(volley + Math.PI / 2) * off;
    const by = y + Math.sin(volley + Math.PI / 2) * off;
    let ang = volley + t * spread + gOff + (rngCombat() - 0.5) * gap * 0.8;   // 锥内固定角 + 组间错位 + 少量抖动
    const b = { x: bx, y: by, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, dmg: shotDmg, r: def.tracer ? 4 : 3, aoe: shotAoe, burnDps: def.burnDps || 0, burnTime: def.burnTime || 0, color: def.color, pierce, split, splitCount, hit: null, tracer: !!def.tracer, volley: volleyTag, wtype: w.type };
    if (def.falloff) {                 // 距离衰减：命中时按飞行距离结算（贴脸增伤、远距减伤）
      b.sx = bx; b.sy = by;
      b.fo = def.falloff;
    }
    if (w.closeGuard) b.guard = true;  // 进化 · 铁壁霰弹：近距离击杀回馈
    // V1.45 武器专属被动标记（只读来源，不在命中时查武器状态）
    if (w.weakspot) b.weakspot = true;
    if (w.closeBlast) b.closeBlast = true;
    if (w.falloffSoft) b.falloffSoft = true;
    if (w.overheat) b.overheat = true;
    if (w.execute) b.exec = true;
    if (w.type === 'bloodbow') b.bbEclMul = w.eclipseMul || 1;   // V1.80：血月连珠强化月蚀追击
    if (w.type === 'pyre') { b.pyreCore = !!w.furnaceCore; b.pyreBig = pyreBig; }
    bullets.push(b);
  }
  // V1.80 血月弩专属卡「血月连珠」：每次多射 1 支居中弩矢（×0.8 伤害）
  if (w.type === 'bloodbow' && (w.centerShot || 0) > 0) {
    for (let k = 0; k < w.centerShot; k++) {
      const b2 = {
        x, y, vx: Math.cos(baseAng) * speed, vy: Math.sin(baseAng) * speed,
        dmg: dmg * BLOODBOW_CFG.extraPct, r: 3, aoe: 0, burnDps: 0, burnTime: 0,
        color: def.color, pierce, split: 0, splitCount: 2, hit: null, tracer: false,
        volley: volleyTag, wtype: 'bloodbow', bbEclMul: w.eclipseMul || 1,
      };
      bullets.push(b2);
    }
  }
}

// 距离衰减倍率：near 内 ×nearMul，far 外 ×farMul，中间线性
function falloffMul(b) {
  const f = b.fo;
  const d = Math.hypot(b.x - b.sx, b.y - b.sy);
  const t = Math.min(1, Math.max(0, (d - f.near) / (f.far - f.near)));
  const farMul = b.falloffSoft ? SHOTGUN_FALLOFF.farMul : f.farMul;   // V1.48 散弹「衰减抑制」
  return f.nearMul + (farMul - f.nearMul) * t;
}

// 进化 · 铁壁霰弹：近距离击杀回复队伍生命与护盾（提示做节流，避免刷屏）
let lastGuardText = 0;
function closeKillReward() {
  if ((squad.ironGuardCd || 0) > 0) return;     // V1.62：内置冷却 IRON_GUARD_CD（秒），避免多颗弹丸同时击杀时瞬间回满
  squad.ironGuardCd = IRON_GUARD_CD;
  healSquad(3);
  if (squad.shieldMax > 0 && !((squad.noShieldT || 0) > 0)) squad.shield = Math.min(squad.shieldMax, squad.shield + 1 * ringHealMul());   // V1.61：击杀回盾 +2 → +1；V1.70：背水一战触发后 6 秒不回盾；V1.81 蚀咒：护盾恢复 -40%
  if (gameTime - lastGuardText > 0.5) {
    lastGuardText = gameTime;
    spawnFloatText(squad.x, squad.y - 38, '生命 +3', HEAL_COLOR);
  }
}

// 局内能力系统：元素类（火球 / 雷电 / 冰刺）+ 召唤物（镰刀 / 飞剑）
function updateSummons(dt) {
  summons.forEach(s => {
    if (s.type === 'scythe') {
      const def = SUMMON_DEFS.scythe;
      const prevAngle = s.orbitAngle || 0;
      s.orbitAngle = prevAngle + def.orbitSpeed * (s.rateMul || 1) * dt;
      updateScythe(s, prevAngle);
    } else if (s.type === 'sword') {
      updateSword(s, dt);
    } else if (s.type === 'ice') {
      s.cd -= dt;
      updateIce(s);
    } else {
      s.cd -= dt;                    // 火球：由攻击命中时触发（雷电改为开火判定，不用 cd）
    }
  });
}

// 召唤物以可见角色编队中心为锚点。队伍移动时，小兵会有短暂跟随插值，
// 直接使用 squad 会让镰刀轨道相对角色滑开；取编队几何中心可保持轨道稳定。
function scytheAnchor() {
  if (!soldiers.length) return { x: squad.x, y: squad.y };
  let x = 0, y = 0;
  for (const s of soldiers) { x += s.x; y += s.y; }
  return { x: x / soldiers.length, y: y / soldiers.length };
}

// V1.85 镰刀碰撞箱：按月牙刀身的实际轮廓建多边形碰撞箱（外弧 ±1.32 / 内弧 ±1.06），
//   再做「圆（敌人）vs 多边形（刀身）」相交判定 —— 只有刀身真的碰到敌人（含其半径）才造成伤害；
//   旧版用「扇形环带 + 刀尖 3px 兜底」近似，会把刀尖之间的空隙与内弧空腔附近也算进命中区。
// ang = 轨道角（刀身切线方向 = ang + π/2），R / r = 外刃 / 内弧半径，er = 敌人碰撞半径，pts = 预计算的刀身多边形。
const SCYTHE_BLADE_ARC = 1.32;
const SCYTHE_BLADE_INNER_ARC = 1.06;
const SCYTHE_HITBOX_SEGS = 10;
function scytheHitboxPoints(R, r) {
  const pts = [];
  for (let i = 0; i <= SCYTHE_HITBOX_SEGS; i++) {
    const a = -SCYTHE_BLADE_ARC + (2 * SCYTHE_BLADE_ARC) * (i / SCYTHE_HITBOX_SEGS);
    pts.push([Math.cos(a) * R, Math.sin(a) * R]);
  }
  for (let i = SCYTHE_HITBOX_SEGS; i >= 0; i--) {
    const a = -SCYTHE_BLADE_INNER_ARC + (2 * SCYTHE_BLADE_INNER_ARC) * (i / SCYTHE_HITBOX_SEGS);
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}
function scythePointInPoly(x, y, pts) {
  // 环绕数法（winding number）：射线恰好穿过多边形顶点时也不会误判（避开已有的 pointInPoly）
  let wn = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const cross = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]);
    if (a[1] <= y) {
      if (b[1] > y && cross > 0) wn++;
    } else if (b[1] <= y && cross < 0) wn--;
  }
  return wn !== 0;
}
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy || 1;
  let t = ((px - ax) * dx + (py - ay) * dy) / L2;
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  const nx = ax + dx * t, ny = ay + dy * t;
  return (px - nx) * (px - nx) + (py - ny) * (py - ny);
}
function scytheBladeTouch(cx, cy, ang, R, r, ex, ey, er, pts) {
  const dx = ex - cx, dy = ey - cy;
  if (dx * dx + dy * dy > (R + er) * (R + er)) return false;
  const t = ang + Math.PI / 2;
  const ct = Math.cos(t), st = Math.sin(t);
  const lx = dx * ct + dy * st;       // 转到刀身局部坐标：+x = 刀刃展开方向，+y = 月牙外侧
  const ly = -dx * st + dy * ct;
  const poly = pts || scytheHitboxPoints(R, r);
  if (scythePointInPoly(lx, ly, poly)) return true;
  const er2 = er * er;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (segDist2(lx, ly, a[0], a[1], b[0], b[1]) <= er2) return true;
  }
  return false;
}

function updateScythe(s, prevAngle) {
  const def = SUMMON_DEFS.scythe;
  const cnt = def.baseCount + s.extraCount;
  // V1.57「灵魂收割」（进化 · 死神镰刀）：每击杀 1 名敌人，镰刀伤害 +0.1%（累加，独立乘区）
  const soulMul = 1 + (s.souls || 0) * SOUL_HARVEST_PCT;
  const dmg = (def.dmg * s.dmgMul * powerBaseDamage(s) + (stats.scytheFlat || 0)) * soulMul;
  const rad = def.orbitRadius;                    // 环半径固定：变大只放大刀刃，不会把刀推远
  const size = def.size * (s.sizeMul || 1);
  const R = size * 1.36;                          // 与 drawScytheBlade 的外刃半径一致
  const rIn = size * 0.55;                        // 与 drawScytheBlade 的内弧半径一致
  const bladePts = scytheHitboxPoints(R, rIn);     // V1.85：每把镰刀预计算一次月牙碰撞箱多边形
  const anchor = scytheAnchor();
  const a0 = prevAngle === undefined ? (s.orbitAngle || 0) : prevAngle;
  const a1 = s.orbitAngle || 0;
  // 掠过判定：转速拉满 / 帧率低时按帧间角位移补采样，避免刀刃「跳过」敌人
  const sw = a1 - a0;
  const steps = 1 + Math.min(3, Math.floor(Math.abs(sw) / 0.12));
  // V1.59 性能：敌人较多时先筛出环带附近的敌人（半径 + 判定 + 120px 余量覆盖 Boss / 融合树怪体型），
  // 多把镰刀共用这份候选表，避免每把刀都把全场敌人扫一遍
  let pool = enemies;
  if (enemies.length > 24) {
    const reach2 = (rad + R + 120) ** 2;
    pool = [];
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - anchor.x, dy = e.y - anchor.y;
      if (dx * dx + dy * dy <= reach2) pool.push(e);
    }
  }
  for (let i = 0; i < cnt; i++) {
    const step = (Math.PI * 2 / cnt) * i;
    for (const e of pool) {
      if (e.dead) continue;
      const ad = Math.hypot(e.x - anchor.x, e.y - anchor.y);
      if (ad > rad + R + e.r + 4 || ad < rad - R - e.r - 4) continue;   // 不在刀身环带附近
      let hit = false, nx = 0, ny = 0;
      for (let j = 0; j < steps && !hit; j++) {
        const aa = a1 - sw * (j / steps) + step;
        const cx = anchor.x + Math.cos(aa) * rad;
        const cy = anchor.y + Math.sin(aa) * rad;
        if (scytheBladeTouch(cx, cy, aa, R, rIn, e.x, e.y, e.r, bladePts)) { hit = true; nx = cx; ny = cy; }
      }
      if (!hit) continue;
      if (!e.scytheT || gameTime - e.scytheT > def.hitCd * (stats.scytheHitCdMul || 1)) {
        // 质变链：先 roll 割裂（同一刀挂上的出血也能吃到下面的噬魂加成），再按是否有割裂结算噬魂加伤 / 吸血
        const bleedLv = cardLv('scythe-bleed');
        if (bleedLv > 0 && rngCombat() < SCYTHE_BLEED_CHANCE[bleedLv - 1]) {
          applyBleed(e, dmg * SCYTHE_BLEED_PCT[bleedLv - 1], BLEED_TIME);
        }
        const reapLv = e.bleedT > 0 ? cardLv('scythe-reap') : 0;
        const dealt = reapLv > 0 ? dmg * (1 + SCYTHE_REAP_DMG[reapLv - 1]) : dmg;
        // V1.79b 霜华镰：命中前记录目标是否减速 / 冰冻，命中后触发扩散或小冰环
        const wasSlowed = wasEnemySlowed(e);
        const wasFrozen = (e.freezeT || 0) > 0;
        // 以下命中窗口内的击杀都记作「镰刀击杀」（灵魂收割 +1）
        scytheKillDepth++;
        try {
          hitEnemy(e, dealt, 0, 0);
          if (s.lifesteal > 0) leechHeal(dmg * s.lifesteal);       // 吸血（饮血卡 / 进化 · 死神镰刀）
          if (reapLv > 0) leechHeal(dealt * SCYTHE_REAP_LEECH[reapLv - 1], '#ff8f9a');   // 噬魂：割裂目标额外回血
          // 协同「紫电雷镰」/「烈焰镰」（V1.56）：镰刀命中时按概率追加雷击 / 点燃（二选一，见 exclusive）
          if (e.hp > 0 && stats.scytheLightning && rngCombat() < SYNERGY_SCYTHE_CHANCE) {
            // V1.61：紫电雷镰的追加雷击是「局部落雷」—— 只结算被镰刀命中的这个目标，
            //   不走 lightningSplash / 过载爆炸，避免实际伤害范围超出镰刀扫过的圈。
            strikeEnemy(e, lightningBoltDamage(SYNERGY_SCYTHE_LIGHTNING_PCT), new Set(), true);
          }
          if (e.hp > 0 && stats.scytheFire && rngCombat() < SYNERGY_SCYTHE_CHANCE) {
            applyBurn(e, BURN_DPS, BURN_TIME);
          }
          if (stats.frostScythe && wasSlowed && e.hp > 0) frostScytheSpread(e);
          if (stats.frostScythe && wasFrozen) frostScytheNova(e, dmg);
          const reaped = !!(s.evolved && tryEvoScytheReap(e));     // 进化 · 死神镰刀：1% 概率直接秒杀（Boss 改为 10% 最大生命）
          if (!reaped) {
            tryExecute(e);                                        // 死神降临：处决线以下直接斩落
            if (s.knockback && !e.dead && e.kbT <= 0 && e.type !== 'boss') {   // Boss 免疫击退
              const kx = e.x - nx, ky = e.y - ny;
              const kl = Math.hypot(kx, ky) || 1;
              e.kbx = (kx / kl) * 240;
              e.kby = (ky / kl) * 240;
              e.kbT = 1; // 1 秒击退抗性
            }
          }
        } finally { scytheKillDepth--; }
        e.scytheT = gameTime;
      }
    }
    // V1.82：镰刀也能劈碎障碍物（木桶 / 箱子；石柱 / 树木不可破坏，石柱只挡子弹）
    for (const o of obstacles) {
      if (o.dead || !isFinite(o.hp)) continue;
      const ad = Math.hypot(o.x - anchor.x, o.y - anchor.y);
      if (ad > rad + R + o.r + 4 || ad < rad - R - o.r - 4) continue;
      let hit = false;
      for (let j = 0; j < steps && !hit; j++) {
        const aa = a1 - sw * (j / steps) + step;
        const cx = anchor.x + Math.cos(aa) * rad;
        const cy = anchor.y + Math.sin(aa) * rad;
        if (scytheBladeTouch(cx, cy, aa, R, rIn, o.x, o.y, o.r, bladePts)) hit = true;
      }
      if (!hit) continue;
      if (!o.scytheT || gameTime - o.scytheT > def.hitCd * (stats.scytheHitCdMul || 1)) {
        o.scytheT = gameTime;
        damageObstacle(o, dmg);
      }
    }
  }
}

// V1.79b 霜华镰：减速 / 冰冻判定与扩散、小冰环
function wasEnemySlowed(e) {
  return (e.frostT || 0) > 0 || enemySlowT > 0 || (e.frostTombT || 0) > 0;
}
function frostScytheSpread(src) {
  const cand = enemies.filter(o => !o.dead && o !== src && Math.hypot(o.x - src.x, o.y - src.y) <= FROST_SCYTHE_CFG.spreadR + o.r)
    .sort((a, b) => Math.hypot(a.x - src.x, a.y - src.y) - Math.hypot(b.x - src.x, b.y - src.y));
  const hit = [];
  for (const o of cand) {
    if (hit.length >= FROST_SCYTHE_CFG.spreadMax) break;
    if (tryApplyFrost(o, FROST_SCYTHE_CFG.spreadMul, FROST_SCYTHE_CFG.spreadTime)) hit.push({ x: o.x, y: o.y });
  }
  if (hit.length > 0) {
    spawnParticles(src.x, src.y, '#bfe8ff', 8);
    // V1.89：画出扩散范围（r120 冰环）与受影响目标连线 —— 这是「霜华镰」的扩散减速，不是镰刀碰撞箱异常
    scytheFrostFx.push({ x: src.x, y: src.y, r: FROST_SCYTHE_CFG.spreadR, targets: hit, life: 0.4, maxLife: 0.4 });
  }
  return hit.length;
}
function frostScytheNova(src, baseDmg) {
  spawnBlast(src.x, src.y, FROST_SCYTHE_CFG.ringR);
  spawnParticles(src.x, src.y, '#dff6ff', 14);
  sfxIce();
  const dmg = baseDmg * FROST_SCYTHE_CFG.ringPct;
  for (const o of enemies.slice()) {
    if (o.dead || o === src) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > FROST_SCYTHE_CFG.ringR + o.r) continue;
    hitEnemy(o, dmg, 0, 0, { elem: 'ice' });
  }
}

// 火球：攻击命中敌人时召唤，带冷却（元素伤害）
function triggerFireball() {
  const s = getSummon('fireball');
  if (!s) return;
  const def = ELEMENT_DEFS.fireball;
  const cd = def.cd / (s.rateMul || 1);
  if (s.cd > 0) return;
  const target = pickTarget(squad.x, squad.y, Infinity);
  if (!target) return;
  const origin = soldiers[0] || squad;
  const cnt = 1 + (s.extraCount || 0);
  for (let i = 0; i < cnt; i++) {
    fireFireballBullet(origin.x, origin.y, target, s, (i - (cnt - 1) / 2) * 0.15);
  }
  s.cd = cd;
}

function fireFireballBullet(x, y, target, s, jitter = 0) {
  const def = ELEMENT_DEFS.fireball;
  const dmg = def.dmg * s.dmgMul * powerBaseDamage(s);
  const aoe = def.aoe * (s.aoeMul || 1);
  const burnDps = s.ignite ? def.burnDps : 0;
  const burnTime = s.ignite ? (s.burnTime || 1) : 0;
  const base = Math.atan2(target.y - y, target.x - x) + jitter;
  // V1.37：火球是**命中时触发的二次生成**，而命中结算发生在 updateBullets 里 ——
  //   那段不在 `stampNewBullets` 的覆盖范围内（它只盖两个玩家相位），必须在这里自己盖归属戳。
  //   漏了的话这发火球会一路走到 `players[b.owner]` = undefined，按「当前生效玩家」结算：
  //   双人时客机的火球伤害会记到房主头上，还会用错人的易伤 / 吸血。
  bullets.push({ x, y, vx: Math.cos(base) * def.speed, vy: Math.sin(base) * def.speed, dmg, r: 6, aoe, burnDps, burnTime, color: def.color, pierce: 0, split: 0, hit: null, fireball: true, elem: 'fire', owner: idOfActive() });
}

// 雷电：子弹「命中敌人」时按概率召唤闪电（元素伤害），无冷却。
// 额外闪电数 = chainLv（1~4 道，覆盖式），总伤害随层数 -10%~-40%；满 4 层触发概率翻倍。
// V1.13：概率保持原样（基础 50%，满层 ×2 = 100%），改用**调高硬性间隔**来压频率 ——
// 高射速武器（机枪 0.175s 一轮）会长期顶在间隔上限上，这才是「闪电刷屏」的真正来源。
const LIGHTNING_BASE_CHANCE = 0.5;
const LIGHTNING_EXTRA_DMG = [0, -0.1, -0.2, -0.3, -0.4];   // 索引 = chainLv
const LIGHTNING_DELAY = 0.15;                              // 落雷延迟：让子弹先出膛，视觉顺序更自然
const LIGHTNING_MIN_INTERVAL = 0.30;                       // 硬性触发间隔：两次落雷之间至少 0.30s（上限 ≈3.33 次/秒）
let pendingLightning = [];                                 // 已判定成功、等待落雷的剩余倒计时
let lightningCdT = 0;                                      // 硬性触发间隔的剩余时间

// 触发概率只由「额外闪电」层数决定：0~3 层 50%，满 4 层翻倍到 100%。
// V1.20 去掉了所有「触发概率加成」类选项（Boss 奖励「闪电触发概率 +20%」整张卡、
// 进化「苍穹雷暴」的 ×1.5），概率这条线不再有任何可叠加的加成。
function lightningChance(s) {
  const lv = Math.min(4, s.chainLv || 0);
  return lv >= 4 ? 1 : LIGHTNING_BASE_CHANCE;
}

// 触发判定在「子弹命中敌人」时进行（而不是开火时）：先确认这一轮真的打到了人再落雷。
// 「一轮」= 武器的一次开火（所有小兵共用同一个标记），所以每轮最多只记一次。
//
// V1.19 改成「窗口制」：一次落雷之后的 LIGHTNING_MIN_INTERVAL 秒算一个窗口，
// 窗口内只要有子弹命中过敌人，就在窗口结束时判定一次。于是落雷频率 = max(硬间隔, 武器开火间隔)，
// 可以连续调；旧规则是「命中时判定 + cd 拦截」，cd 还没走完的那次命中机会被白白浪费，
// 频率被量化成「开火间隔的整数倍」——机枪开火 0.175s，硬间隔只要落在 (0.175, 0.35] 里
// 一律等效 0.35s（2.72 次/秒），改 0.30 / 0.25 / 0.20 全都一样。
let lightningPending = false;                              // 当前窗口内是否有过命中（等窗口结束再判定）

function tryLightning() {
  const s = getSummon('lightning');
  lightningPending = false;
  if (!s) return;
  if (rngCombat() >= lightningChance(s)) return;
  lightningCdT = LIGHTNING_MIN_INTERVAL;
  // V1.37：带 owner —— 延迟落雷是在世界相位里结算的，那时全局已经不是这位玩家了
  pendingLightning.push({ t: LIGHTNING_DELAY, owner: idOfActive() });
}

function rollLightningOnHit(v) {
  if (!v || v.spent) return;
  v.spent = true;
  if (!getSummon('lightning')) return;
  if (lightningCdT > 0) { lightningPending = true; return; }   // 窗口未结束：先记下「这轮打到了人」
  tryLightning();                                              // 窗口刚过：立刻判定
}

function updatePendingLightning(dt) {
  // V1.37：落雷的「窗口」账本是**按玩家**的（`lightningCdT` / `lightningPending` 在槽位里），
  //   而本函数跑在两个玩家相位之间的世界相位、没有上下文 —— 不逐个切上下文的话，
  //   只有「当前生效玩家」的窗口会走：客机第一次落雷后 `lightningCdT` 就永远停在硬间隔上，
  //   之后再也劈不出来（实测双人 20s 里房主 144 伤害、客机只有 18）。
  //   单人局 players 只有一名且就是当前上下文，`withCtx` 直接执行、与改动前完全等价。
  for (const p of players) {
    withCtx(p, () => {
      if (lightningCdT > 0) lightningCdT = Math.max(0, lightningCdT - dt);
      if (lightningCdT <= 0 && lightningPending) tryLightning();   // 窗口结束：用窗口内的命中补一次判定
    });
  }
  if (!pendingLightning.length) return;
  for (let i = pendingLightning.length - 1; i >= 0; i--) {
    const it = pendingLightning[i];
    it.t -= dt;
    if (it.t <= 0) {
      pendingLightning.splice(i, 1);
      withCtx(players[it.owner], () => triggerLightning());   // V1.37：切回落雷主人的上下文再结算
    }
  }
}

function triggerLightning() {
  const s = getSummon('lightning');
  if (!s) return;
  if (enemies.every(e => e.dead)) return;
  const def = ELEMENT_DEFS.lightning;
  const lv = Math.min(4, s.chainLv || 0);
  // V1.33「闪电专精」：闪电伤害加成乘在最后，与 s.dmgMul / 链倍率都是独立的一层
  const dmg = def.dmg * s.dmgMul * powerBaseDamage(s) * (1 + LIGHTNING_EXTRA_DMG[lv]) * (1 + (stats.lightningMastery || 0));
  const strikes = 1 + lv;
  const hit = new Set();
  const alive = () => enemies.filter(e => !e.dead && !hit.has(e));   // 尚未被劈到的敌人（优先）
  const any = () => enemies.filter(e => !e.dead);

  for (let i = 0; i < strikes; i++) {
    // 目标不够时重复劈已命中的敌人，保证「额外闪电」在单体战里也有收益
    let pool = alive();
    if (!pool.length) pool = any();
    if (!pool.length) break;
    // V1.75：优先按瞄准档位选目标（之前是随机挑，切「首领优先 / 精英优先」不生效），没有合适目标再随机
    const cur = pickTargetExcept(squad.x, squad.y, Infinity, hit) || pool[Math.floor(rngCombat() * pool.length)];
    strikeEnemy(cur, dmg, hit);
  }
}

function strikeEnemy(e, dmg, hit, local) {
  if (enemyElemImmune(e, 'lightning')) { immuneHint(e); hit.add(e); return; }   // V1.79：雷元素 / 雷元素精英免疫雷电
  if (stats.vuln > 0) dmg *= 1 + stats.vuln;      // 易伤同样作用于雷电
  const altarMul = altarDamageMul();              // V1.70 血契全局伤害乘区（落雷直击不走 hitEnemy；愈战愈勇满血时 <1）
  if (altarMul !== 1) dmg *= altarMul;
  e.hp -= dmg;
  creditPlayer(idOfActive(), dmg, false);         // 结算页战绩（落雷直击不走 hitEnemy，得在这里单记）
  spawnDamageNumber(e.x, e.y, dmg, '#9de0ff');
  sfxThunder();
  // V1.61：local = 局部落雷（紫电雷镰的追加雷击）—— 不展开闪电专精范围圈 / 溅射，也不触发过载爆炸
  spawnLightningBolt(e.x, e.y, local ? 0 : (stats.lightningSplashR || 0));
  const ls = lifestealOf();
  if (ls > 0) leechHeal(dmg * ls);
  if (e.hp <= 0) killEnemy(e);
  hit.add(e);
  if (!local) {
    lightningSplash(e, dmg);
    // 协同「过载」（V1.35）：闪电击中燃烧中的敌人时引发爆炸
    if (stats.overload && e.burnT > 0 && !e.dead) overloadBlast(e);
  }
}

// 协同「过载」：以被击中的燃烧敌人为中心炸开一圈固定伤害
function overloadBlast(src) {
  spawnBlast(src.x, src.y, OVERLOAD_RADIUS);
  spawnParticles(src.x, src.y, '#c6a2ff', 14);
  sfxExplode();
  for (const o of enemies) {
    if (o.dead || o === src) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > OVERLOAD_RADIUS + o.r) continue;
    hitEnemy(o, OVERLOAD_DMG, 0, 0);
  }
}

// V1.33「闪电专精」：落雷的范围伤害。没点专精时半径 0 → 直接返回（行为与 V1.32 完全一致）。
// 溅射走 hitEnemy（吃易伤 / 剑印 / 护盾 / 吸血那一整套），而不是像直击那样裸减血。
function lightningSplash(src, dmg) {
  const r = stats.lightningSplashR || 0;
  if (!(r > 0)) return;
  const pct = stats.lightningSplashPct || 0;
  if (!(pct > 0)) return;
  const s = dmg * pct;
  for (const o of enemies) {
    if (o === src || o.dead) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > r + o.r) continue;
    hitEnemy(o, s, 0, 0, { elem: 'lightning' });
  }
}

// 落雷：预生成锯齿路径 + 分叉，配合命中闪光与地面冲击环（短促的一劈）
// radius > 0 时额外画一圈范围圈（V1.33 闪电专精），让「这一劈打到了多大一片」一眼可见
function spawnLightningBolt(x, y, radius = 0) {
  const top = y - 118;
  const n = 5;
  const segs = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const jitter = (i === 0 || i === n) ? 0 : (rngFx() - 0.5) * 18;
    segs.push({ x: x + jitter, y: top + (y - top) * t });
  }
  const fi = 1 + Math.floor(rngFx() * 3);
  const forks = [{
    x1: segs[fi].x, y1: segs[fi].y,
    x2: segs[fi].x + (rngFx() - 0.5) * 46,
    y2: segs[fi].y + 14 + rngFx() * 20,
  }];
  const life = 0.26;
  lightningBolts.push({ x, y, segs, forks, life, maxLife: life, seed: rngFx() * 100, radius });
  spawnParticles(x, y, '#9de0ff', 12);
}

function updateLightningBolts(dt) {
  for (const b of lightningBolts) b.life -= dt;
  lightningBolts = lightningBolts.filter(b => b.life > 0);
}

function updateIceSpikes(dt) {
  for (const s of iceSpikes) s.life -= dt;
  iceSpikes = iceSpikes.filter(s => s.life > 0);
}

function updateBlasts(dt) {
  for (const b of blasts) b.life -= dt;
  blasts = blasts.filter(b => b.life > 0);
  for (const f of scytheFrostFx) f.life -= dt;
  scytheFrostFx = scytheFrostFx.filter(f => f.life > 0);
}

// V1.63 美术：命中火花 / 击杀扩散环（纯表现，上限 48 条，防止高攻速时堆积）
const IMPACT_FX_MAX = 48;
function spawnImpactFx(x, y, color, big) {
  if (impactFx.length >= IMPACT_FX_MAX) impactFx.shift();
  const life = big ? 0.26 : 0.14;
  impactFx.push({ x, y, color: color || '#fff0c2', big: !!big, life, maxLife: life, seed: rngFx() * 6.283 });
}
function updateImpactFx(dt) {
  let j = 0;
  for (let i = 0; i < impactFx.length; i++) {
    const f = impactFx[i];
    f.life -= dt;
    if (f.life > 0) impactFx[j++] = f;
  }
  impactFx.length = j;
}

// 冰刺：周期性向附近敌人射出冰刺，命中造成元素伤害并附带霜冻减速（可升级冰冻）
function updateIce(s) {
  if (s.cd > 0) return;
  const def = ELEMENT_DEFS.ice;
  const range = def.range * (s.rangeMul || 1);
  // V1.75：冰刺也跟随瞄准档位（之前固定按最近排序，切「首领优先 / 精英优先」不生效）
  const cnt = (def.targets || 1) + (s.extraTargets || 0);
  const targets = pickTargetList(squad.x, squad.y, range, cnt);
  if (!targets.length) return;
  const dmg = def.dmg * s.dmgMul * powerBaseDamage(s);
  const origin = soldiers[0] || squad;
  const frost = {
    mul: def.slowMul * (s.slowMul || 1),
    time: def.slowTime * (s.slowTime || 1),
    chance: s.freezeChance || 0,
    freezeTime: s.freezeTime || 1.2,
  };
  for (let i = 0; i < cnt; i++) {
    const e = targets[i % targets.length];
    const ang = Math.atan2(e.y - origin.y, e.x - origin.x);
    bullets.push({
      x: origin.x, y: origin.y - 6,
      vx: Math.cos(ang) * def.speed, vy: Math.sin(ang) * def.speed,
      dmg, r: def.spikeR, aoe: 0, burnDps: 0, burnTime: 0, color: def.color,
      pierce: 0, split: 0, hit: null, ice: true, elem: 'ice', frost, homing: 3.2, target: e,
    });
  }
  sfxIce();
  s.cd = def.cd / (s.rateMul || 1);
}

// 冰刺命中：霜冻减速 + 概率冰冻，并在命中处炸开碎冰
function applyIceHit(b, e) {
  tryApplyFrost(e, b.frost.mul, b.frost.time);
  if (b.frost.chance > 0 && rngCombat() < b.frost.chance) tryApplyFreeze(e, b.frost.freezeTime);
  iceSpikes.push({ x: b.x, y: b.y, r: Math.max(11, e.r * 1.05), life: 0.42, maxLife: 0.42, seed: rngFx() * 10 });
  spawnParticles(b.x, b.y, '#8fe3ff', 10);
  spawnParticles(b.x, b.y, '#dff6ff', 5);
}

// 霜冻（减速）：不可叠加（覆盖式），受独立抗性拦截；Boss 元素效果减半（时长与幅度都减半）
// 减速成功后再由「冻伤」roll 冰冻
function tryApplyFrost(e, mul, time) {
  if (enemyElemImmune(e, 'ice')) return false;   // V1.75：冰系小怪免疫冰伤 / 冰霜效果
  if (e.resistFrostT > 0) return false;
  const boss = e.type === 'boss';
  const t = (time || FROST_TIME) * (boss ? 0.5 : 1) * statusDur() * sceneElemTimeMul('ice');
  const m = boss ? 1 - (1 - mul) * 0.5 : mul;
  e.frostT = t;
  e.frostMul = Math.max(0.15, m);
  e.resistFrostT = statusResistTime(e);
  // 协同「冰霜火」（V1.35 修订）：**施加霜冻（减速）时也同时点燃**。它的前置是「霜冻附魔」，而那张卡
  //   给的是减速、不是冰冻 —— 只挂在 tryApplyFreeze 上的话，凑齐前置也看不到任何效果（除非另外拿到
  //   冻伤 / 凛冬 / 带冰冻的宠物），这才是「前置看起来有问题」的真正原因。
  if (stats.frostfire) applyBurn(e, BURN_DPS * 0.5, BURN_TIME);
  rollFrostbite(e);
  return true;
}

// 飞剑索敌：视野（以小队为中心）内优先选「短时间内没被任何飞剑穿过」的最近敌人
// 软避让，不做硬性占位 —— 优先级：刚没被穿过的 > 只有自己刚穿过的那个 > 刚被别的剑穿过的
function pickSwordTarget(bx, by, range, avoid) {
  // V1.73：飞剑索敌也跟随瞄准按键（最强 / 首领优先 / 精英优先），不再只挑最近
  if (aimMode !== 'nearest') {
    const t = pickTarget(squad.x, squad.y, range);
    if (t) return t;
  }
  let best = null, bd = Infinity;         // 近期没被穿过、也不是自己刚穿过的
  let fresh = null, fd = Infinity;        // 近期没被穿过，但正是自己刚穿过的那个
  let alt = null, ad = Infinity;          // 刚被别的飞剑穿过（都刚被打过时才一起上）
  for (const e of enemies) {
    if (e.hp <= 0) continue;
    if (Math.hypot(e.x - squad.x, e.y - squad.y) > range) continue;
    const d = Math.hypot(e.x - bx, e.y - by);
    if (gameTime - (e.swordT || -1e9) < SUMMON_DEFS.sword.softAvoid) {
      if (d < ad) { ad = d; alt = e; }
      continue;
    }
    if (e === avoid) {
      if (d < fd) { fd = d; fresh = e; }
      continue;
    }
    if (d < bd) { bd = d; best = e; }
  }
  return best || fresh || alt;
}

// 协同「金雷竹剑」：以闪电召唤物的当前伤害为基准取一定比例（吃闪电专精 / 元素乘区）
function lightningBoltDamage(pct) {
  const s = getSummon('lightning');
  if (!s) return 0;
  return ELEMENT_DEFS.lightning.dmg * s.dmgMul * powerBaseDamage(s) * (1 + (stats.lightningMastery || 0)) * pct;
}

// 飞剑：召唤一柄持续存在的飞剑，径直贯穿敌人造成伤害；视野内无敌人时像镰刀一样沿轨道绕角色环绕（剑阵）
function updateSword(s, dt) {
  const def = SUMMON_DEFS.sword;
  const cnt = def.baseCount + s.extraCount;
  // V1.57 万剑归宗：无敌人时改为像镰刀那样环绕（外环 100px，与镰刀 70px 内环分层；转速同镰刀）
  const orbR = s.evolved ? EVO_SWORD_ORBIT_RADIUS : def.orbitRadius;
  const orbSpd = s.evolved ? SUMMON_DEFS.scythe.orbitSpeed : def.orbitSpeed;
  if (!s.blades) s.blades = [];
  if (!s.tempBlades) s.tempBlades = [];
  while (s.blades.length < cnt) {
    const i = s.blades.length;
    const a = (Math.PI * 2 / cnt) * i;      // 直接落在环绕轨道上，多柄均匀分布
    s.blades.push({
      x: squad.x + Math.cos(a) * orbR, y: squad.y + Math.sin(a) * orbR,
      // 初始冷却按柄序等分错峰，多柄不会同一时刻一起撞上去
      ang: s.evolved ? a + Math.PI / 2 : Math.PI / 2, cool: (i / cnt) * def.hitCd, tgt: null, last: null, bob: a, exit: 0, spd: 0,
      hot: false, hitSet: [], guardT: 0,
    });
  }
  if (s.blades.length > cnt) s.blades.length = cnt;
  // V1.57 万剑：剑冢化成的临时飞剑，寿命 10s 后消散
  for (let i = s.tempBlades.length - 1; i >= 0; i--) {
    const b = s.tempBlades[i];
    b.life -= dt;
    if (b.life <= 0) {
      spawnParticles(b.x, b.y, '#bfe8ff', 8);
      s.tempBlades.splice(i, 1);
    }
  }

  // V1.33「飞剑专精」：固定伤害加在基础值上（后续的剑气 / 剑印都基于这同一份 dmg）
  const dmg = def.dmg * s.dmgMul * powerBaseDamage(s) + (stats.swordFlat || 0);
  const speed = def.speed * (s.speedMul || 1);
  const range = def.range * (s.rangeMul || 1);
  const hitCd = def.hitCd / ((s.rateMul || 1) * (stats.swordHitCdMul || 1));   // 专精的「命中冷却 -%」也在这里
  const chain = s.pierce || 0;
  const bladeR = 10 * (s.sizeMul || 1);         // 剑身判定半径：巨剑术放大体型后，碰到它的单位都会受伤
  s.orbitAng = (s.orbitAng || 0) + orbSpd * dt;   // 回收状态的环绕相位

  // 沿途贯穿：把本帧位移线段上扫到的敌人全部结算（同一趟每只只吃一次）；
  // 冷却没走完时只穿身不结算，但同样会结束这一趟，避免贴着敌人反复穿刺
  const pierce = (b, x0, y0) => {
    const tmp = !!b.tmp;                           // V1.57 万剑：剑冢化剑（伤害减半、不触发技能效果）
    const bdmg = tmp ? dmg * TOMB_SWORD.dmgMul : dmg;
    const bchain = tmp ? 0 : chain;
    const dx = b.x - x0, dy = b.y - y0;
    const L2 = dx * dx + dy * dy || 1;
    let first = null, ft = 2;
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      let t = ((e.x - x0) * dx + (e.y - y0) * dy) / L2;
      t = t < 0 ? 0 : (t > 1 ? 1 : t);
      const nx = x0 + dx * t, ny = y0 + dy * t;
      if (Math.hypot(e.x - nx, e.y - ny) > bladeR + e.r) continue;
      if (t < ft) { ft = t; first = e; }
      if (b.cool > 0 && !b.hot) continue;          // 冷却中：穿过去，不结算
      if (b.hitSet.indexOf(e) >= 0) continue;      // 同一趟已经吃过伤害
      b.hitSet.push(e);
      if (tmp) {
        // 万剑：只造成一半伤害；不触发剑印 / 剑气 / 协同；击杀不产生新剑冢（inTombDmg 护栏）
        inTombDmg++;
        try { hitEnemy(e, bdmg, 0, 0); } finally { inTombDmg--; }
      } else {
        hitEnemy(e, dmg, 0, 0);
        rollSwordMark(e);                            // 剑印：命中留印，被标记的敌人吃更多伤害
        swordQi(e, dmg);                            // 剑气：向四周溅射
        // 协同「金雷竹剑」/「火焰刀」（V1.35）：飞剑命中时按概率追加雷击 / 点燃（二选一，见 exclusive）
        if (e.hp > 0 && stats.swordLightning && rngCombat() < SYNERGY_SWORD_CHANCE) {
          strikeEnemy(e, lightningBoltDamage(SYNERGY_LIGHTNING_PCT), new Set());
        }
        if (e.hp > 0 && stats.swordFire && rngCombat() < SYNERGY_SWORD_CHANCE) {
          applyBurn(e, BURN_DPS, BURN_TIME);
        }
      }
      e.swordT = gameTime;                         // 软避让标记
      spawnSwordSlash(e.x, e.y, b.ang);
    }
    if (!first || b.hot) return;                   // 已经在贯穿中：继续冲过去
    // 本趟首次撞上敌人：进入惯性滑行，冷却就绪则同时结算这一趟
    b.last = first;
    b.tgt = null;
    b.exit = def.exitTime;
    if (b.cool > 0) return;
    b.hot = true;
    b.cool = hitCd;
    sfxHit();
    shake = Math.min(10, shake + 1.2);
    if (gameTime - lastHitStopT > 0.25) { lastHitStopT = gameTime; triggerHitStop(def.hitStop); }
    if (bchain > 0) {                              // 连斩：波及命中点附近的敌人
      let n = 0;
      for (const o of enemies) {
        if (o === first || o.hp <= 0 || b.hitSet.indexOf(o) >= 0) continue;
        if (Math.hypot(o.x - first.x, o.y - first.y) < 46 + o.r) {
          b.hitSet.push(o);
          hitEnemy(o, dmg, 0, 0);
          rollSwordMark(o);
          if (++n >= bchain) break;
        }
      }
    }
  };

  // 单柄推进：常驻飞剑与「万剑」化成的临时飞剑共用同一套移动 / 索敌 / 贯穿逻辑
  const stepBlade = (b, slot, total) => {
    if (b.cool > 0) b.cool -= dt;
    if (b.exit > 0) b.exit -= dt;
    if (b.guardT > 0) b.guardT -= dt;
    // 目标死亡或跑出视野 → 放弃
    if (b.tgt && (b.tgt.hp <= 0 || Math.hypot(b.tgt.x - squad.x, b.tgt.y - squad.y) > range * 1.1)) b.tgt = null;

    // 贯穿惯性段：刚穿过敌人，沿剑尖继续滑行一段（不索敌、不转向），
    // 滑出去后再回头冲下一个目标 —— 惯性大、有「一剑贯穿后余势未消」的观感
    if (b.exit > 0) {
      const x0 = b.x, y0 = b.y;
      const k = b.exit / def.exitTime;            // 1 → 0
      const sp = speed * (0.72 + 0.28 * k);       // 起始满速，滑行末段才稍微收住
      b.spd = sp;
      b.x += Math.cos(b.ang) * sp * dt;
      b.y += Math.sin(b.ang) * sp * dt;
      pierce(b, x0, y0);                          // 滑行途中继续贯穿后面的敌人
      return;
    }

    // 护身剑阵：有敌人逼近小队时，在外追击的剑立刻回身护主（不打断正在进行的贯穿滑行）
    // V1.75：只在「最近」档生效 —— 切到最强 / 首领 / 精英优先时，飞剑必须继续追优先目标，不能被贴身小怪拉走
    if (aimMode === 'nearest' && b.exit <= 0) {
      let near = null, nd = def.guardRadius;
      for (const o of enemies) {
        if (o.hp <= 0) continue;
        const dd = Math.hypot(o.x - squad.x, o.y - squad.y);
        if (dd < nd) { nd = dd; near = o; }
      }
      if (near && b.tgt !== near) {
        const curD = b.tgt ? Math.hypot(b.tgt.x - squad.x, b.tgt.y - squad.y) : Infinity;
        if (curD > nd + 20) {                    // 当前目标比贴身的威胁更远 → 回护
          b.tgt = near; b.hot = false; b.hitSet.length = 0;
          if (b.guardT <= 0) b.guardT = 0.3;
        }
      }
    }

    // 脱离段：刚穿过的敌人就是唯一目标时，先背离飞离到 awayDist 外，
    // 再等到「剩余冷却刚好够冲回去」时折返（用冲到接触范围的距离估算），
    // 于是到达瞬间冷却必然结束 —— 每次贯穿都能结算伤害，也不会贴着敌人反复穿刺
    if (!b.tgt && b.last && b.last.hp > 0) {
      const dl = Math.hypot(b.last.x - b.x, b.last.y - b.y);
      const reach = Math.max(0, dl - 10 - b.last.r);          // 冲到接触范围还差多远
      const inSight = Math.hypot(b.x - squad.x, b.y - squad.y) < range;
      if (inSight && (dl < def.awayDist || b.cool > reach / speed)) {
        let other = false;
        for (const o of enemies) {
          if (o === b.last || o.hp <= 0) continue;
          if (Math.hypot(o.x - squad.x, o.y - squad.y) > range) continue;
          if (gameTime - (o.swordT || -1e9) < def.softAvoid) continue;   // 别的剑刚穿过，先让它
          other = true; break;
        }
        if (!other) {
          const x0 = b.x, y0 = b.y;
          const awayAng = Math.atan2(b.y - b.last.y, b.x - b.last.x);
          const fd = Math.atan2(Math.sin(awayAng - b.ang), Math.cos(awayAng - b.ang));
          b.ang += fd * Math.min(1, dt * 12);
          b.turn = Math.abs(fd);
          b.spd = speed;
          b.x += Math.cos(b.ang) * speed * dt;
          b.y += Math.sin(b.ang) * speed * dt;
          pierce(b, x0, y0);
          return;
        }
      }
    }

    // 开始新一趟冲刺：清空本趟命中名单
    if (!b.tgt) {
      b.tgt = pickSwordTarget(b.x, b.y, range, b.last);
      b.hot = false;
      b.hitSet.length = 0;
    }

    // V1.91「剑阵环绕」：无目标时参考镰刀 —— 直接贴在环绕轨道上随 orbitAng 匀速旋转（不再追一个绕圈的动点），
    //   多柄按 2π/柄数 均匀分布，剑尖沿轨道切向。离轨道还远（刚打完 / 刚被看门狗重置）时先全速飞回，贴近后直接贴合。
    if (!b.tgt) {
      const oa = s.orbitAng + (Math.PI * 2 / Math.max(1, total)) * slot;
      const tx = squad.x + Math.cos(oa) * orbR;
      const ty = squad.y + Math.sin(oa) * orbR;
      const x0 = b.x, y0 = b.y;
      const dx = tx - x0, dy = ty - y0;
      const d = Math.hypot(dx, dy) || 1;
      const moveAng = Math.atan2(dy, dx);
      if (d > 18) {
        const sp = Math.min(speed, 260 + d * 10);   // 回收：全速飞向轨道
        b.spd = sp;
        b.x += Math.cos(moveAng) * sp * dt;
        b.y += Math.sin(moveAng) * sp * dt;
      } else {
        b.x = tx; b.y = ty;                          // 已贴近轨道：贴合轨道点，随 orbitAng 匀速绕角色转
        b.spd = orbSpd * orbR;
      }
      const faceWant = d > orbR * 1.2 ? moveAng : oa + Math.PI / 2 + Math.sin(gameTime * 2.2 + b.bob) * 0.08;
      const faceDiff = Math.atan2(Math.sin(faceWant - b.ang), Math.cos(faceWant - b.ang));
      b.ang += faceDiff * Math.min(1, dt * 10);
      b.turn = Math.abs(faceDiff);
      pierce(b, x0, y0);
      return;
    }

    // 有目标：直冲敌人身上（穿身而过）
    const x0 = b.x, y0 = b.y;                     // 位移前坐标，用于线段穿身判定
    const dx = b.tgt.x - b.x, dy = b.tgt.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const moveAng = Math.atan2(dy, dx);
    const faceWant = moveAng;
    const faceDiff = Math.atan2(Math.sin(faceWant - b.ang), Math.cos(faceWant - b.ang));
    b.ang += faceDiff * Math.min(1, dt * 13);
    b.turn = Math.abs(faceDiff);
    const sp = speed;                             // 出击全程保持满速直接贯穿
    b.spd = sp;
    b.x += Math.cos(moveAng) * sp * dt;
    b.y += Math.sin(moveAng) * sp * dt;
    pierce(b, x0, y0);
  };
  const totalBlades = cnt + s.tempBlades.length;
  // V1.73 修「飞剑卡顿在原地」：给每柄飞剑加卡死看门狗 —— 正常移动每帧都会有位移，
  //   若连续 0.35s 几乎没动（惯性与目标状态互相锁死 / 目标丢失但没清干净），清掉目标与惯性并归位到环绕轨道重新索敌。
  const stepBladeSafe = (b, slot, total) => {
    const px = b.x, py = b.y, wasExit = b.exit > 0;
    stepBlade(b, slot, total);
    const moved = Math.hypot(b.x - px, b.y - py);
    if (!wasExit && b.exit <= 0 && moved < 0.05) {
      b._stuck = (b._stuck || 0) + dt;
      if (b._stuck >= 0.35) {
        b._stuck = 0;
        b.tgt = null; b.last = null; b.exit = 0; b.hot = false; b.hitSet.length = 0;
        const oa = s.orbitAng + (Math.PI * 2 / Math.max(1, total)) * slot;
        b.x = squad.x + Math.cos(oa) * orbR;
        b.y = squad.y + Math.sin(oa) * orbR;
      }
    } else b._stuck = 0;
  };
  s.blades.forEach((b, i) => stepBladeSafe(b, i, totalBlades));
  s.tempBlades.forEach((b, i) => stepBladeSafe(b, cnt + i, totalBlades));
}

// 宠物系统：龙蛋悬浮在角色右上方，轻微晃动，发射子弹并点燃
function petPos() {
  return {
    x: squad.x + 45 + Math.sin(gameTime * 2.5) * 3,
    y: squad.y - 50 + Math.sin(gameTime * 3.5) * 5,
  };
}

function updatePet(dt) {
  if (!pet) return;
  if ((squad.paralyzeT || 0) > 0) return;   // V1.79 麻痹：暂停宠物攻击计时
  const def = PET_DEFS[pet.type];
  if (pet.flashT > 0) pet.flashT = Math.max(0, pet.flashT - dt);
  pet.shootCd -= dt;
  if (pet.shootCd <= 0) {
    const target = pickTarget(squad.x, squad.y, def.range * (pet.rangeMul || 1) * weatherWeaponRangeMul() * (playerFogActive() ? 0.8 : 1));
    if (target) {
      const p = petPos();
      // V1.75：雷电虫普攻改为「直接劈出一道闪电」（即时命中），不再发射飞行弹球
      if (pet.type === 'thunder') firePetLightning(p.x, p.y, target, def);
      else firePetBullet(p.x, p.y, target);
      pet.flashT = 0.14;               // 开火闪光
      pet.shootCd = def.shootInterval / pet.rateMul;
    }
  }
  updatePetSkills(dt);                 // 技能：由局外天赋树解锁，局内按 CD 自动放
}

function firePetBullet(x, y, target) {
  const def = PET_DEFS[pet.type];
  // 宠物喷吐为元素伤害：吃宠物乘区 + 元素乘区（元素乘区不再单独保底，与元素线同规则 ——
  // 元素加成能放大它，元素减益同样作用于它）+ **元素线独占增伤**（V1.32 需求 8：雷电虫的普攻
  // 也吃「雷电伤害 +30%」，与它的技能统一口径；弹跳段继承同一个 dmg，自然一起放大）
  const dmg = def.dmg * pet.dmgMul * stats.petDamage * stats.elementalDamage * petEleLineMul();
  // 点燃同样吃宠物乘区与「灼烧」加成（此前是固定值，完全不吃宠物伤害卡）
  const burnDps = (def.burnDps || 0) * (pet.burnMul || 1) * pet.dmgMul;
  const burnTime = (def.burnTime || 0) * (pet.burnTimeMul || 1);
  const cnt = 1 + (pet.extraShots || 0);
  const base = Math.atan2(target.y - y, target.x - x);
  const pSpeed = def.bulletSpeed * weatherBulletMul();   // V1.79 暴风雪弹速 -15%
  for (let i = 0; i < cnt; i++) {
    const a = base + (i - (cnt - 1) / 2) * 0.12;
    bullets.push({
      x, y, vx: Math.cos(a) * pSpeed, vy: Math.sin(a) * pSpeed,
      dmg, r: 4, aoe: 0, burnDps, burnTime, color: def.color,
      petShot: true, elem: def.elem, igniteSpread: !!pet.igniteSpread,
    });
  }
}

// V1.75：雷电虫普攻 —— 直接朝目标劈出一道闪电（即时命中 + 连锁弹跳），不再走飞行弹球
function firePetLightning(x, y, target, def) {
  const dmg = def.dmg * pet.dmgMul * stats.petDamage * stats.elementalDamage * petEleLineMul();
  const cnt = 1 + (pet.extraShots || 0);
  const list = (cnt > 1 ? pickTargetList(x, y, def.range * (pet.rangeMul || 1), cnt) : [target]);
  const targets = list.length ? list : [target];
  targets.forEach(t => {
    if (!t || t.dead) return;
    petFx.push({ kind: 'arc', x1: x, y1: y, x2: t.x, y2: t.y, life: 0.24, maxLife: 0.24, color: '#9de0ff', wide: true });
    hitEnemy(t, dmg, 0, 0, { elem: 'lightning' });
    petOnHit({ elem: 'lightning', burnDps: 0, burnTime: 0, igniteSpread: false }, t, dmg, true);
    spawnParticles(t.x, t.y, '#c7efff', 8);
  });
  if (typeof sfxThunder === 'function') sfxThunder();
}

// 宠物命中回馈：累积熟练度与技能能量、天赋回血/回盾、点燃扩散、元素特性（雷电弹跳 / 冰霜减速）
// charge = 是否给技能攒能量：**只有普攻命中才攒**（V1.35 修订）。技能自己打到的敌人不再回充，
//   否则喷火这类「持续多段 + 多目标」的技能会把自己瞬间充满，触发频率高到失去节奏。
function petOnHit(b, e, dmg, charge = true) {
  petRunExp += dmg * PET_DEV_CFG.expPerDmg;
  // V1.28 充能制：每命中一个敌人给技能攒能量（弹跳 / 多目标会攒得更快）；V1.29 起要先在局内选中技能
  if (charge && pet.skillPick) {
    pet.energy = Math.min(PET_DEV_CFG.chargeMax, (pet.energy || 0) + PET_DEV_CFG.chargePerHit);
  }
  if (pet.hitHeal > 0) healSquad(pet.hitHeal);
  if (e.dead && pet.killShield > 0 && squad.shieldMax > 0 && !((squad.petGuardCd || 0) > 0)) {
    squad.petGuardCd = PET_GUARD_CD;   // V1.62：内置冷却 PET_GUARD_CD（秒）
    if (!((squad.noShieldT || 0) > 0)) squad.shield = Math.min(squad.shieldMax, squad.shield + pet.killShield * ringHealMul());   // V1.70：背水一战触发后 6 秒不回盾；V1.81 蚀咒
  }
  if (b.igniteSpread && b.burnDps > 0) {
    for (const o of enemies) {
      if (o === e || o.dead) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) > 60) continue;
      applyBurn(o, b.burnDps * 0.5, b.burnTime);      // 扩散点燃强度减半
    }
  }
  if (b.elem) petBasicElement(b, e, dmg);
}

// ==================== 宠物技能（V1.27，局内） ====================
// 技能由局外天赋树解锁（PET_TREES），局内按 CD 自动释放；升级靠局内卡（见 buildUpgradePool）。
// 伤害与普攻同乘区（宠物 × 元素 × 技能倍率），量级压在「辅助输出」这一档，不抢武器的主输出。
// 特效与持续判定都存在 petFx 里：cone / vortex / lava / field / nova / bolt / meteor / storm / awe / arc

function petPowerOf(sk, st) {
  const mod = (pet.skillMods && pet.skillMods[sk.id]) || {};
  const lv = (st && st.lv) || 0;
  // V1.73：无范围技能（连锁闪电）在专精点上没有范围收益，改为每点额外伤害 +10% 作为补偿
  // V1.85：无持续时间技能（火球 / 豪火球 / 雷暴 / 连锁闪电）同样每点额外伤害 +10% 补偿；两项都没有则都吃
  // V1.91：补偿比例提到 +18%/点、强化卡 +40%/层（与 PET_DEV_CFG 同源）
  const comp = (petSkillHasArea(sk) ? 1 : 1 + PET_DEV_CFG.nonRangePerPoint * lv)
    * (petSkillHasDuration(sk) ? 1 : 1 + PET_DEV_CFG.nonDurationPerPoint * lv);
  return st.power * comp * (1 + 0.40 * (mod.power || 0));
}
function petCdOf(sk, st) {
  const mod = (pet.skillMods && pet.skillMods[sk.id]) || {};
  return sk.cd * st.cdMul * Math.pow(0.75, mod.cd || 0);   // V1.91：局内冷却卡 -20% → -25%（每层 ×0.75）
}
// 宠物 ≫ 元素线的协同（V1.32 · 需求 8）：宠物自带元素（`PET_DEFS[].elem`），所以它理应也吃得到
// 「该元素线自己的增伤」。元素伤害乘区（`stats.elementalDamage`）本来就在乘，这里补的是元素线**独占**的那部分：
//   · 闪电线独占「雷电伤害 +30%」（`summonMul` → `s.dmgMul`，同类相加且**无上限**）。
// 直接乘满会让「投电系 = 白赚一条武器线」（雷电虫满技能实测 8.22 → ×1.9 = 15.6，已等于一条武器线），
// 与「宠物 = 辅助」的定位冲突 —— 所以按 ELE_SHARE 折半、再用 ELE_SHARE_CAP 封顶。
// 冰冻线没有对应的独占增伤（宠物技能的减速本来就强过「霜冻附魔」），只有**时长**在 `chill` 里单独取 max。
const ELE_SHARE = 0.5;         // 宠物从元素线增伤里吃到的比例
const ELE_SHARE_CAP = 0.5;     // 上限：宠物从元素线最多拿到 +50%
// 当前出战宠物的元素（'fire' / 'lightning' / 'ice'，没带宠物则空串）。
// 元素的归属永远从 PET_DEFS 读，不要在技能对象上重复标一份。
function petElem() { return (pet && PET_DEFS[pet.type] && PET_DEFS[pet.type].elem) || ''; }
function petEleLineMul() {
  if (petElem() !== 'lightning') return 1;
  const s = getSummon('lightning');
  if (!s) return 1;
  return 1 + Math.min(ELE_SHARE_CAP, ELE_SHARE * ((s.dmgMul || 1) - 1));
}
function petSkillDmg(base, power) {
  return base * pet.dmgMul * stats.petDamage * stats.elementalDamage * power * petEleLineMul();
}
function petBurnDps(base) { return base * (pet.burnMul || 1) * pet.dmgMul; }   // 场景 / 装备的点燃增伤统一在 applyBurn 里乘一次
function petBurnTime(base) { return base * (pet.burnTimeMul || 1); }

// 技能命中：走 hitEnemy（吃易伤 / 护盾 / 各种乘区），再结算熟练度与天赋回馈
function petSkillHit(e, dmg, burnDps, burnTime, elem) {
  if (e.dead) return;
  const el = elem === undefined ? petElem() : elem;   // V1.75：宠物技能按自身元素走场景增伤 / 免疫
  hitEnemy(e, dmg, burnDps, burnTime, el ? { elem: el } : null);
  // 技能伤害不回充技能能量（V1.35 修订，见 petOnHit）
  petOnHit({ burnDps: burnDps || 0, burnTime: burnTime || 0, igniteSpread: pet.igniteSpread }, e, dmg, false);
}

// 标记易伤（龙威 / 绝对零度）：与剑印、嗜血共用同一个加算区，取更强的那个
function applyPetVuln(e, vuln, time) {
  if (!(vuln > 0) || !(time > 0)) return;
  if ((e.aweT || 0) > 0 && (e.aweVuln || 0) >= vuln) { e.aweT = Math.max(e.aweT, time); return; }
  e.aweVuln = vuln;
  e.aweT = time;
}
function petVulnOf(e) { return e.aweT > 0 ? (e.aweVuln || 0) : 0; }

function nearestEnemyExcept(x, y, maxDist, exclude) {
  // V1.73：所有「找下一个目标」的旧入口统一委托给 pickTargetExcept —— 宠物弹跳 / 连锁闪电 / 散弹分裂也听瞄准按键
  return pickTargetExcept(x, y, maxDist, exclude);
}

// 落雷视觉：一小段折线闪电
function petBoltFx(x, y, color) {
  petFx.push({ kind: 'bolt', x, y, life: 0.2, maxLife: 0.2, color, owner: idOfActive() });
  spawnParticles(x, y, color, 10);
  shake = Math.min(10, shake + 2);
}

// 普攻的元素特性（由 bullet.elem 触发）：雷电弹跳 / 冰霜减速
function petBasicElement(b, e, dmg) {
  if (!pet || e.dead) return;
  const def = PET_DEFS[pet.type];
  if (b.elem === 'lightning') {
    let from = e, mul = 1;
    const hit = new Set([e]);
    for (let i = 0; i < (def.chainMax || 0); i++) {
      mul *= def.chainFalloff || 0.6;
      const next = nearestEnemyExcept(from.x, from.y, 150, hit);
      if (!next) break;
      hit.add(next);
      petFx.push({ kind: 'arc', x1: from.x, y1: from.y, x2: next.x, y2: next.y, life: 0.15, maxLife: 0.15 });
      petSkillHit(next, dmg * mul, 0, 0);
      from = next;
    }
    if (def.stunChance > 0 && !e.dead && rngCombat() < def.stunChance) {
      tryApplyParalyze(e, (def.stunTime || 0.4) * (pet.stunMul || 1));   // 雷电麻痹：独立电击停顿表现，不再套冰冻冰壳
    }
  } else if (b.elem === 'ice') {
    tryApplyFrost(e, def.slowMul, (def.slowTime || 1.5) * (pet.slowTimeMul || 1));
    if (def.freezeChance > 0 && rngCombat() < def.freezeChance) {
      tryApplyFreeze(e, (def.freezeTime || 0.8) * (pet.freezeTimeMul || 1));
    }
  }
}

// 每帧推进技能冷却；能量攒满且该技能不在 CD 时释放。
// V1.28 充能制：技能的节奏跟着「宠物打了多少下」走，而不是到点自动放。
// V1.29 三选一：本局释放哪个技能由**局内选中的技能卡**决定（`pet.skillPick`），没选就不放。
function updatePetSkills(dt) {
  if (!pet || !pet.skillPick) return;
  const st = pet.skills && pet.skills[pet.skillPick];
  if (!st) return;
  if (st.cd > 0) st.cd = Math.max(0, st.cd - dt);
  if ((pet.energy || 0) < PET_DEV_CFG.chargeMax || st.cd > 0) return;
  const sk = (PET_SKILLS[pet.type] || []).find(s => s.id === pet.skillPick);
  if (!sk) return;
  if (!castPetSkill(sk, st)) return;
  st.cd = petCdOf(sk, st);
  pet.energy = 0;                                        // 放完清零，重新攒
}

function castPetSkill(sk, st) {
  const p = petPos();
  const power = petPowerOf(sk, st);
  const rMul = petSkillAreaMul(sk, st);   // V1.73：局外专精每点范围 +10%；V1.85：局内强化卡也 +25% 范围
  const dMul = petSkillDurationMul(sk, st);   // V1.85：带持续时间的技能每点持续 +10%（局外专精）；局内强化卡同样 +25%
  const reach = (sk.range || 320) * (pet.rangeMul || 1) * rMul;
  const self = { x: squad.x, y: squad.y };
  // 宠物技能的落点也跟随目标优先级（和普攻一致），否则切了档位只有普攻听话
  const target = pickTarget(squad.x, squad.y, reach);

  if (sk.id === 'breath') {                                  // 龙蛋：喷火（V1.34 改为持续型扇形）
    if (!target) return false;
    const a = Math.atan2(target.y - p.y, target.x - p.x);
    // V1.35 修订：**喷火是宠物喷的**，所以扇形跟着宠物走（onPet），不再跟玩家（follow 会把原点拉回玩家中心）。
    petFx.push({
      kind: 'cone', x: p.x, y: p.y, a, r: reach, arc: sk.arc,
      life: sk.dur * dMul, maxLife: sk.dur * dMul, tick: 0, tickEvery: sk.tick || 0.3,
      dmg: petSkillDmg(sk.dmg, power), burnDps: petBurnDps(sk.burnDps), burnTime: petBurnTime(1.6),
      onPet: true, aim: true, color: '#ff9d3b',
    });
    spawnParticles(p.x + Math.cos(a) * 16, p.y + Math.sin(a) * 16, '#ffb347', 16);
    sfxFireball();
    return true;
  }

  if (sk.id === 'cyclone') {                                 // 龙蛋：火龙卷（聚怪 + 持续点燃）
    if (!target) return false;
    petSkillHit(target, petSkillDmg(sk.dmg, power), petBurnDps(sk.burnDps), petBurnTime(2));
    petFx.push({
      kind: 'vortex', x: target.x, y: target.y, r: sk.r * rMul, life: sk.dur * dMul, maxLife: sk.dur * dMul,
      tick: 0, tickEvery: 0.4, dmg: petSkillDmg(sk.dmg * 0.18, power),
      burnDps: petBurnDps(sk.burnDps * 0.5), burnTime: petBurnTime(1.2), pull: sk.pull, color: '#ff8a5c',
    });
    spawnBlast(target.x, target.y, sk.r * 0.7 * rMul);
    sfxExplode();
    return true;
  }

  if (sk.id === 'awe') {                                     // 龙蛋大招：龙威（标记易伤）
    petFx.push({ kind: 'awe', x: self.x, y: self.y, r: sk.r * rMul, life: sk.dur * dMul, maxLife: sk.dur * dMul, tick: 0, tickEvery: sk.tick, vuln: sk.vuln, pulse: 1, follow: true, color: '#ffd54f' });
    spawnBlast(self.x, self.y, sk.r * 0.55 * rMul);
    spawnParticles(self.x, self.y, '#ffd54f', 26);
    spawnFloatText(self.x, self.y - 44, '龙威', '#ffd54f');
    sfxExplode();
    return true;
  }

  if (sk.id === 'fireball') {                                // 火焰精灵：火球（落点爆炸）
    if (!target) return false;
    const dmg = petSkillDmg(sk.dmg, power);
    const a = Math.atan2(target.y - p.y, target.x - p.x);
    bullets.push({
      x: p.x, y: p.y, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, r: 7, sx: p.x, sy: p.y,
      dmg, aoe: sk.aoe * rMul, burnDps: petBurnDps(sk.burnDps), burnTime: petBurnTime(2),
      color: '#ff9d3b', pierce: 0, split: 0, hit: null, fireball: true, elem: 'fire', petShot: true, skillShot: true,
    });
    sfxFireball();
    return true;
  }

  if (sk.id === 'lava') {                                    // 火焰精灵：熔岩（6 秒持续）
    if (!target) return false;
    petFx.push({
      kind: 'lava', x: target.x, y: target.y, r: sk.r * rMul, life: sk.dur * dMul, maxLife: sk.dur * dMul,
      tick: 0, tickEvery: sk.tick, dmg: petSkillDmg(sk.dmg, power),
      burnDps: petBurnDps(sk.burnDps), burnTime: petBurnTime(1.5), color: '#ff7a2f',
    });
    spawnParticles(target.x, target.y, '#ff9d3b', 14);
    sfxFireball();
    return true;
  }

  if (sk.id === 'meteor') {                                  // 火焰精灵大招：豪火球（延迟砸落）
    if (!target) return false;
    petFx.push({
      kind: 'meteor', x: target.x, y: target.y, r: sk.r * rMul, life: 0.55, maxLife: 0.55,
      dmg: petSkillDmg(sk.dmg, power), burnDps: petBurnDps(sk.burnDps), burnTime: petBurnTime(2.5), color: '#ff7a2f',
    });
    return true;
  }

  if (sk.id === 'chain') {                                   // 雷电虫：连锁闪电（弹跳 + 概率麻痹）
    if (!target) return false;
    const dmg = petSkillDmg(sk.dmg, power);
    let from = target, mul = 1;
    const seen = new Set();
    for (let i = 0; i < (sk.jumps || 3) && from; i++) {
      seen.add(from);
      petSkillHit(from, dmg * mul, 0, 0);
      if (!from.dead && rngCombat() < (sk.stunChance || 0)) {
        tryApplyParalyze(from, (sk.stunTime || 0.5) * (pet.stunMul || 1));
      }
      const nxt = nearestEnemyExcept(from.x, from.y, 200, seen);
      if (nxt) {
        // V1.85：连锁闪电的弹跳电弧加粗 + 命中冒电火花，表现更清楚
        petFx.push({ kind: 'arc', x1: from.x, y1: from.y, x2: nxt.x, y2: nxt.y, life: 0.2, maxLife: 0.2, color: '#9de0ff', wide: true });
        spawnParticles(from.x, from.y, '#c7efff', 5);
      }
      from = nxt;
      mul *= (sk.jumpFalloff || 0.7);
    }
    petBoltFx(target.x, target.y, '#9de0ff');
    sfxThunder();
    return true;
  }

  if (sk.id === 'field') {                                   // 雷电虫：雷电场（跟随小队可见中心，V1.85 与镰刀同锚点）
    const an = scytheAnchor();
    petFx.push({
      kind: 'field', x: an.x, y: an.y, r: sk.r * rMul, life: sk.dur * dMul, maxLife: sk.dur * dMul,
      tick: 0, tickEvery: sk.tick, dmg: petSkillDmg(sk.dmg, power),
      slowMul: sk.slowMul, slowTime: sk.slowTime,
      stunChance: sk.stunChance, stunTime: sk.stunTime,
      follow: true, color: '#9de0ff',
    });
    sfxThunder();
    return true;
  }

  if (sk.id === 'storm') {                                   // 雷电虫大招：雷暴（多道落雷）
    // V1.86：雷暴的索敌范围按落雷散布 span 推导（不再写死 620）
    if (!pickTarget(squad.x, squad.y, Math.max(420, sk.span * rMul + 120))) return false;
    petFx.push({
      kind: 'storm', x: self.x, y: self.y, span: sk.span * rMul, r: sk.r * rMul, life: 1.5, maxLife: 1.5,
      next: 0, every: 0.13, left: sk.strikes, dmg: petSkillDmg(sk.dmg, power),
      stunChance: sk.stunChance, stunTime: sk.stunTime, color: '#9de0ff',
    });
    sfxThunder();
    return true;
  }

  if (sk.id === 'nova') {                                    // 冰冻精灵：冰霜新星（周圈冻结）
    const dmg = petSkillDmg(sk.dmg, power);
    const nr = sk.r * rMul;
    let any = false;
    for (const e of enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - self.x, e.y - self.y) > nr + e.r) continue;
      any = true;
      petSkillHit(e, dmg, 0, 0);
      if (!e.dead) tryApplyFreeze(e, sk.freezeTime * (pet.freezeTimeMul || 1) * dMul);
    }
    if (!any) return false;
    petFx.push({ kind: 'nova', x: self.x, y: self.y, r: nr, life: 0.45, maxLife: 0.45, color: '#8fe3ff' });
    spawnParticles(self.x, self.y, '#dff6ff', 20);
    sfxIce();
    return true;
  }

  if (sk.id === 'chill') {                                   // 冰冻精灵：冰霜领域（敌人脚下的寒冰地带）
    if (!target) return false;
    // 需求 8：冰霜领域也吃「霜冻附魔」。减速**强度**取大不叠乘（领域本来就更强 0.45 vs 附魔 0.6，
    // 实际是 no-op），真正受益的是**时长** —— 附魔 2s 比领域的 1.0s 长，所以取 max。
    // 刻意**不套**附魔的概率门（10~50%）：领域的减速本来必中，套上概率门反而是负体验。
    const frostEnch = cardLv('enchant-frost') > 0;
    petFx.push({
      kind: 'field', x: target.x, y: target.y, r: sk.r * rMul, life: sk.dur * dMul, maxLife: sk.dur * dMul,
      tick: 0, tickEvery: sk.tick, dmg: petSkillDmg(sk.dmg, power),
      slowMul: frostEnch ? Math.min(sk.slowMul, FROST_MUL) : sk.slowMul,
      slowTime: frostEnch ? Math.max(sk.slowTime, FROST_TIME) : sk.slowTime,
      freezeChance: sk.freezeChance, freezeTime: sk.freezeTime,
      color: '#8fe3ff',
    });
    spawnParticles(target.x, target.y, '#dff6ff', 14);
    sfxIce();
    return true;
  }

  if (sk.id === 'zero') {                                    // 冰冻精灵大招：绝对零度
    const dmg = petSkillDmg(sk.dmg, power);
    const zr = sk.r * rMul;
    let any = false;
    for (const e of enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - self.x, e.y - self.y) > zr + e.r) continue;
      any = true;
      petSkillHit(e, dmg, 0, 0);
      if (e.dead) continue;
      tryApplyFreeze(e, sk.freezeTime * (pet.freezeTimeMul || 1) * dMul);
      applyPetVuln(e, sk.vuln, sk.dur * dMul);
    }
    if (!any) return false;
    petFx.push({ kind: 'nova', x: self.x, y: self.y, r: zr, life: 0.7, maxLife: 0.7, color: '#bfe8ff' });
    spawnParticles(self.x, self.y, '#dff6ff', 30);
    spawnFloatText(self.x, self.y - 44, '绝对零度', '#8fe3ff');
    sfxIce();
    return true;
  }

  return false;
}

// 持续型技能的周期结算（火龙卷 / 熔岩 / 雷电场 / 冰霜领域）
function petFxTick(f) {
  for (const e of enemies) {
    if (e.dead) continue;
    if (Math.hypot(e.x - f.x, e.y - f.y) > f.r + e.r) continue;
    if (f.arc) {                                            // 扇形（喷火）：只结算锥形范围内的敌人
      let df = Math.atan2(e.y - f.y, e.x - f.x) - f.a;
      while (df > Math.PI) df -= Math.PI * 2;
      while (df < -Math.PI) df += Math.PI * 2;
      if (Math.abs(df) > f.arc / 2) continue;
    }
    if (f.dmg) petSkillHit(e, f.dmg, f.burnDps, f.burnTime);
    if (f.slowMul && !e.dead) tryApplyFrost(e, f.slowMul, (f.slowTime || 0.8) * (pet.slowTimeMul || 1));
    if (f.stunChance && !e.dead && rngCombat() < f.stunChance) {
      tryApplyParalyze(e, (f.stunTime || 0.4) * (pet.stunMul || 1));       // 雷电场：概率麻痹
    }
    if (f.freezeChance && !e.dead && rngCombat() < f.freezeChance) {
      tryApplyFreeze(e, (f.freezeTime || 1) * (pet.freezeTimeMul || 1));  // 冰霜领域：概率冻结
    }
  }
}

function updatePetFx(dt) {
  if (!petFx.length) return;
  for (let i = petFx.length - 1; i >= 0; i--) {
    const f = petFx[i];
    // V1.37：特效条目带着主人 id（见 updatePlayerCompanions 的打戳）。这里要读 pet / squad / stats
    // 来结算持续伤害与减速，必须切回主人的上下文 —— 单人局 f.owner 恒为本机，直接执行。
    withCtx(players[f.owner], () => petFxStep(f, i, dt));
  }
}

// 单个宠物特效条目的一帧（原 updatePetFx 的循环体）
function petFxStep(f, i, dt) {
    f.life -= dt;
    if (f.onPet) { const pp = petPos(); f.x = pp.x; f.y = pp.y; }   // 宠物技能（喷火）：原点跟着宠物
    else if (f.follow) {
      // V1.85：雷电场改为跟随「可见角色编队中心」（与镰刀同锚点），不再跟滞后的 squad 坐标脱节
      if (f.kind === 'field') { const an = scytheAnchor(); f.x = an.x; f.y = an.y; }
      else { f.x = squad.x; f.y = squad.y; }
    }
    if (f.aim) {                                             // V1.66：喷火扇形每帧平滑转向当前目标（限制角速度，不再瞬转）
      const t = pickTarget(f.x, f.y, f.r);
      if (t) {
        const want = Math.atan2(t.y - f.y, t.x - f.x);
        let d = want - f.a;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const maxTurn = PET_BREATH_TURN * dt;
        f.a += Math.max(-maxTurn, Math.min(maxTurn, d));
      }
    }
    if (f.kind === 'awe') {                                  // 龙威：持续标记范围内的敌人（易伤 1.5 倍）
      for (const e of enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - f.x, e.y - f.y) < f.r + e.r) applyPetVuln(e, f.vuln, 0.35);
      }
    }
    if (f.kind === 'vortex' && f.pull > 0) {                 // 火龙卷：把敌人吸向中心（首领 / 站桩不吃）
      for (const e of enemies) {
        if (e.dead || e.type === 'boss' || e.devStatic) continue;
        const dx = f.x - e.x, dy = f.y - e.y, d = Math.hypot(dx, dy);
        if (d > f.r || d < 1) continue;
        const step = Math.min(f.pull * dt, d);
        e.x += (dx / d) * step;
        e.y += (dy / d) * step;
      }
    }
    if (f.kind === 'storm') {                                // 雷暴：按间隔连续落雷
      f.next -= dt;
      while (f.next <= 0 && f.left > 0) {
        f.next += f.every;
        f.left--;
        // V1.75：雷暴落点也跟随瞄准档位（优先劈优先目标）；范围内无目标则随机落点
        const pick = pickTargetExcept(f.x, f.y, f.span, null);
        const tx = pick ? pick.x : f.x + (rngCombat() - 0.5) * f.span;
        const ty = pick ? pick.y : f.y + (rngCombat() - 0.5) * f.span;
        petBoltFx(tx, ty, f.color);
        for (const e of enemies) {
          if (e.dead) continue;
          if (Math.hypot(e.x - tx, e.y - ty) > f.r + e.r) continue;
          petSkillHit(e, f.dmg, 0, 0);
          if (!e.dead && rngCombat() < (f.stunChance || 0.4)) {
            tryApplyParalyze(e, (f.stunTime || 0.45) * (pet.stunMul || 1));
          }
        }
      }
    }
    if (f.tickEvery) {
      f.tick -= dt;
      if (f.tick <= 0) {
        f.tick = f.tickEvery;
        petFxTick(f);
        if (f.kind === 'awe') f.pulse = 1;
      }
    }
    if (f.life <= 0) {
      if (f.kind === 'meteor') {                             // 豪火球砸地：大范围一次性爆炸
        explodeAt(f.x, f.y, f.r, f.dmg, f.burnDps, f.burnTime);
        shake = Math.min(10, shake + 5);
        sfxExplode();
      }
      petFx.splice(i, 1);
    }
}

// 技能特效绘制（在敌人之下、地面上，所以画在 drawPet 之后、drawEnemies 之前）
// 宠物技能特效分两层绘制（V1.31 修复：此前 drawPetFx() 从未被 render() 调用，
//   导致熔岩 / 领域 / 新星 / 喷火 / 陨石等**所有**宠物技能特效都不可见）：
//   · ground 层（熔岩池 / 领域 / 漩涡 / 龙威 / 新星 / 雷暴范围）画在敌人与角色**下方**，像铺在地上；
//   · air 层（喷火 / 闪电 / 落雷 / 陨石 / 冰爆）画在所有单位**上方**，保证可读性。
const PET_FX_GROUND = new Set(['lava', 'field', 'vortex', 'awe', 'nova', 'storm']);
// V1.66 喷火重绘：像火焰喷射器一样的持续射流（参考兰博喷火器的层次与流动感）
//   外层柔光射流 → 三层顺流火舌（外焰橙红 / 中焰橙黄 / 内焰白热）→ 嘴部白热喷口 → 前飞火星。
//   全部用 gameTime 的确定性相位驱动：渲染层只读 f，不改判定、不消耗随机流。
const BREATH_TONGUE_LAYERS = [
  { n: 9, spd: 1.25, len: 0.36, w: 0.105, a: 0.22, col: '#ff5a1a', lat: 0.95 },
  { n: 8, spd: 1.75, len: 0.28, w: 0.070, a: 0.30, col: '#ffa431', lat: 0.72 },
  { n: 6, spd: 2.30, len: 0.20, w: 0.040, a: 0.42, col: '#fff2c2', lat: 0.42 },
];
function drawFireBreath(f, k) {
  const age = f.maxLife - f.life;
  const fade = Math.min(1, k / 0.25) * Math.min(1, Math.max(0, age) / 0.1);   // 起手淡入 + 收尾淡出
  if (fade <= 0) return;
  const t = gameTime;
  const R = f.r;
  const spread = Math.tan(Math.max(0.2, (f.arc || 0.62) * 0.5));
  const mx = f.x + Math.cos(f.a) * 13, my = f.y + Math.sin(f.a) * 13;           // 喷口 = 宠物嘴边
  const seed = f.x * 0.037 + f.y * 0.019;
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(f.a);
  ctx.globalCompositeOperation = 'lighter';

  // ① 外层柔光射流：不规则摆动边缘的锥形轮廓（弧度与判定扇形一致）
  const body = cachedGradient(ctx, `breathBody|${Math.round(R)}`, c => {
    const g = c.createRadialGradient(0, 0, 4, 0, 0, R);
    g.addColorStop(0, 'rgba(255,132,38,0.30)');
    g.addColorStop(0.42, 'rgba(255,88,22,0.15)');
    g.addColorStop(1, 'rgba(255,54,8,0)');
    return g;
  });
  const N = 10;
  ctx.globalAlpha = fade * 0.8;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let i = 1; i <= N; i++) {
    const tt = i / N;
    const w = R * spread * tt * (1 + 0.15 * Math.sin(t * 9 + tt * 4.6 + seed));
    ctx.lineTo(R * tt * (0.96 + 0.03 * Math.sin(t * 13 + tt * 3.1)), -w);
  }
  ctx.lineTo(R * (0.97 + 0.04 * Math.sin(t * 17 + seed)), 0);
  for (let i = N; i >= 1; i--) {
    const tt = i / N;
    const w = R * spread * tt * (1 + 0.15 * Math.sin(t * 11 + tt * 5.2 + seed + 2.3));
    ctx.lineTo(R * tt * (0.96 + 0.03 * Math.sin(t * 13 + tt * 3.1)), w);
  }
  ctx.closePath();
  ctx.fill();

  // ② 顺流火舌：一簇簇火团沿射流方向往外冲（外层偏红、内层偏白；越往外越淡）
  for (let li = 0; li < BREATH_TONGUE_LAYERS.length; li++) {
    const L = BREATH_TONGUE_LAYERS[li];
    ctx.fillStyle = L.col;
    for (let i = 0; i < L.n; i++) {
      let ph = (t * L.spd + (i + li * 0.37) / L.n + seed) % 1;
      if (ph < 0) ph += 1;
      const x = R * (0.05 + 0.78 * ph);
      const lat = ((i * 0.618 + li * 0.23) % 1) * 2 - 1;
      const y = R * spread * ph * (lat * L.lat + 0.10 * Math.sin(t * 8 + i * 1.9 + li * 1.3 + seed));
      const len = R * L.len * (0.65 + 0.35 * ph) * (0.75 + 0.35 * Math.sin(t * 10 + i * 2.3 + li));
      const w = R * L.w * (0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, ph * 1.05)));
      ctx.globalAlpha = fade * L.a * Math.max(0, 1 - ph * 0.72);
      ctx.beginPath();
      ctx.moveTo(x - len, y);
      ctx.quadraticCurveTo(x - len * 0.35, y - w, x + len * 0.12, y - w * 0.6);
      ctx.quadraticCurveTo(x + len * 0.34, y - w * 0.24, x + len * 0.34, y);
      ctx.quadraticCurveTo(x + len * 0.34, y + w * 0.24, x + len * 0.12, y + w * 0.6);
      ctx.quadraticCurveTo(x - len * 0.35, y + w, x - len, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // ③ 嘴部白热核心：短促亮锥 + 喷口光球
  const core = cachedGradient(ctx, `breathCore|${Math.round(R)}`, c => {
    const g = c.createRadialGradient(0, 0, 2, 0, 0, R * 0.44);
    g.addColorStop(0, 'rgba(255,255,246,0.80)');
    g.addColorStop(0.32, 'rgba(255,232,150,0.40)');
    g.addColorStop(1, 'rgba(255,150,40,0)');
    return g;
  });
  ctx.globalAlpha = fade;
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.ellipse(R * 0.16, 0, R * 0.28, R * 0.06 * (0.85 + 0.2 * Math.sin(t * 26)), 0, 0, Math.PI * 2);
  ctx.fill();
  const nozzle = cachedGradient(ctx, 'breathNozzle', c => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 18);
    g.addColorStop(0, 'rgba(255,255,244,0.78)');
    g.addColorStop(0.45, 'rgba(255,206,110,0.36)');
    g.addColorStop(1, 'rgba(255,140,40,0)');
    return g;
  });
  ctx.fillStyle = nozzle;
  ctx.beginPath();
  ctx.arc(0, 0, 18 * (0.92 + 0.12 * Math.sin(t * 30)), 0, Math.PI * 2);
  ctx.fill();

  // ④ 前飞火星：顺着射流飞出的亮点
  for (let i = 0; i < 10; i++) {
    let ph = (t * (1.9 + (i % 3) * 0.35) + i * 0.173 + seed) % 1;
    if (ph < 0) ph += 1;
    const lat = ((i * 0.73) % 1) * 2 - 1;
    const x = R * (0.12 + 0.92 * ph);
    const y = R * spread * ph * lat * 0.78 + Math.sin(t * 9 + i * 2.7) * R * 0.025;
    ctx.globalAlpha = fade * (1 - ph) * 0.72;
    ctx.fillStyle = i % 3 === 0 ? '#fff6d6' : '#ffb24c';
    ctx.beginPath();
    ctx.arc(x, y, 1.3 + (1 - ph) * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
function drawPetFx(layer) {
  const air = layer !== 'ground';
  for (const f of petFx) {
    if (air && f.pulse > 0) f.pulse = Math.max(0, f.pulse - 0.05);   // 每帧只衰减一次（放在 air 通道）
    if (air === PET_FX_GROUND.has(f.kind)) continue;
    const k = Math.max(0, f.life / f.maxLife);
    const fa = f.maxLife ? Math.min(1, f.life / f.maxLife) : 1;
    ctx.save();
    if (f.kind === 'cone') {
      drawFireBreath(f, k);
    } else if (f.kind === 'vortex') {
      ctx.globalAlpha = 0.75 * fa;
      ctx.translate(f.x, f.y);
      ctx.rotate(gameTime * 5);
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i % 2 ? 'rgba(255,178,66,0.85)' : 'rgba(255,110,40,0.8)';
        ctx.lineWidth = 4 - i;
        ctx.beginPath();
        for (let s = 0; s <= 18; s++) {
          const t = s / 18;
          const rr = f.r * (0.25 + 0.75 * t);
          const a = t * 4.2 + i * 2.1;
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
          s ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 0.35 * fa;
      ctx.fillStyle = 'rgba(255,140,40,0.5)';
      ctx.beginPath(); ctx.arc(0, 0, f.r * 0.9, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === 'lava') {
      // 熔岩池：焦黑地壳 + 熔融岩浆 + 流动裂纹 + 冒泡（快结束时收干）
      const swell = 0.86 + 0.14 * Math.min(1, (1 - k) * 6);
      const rr = f.r * swell;
      ctx.globalAlpha = Math.min(1, fa * 1.7);
      ctx.fillStyle = 'rgba(46,20,10,0.6)';
      ctx.beginPath(); ctx.arc(f.x, f.y, rr * 1.07, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, rr);
      g.addColorStop(0, 'rgba(255,246,206,0.98)');
      g.addColorStop(0.35, 'rgba(255,168,52,0.94)');
      g.addColorStop(0.7, 'rgba(226,86,20,0.82)');
      g.addColorStop(1, 'rgba(110,30,8,0.4)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,234,156,0.5)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {                 // 流动裂纹
        const a0 = i * 2.1 + Math.sin(gameTime * 0.7 + i) * 0.3;
        ctx.beginPath();
        ctx.moveTo(f.x + Math.cos(a0) * rr * 0.22, f.y + Math.sin(a0) * rr * 0.22);
        for (let s = 1; s <= 4; s++) {
          const a = a0 + Math.sin(gameTime * 1.3 + i + s) * 0.3;
          const d = rr * (0.22 + 0.62 * s / 4);
          ctx.lineTo(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d);
        }
        ctx.stroke();
      }
      for (let i = 0; i < 7; i++) {                 // 冒泡
        const ph = (gameTime * 0.55 + i * 0.37) % 1;
        const a = i * 1.9 + gameTime * 0.4;
        const d = rr * (0.12 + 0.72 * ((i * 0.37 + 0.13) % 1));
        ctx.globalAlpha = Math.min(1, fa * (1 - ph) * 2.2);
        ctx.fillStyle = 'rgba(255,240,178,0.95)';
        ctx.beginPath();
        ctx.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, (1 - ph) * rr * 0.13 + 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (f.kind === 'field') {
      // V1.85 电场重绘：地面径向柔光 + 旋转感应环 + 雷电场专属锯齿电弧 / 冰霜领域专属冰晶
      const fc = f.color || '#9de0ff';
      const isThunder = !!f.stunChance;
      const t = gameTime;
      ctx.save();
      const g = ctx.createRadialGradient(f.x, f.y, f.r * 0.12, f.x, f.y, f.r);
      g.addColorStop(0, isThunder ? 'rgba(140,220,255,0.16)' : 'rgba(180,240,255,0.18)');
      g.addColorStop(0.7, isThunder ? 'rgba(100,180,255,0.08)' : 'rgba(130,220,255,0.09)');
      g.addColorStop(1, 'rgba(60,120,200,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, fa * 1.6);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      // 旋转虚线感应环（双层，避免被看成单个护盾圈）
      ctx.globalAlpha = 0.5 * fa;
      ctx.strokeStyle = fc; ctx.lineWidth = 1.8;
      ctx.setLineDash([9, 7]);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.94, t * (isThunder ? 1.4 : 0.7), t * (isThunder ? 1.4 : 0.7) + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([3, 6]);
      ctx.globalAlpha = 0.36 * fa;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.62, -t * 0.9, -t * 0.9 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (isThunder) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          const a = t * 1.7 + k * (Math.PI * 2 / 6);
          ctx.strokeStyle = `rgba(200,240,255,${(0.34 + 0.3 * Math.abs(Math.sin(t * 5 + k))).toFixed(3)})`;
          ctx.lineWidth = k % 2 ? 1.5 : 2.2;
          ctx.beginPath();
          ctx.moveTo(f.x + Math.cos(a) * f.r * 0.28, f.y + Math.sin(a) * f.r * 0.28);
          for (let s = 1; s <= 3; s++) {
            const rr = f.r * (0.28 + 0.58 * s / 3);
            const jitter = (s === 3 ? 0.18 : 0.12) * Math.sin(t * 11 + k * 2.3 + s);
            ctx.lineTo(f.x + Math.cos(a + jitter) * rr, f.y + Math.sin(a + jitter) * rr);
          }
          ctx.stroke();
          ctx.fillStyle = `rgba(225,248,255,${(0.55 * fa).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * f.r * 0.86, f.y + Math.sin(a) * f.r * 0.86, 1.8 + Math.abs(Math.sin(t * 9 + k)), 0, Math.PI * 2); ctx.fill();
        }
        const pulse = 0.5 + 0.5 * Math.sin(t * 6);
        ctx.strokeStyle = `rgba(170,230,255,${(0.25 + pulse * 0.2).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.2 + 0.08 * pulse), 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.globalAlpha = 0.52 * fa;
        for (let k = 0; k < 8; k++) {
          const a = -t * 0.45 + k * (Math.PI * 2 / 8);
          const rr = f.r * (0.5 + 0.3 * Math.abs(Math.sin(t * 1.6 + k * 1.3)));
          const cx = f.x + Math.cos(a) * rr, cy = f.y + Math.sin(a) * rr;
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(a + t);
          ctx.fillStyle = 'rgba(225,248,255,0.8)';
          ctx.beginPath(); ctx.moveTo(0, -4.2); ctx.lineTo(2.3, 0); ctx.lineTo(0, 4.2); ctx.lineTo(-2.3, 0); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    } else if (f.kind === 'storm') {
      // 雷暴区域（V1.85 重绘）：雷云柔光 + 旋转虚线环 + 8 个闪电刻度；落雷本身走 bolt 特效
      const t = gameTime;
      const g = ctx.createRadialGradient(f.x, f.y, f.span * 0.15, f.x, f.y, f.span);
      g.addColorStop(0, 'rgba(120,200,255,0.14)');
      g.addColorStop(0.7, 'rgba(90,150,255,0.07)');
      g.addColorStop(1, 'rgba(70,110,220,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.span, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(157,224,255,${(0.4 + 0.15 * Math.sin(t * 7)).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 9]);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.span * 0.96, t * 1.4, t * 1.4 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(210,242,255,0.55)'; ctx.lineWidth = 1.6;
      for (let k = 0; k < 8; k++) {
        const a = t * 0.8 + k * Math.PI / 4;
        const bx = f.x + Math.cos(a) * f.span * 0.88, by = f.y + Math.sin(a) * f.span * 0.88;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - Math.cos(a + 0.2) * 7, by - Math.sin(a + 0.2) * 7);
        ctx.lineTo(bx - Math.cos(a) * 13, by - Math.sin(a) * 13);
        ctx.stroke();
      }
    } else if (f.kind === 'nova') {
      const grow = 1 - k;
      ctx.globalAlpha = 0.85 * fa;
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 4 * k + 1;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.25 + 0.75 * grow), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.28 * fa;
      ctx.fillStyle = f.color;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * grow, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === 'bolt') {
      // V1.75：落雷表现强化 —— 外发光 + 主体 + 白色亮芯 + 落点冲击光
      const segs = 7, top = f.y - 240;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const jitter = i === 0 || i === segs ? 0 : (rngFx() - 0.5) * 24;
        pts.push([f.x + jitter, top + (f.y - top) * t]);
      }
      const trace = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke(); };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#6fb8ff';
      ctx.globalAlpha = 0.42 * fa; ctx.lineWidth = 11 * k + 4; trace();
      ctx.strokeStyle = f.color || '#9de0ff';
      ctx.globalAlpha = fa; ctx.lineWidth = 4.5 * k + 1.5; trace();
      ctx.strokeStyle = '#f2fdff';
      ctx.globalAlpha = 0.9 * fa; ctx.lineWidth = 1.8 * k + 0.6; trace();
      ctx.globalAlpha = 0.8 * fa;
      ctx.fillStyle = '#dff7ff';
      ctx.beginPath(); ctx.arc(f.x, f.y, 6 + 10 * k, 0, Math.PI * 2); ctx.fill();
      // V1.85：落点冲击光晕 + 贴地扩散环（雷暴 / 连锁闪电落点更醒目）
      const rg = ctx.createRadialGradient(f.x, f.y, 1, f.x, f.y, 26 + 18 * k);
      rg.addColorStop(0, 'rgba(235,250,255,0.85)');
      rg.addColorStop(0.4, 'rgba(120,200,255,0.4)');
      rg.addColorStop(1, 'rgba(80,140,255,0)');
      ctx.globalAlpha = 0.55 * fa;
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(f.x, f.y, 26 + 18 * k, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.5 * fa;
      ctx.strokeStyle = 'rgba(190,235,255,0.8)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(f.x, f.y, 10 + 26 * (1 - k), 4 + 10 * (1 - k), 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    } else if (f.kind === 'arc') {
      // V1.75：电弧表现强化（外发光 + 主体 + 白色亮芯；wide = 雷电虫普攻直击）
      const wide = !!f.wide;
      const col = f.color || '#9de0ff';
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const segs = wide ? 5 : 3;
      const pts = [[f.x1, f.y1]];
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const off = (rngFx() - 0.5) * (wide ? 34 : 20) * Math.sin(Math.PI * t);
        pts.push([f.x1 + dx * t + nx * off, f.y1 + dy * t + ny * off]);
      }
      pts.push([f.x2, f.y2]);
      const trace = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke(); };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = col;
      ctx.globalAlpha = (wide ? 0.5 : 0.34) * fa; ctx.lineWidth = wide ? 13 : 8; trace();
      ctx.globalAlpha = fa; ctx.lineWidth = wide ? 5 : 3; trace();
      ctx.strokeStyle = '#f4fdff';
      ctx.globalAlpha = 0.92 * fa; ctx.lineWidth = wide ? 2.2 : 1.4; trace();
      if (wide) {
        ctx.fillStyle = '#eafcff';
        ctx.globalAlpha = 0.85 * fa;
        ctx.beginPath(); ctx.arc(f.x2, f.y2, 5 + 5 * k, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.6 * fa;
        ctx.beginPath(); ctx.arc(f.x1, f.y1, 4 + 3 * k, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (f.kind === 'meteor') {
      const t = 1 - k;
      const fy = f.y - 300 * k;
      ctx.globalAlpha = 0.9;
      const g = ctx.createRadialGradient(f.x, fy, 2, f.x, fy, 34);
      g.addColorStop(0, 'rgba(255,255,230,1)');
      g.addColorStop(0.4, 'rgba(255,160,50,0.9)');
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, fy, 34, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = 'rgba(255,140,40,0.5)';
      ctx.beginPath(); ctx.ellipse(f.x, fy + 40, 14, 34, 0, 0, Math.PI * 2); ctx.fill();
      if (t > 0.2) {                                        // 地面落点预警圈
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = 'rgba(255,140,60,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (f.kind === 'awe') {
      const pulse = f.pulse || 0;
      ctx.globalAlpha = (0.28 + 0.4 * pulse) * fa;
      ctx.strokeStyle = 'rgba(255,213,79,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.75 + 0.25 * pulse), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.12 * fa;
      ctx.fillStyle = 'rgba(255,213,79,0.6)';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function updateBullets(dt) {
  for (const b of bullets) {
    // V1.37：命中结算要算在**子弹主人**的账上（易伤 / 吸血 / 命中触发的火球都读全局 build），
    // 所以按 owner 切上下文。同一主人的子弹（单人局即全部）直接走原路径，不额外开销。
    const ow = players[b.owner];
    if (ow && ow !== activePlayer) withCtx(ow, () => stepBullet(b, dt));
    else stepBullet(b, dt);
  }
  bullets = bullets.filter(b => !b.dead);
}

// V1.79b 协同：子弹命中后的附加效果（电弧连射 / 燃霰 / 霜冻累积 / 贯穿火线）
function bulletSynergyAfterHit(b, e, dmg, crit, exec, wasBurning) {
  if (!e) return;
  const wtype = b.wtype;
  // 电弧连射：步枪 + 雷电
  if (stats.arcShot && wtype === 'rifle') {
    const must = !!crit;   // 弱点洞察暴击必触发
    if (must || rngCombat() < ARC_SHOT_CFG.chance) {
      const targets = 1 + (must ? ARC_SHOT_CFG.critExtra : 0);
      const hit = new Set([e]);
      let from = e;
      const arcDmg = dmg * ARC_SHOT_CFG.pct;
      for (let i = 0; i < targets; i++) {
        const t = nearestEnemyExcept(from.x, from.y, ARC_SHOT_CFG.range, hit);
        if (!t) break;
        hit.add(t);
        petFx.push({ kind: 'arc', x1: from.x, y1: from.y, x2: t.x, y2: t.y, life: 0.18, maxLife: 0.18, color: '#9de0ff', owner: idOfActive() });
        hitEnemy(t, arcDmg, 0, 0, { elem: 'lightning' });
        from = t;
      }
      if (hit.size > 1) sfxThunder();
    }
  }
  // 燃霰：散弹 + 火焰附魔
  if (stats.burnShotgun && wtype === 'shotgun') {
    const burning = wasBurning || (e.burnT > 0) || !!(e.burnExtra && e.burnExtra.length);
    if (burning) {
      // 弹丸命中点燃敌人 → 55px 溅射，最多 3 个目标
      const cand = enemies.filter(o => !o.dead && o !== e && Math.hypot(o.x - e.x, o.y - e.y) <= BURN_SHOTGUN_CFG.splashR + o.r)
        .sort((a, c) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(c.x - e.x, c.y - e.y));
      let n = 0;
      for (const o of cand) {
        if (n >= BURN_SHOTGUN_CFG.splashMax) break;
        n++;
        hitEnemy(o, dmg * BURN_SHOTGUN_CFG.splashPct, 0, 0, { elem: 'fire' });
      }
      if (e.dead && gameTime - lastBurnShotgunBurstT >= BURN_SHOTGUN_CFG.burstCd
        && Math.hypot(e.x - squad.x, e.y - squad.y) <= 110) {
        lastBurnShotgunBurstT = gameTime;
        burnShotgunBurst(e);
      }
    }
  }
  // 霜冻累积：机枪 + 霜冻附魔
  if (stats.laserFrost && wtype === 'laser') {
    e.frostAccum = Math.min(LASER_FROST_CFG.max, (e.frostAccum || 0) + LASER_FROST_CFG.add);
    e.frostAccumT = 0;
    if (e.frostAccum >= LASER_FROST_CFG.max) {
      e.frostAccum = 0; e.frostAccumT = 0;
      if (tryApplyFreeze(e, LASER_FROST_CFG.freezeTime)) {
        spawnParticles(e.x, e.y, '#bfe8ff', 12);
        spawnFloatText(e.x, e.y - e.r - 18, '霜冻冻结', '#9fe4ff');
      }
    }
  }
  // 贯穿火线：狙击 + 火焰附魔
  if (stats.pierceFire && wtype === 'sniper') {
    const ang = Math.atan2(b.vy, b.vx);
    spawnPierceFireLine(e.x, e.y, ang);
    if (exec) spawnPierceFireCircle(e.x, e.y);
  }
  // V1.80 血月弩被动「月蚀追击」：同一目标 1.2s 内被两支命中 → 40% 月牙追击（每目标 1.5s CD）
  if (wtype === 'bloodbow') {
    const last = typeof e.bowHitT === 'number' ? e.bowHitT : -999;
    if (gameTime - last <= BLOODBOW_CFG.eclipseWindow && gameTime >= (e.bowEclCd || 0)) {
      e.bowEclCd = gameTime + BLOODBOW_CFG.eclipseCd;
      const fd = dmg * BLOODBOW_CFG.eclipsePct * (b.bbEclMul || 1);
      spawnParticles(e.x, e.y, '#ff7b9c', 10);
      hitEnemy(e, fd, 0, 0);
      spawnFloatText(e.x, e.y - e.r - 16, '月蚀', '#ff7b9c');
      sfxHit();
    }
    e.bowHitT = gameTime;
  }
}
// 燃霰：击杀点燃敌人时引爆 90px 范围（立即火伤 + 2 层点燃）
function burnShotgunBurst(src) {
  spawnBlast(src.x, src.y, BURN_SHOTGUN_CFG.burstR);
  spawnParticles(src.x, src.y, '#ff9d3b', 18);
  sfxExplode();
  const burstDmg = BURN_DPS * BURN_SHOTGUN_CFG.burstStacks * (1 + (stats.burnDamage || 0)) * stats.elementalDamage * sceneElemDmgMul('fire') * (stats.gearBurnMul || 1);
  for (const o of enemies.slice()) {
    if (o.dead) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > BURN_SHOTGUN_CFG.burstR + o.r) continue;
    hitEnemy(o, burstDmg, 0, 0, { elem: 'fire' });
    if (!o.dead) pushBurnStacks(o, BURN_SHOTGUN_CFG.burstStacks);
  }
}
// 贯穿火线 / 处决火圈：地面持续区（每 0.5s 6 火伤 + 1s 点燃）
function spawnPierceFireLine(x, y, ang) {
  const half = PIERCE_FIRE_CFG.lineLen / 2;
  synZones.push({
    kind: 'fireline', x, y, x1: x - Math.cos(ang) * half, y1: y - Math.sin(ang) * half,
    x2: x + Math.cos(ang) * half, y2: y + Math.sin(ang) * half,
    w: PIERCE_FIRE_CFG.lineW, life: PIERCE_FIRE_CFG.lineLife, maxLife: PIERCE_FIRE_CFG.lineLife,
    tick: 0.5, tickEvery: PIERCE_FIRE_CFG.tick, dmg: PIERCE_FIRE_CFG.dmg, burnDps: BURN_DPS, burnT: PIERCE_FIRE_CFG.burnT,
    owner: idOfActive(),
  });
}
function spawnPierceFireCircle(x, y) {
  synZones.push({
    kind: 'firecircle', x, y, r: PIERCE_FIRE_CFG.circleR,
    life: PIERCE_FIRE_CFG.circleLife, maxLife: PIERCE_FIRE_CFG.circleLife,
    tick: 0.5, tickEvery: PIERCE_FIRE_CFG.tick, dmg: PIERCE_FIRE_CFG.dmg, burnDps: BURN_DPS, burnT: PIERCE_FIRE_CFG.burnT,
    owner: idOfActive(),
  });
}
function pointSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}
function updateSynZones(dt) {
  if (!synZones.length) return;
  for (const z of synZones) {
    z.life -= dt;
    z.tick -= dt;
    if (z.tick <= 0) {
      z.tick += z.tickEvery || 0.5;
      const owner = players[z.owner] || activePlayer;
      withCtx(owner, () => {
        for (const e of enemies.slice()) {
          if (e.dead) continue;
          const hit = z.kind === 'fireline'
            ? pointSegDist(e.x, e.y, z.x1, z.y1, z.x2, z.y2) <= z.w / 2 + e.r
            : Math.hypot(e.x - z.x, e.y - z.y) <= z.r + e.r;
          if (!hit) continue;
          hitEnemy(e, z.dmg, z.burnDps || BURN_DPS, z.burnT || 1, { elem: 'fire' });
        }
      });
    }
  }
  synZones = synZones.filter(z => z.life > 0);
}

// 单颗子弹的一帧（原 updateBullets 的循环体，`continue` 改成 `return`）
function stepBullet(b, dt) {
  // 追踪：冰刺会缓慢修正方向，保证高速移动的敌人也能命中
  if (b.homing && b.target && !b.target.dead) {
    const want = Math.atan2(b.target.y - b.y, b.target.x - b.x);
    const cur = Math.atan2(b.vy, b.vx);
    let d = want - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = Math.min(Math.abs(d), b.homing * dt) * Math.sign(d);
    const sp = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(cur + turn) * sp;
    b.vy = Math.sin(cur + turn) * sp;
  }
  applyWindToBullet(b, dt);   // V1.79 灵风：侧向加速度
  const fogSlow = (weatherId === 'fog' && inWeatherZoneAt('fog', b.x, b.y)) ? 0.8 : 1;   // 浓雾区域内弹速 -20%
  b.x += b.vx * dt * fogSlow;
  b.y += b.vy * dt * fogSlow;

  if (hitObstacle(b)) return;                // 被木桶 / 箱子 / 石柱挡下

  for (const e of enemies) {
    if (e.dead) continue;
    if (Math.hypot(b.x - e.x, b.y - e.y) < b.r + e.r) {
      // 同一发子弹不重复命中同一敌人（否则穿透后仍会被同一目标拦下）
      if (!b.hit) b.hit = new Set();
      if (b.hit.has(e)) continue;
      b.hit.add(e);
      rollLightningOnHit(b.volley);   // 闪电：本轮子弹打到敌人时才判定（每轮一次）
      if (b.overheat) applyOverheat(e);   // V1.45 机枪过热：命中叠层（先叠层，本次命中即吃到易伤）
      let dmg = b.fo ? b.dmg * falloffMul(b) : b.dmg;   // 距离衰减（散弹）
      // V1.45 散弹：命中 110px 内的敌人该发弹丸 ×1.25
      if (b.closeBlast && Math.hypot(squad.x - e.x, squad.y - e.y) <= SHOTGUN_BLAST.near) dmg *= SHOTGUN_BLAST.dmgMul;
      // V1.45 步枪：弱点（命中概率 ×2）
      let crit = false;
      if (b.weakspot && rngCombat() < RIFLE_WEAKSPOT.chance) { dmg *= RIFLE_WEAKSPOT.mul; crit = true; }
      // V1.45 狙击：斩首（按怪档较低血量时直接处决）
      let exec = false;
      if (b.exec && e.hp > 0 && e.hp <= (e.maxHp || 0) * executeLineOf(e)) exec = true;
      // V1.75：子弹带元素标签（宠物弹 / 冰刺 / 火球）→ 走场景增伤与专属怪免疫
      const hitElem = b.elem || (b.ice ? 'ice' : (b.fireball ? 'fire' : ''));
      const hitOpts = {};
      if (exec) hitOpts.exec = true;
      if (crit) hitOpts.crit = true;
      if (hitElem) hitOpts.elem = hitElem;
      const hasOpts = Object.keys(hitOpts).length > 0;
      const near = b.guard && b.fo && Math.hypot(b.x - b.sx, b.y - b.sy) <= b.fo.near;
      const wasBurning = (e.burnT > 0) || !!(e.burnExtra && e.burnExtra.length);
      if (b.pierce > 0) {
        b.pierce--;                       // 消耗一次穿透，子弹继续飞行
        applyBulletKnockback(e, b);
        hitEnemy(e, dmg, b.burnDps, b.burnTime, hasOpts ? hitOpts : null);
        if (!b.petShot) rollEnchants(e);  // 子弹附魔：命中时按概率挂点燃 / 减速
        if (near && e.dead) closeKillReward();
        if (b.frost) applyIceHit(b, e);
        if (!b.petShot) bulletSynergyAfterHit(b, e, dmg, crit, exec, wasBurning);
        if (e.dead && b.split) tryShotgunSplit(e, b);
      } else {
        if (b.aoe > 0) {
          explode(b);
        } else {
          applyBulletKnockback(e, b);
          hitEnemy(e, dmg, b.burnDps, b.burnTime, hasOpts ? hitOpts : null);
          if (!b.petShot) rollEnchants(e);
          if (b.petShot) petOnHit(b, e, dmg);
          if (near && e.dead) closeKillReward();
          if (b.frost) applyIceHit(b, e);
          if (!b.petShot) bulletSynergyAfterHit(b, e, dmg, crit, exec, wasBurning);
          if (e.dead && b.split) tryShotgunSplit(e, b);
        }
        b.dead = true;
        break;
      }
    }
  }
  if (!b.dead && (b.x < -20 || b.x > WORLD.w + 20 || b.y < -20 || b.y > WORLD.h + 20)) b.dead = true;
}

function applyBulletKnockback(e, b) {
  if (e.type === 'boss') return;                     // Boss 免疫击退
  if (stats.bulletKnockback <= 0 || e.kbT > 0) return;
  if (rngCombat() >= stats.bulletKnockback) return;
  const vl = Math.hypot(b.vx, b.vy) || 1;
  e.kbx += (b.vx / vl) * 150;
  e.kby += (b.vy / vl) * 150;
  e.kbT = 0.5;
}

function tryShotgunSplit(e, b) {
  if (!b.split || rngCombat() >= b.split) return;
  const def = WEAPON_DEFS.shotgun;
  // V1.54 修复：旧版 nearestEnemy 会把刚被击杀、还没清出数组的 e 自己当成目标（距离 0），分裂弹乱飞；
  //   这里显式排除 e 与所有已死亡敌人；附近没有别的敌人时沿原弹道方向扇形散射出去
  const t = nearestEnemyExcept(e.x, e.y, 220, new Set([e]));
  const base = t ? Math.atan2(t.y - e.y, t.x - e.x) : Math.atan2(b.vy, b.vx);
  const n = b.splitCount || 2;
  for (let i = 0; i < n; i++) {
    const ang = base + (t ? (rngCombat() - 0.5) * 0.5 : (i - (n - 1) / 2) * 0.2);
    // V1.37：同上（二次生成的子弹）—— 这发碎片也要自己盖归属戳，否则双人时会算到房主头上
    bullets.push({ x: e.x, y: e.y, vx: Math.cos(ang) * def.speed, vy: Math.sin(ang) * def.speed, dmg: b.dmg, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: def.color, pierce: 0, split: 0, hit: null, wtype: 'shotgun', owner: idOfActive() });
  }
  spawnParticles(e.x, e.y, '#c6ff8a', 6);
}

// 火球爆炸：记录特效（膨胀火团 + 冲击环）并抛出火星
function spawnBlast(x, y, r) {
  blasts.push({ x, y, r, life: 0.36, maxLife: 0.36, seed: rngFx() * 6.283 });
  for (let i = 0; i < 10; i++) {
    const a = rngFx() * Math.PI * 2;
    const sp = 60 + rngFx() * 190;
    particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 - 30,
      r: 2.5 + rngFx() * 4, life: 0.45 + rngFx() * 0.25,
      color: rngFx() < 0.5 ? '#ffd166' : '#ff7a2f',
    });
  }
}

function explode(b) {
  shake = Math.min(10, shake + 3);
  sfxExplode();
  sfxFireball();
  spawnBlast(b.x, b.y, b.aoe);
  spawnParticles(b.x, b.y, '#ff9d3b', 18);
  const elem = b.elem || (b.fireball ? 'fire' : '');
  const opts = elem ? { elem } : null;
  const isPyre = b.wtype === 'pyre';
  for (const e of enemies) {
    if (Math.hypot(e.x - b.x, e.y - b.y) < b.aoe + e.r) {
      // V1.80 祭焰炮被动：对已点燃目标爆炸伤害 +25%
      const wasBurning = (e.burnT > 0) || !!(e.burnExtra && e.burnExtra.length);
      const dmgOut = isPyre && wasBurning ? b.dmg * PYRE_CFG.burningBonus : b.dmg;
      hitEnemy(e, dmgOut, b.burnDps, b.burnTime, opts);
      // 宠物子弹有两类：普攻（攒能量）与技能（火球，skillShot —— 不攒，口径同 petSkillHit）
      if (b.petShot && pet && !e.dead) petOnHit({ burnDps: b.burnDps || 0, burnTime: b.burnTime || 0, elem: b.elem, igniteSpread: pet.igniteSpread }, e, b.dmg, !b.skillShot);
    }
  }
  // V1.80 祭焰炮被动「余烬回响」：爆炸留余烬，每 0.5s 火伤 + 点燃（熔炉核心强化范围 / 时长）
  if (isPyre) {
    const zr = b.pyreCore ? PYRE_CFG.coreR : PYRE_CFG.echoR;
    const zl = b.pyreCore ? PYRE_CFG.coreLife : PYRE_CFG.echoLife;
    synZones.push({
      kind: 'pyre_ember', x: b.x, y: b.y, r: zr, life: zl, maxLife: zl,
      tick: PYRE_CFG.echoTick, tickEvery: PYRE_CFG.echoTick,
      dmg: Math.max(4, b.dmg * PYRE_CFG.echoDmgPct), burnDps: BURN_DPS, burnT: PYRE_CFG.echoBurnT,
      owner: idOfActive(),
    });
  }
}
