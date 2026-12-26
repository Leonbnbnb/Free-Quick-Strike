// ==================== 核心层 CORE（自 js/game.js 拆出 · V1.91 重构） ====================
// 跨系统共享的核心全局状态 / 状态机 / 三条随机流 / 游戏模式 / 七咒 / 存档结构与迁移 / 账号存储与在线同步。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js（普通 <script>，共享全局作用域）。
// 功能系统（战斗 / 渲染 / UI）仍在 js/game.js；这里只放地基，不新增玩法逻辑。

// ==================== 全局状态 ====================
// ==================== 状态机（V1.32 显式化） ====================
// 以前状态是散在各处的 `state = 'x'` 加上手工 `.hidden` 开关，漏一句就会出现
// 「状态已经是暂停、遮罩却没弹出来」这类不一致。现在全部状态写在一张表里：
//   overlay  = 该状态占用的遮罩（null 表示不占遮罩，比如对局中）
//   live     = 世界是否推进（只有 playing 为 true，其余状态 update() 直接返回）
//   pauseBtn = 是否显示右上角的暂停按钮
// 所有切换统一走 setState()，由它负责遮罩与按钮的显隐。
const STATE_DEFS = {
  menu:       { overlay: 'menu',     live: false, pauseBtn: false, label: '主菜单' },
  playing:    { overlay: null,       live: true,  pauseBtn: true,  label: '对局中' },
  paused:     { overlay: 'pause',    live: false, pauseBtn: false, label: '暂停' },
  upgrade:    { overlay: 'upgrade',  live: false, pauseBtn: false, label: '升级选卡' },
  bossreward: { overlay: 'upgrade',  live: false, pauseBtn: false, label: '首领奖励' },
  announce:   { overlay: 'announce', live: false, pauseBtn: false, label: '异变提示' },   // V1.54：隐藏 BOSS 触发 / 胜利的停顿说明（确认后直接继续，无倒计时）
  merchant:   { overlay: 'merchant', live: false, pauseBtn: false, label: '商人' },   // 预留：局内商人尚未接入玩法（见「11. 待开发」）
  gameover:   { overlay: 'gameover', live: false, pauseBtn: false, label: '结算' },
};
const STATES = Object.keys(STATE_DEFS);
// 允许的状态转移表：只用于开发期告警，**不做硬拦截** —— 避免某条正常流程被表漏掉后直接卡死。
const STATE_TRANSITIONS = {
  menu:       ['playing'],
  playing:    ['paused', 'upgrade', 'bossreward', 'announce', 'merchant', 'gameover', 'menu'],
  paused:     ['playing', 'upgrade', 'menu'],
  upgrade:    ['playing', 'paused', 'menu'],
  bossreward: ['playing', 'menu'],
  announce:   ['playing', 'bossreward', 'menu'],
  merchant:   ['playing'],
  gameover:   ['playing', 'menu'],
};
let state = 'menu';
let statePrev = 'menu';

// 全部「被状态占用的遮罩」集合（用于一次性收干净）
function stateOverlays() {
  return Array.from(new Set(STATES.map(s => STATE_DEFS[s].overlay).filter(Boolean)));
}
function showOverlay(id) { const el = document.getElementById(id); if (el) el.classList.remove('hidden'); }
function hideOverlay(id) { const el = document.getElementById(id); if (el) el.classList.add('hidden'); }
function hideRunOverlays() { stateOverlays().forEach(hideOverlay); }
// 世界是否推进（对局中才算；升级 / 首领奖励 / 暂停 / 结算 / 菜单都冻结）
function isLive() { return !!(STATE_DEFS[state] || {}).live; }
function stateLabel() { return (STATE_DEFS[state] || {}).label || state; }
// 状态是否允许转移到 to（同状态恒为真）
function canTransition(to) {
  return to === state || (STATE_TRANSITIONS[state] || []).includes(to);
}
function setState(next, opts = {}) {
  const def = STATE_DEFS[next];
  if (!def) { console.warn(`[state] 未知状态：${next}`); return false; }
  if (!canTransition(next)) console.warn(`[state] 非法状态转移：${state} → ${next}`);
  const prevDef = STATE_DEFS[state];
  // 占用同一个遮罩的状态之间切换（upgrade ↔ bossreward）不收起不重开，避免遮罩闪一下
  if (prevDef && prevDef.overlay && prevDef.overlay !== def.overlay) hideOverlay(prevDef.overlay);
  if (opts.clean) hideRunOverlays();       // 开始 / 回到主菜单这类「重新开始」的切换，先把所有遮罩收干净
  statePrev = state;
  state = next;
  // V1.68：暂停时把局内信息条（Buff / Boss 词条）抬到暂停遮罩之上，仍可点开看详情
  const stageEl = document.getElementById('stage');
  if (stageEl) stageEl.classList.toggle('paused', next === 'paused');
  if (def.overlay) showOverlay(def.overlay);   // 预留状态（如 merchant）没有对应遮罩时静默跳过
  // 局内按钮（暂停 / 目标优先级）只在「可操作的对局」里出现，由状态表统一决定显隐
  ['btn-pause', 'btn-aim', 'btn-mute'].forEach(id => {
    const b = document.getElementById(id);
    if (b) b.classList.toggle('hidden', !def.pauseBtn);
  });
  if (def.pauseBtn) { screenAimLabel(); syncMuteBtn(); }
  renderGuide();       // 首局引导提示条只在「对局中」显示（V1.35）
  return true;
}
let runCoins = 0;   // 本局获得金币（当前余额，花掉会减少）
let runCoinsEarned = 0;   // V1.71：本局累计获得的金币（只增不减；赏金猎人按它结算）
// ==================== 随机流（V1.32） ====================
// 一条随机流 = 一条可复现的伪随机序列（mulberry32）。三条流**互不干扰**，各管一类随机：
//   world  —— 地图 / 障碍物 / 装饰 / 藤蔓，以及**刷怪**（位置、种类、精英词缀、首领种类、走位初始朝向）
//   combat —— 命中判定与概率触发（点燃 / 减速 / 冻结 / 麻痹 / 分裂 / 闪避 / 格挡）、AI 技能编排、抽卡与掉落
//   fx     —— 纯表现：粒子、屏幕抖动、闪电分叉形状、音效噪声（整条跳过也不影响战斗结果）
// 「复现同一局」只需要 world + combat 的种子，所以种子随存档写进 `meta.run.seed`。
// 局外养成（开蛋、装备洗练）**不进这三条流** —— 它们发生在对局之外，用系统随机数即可。
const RNG_SEED_MAX = 0xffffffff;
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const RNG_STREAMS = ['world', 'combat', 'fx'];
let runSeed = 0;                     // 本局种子（写进 meta.run.seed）
const rng = { world: mulberry32(1), combat: mulberry32(2), fx: mulberry32(3) };
const rngCount = { world: 0, combat: 0, fx: 0 };   // 每条流被取用的次数（复现时用来把流推到同一位置）
function rngWorld() { rngCount.world++; return rng.world(); }
function rngCombat() { rngCount.combat++; return rng.combat(); }
function rngFx() { rngCount.fx++; return rng.fx(); }
// 设定本局种子：三条流各自用「种子 ⊕ 固定常量」派生，保证「同一种子 → 同一条序列」
function seedRun(seed) {
  runSeed = (seed === undefined || seed === null) ? Math.floor(Math.random() * RNG_SEED_MAX) : (seed >>> 0);
  rng.world = mulberry32(runSeed ^ 0x9e3779b9);
  rng.combat = mulberry32(runSeed ^ 0x85ebca6b);
  rng.fx = mulberry32(runSeed ^ 0xc2b2ae35);
  RNG_STREAMS.forEach(s => { rngCount[s] = 0; });
  return runSeed;
}
// 随机流快照：种子 + 三条流已取用的次数（随存档一起保存，读档后能把流推回同一位置）
function rngRestore(snap) {
  if (!snap || typeof snap.seed !== 'number') return false;
  seedRun(snap.seed);
  RNG_STREAMS.forEach(s => {
    const n = Math.max(0, Math.min(1e9, ((snap.counts || {})[s] || 0) | 0));
    for (let i = 0; i < n; i++) rng[s]();     // 快进到同样的位置
    rngCount[s] = n;
  });
  return true;
}
// 存档结构版本（V1.32）：换存档结构就把这个 +1，并在下面「存档结构版本与迁移」一节里补一步迁移。
// 放在这里是因为 defaultMeta() 要带上它，而 defaultMeta() 在文件更早的位置就会被调用。
const META_SCHEMA = 7;   // v1 = V1.31 及更早（存档里没有 schemaVersion 字段）；v2 = V1.32；v3 = V1.34（头像）；v4 = V1.35（首局引导）；v5 = V1.73（标准 / 无尽对局存档分离）；v6 = V1.75（装备新增头盔 / 战靴槽位）；v7 = V1.81（七咒之戒）

// ==================== 游戏模式（V1.32） ====================
// 标准模式：**固定 20 波**，打完第 20 波即通关结算。首领波会冻结波次计时，
//           所以一局实际时长在 15~20 分钟量级（不是 20 × 20s 的 6.7 分钟）。
// 无尽模式：**标准模式通关后开放**，没有波数上限，怪潮与首领一路变强，打到阵亡为止。
const STANDARD_WAVES = 20;
const GAME_MODES = [
  { id: 'standard', name: '标准', tag: '20 波结算 · 约 15~20 分钟', desc: '打完第 20 波就算通关。' },
  { id: 'endless',  name: '无尽', tag: '通关后开放 · 打到阵亡', desc: '没有波数上限，首领按 10 波节奏无限轮换。' },
];
function modeDef(id) { return GAME_MODES.find(m => m.id === id) || GAME_MODES[0]; }
function endlessUnlocked(m) { return !!(m || meta).standardCleared; }
function modeSelectable(id) { return id === 'standard' || (id === 'endless' && endlessUnlocked()); }
let runMode = 'standard';    // 本局模式（写进对局快照，读档时一并恢复）

// ==================== 七咒之戒（V1.81） ====================
// 解锁：标准 20 波通关，或最高纪录达到 30 波。开局前可任选背负若干条诅咒（每条 = 1 咒值），
// 每条诅咒都会让本局更难，同时金币与经验获取按「1 + 0.12 × 咒值」放大（7 条全背 = +84%）。
// 选中的诅咒记在 meta.ringCurses（偏好持久化），开局拷贝到 runRingCurses 并随对局快照保存。
const RING_CFG = { unlockWave: 30, gainPerCurse: 0.12 };
const RING_CURSES = [
  { id: 'blood', name: '血咒', short: '血', desc: '敌人生命 +25%（含首领）' },
  { id: 'iron',  name: '铁咒', short: '铁', desc: '精英提前 2 波出现，精英生命 +20%' },
  { id: 'swift', name: '疾咒', short: '疾', desc: '敌人移动速度 +15%' },
  { id: 'tide',  name: '潮咒', short: '潮', desc: '敌人出现速度 +20%' },
  { id: 'king',  name: '王咒', short: '王', desc: '首领额外 +1 词条，首领生命 +15%' },
  { id: 'rot',   name: '蚀咒', short: '蚀', desc: '玩家治疗与护盾恢复 -40%' },
  { id: 'blind', name: '盲咒', short: '盲', desc: '拾取范围 -50%，武器射程 -10%，天气与宝箱怪出现率 +50%' },
];
const RING_CURSE_IDS = RING_CURSES.map(c => c.id);
function ringCurseDef(id) { return RING_CURSES.find(c => c.id === id) || null; }
function ringUnlocked(m) {
  const mm = m || meta;
  return !!(mm && (mm.standardCleared || (mm.bestWave || 0) >= RING_CFG.unlockWave));
}
function ringCursesOf(m) {
  const raw = (m || meta).ringCurses;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id, i) => RING_CURSE_IDS.includes(id) && raw.indexOf(id) === i);
}
let runRingCurses = [];      // 本局生效的诅咒（开局从 meta.ringCurses 拷贝，写入对局快照）
function ringCurseOn(id) { return runRingCurses.includes(id); }
function ringCurseCount() { return runRingCurses.length; }
function ringRewardMul() { return 1 + RING_CFG.gainPerCurse * ringCurseCount(); }
function ringEnemyHpMul(t) {
  let m = 1;
  if (ringCurseOn('blood')) m *= 1.25;
  if (ringCurseOn('iron') && t === 'elite') m *= 1.2;
  if (ringCurseOn('king') && t === 'boss') m *= 1.15;
  return m;
}
function ringEnemySpeedMul() { return ringCurseOn('swift') ? 1.15 : 1; }
function ringSpawnMul() { return ringCurseOn('tide') ? 1.2 : 1; }
function ringHealMul() { return ringCurseOn('rot') ? 0.6 : 1; }
function ringPickupMul() { return ringCurseOn('blind') ? 0.5 : 1; }
function ringWeaponRangeMul() { return ringCurseOn('blind') ? 0.9 : 1; }
function ringWeatherChanceMul() { return ringCurseOn('blind') ? 1.5 : 1; }   // V1.83：盲咒天气出现率 +50%（旧：间隔 ×2/3）
function ringMimicMul() { return ringCurseOn('blind') ? 1.5 : 1; }
function ringEliteShift() { return ringCurseOn('iron') ? 2 : 0; }
function ringEliteFirstWave() { return 5 - ringEliteShift(); }
function isEliteWave(w) {
  const first = ringEliteFirstWave();
  return w >= first && (w - first) % 5 === 0;
}
// 局外装备词条带来的全局倍率（V1.29）：经验 / 金币 / 开局额外重抽
let gearXpMul = 1, gearCoinMul = 1, gearRerollBonus = 0;

// 局外进度（按用户持久化到 localStorage）
let users = [];
let currentUser = null;
let meta = defaultMeta();

let squad = { x: WORLD.w / 2, y: WORLD.h / 2, tx: WORLD.w / 2, ty: WORLD.h / 2, moving: false, shield: 0, shieldMax: 0, shieldRegenTimer: 0, invulnT: 0, invulnCdT: 0, aimAng: -Math.PI / 2 };
let soldiers = [];
// 小兵共享血池：总量 = 小兵数 × 单个小兵血量；掉掉一格血就少一个小人
let squadHp = 0;
let squadMaxHp = 0;
let weapons = [];   // 携带武器
let summons = [];   // 局内能力：元素类（火球/雷电/冰刺）+ 召唤物（镰刀/飞剑）
let pet = null;     // 宠物（唯一）
let petRunExp = 0;  // 本局宠物熟练度（结算时写入局外养成）
let enemies = [];
let bullets = [];
let enemyBullets = [];
let enemyStrikes = []; // V1.50 敌方落点技能（织网者的网 / 落石）：{ kind, x, y, r, t, maxT, phase:'warn'|'active', dmg }
let bombs = [];      // 自爆怪的引信（V1.31）：{ x, y, t, r, dmg } —— 延迟到 t 用完才引爆
// ---- V1.51 隐藏 BOSS · 毁灭树人及相关状态 ----
let netEliteKills = 0;       // 绿色精英（织网者 / 灌木）累计击杀
let hiddenBossState = null;  // 汇聚中：{ x, y, phase, mergeCd }
let hiddenBossActive = false;
let hiddenBossDone = false;  // 触发过就不再触发（失败也算）
let hiddenReviveUsed = false;
let hiddenGrowT = 0;         // BOSS 战期间长树计时
let forestBlessing = false;  // V1.54：「树林祝福」—— 触发隐藏 BOSS 时获得，阵亡时原地复活并让事件消散（一次性）
let forestBlessed = false;   // 「树林庇护」是否已获得（击败隐藏 BOSS 后）
let treeSpiritBless = false; // V1.62：「树灵祝福」—— 隐藏 BOSS 汇聚失败后获得的一般 Buff（树旁加伤 / 减速光环 / 树不再读条）
let forestAllies = [];       // 友方树灵：{ x, y, hp, maxHp, r, atkCd }（站在树旁唤醒，见 awakenTree）
let ruinShots = [];          // 毁灭树人投掷物（拔起的树 / 踢出的树怪）：{ kind, sx, sy, tx, ty, t, dur, treant }
let ruinSeeds = [];          // 毁灭树人播撒的种子：{ x, y, t, maxT, kind:'treant'|'shrub' }
let drops = [];      // 经验光球
let chests = [];     // V1.55：障碍物爆出的宝箱（走近自动开启）
let siteEvent = null;    // V1.69：局内事件点 { type:'merchant'|'altar', x, y, r, ttl, bought, cards, pickMode, result }
let siteSeq = 0;         // V1.69：已刷出的第几个事件点（偶数 = 商人、奇数 = 鲜血祭坛）
let merchantHire = null; // V1.69：雇佣商人随行状态 { t, next, pulse, x, y }
let tombs = [];      // V1.56：剑冢 { tid, x, y, r, hp, maxHp, life, shockT, shockFx, used, owner }
let cages = [];      // V1.56：剑冢组合囚笼 { owner, members:[tid], poly, t, dur, tickT, kind }
let tombSeq = 0;
let cageQis = [];    // V1.56：囚笼内反弹的剑气（无协同持续斩击）
let inTombDmg = 0;   // 剑冢伤害期间击杀不产生新剑冢（防无限续笼）
let scytheKillDepth = 0;   // V1.57 灵魂收割：正在结算镰刀命中窗口（>0 时的击杀记作「镰刀击杀」）
let particles = [];
let decorations = [];
let lightningBolts = [];
let iceSpikes = [];  // 冰刺命中特效（碎冰炸裂）
let petFx = [];      // 宠物技能特效与持续判定（喷火 / 火龙卷 / 熔岩 / 静电场 / 龙威…）
let synZones = [];   // V1.79b 协同地面持续区（贯穿火线 / 处决火圈）
let lastBurnShotgunBurstT = -999;   // 燃霰：点燃击杀爆炸内置冷却
let blasts = [];     // 火球爆炸特效
let scytheFrostFx = [];   // V1.89 霜华镰扩散减速的范围提示（冰环 + 目标连线，纯表现）
let impactFx = [];   // V1.63 美术：命中火花 / 击杀扩散环（纯表现）
let swordSlashes = [];  // 飞剑贯穿斩痕
let swordQiFx = [];     // V1.73：剑气溅射的月牙扩散表现（纯表现，不参与判定）
let hitStop = 0;     // 顿帧剩余时间（贯穿命中时短暂冻结逻辑，渲染照常）
let lastHitStopT = -1;
// 唯一的顿帧入口：逻辑侧冻结由 hitStop 走 loop()，客机侧靠 netHitStopPulse 随 fx 下发。
//   **下发的是「脉冲」而不是剩余时长** —— 顿帧只有 0.02s，而快照节拍是 55ms，
//   等下一拍去读 hitStop 时多半已经衰减到 0 了（实测只能撞上约 1/3 的概率）；
//   记「这一拍触发过、时长多少」，客机整段照收，才能稳定打出手感。
function triggerHitStop(d) {
  hitStop = Math.max(hitStop, d);
  if (netRole === 'host') netHitStopPulse = Math.max(netHitStopPulse, d);
}
let obstacles = [];  // 木桶 / 箱子 / 石柱 / 树木
let terrains = [];   // V1.64 地形：{ type:'swamp'|'miasma'|'ember'|'ice', x, y, r, seed }
let terrainTickT = 0; // 毒雾 / 余烬的 0.5s 伤害节拍（纯逻辑计时，不随地形切换重置）
// V1.74 场景变换状态（进对局快照；旧档默认 forest）
let sceneId = 'forest';
let sceneFadeFrom = 'forest';
let sceneFadeT = 0;
let sceneRollChance = SCENE_CFG.baseChance;
let sceneShiftCount = 0;
let sceneLastShiftWave = -999;   // V1.75：上一次换场所在波次（换场最少间隔 minGapWaves 波）
// V1.84 场景事件状态（进对局快照；旧档默认无事件）
let sceneEventId = '';
let sceneEventT = 0;
let sceneEventDur = 0;
let sceneEventLastWave = -999;
let sceneEventNextWave = SCENE_EVENT_CFG.fromWave;
let sceneEventStrikeT = 0;
// V1.79 短时天气状态（进对局快照；旧档默认无天气）
let weatherId = '';
let weatherT = 0;
let weatherDur = 0;
let weatherLastWave = -999;
let weatherNextWave = 8;   // V1.83：最早可再掷天气的波次（冷却闸；每波独立随机，不再是固定排期）
let weatherWindAng = 0;
let weatherWindT = 0;
let weatherStrikeT = 0;
let weatherZoneT = 0;
let weatherMobT = 0;
let weatherZones = [];   // { kind:'fog'|'acid'|'blood', x, y, r, t, maxT, spawnT }
let vines = [];      // 藤蔓陷阱
let squadRootedT = 0; // 被藤蔓缠住的剩余时间

// 主动技能状态
let skills = { slow: { owned: false, cd: 0, cdMax: 16, duration: 3 } };
let enemySlowT = 0;  // 时缓剩余时间
let slowFxT = 0;     // V1.65 美术：时缓施放瞬间的扩散波纹（纯表现计时）

// 本局已获得的升级 id（用于进化/前置判断）与重掷次数
let appliedIds = new Set();
let rerollLeft = 0;
// 本局各路线（武器 / 元素 / 召唤物）获得的强化次数：进化需要攒够次数才有概率出现
let routePicks = {};
// V1.53 路线亲和：选过某路线卡后，该路线后续卡加权（只叠一层、随后的选择会衰减；与上面 routePicks 分开）
let affinity = {};

// 成长属性（伤害类型分列）
let stats = {
  moveSpeed: 1, maxHp: 1,
  bulletDamage: 1,     // 子弹伤害（武器）
  elementalDamage: 1,  // 元素伤害（雷电/点燃）
  summonDamage: 1,     // 召唤物伤害（镰刀/飞剑）
  petDamage: 1,        // 宠物伤害（龙蛋）
  pickupRange: 1, invulnDuration: 0, damageTaken: 1, shieldDamageTaken: 1, dodge: 0, bulletKnockback: 0,
  burnDamage: 0,             // 点燃伤害加成（「严重灼伤」）
  gearBurnMul: 1,            // V1.75：装备带来的点燃伤害倍率（炎纹头冠；与 burnDamage 独立）
  statusDuration: 1,         // 异常元素效果（点燃/减速/冰冻）的持续时间倍率（「元素亲和」）
  vuln: 0,             // 易伤：敌人受到的伤害加成（同类加算）
  lifesteal: 0,        // 吸血：造成伤害后按比例回复队伍血池（同类加算）
  regen: 0,            // 每秒回复队伍血池（回血宝珠）
  bloodOrb: 0,         // 血珠：造成伤害时触发回血的概率
  // ===== 四线专精（V1.33）：全是「固定值 / 独立倍率」，与上面四路百分比乘区互不干扰 =====
  fireFlat: 0,             // 火焰专精：固定火焰伤害（加在点燃基础 dps 上，再加乘区）
  fireBurnTime: 0,         // 火焰专精：点燃时长 +N 秒（加在基础时长上，再吃状态时长倍率）
  lightningMastery: 0,     // 闪电专精：闪电伤害加成（累加百分比，乘在落雷伤害最后）
  lightningSplashR: 0,     // 闪电专精：落雷范围伤害半径（0 = 没有范围伤害）
  lightningSplashPct: 0,   // 闪电专精：范围伤害占本次雷击伤害的比例
  swordFlat: 0,            // 飞剑专精：固定伤害
  swordHitCdMul: 1,        // 飞剑专精：命中冷却倍率（<1 更快）
  scytheFlat: 0,           // 镰刀专精：固定伤害
  scytheHitCdMul: 1,       // 镰刀专精：命中冷却倍率（<1 更快）
  // ===== 守护线 / 巨人线 / 协同技（V1.35）=====
  guardianShieldAdd: 0,    // 「守护」：已累计加到护盾上限的值（只补差值，避免重复选卡反复加满）
  guardianMove: 0,         // 「守护」：拥有护盾时的移速加成（条件倍率，见 moveSpeed()）
  shieldThornsPct: 0,      // 「盾反」：护盾激活时受击反弹的比例
  shieldBurstPct: 0,       // 「盾反」：护盾被击穿时炸开的伤害比例
  shieldThornsShieldPct: 0, // 「盾反」V1.88：护盾值加成 —— 反弹 / 炸盾追加「当前护盾上限 × 该比例」的伤害
  shieldRegenCut: 0,       // 「坚定守护」：护盾恢复冷却 -N 秒
  bodyMul: 1,              // 巨人线：体型倍率（同时影响绘制大小与受伤碰撞体积）
  frostfire: false,        // 协同「冰霜火」
  overload: false,         // 协同「过载」
  swordLightning: false,   // 协同「金雷竹剑」
  swordFire: false,        // 协同「火焰刀」
  scytheLightning: false,  // 协同「紫电雷镰」（V1.56）
  scytheFire: false,       // 协同「烈焰镰」（V1.56）
  atomicGuard: false,      // 协同「原子守护」
  // ===== V1.79b 武器 / 冰系协同 =====
  arcShot: false,          // 电弧连射
  burnShotgun: false,      // 燃霰
  laserFrost: false,       // 霜冻累积
  pierceFire: false,       // 贯穿火线
  frostScythe: false,      // 霜华镰
  frostSword: false,       // 寒霜剑冢
};

// ==================== 伤害乘区 ====================
// 参考主流做法（PoE 的「增加 / 更多」、Vampire Survivors 的同类加算）：
//   最终伤害 = 基础值 × (1 + 同类加成之和) × 独立乘区
// 同类百分比一律「加算」，避免同类加成反复相乘造成指数爆炸（或把某一路直接压到 0）；
// 只有局外装备、进化这类独立来源才进乘算区。减益同样进加算区，并留下限。
// 下限只作用在「加算区」这一层（不给独立乘区加下限），四路统一：
//   子弹 / 召唤 / 宠物：0.3（最低保留 30%）；元素：0（保留「可被归零」这一设计杠杆）
const DMG_FLOOR = 0.3;                                     // 单路伤害最低保留 30%
const INVULN_CD = 5;                                       // 受伤免疫的冷却（触发时刻起算；V1.35：3 → 5，且只认「扣血」）
const WEAPON_RATE_CAP = 2;                                 // 武器射速上限：rateMul 最多 +100%（卡片可以继续拿，但不再加速）
let dmgBonus = { bullet: 0, ele: 0, summon: 0, pet: 0 };    // 加算区（0.3 = +30%）
let dmgBase = { bullet: 1, ele: 1, summon: 1, pet: 1 };     // 独立乘区（局外装备）
let pickCount = {};                                         // 可重复卡的已获取次数（用于限次）

function addDamageBonus(type, pct) {
  dmgBonus[type] = (dmgBonus[type] || 0) + pct;
  recalcDamage();
}

function recalcDamage() {
  // 下限只罩住「1 + 加算区」，不罩局外装备（否则装备加成会被极端减益一起压掉）
  stats.bulletDamage = dmgBase.bullet * Math.max(DMG_FLOOR, 1 + dmgBonus.bullet);
  stats.elementalDamage = dmgBase.ele * Math.max(0, 1 + dmgBonus.ele);   // 元素可被「归零」
  stats.summonDamage = dmgBase.summon * Math.max(DMG_FLOOR, 1 + dmgBonus.summon);
  stats.petDamage = dmgBase.pet * Math.max(DMG_FLOOR, 1 + dmgBonus.pet);
}


function poolGate(ok) { return devForcePool || ok; }
function canPick(id, max) { return devForcePool || (pickCount[id] || 0) < max; }
function markPick(id) { pickCount[id] = (pickCount[id] || 0) + 1; }

let camera = { x: 0, y: 0 };
let wave = 1;
let kills = 0;
let level = 1;
let xp = 0;
// 升级所需经验（V1.38 再调前期）：基础值 26 → 38、成长系数 1.23 → 1.20（+6 不变）。
//   目的：**前期再多要一轮小怪**（第 1 级 26 → 38，需 4 只普通怪；V1.35 时 26 也是 3 只），
//   后期与 V1.35 基本持平（10 级 293 → 316）。
// 递增序列：38 / 51 / 67 / 86 / 109 / 137 / 170 / 210 / 258 / 316 …（V1.35 旧序列 26 / 37 / 51 / 68 / 89 / 115 / 147 / 186 / 234 / 293）
const XP_BASE = 38;
let xpToNext = XP_BASE;
let choiceCount = 3;
let gameTime = 0;
let bossKills = 0;   // 已击败 Boss 数（决定首领血量倍率 / 出怪节奏 / 怪物解锁）
let dividers = [];   // 世界内的随机分块虚线

let spawnTimer = 1;
let waveT = 0;              // 本波已进行的时长（V1.18 起波次由计时驱动）

// ==================== 首局引导（V1.35 第二阶段） ====================
// 只在「这台设备上的第一次冒险」出现：五步各绑一个真实动作，做到就推进一步，走完写 meta.guide.done = true。
// 不做阻塞式教学（不锁操作、不弹窗），只在屏幕下方给一条提示条 —— 玩家随时可以点 ✕ 跳过整段。
const GUIDE_STEPS = [
  { id: 'move',    tip: '移动：W A S D / 方向键，触屏直接拖动屏幕' },
  { id: 'pickup',  tip: '拾取经验：走到绿色光球上把经验吃掉' },
  { id: 'levelup', tip: '第一次升级：经验条满了会自动弹出三选一，选一张变强' },
  { id: 'pause',   tip: '暂停：按 Esc / P，或点屏幕顶部的暂停键' },
  { id: 'skill',   tip: '主动技能：按 Q 或点右下角技能键，让敌人减速' },
];
let guideStep = 0;             // 当前第几步
let guideOn = false;           // 本局是否正在走引导
let guideMoved = 0;            // 累计移动距离（第一步的判据）
let runLearned = [];           // 本局学到的机制（结算页展示）
let eliteIntroDone = false;    // 本局是否播过「第一次精英怪」的登场提示

// 记一条「本局学到的机制」（重复不记）
function learnTag(t) { if (t && !runLearned.includes(t)) runLearned.push(t); }

function guideCur() { return guideOn ? (GUIDE_STEPS[guideStep] || null) : null; }

// 做到某一步就推进（id 与当前步不符时什么都不做）
function guideAdvance(id) {
  const cur = guideCur();
  if (!cur || cur.id !== id) return;
  meta.guide.seen[id] = true;
  guideStep++;
  if (guideStep >= GUIDE_STEPS.length) {       // 五步走完：整段引导以后不再出现
    guideOn = false;
    meta.guide.done = true;
    learnTag('首局引导已完成');
    saveMeta();
  }
  renderGuide();
}

function skipGuide() {
  guideOn = false;
  if (!meta.guide.done) { meta.guide.done = true; saveMeta(); }
  renderGuide();
}

// 引导提示条：只在「对局中」显示（升级 / 暂停面板会盖住它，收起来更干净）
function renderGuide() {
  const el = document.getElementById('guide-tip');
  if (!el) return;
  const cur = guideCur();
  if (!cur || state !== 'playing') { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const txt = document.getElementById('guide-text');
  const prog = document.getElementById('guide-prog');
  if (txt) txt.textContent = cur.tip;
  if (prog) prog.textContent = `${guideStep + 1}/${GUIDE_STEPS.length}`;
}

let upgrades = []; // 当前待选的升级
let bossRewardOptions = [];
let bossLevelUpPending = false;   // V1.52：击杀 Boss 补满经验条后待触发的升级（首领奖励选完再弹升级选卡）
let keys = {};
let damageNumbers = [];
const DAMAGE_NUMBER_MAX = 140;   // V1.59 性能：表现层数字上限（超出丢弃最旧的，避免长时间群战越积越多）
let shake = 0;
// 仅表现数据，不进入伤害计算或存档。
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let terrainCache = null;
function richEffects() { return meta.settings.effects !== 'lite'; }
let banner = { text: '', t: 0 };   // 居中提示（Boss 出场 / 狂暴）
let joystick = { active: false, ox: 0, oy: 0, dx: 0, dy: 0, id: null };

function defaultCharacter() { return { fur: 0, cloth: 0, hat: 0, eye: 0, size: 1 }; }

// 头像（V1.34）：存档里只存「用哪种模型」，不存图片。
//   kind = 'char'    -> 用当前「角色外观」（meta.character）渲染，永远跟着外观走
//   kind = 'monster' -> 用某个怪物模型渲染，type 取 ENEMY_TYPES 的 key
// 这份数据会被同步到服务端的公开头像列（好友列表要读别人的头像，而 meta 是隐私）。
function defaultAvatar() { return { kind: 'char' }; }
function validAvatar(a) {
  if (!a || typeof a !== 'object') return false;
  if (a.kind === 'char') return true;
  // 只认「头像可选列表」里的怪物（AVATAR_MONSTERS）—— 树怪有独立绘制函数、不吃 context，不在列内
  return a.kind === 'monster' && avatarIndex(a) > 0;
}

// ==================== 对局快照结构校验（V1.92） ====================
// meta.runs.<模式> 里的对局快照来自存档（可能被手改 / 写入中断）。读档前先过一遍结构校验：
//   · 坏快照在 normalizeMeta 里**只丢弃这一份**（另一模式与账号其它字段不受影响），不让整份账号存档被判成坏档；
//   · restoreRun 也先校验再落地，避免读档读到一半抛错把全局状态改乱。
const RUN_SNAP_ARRAYS = ['soldiers', 'weapons', 'summons', 'enemies', 'bullets', 'enemyBullets', 'enemyStrikes',
  'drops', 'chests', 'tombs', 'cages', 'obstacles', 'vines', 'terrains', 'synZones', 'forestAllies', 'ruinShots',
  'ruinSeeds', 'seeds', 'weatherZones', 'dividers', 'decorations', 'appliedIds'];
const RUN_SNAP_NUMBERS = ['wave', 'kills', 'runCoins', 'level', 'xp', 'xpToNext', 'gameTime', 'bossKills', 'squadHp',
  'squadMaxHp', 'choiceCount', 'spawnTimer', 'waveT', 'tombSeq', 'siteSeq'];
const RUN_SNAP_ENTITIES = ['enemies', 'bullets', 'enemyBullets', 'drops', 'chests', 'tombs', 'obstacles', 'vines', 'terrains', 'weatherZones'];
function validateRunSnapshot(s) {
  const problems = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { ok: false, problems: ['对局快照不是对象'] };
  // squad / stats 必须有（老版本快照可能缺 x/y 等新字段 → 只在字段存在时检查类型，不要求齐全）
  if (!s.squad || typeof s.squad !== 'object' || Array.isArray(s.squad)) problems.push('缺少 squad');
  else {
    if (s.squad.x !== undefined && !Number.isFinite(s.squad.x)) problems.push('squad.x 非法');
    if (s.squad.y !== undefined && !Number.isFinite(s.squad.y)) problems.push('squad.y 非法');
  }
  if (!s.stats || typeof s.stats !== 'object' || Array.isArray(s.stats)) problems.push('缺少 stats');
  for (const k of RUN_SNAP_ARRAYS) if (s[k] !== undefined && !Array.isArray(s[k])) problems.push(k + ' 不是数组');
  for (const k of RUN_SNAP_NUMBERS) if (s[k] !== undefined && !(typeof s[k] === 'number' && Number.isFinite(s[k]))) problems.push(k + ' 不是数字');
  for (const k of RUN_SNAP_ENTITIES) {
    const arr = s[k];
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i];
      if (!e || typeof e !== 'object') { problems.push(`${k}[${i}] 不是对象`); break; }
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) { problems.push(`${k}[${i}] 坐标非法`); break; }
    }
  }
  if (s.mode !== undefined && s.mode !== 'standard' && s.mode !== 'endless') problems.push('mode 非法');
  if (s.seed !== undefined && s.seed !== null && !Number.isFinite(s.seed)) problems.push('seed 非法');
  return { ok: problems.length === 0, problems };
}

function defaultMeta() {
  return {
    schemaVersion: META_SCHEMA,   // 存档结构版本（V1.32）：读档时按版本逐步迁移
    mode: 'standard',             // 上次选择的游戏模式（V1.32）
    standardCleared: false,       // 是否通关过标准模式（通关后开放无尽模式）
    coins: 0,
    unlocked: { weapons: ['rifle'], armor: ['none'], helmet: ['none'], boots: ['none'], trinket: ['none'], pets: ['none'] },
    equipped: { weapon: 'rifle', armor: 'none', helmet: 'none', boots: 'none', trinket1: 'none', trinket2: 'none', pet: 'none' },
    gear: {},            // 装备词条：{ 装备 id: [词条 id…] }（V1.29）
    petDev: {},          // 宠物养成：{ 龙蛋/精灵: { lv, exp, energy, star, affixes, talents } }
    character: defaultCharacter(),
    avatar: defaultAvatar(),   // 头像（V1.34）
    settings: { sound: true, orient: 'portrait', fps: 0, effects: 'full', theme: 'forest' },
    bestWave: 0,
    devMode: false,      // 开发者模式：设置页连续切换音效 10 次后输入密码进入
    guide: { done: false, seen: {} },   // V1.35 首局引导：done = 五步全走完；seen = 各步是否已触发过
    // V1.73：标准 / 无尽各自独立保存未结束对局（meta.runs.standard / meta.runs.endless）
    runs: { standard: null, endless: null },
    ringCurses: [],      // V1.81 七咒之戒：玩家开局前选择背负的诅咒 id 列表
  };
}

// 兼容旧存档：补齐新增字段
function normalizeMeta(m) {
  if (typeof m.coins !== 'number') m.coins = 0;
  if (typeof m.bestWave !== 'number') m.bestWave = 0;
  if (!modeSelectable(m.mode)) m.mode = 'standard';       // V1.32：模式只认 standard / endless
  if (typeof m.standardCleared !== 'boolean') m.standardCleared = false;
  // V1.81 七咒之戒：老档 / 手改档只保留合法的诅咒 id，去重
  if (!Array.isArray(m.ringCurses)) m.ringCurses = [];
  m.ringCurses = m.ringCurses.filter((id, i) => RING_CURSE_IDS.includes(id) && m.ringCurses.indexOf(id) === i);
  // V1.73：标准 / 无尽对局存档分离；旧档的单份 meta.run 按快照 mode 归入对应槽位
  if (m.run && typeof m.run === 'object' && !Array.isArray(m.run)) {
    if (!m.runs || typeof m.runs !== 'object' || Array.isArray(m.runs)) m.runs = { standard: null, endless: null };
    const oldMode = m.run.mode === 'endless' ? 'endless' : 'standard';
    if (!m.runs[oldMode]) m.runs[oldMode] = m.run;
  }
  delete m.run;
  if (!m.runs || typeof m.runs !== 'object' || Array.isArray(m.runs)) m.runs = { standard: null, endless: null };
  if (m.runs.standard === undefined) m.runs.standard = null;
  if (m.runs.endless === undefined) m.runs.endless = null;
  // V1.92：对局快照结构校验 —— 坏的只丢弃该模式那一份，不连累账号存档（另一个模式仍可续玩）
  for (const k of ['standard', 'endless']) {
    if (m.runs[k] == null) { m.runs[k] = null; continue; }
    const chk = validateRunSnapshot(m.runs[k]);
    if (!chk.ok) {
      console.warn(`[save] meta.runs.${k} 结构校验未通过，已丢弃这一份对局存档：` + chk.problems.join('、'));
      m.runs[k] = null;
    }
  }
  if (m.devMode === undefined) m.devMode = false;
  // V1.35 首局引导：老档没有这个字段就当作「还没引导过」（下次开局会走一遍五步）
  if (!m.guide || typeof m.guide !== 'object') m.guide = { done: false, seen: {} };
  if (typeof m.guide.done !== 'boolean') m.guide.done = false;
  if (!m.guide.seen || typeof m.guide.seen !== 'object') m.guide.seen = {};
  if (!m.character) m.character = defaultCharacter();
  if (!m.character.species) m.character.species = 0;      // V1.31：物种（0 福瑞 / 1 牛来）
  if (!validAvatar(m.avatar)) m.avatar = defaultAvatar(); // V1.34：头像（非法值一律退回「用角色外观」）
  if (!m.settings) m.settings = { sound: true, orient: 'portrait', fps: 0 };
  if (!m.settings.effects) m.settings.effects = 'full';
  if (!Object.hasOwn(UI_THEMES, m.settings.theme)) m.settings.theme = 'forest';
  if (!m.settings.orient) m.settings.orient = 'portrait';
  if (m.settings.fps === undefined) m.settings.fps = 0;
  if (!m.unlocked) m.unlocked = { weapons: ['rifle'], armor: ['none'], helmet: ['none'], boots: ['none'], trinket: ['none'], pets: ['none'] };
  if (!m.equipped) m.equipped = { weapon: 'rifle', armor: 'none', helmet: 'none', boots: 'none', trinket1: 'none', trinket2: 'none', pet: 'none' };
  // ===== V1.29 装备系统换代：旧的单一「装备」槽拆成 护甲 / 饰品 =====
  // 旧 unlocked.equipment / equipped.equipment 分别按 id 归到 armor 或 trinket，归不到的丢弃
  if (!m.gear) m.gear = {};
  if (!Array.isArray(m.unlocked.armor)) m.unlocked.armor = ['none'];
  if (!Array.isArray(m.unlocked.helmet)) m.unlocked.helmet = ['none'];   // V1.75 头盔槽
  if (!Array.isArray(m.unlocked.boots)) m.unlocked.boots = ['none'];     // V1.75 战靴槽
  if (!Array.isArray(m.unlocked.trinket)) m.unlocked.trinket = ['none'];
  if (!Array.isArray(m.unlocked.pets)) m.unlocked.pets = ['none'];
  if (!Array.isArray(m.unlocked.weapons)) m.unlocked.weapons = ['rifle'];
  if (!m.unlocked.weapons.includes('rifle')) m.unlocked.weapons.unshift('rifle');
  // V1.73：祭坛专属武器不进商店 / 装备栏（即使旧档手改过也剔除）
  m.unlocked.weapons = m.unlocked.weapons.filter(id => !(WEAPON_DEFS[id] && WEAPON_DEFS[id].altarOnly));
  if (!m.equipped.armor) m.equipped.armor = 'none';
  if (!m.equipped.helmet) m.equipped.helmet = 'none';   // V1.75 头盔槽
  if (!m.equipped.boots) m.equipped.boots = 'none';     // V1.75 战靴槽
  if (typeof m.equipped.pet !== 'string') m.equipped.pet = 'none';
  const oldEqUnlocked = m.unlocked.equipment;
  if (Array.isArray(oldEqUnlocked)) {
    oldEqUnlocked.forEach(id => {
      const slot = gearSlotOf(id);
      if (slot === 'armor' && !m.unlocked.armor.includes(id)) m.unlocked.armor.push(id);
      if ((slot === 'trinket1' || slot === 'trinket2') && !m.unlocked.trinket.includes(id)) m.unlocked.trinket.push(id);
    });
    delete m.unlocked.equipment;
  }
  const oldEq = m.equipped.equipment;
  if (oldEq !== undefined) {
    const slot = gearSlotOf(oldEq);
    if (slot === 'armor' || slot === 'trinket1' || slot === 'trinket2') m.equipped[slot] = oldEq;
    delete m.equipped.equipment;
  }
  // ===== V1.31 装备体系换代：三槽 → 四槽（武器 / 护甲 / 饰品 ×2），「物品」槽取消并并入饰品池 =====
  // 旧 equipped.trinket → trinket1；旧 equipped.item（若在饰品池里）挪到空的 trinket2；unlocked.items 整体并入 unlocked.trinket
  if (!m.equipped.trinket1) m.equipped.trinket1 = m.equipped.trinket || 'none';
  if (!m.equipped.trinket2) m.equipped.trinket2 = 'none';
  const oldItem = m.equipped.item;
  if (oldItem && oldItem !== 'none' && TRINKET_DEFS[oldItem] && m.equipped.trinket2 === 'none') m.equipped.trinket2 = oldItem;
  delete m.equipped.item;
  delete m.equipped.trinket;
  if (Array.isArray(m.unlocked.items)) {
    m.unlocked.items.forEach(id => {
      if (id && id !== 'none' && TRINKET_DEFS[id] && !m.unlocked.trinket.includes(id)) m.unlocked.trinket.push(id);
    });
    delete m.unlocked.items;
  }
  // 装备合法性兜底：id 已不存在（旧版本删掉的装备 / 手改存档）就退回空槽
  GEAR_SLOTS.forEach(slot => {
    const empty = slot === 'weapon' ? 'rifle' : 'none';
    const curDef = m.equipped[slot] ? GEAR_DEFS[slot][m.equipped[slot]] : null;
    if (!curDef || curDef.altarOnly) m.equipped[slot] = empty;
  });
  // 装备词条（V1.30 / V1.31）：归一化结构（兼容 V1.29 的纯 id 数组），并按洗练进度补齐已解锁条数
  GEAR_SLOTS.forEach(slot => {
    const cat = GEAR_CAT[slot];
    (m.unlocked[cat] || []).forEach(id => {
      if (id === 'none') return;
      const def = gearDef(id);
      if (!def || !def.affixCount) return;
      const g = gearStateOf(m.gear, id);
      const n = gearAffixCount(g);
      const pool = affixPoolOf(id);
      while (g.affixes.length < n) {
        const a = sampleAffix(g.affixes, pool);
        if (!a) break;
        g.affixes.push(a);
      }
      while (g.lock.length < g.affixes.length) g.lock.push(false);
    });
  });
  if (!m.petDev) m.petDev = {};
  if (!m.eggs) m.eggs = { opened: 0 };               // V1.27 孵蛋：累计开蛋数
  delete m.eggs.pity;                                // V1.28 起没有「必出宠物」保底了（合成靠能量满 100）
  Object.keys(PET_DEFS).forEach(id => {
    const d = m.petDev[id];
    if (!d) { m.petDev[id] = { lv: 1, exp: 0, energy: 0, star: 1, affixes: [], talents: {}, skillPick: null }; return; }
    if (!d.lv) d.lv = 1;
    if (!d.exp) d.exp = 0;
    // V1.28：旧「碎片」整体并入该宠物的能量碎片（1:1）。能量未拥有时用于合成、已拥有时用于升星
    if (d.energy === undefined) d.energy = d.shards || 0;
    delete d.shards;
    if (!d.star) d.star = 1;
    if (!Array.isArray(d.affixes)) d.affixes = [];
    if (!d.talents) d.talents = {};
    // V1.54：宠物技能改为局外选择（存技能 id，非法值归空并由 petChosenSkill() 退回第一个技能）
    if (typeof d.skillPick !== 'string' || !(PET_SKILLS[id] || []).some(sk => sk.id === d.skillPick)) d.skillPick = null;
    // V1.27 天赋树换代：丢掉旧版分支（flame / might / scale…），只保留新树的节点并夹在合法范围内
    const tree = PET_TREES[id] || [];
    const kept = {};
    tree.forEach(n => {
      const p = Math.max(0, Math.min(n.max, Math.floor(d.talents[n.id] || 0)));
      if (p > 0) kept[n.id] = p;
    });
    d.talents = kept;
  });
  // 装备了却不在已解锁列表（旧存档 / 手改存档）：补回解锁，避免界面上无法操作
  const catOf = { weapon: 'weapons', armor: 'armor', helmet: 'helmet', boots: 'boots', trinket1: 'trinket', trinket2: 'trinket', pet: 'pets' };
  Object.entries(catOf).forEach(([k, cat]) => {
    const id = m.equipped[k];
    if (id && Array.isArray(m.unlocked[cat]) && !m.unlocked[cat].includes(id)) m.unlocked[cat].push(id);
  });
  return m;
}

// ==================== 存档结构版本与迁移（V1.32） ====================
// 改存档结构时：① 把 META_SCHEMA +1；② 在 META_MIGRATIONS 里补一步「从上一版升到本版」。
// 读取存档一律走 migrateMeta()：**校验 → 按版本逐步迁移 → 补齐字段（normalizeMeta）→ 再校验 + 盖版本号**。
// 这样「旧档自动迁移」是版本驱动的：没有 schemaVersion 的老存档按 v1 处理，会依次跑完所有升级步骤。
// （META_SCHEMA 在文件上方「随机流」一节之后声明，因为 defaultMeta() 需要它。）
// 每一步只负责「从上一版升到本版」；normalizeMeta 永远是最后那道「补齐字段 / 兜底」，两者分工不重叠。
const META_MIGRATIONS = [
  {
    to: 2,
    name: 'v1 → v2：对局快照补上随机流种子（V1.32）与「有护盾时受伤」字段（V1.31）',
    migrate(m) {
      // V1.32 新增的游戏模式：老玩家只要最高波次已经到过 20，就直接视为「标准模式已通关」
      if (typeof m.standardCleared !== 'boolean') m.standardCleared = (m.bestWave || 0) >= STANDARD_WAVES;
      const r = m.run;
      if (!r || typeof r !== 'object') return;
      // 旧快照没有种子：显式置为 null（读档时保持当前随机流，不假装可复现）
      if (typeof r.seed !== 'number') { r.seed = null; r.rngCounts = null; }
      if (r.stats && r.stats.shieldDamageTaken === undefined) r.stats.shieldDamageTaken = 1;
    },
  },
  {
    to: 3,
    name: 'v2 → v3：新增头像（V1.34，默认「用角色外观」）',
    migrate(m) {
      if (!m.avatar || typeof m.avatar !== 'object') m.avatar = { kind: 'char' };
    },
  },
  {
    to: 4,
    name: 'v3 → v4：新增首局引导状态（V1.35，未引导过）',
    migrate(m) {
      if (!m.guide || typeof m.guide !== 'object') m.guide = { done: false, seen: {} };
    },
  },
  {
    to: 5,
    name: 'v4 → v5：标准 / 无尽对局存档分离（meta.runs.standard / meta.runs.endless，V1.73）',
    migrate(m) {
      if (!m.runs || typeof m.runs !== 'object' || Array.isArray(m.runs)) m.runs = { standard: null, endless: null };
      if (m.runs.standard === undefined) m.runs.standard = null;
      if (m.runs.endless === undefined) m.runs.endless = null;
      if (m.run && typeof m.run === 'object' && !Array.isArray(m.run)) {
        const oldMode = m.run.mode === 'endless' ? 'endless' : 'standard';
        if (!m.runs[oldMode]) m.runs[oldMode] = m.run;
      }
      delete m.run;
    },
  },
  {
    to: 6,
    name: 'v5 → v6：装备新增头盔 / 战靴两个槽位（V1.75）',
    migrate(m) {
      // 缺字段时交给 normalizeMeta 统一补齐（这里不要抢先造空对象，否则会把默认分类覆盖掉）
      if (m.unlocked && typeof m.unlocked === 'object' && !Array.isArray(m.unlocked)) {
        if (!Array.isArray(m.unlocked.helmet)) m.unlocked.helmet = ['none'];
        if (!Array.isArray(m.unlocked.boots)) m.unlocked.boots = ['none'];
      }
      if (m.equipped && typeof m.equipped === 'object' && !Array.isArray(m.equipped)) {
        if (!m.equipped.helmet) m.equipped.helmet = 'none';
        if (!m.equipped.boots) m.equipped.boots = 'none';
      }
    },
  },
  {
    to: 7,
    name: 'v6 → v7：新增七咒之戒诅咒选择（V1.81，默认未背负）',
    migrate(m) {
      if (!Array.isArray(m.ringCurses)) m.ringCurses = [];
    },
  },
];

function schemaVersionOf(m) {
  const v = m && m.schemaVersion;
  return (typeof v === 'number' && Number.isFinite(v) && v > 0) ? Math.floor(v) : 1;
}

// 存档校验：宽松档只查「致命」问题（读档第一道门，老存档缺字段是正常的）；
// 严格档在迁移 + 补齐之后再查一次（此时字段该齐了），只告警不丢档。
function validateMeta(m, opts = {}) {
  const strict = !!opts.strict;
  const problems = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { ok: false, problems: ['存档不是一个对象'] };
  const has = k => m[k] !== undefined && m[k] !== null;
  if (has('coins') && !(typeof m.coins === 'number' && Number.isFinite(m.coins))) problems.push('coins 不是数字');
  if (has('bestWave') && !(typeof m.bestWave === 'number' && Number.isFinite(m.bestWave))) problems.push('bestWave 不是数字');
  if (has('unlocked') && (typeof m.unlocked !== 'object' || Array.isArray(m.unlocked))) problems.push('unlocked 不是对象');
  if (has('equipped') && (typeof m.equipped !== 'object' || Array.isArray(m.equipped))) problems.push('equipped 不是对象');
  if (has('gear') && (typeof m.gear !== 'object' || Array.isArray(m.gear))) problems.push('gear 不是对象');
  if (has('petDev') && (typeof m.petDev !== 'object' || Array.isArray(m.petDev))) problems.push('petDev 不是对象');
  if (has('schemaVersion') && !(typeof m.schemaVersion === 'number' && Number.isFinite(m.schemaVersion))) problems.push('schemaVersion 不是数字');
  if (has('run') && (typeof m.run !== 'object' || Array.isArray(m.run))) problems.push('run 快照不是对象');
  if (has('runs') && (typeof m.runs !== 'object' || Array.isArray(m.runs))) problems.push('runs 不是对象');
  if (has('ringCurses') && !Array.isArray(m.ringCurses)) problems.push('ringCurses 不是数组');
  if (strict) {
    if (!m.unlocked || typeof m.unlocked !== 'object') problems.push('unlocked 缺失');
    else ['weapons', 'armor', 'helmet', 'boots', 'trinket', 'pets'].forEach(k => {
      if (!Array.isArray(m.unlocked[k])) problems.push('unlocked.' + k + ' 不是数组');
    });
    if (!m.equipped || typeof m.equipped !== 'object') problems.push('equipped 缺失');
    else GEAR_SLOTS.concat('pet').forEach(k => {
      if (typeof m.equipped[k] !== 'string') problems.push('equipped.' + k + ' 不是字符串');
    });
    if (!(typeof m.coins === 'number' && m.coins >= 0)) problems.push('金币非法');
    if (!(typeof m.bestWave === 'number' && m.bestWave >= 0)) problems.push('最佳波数非法');
  }
  return { ok: problems.length === 0, problems };
}

// 读档主入口：坏档返回 null（调用方负责另存备份 + 走新建流程），不认识的「未来版本」也一律拒绝
function migrateMeta(raw) {
  const scan = validateMeta(raw);
  if (!scan.ok) { console.warn('[save] 存档校验未通过：' + scan.problems.join('、')); return null; }
  const from = schemaVersionOf(raw);
  if (from > META_SCHEMA) { console.warn(`[save] 存档版本 v${from} 高于当前程序 v${META_SCHEMA}（降级过？）`); return null; }
  // 逐步迁移：只要步骤的目标版本比存档当前版本新，就按顺序执行
  META_MIGRATIONS.filter(s => s.to > from).sort((a, b) => a.to - b.to).forEach(step => {
    try { step.migrate(raw); } catch (e) { console.warn('[save] 迁移步骤失败：' + step.name, e); }
  });
  normalizeMeta(raw);
  raw.schemaVersion = META_SCHEMA;
  const after = validateMeta(raw, { strict: true });
  if (!after.ok) console.warn('[save] 迁移后自检仍有问题（不丢档，仅告警）：' + after.problems.join('、'));
  return raw;
}

// 用户存档：优先走后端（Electron 主进程 / 开发服务器 /api/users），无后端时退回浏览器存储。
// 后端写入一律按账号粒度提交，不整表覆盖，避免多人同时在线互相删存档。
const USERS_KEY = 'fury_users';
let userStoreMode = 'local';   // 'file' | 'local'

// 是否走 HTTP 后端（浏览器 + 开发服务器 / Vercel）。Electron 有 IPC 通道，不算在内。
function usesHttpStore() {
  return userStoreMode === 'file' && !(window.furyStore && window.furyStore.save);
}

// 本地通道（Electron / localStorage）自行算哈希，格式与服务端一致：
// pbkdf2$sha256$<迭代次数>$<盐base64>$<哈希base64>
const PBKDF2_ITER = 120000;
const toB64 = bytes => btoa(String.fromCharCode.apply(null, bytes));

function isHashed(v) { return /^pbkdf2\$/.test(String(v || '')); }

async function pbkdf2Bits(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
  return new Uint8Array(bits);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$sha256$${PBKDF2_ITER}$${toB64(salt)}$${toB64(await pbkdf2Bits(password, salt, PBKDF2_ITER))}`;
}

// 'ok' 哈希匹配 / 'legacy' 老存档的明文口令（调用方负责升级）/ 'bad' 不匹配
async function checkPassword(password, stored) {
  if (isHashed(stored)) {
    const parts = String(stored).split('$');
    const salt = Uint8Array.from(atob(parts[3]), c => c.charCodeAt(0));
    const hash = toB64(await pbkdf2Bits(password, salt, Number(parts[2]) || PBKDF2_ITER));
    return hash === parts[4] ? 'ok' : 'bad';
  }
  return (typeof stored === 'string' && stored.length > 0 && stored === password) ? 'legacy' : 'bad';
}

// 账号数据来源：Electron 走 IPC，网页探活后端接口，都没有才退回 localStorage。
// HTTP 通道下 users 只作为当前账号的内存缓存，不再是全表。
function loadLocalUsers() {
  userStoreMode = 'local';
  try {
    const s = localStorage.getItem(USERS_KEY);
    users = s ? JSON.parse(s) : [];
  } catch (e) { users = []; }
}

function loadUsers() {
  if (window.furyStore && window.furyStore.load) {
    return Promise.resolve(window.furyStore.load()).then(list => {
      userStoreMode = 'file';
      users = Array.isArray(list) ? list : [];
    });
  }
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return fetch('/api/users')
      .then(r => { if (!r.ok) throw new Error('no api'); userStoreMode = 'file'; users = []; })
      .catch(() => loadLocalUsers());
  }
  loadLocalUsers();
  return Promise.resolve();
}

// Electron IPC 与 localStorage 通道：按整表落盘（本地单机无并发问题）
function saveUsers() {
  if (userStoreMode === 'file') {
    if (window.furyStore && window.furyStore.save) {
      try { window.furyStore.save(users); }
      catch (e) { console.warn('[save] 本地文件写入失败：' + ((e && e.message) || e)); setSaveFailHint(); }
    }
    return;
  }
  try { localStorage.setItem(USERS_KEY, JSON.stringify(users)); }
  catch (e) { console.warn('[save] 本地存档写入失败：' + ((e && e.message) || e)); setSaveFailHint(); }
}

// ==================== 会话令牌与在线存档同步 ====================
// 令牌由服务端在登录 / 注册时下发，存在浏览器里；存档写入与成绩提交都靠它证明身份。
const TOKEN_KEY = 'fury_token';

function token() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}

function setToken(t) {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) {}
}

function apiError(status, message) {
  const e = new Error(message || `HTTP ${status}`);
  e.status = status;
  return e;
}

function apiFail(r) {
  return r.json().catch(() => ({})).then(d => apiError(r.status, d && d.error));
}

// 令牌失效（改密、过期、被换过）：退回登录页
function sessionExpired(msg) {
  setToken('');
  currentUser = null;
  meta = defaultMeta();
  try { localStorage.removeItem('fury_current_user'); } catch (e) {}
  showLogin();
  loginError(msg || '登录已失效，请重新登录');
}

// 本机存档镜像：每次 saveMeta 都会先写这里，云端同步失败时用它兜底
function metaCacheKey(username) { return `fury_meta_${username || currentUser}`; }
// V1.32：写入前把「上一份好档」留成备份；解析失败 / 校验不过的坏档原样留档（不覆盖备份）
function metaBackupKey(username) { return metaCacheKey(username) + '__backup'; }
function metaBrokenKey(username) { return metaCacheKey(username) + '__broken'; }

function readMetaCache(username) {
  try { return JSON.parse(localStorage.getItem(metaCacheKey(username)) || 'null'); } catch (e) { return null; }
}

function readMetaBackup(username) {
  try { return JSON.parse(localStorage.getItem(metaBackupKey(username)) || 'null'); } catch (e) { return null; }
}

// 原子写：先写临时键并回读校验，确认完整了才替换主键。
// 中途失败（配额满 / 隐私模式 / 序列化异常）时临时键会被清掉，**主键保持上一份好档不变**，
// 不会留下「写了一半」的存档 —— 这就是「写入失败回滚」。
function writeMetaCache(text) {
  const key = metaCacheKey();
  const tmp = key + '__tmp';
  try {
    localStorage.setItem(tmp, text);
    if (localStorage.getItem(tmp) !== text) throw new Error('回读校验不一致');
    localStorage.setItem(key, text);
    localStorage.removeItem(tmp);
    return true;
  } catch (e) {
    try { localStorage.removeItem(tmp); } catch (_) {}
    console.warn('[save] 本机存档写入失败：' + ((e && e.message) || e));
    return false;
  }
}

// 服务端存档比本机镜像旧（上次没同步上去）时，问用户要不要用本机这份
function reconcileMeta(serverMeta, username) {
  const cached = readMetaCache(username);
  const mine = serverMeta || {};
  if (!cached || !(cached.savedAt > (mine.savedAt || 0))) return mine;
  if (confirm('本机有一份更新的存档（上次没能同步到云端），要用它覆盖云端吗？')) return cached;
  return mine;
}

let hintText = '';

// 存档状态提示（同一条浮层：既报「没同步到云端」，也报「本机写不进去」）
function setHint(text) {
  if (text === hintText) return;
  hintText = text;
  const el = document.getElementById('sync-hint');
  if (!el) return;
  el.classList.toggle('hidden', !text);
  if (text) el.textContent = text;
}

function setSyncHint(on) {
  setHint(on ? '存档暂未同步到云端，已存在本机，联网后自动重试' : '');
}

function setSaveFailHint() {
  setHint('本机存档写入失败：本次进度没有保存，上一份存档仍然可用');
}

// 同步存档到后端；失败按 0.8s / 1.6s 退避重试两次，仍失败就提示（本机镜像已存好）
function pushMeta(username, nextMeta, attempt, opts) {
  patchMeta(username, nextMeta, attempt === 0 ? opts : null)
    .then(() => setSyncHint(false))
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return; }
      if (attempt < 2) { setTimeout(() => pushMeta(username, nextMeta, attempt + 1), 800 * (attempt + 1)); return; }
      setSyncHint(true);
    });
}

// HTTP 通道：注册。明文口令只在 HTTPS 上传输一次，哈希由服务端负责；
// 重名由数据库主键原子判重（两处并发注册不会互相覆盖），返回 { conflict: true }。
// 注册时顺带把头像写进公开头像列（好友列表要读，而 meta 是隐私、不能下发）。
function registerAccount(user) {
  return fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user: { username: user.username, password: user.password, meta: user.meta, avatar: (user.meta && user.meta.avatar) || null },
      createOnly: true,
    }),
  }).then(r => {
    if (r.ok) return r.json().catch(() => ({}));
    if (r.status === 409) return { conflict: true };
    return apiFail(r).then(e => Promise.reject(e));
  });
}

// HTTP 通道：只提交存档（需令牌），不带密码。
// V1.34：连同 `avatar` 一起提交 —— 它是存档里 meta.avatar 的**公开副本**，只放渲染头像要用的字段。
// opts.keepalive：离开页面时传 true，让 fetch 有机会在页面卸载后继续发出（浏览器限制 64KB，超过就不设）。
function patchMeta(username, nextMeta, opts) {
  const headers = { 'Content-Type': 'application/json' };
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  const body = JSON.stringify({ username, meta: nextMeta, avatar: (nextMeta && nextMeta.avatar) || null });
  const init = { method: 'PATCH', headers, body };
  if (opts && opts.keepalive && body.length < 60000) init.keepalive = true;
  return fetch('/api/users', init).then(r => (r.ok ? true : apiFail(r).then(e => Promise.reject(e))));
}

// 存档：先写本机镜像（原子写 + 回读校验），成功后再同步到后端。
// V1.32：写之前把「上一份好档」留成备份；写失败保留旧档并提示，绝不产生半写状态的存档。
function saveMeta(opts) {
  if (!currentUser) return false;
  meta.schemaVersion = META_SCHEMA;    // 每次保存都盖当前结构版本号（配合 migrateMeta 的逐步迁移）
  meta.savedAt = Date.now();
  let text;
  try { text = JSON.stringify(meta); }
  catch (e) { console.warn('[save] 存档序列化失败：' + ((e && e.message) || e)); setSaveFailHint(); return false; }
  let prev = null;
  try { prev = localStorage.getItem(metaCacheKey()); } catch (e) {}
  if (!writeMetaCache(text)) { setSaveFailHint(); return false; }
  if (prev) { try { localStorage.setItem(metaBackupKey(), prev); } catch (e) {} }
  const u = users.find(x => x.username === currentUser);
  if (u) u.meta = meta;
  if (usesHttpStore()) pushMeta(currentUser, meta, 0, opts);
  else saveUsers();
  return true;
}

// 坏档处理：① 原始内容另存备查（不覆盖任何东西）；② 有备份就问一句要不要恢复；
// ③ 都没有就交给调用方新建存档。`autoRestore` 供自动化测试跳过询问。
function handleBrokenMeta(username, source, opts = {}) {
  try {
    const raw = JSON.stringify(source);
    if (raw && raw !== '{}') localStorage.setItem(metaBrokenKey(username), raw);
  } catch (e) {}
  const backup = readMetaBackup(username);
  if (backup && (opts.autoRestore || confirm('检测到存档损坏。\n要用「上一份备份」恢复吗？\n（选「取消」将以新存档开始，损坏的原档已另存备查）'))) {
    const restored = migrateMeta(backup);
    if (restored) return restored;
  }
  if (backup) setHint('存档损坏：已另存备查，可在开发者面板点「恢复上次备份」找回');
  return null;
}

// 读档：挑来源 → 校验 + 迁移 → 坏档另存备查并回退（不覆盖任何东西）
function loadMetaFor(username, rawMeta) {
  const source = usesHttpStore() ? reconcileMeta(rawMeta, username) : (rawMeta || {});
  const migrated = migrateMeta(source);
  if (migrated) return migrated;
  return handleBrokenMeta(username, source) || defaultMeta();
}



