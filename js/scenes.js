// ==================== 场景系统：地形 · 场景变换 · 场景事件 · 短时天气 · 场景 Boss（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：地形（initTerrains / addSceneTerrains / 玩家脚下落点判定与负面状态）、场景换场（applySceneShift / maybeSceneShiftOnWave /
//      sceneFloraPalette）、场景事件（startSceneEvent / updateSceneEvent）、短时天气与天气元素（startWeather / updateWeather /
//      spawnWeatherMob / weatherPickSpot 等）、场景 Boss（熔核巨像 / 霜牙领主：updateSceneBoss / triggerSceneBurst 等）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：场景 / 天气 / 场景 Boss 的数值表都在 js/data.js（SCENE_CFG / WEATHER_CFG / SCENE_BOSS_CFG 等）；
//      天气与场景的绘制函数仍在 js/game.js 的渲染区（drawWeatherLayer / drawWeatherZones / drawSceneLayer / drawSceneEventLayer 等）。

// ==================== 地形（V1.64） ====================
// 单地图混合地貌：泥沼/浅水（敌我同减速，敌人减得更多） + 毒雾/裂隙（敌我同受伤，敌人更高）。
//   地形是静态地图层：用本局种子派生一条独立的确定性随机序列生成，不消耗 rngWorld / rngCombat，
//   因此不会改变既有「同种子 → 同一局」的刷怪与战斗结果；联机两边按同一种子生成同一张地形。
function terrainRand(seed, i) {
  const x = Math.sin((seed + i * 127.1) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
const TERRAIN_SCENE_TYPES = { forest: ['swamp', 'miasma'], ember: ['ember'], frost: ['ice'] };   // V1.83：每个场景往地图上「补」哪些地形
function initTerrains(seedOverride) {
  terrains = [];
  addSceneTerrains(seedOverride);
}
// V1.83 地形保留：换场不再清空整张地图的地形（旧版会把森林的泥沼 / 毒雾全抹掉、换成新场景地形）。
//   现在保留已有地形（沼泽、毒雾、余烬裂缝、冰面都在），只把当前场景的地形补进来 —— 各类型按 countMax 封顶，不会无限堆叠。
//   种子 = 本局种子 ^ 场景盐 ^ 换场计数（联机两端按同样的种子 + 同样的换场次数 → 同一份地形）。
function addSceneTerrains(seedOverride) {
  const seed = ((seedOverride === undefined ? runSeed : seedOverride) >>> 0);
  const salt = SCENE_CFG.salts[sceneId] || SCENE_CFG.salts.forest;
  const shift = sceneShiftCount | 0;
  const local = mulberry32((shift === 0 ? (seed ^ salt) : (seed ^ salt ^ Math.imul(shift, 0x9e3779b1))) >>> 0);
  const rnd = () => local();
  const spawnX = squad ? squad.x : WORLD.w / 2;
  const spawnY = squad ? squad.y : WORLD.h / 2;
  const place = (type) => {
    const def = TERRAIN_DEFS[type];
    const existing = terrains.filter(t => t.type === type).length;
    let count = Math.min(def.countMin + Math.floor(rnd() * (def.countMax - def.countMin + 1)), Math.max(0, def.countMax - existing));
    let guard = 0;
    while (count > 0 && guard++ < 200) {
      const r = def.rMin + rnd() * (def.rMax - def.rMin);
      const margin = r + 70;
      let x, y;
      if (rnd() < 0.55) {
        const a = rnd() * Math.PI * 2;
        const d = 260 + rnd() * 620;
        x = spawnX + Math.cos(a) * d;
        y = spawnY + Math.sin(a) * d;
      } else {
        x = margin + rnd() * (WORLD.w - margin * 2);
        y = margin + rnd() * (WORLD.h - margin * 2);
      }
      x = Math.max(margin, Math.min(WORLD.w - margin, x));
      y = Math.max(margin, Math.min(WORLD.h - margin, y));
      if (Math.hypot(x - spawnX, y - spawnY) < r + 180) continue;      // 出生点安全区：不把玩家直接放进地形
      if (terrains.some(t => Math.hypot(t.x - x, t.y - y) < t.r + r + 60)) continue;   // 地形之间不重叠、留出缓冲
      terrains.push({ type, x: Math.round(x), y: Math.round(y), r: Math.round(r), seed: Math.floor(rnd() * 1e6) });
      count--;
    }
  };
  const types = TERRAIN_SCENE_TYPES[sceneId] || TERRAIN_SCENE_TYPES.forest;
  for (const type of types) place(type);
  terrainCache = null;
}
// 玩家是否站在某类地形内（返回命中的地形块；不给 type 则返回任意地形）
function terrainAt(x, y, type) {
  if (!terrains.length) return null;
  for (let i = 0; i < terrains.length; i++) {
    const t = terrains[i];
    if (type && t.type !== type) continue;
    const dx = x - t.x, dy = y - t.y;
    if (dx * dx + dy * dy <= t.r * t.r) return t;
  }
  return null;
}
// V1.77：玩家地形判定统一用「脚底落点」——角色绘制以身体中心为原点，脚底在下方约 0.95×绘制半径处。
// 之前用身体中心判毒雾 / 余烬 / 泥沼 / 冰面，会出现「看着人已经在圈外了还在掉血 / 减速」的错位。
function playerFootPos() {
  return { x: squad.x, y: squad.y + charRadius() * 0.95 };
}
function playerTerrainAt(type) {
  const p = playerFootPos();
  return terrainAt(p.x, p.y, type);
}
function terrainPlayerMoveMul() {
  if (!terrains.length) return 1;
  const t = playerTerrainAt();
  if (!t) return 1;
  const d = TERRAIN_DEFS[t.type];
  return d && d.movePlayer !== undefined ? d.movePlayer : 1;
}
function terrainEnemyMoveMul(e) {
  if (!terrains.length) return 1;
  const t = terrainAt(e.x, e.y);
  if (!t) return 1;
  const d = TERRAIN_DEFS[t.type];
  if (!d || d.moveEnemy === undefined) return 1;
  return e.type === 'boss' ? (d.moveBoss === undefined ? d.moveEnemy : d.moveBoss) : d.moveEnemy;
}
// V1.74 余烬裂缝喷发相位：0 平静 / 1 预警（1.2s 红圈）/ 2 喷发（0.9s，伤害 + 点燃）
function emberEruptPhase(t, now) {
  const d = TERRAIN_DEFS.ember;
  if (!t || t.type !== 'ember' || !d || !d.cycle) return 0;
  // V1.84 余烬风暴：裂缝循环加速（4.2s → 2.52s），逻辑与渲染共用同一相位
  const cycle = d.cycle * (sceneEventId === 'ember_storm' ? SCENE_EVENT_CFG.ember.emberCycleMul : 1);
  const off = terrainRand((t.seed || 1) >>> 0, 7) * cycle;
  const c = (((now === undefined ? gameTime : now) + off) % cycle + cycle) % cycle;
  if (c < d.warn) return 1;
  if (c < d.warn + d.erupt) return 2;
  return 0;
}
// 环境伤害（对敌人）：不走 hitEnemy，因此不触发易伤 / 吸血 / 火球 / 闪电等命中类效果；护盾仍先吸收
function applyTerrainEnemyDamage(e, dmg) {
  if (e.shieldMax > 0 && e.shield > 0) {
    const absorb = Math.min(e.shield, dmg);
    e.shield -= absorb;
    e.shieldRegenT = CFG.shieldRegenDelay;
    dmg -= absorb;
    if (dmg <= 0) {
      spawnDamageNumber(e.x, e.y - e.r - 12, absorb, '#7fd8ff');
      return;
    }
  }
  e.hp -= dmg;
  spawnDamageNumber(e.x, e.y - e.r, dmg, '#d6a8ff');
  if (e.hp <= 0) killEnemy(e);
}

// ==================== V1.74 场景变换 / 玩家负面状态 ====================
function sceneDef(id) { return SCENE_DEFS[id] || SCENE_DEFS.forest; }
// V1.75：场景元素全局规则（余烬：火伤 / 火持续时间 +20%；冰原：冰伤 / 冰持续时间 +20%；敌我同享）
function sceneElem() { return sceneId === 'ember' ? 'fire' : (sceneId === 'frost' ? 'ice' : ''); }
function sceneElemDmgMul(elem) {
  const r = SCENE_ELEM_RULES[sceneId];
  return (r && elem && r.elem === elem) ? r.dmgMul : 1;
}
function sceneElemTimeMul(elem) {
  const r = SCENE_ELEM_RULES[sceneId];
  return (r && elem && r.elem === elem) ? r.timeMul : 1;
}
// 兼容旧调用：余烬上玩家造成的点燃伤害 +20%（现在统一走 sceneElemDmgMul('fire')）
function sceneFireDmgMul() { return sceneElemDmgMul('fire'); }
// V1.75：场景专属小怪的元素免疫（火怪免疫一切火伤 / 火爆炸；冰怪免疫一切冰伤 / 冰风暴）
function enemyElemImmune(e, elem) {
  if (!e || !elem) return false;
  const def = ENEMY_TYPES[e.type];
  if (def && def.elemImmune === elem) return true;
  // V1.78 场景 Boss 元素免疫：熔核巨像免疫火 / 霜牙领主免疫冰（与场景专属小怪同规则）
  const cfg = e.type === 'boss' ? SCENE_BOSS_CFG[e.kind] : null;
  if (cfg && cfg.passive === elem) return true;
  // V1.84 场景专属精英同样吃本场景元素免疫（熔核行刑者免疫火 / 寒霜督军免疫冰）
  const se = e.type === 'elite' && SCENE_ELITES[e.eliteKind] ? SCENE_ELITES[e.eliteKind] : null;
  return !!(se && se.elem === elem);
}
// 免疫提示（0.35 秒内不重复弹字，避免高攻速刷屏）
function immuneHint(e) {
  if (!e || (e.immuneHintT && gameTime - e.immuneHintT < 0.35)) return;
  e.immuneHintT = gameTime;
  spawnFloatText(e.x, e.y - e.r - 14, '免疫', '#b9c6cf');
}
// 当前波次/场景下敌人攻击附带的元素：火系小怪→火，雪系小怪→冰，树怪/毁灭树人→当前场景元素
function enemyAttackElem(e) {
  if (!e) return '';
  const def = ENEMY_TYPES[e.type] || {};
  if (def.elemImmune) return def.elemImmune;
  if (e.type === 'treant' || (e.type === 'boss' && e.kind === 'ruin')) return sceneElem();
  return '';
}
// 场景联动的树木 / 隐藏 BOSS 攻击：按元素给被命中的玩家挂灼烧 / 霜寒（各自概率）
function applySceneHitDebuff(target, e, opts = {}) {
  if (!target) return;
  const elem = opts.elem || enemyAttackElem(e);
  if (!elem) return;
  const owner = playerOf(target);
  if (!owner) return;
  withCtx(owner, () => {
    if (!soldiers || !soldiers.length) return;
    if (elem === 'fire') {
      const chance = opts.burnChance === undefined ? 0.5 : opts.burnChance;
      if (chance >= 1 || rngCombat() < chance) applyPlayerBurn(playerBurnDps(), opts.burnTime || 3);
    } else if (elem === 'ice') {
      applyPlayerFrost(opts.stacks || 1, opts.frostTime || PLAYER_DEBUFF_CFG.frost.dur);
      const chance = opts.freezeChance === undefined ? 0.10 : opts.freezeChance;
      if (chance > 0 && rngCombat() < chance) tryFreezePlayer(1, PLAYER_DEBUFF_CFG.freeze.dur);
    }
  });
}
// V1.75：场景联动的树木 / 树怪 / 隐藏 BOSS 配色（余烬 = 焦黑枯木 + 余烬；冰原 = 覆雪冰树）
function sceneFloraPalette() {
  if (sceneId === 'ember') return {
    trunk: '#3a241c', trunkHi: '#7a4329', root: '#2a1713',
    canopyDark: '#2b1711', canopyMid: '#56301f', canopyHi: '#d06a32',
    eye: 'rgba(255,150,70,', ember: true, frost: false,
  };
  if (sceneId === 'frost') return {
    trunk: '#4a4038', trunkHi: '#a8b8c2', root: '#3a3430',
    canopyDark: '#3d6278', canopyMid: '#9fd2e8', canopyHi: '#f0fbff',
    eye: 'rgba(140,225,255,', ember: false, frost: true,
  };
  return null;
}
// V1.86：藤蔓跟随场景变换 —— 森林翠绿 / 余烬焦枯带火星 / 冰原覆霜冰蓝
function vinePalette(sc) {
  if (sc === 'ember') return {
    base: '#3a2218', baseHi: '#66301c', stemA: '#8a3f1e', stemB: '#5a2a18',
    leaf: '#d06a32', leafHi: '#ffb066', hold: '#ff9d5c', spark: '#ff9d3b',
  };
  if (sc === 'frost') return {
    base: '#203c4c', baseHi: '#356d8c', stemA: '#5fa7cc', stemB: '#356d8c',
    leaf: '#9fd8ff', leafHi: '#e8fbff', hold: '#bfe9ff', spark: '#bfe9ff',
  };
  return {
    base: '#2c5a1c', baseHi: '#3f7a2a', stemA: '#6fd04a', stemB: '#4c8c2c',
    leaf: '#9be060', leafHi: '#5fae3a', hold: '#9be060', spark: '#5fae3a',
  };
}
// 场景随机（本局种子派生的独立序列，不消耗 rngWorld / rngCombat）
function sceneWaveRand(k) {
  const local = mulberry32((((runSeed >>> 0) ^ 0x7c3b9e61) + Math.imul((k | 0) + 1, 2654435761)) >>> 0);
  return local();
}
// 下一场景：不与当前重复；有 3 个场景时顺带避开上一场景（森林 → 余烬/冰原 → 另一个 → …）
function sceneNextId() {
  const ids = Object.keys(SCENE_DEFS);
  let pool = ids.filter(id => id !== sceneId);
  if (pool.length > 1) {
    const noPrev = pool.filter(id => id !== sceneFadeFrom);
    if (noPrev.length) pool = noPrev;
  }
  if (!pool.length) pool = ids;
  const r = sceneWaveRand(sceneShiftCount + 77);
  return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))];
}
function applySceneShift(nextId, opts = {}) {
  const id = SCENE_DEFS[nextId] ? nextId : sceneNextId();
  if (id === sceneId && !opts.force) return false;
  sceneFadeFrom = sceneId;
  sceneId = id;
  sceneShiftCount++;
  sceneLastShiftWave = wave;           // V1.75：记录换场波次，供 minGapWaves 冷却判断
  sceneFadeT = SCENE_CFG.fadeTime;
  sceneRollChance = SCENE_CFG.baseChance;
  terrainCache = null;
  addSceneTerrains();                  // V1.83：保留原有地形（沼泽 / 毒雾等），只补当前场景的地形（独立种子派生）
  for (const v of vines) v.scene = id;   // V1.86：藤蔓跟随场景变换（外观 + 缠绕时的元素效果一起切换）
  endSceneEvent(true);                 // V1.84：换场结束当前场景事件，并给新场景留出冷却
  sceneEventNextWave = Math.max(sceneEventNextWave, (wave | 0) + SCENE_EVENT_CFG.minGapWaves);
  // 换场清掉旧场景的玩家负面状态（避免把余烬的灼烧带进冰原）
  if (typeof players !== 'undefined' && Array.isArray(players)) {
    for (const p of players) {
      withCtx(p, () => {
        if (!squad) return;
        squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
        squad.frostT = 0; squad.frostStacks = 0;
        squad.freezeT = 0;
      });
      p.terrainIn = null; p.terrainTipCd = 0;
    }
  }
  if (typeof showBanner === 'function') showBanner(`场景变换 · ${SCENE_DEFS[id].name}`, 2.6);
  if (typeof spawnParticles === 'function' && typeof squad !== 'undefined' && squad) {
    spawnParticles(squad.x, squad.y, SCENE_DEFS[id].tipColor, 24);
  }
  if (typeof sfxLevelup === 'function') sfxLevelup();
  return true;
}
// 波次推进到新的一波时调用（V1.87，MC 式不可预测）：
//   取消第 8 波必换与「失败 +10%」保底 —— 第 6 波起每个合格波次独立掷 5%（本局种子派生 sceneWaveRand，
//   不消耗世界 / 战斗流），可能很久不换、也可能很快又换；两次换场仍至少间隔 2 波；
//   Boss 波 / 首领存活 / 隐藏 BOSS / 首领竞技场不换。
function maybeSceneShiftOnWave() {
  if (hiddenBossActive || hiddenBossState || bossArena) return false;
  if (enemies.some(e => e.type === 'boss' && !e.dead)) return false;
  if (wave % 10 === 0) return false;                      // Boss 波不换场
  if (wave < SCENE_CFG.chanceFromWave) return false;
  if (wave - (sceneLastShiftWave || -999) < SCENE_CFG.minGapWaves) return false;
  if (sceneWaveRand((wave | 0) * 31 + 17) >= SCENE_CFG.chancePerWave) return false;
  return applySceneShift(sceneNextId(), { force: true });
}

// ==================== V1.84 场景事件（余烬风暴 / 极地风暴 / 瘴气潮汐） ====================
// 触发：第 12 波起每个合格波次独立掷一次 14%（种子派生 sceneWaveRand，不消耗世界 / 战斗流），
//   结束后冷却 5 波；Boss 波不掷、进入 Boss 波 / 换场时提前结束；持续 12~18 秒。
// 效果：事件期间按场景周期性地在玩家附近落「场景落点」（enemyStrikes kind='scene_event'），
//   余烬风暴加速余烬裂缝、瘴气潮汐强化毒雾地形。无播报，只走 HUD 事件名 + 进度条 + Buff 图标。
function sceneEventDurRoll() {
  const r = sceneWaveRand((wave | 0) * 37 + (sceneEventLastWave | 0) * 17 + 733);
  return SCENE_EVENT_CFG.minDur + r * (SCENE_EVENT_CFG.maxDur - SCENE_EVENT_CFG.minDur);
}
function startSceneEvent(opts) {
  const ev = sceneEventDef();
  if (!ev) return false;
  sceneEventId = ev.id;
  sceneEventDur = sceneEventT = (opts && opts.dur) || sceneEventDurRoll();
  sceneEventLastWave = wave;
  sceneEventStrikeT = 1.0;
  return true;
}
function endSceneEvent(keepNext) {
  if (!sceneEventId) return;
  sceneEventId = ''; sceneEventT = 0; sceneEventDur = 0;
  enemyStrikes = enemyStrikes.filter(s => !s.sceneEvent);
  if (!keepNext) sceneEventNextWave = (wave | 0) + SCENE_EVENT_CFG.minGapWaves;
}
function maybeStartSceneEventOnWave() {
  if (hiddenBossActive || hiddenBossState || bossArena) return false;
  if (sceneEventId) return false;
  if (wave < SCENE_EVENT_CFG.fromWave) return false;
  if (wave < sceneEventNextWave) return false;
  if (wave % 10 === 0) return false;
  if (enemies.some(e => e.type === 'boss' && !e.dead)) return false;
  if (sceneWaveRand((wave | 0) * 41 + (sceneEventLastWave | 0) * 19 + 919) >= SCENE_EVENT_CFG.chancePerWave) return false;
  return startSceneEvent();
}
function sceneEventStrike(ev) {
  const pts = [];
  for (const p of players) for (const so of soldiersOf(p)) pts.push(so);
  const base = pts.length ? pts[Math.floor(rngCombat() * pts.length) % pts.length] : { x: squad.x, y: squad.y };
  const a = rngCombat() * Math.PI * 2, d = 30 + rngCombat() * 70;
  const x = Math.max(24, Math.min(WORLD.w - 24, base.x + Math.cos(a) * d));
  const y = Math.max(24, Math.min(WORLD.h - 24, base.y + Math.sin(a) * d));
  enemyStrikes.push({
    kind: 'scene_event', sceneEvent: true, elem: ev.elem, x, y,
    r: ev.strikeR, t: ev.strikeWarn, maxT: ev.strikeWarn, phase: 'warn',
    dmg: ev.dmgBase + ev.dmgPerWave * Math.max(0, (wave | 0) - 1),
    burnT: ev.burnT || 0, frost: ev.frost || 0, freezeChance: ev.freezeChance || 0,
    label: ev.name,
  });
}
function updateSceneEvent(dt) {
  if (!sceneEventId) return;
  sceneEventT -= dt;
  if (sceneEventT <= 0) { endSceneEvent(); return; }
  const ev = sceneEventDef();
  if (!ev || ev.id !== sceneEventId) { endSceneEvent(true); return; }
  sceneEventStrikeT -= dt;
  if (sceneEventStrikeT <= 0) {
    sceneEventStrikeT += ev.strikeEvery;
    sceneEventStrike(ev);
  }
}
// 玩家灼烧：每秒 2 + 0.3×(波次-1)，上限 8/秒；刷新不叠层，每 0.5 秒结算一次
function playerBurnDps() {
  const c = PLAYER_DEBUFF_CFG.burn;
  return Math.min(c.maxDps, c.baseDps + c.perWave * Math.max(0, (wave || 1) - 1));
}
function applyPlayerBurn(dps, time) {
  if (!soldiers || !soldiers.length) return false;
  const c = PLAYER_DEBUFF_CFG.burn;
  const d = (dps === undefined ? playerBurnDps() : dps) * sceneElemDmgMul('fire');   // V1.75：余烬火伤 +20%
  squad.burnDps = Math.max(squad.burnDps || 0, d);
  squad.burnT = Math.max(squad.burnT || 0, (time === undefined ? c.dur : time) * sceneElemTimeMul('fire'));
  return true;
}
// 玩家霜寒减速：每层 -8% 移速，最多 3 层，持续 3 秒（刷新）
function applyPlayerFrost(stacks, time) {
  if (!soldiers || !soldiers.length) return false;
  const c = PLAYER_DEBUFF_CFG.frost;
  squad.frostStacks = Math.min(c.maxStacks, (squad.frostStacks || 0) + (stacks || 1));
  squad.frostT = Math.max(squad.frostT || 0, (time === undefined ? c.dur : time) * sceneElemTimeMul('ice'));   // V1.75：冰原冰霜持续时间 +20%
  return true;
}
function playerSlowMul() {
  const frost = 1 - PLAYER_DEBUFF_CFG.frost.pct * (squad.frostStacks || 0);
  const mimic = 1 - MIMIC_CFG.slowPct * (squad.mimicStacks || 0);   // V1.78：宝箱怪咬伤减速（与霜寒乘算）
  return frost * mimic;
}

// ==================== V1.79 短时天气：生命周期 / 加权选点 / 天气元素 ====================
// 天气触发用本局种子派生的独立随机（不消耗世界 / 战斗流）；落点选点走 rngCombat（属于模拟）。
function weatherWaveRand(k) {
  const local = mulberry32((((runSeed >>> 0) ^ 0x3b71d4a9) + Math.imul((k | 0) + 1, 2654435761)) >>> 0);
  return local();
}
// 天气池：通用 4 种 + 当前场景天气（森林灵风 / 余烬火星雨 / 冰原暴风雪）
function weatherPool() {
  const base = ['thunder', 'fog', 'acid', 'blood'];
  if (sceneId === 'ember') return base.concat('ember_rain');
  if (sceneId === 'frost') return base.concat('blizzard');
  return base.concat('spirit_wind');
}
// 生成不消耗世界/战斗流：种子由波次与上次天气波次派生
// V1.86：时长改为逐秒几何随机 —— 每 1 秒有 durStepEnd(3.5%) 概率结束（无记忆，随时可能停），
//   最短 minDur(8s)，最长 maxDur(240s)；没有固定档位，无法预判「大概还会下多久」。
function weatherDurRoll() {
  const c = WEATHER_CFG;
  let t = c.minDur, k = 0;
  while (t < c.maxDur) {
    if (weatherWaveRand((wave | 0) * 37 + (weatherLastWave | 0) * 11 + k * 101 + 401) < c.durStepEnd) break;
    t += c.durStepSec; k++;
  }
  return Math.min(c.maxDur, t);
}
// V1.85 起不再有「冷却波次」：天气结束后下一波立刻可以再掷（minGapWaves = 0）
function weatherCooldownUntil(baseWave) {
  weatherNextWave = (baseWave | 0) + WEATHER_CFG.minGapWaves;
  return weatherNextWave;
}
function startWeather(id, opts) {
  if (!WEATHER_DEFS[id]) return false;
  endWeather(true, true);
  weatherId = id;
  weatherDur = weatherT = (opts && opts.dur) || weatherDurRoll();
  weatherLastWave = wave;
  weatherZones = [];
  weatherWindAng = rngCombat() * Math.PI * 2;
  weatherWindT = WEATHER_CFG.spirit_wind.switchEvery;
  weatherStrikeT = id === 'thunder' ? 0.6 : id === 'ember_rain' ? 0.5 : id === 'blizzard' ? 1.2 : 0;
  weatherZoneT = id === 'fog' || id === 'acid' ? 1.0 : id === 'blood' ? 1.2 : 0;
  weatherMobT = id === 'fog' ? 4 : id === 'acid' ? 1.0 : 4;
  return true;
}
function endWeather(silent, keepNext) {
  if (!weatherId) return;
  const id = weatherId;
  weatherId = ''; weatherT = 0; weatherDur = 0;
  weatherZones = [];
  // 清除该天气尚未落地的落点（天气标记）与该天气元素（无奖励，不触发击杀类效果）
  enemyStrikes = enemyStrikes.filter(s => !s.weather);
  enemies = enemies.filter(e => !(WEATHER_MOB_CFG[e.type] && WEATHER_MOB_CFG[e.type].weather === id));
  if (!keepNext) weatherCooldownUntil(wave);
}
// V1.86 随机天气（MC 式不可预测）：每个合格波次独立掷一次，没有固定排期 / 冷却；
//   · 无天气时：第 fromWave 波起每波独立掷 chancePerWave（盲咒 ×1.5）；没掷中下一波继续掷；
//   · 有天气时：每进入新一波，28% 概率直接结束、6% 概率换成另一种天气，其余继续维持（随时可能变天）；
//   · Boss 波不掷（进入 Boss 波提前结束天气）；骰子由本局种子 + 波次 + 上次天气波次派生，不消耗世界 / 战斗流。
function weatherStartChance() {
  return Math.min(0.5, WEATHER_CFG.chancePerWave * ringWeatherChanceMul());
}
function maybeStartWeatherOnWave() {
  if (hiddenBossActive || hiddenBossState || bossArena) return false;
  if (wave < WEATHER_CFG.fromWave) return false;
  if (wave % 10 === 0) return false;                     // Boss 波不掷天气（下一波接着掷）
  if (enemies.some(e => e.type === 'boss' && !e.dead)) return false;
  if (weatherId) {
    const r = weatherWaveRand((wave | 0) * 43 + (weatherLastWave | 0) * 11 + 919);
    if (r < WEATHER_CFG.waveEndChance) { endWeather(); return false; }
    if (r < WEATHER_CFG.waveEndChance + WEATHER_CFG.waveSwapChance) {
      const pool = weatherPool().filter(id => id !== weatherId);
      if (pool.length) {
        const idx = Math.min(pool.length - 1, Math.floor(weatherWaveRand((wave | 0) * 17 + 61) * pool.length));
        return startWeather(pool[idx]);
      }
    }
    return false;
  }
  if (wave < weatherNextWave) return false;
  if (weatherWaveRand((wave | 0) * 29 + (weatherLastWave | 0) * 7 + 613) >= weatherStartChance()) return false;
  const pool = weatherPool();
  const idx = Math.min(pool.length - 1, Math.floor(weatherWaveRand((wave | 0) * 17 + 61) * pool.length));
  return startWeather(pool[idx]);
}
function weatherViewPoint() {
  const x = camera.x + 30 + rngCombat() * Math.max(20, viewW() - 60);
  const y = camera.y + 30 + rngCombat() * Math.max(20, viewH() - 60);
  return { x: Math.max(40, Math.min(WORLD.w - 40, x)), y: Math.max(40, Math.min(WORLD.h - 40, y)) };
}
// 加权选点（玩家视野矩形外扩 15%，夹在世界边界内）：
//   玩家附近（引雷时权重 30→55、60% 落在 40~80px）/ 天气元素附近 / 精英附近 / 其它敌人附近 / 随机空地
function weatherPickSpot(w) {
  const c = WEATHER_CFG[weatherId];
  const wt = Object.assign({ player: 30, playerMarked: 55, elem: 20, elite: 8, enemy: 10, random: 18 }, (c && c.weights) || {}, w || {});
  const vx0 = Math.max(24, camera.x - viewW() * 0.15), vy0 = Math.max(24, camera.y - viewH() * 0.15);
  const vx1 = Math.min(WORLD.w - 24, camera.x + viewW() * 1.15), vy1 = Math.min(WORLD.h - 24, camera.y + viewH() * 1.15);
  const inView = (x, y) => x >= vx0 - 40 && x <= vx1 + 40 && y >= vy0 - 40 && y <= vy1 + 40;
  const clampSpot = (x, y) => ({ x: Math.max(vx0, Math.min(vx1, x)), y: Math.max(vy0, Math.min(vy1, y)) });
  const anyS = [], markedS = [], elemS = [], eliteS = [], otherS = [];
  for (const p of players) {
    const sq = p === activePlayer ? squad : p.squad;
    const arr = soldiersOf(p);
    const marked = !!(sq && (sq.thunderMarkT || 0) > 0);
    for (const so of arr) { anyS.push(so); if (marked) markedS.push(so); }
  }
  for (const e of enemies) {
    if (e.dead || !inView(e.x, e.y)) continue;
    const wm = WEATHER_MOB_CFG[e.type];
    if (wm && wm.weather === weatherId) elemS.push(e);
    else if (e.type === 'elite' || e.type === 'mimic' || (e.type === 'boss') || (wm && wm.elite)) eliteS.push(e);
    else otherS.push(e);
  }
  const cats = [];
  const addCat = (key, weight, count) => { if (weight > 0 && count > 0) cats.push({ key, weight }); };
  addCat('player', wt.player, anyS.length);
  addCat('elem', wt.elem, elemS.length);
  addCat('elite', wt.elite, eliteS.length);
  addCat('enemy', wt.enemy, otherS.length);
  addCat('random', wt.random, 1);
  let total = 0;
  for (const c2 of cats) total += c2.weight;
  let r = rngCombat() * total;
  let pick = cats[cats.length - 1];
  for (const c2 of cats) { r -= c2.weight; if (r <= 0) { pick = c2; break; } }
  const around = (src, dMin, dMax) => {
    const a = rngCombat() * Math.PI * 2, d = dMin + rngCombat() * (dMax - dMin);
    return clampSpot(src.x + Math.cos(a) * d, src.y + Math.sin(a) * d);
  };
  if (pick.key === 'player') {
    const marked = weatherId === 'thunder' && markedS.length > 0;
    const markedPick = marked && rngCombat() < 0.6;
    const arr = markedPick ? markedS : (anyS.length ? anyS : markedS);
    const so = arr[Math.floor(rngCombat() * arr.length) % arr.length];
    const p = markedPick ? around(so, 40, 80) : around(so, 35, 85);
    // 引雷权重：玩家有引雷时把「玩家」类权重上调到 playerMarked（实际已通过 markedPick 表达）
    return p;
  }
  if (pick.key === 'elem') return around(elemS[Math.floor(rngCombat() * elemS.length) % elemS.length], 8, 30);
  if (pick.key === 'elite') return around(eliteS[Math.floor(rngCombat() * eliteS.length) % eliteS.length], 8, 30);
  if (pick.key === 'enemy') return around(otherS[Math.floor(rngCombat() * otherS.length) % otherS.length], 10, 50);
  return clampSpot(vx0 + rngCombat() * (vx1 - vx0), vy0 + rngCombat() * (vy1 - vy0));
}
// 把「引雷」玩家权重抬到 playerMarked：选点入口单独包一层（上面的权重表按 player 基础值加总）
function weatherPickSpotThunder() {
  const marked = players.some(p => { const sq = p === activePlayer ? squad : p.squad; return sq && (sq.thunderMarkT || 0) > 0; });
  if (marked) return weatherPickSpot({ player: WEATHER_CFG.thunder.weights.playerMarked });
  return weatherPickSpot();
}
// 玩家侧天气加减速 / 射程 / 弹速辅助
function weatherEnemySpeedMul() {
  if (weatherId === 'blood') return WEATHER_CFG.blood.speedMul;
  if (weatherId === 'blizzard') return WEATHER_CFG.blizzard.speedMul;
  return 1;
}
function weatherPlayerMoveMul() { return weatherId === 'blizzard' ? WEATHER_CFG.blizzard.speedMul : 1; }
function weatherWeaponRangeMul() { return weatherId === 'blizzard' ? WEATHER_CFG.blizzard.rangeMul : 1; }
function weatherBulletMul() { return weatherId === 'blizzard' ? WEATHER_CFG.blizzard.bulletMul : 1; }
// 武器射程：暴风雪全场 -10%；站在浓雾雾区内再 -20%
function playerWeaponRange(w, def) {
  let m = weatherWeaponRangeMul() * ringWeaponRangeMul();   // V1.81 盲咒：武器射程 -10%
  if (playerFogActive()) m *= 0.8;
  return def.range * (w.rangeMul || 1) * m;
}
function enemyWeatherRangeMul(e) {
  let m = weatherId === 'blizzard' ? WEATHER_CFG.blizzard.rangeMul : 1;
  if (weatherId === 'fog' && inWeatherZoneAt('fog', e.x, e.y)) m *= 0.8;
  return m;
}
function playerFogActive() { return weatherId === 'fog' && !!playerInWeatherZone('fog'); }
function inWeatherZoneAt(kind, x, y) {
  if (!weatherZones.length) return null;
  for (const z of weatherZones) {
    if (z.kind === kind && Math.hypot(x - z.x, y - z.y) <= z.r) return z;
  }
  return null;
}
function playerInWeatherZone(kind) {
  if (!weatherZones.length) return null;
  const fp = playerFootPos();
  return inWeatherZoneAt(kind, fp.x, fp.y);
}
function acidWeakOn() { return weatherId === 'acid' && !!playerInWeatherZone('acid'); }
// 玩家麻痹：0.35 秒停顿（只暂停武器 / 宠物攻击计时），1.5 秒内置冷却；麻痹同时获得 6 秒「引雷」
function applyPlayerParalyze(chance) {
  if (!soldiers || !soldiers.length) return false;
  if ((squad.paralyzeT || 0) > 0 || (squad.paralyzeCd || 0) > 0) return false;
  if ((squad.invulnT || 0) > 0) return false;
  if (chance !== undefined && chance < 1 && rngCombat() >= chance) return false;
  squad.paralyzeT = WEATHER_CFG.paralyzeTime;
  squad.paralyzeCd = WEATHER_CFG.paralyzeCd;
  squad.thunderMarkT = WEATHER_CFG.markTime;
  spawnFloatText(squad.x, squad.y - 40, '麻痹！', '#9fd8ff');
  spawnParticles(squad.x, squad.y, '#bfe9ff', 10);
  return true;
}
// 天气区域（雾区 / 酸池 / 血池）
function addWeatherZone(kind, x, y, r, life, extra) {
  const z = { kind, x, y, r, t: life, maxT: life, spawnT: 1.2 };
  if (extra) Object.assign(z, extra);
  weatherZones.push(z);
  return z;
}
function weatherAddZone(kind, fixed) {
  const cfg = WEATHER_CFG[kind];
  const spot = fixed || weatherPickSpot({});
  const z = addWeatherZone(kind, spot.x, spot.y, cfg.zoneR, cfg.zoneLife);
  const mobType = kind === 'fog' ? 'fog_wisp' : kind === 'acid' ? 'acid_grub' : 'blood_thrall';
  for (const e of enemies) {
    if (e.dead || e.type !== mobType) continue;
    if (Math.hypot(e.x - z.x, e.y - z.y) <= z.r + e.r) weatherMobEvolve(e);
  }
  spawnParticles(z.x, z.y, kind === 'fog' ? '#cfdbe6' : kind === 'acid' ? '#a8dd4f' : '#d63b4a', 10);
  return z;
}
// 天气元素：数量上限（只数当前天气的元素）、生成、原地进化
function weatherMobCount(kind) {
  const k = kind || weatherId;
  let n = 0;
  for (const e of enemies) {
    if (e.dead) continue;
    const wm = WEATHER_MOB_CFG[e.type];
    if (wm && wm.weather === k) n++;
  }
  return n;
}
function spawnWeatherMob(type, x, y) {
  const cfg = WEATHER_MOB_CFG[type];
  if (!cfg) return null;
  if (weatherMobCount(cfg.weather) >= WEATHER_CFG.maxMobs) return null;
  spawnEnemy(type, x, y, {});
  const e = enemies[enemies.length - 1];
  if (e && e.type === type) {
    const ed = ENEMY_TYPES[type];
    spawnParticles(e.x, e.y, ed.color, 12);
    spawnParticles(e.x, e.y, '#ffffff', 4);
    spawnFloatText(e.x, e.y - e.r - 14, ed.name, ed.color);   // V1.82：新天气元素登场显名（最多 4 只，不刷屏）
    return e;
  }
  return null;
}
// 进化提示（纯读取，渲染层用）：普通天气元素即将 / 正在被本天气再次命中时给一个进度 0~1
function weatherMobEvolveCue(e) {
  const wm = WEATHER_MOB_CFG[e.type];
  if (!wm || wm.elite) return 0;
  const w = wm.weather;
  if (w === 'fog' || w === 'acid' || w === 'blood') return Math.max(0, Math.min(1, (e.wmZoneT || 0) / WEATHER_EVOLVE_SOAK));
  const sk = w === 'ember_rain' ? 'ember' : w;
  for (const s of enemyStrikes) {
    if (s.phase === 'active' || !s.weather || s.kind !== sk) continue;
    if (Math.hypot(e.x - s.x, e.y - s.y) <= s.r + e.r) return Math.max(0.2, 1 - Math.max(0, s.t) / (s.maxT || 1));
  }
  return 0;
}
function weatherMobEvolve(e) {
  if (!e || e.dead) return false;
  const nextType = WEATHER_EVOLVE[e.type];
  if (!nextType) return false;
  const def = ENEMY_TYPES[nextType];
  const hp = scaledEnemyHp(nextType) * coopHpMul() * ringEnemyHpMul(nextType);
  e.type = nextType;
  e.maxHp = hp; e.hp = hp;
  e.r = def.r;
  e.speed = def.speed * enemySpeedScale() * earlySpeedMul() * ENEMY_SPEED_MUL * ringEnemySpeedMul();
  e.dmg = def.dmg * enemyDmgScale() * earlyDmgMul();
  e.atkCd = 0; e.swingT = 0; e.wmCastT = 0; e.wmDashT = 0; e.wmZoneT = 0;
  e.freezeT = 0; e.resistFreezeT = 0;
  e.paralyzeT = 0; e.resistParaT = 0;
  e.wmEvolveT = 0.6; e.wmEvolveMax = 0.6;
  spawnParticles(e.x, e.y, def.color, 22);
  spawnParticles(e.x, e.y, '#ffffff', 10);
  spawnFloatText(e.x, e.y - e.r - 18, `进化 · ${def.name}`, '#ffe066');
  shake = Math.min(10, shake + 3);
  return true;
}
// 天气效果命中范围内的敌人：命中普通天气元素 → 进化为精英（不受伤）；精英 → 免疫 + 充能电弧；
// 其它敌人 → 对应元素伤害（火 / 冰额外挂负面）。
function weatherStrikeEnemies(s, elem, normalType, opts) {
  const o2 = opts || {};
  const weatherKey = (WEATHER_MOB_CFG[normalType] || {}).weather;
  let hitWeather = false;
  const list = enemies.slice();
  for (const o of list) {
    if (o.dead || o === s.src) continue;
    if (Math.hypot(o.x - s.x, o.y - s.y) > s.r + o.r) continue;
    const wm = WEATHER_MOB_CFG[o.type];
    if (wm && wm.weather === weatherKey) {
      hitWeather = true;
      if (!wm.elite) weatherMobEvolve(o);
      else { o.wmChargeT = 0.4; spawnParticles(o.x, o.y, '#bfe9ff', 6); }
      continue;
    }
    if (!(o2.dmg > 0)) continue;
    if (elem === 'lightning') hitEnemy(o, o2.dmg, 0, 0, { elem });
    else if (elem === 'fire') hitEnemy(o, o2.dmg, o2.burnDps || 0, o2.burnT || 0, { elem });
    else if (elem === 'ice') { hitEnemy(o, o2.dmg, 0, 0, { elem }); if (!o.dead) tryApplyFrost(o, 0.75, 2); }
  }
  return hitWeather;
}
// 天气落点技能：雷暴 / 火星雨 / 暴风雪冰晶（预警圈走 enemyStrikes 共用渲染与联机编码）
function weatherSpawnThunderStrike() {
  const w = WEATHER_CFG.thunder;
  const spot = weatherPickSpotThunder();
  enemyStrikes.push({
    kind: 'thunder', x: spot.x, y: spot.y, r: w.r, t: w.warn, maxT: w.warn, phase: 'warn',
    dmg: w.dmgBase + w.dmgPerWave * Math.max(1, wave), elem: 'lightning', para: w.para, weather: true,
  });
}
function weatherSpawnEmberStrikes() {
  const w = WEATHER_CFG.ember_rain;
  for (let i = 0; i < w.count; i++) {
    const spot = weatherPickSpot({});
    enemyStrikes.push({
      kind: 'ember', x: spot.x, y: spot.y, r: w.r, t: w.warn, maxT: w.warn, phase: 'warn',
      dmg: w.dmgBase + w.dmgPerWave * Math.max(1, wave), elem: 'fire', burnT: w.burnT, weather: true,
    });
  }
}
function weatherSpawnBlizzardStrike() {
  const w = WEATHER_CFG.blizzard;
  const spot = weatherPickSpot({});
  enemyStrikes.push({
    kind: 'blizzard', x: spot.x, y: spot.y, r: w.strikeR, t: w.strikeWarn, maxT: w.strikeWarn, phase: 'warn',
    dmg: w.strikeDmgBase + w.strikeDmgPerWave * Math.max(1, wave), elem: 'ice',
    frost: w.frost, freezeChance: w.freezeChance, weather: true,
  });
}
// 天气元素近战：前摇结束时结算（从身体伸出电苗 / 本源触击），命中玩家叠对应负面与麻痹概率
function weatherMobMeleeHit(e, cfg) {
  const def = ENEMY_TYPES[e.type] || {};
  const elem = def.elemImmune || '';
  const reach = cfg.meleeRange || 66;
  const owners = new Map();
  forEachSoldierAll(so => { if (Math.hypot(so.x - e.x, so.y - e.y) <= reach) owners.set(playerOf(so), so); });
  e.wmAttackFxT = 0.18;
  owners.forEach((so, owner) => {
    withCtx(owner, () => {
      if (!soldiers.length) return;
      damageSoldier(so, enemyDmg(e), 'melee', elem);
      if (def.onHitBurn) applyPlayerBurn(playerBurnDps(), def.onHitBurn);
      if (def.onHitFrost) applyPlayerFrost(def.onHitFrost, PLAYER_DEBUFF_CFG.frost.dur);
      if (def.onHitFreeze) tryFreezePlayer(def.onHitFreeze, PLAYER_DEBUFF_CFG.freeze.dur);
      if (cfg.paraChance && rngCombat() < cfg.paraChance) applyPlayerParalyze(1);
    });
  });
  spawnParticles(e.x, e.y, def.color || '#bfe9ff', owners.size ? 8 : 4);
}
// 天气元素 AI：所有元素共用的近战前摇 + 雷元素精英专属「雷驰」与「引雷落雷」
function updateWeatherMob(e, target, dt) {
  const cfg = WEATHER_MOB_CFG[e.type];
  if (!cfg) return;
  if (e.wmEvolveT > 0) e.wmEvolveT = Math.max(0, e.wmEvolveT - dt);
  if (e.wmChargeT > 0) e.wmChargeT = Math.max(0, e.wmChargeT - dt);
  if (e.wmAttackFxT > 0) e.wmAttackFxT = Math.max(0, e.wmAttackFxT - dt);
  if (e.wmDashCd > 0) e.wmDashCd = Math.max(0, e.wmDashCd - dt);
  if (e.wmStrikeCd > 0) e.wmStrikeCd = Math.max(0, e.wmStrikeCd - dt);
  const tx = target && target.x !== undefined ? target.x : squad.x;
  const ty = target && target.y !== undefined ? target.y : squad.y;
  const dist = Math.hypot(tx - e.x, ty - e.y);
  // 精英引雷：短前摇 → 玩家脚下蓝色电圈（0.5s 预警）
  if (e.wmCastT > 0) {
    e.wmCastT -= dt;
    if (e.wmCastT <= 0) {
      enemyStrikes.push({
        kind: 'thunder', x: tx, y: ty, r: cfg.castR || 50, t: cfg.castWarn || 0.5, maxT: cfg.castWarn || 0.5,
        phase: 'warn', dmg: (8 + 0.5 * Math.max(1, wave)) * enemyDmgScale(), elem: 'lightning',
        para: cfg.castPara || 0.10, weather: false, noSpawn: true, src: e,
      });
      e.wmStrikeCd = cfg.castCd || 4;
      spawnParticles(e.x, e.y, '#9fd8ff', 8);
    }
    return;
  }
  // 近战前摇
  if (e.swingT > 0) {
    e.swingT -= dt;
    if (e.swingT <= 0) {
      weatherMobMeleeHit(e, cfg);
      e.atkCd = cfg.atkCd || 1.0;
    }
    return;
  }
  if (e.devPeaceful) { moveEnemy(e, { x: tx, y: ty }, dt); return; }
  // 雷驰：短时间加速靠近
  if (e.wmDashT > 0) {
    e.wmDashT -= dt;
    moveEnemy(e, { x: tx, y: ty }, dt * (cfg.dashMul || 1.8));
    e.atkCd -= dt;
    if (dist <= (cfg.meleeRange || 60) && e.atkCd <= 0) e.swingT = cfg.meleeWind || 0.45;
    return;
  }
  // 距离很远：雷元素精英先雷驰，雷驰在 CD 时改为引雷落雷
  if (cfg.elite && cfg.dashDist && dist > cfg.dashDist) {
    if (e.wmDashCd <= 0) {
      e.wmDashT = cfg.dashTime || 1.6;
      e.wmDashCd = cfg.dashCd || 5;
      spawnParticles(e.x, e.y, '#8e6cff', 10);
      spawnFloatText(e.x, e.y - e.r - 14, '雷驰', '#bfe9ff');
      return;
    }
    if (e.wmStrikeCd <= 0) {
      e.wmCastT = cfg.castWind || 0.25;
      return;
    }
  }
  const reach = cfg.meleeRange || 60;
  e.atkCd -= dt;
  if (dist <= reach) {
    if (e.atkCd <= 0) e.swingT = cfg.meleeWind || 0.45;
  } else {
    moveEnemy(e, { x: tx, y: ty }, dt);
  }
}
// 每帧推进天气：倒计时 / 区域寿命 / 各天气效果；世界相位（在 update 的 world 段调用）
function updateWeather(dt) {
  if (!weatherId) return;
  weatherT -= dt;
  if (weatherT <= 0) { endWeather(); return; }
  // 天气区域寿命 + 血池冒血仆
  for (const z of weatherZones) {
    z.t -= dt;
    if (z.kind === 'blood') {
      z.spawnT -= dt;
      if (z.spawnT <= 0) {
        z.spawnT += WEATHER_CFG.blood.mobEvery;
        if (weatherMobCount('blood') < WEATHER_CFG.maxMobs) {
          const a = rngCombat() * Math.PI * 2, d = rngCombat() * z.r * 0.5;
          spawnWeatherMob('blood_thrall', z.x + Math.cos(a) * d, z.y + Math.sin(a) * d);
        }
      }
    }
  }
  weatherZones = weatherZones.filter(z => z.t > 0);
  // V1.82：浓雾 / 酸雨 / 血月 —— 普通天气元素在同类区域里停留 1.4 秒也会进化（新区域覆盖仍立即进化）
  if (weatherId === 'fog' || weatherId === 'acid' || weatherId === 'blood') {
    for (const e of enemies) {
      if (e.dead) continue;
      const wm = WEATHER_MOB_CFG[e.type];
      if (!wm || wm.weather !== weatherId || wm.elite) continue;
      let inZone = false;
      for (const z of weatherZones) {
        if (z.kind !== weatherId) continue;
        if (Math.hypot(e.x - z.x, e.y - z.y) <= z.r + e.r * 0.4) { inZone = true; break; }
      }
      if (inZone) {
        e.wmZoneT = (e.wmZoneT || 0) + dt;
        if (e.wmZoneT >= WEATHER_EVOLVE_SOAK) { e.wmZoneT = 0; weatherMobEvolve(e); }
      } else if (e.wmZoneT > 0) {
        e.wmZoneT = Math.max(0, e.wmZoneT - dt * 2);
      }
    }
  }
  if (weatherId === 'thunder') {
    weatherStrikeT -= dt;
    if (weatherStrikeT <= 0) { weatherStrikeT += WEATHER_CFG.thunder.interval; weatherSpawnThunderStrike(); }
  } else if (weatherId === 'fog') {
    weatherZoneT -= dt;
    if (weatherZoneT <= 0) { weatherZoneT += WEATHER_CFG.fog.zoneEvery; weatherAddZone('fog'); }
    weatherMobT -= dt;
    if (weatherMobT <= 0) {
      weatherMobT += WEATHER_CFG.fog.mobEvery;
      if (weatherMobCount('fog') < WEATHER_CFG.maxMobs) {
        const fz = weatherZones.filter(z => z.kind === 'fog');
        const z = fz.length ? fz[fz.length - 1] : null;
        const p = z ? { x: z.x + (rngCombat() - 0.5) * z.r, y: z.y + (rngCombat() - 0.5) * z.r } : weatherViewPoint();
        spawnWeatherMob('fog_wisp', p.x, p.y);
      }
    }
  } else if (weatherId === 'acid') {
    weatherZoneT -= dt;
    if (weatherZoneT <= 0) { weatherZoneT += WEATHER_CFG.acid.zoneEvery; weatherAddZone('acid'); }
    weatherMobT -= dt;
    if (weatherMobT <= 0) {
      weatherMobT += WEATHER_CFG.acid.mobEvery;
      if (weatherMobCount('acid') < WEATHER_CFG.maxMobs) {
        const az = weatherZones.filter(z => z.kind === 'acid');
        const z = az.length ? az[az.length - 1] : null;
        const p = z ? { x: z.x + (rngCombat() - 0.5) * z.r * 0.8, y: z.y + (rngCombat() - 0.5) * z.r * 0.8 } : weatherViewPoint();
        const m = spawnWeatherMob('acid_grub', p.x, p.y);
        // 在酸池里冒出的普通幼体，若附近已有普通幼体则直接受影响（新池覆盖时才进化，这里保持规则一致）
        if (m && z) { /* 保持：仅新池覆盖时进化 */ }
      }
    }
  } else if (weatherId === 'blood') {
    weatherZoneT -= dt;
    if (weatherZoneT <= 0) { weatherZoneT += WEATHER_CFG.blood.zoneEvery; weatherAddZone('blood'); }
  } else if (weatherId === 'ember_rain') {
    weatherStrikeT -= dt;
    if (weatherStrikeT <= 0) { weatherStrikeT += WEATHER_CFG.ember_rain.interval; weatherSpawnEmberStrikes(); }
    weatherMobT -= dt;
    if (weatherMobT <= 0) {
      weatherMobT += WEATHER_CFG.ember_rain.mobEvery;
      if (weatherMobCount('ember_rain') < WEATHER_CFG.maxMobs) {
        const p = weatherViewPoint();
        spawnWeatherMob('ember_sprite', p.x, p.y);
      }
    }
  } else if (weatherId === 'blizzard') {
    weatherStrikeT -= dt;
    if (weatherStrikeT <= 0) { weatherStrikeT += WEATHER_CFG.blizzard.strikeEvery; weatherSpawnBlizzardStrike(); }
    weatherMobT -= dt;
    if (weatherMobT <= 0) {
      weatherMobT += WEATHER_CFG.blizzard.mobEvery;
      if (weatherMobCount('blizzard') < WEATHER_CFG.maxMobs) {
        const p = weatherViewPoint();
        spawnWeatherMob('frost_wraith', p.x, p.y);
      }
    }
  } else if (weatherId === 'spirit_wind') {
    weatherWindT -= dt;
    if (weatherWindT <= 0) {
      weatherWindT += WEATHER_CFG.spirit_wind.switchEvery;
      weatherWindAng = rngCombat() * Math.PI * 2;
    }
  }
}
// 灵风：给子弹加侧向加速度（敌我共用；按子弹前进方向的垂直分量施加，方向取与风向同侧）
function applyWindToBullet(b, dt) {
  if (weatherId !== 'spirit_wind') return;
  const a = weatherWindAng || 0;
  const sp = Math.hypot(b.vx, b.vy) || 1;
  const nx = -b.vy / sp, ny = b.vx / sp;
  const sign = (Math.cos(a) * nx + Math.sin(a) * ny) >= 0 ? 1 : -1;
  const acc = WEATHER_CFG.spirit_wind.accel;
  const lat = b.vx * nx + b.vy * ny;
  if (Math.abs(lat) < WEATHER_CFG.spirit_wind.maxSpeed) {
    b.vx += nx * sign * acc * dt;
    b.vy += ny * sign * acc * dt;
  }
}

// 玩家冰冻：低概率（普通雪怪 3%~4%、精英 9%）、0.6 秒、7 秒内置冷却
function tryFreezePlayer(chance, dur) {
  if (!soldiers || !soldiers.length) return false;
  const c = PLAYER_DEBUFF_CFG.freeze;
  if (!(chance > 0) || (squad.freezeT || 0) > 0 || (squad.freezeCd || 0) > 0) return false;
  if (rngCombat() >= chance) return false;
  squad.freezeT = (dur === undefined ? c.dur : dur) * sceneElemTimeMul('ice');
  squad.freezeCd = c.cd;
  spawnFloatText(squad.x, squad.y - 40, '冻结！', '#a9e7ff');
  spawnParticles(squad.x, squad.y, '#a9e7ff', 14);
  return true;
}

function updateTerrains(dt) {
  if (!terrains.length) return;
  // 玩家进入 / 离开地形的提示（每个玩家独立；离开后重新进入有 2.5s 节流）
  for (const p of players) {
    withCtx(p, () => {
      if (p.terrainTipCd > 0) p.terrainTipCd = Math.max(0, p.terrainTipCd - dt);
      if (!soldiers.length) { p.terrainIn = null; return; }
      const t = playerTerrainAt();
      const type = t ? t.type : null;
      if (type && type !== p.terrainIn && !(p.terrainTipCd > 0)) {
        const def = TERRAIN_DEFS[type];
        spawnFloatText(squad.x, squad.y - 38, def.tip, def.tipColor);
        p.terrainTipCd = 2.5;
      }
      p.terrainIn = type;
    });
  }
  terrainTickT += dt;
  const tick = TERRAIN_DEFS.miasma.tick;
  if (terrainTickT < tick) return;
  terrainTickT -= tick;
  const w = Math.max(1, wave);
  const miasmaMul = sceneEventId === 'miasma_tide' ? SCENE_EVENT_CFG.forest.miasmaDmgMul : 1;   // V1.84 瘴气潮汐：毒雾每跳伤害 +50%
  const playerDmg = (TERRAIN_DEFS.miasma.playerBase + TERRAIN_DEFS.miasma.playerPerWave * (w - 1)) * miasmaMul;
  const enemyDmg = (TERRAIN_DEFS.miasma.enemyBase + TERRAIN_DEFS.miasma.enemyPerWave * (w - 1)) * miasmaMul;
  // 玩家：走 damageSoldier（正常吃护盾 / 无敌 / 受伤免疫；死亡原因记为 terrain）
  for (const p of players) {
    withCtx(p, () => {
      if (!soldiers.length) return;
      if (!playerTerrainAt('miasma')) return;
      damageSoldier(soldiers[0], playerDmg, 'terrain');
    });
  }
  // 敌人：固定环境伤害（随波次成长），首领伤害减半；不触发命中类效果
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.type === 'boss' && e.kind === 'ruin' && e.deathStarted && !e.deathDone) continue;
    if (!terrainAt(e.x, e.y, 'miasma')) continue;
    const dmg = enemyDmg * (e.type === 'boss' ? TERRAIN_DEFS.miasma.bossMul : 1);
    applyTerrainEnemyDamage(e, dmg);
  }
  // V1.74 余烬荒原：喷发中的余烬裂缝每跳对圈内玩家造成环境伤害并点燃
  // V1.83：地形会保留 —— 不再用 sceneId === 'ember' 把关，只要地图上还有余烬裂缝就照常喷发（离开余烬场景也在）
  if (terrains.some(t => t.type === 'ember')) {
    const edef = TERRAIN_DEFS.ember;
    const emberDmg = edef.playerBase + edef.playerPerWave * (w - 1);
    for (const p of players) {
      withCtx(p, () => {
        if (!soldiers.length) return;
        const t = playerTerrainAt('ember');
        if (!t || emberEruptPhase(t) !== 2) return;
        damageSoldier(soldiers[0], emberDmg, 'burn', 'fire');
        applyPlayerBurn(playerBurnDps(), edef.burnDur);
      });
    }
  }
}

// 障碍物阻挡：把圆形单位（玩家 / 小兵 / 敌人）从木桶 · 箱子 · 石柱 · 树木里推出来
function resolveObstacleCollision(ent, radius, list) {
  const arr = list || obstacles;
  for (let pass = 0; pass < 2; pass++) {
    let hit = false;
    for (const o of arr) {
      if (o.dead) continue;
      const or = o.type === 'tree' ? ((o.grow || 0) < 1 ? 0 : o.r) : o.r;
      if (or <= 0) continue;                                 // 还没长成的树不挡路（与挡子弹一致）
      const dx = ent.x - o.x, dy = ent.y - o.y;
      const min = radius + or;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      if (d < 0.001) {
        ent.x = o.x + min;                                   // 完全重合时随便推开
      } else {
        ent.x = o.x + (dx / d) * min;
        ent.y = o.y + (dy / d) * min;
      }
      hit = true;
    }
    if (!hit) break;
  }
}

// 首领碾压（V1.20）：首领体型大、走位由 AI 驱动，一旦抵住木桶 / 箱子 / 石柱就只能靠冲刺脱身，
// 所以让它在接触时直接碾碎这些「建筑」。树木特殊——不碾碎，改为**加速苏醒**：同样要读条，
// 只是按 bossAggroMul 倍速积累（3.5 倍 → 约 1s 苏醒；无小兵在旁时被自然消退拖到约 1.2s），撞完变树怪，首领自然脱身。
// 必须在 resolveEnemyCollisions() 的推出之前判定：否则首领先被推开，这一帧就不再接触了。
function crushObstaclesByBosses(dt) {
  for (const e of enemies) {
    if (e.dead || e.type !== 'boss') continue;
    for (const o of obstacles) {
      if (o.dead) continue;
      const or = o.type === 'tree' ? ((o.grow || 0) < 1 ? 0 : o.r) : o.r;   // 没长成的树不挡路，也不被撞醒
      if (or <= 0) continue;
      if (Math.hypot(e.x - o.x, e.y - o.y) >= e.r + or) continue;
      if (o.type === 'tree') {
        if (treeSpiritBless) o.aggro = 0;                                  // V1.62：树灵祝福下树木不再读条变身
        else if (!hiddenBossState) o.aggro = (o.aggro || 0) + dt * FLORA_CFG.tree.bossAggroMul;
      } else damageObstacle(o, 0, true);                                   // crushed：无视血量直接摧毁，且不给金币与经验
    }
  }
}

// 敌人之间的碰撞体积：互不重叠。
// 首领不被小怪推动（否则冲刺轨迹会被一堆小怪挤歪），其余按半径反比分配推开量（体型越大被推得越少）。
// V1.59 性能：先按 x 排序做扫描线，只比较 x 区间可能重叠的邻近敌人 —— 原来 150+ 敌时每帧 O(n²) 全量
// 两两判定约 1.6ms（resolveEnemyCollisions 占了整个 update 的大头），现在稀疏时近 O(n log n)。
function separateEnemies() {
  const list = [];
  let maxR = 0;
  for (const e of enemies) {
    if (e.dead || e.conv || e.kicked) continue;      // V1.51：汇聚中 / 被踢飞的树怪不参与互推（要能叠到一起融合）
    list.push(e);
    if (e.r > maxR) maxR = e.r;
  }
  const n = list.length;
  if (n < 2) return false;
  let moved = false;
  list.sort((a, b) => a.x - b.x);
  for (let i = 0; i < n; i++) {
    const a = list[i];
    const aR = a.r;
    const aBoss = a.type === 'boss';
    for (let j = i + 1; j < n; j++) {
      const b = list[j];
      if (b.x - a.x > aR + maxR) break;              // 后面的敌人 x 只会更远，不可能再与 a 重叠
      const minD = aR + b.r;
      const dx = b.x - a.x;
      if (dx >= minD || dx <= -minD) continue;       // x 间距已超过半径和（推挤后顺序可能略乱，双向判断）
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      let d = Math.sqrt(d2);
      let ux, uy;
      if (d < 0.001) { ux = 1; uy = 0; d = 1; }      // 完全重合：沿 +x 随便推开
      else { ux = dx / d; uy = dy / d; }
      const bBoss = b.type === 'boss';
      // V1.61：体质按面积（r²）分配推开量 —— 大体型更难被小怪挤动，减少大小体型互推时的穿插
      const aM = aR * aR, bM = b.r * b.r;
      const wa = (aBoss && bBoss) ? bM / (aM + bM) : aBoss ? 0 : bBoss ? 1 : bM / (aM + bM);
      const push = minD - d;
      a.x -= ux * push * wa;          a.y -= uy * push * wa;
      b.x += ux * push * (1 - wa);    b.y += uy * push * (1 - wa);
      moved = true;
    }
  }
  return moved;
}

// 敌人不能与小兵（玩家）重叠：把敌人逐个推出小兵的碰撞圈。
// 分离正好把它停在「相切」，所以接触伤害的判定要多留 CONTACT_PAD 的余量（见 updateEnemies）。
const CONTACT_PAD = 6;
const ENEMY_SQUAD_PAD = 2;   // V1.82：分离半径额外留 2px，碰撞更「实」，不容易蹭进模型里
// V1.82 小怪碰撞加固：与玩家重叠时不再被整块推开 —— 按体型 / 档位只吃一部分推力，其余反推士兵。
// 普通怪约吃 18% 推力，精英 / 天气元素 / 树怪更重，首领完全不让步（全部由士兵让开）。
// V1.86：推力再乘「玩家体型」—— 小小巨人（0.5）更难顶开怪、大大巨人（1.5）更容易推开。
// V1.89：顶怪再放软一档（V1.88 略硬）—— 仍然有重量、但推行更顺：
//   · 普通怪让出 48% 重叠量（V1.86 约 18% / V1.88 36% / V1.87 56%），精英·宝箱怪 30%、树怪 16%、天气元素 25% / 15%、Boss 0；
//     不做侧向滑移（保持正面顶开，不飘）；
//   · 移动阻力再降（普通 0.085、封顶 50%；V1.88 0.12 / 62%，V1.87 0.07 / 45%），单只普通怪约 5.5%；
//   · Boss 仍基本顶不动（推力 0 / 阻力 0.45），保持压迫感。
function enemyPushBodyFactor(bm) {
  return Math.max(0.5, Math.min(1.5, bm || 1));
}
function enemyPushShare(e, bm) {
  let base;
  if (e.type === 'boss') base = 0;
  else if (e.weatherMob && WEATHER_MOB_CFG[e.type]) base = WEATHER_MOB_CFG[e.type].elite ? 0.15 : 0.25;
  else if (e.type === 'treant') base = 0.16;
  else if (e.type === 'elite' || e.type === 'mimic') base = 0.30;
  else base = 0.48;
  return Math.min(0.85, base * enemyPushBodyFactor(bm));
}
// V1.89：顶着怪走时的移动阻力（0~0.50）—— 只在「朝敌人方向走」时生效；
//   小小巨人体型小阻力更高、大大巨人更容易把怪顶开。
function squadContactResist(dx, dy) {
  if (!soldiers.length || !enemies.length) return 0;
  const br = bodyR();
  let resist = 0;
  for (const s of soldiers) {
    for (const e of enemies) {
      if (e.dead || e.devStatic || e.conv || e.kicked) continue;
      const ex = e.x - s.x, ey = e.y - s.y;
      const d = Math.hypot(ex, ey);
      const reach = e.r + br + ENEMY_SQUAD_PAD + 7;
      if (d > reach) continue;
      const dot = d > 0.001 ? (ex * dx + ey * dy) / d : 1;
      if (dot < 0.15) continue;                 // 背着敌人 / 侧移不吃阻力
      let w;
      if (e.type === 'boss') w = 0.45;
      else if (e.weatherMob && WEATHER_MOB_CFG[e.type]) w = WEATHER_MOB_CFG[e.type].elite ? 0.12 : 0.075;
      else if (e.type === 'treant') w = 0.21;
      else if (e.type === 'elite' || e.type === 'mimic') w = 0.16;
      else w = 0.085;
      const k = 0.4 + 0.6 * Math.min(1, (reach - d) / Math.max(8, reach * 0.5));
      resist += w * k * dot;
    }
  }
  const bm = bodyMul() || 1;
  const bodyFact = Math.max(0.5, Math.min(1.6, 2.0 - 1.0 * bm));   // 0.5 → 1.5；1 → 1.0；1.5 → 0.5
  return Math.min(0.50, resist * bodyFact);
}
// V1.37 双人：**每名玩家的小兵**都要把敌人推开（否则敌人会叠在客机身上）。
// 单人局与改动前完全等价（players 只有 P1，循环退化成 for e { for s }）。
function separateEnemiesFromSquad() {
  let moved = false;
  for (const p of players) {
    const arr = soldiersOf(p);
    if (!arr.length) continue;
    const br = withCtx(p, () => bodyR());
    const bm = withCtx(p, () => bodyMul());
    const sq = squadOf(p);
    let sx = 0, sy = 0, cnt = 0;
    for (const e of enemies) {
      if (e.dead || e.devStatic || e.conv || e.kicked) continue;        // 调试：站桩敌人也不被玩家推开（V1.51 汇聚 / 踢飞同理）
      const share = enemyPushShare(e, bm);
      for (const s of arr) {
        const dx = e.x - s.x, dy = e.y - s.y;
        const minD = e.r + br + ENEMY_SQUAD_PAD;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2);
        if (d < 0.001) {                                                // 完全重合：沿 +x 分开，按重量分摊
          e.x = s.x + minD * share; e.y = s.y;
          sx -= minD * (1 - share); cnt++;
          moved = true;
          continue;
        }
        const push = minD - d;
        const ux = dx / d, uy = dy / d;
        if (share > 0) {
          // V1.89：保持无侧滑（怪沿正前方被顶开）；让出比例回到 48%，推行更顺但不轻飘
          e.x += ux * push * share;
          e.y += uy * push * share;
          moved = true;
        }
        if (share < 1) {
          sx -= ux * push * (1 - share);
          sy -= uy * push * (1 - share);
          cnt++;
          moved = true;
        }
      }
    }
    // V1.86：被挡住时整队一起让开（含队伍中心 = 镜头锚点）——
    //   旧版只推小兵、下一帧小兵又按 dt×10 急速吸回队形，导致画面「突然加速回弹 / 视角跳变」。
    if (cnt > 0) {
      const ax = sx / cnt, ay = sy / cnt;
      for (const s of arr) { s.x += ax; s.y += ay; }
      sq.x += ax; sq.y += ay;
    }
  }
  return moved;
}

function resolveEnemyCollisions() {
  // V1.59 性能：障碍物按 128px 网格建索引，每个敌人只检查附近格子里的障碍物
  // （原实现每个敌人每轮都扫全部 50~120 个障碍物，×2 轮 ×2 次调用 ≈ 数万次无谓距离计算）
  const solveObstacles = () => {
    let maxObsR = 0, maxEnemyR = 0;
    const activeObs = [];
    for (const o of obstacles) {
      if (o.dead) continue;
      const or = o.type === 'tree' ? ((o.grow || 0) < 1 ? 0 : o.r) : o.r;
      if (or <= 0) continue;
      activeObs.push(o);
      if (or > maxObsR) maxObsR = or;
    }
    if (!activeObs.length) return;
    for (const e of enemies) {
      if (e.dead || e.devStatic || e.conv || e.kicked) continue;
      if (e.r > maxEnemyR) maxEnemyR = e.r;
    }
    const CELL = 128;
    const grid = new Map();
    const keyOf = (cx, cy) => (cx * 73856093) ^ (cy * 19349663);
    for (const o of activeObs) {
      const k = keyOf(Math.floor(o.x / CELL), Math.floor(o.y / CELL));
      let bucket = grid.get(k);
      if (!bucket) { bucket = []; grid.set(k, bucket); }
      bucket.push(o);
    }
    const range = Math.max(1, Math.ceil((maxObsR + maxEnemyR) / CELL));
    const near = [];
    for (const e of enemies) {
      if (e.dead || e.devStatic || e.conv || e.kicked) continue;      // 调试：站桩敌人不被障碍物推动，保证待在放下的位置
      const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
      near.length = 0;
      for (let ox = -range; ox <= range; ox++) {
        for (let oy = -range; oy <= range; oy++) {
          const bucket = grid.get(keyOf(cx + ox, cy + oy));
          if (bucket) for (let i = 0; i < bucket.length; i++) near.push(bucket[i]);
        }
      }
      if (near.length) resolveObstacleCollision(e, e.r, near);
    }
  };
  solveObstacles();
  // 「敌人互推」与「推出玩家圈」交替迭代：两者会互相破坏对方的结果（小兵把敌人压成一层壳、
  // 壳上装不下就得往外挤），各跑各的收敛不彻底，交替投影能把密集堆叠理得更干净。
  // V1.61：从固定 2 趟改为「最多 3 趟、稳定即停」——稀疏场景第 1 趟无位移就提前结束（更快），
  //   密集堆叠多补一趟把残余重叠压下去。
  for (let pass = 0; pass < 3; pass++) {
    const a = separateEnemies();
    const b = separateEnemiesFromSquad();
    if (!a && !b) break;
  }
  // 收尾再解一次障碍物：上面的推挤可能把敌人挤进树木 / 石柱里（穿障比轻微重叠更显眼）
  solveObstacles();
}

// 世界变化：Boss 被击败后，地图上长出树木与藤蔓（有总量上限，避免过密）
function spawnFlora(treeCount, vineCount) {
  const c = FLORA_CFG.vine;
  if (hiddenBossState) treeCount = 0;   // V1.62：隐藏 BOSS 诞生期间锁定场上树木数量，不再长出新树
  // 上限随世界面积等比（V1.10 地图扩大后保持原有植物密度）
  const treeCap = Math.round(36 * AREA_SCALE), vineCap = Math.round(20 * AREA_SCALE);
  treeCount = Math.min(treeCount, Math.max(0, treeCap - obstacles.filter(o => o.type === 'tree').length));
  vineCount = Math.min(vineCount, Math.max(0, vineCap - vines.length));
  let guard = 0, added = 0;
  while (added < treeCount && guard++ < 1200) {
    const p = floraSpot(170, 400);                                             // 多数长在视野附近，便于看到生长过程
    if (Math.hypot(p.x - squad.x, p.y - squad.y) < 150) continue;              // 不在玩家脚下生成
    if (obstacles.some(o => Math.hypot(o.x - p.x, o.y - p.y) < o.r + FLORA_CFG.tree.r + 50)) continue;
    // grow: 0→1 生长动画，长成前不挡子弹、不积累苏醒进度
    obstacles.push({ x: p.x, y: p.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 0 });
    spawnParticles(p.x, p.y + FLORA_CFG.tree.r * 0.9, '#6b8f4a', 8);
    added++;
  }
  guard = 0; added = 0;
  while (added < vineCount && guard++ < 1200) {
    const p = floraSpot(250, 460);
    if (Math.hypot(p.x - squad.x, p.y - squad.y) < 220) continue;              // 与玩家保持安全距离
    if (vines.some(v => Math.hypot(v.x - p.x, v.y - p.y) < 150)) continue;
    // state 'grow'：长出动画，长成后才可触发缠绕
    vines.push({ x: p.x, y: p.y, state: 'grow', t: c.growTime, life: c.minLife + rngWorld() * (c.maxLife - c.minLife), cool: 0, scene: sceneId });
    spawnParticles(p.x, p.y, '#5fae3a', 8);
    added++;
  }
}

// 生成点：60% 落在玩家视野附近（距离 minD~maxD 的环带），其余在世界内随机
function floraSpot(minD, maxD) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (rngWorld() < 0.6) {
    const a = rngWorld() * Math.PI * 2;
    const d = minD + rngWorld() * (maxD - minD);
    return {
      x: clamp(squad.x + Math.cos(a) * d, 60, WORLD.w - 60),
      y: clamp(squad.y + Math.sin(a) * d, 60, WORLD.h - 60),
    };
  }
  return { x: 60 + rngWorld() * (WORLD.w - 120), y: 60 + rngWorld() * (WORLD.h - 120) };
}

// 树木被长时间靠近 → 苏醒为树怪
function awakenTree(o) {
  o.dead = true;
  shake = Math.min(10, shake + 3);
  sfxExplode();
  spawnParticles(o.x, o.y, '#4e7a3a', 24);
  spawnParticles(o.x, o.y, '#8a6a3a', 10);
  // V1.51 树林庇护：站在树旁（沿用唤醒树怪的读条）唤醒的不再是敌人，而是友方树灵
  if (forestBlessed) {
    if (forestAllies.length >= HIDDEN_BOSS.allyMax) { spawnFloatText(o.x, o.y - o.r - 16, '树灵已满', '#9be060'); return; }
    forestAllies.push({ x: o.x, y: o.y, hp: HIDDEN_BOSS.allyHp, maxHp: HIDDEN_BOSS.allyHp, r: ENEMY_TYPES.treant.r, atkCd: 0, slamT: 0 });
    spawnParticles(o.x, o.y, '#8fe06a', 16);
    spawnFloatText(o.x, o.y - o.r - 16, '树灵参战！', '#9be060');
    return;
  }
  spawnFloatText(o.x, o.y - o.r - 16, '树怪苏醒！', '#8fe06a');
  spawnEnemy('treant', o.x, o.y);
}

// ==================== V1.78 场景 Boss 模块（熔核巨像 / 霜牙领主） ====================
// 常驻 6 模块：被动 / 区域 / 弹幕 / 冲锋 / 召唤 / 爆裂；P2 只缩冷却与前摇、增加数量、提高移速。
function updateSceneBoss(e, target, dt) {
  const cfg = SCENE_BOSS_CFG[e.kind];
  if (!cfg) return;
  const p2 = !!e.phase2;
  const cdMul = sceneBossCdMul(e);
  const windMul = sceneBossWindMul(e);

  // 爆裂模块：按已损失血量触发（P1 每 20% / P2 每 15%）
  let guard = 0;
  while (e.sbBurstNext > 0 && e.hp <= e.maxHp * e.sbBurstNext && guard++ < 6) {
    triggerSceneBurst(e);
    e.sbBurstNext = Math.max(0, e.sbBurstNext - (p2 ? cfg.burst.step2 : cfg.burst.step));
  }

  // 弹幕前摇（熔岩弹幕 / 冰晶弹幕）：站定读到点再射
  if (e.sbFanWind > 0) {
    e.sbFanWind -= dt;
    if (e.sbFanWind <= 0) fireSceneBossFan(e, target);
    return;
  }
  // 寒冰吐息前摇
  if (e.sbBreathT > 0) {
    e.sbBreathT -= dt;
    if (e.sbBreathT <= 0) resolveFrostBreath(e);
    return;
  }

  // 各模块独立冷却 + 全局施法槽（一次只起手一个技能，避免同帧倾泻）
  if (e.sbCastCd > 0) e.sbCastCd -= dt;
  if (e.sbAoeCd > 0) e.sbAoeCd -= dt;
  if (e.sbFanCd > 0) e.sbFanCd -= dt;
  if (e.sbChargeCd > 0) e.sbChargeCd -= dt;
  if (e.sbSummonCd > 0) e.sbSummonCd -= dt;
  if (e.sbCastCd > 0) return;

  const tryAoe = () => {
    if (e.sbAoeCd > 0) return false;
    e.sbAoeCd = cfg.aoe.cd * cdMul;
    if (e.kind === 'ember_colossus') startEmberEruption(e, target);
    else startFrostBreath(e, target);
    e.sbCastCd = 0.9 * bossCdMul(e);
    return true;
  };
  const tryFan = () => {
    if (e.sbFanCd > 0) return false;
    e.sbFanCd = cfg.fan.cd * cdMul;
    e.sbFanWind = Math.max(0.25, cfg.fan.wind * windMul);
    e.sbCastCd = 1.0 * bossCdMul(e);
    return true;
  };
  const tryCharge = () => {
    if (e.sbChargeCd > 0) return false;
    e.sbChargeCd = cfg.charge.cd * cdMul;
    enterBossCharge(e, Math.max(ENEMY_WARN_MIN, cfg.charge.wind * windMul));
    e.sbCastCd = 1.1 * bossCdMul(e);
    return true;
  };
  const trySummon = () => {
    if (e.sbSummonCd > 0) return false;
    e.sbSummonCd = cfg.summon.cd * cdMul;
    summonSceneMinions(e);
    e.sbCastCd = 0.8 * bossCdMul(e);
    return true;
  };
  // P1 偏区域压制：区域 > 弹幕 > 冲锋 > 召唤；P2 偏近身压制：冲锋 > 弹幕 > 区域 > 召唤
  if (p2) {
    if (tryCharge() || tryFan() || tryAoe() || trySummon()) return;
  } else {
    if (tryAoe() || tryFan() || tryCharge() || trySummon()) return;
  }
}

// 熔核巨像 · 地火喷发：玩家脚下 + 自身周围的 3（狂暴 5）个红圈，1.0s 后喷发（伤害 + 点燃）
function startEmberEruption(e, target) {
  const cfg = SCENE_BOSS_CFG.ember_colossus.aoe;
  const n = e.phase2 ? cfg.n2 : cfg.n;
  const tpos = target && target !== squad ? target : { x: squad.x, y: squad.y };
  const pts = [{ x: tpos.x, y: tpos.y }];
  for (let i = 1; i < n; i++) {
    const aroundSelf = i % 2 === 1;
    const cx = aroundSelf ? e.x : tpos.x, cy = aroundSelf ? e.y : tpos.y;
    const a = rngCombat() * Math.PI * 2;
    const rr = 70 + rngCombat() * 90;
    pts.push({
      x: Math.max(30, Math.min(WORLD.w - 30, cx + Math.cos(a) * rr)),
      y: Math.max(30, Math.min(WORLD.h - 30, cy + Math.sin(a) * rr)),
    });
  }
  const wind = cfg.wind * sceneBossWindMul(e);
  for (const pt of pts) {
    enemyStrikes.push({
      kind: 'erupt', x: pt.x, y: pt.y, r: cfg.r, t: wind, maxT: wind, phase: 'warn',
      dmg: cfg.dmg * enemyDmgScale(), elem: 'fire', burnT: 3,
    });
  }
  spawnParticles(e.x, e.y, '#ff8a3d', 12);
}

// 霜牙领主 · 寒冰吐息：正面扇形预警 1.2s → 锥形冰雾（伤害 + 霜寒 + 概率冻结）+ 地面霜寒带
function startFrostBreath(e, target) {
  const cfg = SCENE_BOSS_CFG.frost_lord.aoe;
  const wind = cfg.wind * sceneBossWindMul(e);
  e.sbBreathT = wind;
  e.sbBreathMax = wind;
  e.sbBreathAng = target ? Math.atan2(target.y - e.y, target.x - e.x) : 0;
  spawnParticles(e.x + Math.cos(e.sbBreathAng) * e.r, e.y + Math.sin(e.sbBreathAng) * e.r, '#a9e4ff', 12);
}
function resolveFrostBreath(e) {
  const cfg = SCENE_BOSS_CFG.frost_lord.aoe;
  const range = cfg.range;
  const ang = e.sbBreathAng || 0;
  const owners = new Set();
  let hitAny = false;
  forEachSoldierAll(so => {
    const dx = so.x - e.x, dy = so.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d > range + so.r || d < 1) return;
    let diff = Math.atan2(dy, dx) - ang;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > cfg.arcHalf) return;
    const owner = playerOf(so);
    if (!owner || owners.has(owner)) return;
    owners.add(owner);
    const dmg = cfg.dmg * enemyDmgScale() * (e.buffDmg || 1);
    withCtx(owner, () => {
      if (!soldiers.length) return;
      damageSoldier(so, dmg, 'skill', 'ice');
      applyPlayerFrost(cfg.frost, 2.5);
      if (rngCombat() < cfg.freezeChance) tryFreezePlayer(1, PLAYER_DEBUFF_CFG.freeze.dur);
    });
    hitAny = true;
  });
  for (let i = 0; i < cfg.zoneCount; i++) {
    const rr = range * (0.55 + 0.3 * i);
    addBossZone(e, e.x + Math.cos(ang) * rr, e.y + Math.sin(ang) * rr);
  }
  spawnParticles(e.x + Math.cos(ang) * range * 0.5, e.y + Math.sin(ang) * range * 0.5, '#dff6ff', 20);
  sfxIce();
  shake = Math.min(10, shake + (hitAny ? 3 : 1));
}

// 弹幕模块：熔岩弹幕 / 冰晶弹幕 —— 朝玩家扇形铺开（P2 数量增加，可躲）
function fireSceneBossFan(e, target) {
  const cfg = SCENE_BOSS_CFG[e.kind].fan;
  const n = e.phase2 ? cfg.n2 : cfg.n;
  const aim = target || nearestSoldier(e.x, e.y) || squad;
  const base = aim ? Math.atan2(aim.y - e.y, aim.x - e.x) : 0;
  const isFrost = e.kind === 'frost_lord';
  for (let i = 0; i < n; i++) {
    const a = base + (i - (n - 1) / 2) * cfg.spread;
    enemyBullets.push({
      x: e.x, y: e.y, vx: Math.cos(a) * cfg.speed, vy: Math.sin(a) * cfg.speed,
      dmg: cfg.dmg * enemyDmgScale() * (e.buffDmg || 1), r: 5.5,
      fire: !isFrost, ice: isFrost,
      burnT: isFrost ? 0 : (cfg.burnT || 3), burnDps: isFrost ? 0 : undefined,
      frostStacks: isFrost ? cfg.frost : 0, frostDur: 2,
      freezeChance: isFrost ? cfg.freezeChance : 0, freezeDur: PLAYER_DEBUFF_CFG.freeze.dur,
      color: isFrost ? '#a9e4ff' : '#ffb347',
    });
  }
  spawnParticles(e.x, e.y, isFrost ? '#a9e4ff' : '#ff8a3d', 12);
  if (isFrost) sfxIce(); else sfxFireball();
}

// 召唤模块：召出当前场景的专属小怪（余烬鬼火 / 霜牙狼），同场有上限
function summonSceneMinions(e) {
  const cfg = SCENE_BOSS_CFG[e.kind];
  const cap = e.phase2 ? cfg.summon.cap2 : cfg.summon.cap;
  let alive = 0;
  for (const o of enemies) if (!o.dead && o.summonedBy === e.kind) alive++;
  const n = Math.min(e.phase2 ? cfg.summon.n2 : cfg.summon.n, Math.max(0, cap - alive));
  if (n <= 0) return;
  for (let i = 0; i < n; i++) {
    const a = rngCombat() * Math.PI * 2, rr = 50 + rngCombat() * 70;
    spawnEnemy(cfg.summonType,
      Math.max(30, Math.min(WORLD.w - 30, e.x + Math.cos(a) * rr)),
      Math.max(30, Math.min(WORLD.h - 30, e.y + Math.sin(a) * rr)),
      { summonedBy: e.kind });
  }
  spawnParticles(e.x, e.y, cfg.passiveColor, 14);
  spawnFloatText(e.x, e.y - e.r - 22, '召唤 ' + cfg.summonName, '#ffd35c');
}

// 爆裂模块：三波扩散红圈 / 冰环（每波 0.6s 间隔）；V1.86：改为「跟随震击」——
//   预警期间震击圈以 170px/s 追踪最近的玩家小兵（玩家移速更快可以走位甩开），到位后锁圈结算
const BURST_FOLLOW_SPEED = 170;
function triggerSceneBurst(e) {
  const cfg = SCENE_BOSS_CFG[e.kind];
  const b = cfg.burst;
  const base = b.r0 * (e.phase2 ? 1.15 : 1);
  for (let i = 0; i < b.waves; i++) {
    const t = 0.9 + i * b.waveGap;
    enemyStrikes.push({
      kind: 'burst', x: e.x, y: e.y, r: base + i * b.rStep,
      t, maxT: t, phase: 'warn', dmg: b.dmg * enemyDmgScale(),
      elem: cfg.passive,
      frost: b.frost || 0,
      freeze: (cfg.passive === 'ice' && i === b.waves - 1) ? (b.freezeThird || 0) : 0,
      waveIdx: i + 1,
      follow: true,
    });
  }
  spawnParticles(e.x, e.y, cfg.passiveColor, 18);
  shake = Math.min(10, shake + 2);
}

// 冲锋路径：每隔 0.1s 在当前脚下留一块岩浆带 / 霜寒带（上限寿命走 zone.life）
function dropSceneBossTrail(e, dt) {
  e.sbTrailT = (e.sbTrailT || 0) - dt;
  if (e.sbTrailT > 0) return;
  e.sbTrailT = 0.10;
  addBossZone(e, e.x, e.y);
}
function addBossZone(e, x, y) {
  const cfg = SCENE_BOSS_CFG[e.kind];
  if (!cfg) return;
  const z = cfg.zone;
  const life = e.phase2 ? z.life2 : z.life;
  enemyStrikes.push({
    kind: 'zone', zone: z.kind, x, y, r: z.r,
    t: life, maxT: life, phase: 'zone',
    tick: 0, tickEvery: z.tick,
    dmg: (z.dmg || 0) * enemyDmgScale(),
    burnT: z.burnT || 0, frost: z.frost || 0, frostTime: z.frostTime || 2,
  });
}

// 召唤者：在玩家附近画召唤阵读条（0.9s 预警）后冒出小怪
function updateSummonerBoss(e, target, dt) {
  // （V1.25.1 停用）玩家贴近 150 内时闪现到距玩家 340 的另一侧。
  // 理由：纯挪位置、无伤害，瞬移表现为「突然消失再出现」，不易读；代码保留以便恢复。
  // const d = Math.hypot(target.x - e.x, target.y - e.y);
  // if (e.blinkCd <= 0 && d < 150) {
  //   const a = Math.atan2(e.y - target.y, e.x - target.x) + (Math.random() - 0.5) * 1.4;
  //   spawnParticles(e.x, e.y, '#16a085', 16);
  //   e.x = target.x + Math.cos(a) * BOSS_BLINK.r;
  //   e.y = target.y + Math.sin(a) * BOSS_BLINK.r;
  //   clampBossInWorld(e);
  //   spawnParticles(e.x, e.y, '#16a085', 16);
  //   e.blinkCd = BOSS_BLINK.cd;
  //   e.orbitDir = -e.orbitDir;                          // 换个绕行方向，免得刚落地又绕回去（V1.26.3 起绕行方向不再自动翻转）
  //   return;
  // }
  e.sumCd -= dt;
  if (e.sumCd <= 0) {
    e.sumCd = (e.phase2 ? 3.8 : 5.4) * bossCdMul(e);

    e.castType = 'summon';
    e.castT = BOSS_SUMMON.wind;
    const a = rngWorld() * Math.PI * 2, rr = rngWorld() * 120;
    e.castX = Math.max(40, Math.min(WORLD.w - 40, target.x + Math.cos(a) * rr));
    e.castY = Math.max(40, Math.min(WORLD.h - 40, target.y + Math.sin(a) * rr));
    spawnParticles(e.castX, e.castY, '#4dd07a', 8);
  }
}

// 召唤阵落成：从阵里冒出小怪，并给它们套一层护盾（随 enemyDmgScale() 线性成长）
function resolveBossCast(e) {
  if (e.castType !== 'summon') return;
  e.castType = '';
  const n = e.phase2 ? 3 : 2;
  const gain = 18 * enemyDmgScale();
  for (let i = 0; i < n; i++) {
    const type = rngWorld() < 0.5 ? 'grunt' : 'fast';
    const a = rngWorld() * Math.PI * 2, rr = rngWorld() * BOSS_SUMMON.r * 0.65;
    const before = enemies.length;
    spawnEnemy(type, e.castX + Math.cos(a) * rr, e.castY + Math.sin(a) * rr);
    for (let j = before; j < enemies.length; j++) {
      const o = enemies[j];
      o.contractMinion = true;                     // V1.67：契约随从（存活时为召唤者提供免伤）
      o.shieldMax = Math.min(o.maxHp * 0.5, o.shieldMax + gain);
      o.shield = o.shieldMax;
    }
  }
  spawnBlast(e.castX, e.castY, BOSS_SUMMON.r * 0.8);
  spawnParticles(e.castX, e.castY, '#4dd07a', 18);
  sfxExplode();
  shake = Math.min(10, shake + 2);
}

// 分裂者：向前突进撕咬（带伤害的位移）；血量每掉一档还会裂出一只分身（见 tryBossSplitOff）
function updateSplitterBoss(e, target, dt) {
  // V1.35：突进撕咬前先摆 0.5s 前摇（原地蓄势、地面画锯齿预警），时间到才真正扑出去
  if (e.biteWind > 0) {
    e.biteWind -= dt;
    if (e.biteWind <= 0) {
      const a = Math.atan2(target.y - e.y, target.x - e.x);
      e.skillDirX = Math.cos(a);
      e.skillDirY = Math.sin(a);
      e.dashSpd = BOSS_BITE.speed;
      e.dashT = BOSS_BITE.time;
      e.dashDamage = BOSS_BITE.dmg;
      e.dashKind = 'bite';
      e.skillHit = new Set();
    }
    return;
  }
  e.skillCd -= dt;
  if (e.skillCd > 0) return;
  const d = Math.hypot(target.x - e.x, target.y - e.y);
  // 已经贴到身上（接触伤害范围内）就不必突进，1.2s 后再判断。
  // V1.26.2：阈值从 e.r + 70（116）改成真正的接触距离（66）—— 它自己就停在 orbitR = 110，
  // 旧阈值把它一直判成「贴脸」，撕咬从来没触发过。
  if (d <= e.r + bodyR() + CONTACT_PAD) { e.skillCd = 1.2; return; }
  e.skillCd = (e.phase2 ? 3.2 : 4.6) * bossCdMul(e);
  e.biteWind = ENEMY_WARN_MIN;
}

// 分裂者的被动：血量每损失一档（80% / 60%）原地裂出一只低血分身，上限 2 只（避免越打越多）
function tryBossSplitOff(e) {
  if (e.splitLeft <= 0) return;
  if (e.hp > e.maxHp * e.splitAt) return;
  e.splitLeft--;
  e.splitAt -= 0.2;
  const a = rngWorld() * Math.PI * 2, d = e.r + 50;
  // V1.67 专属词条「裂变」：分身血量 50% → 75%
  spawnEnemy('elite', e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, { affixes: [], hpMul: hasBossAffix(e, 'ex_splitter') ? 0.75 : 0.5 });
  spawnParticles(e.x, e.y, '#d35400', 14);
}

// V1.76 二阶段「咏唱」：站桩读条 2.5 秒；期间对首领造成 10% 最大生命伤害可打断（短虚弱），否则放双缺口弹幕墙
function startBarrageCast(e) {
  e.barrageCastT = BARRAGE_MECH.castWind;
  e.barrageCastHp = Math.max(1, e.maxHp * BARRAGE_MECH.castHpPct);
  e.barrageCastAcc = 0;
  e.burstWarnT = 0;
  e.spiralT = 0;
  e.spiralDual = false;
  e.gapShotT = 0;
  spawnParticles(e.x, e.y, '#c08bff', 18);
  spawnFloatText(e.x, e.y - e.r - 26, '咏唱！', '#d09bff');
}
function resolveBarrageCast(e) {
  e.barrageCastT = 0;
  e.barrageCastHp = 0;
  e.barrageCastAcc = 0;
  fireBarrageWall(e, { count: BARRAGE_MECH.castWallN, speed: BARRAGE_MECH.castWallSpeed, dmg: BARRAGE_MECH.castWallDmg, gapCount: 2, noGapShot: true });
  spawnParticles(e.x, e.y, '#e0b3ff', 24);
  shake = Math.min(12, shake + 4);
  e.burstCd = 1.8;
  e.barrageCastCd = BARRAGE_MECH.castCd;
}
function damageBarrageCast(e, dmg) {
  if (!(e.barrageCastT > 0) || !(e.barrageCastHp > 0)) return;
  e.barrageCastAcc = (e.barrageCastAcc || 0) + dmg;
  if (e.barrageCastAcc < e.barrageCastHp) return;
  e.barrageCastT = 0;
  e.barrageCastHp = 0;
  e.barrageCastAcc = 0;
  e.barrageCastCd = BARRAGE_MECH.castCd;
  e.burstCd = BARRAGE_MECH.castWeak;       // 短虚弱：暂停出招 2 秒
  spawnFloatText(e.x, e.y - e.r - 24, '咏唱打断！', '#ffe066');
  spawnParticles(e.x, e.y, '#ffe066', 18);
  shake = Math.min(10, shake + 3);
}

// 弹幕者技能模组：环形弹幕 → 瞄准扇射 → 螺旋扫射 → 弹幕墙 → 奥术回旋（V1.91 新增第 5 招）
// 二阶段追加第 6 招「交叉双螺旋」+ V1.76「咏唱打断」；弹幕墙附带缺口狙击
function updateBarrageBoss(e, target, dt) {
  // V1.76 缺口狙击：延迟到点朝缺口方向补一轮扇射
  if (e.gapShotT > 0) {
    e.gapShotT -= dt;
    if (e.gapShotT <= 0) {
      fireBossFan(e, target, e.phase2 ? BARRAGE_MECH.gapFanP2 : BARRAGE_MECH.gapFan,
        BARRAGE_MECH.gapSpread, BARRAGE_MECH.gapSpeed, BARRAGE_MECH.gapDmg, e.gapShotAng);
      spawnParticles(e.x, e.y, '#d09bff', 10);
    }
  }
  // V1.76 二阶段咏唱：读条期间站桩不打弹幕，可被打断
  if (e.phase2) {
    if (e.barrageCastT > 0) {
      e.barrageCastT -= dt;
      if (e.barrageCastT <= 0) resolveBarrageCast(e);
      return;
    }
    if (e.barrageCastCd === undefined) e.barrageCastCd = BARRAGE_MECH.castCd;
    if (e.barrageCastCd > 0) e.barrageCastCd -= dt;
    else if (e.spiralT <= 0 && e.burstWarnT <= 0) {
      startBarrageCast(e);
      return;
    }
  }
  // 螺旋扫射进行中：连续甩出旋转弹幕（双螺旋 = 同时甩出一股反向的）
  if (e.spiralT > 0) {
    e.spiralT -= dt;
    e.spiralFireT = (e.spiralFireT || 0) - dt;
    if (e.spiralFireT <= 0) {
      e.spiralFireT = 0.10;                                   // V1.91：0.11 → 0.10
      e.spiral = (e.spiral || 0) + 0.5;
      fireBossRing(e, 5, 215, 8, e.spiral);                   // V1.91：4 发 205 伤害 7 → 5 发 215 伤害 8
      if (e.spiralDual) fireBossRing(e, 5, 215, 8, -e.spiral);
    }
  }

  // V1.35：技能预警（0.5s 蓄能环）走完才真正甩招
  if (e.burstWarnT > 0) {
    e.burstWarnT -= dt;
    if (e.burstWarnT > 0) return;
    fireBarrageSkill(e, target);
    return;
  }

  e.burstCd -= dt;
  if (e.burstCd > 0) return;

  // V1.35：选中技能后先亮 0.5s 蓄能环（可视化预警），时间到才真正甩出去
  e.burstWarnT = ENEMY_WARN_MIN;
}

// 弹幕者真正放招（由上面的 0.5s 预警倒计时到点后调用）
// V1.91 增强：一阶段 5 招 / 二阶段 6 招（新增「奥术回旋」），环形 / 扇射 / 螺旋 / 弹幕墙密度与弹速整体上调、冷却缩短
function fireBarrageSkill(e, target) {
  e.skillIdx = ((e.skillIdx || 0) + 1) % (e.phase2 ? 6 : 5);
  e.spiralDual = false;
  if (e.skillIdx === 0) {
    fireBossRing(e, e.phase2 ? 18 : 14, 220, 10, 0);         // 环形弹幕（V1.75：10/14 → 12/16；V1.91：12/16 → 14/18，弹速 215 → 220，伤害 9 → 10）
    spawnParticles(e.x, e.y, '#c08bff', 12);
    e.burstCd = (e.phase2 ? 1.4 : 2.0) * bossCdMul(e);
  } else if (e.skillIdx === 1) {
    fireBossFan(e, target, e.phase2 ? 11 : 9, 0.16, 255, 11); // 瞄准扇射（V1.75：5/7 → 7/9；V1.91：7/9 → 9/11，弹速 245 → 255，伤害 10 → 11）
    e.burstCd = (e.phase2 ? 1.3 : 1.9) * bossCdMul(e);
  } else if (e.skillIdx === 2) {
    e.spiralT = e.phase2 ? 1.9 : 1.5;                        // 螺旋扫射（V1.91：持续 1.3/1.7 → 1.5/1.9）
    e.spiralFireT = 0;
    e.burstCd = (e.phase2 ? 2.9 : 3.6) * bossCdMul(e);
  } else if (e.skillIdx === 3) {
    fireBarrageWall(e);                                      // 弹幕墙（V1.25：一阶段即开放；V1.91：18 → 20 格）
    e.burstCd = (e.phase2 ? 2.5 : 3.1) * bossCdMul(e);
  } else if (e.skillIdx === 4) {
    // V1.91 奥术回旋：两圈反向弧线裂弹（交错成网，迫使走位穿过旋转的弧线缝隙）
    const n = e.phase2 ? BARRAGE_MECH.curveNP2 : BARRAGE_MECH.curveN;
    const base = rngCombat() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = base + (Math.PI * 2 / n) * i;
      makeBarrageBullet(e, a, BARRAGE_MECH.curveSpeed, BARRAGE_MECH.curveDmg, BARRAGE_MECH.curveSpin);
      makeBarrageBullet(e, a + Math.PI / n, BARRAGE_MECH.curveSpeed, BARRAGE_MECH.curveDmg, -BARRAGE_MECH.curveSpin);
    }
    spawnParticles(e.x, e.y, '#c08bff', 16);
    e.burstCd = (e.phase2 ? BARRAGE_MECH.curveCdP2 : BARRAGE_MECH.curveCd) * bossCdMul(e);
  } else {
    e.spiralT = 2.1;                                         // 二阶段专属：交叉双螺旋（V1.91：1.9 → 2.1）
    e.spiralFireT = 0;
    e.spiralDual = true;
    e.burstCd = 2.8 * bossCdMul(e);
  }
}

// 增益精英（V1.38）：每帧刷新一次全场的「是否在某只增益者光环内」。
//   多个光环不叠加、取最高；血量 < 10% 的增益者光环翻倍（+30% → +60%）。
function refreshEnemyAuras() {
  for (const e of enemies) { e.buffSpd = 1; e.buffDmg = 1; }
  for (const b of enemies) {
    if (b.dead || b.type !== 'elite' || b.eliteKind !== 'buffer') continue;
    const mul = 1 + ELITE_BUFFER.speed * (b.hp <= b.maxHp * ELITE_BUFFER.lowHp ? 2 : 1);
    for (const e of enemies) {
      if (e.dead || e === b) continue;
      if (Math.hypot(e.x - b.x, e.y - b.y) > ELITE_BUFFER.radius + e.r) continue;
      if (mul > (e.buffSpd || 1)) e.buffSpd = mul;
      if (mul > (e.buffDmg || 1)) e.buffDmg = mul;
    }
  }
}

// 被增益标识（V1.41）：0 = 未被增益；1 = 被 +30% 增益；2 = 被低血增益者加倍（+60%）。渲染层只读它。
function enemyBuffMark(e) {
  const m = Math.max(e.buffSpd || 1, e.buffDmg || 1);
  if (m <= 1.001) return 0;
  return m >= 1 + ELITE_BUFFER.speed * 2 - 0.001 ? 2 : 1;
}

function updateEnemies(dt) {
  refreshEnemyAuras();
  // V1.45 机枪过热：3 秒未命中掉 1 层（持续命中可维持满层）
  for (const e of enemies) {
    if ((e.heat || 0) > 0 && gameTime - (e.heatT || 0) >= LASER_OVERHEAT.decaySec) {
      e.heat--;
      e.heatT = gameTime;
    }
  }
  for (const e of enemies) {
    const burn = burnTotalDps(e);
    if (burn > 0) {
      const dealt = burn * dt;
      e.hp -= dealt;
      creditPlayer(e.burnBy, dealt, false);      // 世界相位没有上下文，记账靠施加时记下的 burnBy
      if (e.burnT > 0) e.burnT = Math.max(0, e.burnT - dt);
      if (e.burnExtra && e.burnExtra.length) {
        for (const b of e.burnExtra) b.t -= dt;
        e.burnExtra = e.burnExtra.filter(b => b.t > 0);
      }
      if (e.hp <= 0) {
        const cageBurnKill = !!(e.burnExtra && e.burnExtra.some(b => b.cage));
        if (cageBurnKill) inTombDmg++;
        try { killEnemy(e, e.burnBy); } finally { if (cageBurnKill) inTombDmg--; }
        continue;
      }
    }

    // 割裂（镰刀）：每秒结算一次 DoT，不进任何伤害乘区
    if (e.bleedT > 0) {
      const dealt = (e.bleedDps || 0) * dt;
      e.hp -= dealt;
      creditPlayer(e.bleedBy, dealt, false);
      e.bleedT = Math.max(0, e.bleedT - dt);
      if (e.bleedT <= 0) e.bleedDps = 0;
      if (e.hp <= 0) { killEnemy(e, e.bleedBy, true); continue; }   // 割裂是镰刀的 DoT → 记镰刀击杀
    }

    // 剑印（飞剑）：计时递减，归零后不再提供易伤
    if (e.markT > 0) e.markT = Math.max(0, e.markT - dt);

    // 宠物标记（龙威 / 绝对零度）：计时递减，归零后不再提供易伤
    if (e.aweT > 0) {
      e.aweT = Math.max(0, e.aweT - dt);
      if (e.aweT <= 0) e.aweVuln = 0;
    }

    // 状态抗性递减（点燃 / 减速 / 冰冻三类各自独立）
    if (e.resistBurnT > 0) e.resistBurnT = Math.max(0, e.resistBurnT - dt);
    if (e.resistFrostT > 0) e.resistFrostT = Math.max(0, e.resistFrostT - dt);
    if (e.resistFreezeT > 0) e.resistFreezeT = Math.max(0, e.resistFreezeT - dt);
    if (e.resistParaT > 0) e.resistParaT = Math.max(0, e.resistParaT - dt);
    if (e.frostAccum > 0) {
      e.frostAccumT = (e.frostAccumT || 0) + dt;
      if (e.frostAccumT >= LASER_FROST_CFG.decay) { e.frostAccum = 0; e.frostAccumT = 0; }
    }
    if (e.frostTombT > 0) e.frostTombT = Math.max(0, e.frostTombT - dt);

    // 霜冻减速 / 冰冻计时
    if (e.frostT > 0) {
      e.frostT -= dt;
      if (e.frostT <= 0) { e.frostT = 0; e.frostMul = 1; }
    }
    if (e.treeSlowT > 0) e.treeSlowT = Math.max(0, e.treeSlowT - dt);   // V1.62 树灵祝福光环减速
    if (e.freezeT > 0) e.freezeT = Math.max(0, e.freezeT - dt);
    if (e.paralyzeT > 0) {
      e.paralyzeT = Math.max(0, e.paralyzeT - dt);
      if (e.paralyzeT > 0) continue;   // V1.79 修订：雷电麻痹期间停住 AI / 攻击（短停顿）
    }

    // 击退平滑位移 + 衰减 + 抗性计时
    if (e.devStatic) { e.kbx = 0; e.kby = 0; }                     // 调试：站桩敌人不吃击退
    e.x += e.kbx * dt;
    e.y += e.kby * dt;
    const damp = Math.max(0, 1 - 6 * dt);
    e.kbx *= damp;
    e.kby *= damp;
    if (e.kbT > 0) e.kbT -= dt;

    // 敌方护盾自动恢复（破盾后延迟开始）
    if (e.shieldMax > 0 && e.shield < e.shieldMax) {
      if (e.shieldRegenT > 0) e.shieldRegenT -= dt;
      else e.shield = Math.min(e.shieldMax, e.shield + CFG.shieldRegenRate * dt);
    }

    const def = ENEMY_TYPES[e.type];
    const t = nearestSoldier(e.x, e.y);
    const target = t || squad;

    // V1.51 隐藏 BOSS 汇聚 / 踢飞 / 灰化：树怪在这些状态下不跑常规 AI
    if (e.type === 'treant') {
      if (e.kicked || e.conv) continue;
      // V1.54：树林祝福复活后，绿色树怪逐渐减速并变回树木（不再攻击；走完 revertTime 后扎根成树）
      if (e.revertT > 0) {
        e.revertT -= dt;
        if (e.revertT <= 0) {
          e.revertT = 0;
          obstacles.push({ x: e.x, y: e.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
          spawnParticles(e.x, e.y, '#6b8f4a', 12);
          spawnFloatText(e.x, e.y - e.r * 2, '变回树木', '#9be060');
          e.dead = true;      // 不走 killEnemy：不给经验 / 击杀数
          continue;
        }
        moveEnemy(e, target, dt);
        continue;
      }
      if (e.bossMinion && (e.greyT || 0) < 1) {
        e.greyT = Math.min(1, (e.greyT || 0) + dt / 2.5);
        if (e.greyT >= 1) { spawnFloatText(e.x, e.y - e.r * 2, '灰化完成', '#c8d0cc'); spawnParticles(e.x, e.y, '#9aa59a', 12); }
        continue;
      }
      if (e.fromBoss && !hiddenBossActive && !e.enraged) enrageSownEnemy(e);
    }
    // V1.51 小怪也会主动攻击友方树怪（树林庇护后天苏醒的树灵）
    if (forestAllies.length && e.type !== 'boss' && !e.devPeaceful) {
      const al = nearestForestAlly(e.x, e.y);
      if (al && Math.hypot(al.x - e.x, al.y - e.y) < 170) {
        const d = Math.hypot(al.x - e.x, al.y - e.y);
        if (d > e.r + al.r + 10) moveEnemy(e, al, dt);
        else {
          e.atkCd -= dt;
          if (e.atkCd <= 0) { damageForestAlly(al, enemyDmg(e)); e.atkCd = 1.0; }
        }
        continue;
      }
    }

    if ((e.type === 'ranged' || e.type === 'ember_spitter' || e.type === 'ice_archer') && t) {
      const d = Math.hypot(t.x - e.x, t.y - e.y);
      if (d > def.range * enemyWeatherRangeMul(e)) {
        e.warnT = 0;                                  // 目标走出射程：取消蓄能
        moveEnemy(e, t, dt);
      } else if (e.warnT > 0) {
        e.warnT -= dt;                                // 蓄能中站定（地面 / 头顶有可视化预警）
        if (e.warnT <= 0) { fireEnemyBullet(e, t); e.shootCd = def.shootInterval; }
      } else {
        e.shootCd -= dt;
        if (e.shootCd <= 0) e.warnT = ENEMY_WARN_SHOT;   // V1.35：先预警 0.55s 再开火
      }
    } else if (e.type === 'bomber') {
      // 自爆怪（V1.31）：① 靠近玩家到引信距离 → 点燃引信，蓄爆期间原地不动，倒计时结束起爆
      const def2 = ENEMY_TYPES.bomber;
      if (e.bomberT > 0) {
        e.bomberT -= dt;
        if (e.bomberT <= 0) { e.dead = true; bomberBlast(e.x, e.y, def2.boomR, def2.boomDmg * enemyDmgScale(), e.devPeaceful); continue; }
      } else {
        const b = nearestSoldier(e.x, e.y);
        if (b) {
          const d = Math.hypot(b.x - e.x, b.y - e.y);
          if (d < (def2.boomR + bodyR()) * BOMBER_FUSE.radius) {
            e.bomberT = BOMBER_FUSE.near;                     // 点燃引信，站定蓄爆（给玩家拉开的机会）
            spawnFloatText(e.x, e.y - e.r - 16, '引信！', '#ff9d3b');
            spawnParticles(e.x, e.y, '#ff9d3b', 6);
          } else {
            moveEnemy(e, b, dt);
          }
        }
      }
    } else if (e.type === 'hunter' && t) {
      // 追踪弹：保持距离并发射缓慢追踪弹
      const d = Math.hypot(t.x - e.x, t.y - e.y);
      if (d > def.range * enemyWeatherRangeMul(e)) { e.warnT = 0; moveEnemy(e, t, dt); }
      else if (e.warnT > 0) {
        e.warnT -= dt;                                // V1.35：同样先预警 0.55s 再开火
        if (e.warnT <= 0) { fireEnemyBullet(e, t); e.shootCd = def.shootInterval; }
      } else {
        e.shootCd -= dt;
        if (e.shootCd <= 0) e.warnT = ENEMY_WARN_SHOT;
      }
    } else if (e.type === 'healer') {
      // 治疗兵：维持中距离，周期性治疗附近敌人
      if (t) {
        const d = Math.hypot(t.x - e.x, t.y - e.y);
        if (d > def.healR * 0.8) moveEnemy(e, t, dt);
        else if (d < def.healR * 0.45) {
          const ax = e.x - t.x, ay = e.y - t.y, al = Math.hypot(ax, ay) || 1;
          const tsl = treeSlowMul(e) * terrainEnemyMoveMul(e);
          e.x += (ax / al) * enemySpeed(e) * tsl * dt;
          e.y += (ay / al) * enemySpeed(e) * tsl * dt;
        }
      }
      e.healCd -= dt;
      if (e.healCd <= 0) {
        e.healCd = def.healInterval;
        const amount = def.healAmount * enemyDmgScale();
        let healed = 0;
        for (const o of enemies) {
          if (o === e || o.dead || o.hp >= o.maxHp) continue;
          if (Math.hypot(o.x - e.x, o.y - e.y) > def.healR) continue;
          o.hp = Math.min(o.maxHp, o.hp + amount);
          spawnDamageNumber(o.x, o.y - o.r - 8, amount, '#6f6');
          healed++;
          if (healed >= 3) break;
        }
        if (healed > 0) spawnParticles(e.x, e.y, '#4dd07a', 8);
      }
    } else if (e.type === 'shielder') {
      // 护盾兵：近战推进，并周期给周围敌人套小护盾
      moveEnemy(e, target, dt);
      e.atkCd -= dt;
      if (target !== squad) {
        const d = Math.hypot(e.x - target.x, e.y - target.y);
        if (d < e.r + bodyR() + CONTACT_PAD && e.atkCd <= 0) {
          damageSoldier(target, enemyDmg(e));
          e.atkCd = 1.0;
        }
      }
      e.giftCd -= dt;
      if (e.giftCd <= 0) {
        e.giftCd = def.giftInterval;
        const gain = def.giftAmount * enemyDmgScale();
        let given = 0;
        for (const o of enemies) {
          if (o.dead || o.shieldMax >= o.maxHp * 0.4) continue;
          if (Math.hypot(o.x - e.x, o.y - e.y) > def.giftR) continue;
          o.shieldMax = Math.min(o.maxHp * 0.4, o.shieldMax + gain);
          o.shield = Math.min(o.shieldMax, o.shield + gain);
          given++;
          if (given >= 4) break;
        }
        if (given > 0) spawnParticles(e.x, e.y, '#7fd8ff', 10);
      }
    } else if (e.type === 'summoner') {
      // 召唤兵：远处放小怪，靠近则后撤
      if (t) {
        const d = Math.hypot(t.x - e.x, t.y - e.y);
        if (d > 320) moveEnemy(e, t, dt);
        else if (d < 200) {
          const ax = e.x - t.x, ay = e.y - t.y, al = Math.hypot(ax, ay) || 1;
          const tsl = treeSlowMul(e) * terrainEnemyMoveMul(e);
          e.x += (ax / al) * enemySpeed(e) * tsl * dt;
          e.y += (ay / al) * enemySpeed(e) * tsl * dt;
        }
      }
      e.sumCd -= dt;
      if (e.sumCd <= 0) {
        e.sumCd = def.summonInterval;
        spawnMinionsAround(e, rngWorld() < 0.6 ? 'grunt' : 'fast', 1 + (wave > 30 ? 1 : 0));
      }
    } else if (e.type === 'elite') {
      if (e.eliteKind === 'net') {
        // 织网者（V1.50）：保持中距离；补网冷却好了就网（范围禁锢），网冷却期间投掷落石（范围高伤）
        if (e.netCd === undefined) e.netCd = 0;
        if (e.rockCd === undefined) e.rockCd = 0;
        if (t) {
          const d = Math.hypot(t.x - e.x, t.y - e.y);
          if (e.devPeaceful) {
            moveEnemy(e, target, dt);
          } else if (e.warnT > 0) {
            e.warnT -= dt;
            if (e.warnT <= 0) {
              if (e.castKind === 'rock') e.rockCd = ELITE_NET.rockCd;
              else e.netCd = ELITE_NET.cd;
            }
          } else {
            // V1.73 修复织网者（灌木怪）「一靠近就光跑不打」：冷却照常走；进入射程后优先起手施法，
            //   只有两个技能都在冷却时才后撤保持距离 —— 玩家追上去会看到它停下读条，而不是永远逃跑。
            e.netCd -= dt; e.rockCd -= dt;
            if (d > ELITE_NET.range) moveEnemy(e, t, dt);
            else if (e.netCd <= 0) beginEliteStrike(e, 'net', t);
            else if (e.rockCd <= 0) beginEliteStrike(e, 'rock', t);
            else if (d < ELITE_NET.keep) {
              const ax = e.x - t.x, ay = e.y - t.y, al = Math.hypot(ax, ay) || 1;
              const slow = (enemySlowT > 0 ? SKILL_DEFS.slow.mul : 1) * (e.frostT > 0 ? (e.frostMul || 1) : 1) * treeSlowMul(e) * terrainEnemyMoveMul(e);
              e.x += (ax / al) * enemySpeed(e) * slow * dt;
              e.y += (ay / al) * enemySpeed(e) * slow * dt;
            }
          }
        } else {
          moveEnemy(e, target, dt);
        }
      } else if (e.eliteKind && SCENE_ELITES[e.eliteKind]) {
        // V1.84 场景专属精英（熔核行刑者 / 寒霜督军）：中距离放落点技能，技能冷却时保持距离；贴身则后撤
        const sc = SCENE_ELITES[e.eliteKind];
        if (e.sceneEliteCd === undefined) e.sceneEliteCd = 1.4;
        if (t) {
          const d = Math.hypot(t.x - e.x, t.y - e.y);
          if (e.devPeaceful) {
            moveEnemy(e, target, dt);
          } else if (e.warnT > 0) {
            e.warnT -= dt;
            if (e.warnT <= 0) e.sceneEliteCd = sc.cd;
          } else {
            e.sceneEliteCd -= dt;
            if (d > sc.range) moveEnemy(e, t, dt);
            else if (e.sceneEliteCd <= 0) beginSceneEliteStrike(e, sc, t);
            else if (d < sc.keep) {
              const ax = e.x - t.x, ay = e.y - t.y, al = Math.hypot(ax, ay) || 1;
              const slow = (enemySlowT > 0 ? SKILL_DEFS.slow.mul : 1) * (e.frostT > 0 ? (e.frostMul || 1) : 1)
                * treeSlowMul(e) * terrainEnemyMoveMul(e);
              e.x += (ax / al) * enemySpeed(e) * slow * dt;
              e.y += (ay / al) * enemySpeed(e) * slow * dt;
            }
          }
        } else {
          moveEnemy(e, target, dt);
        }
      } else {
        // 普通 / 增益精英：本体就是普通近战怪，威胁全在词缀与光环上
        moveEnemy(e, target, dt);
        const inReach = target !== squad && !e.devPeaceful
          && Math.hypot(e.x - target.x, e.y - target.y) < e.r + bodyR() + CONTACT_PAD;
        // V1.35：贴身之后先摆 0.5s 的攻击前摇（地面上画红色扇环），再结算伤害 —— 给玩家反应窗口。
        //   前摇 + 冷却合计仍是 1.0s，DPS 与旧版一致，只是从「瞬间扣血」改成「看得见的一击」。
        if (e.swingT > 0) {
          e.swingT -= dt;
          if (e.swingT <= 0) {
            if (inReach) damageSoldier(target, enemyDmg(e), 'melee');
            e.atkCd = ENEMY_WARN_MIN;
          }
        } else {
          e.atkCd -= dt;
          if (inReach && e.atkCd <= 0) e.swingT = ENEMY_WARN_MIN;
        }
      }
      // 狂暴词缀：血量降到一半后移速与伤害 +50%
      if (e.affixBerserk && !e.berserkOn && e.hp <= e.maxHp * 0.5) {
        e.berserkOn = true;
        e.speed *= 1.5;
        e.dmg *= 1.5;
        spawnParticles(e.x, e.y, '#ff6b4a', 14);
        shake = Math.min(8, shake + 2);
      }
      // 守卫词缀：周期性给附近小怪套小护盾
      if (e.affixWard) {
        e.wardCd -= dt;
        if (e.wardCd <= 0) {
          e.wardCd = ELITE_WARD_INTERVAL;
          const gain = ELITE_WARD_AMOUNT * enemyDmgScale();
          let given = 0;
          for (const o of enemies) {
            if (o === e || o.dead || o.shieldMax >= o.maxHp * 0.4) continue;
            if (Math.hypot(o.x - e.x, o.y - e.y) > ELITE_WARD_R) continue;
            o.shieldMax = Math.min(o.maxHp * 0.4, o.shieldMax + gain);
            o.shield = Math.min(o.shieldMax, o.shield + gain);
            given++;
            if (given >= 4) break;
          }
          if (given > 0) spawnParticles(e.x, e.y, '#7fd8ff', 8);
        }
      }
    } else if (e.type === 'mimic') {
      updateMimic(e, target, dt);   // V1.78 宝箱怪：开盖变大 → 快速撕咬 → 叠咬伤减速
    } else if (WEATHER_MOB_CFG[e.type]) {
      updateWeatherMob(e, target, dt);   // V1.79 天气元素（本源元素）
    } else if (e.type === 'boss') {
      updateBoss(e, target, dt);
    } else {
      moveEnemy(e, target, dt);
      e.atkCd -= dt;
      if (target !== squad && !e.devPeaceful) {
        const d = Math.hypot(e.x - target.x, e.y - target.y);
        if (d < e.r + bodyR() + CONTACT_PAD && e.atkCd <= 0) {
          damageSoldier(target, enemyDmg(e), 'melee', enemyAttackElem(e));
          e.atkCd = 1.0;
          // V1.74 近战场景小怪的负面效果：余烬鬼火 → 灼烧；霜牙狼 → 霜寒 + 低概率冻结
          if (def.onHitBurn || def.onHitFrost || def.onHitFreeze) {
            withCtx(playerOf(target), () => {
              if (def.onHitBurn) applyPlayerBurn(playerBurnDps(), def.onHitBurn);
              if (def.onHitFrost) applyPlayerFrost(def.onHitFrost, PLAYER_DEBUFF_CFG.frost.dur);
              if (def.onHitFreeze) tryFreezePlayer(def.onHitFreeze, PLAYER_DEBUFF_CFG.freeze.dur);
            });
          }
          // V1.75 场景联动：树怪（含隐藏 BOSS 的树怪）近战命中附带当前场景元素（余烬灼烧 / 冰原霜寒）
          if (e.type === 'treant') applySceneHitDebuff(target, e, { burnChance: 0.5, freezeChance: 0.12 });
        }
      }
    }
  }
  enemies = enemies.filter(e => !e.dead);
  // 小兵不再单独阵亡：数量由共享血池决定（见 dropSoldiersToFitPool）
}

function updateEnemyBullets(dt) {
  for (const b of enemyBullets) {
    // 追踪弹：缓慢转向最近的小兵
    if (b.homing) {
      const t = nearestSoldier(b.x, b.y);
      if (t) {
        const want = Math.atan2(t.y - b.y, t.x - b.x);
        const cur = Math.atan2(b.vy, b.vx);
        let diff = want - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const a = cur + Math.max(-2.2 * dt, Math.min(2.2 * dt, diff));
        b.vx = Math.cos(a) * b.speed;
        b.vy = Math.sin(a) * b.speed;
      }
    }

    // V1.91 弹幕者「奥术回旋」：弧线裂弹 —— 每帧按 spin 旋转速度方向（正负决定顺时针 / 逆时针）
    if (b.spin) {
      const sp0 = Math.hypot(b.vx, b.vy) || 1;
      const a0 = Math.atan2(b.vy, b.vx) + b.spin * dt;
      b.vx = Math.cos(a0) * sp0;
      b.vy = Math.sin(a0) * sp0;
    }

    applyWindToBullet(b, dt);   // V1.79 灵风：侧向加速度
    const eFogSlow = (weatherId === 'fog' && inWeatherZoneAt('fog', b.x, b.y)) ? 0.8 : 1;   // 浓雾区域内弹速 -20%
    b.x += b.vx * dt * eFogSlow;
    b.y += b.vy * dt * eFogSlow;

    // V1.67 弹幕者「奥术裂弹」：飞行 0.75s 后绽开成一排小弹
    if (b.barrage && !b.shard && b.splitT > 0) {
      b.splitT -= dt;
      if (b.splitT <= 0) { splitBarrageBullet(b); b.dead = true; continue; }
    }

    if (tryBlockEnemyBullet(b)) {
      b.dead = true;
      spawnParticles(b.x, b.y, '#ffffff', 6);
      continue;
    }

    if (hitObstacle(b)) {
      if (b.barrage && !b.shard) splitBarrageBullet(b);   // V1.67：撞到掩体也会提前绽开
      continue;
    }

    // V1.37：跨两名玩家判定 —— 打中谁就扣谁的血池
    const victim = anySoldierIn(b.x, b.y, b.r);
    if (victim) {
      if (b.net) applyNetRoot(victim);                   // V1.38：网弹不造成伤害，改为禁锢
      else {
        const bElem = b.fire ? 'fire' : (b.ice ? 'ice' : (b.burnT > 0 ? 'fire' : (b.frostStacks > 0 ? 'ice' : '')));
        damageSoldier(victim, b.dmg, 'shot', bElem);
        if (b.barrage) applyBarrageSigil(victim);        // V1.76：弹幕者的奥术裂弹命中叠「弹幕符印」
        if (b.vamp) bossVampHeal(b.dmg);                 // V1.67 词条「吸血」：首领子弹命中回血
        // V1.74 场景小怪子弹的负面效果（按命中者所属玩家的上下文落地）
        if (b.burnT > 0 || b.frostStacks > 0 || b.freezeChance > 0) {
          withCtx(playerOf(victim), () => {
            if (b.burnT > 0) applyPlayerBurn(b.burnDps, b.burnT);
            if (b.frostStacks > 0) applyPlayerFrost(b.frostStacks, b.frostDur);
            if (b.freezeChance > 0) tryFreezePlayer(b.freezeChance, b.freezeDur);
          });
        }
      }
      b.dead = true;
    }
    // V1.59：出怪点会被推到世界外（见 spawnEnemy 的出屏兜底），外面射进来的敌弹不能按「越界」直接回收；
    //   只在已经飞出边界、且继续朝外飞时才回收（朝世界内飞的放行，等它自己飞进来或从另一头出界）。
    if (!b.dead && (b.x < -20 || b.x > WORLD.w + 20 || b.y < -20 || b.y > WORLD.h + 20)) {
      const outL = b.x < -20, outR = b.x > WORLD.w + 20, outT = b.y < -20, outB = b.y > WORLD.h + 20;
      if ((outL && b.vx <= 0) || (outR && b.vx >= 0) || (outT && b.vy <= 0) || (outB && b.vy >= 0)) b.dead = true;
    }
  }
  enemyBullets = enemyBullets.filter(b => !b.dead);
}

// 子弹撞到可破坏物 / 掩体：石柱无限挡，木桶箱子被打破
function hitObstacle(b) {
  for (const o of obstacles) {
    if (o.dead) continue;
    if (o.type === 'tree' && (o.grow || 0) < 1) continue;   // 还没长成的树不挡子弹
    if (Math.hypot(b.x - o.x, b.y - o.y) < b.r + o.r) {
      damageObstacle(o, b.net ? 0 : (b.dmg || 10));   // V1.38：织网者的网弹被掩体挡下但不破坏掩体
      b.dead = true;
      return true;
    }
  }
  return false;
}

// 镰刀阻挡敌方子弹
function tryBlockEnemyBullet(b) {
  for (const s of summons) {
    if (s.type !== 'scythe') continue;
    const chance = scytheBlockChance(s);
    if (chance <= 0) continue;
    const def = SUMMON_DEFS.scythe;
    const cnt = def.baseCount + s.extraCount;
    const rad = def.orbitRadius;                    // 与伤害判定一致：环半径固定，不随体型推远
    const size = def.size * (s.sizeMul || 1);       // 变大只放大刀刃本身
    const anchor = scytheAnchor();
    for (let i = 0; i < cnt; i++) {
      const a = (s.orbitAngle || 0) + (Math.PI * 2 / cnt) * i;
      const bx = anchor.x + Math.cos(a) * rad;
      const by = anchor.y + Math.sin(a) * rad;
      if (Math.hypot(b.x - bx, b.y - by) < size + b.r) {
        if (rngCombat() < chance) return true;
      }
    }
  }
  return false;
}

