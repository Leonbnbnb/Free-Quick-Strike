// ==================== 隐藏 BOSS · 毁灭树人 + 树林祝福 / 庇护（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：隐藏 BOSS 触发（绿色精英累计 6 只）/ 树木破土与汇聚 / 融合成毁灭树人 / 全部招式与阶段 / 树林祝福（事件内复活）/
//      击破后的树林庇护、树灵唤醒与光环、异变与胜利弹窗、对应 Buff 图标。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：数值表在 js/data.js（HIDDEN_BOSS 等）；毁灭树人 / 树灵的绘制仍在 js/game.js 的渲染区。

// ==================== 隐藏 BOSS · 毁灭树人（V1.51） ====================
// 流程：绿色精英累计击杀 6 只 → 场上所有树苏醒 → 最近的 5 只树怪向同一点汇聚、
//   两两交融（体积 / 血量随融合数变大）→ 凑满 5 只时生成「毁灭树人」；剩余树怪停在原地逐渐灰化后与 BOSS 连携。
//   汇聚期间场上树怪总质量掉到 5 以下 → 汇聚失败，改为出现「失智的毁灭树人」（低血低伤快移速、只会近战），击败它才给 BOSS 奖励。
// 战斗中：刷怪 / 波次暂停，场内持续长树并延迟自动苏醒；BOSS 不会设场地限制；BOSS 战期间藤蔓活化（触发范围更大、前摇更短）。
function spawnHiddenTrees(n, growStart = 1) {
  let added = 0, guard = 0;
  while (added < n && guard++ < 400) {
    const p = floraSpot(170, 460);
    if (Math.hypot(p.x - squad.x, p.y - squad.y) < 150) continue;
    if (obstacles.some(o => o.type === 'tree' && Math.hypot(o.x - p.x, o.y - p.y) < o.r + FLORA_CFG.tree.r + 40)) continue;
    obstacles.push({ x: p.x, y: p.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: growStart });
    spawnParticles(p.x, p.y + FLORA_CFG.tree.r * 0.9, '#6b8f4a', 8);
    added++;
  }
  return added;
}

function nearestTreeObstacle(x, y, maxD) {
  let best = null, bd = maxD;
  for (const o of obstacles) {
    if (o.dead || o.type !== 'tree' || (o.grow || 0) < 1) continue;
    const d = Math.hypot(o.x - x, o.y - y);
    if (d <= bd) { bd = d; best = o; }
  }
  return best;
}

function nearestKickableTreant(x, y, maxD) {
  let best = null, bd = maxD;
  for (const e of enemies) {
    if (e.dead || e.type !== 'treant' || e.kicked || e.conv) continue;
    if (e.bossMinion && (e.greyT || 0) < 1) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d <= bd) { bd = d; best = e; }
  }
  return best;
}

function nearestEdible(e, maxD) {
  let best = null, bd = maxD;
  if (!hiddenBossState) {   // V1.62：隐藏 BOSS 诞生期间锁定树木，不允许被吞噬消失
    for (const o of obstacles) {
      if (o.dead || o.type !== 'tree' || (o.grow || 0) < 1) continue;
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d <= bd) { bd = d; best = { kind: 'tree', x: o.x, y: o.y, ref: o, fromBoss: false }; }
    }
  }
  for (const tr of enemies) {
    if (tr.dead || tr.kicked || tr.conv) continue;
    const isShrub = tr.type === 'elite' && tr.eliteKind === 'net';
    if (tr.type !== 'treant' && !isShrub) continue;
    if (tr.bossMinion && (tr.greyT || 0) < 1) continue;
    const d = Math.hypot(tr.x - e.x, tr.y - e.y);
    if (d <= bd) { bd = d; best = { kind: isShrub ? 'shrub' : 'treant', x: tr.x, y: tr.y, ref: tr, fromBoss: !!tr.fromBoss }; }
  }
  // V1.51 联动：地图上的藤蔓也能被吞噬（回复较少）
  for (const v of vines) {
    if (v.state === 'dead' || v.state === 'grow') continue;
    const d = Math.hypot(v.x - e.x, v.y - e.y);
    if (d <= bd) { bd = d; best = { kind: 'vine', x: v.x, y: v.y, ref: v, fromBoss: false }; }
  }
  return best;
}

function maybeTriggerHiddenBoss() {
  if (hiddenBossDone || hiddenBossActive || hiddenBossState) return;
  if (netEliteKills < HIDDEN_BOSS.killsNeed) return;
  hiddenBossDone = true;           // 触发即消耗（失败也不再来一次）
  forestBlessing = true;           // V1.54：开启隐藏 BOSS 即获得「树林祝福」（阵亡时原地复活并让事件消散）
  let trees = obstacles.filter(o => !o.dead && o.type === 'tree');
  let mutationMsg;
  if (trees.length === 0) {
    // 场上没有树：先刷一批树（破土生长动画），并把这一批的数量锁定
    spawnHiddenTrees(HIDDEN_BOSS.mergeNeed, 0);
    trees = obstacles.filter(o => !o.dead && o.type === 'tree');
    hiddenBossState = { phase: 'grow', treeLock: trees.length };   // V1.62：锁定场上树木数量
    mutationMsg = '异变：大地开始长出树木……';
    showBanner(mutationMsg, 2.4);
  } else {
    // 场上已有树：锁定当前数量，直接开始苏醒倒计时（还没长成的树会先长成，见 updateHiddenConverge）
    beginHiddenWake(trees);
    mutationMsg = '异变：所有树木开始苏醒……';
  }
  shake = Math.min(10, shake + 4);
  sfxExplode();
  // V1.54：弹出异变说明 + 本次获得的「树林祝福」；确认后直接继续（无倒计时）
  if (!netRole) openHiddenBossAnnounce(mutationMsg);
}

// 树木「苏醒倒计时」：树冠逐渐透红 + 红色进度环，倒计时（triggerWake）结束才全部苏醒
function beginHiddenWake(trees) {
  hiddenBossState = { phase: 'wake', t: HIDDEN_BOSS.triggerWake, treeLock: trees.length };   // V1.62：锁定场上已有树木数量
  for (const o of trees) o.wakeT = HIDDEN_BOSS.triggerWake;
  showBanner('异变：所有树木开始苏醒……', 2.6);
}

// 从存活树怪里挑 mergeNeed 只作为汇聚主体（离锚点最近优先），其余标记灰化从属
function pickHiddenConvergers(treants, anchor) {
  const ax = anchor ? anchor.x : squad.x, ay = anchor ? anchor.y : squad.y;
  const sorted = treants.slice().sort((a, b) =>
    Math.hypot(a.x - ax, a.y - ay) - Math.hypot(b.x - ax, b.y - ay));
  const chosen = sorted.slice(0, HIDDEN_BOSS.mergeNeed);
  const rest = sorted.slice(HIDDEN_BOSS.mergeNeed);
  chosen.forEach(e => {
    e.conv = true; e.mergeMass = 1; e.r = ENEMY_TYPES.treant.r;
    e.bossMinion = false; e.greyT = undefined;
  });
  rest.forEach(e => {
    e.conv = false; e.mergeMass = 1; e.r = ENEMY_TYPES.treant.r;
    e.bossMinion = true;
    if (e.greyT === undefined) e.greyT = 0;
  });
  return chosen;
}

// 树木全部苏醒后：选离玩家最近的 5 只树怪作为汇聚主体，其余灰化，进入融合
function beginHiddenGather() {
  const lock = hiddenBossState ? hiddenBossState.treeLock : 0;
  const treants = enemies.filter(e => !e.dead && e.type === 'treant');
  if (treants.length < HIDDEN_BOSS.mergeNeed) {
    // V1.62：场上树怪不足 5 只 → 诞生失败，发放奖励并获得「树灵祝福」
    failHiddenBossEvent();
    return;
  }
  const chosen = pickHiddenConvergers(treants, null);
  let cx = 0, cy = 0;
  chosen.forEach(e => { cx += e.x; cy += e.y; });
  cx /= chosen.length; cy /= chosen.length;
  // 汇聚点尽量放在玩家附近可见处（离玩家超过 420 就拉近）
  const pd = Math.hypot(cx - squad.x, cy - squad.y);
  if (pd > 420) { cx = squad.x + (cx - squad.x) / pd * 420; cy = squad.y + (cy - squad.y) / pd * 420; }
  cx = Math.max(90, Math.min(WORLD.w - 90, cx));
  cy = Math.max(90, Math.min(WORLD.h - 90, cy));
  chosen.forEach(e => { e.convX = cx; e.convY = cy; });
  hiddenBossState = { x: cx, y: cy, phase: 'gather', mergeCd: 0, treeLock: lock };
  showBanner('异变：所有树木苏醒，正向一处汇聚……', 2.6);
  shake = Math.min(10, shake + 4);
  sfxExplode();
}

// V1.62：汇聚 / 融合期间被打掉一只、但场上树怪总数仍 >= 5 → 补位并重新汇聚（融合读秒从头开始）
function restartHiddenGather(st, treants) {
  const chosen = pickHiddenConvergers(treants, { x: st.x, y: st.y });
  chosen.forEach(e => { e.convX = st.x; e.convY = st.y; });
  st.phase = 'gather';
  st.mergeCd = 0;
  st.regathers = (st.regathers || 0) + 1;
  showBanner('异变：树怪重新汇聚……', 2.0);
  shake = Math.min(10, shake + 3);
}

// V1.62：树灵祝福 + 汇聚失败处理（场上树怪 < 5 只）——发放奖励并获得「树灵祝福」
function grantTreeSpiritBless() {
  treeSpiritBless = true;
  spawnParticles(squad.x, squad.y, '#8fe06a', 28);
  spawnFloatText(squad.x, squad.y - 40, '树灵祝福！', '#9be060');
}
function failHiddenBossEvent() {
  hiddenBossState = null;
  hiddenBossActive = false;
  forestBlessing = false;          // 事件结束：不再保留触发时的「树林祝福」
  // 剩余树怪恢复正常状态（清掉汇聚 / 灰化标记，融合过的体型与质量还原）
  for (const e of enemies) {
    if (e.dead || e.type !== 'treant') continue;
    e.conv = false; e.bossMinion = false; e.greyT = undefined; e.mergeMass = 1;
    e.r = ENEMY_TYPES.treant.r;
  }
  showBanner('树怪汇聚失败 · 获得「树灵祝福」', 2.6);
  shake = Math.min(12, shake + 5);
  grantTreeSpiritBless();
  if (!netRole) openTreeSpiritAnnounce();
  else openBossReward();
}

function updateHiddenConverge(dt) {
  const st = hiddenBossState;
  if (!st) return;
  // 阶段一：场上原本没有树 → 等新树长成（grow 由 updateObstacles 推进）
  if (st.phase === 'grow') {
    const trees = obstacles.filter(o => !o.dead && o.type === 'tree');
    if (!trees.length) { failHiddenBossEvent(); return; }
    if (trees.every(o => (o.grow || 0) >= 1)) beginHiddenWake(trees);
    return;
  }
  // 阶段二：苏醒倒计时（倒计时结束才统一苏醒，然后进入汇聚）
  if (st.phase === 'wake') {
    st.t -= dt;
    for (const o of obstacles) {
      if (o.dead || o.type !== 'tree') continue;
      o.wakeT = Math.max(0, st.t);            // 供表现层画进度环（倒计时途中才长成的树也跟上）
    }
    if (st.t <= 0) {
      const allTrees = obstacles.filter(o => !o.dead && o.type === 'tree');
      // 还没长成的树（如 Boss 击杀后刚长出的 2.6s 树）等它长成再统一苏醒，避免少算树怪导致误判汇聚失败
      if (!allTrees.every(o => (o.grow || 0) >= 1)) return;
      const lock = st.treeLock;
      hiddenBossState = { phase: 'gather', treeLock: lock };  // 先占位，避免 awakenTree 期间再次进入触发判断
      for (const o of allTrees) { o.wakeT = undefined; awakenTree(o); }
      beginHiddenGather();
    }
    return;
  }
  // 阶段三：汇聚 / 融合
  // V1.62：先按「场上树怪总量」判定失败（含已融合质量与灰化从属的树怪总数 < 5）；
  //   参与汇聚的质量不足（被打死一只）但场上仍有足够树怪 → 补位重新汇聚读秒；
  //   凑齐 5 只后才进入逐个融合（每 fuseGap 秒吸收一只，融合过程本身不减少总质量）。
  const aliveTreants = enemies.filter(e => !e.dead && e.type === 'treant');
  const fieldMass = aliveTreants.reduce((s, e) => s + (e.conv ? (e.mergeMass || 1) : 1), 0);
  if (fieldMass < HIDDEN_BOSS.mergeNeed) {
    failHiddenBossEvent();
    return;
  }
  const group = aliveTreants.filter(e => e.conv);
  const totalMass = group.reduce((s, e) => s + (e.mergeMass || 1), 0);
  if (totalMass < HIDDEN_BOSS.mergeNeed) {
    restartHiddenGather(st, aliveTreants);
    return;
  }
  group.forEach(e => {
    const dx = st.x - e.x, dy = st.y - e.y, d = Math.hypot(dx, dy);
    if (d > HIDDEN_BOSS.mergeStop) {
      const sp = HIDDEN_BOSS.mergeSpeed * (0.9 + 0.1 * Math.sin(gameTime * 6 + e.x * 0.01));
      e.x += (dx / d) * Math.min(d, sp * dt);
      e.y += (dy / d) * Math.min(d, sp * dt);
      e.facing = Math.atan2(dy, dx);
    }
  });
  if (st.phase === 'gather') {
    const at = group.filter(e => Math.hypot(e.x - st.x, e.y - st.y) <= HIDDEN_BOSS.mergeStop + 14);
    const atMass = at.reduce((s, e) => s + (e.mergeMass || 1), 0);
    if (atMass >= HIDDEN_BOSS.mergeNeed) {
      // 已经聚齐 5 只：进入逐个融合阶段
      st.phase = 'fuse';
      st.mergeCd = HIDDEN_BOSS.fuseGap;
      showBanner('异变：树怪开始融合……', 1.8);
    }
    return;
  }
  // 融合阶段（phase === 'fuse'）：一只一只吸收进核心
  st.mergeCd = (st.mergeCd || 0) - dt;
  if (st.mergeCd <= 0) {
    const core = group.slice().sort((a, b) => (b.mergeMass || 1) - (a.mergeMass || 1))[0];
    if (core) {
      const others = group.filter(e => e !== core)
        .sort((a, b) => Math.hypot(a.x - core.x, a.y - core.y) - Math.hypot(b.x - core.x, b.y - core.y));
      const victim = others[0];
      if (victim) {
        const addMass = victim.mergeMass || 1;
        core.mergeMass = (core.mergeMass || 1) + addMass;
        core.r = Math.min(78, ENEMY_TYPES.treant.r * (0.7 + 0.3 * core.mergeMass));   // 越融越大
        const addHp = victim.maxHp * 0.5;
        core.maxHp += addHp; core.hp = Math.min(core.maxHp, core.hp + addHp);
        victim.dead = true;
        victim.conv = false;
        spawnParticles((core.x + victim.x) / 2, (core.y + victim.y) / 2, '#8fe06a', 20);
        shake = Math.min(10, shake + 2);
        sfxExplode();
        st.mergeCd = HIDDEN_BOSS.fuseGap;
        if (core.mergeMass >= HIDDEN_BOSS.mergeNeed) {
          core.dead = true;
          spawnHiddenBossAt(st.x, st.y);
        }
      }
    }
  }
}

function spawnHiddenBossAt(x, y) {
  hiddenBossState = null;
  spawnEnemy('boss', x, y, { bossKind: 'ruin', noDrop: true });
  hiddenBossActive = true;
  hiddenGrowT = HIDDEN_BOSS.growEvery * 0.5;
  spawnFlora(0, 3);   // BOSS 战期间藤蔓会「活化」（见 updateVines），这里补几株，前期触发时也能看到联动
  showBanner('隐藏 BOSS · 毁灭树人', 2.6);
  shake = Math.min(18, shake + 10);
  spawnParticles(x, y, '#8a908e', 36);
  sfxExplode();
  // 未参与融合的树怪：停在原地逐渐灰化（greyT 0→1），灰化完成后与 BOSS 连携
  for (const e of enemies) {
    if (e.dead || e.type !== 'treant' || e === enemies[enemies.length - 1]) continue;
    if (e.bossMinion) { e.greyT = e.greyT || 0; e.speed = e.speed; }
  }
}

function spawnHiddenFightTree() {
  const trees = obstacles.filter(o => !o.dead && o.type === 'tree');
  if (trees.length >= 26) return;
  for (let tries = 0; tries < 60; tries++) {
    const p = floraSpot(200, 460);
    if (Math.hypot(p.x - squad.x, p.y - squad.y) < 160) continue;
    if (obstacles.some(o => Math.hypot(o.x - p.x, o.y - p.y) < o.r + FLORA_CFG.tree.r + 40)) continue;
    obstacles.push({ x: p.x, y: p.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 0, wakeT: HIDDEN_BOSS.growWake });
    spawnParticles(p.x, p.y + FLORA_CFG.tree.r * 0.9, '#6b8f4a', 8);
    return;
  }
}

function updateRuinWorld(dt) {
  if (hiddenBossActive) {
    hiddenGrowT -= dt;
    if (hiddenGrowT <= 0) { hiddenGrowT = HIDDEN_BOSS.growEvery; spawnHiddenFightTree(); }
  }
  // 被树困住的持续伤害（每 0.5s 一跳）
  for (const p of players) {
    withCtx(p, () => {
      if ((squad.cageT || 0) <= 0 || !soldiers.length) return;
      squad.cageTick = (squad.cageTick || 0) + dt;
      if (squad.cageTick >= 0.5) {
        squad.cageTick -= 0.5;
        damageSoldier(soldiers[0], HIDDEN_BOSS.treeDot * enemyDmgScale(), 'aoe', sceneElem());
        if (sceneElem()) applySceneHitDebuff(soldiers[0], null, { elem: sceneElem(), burnChance: 0.5, freezeChance: 0.12 });
      }
    });
  }
}

function updateRuinSeeds(dt) {
  if (!ruinSeeds.length) return;
  for (const s of ruinSeeds) {
    s.t -= dt;
    if (s.t <= 0) {
      const opts = { hpMul: HIDDEN_BOSS.seedHpMul, dmgMul: HIDDEN_BOSS.seedDmgMul, fromBoss: true };
      if (s.kind === 'shrub') spawnEnemy('elite', s.x, s.y, Object.assign({ eliteKind: 'net', affixes: [] }, opts));
      else spawnEnemy('treant', s.x, s.y, opts);
      const en = enemies[enemies.length - 1];
      if (en && !hiddenBossActive) enrageSownEnemy(en);   // BOSS 死后才长出的也会狂暴
      spawnParticles(s.x, s.y, '#7fd06a', 10);
      s.dead = true;
    }
  }
  ruinSeeds = ruinSeeds.filter(s => !s.dead);
}

function enrageSownEnemy(e) {
  if (!e || e.dead || e.enraged) return;
  e.enraged = true;
  e.speed *= 1.35; e.dmg *= 1.35;
  spawnParticles(e.x, e.y, '#ff8a5a', 10);
  spawnFloatText(e.x, e.y - e.r - 18, '狂暴！', '#ff8a5a');
}

function spawnRuinSeeds(e) {
  const alive = enemies.filter(o => !o.dead && o.fromBoss).length;
  const n = Math.min(HIDDEN_BOSS.seedCount, Math.max(0, HIDDEN_BOSS.seedAliveCap - alive));
  if (n <= 0) return;
  for (let i = 0; i < n; i++) {
    const a = rngWorld() * Math.PI * 2;
    const d = 70 + rngWorld() * 130;
    const x = Math.max(40, Math.min(WORLD.w - 40, e.x + Math.cos(a) * d));
    const y = Math.max(40, Math.min(WORLD.h - 40, e.y + Math.sin(a) * d));
    ruinSeeds.push({ x, y, t: HIDDEN_BOSS.seedGrow, maxT: HIDDEN_BOSS.seedGrow, kind: rngWorld() < 0.4 ? 'shrub' : 'treant' });
  }
  spawnParticles(e.x, e.y, '#7fd06a', 14);
}

function applyTreeCage(s) {
  const owner = playerOf(s);
  if (!owner) return;
  withCtx(owner, () => {
    if (squad.invulnT > 0) return;
    squadRootedT = Math.max(squadRootedT, HIDDEN_BOSS.treeRoot);
    squad.cageT = Math.max(squad.cageT || 0, HIDDEN_BOSS.treeRoot);
    squad.cageTick = 0;
    spawnFloatText(s.x, s.y - 34, '被树困住！', '#f0d79a');
    spawnParticles(s.x, s.y, '#8a8f6a', 12);
  });
}

function launchRuinShot(e, kind, tx, ty, sx, sy, target) {
  const isKick = kind === 'ruinKick';
  const dmg = isKick ? enemyDmg(e, HIDDEN_BOSS.kickDmg * enemyDmgScale()) : 0;
  let treant = null;
  if (isKick) {
    treant = nearestKickableTreant(sx, sy, 60) || nearestKickableTreant(sx, sy, 200);
    if (treant) treant.kicked = true;
  } else {
    const tree = nearestTreeObstacle(sx, sy, 60) || nearestTreeObstacle(sx, sy, 200);
    if (tree) tree.dead = true;
  }
  ruinShots.push({
    kind, sx, sy, tx, ty,
    r: isKick ? HIDDEN_BOSS.kickR : HIDDEN_BOSS.treeR,
    dmg, t: 0, dur: isKick ? HIDDEN_BOSS.kickFly : HIDDEN_BOSS.treeFly,
    treant,
  });
  spawnParticles(sx, sy, isKick ? '#9aa59a' : '#7a8a6a', 10);
}

function resolveRuinShot(s) {
  const hits = [];
  forEachSoldierAll(so => { if (Math.hypot(so.x - s.tx, so.y - s.ty) <= s.r + 6) hits.push(so); });
  const owners = new Set();
  if (s.kind === 'ruinTree') {
    hits.forEach(so => {
      const o = playerOf(so);
      if (!o || owners.has(o.id)) return;
      owners.add(o.id);
      applyTreeCage(so);
      if (sceneElem()) applySceneHitDebuff(so, null, { elem: sceneElem(), burnChance: 0.5, freezeChance: 0.12 });
    });
    spawnBlast(s.tx, s.ty, s.r * 0.8);
    spawnParticles(s.tx, s.ty, '#8a8f6a', 20);
    sfxExplode();
    shake = Math.min(10, shake + (hits.length ? 3 : 1));
  } else {
    let dealtTotal = 0;
    hits.forEach(so => {
      const o = playerOf(so);
      if (!o || owners.has(o.id)) return;
      owners.add(o.id);
      const before = hpOf(o);
      damageSoldier(so, s.dmg, 'aoe', sceneElem());
      if (sceneElem()) applySceneHitDebuff(so, null, { elem: sceneElem(), burnChance: 0.5, freezeChance: 0.12 });
      dealtTotal += Math.max(0, before - hpOf(o));
      withCtx(o, () => {
        // 击退方向沿「树怪飞来方向」继续往后推（落点通常就在玩家脚下，不能拿落点当方向）
        const dx = o.squad.x - s.sx, dy = o.squad.y - s.sy, dl = Math.hypot(dx, dy) || 1;
        const nx = Math.max(S.soldierR, Math.min(WORLD.w - S.soldierR, o.squad.x + dx / dl * HIDDEN_BOSS.kickBack));
        const ny = Math.max(S.soldierR, Math.min(WORLD.h - S.soldierR, o.squad.y + dy / dl * HIDDEN_BOSS.kickBack));
        const kx = nx - o.squad.x, ky = ny - o.squad.y;
        o.squad.x = nx; o.squad.y = ny;
        soldiersOf(o).forEach(sd => { sd.x += kx; sd.y += ky; });
      });
    });
    if (s.treant && !s.treant.dead) {
      const tr = s.treant;
      tr.kicked = false;
      tr.x = s.tx; tr.y = s.ty;
      if (dealtTotal > 0) {
        tr.hp -= dealtTotal;
        spawnDamageNumber(tr.x, tr.y - tr.r - 8, Math.round(dealtTotal), '#ffb02e');
        if (tr.hp <= 0) { tr.dead = true; spawnParticles(tr.x, tr.y, '#4e7a3a', 16); sfxKill(); }
      }
    }
    spawnBlast(s.tx, s.ty, s.r * 0.85);
    spawnParticles(s.tx, s.ty, '#9aa59a', 20);
    sfxExplode();
    shake = Math.min(10, shake + (hits.length ? 4 : 2));
  }
}

function updateRuinShots(dt) {
  if (!ruinShots.length) return;
  for (const s of ruinShots) {
    s.t += dt;
    if (s.kind === 'ruinKick' && s.treant && !s.treant.dead) {
      const k = Math.min(1, s.t / (s.dur || 1));
      s.treant.x = s.sx + (s.tx - s.sx) * k;
      s.treant.y = s.sy + (s.ty - s.sy) * k;
    }
    if (s.t >= s.dur) { resolveRuinShot(s); s.dead = true; }
  }
  ruinShots = ruinShots.filter(s => !s.dead);
}

function moveRuinToward(e, x, y, dt, mul) {
  if (e.devStatic) return;
  const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy);
  if (d < 1) return;
  const sp = e.speed * (e.phase2 ? HIDDEN_BOSS.p2SpeedMul : 1) * (mul || 1) * terrainEnemyMoveMul(e);
  e.x += dx / d * Math.min(d, sp * dt);
  e.y += dy / d * Math.min(d, sp * dt);
  clampBossWorld(e);
}

function updateRuinDying(e, target, dt) {
  if (!e.dyingMode) {
    const tr = nearestKickableTreant(e.x, e.y, 280);
    const tgt = nearestSoldier(e.x, e.y) || target;
    if (tr && tgt) {
      e.dyingMode = 'throw';
      e.srcX = tr.x; e.srcY = tr.y;
      e.castX = tgt.x; e.castY = tgt.y;
    } else {
      e.dyingMode = 'dash';
      e.srcX = e.x; e.srcY = e.y;
      const a = tgt ? Math.atan2(tgt.y - e.y, tgt.x - e.x) : rngCombat() * Math.PI * 2;
      e.castX = Math.cos(a); e.castY = Math.sin(a);
    }
    e.dyingT = 0; e.dyingHit = false; e.dyingWait = 0;
    showBanner('毁灭树人 · 垂死挣扎！', 1.8);
  }
  if (e.dyingMode === 'throw') {
    if (!e.dyingHit) {
      e.dyingT += dt;
      if (e.dyingT >= HIDDEN_BOSS.dyingThrowWind) {
        e.dyingHit = true;
        launchRuinShot(e, 'ruinKick', e.castX, e.castY, e.srcX, e.srcY, target);
        e.dyingWait = HIDDEN_BOSS.kickFly + 0.05;
      }
      return;
    }
    e.dyingWait -= dt;
    if (e.dyingWait <= 0) finishRuinBossDeath(e);
    return;
  }
  // dash：前摇 → 冲刺 → 撞击
  if (!e.dyingHit) {
    e.dyingT += dt;
    if (e.dyingT < HIDDEN_BOSS.dyingDashWind) return;
    e.dyingHit = true;
    e.dyingDashT = HIDDEN_BOSS.dyingDashTime;
    e.dyingDashDone = false;
  }
  const st = Math.min(dt, e.dyingDashT || 0);
  e.dyingDashT = (e.dyingDashT || 0) - dt;
  if (!e.devStatic && st > 0) {
    e.x += e.castX * HIDDEN_BOSS.dyingDashSpd * st;
    e.y += e.castY * HIDDEN_BOSS.dyingDashSpd * st;
    clampBossWorld(e);
  }
  if (!e.dyingDashDone) {
    const hit = anySoldierIn(e.x, e.y, e.r + 8);
    if (hit) {
      e.dyingDashDone = true;
      damageSoldier(hit, enemyDmg(e, HIDDEN_BOSS.dyingDmg * enemyDmgScale()), 'skill', enemyAttackElem(e));
      applySceneHitDebuff(hit, e, { burnChance: 0.6, freezeChance: 0.2 });
      shake = Math.min(12, shake + 6); sfxExplode();
      spawnBlast(e.x, e.y, e.r * 1.2);
    }
  }
  if ((e.dyingDashT || 0) <= 0) finishRuinBossDeath(e);
}

function finishRuinBossDeath(e) {
  if (e.deathDone) return;
  e.deathDone = true;
  e.hp = 0;
  killEnemy(e);
}

// 普通攻击结算「枝鞭横扫」：Boss 正前方扇形（半径 atkRange、半角 atkArc）内每名玩家各吃一次伤害
function resolveRuinSweep(e) {
  const dir = e.castDir || 0;
  const dmg = enemyDmg(e, HIDDEN_BOSS.atkDmg * enemyDmgScale() * (e.mindless ? HIDDEN_BOSS.mindlessDmgMul : 1));
  const owners = new Set();
  forEachSoldierAll((so, p) => {
    if (owners.has(p.id)) return;
    const dx = so.x - e.x, dy = so.y - e.y;
    if (Math.hypot(dx, dy) > HIDDEN_BOSS.atkRange) return;
    let da = Math.atan2(dy, dx) - dir;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) > HIDDEN_BOSS.atkArc) return;
    owners.add(p.id);
    damageSoldier(so, dmg, 'melee', enemyAttackElem(e));
    // V1.75 场景联动：毁灭树人横扫也附带当前场景元素（余烬 → 高概率灼烧；冰原 → 霜寒 + 概率冻结）
    applySceneHitDebuff(so, e, { burnChance: 0.6, freezeChance: 0.18 });
  });
  spawnParticles(e.x + Math.cos(dir) * 46, e.y + Math.sin(dir) * 46, '#7f9a66', 10);
  shake = Math.min(10, shake + (owners.size ? 4 : 1.5));
  sfxHurt();
}

// 失智的毁灭树人（汇聚失败产物）：只会近战 —— 径直追上玩家，近身后蓄力横扫；
//   不会投树 / 播种 / 吞噬，也没有锁血挣扎与二阶段。
function updateMindlessRuin(e, target, dt) {
  if (e.devPeaceful) return;
  if ((e.stunT || 0) > 0) { e.stunT = Math.max(0, e.stunT - dt); return; }
  if (e.ruinState === 'atkWind') {
    e.ruinT += dt;
    if (e.ruinT >= HIDDEN_BOSS.atkWind) {
      resolveRuinSweep(e);
      e.ruinState = ''; e.ruinT = 0; e.atkCd = HIDDEN_BOSS.atkCd;
    }
    return;
  }
  e.atkCd = (e.atkCd || 0) - dt;
  const tgt = nearestSoldier(e.x, e.y) || target;
  if (!tgt) return;
  const d = Math.hypot(tgt.x - e.x, tgt.y - e.y);
  if (e.atkCd <= 0 && d <= HIDDEN_BOSS.atkRange) {
    e.ruinState = 'atkWind'; e.ruinT = 0;
    e.castDir = Math.atan2(tgt.y - e.y, tgt.x - e.x);
    return;
  }
  moveRuinToward(e, tgt.x, tgt.y, dt, 1);
}

function updateRuinBoss(e, target, dt) {
  if (e.mindless) { updateMindlessRuin(e, target, dt); return; }
  if (e.ruinState === 'dying') { updateRuinDying(e, target, dt); return; }
  if (e.devPeaceful) return;
  if ((e.stunT || 0) > 0) { e.stunT = Math.max(0, e.stunT - dt); return; }
  const p2 = !!e.phase2;
  e.seedCd = (e.seedCd === undefined ? HIDDEN_BOSS.seedCd : e.seedCd) - dt;
  e.throwCd = (e.throwCd || 0) - dt;
  e.eatCd = (e.eatCd || 0) - dt;
  e.atkCd = (e.atkCd || 0) - dt;
  if (e.ruinState === 'atkWind') {
    e.ruinT += dt;
    if (e.ruinT >= HIDDEN_BOSS.atkWind) {
      resolveRuinSweep(e);
      e.ruinState = ''; e.ruinT = 0; e.atkCd = HIDDEN_BOSS.atkCd;
    }
    return;
  }
  if (e.ruinState === 'throwWind' || e.ruinState === 'kickWind') {
    e.ruinT += dt;
    const wind = e.ruinState === 'throwWind' ? HIDDEN_BOSS.uprootWind : HIDDEN_BOSS.kickWind;
    if (e.ruinT >= wind) {
      launchRuinShot(e, e.ruinState === 'throwWind' ? 'ruinTree' : 'ruinKick', e.castX, e.castY, e.srcX, e.srcY, target);
      e.ruinState = ''; e.ruinT = 0; e.throwCd = HIDDEN_BOSS.throwCd;
    }
    return;
  }
  if (e.ruinState === 'seedWind') {
    e.ruinT += dt;
    if (e.ruinT >= HIDDEN_BOSS.seedWind) {
      spawnRuinSeeds(e);
      e.ruinState = ''; e.ruinT = 0;
      e.seedCd = p2 ? HIDDEN_BOSS.seedCdP2 : HIDDEN_BOSS.seedCd;
    }
    return;
  }
  if (e.ruinState === 'eat') {
    // V1.54：进食期间「持续回血」—— 把原本一次性回复的总量按 eatTime 摊到每一帧；
    //   中途被打断会直接退出该状态，后续不再回血（已经吃进去的部分保留）
    const frac = e.eatKind === 'tree' ? HIDDEN_BOSS.eatWorldTree
      : e.eatKind === 'vine' ? HIDDEN_BOSS.eatVine
      : (e.eatFromBoss ? HIDDEN_BOSS.eatSownTreant : HIDDEN_BOSS.eatWorldTreant);
    const step = Math.min(dt, Math.max(0, HIDDEN_BOSS.eatTime - e.ruinT));
    e.ruinT += dt;
    if (frac > 0 && step > 0 && e.hp < e.maxHp) {
      const before = e.hp;
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * frac * (step / HIDDEN_BOSS.eatTime));
      const gained = e.hp - before;
      e.eatHealAcc = (e.eatHealAcc || 0) + gained;
      e.eatTick = (e.eatTick || 0) + dt;
      if (e.eatTick >= 0.22) {
        e.eatTick = 0;
        if (e.eatHealAcc >= 1) {
          spawnDamageNumber(e.x, e.y - e.r - 10, Math.round(e.eatHealAcc), '#8fe06a');
          e.eatHealAcc = 0;
        }
        if (e.eatX !== undefined) spawnParticles(e.eatX, e.eatY, '#8fe06a', 4);
      }
    }
    if (e.ruinT >= HIDDEN_BOSS.eatTime) {
      e.ruinState = ''; e.ruinT = 0; e.eatCd = HIDDEN_BOSS.eatCd;
      e.eatHealAcc = 0; e.eatTick = 0;
      spawnParticles(e.x, e.y, '#8fe06a', 14);
    }
    return;
  }
  if (e.ruinState === 'seekEat') {
    moveRuinToward(e, e.eatX, e.eatY, dt, 1.1);
    if (Math.hypot(e.eatX - e.x, e.eatY - e.y) <= HIDDEN_BOSS.eatRange) {
      e.ruinState = 'eat'; e.ruinT = 0; e.eatHealAcc = 0; e.eatTick = 0;
      spawnParticles(e.eatX, e.eatY, '#8a6a3a', 12);
    }
    return;
  }
  // 机制三：低血吞噬附近树木 / 树怪回血
  if (e.hp <= e.maxHp * HIDDEN_BOSS.eatThreshold && e.eatCd <= 0) {
    const pick = nearestEdible(e, HIDDEN_BOSS.seekRange);
    if (pick) {
      e.eatX = pick.x; e.eatY = pick.y; e.eatKind = pick.kind; e.eatFromBoss = pick.fromBoss;
      if (pick.kind === 'vine') pick.ref.state = 'dead'; else pick.ref.dead = true;
      e.ruinState = Math.hypot(pick.x - e.x, pick.y - e.y) <= HIDDEN_BOSS.eatRange ? 'eat' : 'seekEat';
      e.ruinT = 0; e.eatHealAcc = 0; e.eatTick = 0;
      spawnFloatText(e.x, e.y - e.r - 16, '吞噬！', '#8fe06a');
      return;
    }
  }
  // 机制一：拔树投掷（未苏醒） / 踢树（已苏醒）
  if (e.throwCd <= 0) {
    const tree = nearestTreeObstacle(e.x, e.y, HIDDEN_BOSS.throwRange);
    const tr = nearestKickableTreant(e.x, e.y, HIDDEN_BOSS.throwRange);
    if (tree || tr) {
      const useTree = tree && (!tr || Math.hypot(tree.x - e.x, tree.y - e.y) <= Math.hypot(tr.x - e.x, tr.y - e.y));
      const src = useTree ? tree : tr;
      const tgt = nearestSoldier(e.x, e.y) || target;
      e.ruinState = useTree ? 'throwWind' : 'kickWind';
      e.ruinT = 0;
      e.castX = tgt.x; e.castY = tgt.y;
      e.srcX = src.x; e.srcY = src.y;
      e.castKind = useTree ? 'ruinTree' : 'ruinKick';
      return;
    }
  }
  // 普通攻击：近身「枝鞭横扫」（前摇 0.5s、正前方扇形 135px；方向在起手时锁定，可绕背 / 走开躲避）
  const atkTarget = nearestSoldier(e.x, e.y) || target;
  const atkDist = atkTarget ? Math.hypot(atkTarget.x - e.x, atkTarget.y - e.y) : Infinity;
  if (e.atkCd <= 0 && atkDist <= HIDDEN_BOSS.atkRange) {
    e.ruinState = 'atkWind'; e.ruinT = 0;
    e.castDir = Math.atan2(atkTarget.y - e.y, atkTarget.x - e.x);
    return;
  }
  // 机制二：周期播撒种子
  const sownAlive = enemies.filter(o => !o.dead && o.fromBoss).length;
  if (e.seedCd <= 0 && ruinSeeds.length < 12 && sownAlive < HIDDEN_BOSS.seedAliveCap) {
    e.ruinState = 'seedWind'; e.ruinT = 0;
    return;
  }
  // 缓慢逼近玩家（没有场地限制、不绕圈）
  moveRuinToward(e, target.x, target.y, dt, 1);
}

// ---- 树林庇护 & 友方树怪 ----
function nearestForestAlly(x, y) {
  let best = null, bd = Infinity;
  for (const a of forestAllies) {
    if (a.hp <= 0) continue;
    const d = Math.hypot(a.x - x, a.y - y);
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}

function damageForestAlly(a, dmg) {
  if (!a || a.hp <= 0) return;
  a.hp -= dmg;
  spawnDamageNumber(a.x, a.y - a.r - 8, Math.round(dmg), '#ffb02e');
  if (a.hp <= 0) spawnParticles(a.x, a.y, '#4e7a3a', 14);
}

function nearForestTree(x, y, r) {
  for (const o of obstacles) if (!o.dead && o.type === 'tree' && (o.grow || 0) >= 1 && Math.hypot(o.x - x, o.y - y) <= r + o.r) return true;
  for (const a of forestAllies) if (a.hp > 0 && Math.hypot(a.x - x, a.y - y) <= r + a.r) return true;
  // V1.51 联动：藤蔓也算「树林」的一部分，站在藤蔓旁也能吃到树下回血
  for (const v of vines) if (v.state !== 'dead' && Math.hypot(v.x - x, v.y - y) <= r + 20) return true;
  return false;
}

// V1.62 树灵祝福：返回脚下最近的一棵树（须已长成、位于 treeSpiritNearR + 树半径内），没有则 null
function nearestTreeBless(x, y) {
  if (!treeSpiritBless) return null;
  let best = null, bd = Infinity;
  for (const o of obstacles) {
    if (o.dead || o.type !== 'tree' || (o.grow || 0) < 1) continue;
    const dx = o.x - x, dy = o.y - y;
    const lim = HIDDEN_BOSS.treeSpiritNearR + o.r;
    const d2 = dx * dx + dy * dy;
    if (d2 <= lim * lim && d2 < bd) { bd = d2; best = o; }
  }
  return best;
}
function nearTreeBless(x, y) { return !!nearestTreeBless(x, y); }

// V1.62 树灵祝福：玩家站在树旁时，以该树为中心的一圈敌人减速并持续受伤（每 0.5 秒 5 点）
function updateTreeSpiritAura(dt) {
  if (!treeSpiritBless) return;
  for (const p of players) {
    withCtx(p, () => {
      if (!soldiers.length) { p.treeSpiritTickT = 0; return; }
      const tree = nearestTreeBless(squad.x, squad.y);
      if (!tree) { p.treeSpiritTickT = 0; return; }
      p.treeSpiritTickT = (p.treeSpiritTickT || 0) + dt;
      let hitNow = false;
      if (p.treeSpiritTickT >= HIDDEN_BOSS.treeSpiritTick) {
        p.treeSpiritTickT -= HIDDEN_BOSS.treeSpiritTick;
        hitNow = true;
      }
      for (const e of enemies) {
        if (e.dead) continue;
        const dx = e.x - tree.x, dy = e.y - tree.y;
        const lim = HIDDEN_BOSS.treeSpiritAuraR + e.r;
        if (dx * dx + dy * dy > lim * lim) continue;
        e.treeSlowT = HIDDEN_BOSS.treeSpiritTick + 0.05;
        if (hitNow) hitEnemy(e, HIDDEN_BOSS.treeSpiritDmg, 0, 0, { noTreeBonus: true, quiet: true });
      }
    });
  }
}

function updateForestAllies(dt) {
  // V1.51：树灵不再按固定间隔自动苏醒 —— 改为沿用树怪的唤醒方式（站在树旁读条，见 awakenTree）
  // V1.54：树灵大幅加血，并改为「范围攻击」：靠近敌人后每 1s 震击自身周围 allyAtkR 内的所有敌人
  for (const a of forestAllies) {
    if (a.hp <= 0) continue;
    if (a.atkCd > 0) a.atkCd -= dt;
    if (a.slamT > 0) a.slamT = Math.max(0, a.slamT - dt);
    let best = null, bd = Infinity;
    for (const e of enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - a.x, e.y - a.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) continue;
    const reach = HIDDEN_BOSS.allyAtkR + best.r;
    if (bd > reach) {
      a.x += (best.x - a.x) / bd * HIDDEN_BOSS.allySpeed * dt;
      a.y += (best.y - a.y) / bd * HIDDEN_BOSS.allySpeed * dt;
    } else if (a.atkCd <= 0) {
      a.atkCd = HIDDEN_BOSS.allyAtkCd;
      a.slamT = 0.35;
      let hits = 0;
      for (const e of enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - a.x, e.y - a.y) > HIDDEN_BOSS.allyAtkR + e.r) continue;
        hitEnemy(e, HIDDEN_BOSS.allyDmg * enemyDmgScale(), 0, 0);
        hits++;
      }
      spawnParticles(a.x, a.y, '#8fe06a', 12);
      if (hits) shake = Math.min(8, shake + 1.2);
    }
  }
  forestAllies = forestAllies.filter(a => a.hp > 0);
}

function grantForestBless() {
  stats.forestBless = true;
  forestBlessed = true;
  const beforeMax = squadMaxHp;
  stats.maxHp = (stats.maxHp || 1) * HIDDEN_BOSS.blessHpMul;   // V1.55：×2 → ×1.5
  refreshSquadPool();
  squadHp = Math.min(squadMaxHp, squadHp + Math.max(0, squadMaxHp - beforeMax));
  spawnParticles(squad.x, squad.y, '#8fe06a', 30);
  spawnFloatText(squad.x, squad.y - 40, '树林庇护！', '#9be060');
}

function finishHiddenBossVictory() {
  hiddenBossActive = false;
  forestBlessing = false;          // 事件结束：「树林祝福」被胜利后的「树林庇护」取代
  showBanner('隐藏 BOSS 击败 · 获得「树林庇护」', 2.8);
  for (const o of enemies) if (!o.dead && o.fromBoss) enrageSownEnemy(o);
  grantForestBless();
  // V1.54：先暂停并展示获得了什么 buff / 效果，确认后再进入首领奖励
  if (!netRole) openForestBlessAnnounce();
  else openBossReward();
}

// 失智的毁灭树人被击败：只给一次 BOSS 奖励（没有「树林庇护」与友方树灵）
function finishMindlessVictory() {
  hiddenBossState = null;
  forestBlessing = false;
  showBanner('失智的毁灭树人 被击败！', 2.2);
  shake = Math.min(10, shake + 5);
  openBossReward();
}

// V1.54：隐藏 BOSS 事件消散（玩家靠「树林祝福」阵亡复活时）：
//   · 隐藏 BOSS（含失智体）直接消失，不走 killEnemy → 不给经验、首领奖励与击杀升级；
//   · 灰色树怪（bossMinion）继续留在场上；绿色树怪停下并逐渐变回树木（见 updateEnemies 的 revertT）；
//   · 未落地的种子 / 投掷物一并清掉，播种怪不再享受 BOSS 死后的狂暴。
function banishHiddenRuinEvent() {
  hiddenBossState = null;
  hiddenBossActive = false;
  hiddenGrowT = 0;
  ruinShots = [];
  ruinSeeds = [];
  let banished = null;
  for (const e of enemies) {
    if (!e.dead && e.type === 'boss' && e.kind === 'ruin') { e.dead = true; banished = e; }
  }
  if (banished) { spawnParticles(banished.x, banished.y, '#9aa59a', 26); shake = Math.min(12, shake + 5); }
  for (const e of enemies) {
    if (e.dead || e.type !== 'treant') continue;
    if (e.bossMinion) { e.conv = false; e.greyT = 1; e.fromBoss = false; continue; }
    e.conv = false; e.bossMinion = false; e.greyT = undefined; e.fromBoss = false;
    e.revertT = HIDDEN_BOSS.revertTime;
  }
  for (const e of enemies) if (!e.dead && e.fromBoss) { e.fromBoss = false; e.enraged = false; }
}

function tryHiddenBossRevive() {
  // V1.54：持有「树林祝福」时阵亡 → 原地复活（半血、1.2s 无敌），事件消散
  if (!forestBlessing || hiddenReviveUsed || forestBlessed) return false;
  hiddenReviveUsed = true;
  forestBlessing = false;
  banishHiddenRuinEvent();
  let revived = false;
  for (const p of players) {
    if (soldiersOf(p).length) continue;
    withCtx(p, () => {
      const wantCount = Math.max(1, CFG.soldierCount);   // V1.53：「增援 +1」卡已移除，复活固定回到初始小兵数
      while (soldiers.length < wantCount) soldiers.push(makeSoldier());
      refreshSquadPool();
      squadHp = Math.max(1, squadMaxHp * HIDDEN_BOSS.reviveFrac);
      squad.invulnT = Math.max(squad.invulnT || 0, 1.2);
      squadRootedT = 0; squad.cageT = 0; squad.netT = 0;
      revived = true;
    });
  }
  if (revived) {
    showBanner('树林祝福 · 复活！', 2.4);
    spawnParticles(squad.x, squad.y, '#8fe06a', 34);
    shake = Math.min(12, shake + 5);
  }
  return revived;
}

// ==================== V1.54 树林祝福 / 庇护：异变弹窗与 Buff 图标 ====================
const FOREST_BUFFS = {
  'forest-blessing': {
    name: '树林祝福',
    desc: '受到致死伤害时原地复活（半血、1.2 秒无敌，仅一次）；复活后隐藏 BOSS 消失（不给经验与奖励），灰色树怪留在场上，绿色树怪逐渐停下并重新变回树木。',
  },
  'tree-spirit-bless': {
    name: '树灵祝福',
    desc: '站在树旁（树缘 90px 内）：伤害 +5%（×1.05，特殊乘区，结算在其它乘区之后）；以该树为中心 140px 内敌人移速 ×0.65 并每 0.5 秒受到 5 点伤害；所有树木不再读条变身（不会苏醒为树怪）。',
  },
  'forest-shelter': {
    name: '树林庇护',
    desc: '血量上限 ×1.5；每 4 秒回复 0.3% 最大生命；站在树木 / 树灵 / 藤蔓旁每 2 秒再回复 0.3%；可在树旁唤醒友方树灵（上限 5，1600 血、3.5 秒唤醒、范围攻击；树灵随当前场景换色）。',
  },
  // V1.69 鲜血祭坛「血契」：高收益 + 副作用；同样进 Buff 图标条，暂停也能点开看详情
  'pact-lastStand': { name: '背水一战', desc: '受到致命伤害时触发（本局仅一次）：生命立刻锁定为 1，0.8 秒内免疫所有伤害，立刻击退周围所有敌人（Boss 受抗性影响，击退距离较短），期间全局伤害 +40%；0.8 秒后生命停留在 1。副作用：移速 -20%；触发瞬间清空护盾并 3 秒内不回复护盾；触发后 1.5 秒内无法回复生命。' },
  'pact-bloodrage': { name: '狂血', desc: '全局伤害 +30%。副作用：受到的所有伤害 +20%；治疗效果 -25%；拾取范围 -30%。' },
  'pact-glasscannon': { name: '玻璃大炮', desc: '枪械（武器子弹）伤害 +60%。副作用：最大生命上限 -15%；受到的所有伤害 +8%；移速 -5%；护盾恢复速度 -25%。' },
  'pact-grit': { name: '愈战愈勇', desc: '生命值越低，全局伤害越高：满血 ×1.0，生命每损失 1% 额外 +0.8%（空血 ×1.8）。副作用：易伤体质（受到伤害 +15%）；无法获得护盾（护盾上限 -100%）；无法获得无敌时间；后续不再出现护盾 / 受伤无敌类卡牌。' },
  'pact-bounty': { name: '赏金猎人', desc: '金币获取 +20%；木桶 / 箱子掉宝箱概率 20% → 35%、掉落金币 ×2；与商人交易 -20% 价格；本局每累计获得 1000 金币，全局伤害 +1%。副作用：每累计获得 2000 金币，受到伤害 +1%（易伤）。' },
  'pact-bloodbond': { name: '饮血体质', desc: '攻击命中获得额外 +10% 吸血（与嗜血同类相加）；生命值低于 20% 时进入「渴血」10 秒：本血契吸血加成翻倍（+20%）；10 秒内生命回到 70% 以上则避免虚弱，否则虚弱 5 秒（禁疗 + 受到伤害 +15%）；渴血每 60 秒最多触发一次。副作用：最大生命上限 -25%。' },
  // V1.86 新增血契
  'pact-beastmaster': { name: '兽王誓约', desc: '召唤物（镰刀 / 飞剑 / 雷电）伤害 +30%。副作用：武器伤害 -20%。' },
  'pact-pack': { name: '兽群血契', desc: '宠物伤害 +30%；宠物技能冷却 -10%。副作用：最大生命上限 -15%。' },
  'pact-bramble': { name: '荆棘血契', desc: '受到伤害时，对周围 70px 内敌人反弹该次伤害的 45%。副作用：治疗效果 -25%；最大生命上限 -10%。' },
  // V1.72：地形减益（站在泥沼 / 毒雾里时进入同一条 Buff 图标栏，点击看效果；离开地形即消失）
  'terrain-swamp': {
    name: '泥沼浅水',
    desc: '站在泥沼 / 浅水中：队伍移速 ×0.85（-15%）；普通敌人移速 ×0.65，首领 ×0.825。离开地形立即解除。',
  },
  'terrain-miasma': {
    name: '毒雾裂隙',
    desc: '站在毒雾 / 裂隙中：每 0.5 秒受到环境伤害（3 + 0.5×（波次-1）；护盾先吸收，不触发受击类效果）；敌人同样每 0.5 秒受伤（5 + 0.8×（波次-1），首领减半）。离开地形立即解除。',
  },
  // V1.74 场景变换 / 场景地形 / 玩家负面状态
  'scene-ember': { name: '余烬荒原', desc: '场景规则：玩家造成的点燃伤害 +20%；余烬裂缝会先预警 1.2 秒再喷发 0.9 秒（伤害 + 点燃）；火系小怪命中会灼烧你（每秒 2 + 0.3×（波次-1），最高 8/秒，持续 3 秒）。' },
  'scene-frost': { name: '霜雾冰原', desc: '场景规则：站在冰面上移速 +10%；雪系小怪命中会叠加霜寒减速（每层 -8%，最多 3 层，持续 3 秒），并有低概率冻住你（普通雪怪 3%~4%、精英 9%，持续 0.6 秒、内置冷却 7 秒）。' },
  'terrain-ember': { name: '余烬裂缝', desc: '站在余烬裂缝中：裂缝每 4.2 秒循环一次（1.2 秒预警红圈 → 0.9 秒喷发）。喷发期间每 0.5 秒受到环境伤害（3 + 0.35×（波次-1））并被点燃 3 秒。' },
  'terrain-ice': { name: '冰面', desc: '站在冰面上：队伍移速 ×1.10（+10%）。离开冰面立即解除。' },
  'player-burn': { name: '灼烧', desc: '持续掉血：每 0.5 秒受到灼烧伤害（每秒 2 + 0.3×（波次-1），最高 8/秒，持续 3 秒；刷新不叠层；护盾先吸收）。' },
  'player-frost': { name: '霜寒减速', desc: '每层移速 -8%，最多 3 层（-24%），持续 3 秒（再次命中刷新时长）。' },
  'player-freeze': { name: '冰冻', desc: '被冻住：0.6 秒内无法移动；冻结结束后有 7 秒内置冷却，期间不会被再次冻住。' },
  'player-sigil': { name: '弹幕符印', desc: '被弹幕者的奥术裂弹命中叠加符印（最多 3 层，持续 6 秒）：每层让裂弹绽开扇面更集中（-12% 散布）；叠满 3 层时在当前位置刻下符阵，0.8 秒后引爆（半径 72，12 点范围伤害，走出圈即可躲开）。' },
  'player-mimic': { name: '咬伤减速', desc: '被宝箱怪咬中叠加：每层移速 -8%，最多 4 层（-32%）；持续被咬会刷新 3 秒，停止被咬 3 秒后逐层掉落（每秒 1 层）。' },
  // V1.84 场景事件（当前场景事件进行中显示；详情由 buffLiveStatus 动态给出）
  'scene-event': { name: '场景事件', desc: '当前场景正在发生专属事件（余烬风暴 / 极地风暴 / 瘴气潮汐）：会周期性落下场景落点，并强化对应地形机制。' },
  // V1.79 短时天气 + 麻痹 / 引雷
  'weather-thunder': { name: '雷暴', desc: WEATHER_DEFS.thunder.desc },
  'weather-fog': { name: '浓雾', desc: WEATHER_DEFS.fog.desc },
  'weather-acid': { name: '酸雨', desc: WEATHER_DEFS.acid.desc },
  'weather-blood': { name: '血月', desc: WEATHER_DEFS.blood.desc },
  'weather-ember_rain': { name: '火星雨', desc: WEATHER_DEFS.ember_rain.desc },
  'weather-blizzard': { name: '暴风雪', desc: WEATHER_DEFS.blizzard.desc },
  'weather-spirit_wind': { name: '灵风', desc: WEATHER_DEFS.spirit_wind.desc },
  'player-paralyze': { name: '麻痹', desc: '被雷电麻痹：0.35 秒内无法移动，武器与宠物攻击计时暂停（召唤物 / 持续效果不受影响）；1.5 秒内置冷却；同时获得 6 秒「引雷」。' },
  'player-thunder': { name: '引雷', desc: '6 秒内落雷更倾向落在你附近（玩家候选权重 30 → 55，选中后 60% 落在 40~80px 内）。' },
};
function forestBuffIconSvg(id) {
  if (id === 'forest-blessing') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V9"/><path d="M12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/><path d="M12 15c0-3-2.5-5.5-6-5.5 0 3.5 2.5 5.5 6 5.5z"/><path d="M8.5 21h7"/></svg>';
  }
  if (id === 'tree-spirit-bless') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V11"/><path d="M12 13c-3.5 0-5.5-2-5.5-4.5C9 8.5 11 10 12 12c1-2 3-3.5 5.5-3.5C17.5 11 15.5 13 12 13z"/><circle cx="12" cy="7" r="2.2"/><path d="M8.5 21h7"/></svg>';
  }
  if (id === 'pact-lastStand') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z"/><path d="M12 8v5"/><circle cx="12" cy="16" r="1"/></svg>';
  }
  if (id === 'pact-bloodrage') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4 5 6.4 5 9.4A5 5 0 0 1 7 12.4C7 9.4 9 7 12 3z"/><path d="M9 12l2.5 2.5L16 9"/></svg>';
  }
  if (id === 'pact-glasscannon') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg>';
  }
  if (id === 'pact-grit') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V12"/><path d="M10 20V8"/><path d="M16 20V4"/><path d="M20 20H3"/></svg>';
  }
  if (id === 'pact-bounty') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7.5v9"/><path d="M14.8 9.6c-.6-.8-1.6-1.2-2.8-1.2-1.6 0-2.7.8-2.7 2s1 1.7 2.7 2.1c1.7.4 2.8 1 2.8 2.2s-1.2 1.9-2.8 1.9c-1.3 0-2.4-.5-3-1.4"/></svg>';
  }
  if (id === 'pact-bloodbond') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4 5 6.4 5 9.4A5 5 0 0 1 7 12.4C7 9.4 9 7 12 3z"/><path d="M8 12.4h2.1l1.2-2.4 1.8 4.8 1.2-2.4H16"/></svg>';
  }
  if (id === 'pact-beastmaster') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17l4-1 3-3"/><path d="M20 17l-4-1-3-3"/><path d="M12 4l2.6 5.4L20 10l-4 4 1 5.6-5-2.8-5 2.8 1-5.6-4-4 5.4-.6z"/></svg>';
  }
  if (id === 'pact-pack') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="4.2"/><path d="M5 8l1.8 2.6M19 8l-1.8 2.6M8 20c1.2-1.8 2.4-2.6 4-2.6s2.8.8 4 2.6"/><circle cx="10.4" cy="12.4" r=".8"/><circle cx="13.6" cy="12.4" r=".8"/></svg>';
  }
  if (id === 'pact-bramble') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V6"/><path d="M12 10l-4-3M12 14l4-3M12 18l-3 2M12 8l3-2"/><path d="M8 6l1.5 2.2M16 7l-1.5 2"/></svg>';
  }
  // V1.72：地形减益图标（泥沼：水波 + 气泡；毒雾：毒云 + 滴落）
  if (id === 'terrain-swamp') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 6 0"/><path d="M3 13.5c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 6 0"/><path d="M4 18h16"/><path d="M9 6c0-1.2 1.2-1.8 1.2-3M15 6c0-1.2 1.2-1.8 1.2-3"/></svg>';
  }
  if (id === 'terrain-miasma') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 15.5h11a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.5-1.2A3.8 3.8 0 0 0 6.5 15.5z"/><path d="M9 18.5l-.8 2M12.5 18.5l-.8 2M16 18.5l-.8 2"/></svg>';
  }
  // V1.74 场景 / 场景地形 / 玩家负面状态图标
  if (id === 'scene-ember' || id === 'player-burn') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4 5 6.4 5 9.4A5 5 0 0 1 7 12.4C7 9.4 9 7 12 3z"/><path d="M12 11c1.4 1.7 2.1 2.8 2.1 4a2.1 2.1 0 0 1-4.2 0c0-1.2.7-2.3 2.1-4z"/></svg>';
  }
  if (id === 'scene-frost' || id === 'player-frost') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M9.5 4l2.5 2 2.5-2M9.5 20l2.5-2 2.5 2"/></svg>';
  }
  if (id === 'player-freeze') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8l7-4 7 4v8l-7 4-7-4z"/><path d="M12 8v8M8.5 10l7 4M15.5 10l-7 4"/></svg>';
  }
  if (id === 'player-sigil') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z"/><circle cx="12" cy="12" r="3.4"/><path d="M12 8.6v6.8M8.6 12h6.8"/></svg>';
  }
  if (id === 'player-mimic') {
    // V1.78 咬伤：上下两排锯齿 + 中间咬痕
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7l3 4 2.5-4 2.5 4 2.5-4 2.5 4L20 7"/><path d="M4 17l3-4 2.5 4 2.5-4 2.5 4 2.5-4L20 17"/><path d="M10 12h4"/></svg>';
  }
  // V1.79 天气 / 麻痹 / 引雷
  if (id === 'weather-thunder') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 13.5h10a3.4 3.4 0 0 0 .4-6.8 5 5 0 0 0-9.3-1.1A3.7 3.7 0 0 0 6.5 13.5z"/><path d="M13 9l-3.5 6h3l-1 5 4.5-7h-3z"/></svg>';
  }
  if (id === 'weather-fog') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M6 12h13M4 16h15M7 20h10"/><path d="M8 5c1-1 2-1 3 0s2 1 3 0"/></svg>';
  }
  if (id === 'weather-acid') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4 5 6.4 5 9.4A5 5 0 0 1 7 12.4C7 9.4 9 7 12 3z"/><circle cx="10.5" cy="14" r="1.4"/><circle cx="14" cy="16.5" r="1"/></svg>';
  }
  if (id === 'weather-blood') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 3.5a8.5 8.5 0 1 0 5 13.8A7.2 7.2 0 0 1 15.5 3.5z"/><circle cx="8" cy="15" r="1.5"/></svg>';
  }
  if (id === 'weather-ember_rain') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4l1.6 3.2L6 9.5M15 5l1.4 2.8L13 10.5"/><path d="M12 12c2.8 3.2 4.4 5 4.4 7A4.4 4.4 0 0 1 7.6 19c0-2 1.6-3.8 4.4-7z"/></svg>';
  }
  if (id === 'weather-blizzard') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><circle cx="12" cy="12" r="2"/></svg>';
  }
  if (id === 'weather-spirit_wind') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 13h15a3 3 0 1 1-3 3"/><path d="M5 18h7"/></svg>';
  }
  if (id === 'player-paralyze') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L5 13h6l-1 9 8-12h-6z"/><path d="M4 5v4M20 15v4"/></svg>';
  }
  if (id === 'player-thunder') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" stroke-dasharray="3 3"/><path d="M13 6l-4 6h3l-1 6 5-7h-3z"/></svg>';
  }
  if (id === 'terrain-ember') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19l5-8 4 4 4-9 5 13z"/><path d="M10 15l2-3 2 3"/></svg>';
  }
  if (id === 'terrain-ice') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 6-7 12-7-12z"/><path d="M5 9h14M12 3v18"/></svg>';
  }
  if (id === 'scene-event') {
    // V1.84 场景事件：旋风 + 落点
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7c4-2 10-2 14 0s4 4 1 5"/><path d="M5 13c3 1 7 1 10 0"/><path d="M8 17c2 1 5 1 7 0"/><path d="M12 2v3M9.5 3.5L12 5l2.5-1.5"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l6 3.8v5.2c0 4-2.5 6.6-6 8-3.5-1.4-6-4-6-8V6.8z"/><path d="M12 8v7M9.5 11.5h5"/></svg>';
}
function activeForestBuffs() {
  const list = [];
  if (forestBlessing) list.push('forest-blessing');
  if (treeSpiritBless) list.push('tree-spirit-bless');
  if (forestBlessed) list.push('forest-shelter');
  const pacts = (squad && squad.altarPacts) || {};
  for (const def of ALTAR_PACTS) if (pacts[def.id]) list.push('pact-' + def.id);
  // V1.74：当前场景（非森林才显示，避免默认场景也占一格）
  if (sceneId === 'ember') list.push('scene-ember');
  else if (sceneId === 'frost') list.push('scene-frost');
  if (sceneEventId) list.push('scene-event');   // V1.84：当前场景事件
  if (weatherId) list.push('weather-' + weatherId);   // V1.79：当前短时天气
  // V1.72：地形减益（当前生效玩家脚下踩到的地形；离开即消失）
  const tIn = activePlayer && activePlayer.terrainIn;
  if (tIn && TERRAIN_DEFS[tIn]) list.push('terrain-' + tIn);
  // V1.74：玩家负面状态（灼烧 / 霜寒 / 冰冻）
  if (squad) {
    if ((squad.freezeT || 0) > 0) list.push('player-freeze');
    if ((squad.burnT || 0) > 0) list.push('player-burn');
    if ((squad.frostT || 0) > 0 && (squad.frostStacks || 0) > 0) list.push('player-frost');
    if ((squad.mimicStacks || 0) > 0) list.push('player-mimic');
    if ((squad.barrageSigil || 0) > 0) list.push('player-sigil');
    if ((squad.paralyzeT || 0) > 0) list.push('player-paralyze');   // V1.79
    if ((squad.thunderMarkT || 0) > 0) list.push('player-thunder');
  }
  return list;
}
// V1.70：血契类 Buff 的实时状态（图标角标 + 详情状态条）。
//   state：'active' 锁血中 / 'cooling' 冷却中 / 'ready' 已就绪 / 'up' 正收益 / 'down' 负收益。
//   纯 UI 读取（只读世界），不推进任何计时。
function buffLiveStatus(id) {
  if (!squad || !stats) return null;
  if (id === 'pact-lastStand') {
    if ((squad.lastStandT || 0) > 0) {
      return { badge: Math.ceil(squad.lastStandT) + 's', state: 'active',
        line: `锁血中：剩余约 ${Math.ceil(squad.lastStandT)} 秒（免疫伤害 · 全局伤害 +${Math.round((LAST_STAND.dmgMul - 1) * 100)}%）` };
    }
    if (squad.lastStandUsed) {
      return { badge: '已用', state: 'used', line: '本局已发动（一次性保命已用完），仍承受移速 / 禁疗等副作用' };
    }
    return { badge: '就绪', state: 'ready', line: '已就绪：下一次受到致命伤害时触发（本局仅一次）' };
  }
  if (id === 'pact-bloodrage') {
    return { badge: '+30%', state: 'up', line: '已生效：全局伤害 +30%' };
  }
  if (id === 'pact-glasscannon') {
    const m = stats.gunDamageMul || 1.6;
    const pct = Math.round((m - 1) * 100);
    return { badge: '+' + pct + '%', state: 'up', line: `已生效：枪械伤害 +${pct}%` };
  }
  if (id === 'pact-grit') {
    const ratio = squadMaxHp > 0 ? Math.max(0, Math.min(1, squadHp / squadMaxHp)) : 1;
    const m = GRIT_PACT.base + GRIT_PACT.perMissing * (1 - ratio);
    const pct = Math.round((m - 1) * 100);
    return { badge: (pct >= 0 ? '+' : '') + pct + '%', state: pct > 0 ? 'up' : 'down',
      line: `当前生命 ${Math.round(ratio * 100)}% → 全局伤害 ${pct >= 0 ? '+' : ''}${pct}%（空血最高 +${Math.round(GRIT_PACT.perMissing * 100)}%）；易伤体质 +${Math.round(GRIT_PACT.vuln * 100)}%，无法获得护盾 / 无敌` };
  }
  if (id === 'pact-bloodbond') {
    const base = Math.round(BLOODBOND_PACT.leech * 100);
    const low = Math.round(BLOODBOND_PACT.thirstHp * 100);
    const goal = Math.round(BLOODBOND_PACT.goalHp * 100);
    const tDur = Math.round(BLOODBOND_PACT.thirstDur);
    if ((squad.thirstT || 0) > 0) {
      return { badge: '+' + base * 2 + '%', state: 'active',
        line: `渴血中：剩余 ${Math.ceil(squad.thirstT)} 秒，吸血 +${base * 2}%；期间生命回到 ${goal}% 以上可避免虚弱（否则虚弱 ${BLOODBOND_PACT.weakDur} 秒）` };
    }
    if ((squad.weakT || 0) > 0) {
      return { badge: '虚弱', state: 'debuff', debuff: true,
        line: `虚弱中：剩余 ${Math.ceil(squad.weakT)} 秒，无法回复生命且受到伤害 +${Math.round(BLOODBOND_PACT.weakVuln * 100)}%` };
    }
    return { badge: '+' + base + '%', state: 'up',
      line: `已生效：吸血 +${base}%；生命低于 ${low}% 触发渴血（吸血翻倍 ${tDur} 秒，${tDur} 秒内未回到 ${goal}% 则虚弱 ${BLOODBOND_PACT.weakDur} 秒）`
        + ((squad.thirstCd || 0) > 0 ? `；触发冷却剩余 ${Math.ceil(squad.thirstCd)} 秒` : '') };
  }
  if (id === 'pact-bounty') {
    const d = Math.round(bountyDmgBonus() * 100);
    const v = Math.round(bountyVulnBonus() * 100);
    return { badge: '+' + d + '%', state: 'up',
      line: `累计金币 ${Math.floor(runCoinsEarned)} → 全局伤害 +${d}% / 受到伤害 +${v}%（易伤）；金币 +20% · 商人 -20%` };
  }
  // V1.86 新增血契的实时状态
  if (id === 'pact-beastmaster') {
    return { badge: '+30%', state: 'up', line: '已生效：召唤物伤害 +30%；武器伤害 -20%' };
  }
  if (id === 'pact-pack') {
    return { badge: '+30%', state: 'up', line: '已生效：宠物伤害 +30%、宠物技能冷却 -10%；最大生命上限 -15%' };
  }
  if (id === 'pact-bramble') {
    return { badge: '反伤', state: 'up', line: `已生效：受到伤害时对周围 ${THORNS_RADIUS}px 内敌人反弹 45%；治疗 -25% / 最大生命 -10%` };
  }
  // V1.72：地形减益的实时状态（配色走 debuff，不套血契的红色样式）
  if (id === 'terrain-swamp') {
    const d = TERRAIN_DEFS.swamp;
    return { badge: '-' + Math.round((1 - d.movePlayer) * 100) + '%', state: 'debuff', debuff: true,
      line: `当前处于泥沼浅水：队伍移速 ×${d.movePlayer}（-${Math.round((1 - d.movePlayer) * 100)}%）；普通敌人 ×${d.moveEnemy}，首领 ×${d.moveBoss}` };
  }
  if (id === 'terrain-miasma') {
    const w = Math.max(1, wave || 1);
    const dmg = Math.round((TERRAIN_DEFS.miasma.playerBase + TERRAIN_DEFS.miasma.playerPerWave * (w - 1)) * 10) / 10;
    const edmg = Math.round((TERRAIN_DEFS.miasma.enemyBase + TERRAIN_DEFS.miasma.enemyPerWave * (w - 1)) * 10) / 10;
    return { badge: '-' + dmg, state: 'debuff', debuff: true,
      line: `当前处于毒雾裂隙：每 ${TERRAIN_DEFS.miasma.tick} 秒受到 ${dmg} 点伤害（第 ${w} 波，护盾先吸收）；敌人每跳 ${edmg}（首领减半）` };
  }
  // V1.74：场景 / 场景地形 / 玩家负面状态实时状态
  if (id === 'scene-ember') {
    return { badge: '火', state: 'up', line: `当前场景：余烬荒原。${SCENE_DEFS.ember.rule}；掉落倾向 · ${sceneDropBias().name}（${sceneDropBias().desc}）` };
  }
  if (id === 'scene-frost') {
    return { badge: '冰', state: 'up', line: `当前场景：霜雾冰原。${SCENE_DEFS.frost.rule}；掉落倾向 · ${sceneDropBias().name}（${sceneDropBias().desc}）` };
  }
  if (id === 'scene-event') {
    const ev = sceneEventDef();
    if (!ev || ev.id !== sceneEventId) return null;
    return { badge: Math.ceil(sceneEventT) + 's', state: 'debuff', debuff: true,
      line: `场景事件 · ${ev.name}（剩余 ${Math.max(0, sceneEventT).toFixed(1)} 秒）：${ev.desc}` };
  }
  if (id === 'terrain-ember') {
    const t = playerTerrainAt('ember');
    const ph = t ? emberEruptPhase(t) : 0;
    const w = Math.max(1, wave || 1);
    const dmg = Math.round((TERRAIN_DEFS.ember.playerBase + TERRAIN_DEFS.ember.playerPerWave * (w - 1)) * 10) / 10;
    return { badge: ph === 2 ? '喷发' : (ph === 1 ? '预警' : '平静'), state: ph === 2 ? 'down' : 'debuff', debuff: true,
      line: `当前站在余烬裂缝中：${ph === 2 ? '喷发中！' : (ph === 1 ? '预警中（约 1 秒后喷发）' : '平静')}；喷发时每 0.5 秒受到 ${dmg} 点伤害并被点燃 3 秒` };
  }
  if (id === 'terrain-ice') {
    return { badge: '+10%', state: 'up', line: '当前站在冰面：队伍移速 +10%' };
  }
  if (id === 'player-burn') {
    const dps = Math.round(squad.burnDps || 0);
    return { badge: '-' + Math.max(1, dps) + '/s', state: 'debuff', debuff: true,
      line: `灼烧中：剩余 ${Math.ceil(squad.burnT || 0)} 秒，每秒受到 ${dps} 点伤害（每 0.5 秒结算一次，护盾先吸收；刷新不叠层）` };
  }
  if (id === 'player-frost') {
    const pct = Math.round((1 - playerSlowMul()) * 100);
    return { badge: '-' + pct + '%', state: 'debuff', debuff: true,
      line: `霜寒减速：${squad.frostStacks || 0} 层（移速 -${pct}%），剩余 ${Math.ceil(squad.frostT || 0)} 秒` };
  }
  if (id === 'player-freeze') {
    return { badge: Math.max(0, squad.freezeT || 0).toFixed(1) + 's', state: 'debuff', debuff: true,
      line: `被冻住：剩余 ${Math.max(0, squad.freezeT || 0).toFixed(1)} 秒无法移动；冻结冷却剩余 ${Math.ceil(squad.freezeCd || 0)} 秒` };
  }
  if (id === 'player-sigil') {
    const st = squad.barrageSigil || 0;
    return { badge: '×' + st, state: 'debuff', debuff: true,
      line: `弹幕符印 ${st}/${BARRAGE_MECH.sigilMax} 层，剩余 ${Math.ceil(squad.barrageSigilT || 0)} 秒；叠满 ${BARRAGE_MECH.sigilMax} 层会引爆符阵（0.8 秒后可走出圈躲避）` };
  }
  if (id === 'player-mimic') {
    const st = squad.mimicStacks || 0;
    const pct = Math.round(st * MIMIC_CFG.slowPct * 100);
    return { badge: '-' + pct + '%', state: 'debuff', debuff: true,
      line: `咬伤 ${st}/${MIMIC_CFG.stackMax} 层（移速 -${pct}%）；${Math.ceil(squad.mimicSlowT || 0)} 秒内不再被咬开始逐层掉落` };
  }
  // V1.79 天气 / 麻痹 / 引雷
  if (id.startsWith('weather-')) {
    const wid = id.slice(8);
    const def = WEATHER_DEFS[wid];
    if (!def || weatherId !== wid) return null;
    let line = `当前天气：${def.name}，剩余约 ${Math.ceil(weatherT)} 秒（随时可能提前结束）`;
    if (wid === 'acid') line += acidWeakOn() ? '；你正站在酸池中（虚弱：伤害 -10% / 治疗 -30% / 护盾恢复 -40%）' : '；站在酸池内会陷入虚弱';
    if (wid === 'spirit_wind') line += `；当前风向 ${Math.round(((weatherWindAng || 0) * 180 / Math.PI + 360) % 360)}°`;
    return { badge: Math.ceil(weatherT) + 's', state: 'debuff', debuff: true, line };
  }
  if (id === 'player-paralyze') {
    return { badge: Math.max(0, squad.paralyzeT || 0).toFixed(1) + 's', state: 'debuff', debuff: true,
      line: `麻痹中：剩余 ${Math.max(0, squad.paralyzeT || 0).toFixed(2)} 秒无法移动 / 武器与宠物暂停；内置冷却剩余 ${Math.max(0, squad.paralyzeCd || 0).toFixed(1)} 秒` };
  }
  if (id === 'player-thunder') {
    return { badge: '引雷', state: 'debuff', debuff: true,
      line: `引雷：剩余 ${Math.ceil(squad.thunderMarkT || 0)} 秒，落雷更倾向落在你附近（权重 30 → 55）` };
  }
  return null;
}
let announceAction = null;
function showAnnounce({ eyebrow, title, lines, buffId, action }) {
  const ov = document.getElementById('announce');
  if (!ov) { if (action) action(); return; }
  const ey = document.getElementById('announce-eyebrow');
  const tt = document.getElementById('announce-title');
  const bd = document.getElementById('announce-body');
  const bf = document.getElementById('announce-buff');
  if (ey) ey.textContent = eyebrow || 'NOTICE';
  if (tt) tt.textContent = title || '';
  if (bd) bd.innerHTML = (lines || []).map(l => `<p>${l}</p>`).join('');
  const buff = buffId ? FOREST_BUFFS[buffId] : null;
  if (bf) {
    bf.innerHTML = buff
      ? `<div class="announce-buff-card"><span class="buff-ico">${forestBuffIconSvg(buffId)}</span><div><strong>获得「${buff.name}」</strong><p>${buff.desc}</p></div></div>`
      : '';
  }
  announceAction = action || null;
  setState('announce');
  sfxLevelup();
}
function confirmAnnounce() {
  if (state !== 'announce') return;
  const act = announceAction;
  announceAction = null;
  setState('playing');
  last = performance.now();
  fpsAccum = 0;
  resumeT = 0;              // 确认后直接继续，不设倒计时
  if (act) act();
  syncBuffBar();
}
function openHiddenBossAnnounce(mutationMsg) {
  showAnnounce({
    eyebrow: 'WORLD MUTATION',
    title: '异变 · 隐藏 BOSS「毁灭树人」',
    lines: [
      mutationMsg || '异变：所有树木开始苏醒……',
      '场上树木数量已锁定：诞生期间不再长出新树，已有树木也不会自行消失。树怪会主动向一处汇聚，聚齐 5 只后开始一只一只融合，最终诞生「毁灭树人」；汇聚中若场上树怪不足 5 只则诞生失败，改为发放首领奖励并获得「树灵祝福」。战斗期间不再刷出小怪，每 5 秒会长出一棵新树（长成 10 秒后自动苏醒）。',
    ],
    buffId: 'forest-blessing',
  });
}
function openForestBlessAnnounce() {
  showAnnounce({
    eyebrow: 'VICTORY',
    title: '隐藏 BOSS 已击败',
    lines: ['毁灭树人倒下了，森林恢复了平静。你获得了新的力量：'],
    buffId: 'forest-shelter',
    action: () => openBossReward(),
  });
}
function openTreeSpiritAnnounce() {
  showAnnounce({
    eyebrow: 'EVENT FAILED',
    title: '树怪汇聚失败',
    lines: ['场上树怪不足 5 只，毁灭树人未能诞生。森林的意志化作了新的祝福：', '确认后将发放一次首领奖励。'],
    buffId: 'tree-spirit-bless',
    action: () => openBossReward(),
  });
}
// V1.68：局内信息条（Buff / Boss 词条）的可见状态 —— 对局中 + 暂停；暂停时仍可点开看详情。
//   后续新增的「类似信息条」统一用这个判据，保证暂停期间也能查看。
function runInfoVisible() { return state === 'playing' || state === 'paused'; }
// 屏幕上的 Buff 图标条（V1.54）：点击图标显示 / 收起具体效果
let lastBuffSig = '';
let buffDetailId = '';
let buffBarRef = null, buffIconsRef = null, buffDetailRef = null, lastBuffDetailKey = null;
function syncBuffBar() {
  // V1.59：缓存元素引用；详情只在目标变化时写 innerHTML / class，避免每帧触发布局
  if (!buffBarRef) {
    buffBarRef = document.getElementById('buff-bar');
    buffIconsRef = document.getElementById('buff-icons');
    buffDetailRef = document.getElementById('buff-detail');
  }
  const bar = buffBarRef;
  if (!bar) return;
  const active = runInfoVisible() ? activeForestBuffs() : [];
  const sig = active.join(',');
  if (sig !== lastBuffSig) {
    lastBuffSig = sig;
    if (buffIconsRef) {
      buffIconsRef.innerHTML = active.map(id => {
        const b = FOREST_BUFFS[id];
        return `<button type="button" class="buff-btn${id === buffDetailId ? ' active' : ''}" data-buff="${id}" title="${b.name}" aria-label="${b.name}">${forestBuffIconSvg(id)}<i class="buff-badge"></i></button>`;
      }).join('');
    }
    if (!active.includes(buffDetailId)) buffDetailId = '';
    bar.classList.toggle('hidden', active.length === 0);
  }
  // V1.70：血契类 Buff 的实时状态（角标 / 高亮 / 冷却置灰）；只更新变化的部分，避免每帧重排
  if (buffIconsRef) {
    const btns = buffIconsRef.children;
    for (let i = 0; i < btns.length; i++) {
      const btn = btns[i];
      const id = btn.dataset.buff;
      const live = buffLiveStatus(id);
      const st = live ? live.state : '';
      if (btn.dataset.buffState !== st) {
        btn.dataset.buffState = st;
        const isDebuff = !!(live && live.debuff);
        btn.classList.toggle('pact', !!live && !isDebuff);
        btn.classList.toggle('debuff', isDebuff);
        btn.classList.toggle('live', st === 'active');
        btn.classList.toggle('cooling', st === 'cooling');
        btn.classList.toggle('used', st === 'used');
      }
      const on = id === buffDetailId;
      if (btn.classList.contains('active') !== on) btn.classList.toggle('active', on);
      const badge = btn.lastElementChild;
      if (badge && badge.classList.contains('buff-badge')) {
        const txt = live ? live.badge : '';
        if (badge.textContent !== txt) badge.textContent = txt;
      }
    }
  }
  const detail = buffDetailRef;
  if (detail) {
    const b = buffDetailId && active.includes(buffDetailId) ? FOREST_BUFFS[buffDetailId] : null;
    const live = b ? buffLiveStatus(buffDetailId) : null;
    const key = b ? buffDetailId + '|' + (live ? live.state + '|' + live.line : '') : '';
    if (key !== lastBuffDetailKey) {
      lastBuffDetailKey = key;
      if (b) detail.innerHTML = `<strong>${b.name}</strong>`
        + (live ? `<p class="buff-state ${live.state}">${live.line}</p>` : '')
        + `<p>${b.desc}</p>`;
      detail.classList.toggle('hidden', !b);
    }
  }
}
function toggleBuffDetail(id) {
  if (!FOREST_BUFFS[id]) return;
  buffDetailId = buffDetailId === id ? '' : id;
  lastBuffSig = '';       // 强制重建图标，刷新选中态
  syncBuffBar();
}
