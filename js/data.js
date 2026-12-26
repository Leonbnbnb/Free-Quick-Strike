// ==================== 数据层 DATA（自 js/game.js 拆出 · V1.91 重构） ====================
// 只放常量 / 数值表 / 卡池与定义；加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js（普通 <script>，共享全局作用域）。
// 这里不要写运行时状态（let state / squad / meta…）、DOM 逻辑或依赖游戏内函数在加载期求值的代码。
// 分层约定与可验证不变量见 js/game.js 顶部「模块边界」与 docs/需求方案.md 11.3。

// ==================== 常量与配置 ====================
let W = 450, H = 800;               // 屏幕（视口）逻辑尺寸，默认竖屏 9:16，可切换横屏 16:9
const WORLD = { w: 1800, h: 4200 };   // 世界尺寸（V1.10 两轮扩大：1000×2400 → 1400×3200 → 1800×4200）
const ZOOM = 0.75;                    // 镜头缩放：视角拉远，可见范围 ≈ ×1.33
function viewW() { return W / ZOOM; }  // 当前可见的世界宽 / 高（会随显示方向变化）
function viewH() { return H / ZOOM; }
// 相对原始地图（1000 × 2400）的面积倍率：地图扩大后，场景物件数量按它等比同步，保持原有密度
const AREA_SCALE = (WORLD.w * WORLD.h) / (1000 * 2400);

const CFG = {
  soldierCount: 1,     // 初始小兵数量
  soldierMaxHp: 100,   // 小兵初始生命
  moveSpeed: 240,      // 部队基础移速
  healAmount: 0.4,     // 医疗包回复比例
  pickupBase: 180,     // 基础拾取（磁吸）范围
  // V1.35：护盾恢复整体削弱（延迟 3→5s、速率 10→7/s）。后期「坚定守护」+ 多张护盾卡叠起来
  //   极易把恢复压到「刚破就满」，等于常驻无敌；抬高基础延迟让这条线永远留有真空期。
  shieldRegenDelay: 5, // 破盾后恢复延迟（秒）
  shieldRegenRate: 9,  // 护盾恢复速率（每秒；V1.87：7 → 9，略微加强盾路线）
};

const S = {
  soldierR: 14,
  spacing: 32, // 小兵编队间距
};

const MOB_COIN_CHANCE = 0.72;     // V1.87：0.60 → 0.72（局内金币产出整体上调）
const EARLY_COIN_CHANCE = 0.85;   // V1.87：前 5 波 0.75 → 0.85
const ELITE_DOUBLE_COIN_CHANCE = 0.40;   // V1.87：精英 40% 概率双倍爆金币
const BOSS_DOUBLE_COIN_CHANCE = 0.60;    // V1.87：Boss 60% 概率双倍爆金币
const MOB_TYPES = new Set(['grunt', 'fast', 'ranged', 'hunter', 'ember_wisp', 'ember_spitter', 'frost_wolf', 'ice_archer']);

// V1.91：非首领怪物基础血量整体 +10%（首领走 BOSS_KINDS / 既有倍率不变；成长曲线 / 伤害 / 移速均不动）
const ENEMY_TYPES = {
  grunt:  { hp: 57,  speed: 70,  r: 21, dmg: 11, color: '#e05555', xp: 12, coin: 1 },   // V1.35：小怪基础血量整体 +12% 左右（46 → 52）；V1.91：52 → 57
  fast:   { hp: 33,  speed: 130, r: 19, dmg: 7,  color: '#f0a030', xp: 9,  coin: 1 },   // 速度最快的贴身怪：体型单独再放大，避免在拉远的视角下显得过小；V1.91：30 → 33
  ranged: { hp: 55,  speed: 55,  r: 20, dmg: 10, color: '#d98bd0', xp: 15, coin: 1, range: 300, shootInterval: 1.4, bulletSpeed: 220 },   // V1.91：50 → 55
  elite:  { hp: 182, speed: 62,  r: 28, dmg: 16, color: '#b05fe0', xp: 55,  coin: 5 },   // V1.24：改为「低压成群」的小精英，强度交给词缀（见 AFFIX_DEFS）；V1.75 金币 2 → 3；V1.87 3 → 5；V1.91 血量 165 → 182
  boss:   { hp: 2600, speed: 35, r: 46, dmg: 30, color: '#c0392b', xp: 320, coin: 45 },   // V1.25：体型 40 → 46；V1.26.1：接触 38 → 30（玩家初始血池只有 100）；V1.75 金币 22 → 30；V1.87 30 → 45

  // ---- 特殊敌人 ----
  bomber:  { hp: 50, speed: 100, r: 20, dmg: 0,  color: '#8a4a2a', xp: 14, coin: 1, boomR: 72, boomDmg: 30 },   // V1.91：45 → 50
  hunter:  { hp: 64, speed: 48,  r: 21, dmg: 9,  color: '#d06a8a', xp: 17, coin: 1, range: 340, shootInterval: 2.4, bulletSpeed: 130, homing: true },   // V1.91：58 → 64
  healer:  { hp: 79, speed: 52,  r: 23, dmg: 6,  color: '#4dd07a', xp: 22, coin: 1, healR: 200, healAmount: 20, healInterval: 2.4 },   // V1.91：72 → 79
  shielder:{ hp: 86, speed: 62,  r: 24, dmg: 12, color: '#5fb0d0', xp: 20, coin: 1, giftR: 170, giftAmount: 20, giftInterval: 4 },   // V1.91：78 → 86
  summoner:{ hp: 108, speed: 44,  r: 25, dmg: 9,  color: '#a06cd0', xp: 24, coin: 1, summonInterval: 5 },   // V1.91：98 → 108

  // V1.74 场景专属小怪：火系（点燃）/ 雪系（霜寒减速 + 低概率冻结）；V1.91 基础血量整体 +10%
  ember_wisp:   { hp: 37, speed: 118, r: 18, dmg: 8, color: '#ff8a3d', xp: 13, coin: 2, onHitBurn: 3, scene: 'ember', elemImmune: 'fire' },
  ember_spitter:{ hp: 64, speed: 52,  r: 21, dmg: 9, color: '#ffb04d', xp: 17, coin: 2, range: 280, shootInterval: 2.6, bulletSpeed: 190, bulletBurn: 3, bulletFire: true, scene: 'ember', elemImmune: 'fire' },
  frost_wolf:   { hp: 51, speed: 104, r: 20, dmg: 9, color: '#9fd8ff', xp: 13, coin: 2, onHitFrost: 1, onHitFreeze: 0.03, scene: 'frost', elemImmune: 'ice' },
  ice_archer:   { hp: 59, speed: 54,  r: 20, dmg: 8, color: '#8fd6ff', xp: 17, coin: 2, range: 300, shootInterval: 2.4, bulletSpeed: 240, bulletFrost: 1, bulletFreeze: 0.04, bulletIce: true, scene: 'frost', elemImmune: 'ice' },

  // 树木被长时间靠近后苏醒的树怪（血量较厚，仅由场景树木转化而来）
  treant:  { hp: 292, speed: 34,  r: 36, dmg: 24, color: '#5f8b4c', xp: 90, coin: 4 },   // V1.75 金币 3 → 4；V1.91 血量 265 → 292

  // V1.78 宝箱怪：伪装宝箱触发后瞬间变大，近战快速撕咬并叠减速（定位精英档，奖励另给）
  mimic:   { hp: 352, speed: 120, r: 28, dmg: 10, color: '#b07a3c', xp: 60, coin: 0 },   // V1.85：高血量 / 高攻速 / 低单口伤害（260 → 320 血、15 → 10 伤害）；V1.91 血量 320 → 352

  // V1.79 天气元素（普通 + 精英进化）：免疫本系元素；普通比普通怪强、但不算精英档，精英比精英怪强；V1.91 基础血量整体 +10%
  thunder_elem:       { name: '雷元素', hp: 88,  speed: 80,  r: 19, dmg: 14, color: '#5ab6ff', xp: 15, coin: 2, elemImmune: 'lightning' },
  thunder_elem_elite: { name: '雷元素·精英', hp: 264, speed: 100, r: 27, dmg: 20, color: '#4f7dff', xp: 60, coin: 3, elemImmune: 'lightning' },
  fog_wisp:           { name: '雾灵', hp: 79,  speed: 92,  r: 20, dmg: 11, color: '#9fb4c8', xp: 15, coin: 2 },
  fog_elder:          { name: '雾影长老', hp: 253, speed: 86, r: 27, dmg: 18, color: '#a9b8d6', xp: 60, coin: 3 },
  acid_grub:          { name: '酸蚀幼体', hp: 97, speed: 76, r: 20, dmg: 12, color: '#8cc63f', xp: 15, coin: 2 },
  acid_behemoth:      { name: '酸蚀巨怪', hp: 297, speed: 62, r: 29, dmg: 21, color: '#6fae2a', xp: 60, coin: 3 },
  blood_thrall:       { name: '血仆', hp: 75,  speed: 122, r: 19, dmg: 13, color: '#c8354a', xp: 15, coin: 2 },
  blood_guard:        { name: '血卫', hp: 253, speed: 116, r: 27, dmg: 20, color: '#a51f3c', xp: 60, coin: 3 },
  ember_sprite:       { name: '余烬火灵', hp: 70, speed: 108, r: 19, dmg: 12, color: '#ff8a32', xp: 15, coin: 2, onHitBurn: 2, elemImmune: 'fire' },
  ember_lord:         { name: '余烬领主', hp: 259, speed: 84, r: 28, dmg: 21, color: '#d94a1f', xp: 60, coin: 3, onHitBurn: 3, elemImmune: 'fire' },
  frost_wraith:       { name: '霜灵', hp: 81,  speed: 90,  r: 20, dmg: 11, color: '#8fd4ff', xp: 15, coin: 2, onHitFrost: 1, elemImmune: 'ice' },
  frost_elder:        { name: '霜灵长老', hp: 270, speed: 86, r: 28, dmg: 19, color: '#7fbcff', xp: 60, coin: 3, onHitFrost: 2, elemImmune: 'ice' },
};

// 「重装单位」：基础血量本来就高，如果吃满整条成长曲线，后期血量会反超首领。
// 这里把它们的曲线折半（倍率 = 1 + (全场倍率 - 1) × 系数），保留前期的基数优势。
const HEAVY_HP_CURVE = {
  elite: 0.5, treant: 0.5, mimic: 0.5,
  thunder_elem_elite: 0.5, fog_elder: 0.5, acid_behemoth: 0.5,
  blood_guard: 0.5, ember_lord: 0.5, frost_elder: 0.5,
};

// 全时段怪物血量整体倍率（含小怪 / 精英 / 首领 / 树怪，乘在基础血量与成长曲线之后）
// V1.38：1.25；V1.61：1.25 → 1.45（配合移速下调，全时期基础血量再抬高）
const ENEMY_HP_MUL = 1.45;
// V1.61：怪物移速整体倍率（在基础移速 × 波次成长 × 前期加成之后；-15%）
const ENEMY_SPEED_MUL = 0.85;

// ---- 自爆怪（V1.31 重做）----
// 三条行为：① 靠近玩家到「引信距离」立刻点燃引信（短暂蓄爆后炸）；② 被击杀改为**延迟引信**爆炸
//          （留出拉开距离的窗口）；③ 爆炸**敌我不分**，对范围内的小兵与其它怪物都造成伤害。
const BOMBER_FUSE = {
  near: 0.5,      // 贴身引信时长（秒）
  death: 0.6,     // 被击杀后的延迟引信时长（秒）
  radius: 0.6,    // 触发引信的距离 = (boomR + 小兵半径) × 这个系数
};

// ---- 精英词缀（V1.24）----
// 精英本体很弱（见 ENEMY_TYPES.elite），威胁全部来自随机词缀：每只精英必带 1 个，
// 第 25 波起带 2 个（互不重复）。词缀尽量复用已有机制（护盾 / 光环 / 爆炸 / 分裂）。
// color 用于血条上方的标识圆点，方便一眼分辨这波精英要怎么打。
const ELITE_AFFIX_TWO_WAVE = 25;      // 从这一波起，精英带 2 个词缀
const ELITE_SPLIT_HP = 0.35;          // 分裂出的子精英血量倍率
const ELITE_BOOM_R = 95;              // 殉爆半径
const ELITE_BOOM_DMG = 22;            // 殉爆伤害（基础值，实伤再乘 enemyDmgScale()）
const ELITE_WARD_R = 200;             // 守卫光环半径
const ELITE_WARD_AMOUNT = 15;         // 守卫每次给出的护盾
const ELITE_WARD_INTERVAL = 3;        // 守卫施放间隔（秒）

const AFFIX_DEFS = {
  shield:   { name: '护盾', color: '#7fd8ff', desc: '额外一层护盾', apply(e) { e.shieldMax = Math.round(e.maxHp * 0.8); e.shield = e.shieldMax; } },
  swift:    { name: '迅捷', color: '#f0e05a', desc: '移速 +45%', apply(e) { e.speed *= 1.45; } },
  berserk:  { name: '狂暴', color: '#ff6b4a', desc: '半血后移速与伤害 +50%', apply(e) { e.affixBerserk = true; } },
  split:    { name: '分裂', color: '#c07bff', desc: '死亡时裂成 2 只残血小精英', apply(e) { e.affixSplit = true; } },
  volatile: { name: '殉爆', color: '#ff9d3b', desc: '死亡时原地爆炸', apply(e) { e.affixVolatile = true; } },
  ward:     { name: '守卫', color: '#5fb0d0', desc: '周期给附近小怪套护盾', apply(e) { e.affixWard = true; e.wardCd = ELITE_WARD_INTERVAL; } },
};

// ---- 精英变体（V1.38）----
// 普通精英仍是紫色；另两种用 eliteKind 区分（不另开 ENEMY_TYPES，复用精英的全部词缀与判定）：
//   net    织网者（绿色）：中距离远程压制（V1.50 重做）——
//             · 补网：在目标落点画红色预警圈，0.8s 后落下一张藤蔓大网（半径 78），范围内玩家被禁锢 1.5s；
//               禁锢结束后同一玩家 3s 内免疫再次被网；
//             · 落石：网在冷却时不补网，改为投掷落石（落点红圈预警 0.75s，半径 58，范围伤害 = 精英伤害 ×1.4）
//   buffer 增益者（金色）：半径 220 光环内其他敌人（含精英与首领）移速 / 伤害 +30%；
//                          自身血量 < 10% 时增益翻倍为 +60%；多个光环不叠加，取最高
const ELITE_NET = {
  color: '#3ecf6e', name: '织网者',
  range: 300, keep: 170, cd: 5, root: 1.5, immune: 3,
  netWind: 0.8, netR: 60,                       // 补网：预警时长 / 落点范围半径（V1.51：78 → 60）
  rockCd: 2.0, rockWind: 0.75, rockR: 58, rockMul: 1.4,  // 落石：间隔 / 预警 / 半径 / 伤害倍率（相对精英基础伤害）
};
const ELITE_BUFFER = {
  color: '#e8b33a', name: '增益者',
  radius: 220, speed: 0.30, dmg: 0.30, lowHp: 0.10,
};

// 场景植物（第一波 Boss 之后随世界变化出现）
const FLORA_CFG = {
  tree: { r: 32, nearR: 80, aggroTime: 5.0, decay: 0.6, growTime: 4.0, bossAggroMul: 3.5 },   // V1.62：模型放大 r 24 → 32（模型与碰撞半径同源）；V1.54：破土长出 2.6 → 4.0s；靠近 3.5 → 5.0s 变树怪；首领撞上按 3.5 倍速积累（约 1.43s 苏醒）
  vine: { triggerR: 110, grabR: 62, windTime: 0.9, holdTime: 1.8, minLife: 25, maxLife: 40, cooldown: 2.5, growTime: 1.0 },
};

// V1.64 地形（单地图混合地貌，双刃剑 + 少量危险）：
//   泥沼/浅水：玩家 ×0.85、普通敌人 ×0.65、首领减速减半 ×0.825；
//   毒雾/裂隙：每 0.5s 对范围内玩家/敌人造成环境伤害（随波次上涨，首领减半；不触发命中类效果）。
const TERRAIN_DEFS = {
  swamp: {
    name: '泥沼浅水', tip: '泥沼 · 移速下降', tipColor: '#a9d6c2',
    movePlayer: 0.85, moveEnemy: 0.65, moveBoss: 0.825,
    rMin: 110, rMax: 190, countMin: 8, countMax: 10,
  },
  miasma: {
    name: '毒雾裂隙', tip: '毒雾 · 持续受伤', tipColor: '#d6a8ff',
    tick: 0.5, playerBase: 3, playerPerWave: 0.5, enemyBase: 5, enemyPerWave: 0.8, bossMul: 0.5,
    rMin: 80, rMax: 120, countMin: 3, countMax: 4,
  },
  // V1.74 场景地形：余烬裂缝（间歇喷发，预警后点燃）/ 冰面（玩家移速 +10%）
  ember: {
    name: '余烬裂缝', tip: '余烬裂缝 · 间歇喷发', tipColor: '#ffb36b',
    movePlayer: 1, moveEnemy: 1, moveBoss: 1,
    cycle: 4.2, warn: 1.2, erupt: 0.9, burnDur: 3,
    tick: 0.5, playerBase: 3, playerPerWave: 0.35,
    rMin: 95, rMax: 150, countMin: 5, countMax: 7,
  },
  ice: {
    name: '冰面', tip: '冰面 · 移速提升', tipColor: '#bfe9ff',
    movePlayer: 1.10, moveEnemy: 1, moveBoss: 1,
    rMin: 110, rMax: 170, countMin: 6, countMax: 8,
  },
};

// ==================== V1.74 场景变换 A+B（每局主题 + 局内渐变切换） ====================
// A：场景主题表（色调 / 天气 / 地形 / 专属小怪 / 场景规则）；B：局内随波次渐变换场。
// 换场用本局种子派生的独立随机序列（mulberry32），不消耗 rngWorld / rngCombat；
// 换场节奏：第 6 / 12 / 18 波结束必换；第 15 波起每次波次结束按 15% 起、未触发 +10%、封顶 60% 概率换。
const SCENE_DEFS = {
  forest: {
    name: '暮色森林', tag: '森林', tipColor: '#9be060',
    tint: 'rgba(10, 34, 30, 0.08)',
    rule: '无额外场景规则：泥沼 / 毒雾地形照常出现',
    weather: 'firefly',
  },
  ember: {
    name: '余烬荒原', tag: '火', tipColor: '#ffb36b',
    tint: 'rgba(140, 46, 14, 0.20)',
    rule: '全场火焰伤害 +20%、灼烧 / 点燃持续 +20%（敌我同享）；火系小怪免疫火焰伤害；枯木与毁灭树人攻击附带灼烧；余烬裂缝喷发（点燃玩家）',
    weather: 'ember',
  },
  frost: {
    name: '霜雾冰原', tag: '冰', tipColor: '#bfe9ff',
    tint: 'rgba(116, 168, 214, 0.18)',
    rule: '全场冰霜伤害 +20%、霜寒 / 冰冻持续 +20%（敌我同享）；冰系小怪免疫冰霜伤害；枯木与毁灭树人攻击附带霜寒；冰面移速 +10%',
    weather: 'snow',
  },
};
// V1.75 场景全局元素规则：当前场景对应的元素获得伤害 / 持续时间加成（敌我双方都吃；各怪物自身抗性照旧）
const SCENE_ELEM_RULES = {
  ember: { elem: 'fire', dmgMul: 1.2, timeMul: 1.2 },
  frost: { elem: 'ice', dmgMul: 1.2, timeMul: 1.2 },
};
const SCENE_CFG = {
  // V1.87：取消「第 8 波必换场景」与递增保底，改为 MC 式不可预测 ——
  //   第 6 波起每个合格波次独立掷 5%（无冷却保底 / 不随失败累加），可能很久不换，也可能连续来；
  //   两次换场仍至少间隔 minGapWaves(2) 波，避免刚变完立刻又变。
  scheduledWaves: [],
  chanceFromWave: 6,
  chancePerWave: 0.05,
  minGapWaves: 2,
  // 旧字段保留给旧快照 / 旧读数（不再参与概率递增）
  baseChance: 0.05, step: 0, maxChance: 0.05,
  fadeTime: 3.5,                 // 换场渐变时长（秒）
  salts: { forest: 0x7e4a1b3d, ember: 0x2f9a7c51, frost: 0x6b1d4e93 },
};
// V1.84 场景扩展：场景专属精英 / 场景事件 / 掉落倾向
// 场景专属精英（复用 elite 类型与词缀体系，靠 eliteKind 区分）：余烬 = 熔核行刑者，冰原 = 寒霜督军；
//   森林沿用织网者 / 增益者。攻击走「落点预警 → 范围结算」的 enemyStrikes（与织网者同一套预警表现）。
const SCENE_ELITES = {
  ember: {
    kind: 'ember', name: '熔核行刑者', color: '#ff7a3c', elem: 'fire',
    range: 260, keep: 150, cd: 3.4, wind: 0.85, strikeR: 64, dmgMul: 1.25, burnT: 2.5,
    strikeName: '熔火喷发',
  },
  frost: {
    kind: 'frost', name: '寒霜督军', color: '#7fc8ff', elem: 'ice',
    range: 280, keep: 160, cd: 3.4, wind: 0.85, strikeR: 60, dmgMul: 1.15, frost: 2, freezeChance: 0.12,
    strikeName: '冰棱爆发',
  },
};

// 场景事件：第 12 波起每个合格波次独立掷 14%，持续 12~18 秒；Boss 波 / 换场时提前结束
const SCENE_EVENT_CFG = {
  fromWave: 12, chancePerWave: 0.14, minGapWaves: 5, minDur: 12, maxDur: 18,
  forest: {
    id: 'miasma_tide', name: '瘴气潮汐', color: '#b48cff', elem: 'poison',
    desc: '毒雾地形每跳伤害 +50%；每 2.4 秒在视野内落瘴气爆发（r58 / 0.9 秒预警，毒伤）。',
    strikeEvery: 2.4, strikeR: 58, strikeWarn: 0.9, dmgBase: 6, dmgPerWave: 0.5,
    miasmaDmgMul: 1.5,
  },
  ember: {
    id: 'ember_storm', name: '余烬风暴', color: '#ff8a3c', elem: 'fire',
    desc: '余烬裂缝循环加速（4.2s → 2.52s）；每 2.4 秒在视野内落熔火点（r58 / 0.85 秒预警，火伤 + 点燃 2 秒）。',
    strikeEvery: 2.4, strikeR: 58, strikeWarn: 0.85, dmgBase: 10, dmgPerWave: 0.7, burnT: 2,
    emberCycleMul: 0.6,
  },
  frost: {
    id: 'frost_storm', name: '极地风暴', color: '#9fe0ff', elem: 'ice',
    desc: '每 2.4 秒在视野内落冰棱（r52 / 0.85 秒预警，冰伤 + 霜寒 1 层 + 8% 冻结）。',
    strikeEvery: 2.4, strikeR: 52, strikeWarn: 0.85, dmgBase: 8, dmgPerWave: 0.5, frost: 1, freezeChance: 0.08,
  },
};

// 场景掉落倾向（只影响局内掉落，不改装备 / 血契倍率）
const SCENE_DROP_BIAS = {
  forest: { name: '林间宝藏', chestChanceAdd: 0.08, coinMul: 1, xpMul: 1, desc: '木桶 / 箱子爆宝箱概率 20% → 28%' },
  ember:  { name: '余烬结晶', chestChanceAdd: 0, coinMul: 1.2, xpMul: 1, desc: '击杀与障碍物掉落金币 ×1.2' },
  frost:  { name: '寒晶凝华', chestChanceAdd: 0.05, coinMul: 1, xpMul: 1.15, desc: '经验光球 +15%；木桶 / 箱子爆宝箱概率 20% → 25%' },
};

// 玩家侧负面状态（火系小怪 → 灼烧 DoT；雪系小怪 → 霜寒减速 / 低概率冰冻）
const PLAYER_DEBUFF_CFG = {
  burn:  { baseDps: 2, perWave: 0.3, maxDps: 8, dur: 3, tick: 0.5 },   // 每秒 2 + 0.3×(波次-1)，上限 8/秒；刷新不叠层
  frost: { pct: 0.08, maxStacks: 3, dur: 3 },                           // 每层 -8% 移速，最多 3 层，持续 3 秒
  freeze:{ normalChance: 0.04, eliteChance: 0.09, dur: 0.6, cd: 7 },    // 冰冻 0.6 秒，内置冷却 7 秒
};

// Boss 冲刺技能参数
// 冲刺是首领的高威胁技能，单独定义伤害，避免误用普通接触伤害。
// 初始队伍血池为 100，命中一次约削减 65%（V1.26.1：80 → 65，配合接触伤害下调），仍受护甲、护盾和闪避影响。
const BOSS_SKILL = { chargeTime: 1.0, comboWind: 0.45, dashSpeed: 880, dashTime: 0.42, cooldown: 6, firstDelay: 4, damage: 65, aimRate: 6, trackFrac: 0.4 };
// V1.72：comboWind = 狂暴三段连冲的后续蓄力时长，回调到 V1.67 前的 0.45s（入场时被 ENEMY_WARN_MIN 夹到 0.5s）；V1.67 曾拉到 1.0s
// aimRate = 蓄力期间转身瞄准的速度（rad/s），保证追踪阶段内能转到目标身上
// trackFrac = 蓄力前多大比例用来「继续转身瞄准」（V1.26.2），之后方向锁死、指示带停住 ——
//   否则指示带每帧都精确指着玩家（实测误差恒为 0°），既读不出该往哪躲，看起来又像原地打转。
//   用比例而不是固定秒数：二阶段连冲的前摇只有 0.45s，固定 0.4s 等于几乎不锁定。

// ---- 隐藏 BOSS · 毁灭树人（V1.51）----
// 触发：绿色精英（织网者 / 灌木）累计击杀 killsNeed 只；全部场上的树苏醒并汇聚 5 只成 BOSS。
// 没有场地限制；所有数值都集中在这里，便于后续平衡（见 docs/需求方案.md 4.5）。
const HIDDEN_BOSS = {
  killsNeed: 6,                 // 绿色精英累计击杀触发数
  mergeNeed: 5,                 // 汇聚成 BOSS 所需树怪数
  triggerWake: 4.0,             // V1.54：触发后「树木苏醒倒计时」2.4 → 4.0s（场上已有树时直接开始；没树先长树 4s 再开始）
  mergeSpeed: 230, mergeStop: 16, mergeGap: 0.35,   // V1.62：汇聚移速 190 → 230（主动跑向汇聚点，不瞬移）
  // V1.62 树灵祝福（汇聚失败后获得的一般 Buff）：站在树旁（树缘 90px 内）伤害 ×1.05（特殊乘区）；
  //   以该树为中心 140px 内敌人减速（移速 ×0.65）并每 0.5s 受 5 点伤害；树木不再读条变身。
  treeSpiritNearR: 90, treeSpiritAuraR: 140, treeSpiritSlow: 0.65, treeSpiritDmg: 5, treeSpiritTick: 0.5, treeSpiritDmgMul: 1.05,
  fuseGap: 0.65,                // V1.54：聚集满 5 只后进入「逐个融合」，每 0.65s 吸收一只
  throwRange: 200,              // 拔树 / 踢树索敌半径
  uprootWind: 0.55,             // 拔树前摇
  treeFly: 0.55, treeR: 70, treeRoot: 2.0, treeDot: 4,   // 投树：飞行 / 落点半径 / 禁锢 / 每秒伤害
  kickWind: 0.32, kickFly: 0.4, kickR: 56, kickDmg: 26, kickBack: 86,  // 踢树：更快前摇 / 伤害 / 击退
  throwCd: 2.4,                 // 投掷类动作冷却
  atkRange: 135, atkWind: 0.5, atkCd: 1.5, atkDmg: 24, atkArc: 1.15,   // 普通攻击「枝鞭横扫」：近身扇形（半径 135 / 半角约 66° / 前摇 0.5s）
  seedCd: 5.0, seedCdP2: 3.0, seedWind: 0.55, seedGrow: 2.0, seedCount: 3,
  seedHpMul: 0.45, seedDmgMul: 0.6,     // 播撒出的怪：低血量 / 低伤害
  eatThreshold: 0.6, seekRange: 420, eatRange: 70, eatTime: 1.1, eatCd: 8.0,
  eatWorldTree: 0.12, eatWorldTreant: 0.08, eatSownTreant: 0.04, eatVine: 0.04,   // 吞噬回血（最大生命比例；世界树 / 树怪 / 灌木 与 自己种的 / 藤蔓 分开）
  eatInterrupt: 0.3, eatStun: 0.5,      // 进食被打断概率 / 原地眩晕
  seedAliveCap: 10,             // 同屏 BOSS 播种怪上限（限制强度 / 性能）
  p2SpeedMul: 1.6,              // 半血狂暴：移速倍率
  growEvery: 5.0, growWake: 10.0,       // V1.54：BOSS 战期间每 5s 长一棵树，长成 10s 后自动苏醒（原 7s）
  dyingThrowWind: 0.35, dyingDashWind: 0.5, dyingDashSpd: 760, dyingDashTime: 0.32, dyingDmg: 35,
  reviveFrac: 0.5,              // 玩家首次阵亡复活后的血量比例（仅一次，且没有获胜后的友谊效果）
  revertTime: 3.5,              // V1.54：树林祝福复活后，绿色树怪逐渐减速并在此时间内变回树木
  xpMul: 3,                     // V1.54：隐藏 BOSS 期间树怪 / 灌木（织网者）经验 ×3（仅限事件期间）
  // V1.55：树林庇护削弱 —— 血量上限倍率 ×2 → ×1.5；常驻回血 1% / 3s → 0.5% / 4s；树下 1% / 1s → 0.5% / 2s
  // V1.89：树灵加强 —— 血量 1000 → 1600、唤醒读条 5.0 → 3.5s；树林庇护回复 0.5% → 0.3%（每跳）
  blessHpMul: 1.5, blessTreeR: 130, blessPct: 0.003, blessRegenSec: 4, blessTreeRegenSec: 2,
  allyWakeTime: 3.5,          // V1.89：友方树灵唤醒时间（沿用靠近读条，比树怪 5.0s 更快）
  allyMax: 5, allyHp: 1600, allyDmg: 30, allySpeed: 75, allyAtkCd: 1.0, allyAtkR: 110,   // V1.54：友方树灵大幅加血 + 范围攻击（站在树旁唤醒，沿用树怪苏醒读条）
  // 失智的毁灭树人（汇聚被阻止后出现）：血量 / 伤害低、移速快、只会近战，死亡后才给 BOSS 奖励
  mindlessHpMul: 0.32, mindlessSpeedMul: 2.7, mindlessDmgMul: 0.6,
  // 藤蔓活化（BOSS 战期间）：触发范围更大、前摇更短
  vineActiveR: 150, vineActiveWind: 0.45,
};

// Boss 种类（每 10 波轮换）
// 血量基准只在「第 1 个 Boss」生效，之后由 bossHpScale() 按已击败首领数放大
// orbitR = 走位想维持的「与玩家的距离」（V1.25 起不再直线追击，见 moveBoss）
const BOSS_KINDS = {
  charge:   { name: '冲锋者', color: '#c0392b', hp: 2600, speed: 35, orbitR: 150 },
  barrage:  { name: '弹幕者', color: '#8e44ad', hp: 2400, speed: 28, orbitR: 300 },
  summoner: { name: '召唤者', color: '#16a085', hp: 2800, speed: 30, orbitR: 300 },
  splitter: { name: '分裂者', color: '#d35400', hp: 3000, speed: 40, orbitR: 110 },
  ruin:     { name: '毁灭树人', color: '#8d9491', hp: 4200, speed: 26, orbitR: 220 },
  // V1.78 场景 Boss：余烬替换冲锋者 / 冰原替换分裂者；数值各沿用被替换者的定位
  ember_colossus: { name: '熔核巨像', color: '#e2672b', hp: 2600, speed: 35, orbitR: 150 },
  frost_lord:     { name: '霜牙领主', color: '#4f9fd0', hp: 3000, speed: 40, orbitR: 110 },
};

// 首领竞技场：出场时以玩家当前位置为场心划一块圆形场地，**只禁止玩家走出**；
// 首领与小怪可以自由进出（否则首领冲刺出去后玩家就被困在打不到它的圈里）。首领阵亡即解除。
const BOSS_ARENA_R = 800;    // 场地半径（世界单位，直径 1600 ≈ 屏幕可见宽度的 2.67 倍；V1.51：600 → 800，给走位 / 绕背留空间）

const BOSS_ORDER = ['charge', 'barrage', 'summoner', 'splitter'];

// ==================== V1.78 场景 Boss（常驻全技能 + 50% 狂暴强化） ====================
// 场景 Boss 替换对应的原 Boss：余烬替换第 1 个「冲锋者」、冰原替换第 4 个「分裂者」。
// 全程同一套 6 个模块（被动 + 区域 + 弹幕 + 冲锋 + 召唤 + 爆裂）；狂暴后只改冷却 / 前摇 / 数量 / 移速，
// 技能组不删不换 —— 玩家学一次招式表就够。
// V1.79 修订：特殊场景里任意原 Boss 都替换为对应场景 Boss（不再只替换某一个轮换位）
const SCENE_BOSS_REPLACE = {
  ember: 'ember_colossus',
  frost: 'frost_lord',
};
const SCENE_BOSS_CFG = {
  ember_colossus: {
    passive: 'fire', passiveName: '熔核被动', passiveColor: '#ffb066',
    summonType: 'ember_wisp', summonName: '余烬鬼火',
    aoe:    { name: '地火喷发', first: 1.4, cd: 7.0, wind: 1.0, r: 72, n: 3, n2: 5, dmg: 16 },
    fan:    { name: '熔岩弹幕', first: 3.0, cd: 4.5, wind: 0.5, n: 5, n2: 7, spread: 0.17, speed: 225, dmg: 8, burnT: 3 },
    charge: { name: '熔核冲锋', first: 4.2, cd: 5.5, wind: 0.6, dmg: 55 },
    summon: { name: '召唤余烬小怪', first: 6.0, cd: 12, n: 2, n2: 4, cap: 4, cap2: 6 },
    burst:  { name: '熔核爆裂', start: 0.8, p2Start: 0.35, step: 0.20, step2: 0.15, waves: 3, waveGap: 0.6, r0: 130, rStep: 55, dmg: 14 },
    zone:   { kind: 'lava', r: 34, life: 2.5, life2: 3.5, tick: 0.5, dmg: 6, burnT: 2.5 },
  },
  frost_lord: {
    passive: 'ice', passiveName: '霜甲被动', passiveColor: '#a9e4ff',
    summonType: 'frost_wolf', summonName: '霜牙狼',
    aoe:    { name: '寒冰吐息', first: 1.6, cd: 8.0, wind: 1.2, range: 260, arcHalf: 0.61, dmg: 14, frost: 1, freezeChance: 0.15, zoneCount: 2 },
    fan:    { name: '冰晶弹幕', first: 3.0, cd: 4.5, wind: 0.5, n: 7, n2: 9, spread: 0.16, speed: 235, dmg: 7, frost: 1, freezeChance: 0.10 },
    charge: { name: '寒冰冲锋', first: 4.2, cd: 5.5, wind: 0.6, dmg: 55 },
    summon: { name: '召唤霜牙狼', first: 6.0, cd: 12, n: 2, n2: 4, cap: 4, cap2: 6 },
    burst:  { name: '寒潮爆裂', start: 0.8, p2Start: 0.35, step: 0.20, step2: 0.15, waves: 3, waveGap: 0.6, r0: 130, rStep: 55, dmg: 12, frost: 1, freezeThird: 1.2 },
    zone:   { kind: 'frost', r: 34, life: 2.5, life2: 3.5, tick: 0.5, frost: 1, frostTime: 2.0 },
  },
};

// ==================== V1.78 宝箱怪（Mimic） ====================
// 伪装成宝箱藏在场上：玩家靠近 60px 触发 → 0.35s 开盖睁眼并瞬间变大 → 快速近战撕咬。
// 定位精英怪（索敌按精英档），不占织网精英计数；咬中叠「咬伤」减速（每层 -8%，最多 4 层，不持续攻击会逐层掉）。
// V1.83：强化「快速撕咬 + 持续减速」定位 —— 前摇 0.30→0.22s、两次撕咬间隔 0.90→0.42s、两口间隔 0.15→0.12s、追击 ×1.2；咬伤每层 8%（4 层 -32%）。
// V1.85：改为「高攻速、低单口伤害、高血量」的撕咬怪 —— 前摇 0.16s、每轮 3 口（0.09s 间隔）、轮间隔 0.28s，约 0.62s 一轮；
//   单口基础伤害 15 → 10、血量 260 → 320；咬伤叠层 / 掉落规则不变。
const MIMIC_CFG = {
  triggerR: 60,          // 伪装宝箱的触发半径（大于宝箱开启半径 34，走过来必先触发）
  revealTime: 0.35,      // 触发后开盖变大的前摇
  revealR0: 18,          // 刚触发时的碰撞半径（演示：小箱子 → 瞬间长大）
  r: 28,                 // 成年后的碰撞半径
  wind: 0.16,            // 撕咬前摇（盖子大张，V1.85：0.22 → 0.16s）
  atkCd: 0.28,           // 上一轮咬完后到下一次起手的间隔（一轮结束才开始计时，V1.85：0.42 → 0.28s）
  chaseMul: 1.25,        // 追击时移速倍率（V1.85：1.2 → 1.25）
  rangeExtra: 14,        // 撕咬距离 = e.r + 玩家碰撞半径 + 这个余量
  chomps: 3,             // 一次攻击连续开合咬 3 口（V1.85：2 → 3）
  chompGap: 0.09,        // 两口之间间隔（V1.85：0.12 → 0.09s）
  slowPct: 0.08,         // 每层咬伤减速 8%
  stackMax: 4,           // 最多 4 层（-32%）
  stackDur: 3.0,         // 被咬后层数保持时间（持续被咬会刷新）
  stackDropGap: 1.0,     // 停止攻击后每 1 秒掉 1 层
  rewardCard: 1,         // 击杀必掉 1 张已选路线卡牌
};

// ==================== V1.79 短时天气（全局环境，无增益类 buff） ====================
// V1.83：像真实天气一样随机 —— 第 fromWave 波起每个合格波次独立掷一次（chancePerWave，盲咒 ×1.5），
//   结束后冷却 minGapWaves 波再继续掷；没有固定排期，可以隔很久才来，也可能来得很勤；
// 持续时长动态随机（8~240 秒：短 8~20s / 中 20~45s / 长 45~90s / 5% 超长 90~240s ≈ 连日跨好几波），进入 Boss 波时提前结束；无开始 / 结束播报。
// 同屏只会有 1 种天气；天气池 = 通用 4 种（雷暴 / 浓雾 / 酸雨 / 血月）+ 当前场景天气（森林灵风 / 余烬火星雨 / 冰原暴风雪）。
// 天气效果全部作用在「敌方 / 环境 / 双方」，不提供任何玩家增益；天气元素按「本源元素」驱动，带动态美术。
const WEATHER_DEFS = {
  thunder: { name: '雷暴', color: '#8fb8ff', desc: '每 2.2 秒在视野内加权落雷（r56，0.8s 蓝圈预警）：命中玩家造成 10 + 0.8×波数 雷伤并有 12% 概率麻痹 0.35 秒（1.5 秒内置冷却）；落雷未命中雷元素时（场上不足 4 只）诞生普通雷元素，命中普通雷元素使其进化为精英；麻痹会附带 6 秒「引雷」（更易招雷）。' },
  fog: { name: '浓雾', color: '#cfdbe6', desc: '每 4 秒在视野内凝出雾区（r120 / 8 秒）：雾区内双方射程 -20%、弹速 -20%、散布 +15%；每 12 秒凝出雾灵，在雾区里停留 1.4 秒（或被新雾区覆盖）时进化为雾影长老。' },
  acid: { name: '酸雨', color: '#a8dd4f', desc: '每 3 秒在视野内生成酸池（r50 / 5 秒）：池内玩家虚弱（造成伤害 -10%、治疗 -30%、护盾恢复 -40%，无持续掉血）；每 2.5 秒冒酸蚀幼体，在酸池里停留 1.4 秒（或被新酸池覆盖）时进化为酸蚀巨怪。' },
  blood: { name: '血月', color: '#ff6b7c', desc: '敌方移速 +15%、出怪量 -20%（间隔 ×1.25）、普通出怪 10% 概率为精英、新宝箱 30% 为宝箱怪；每 5 秒生成血池（r60 / 6 秒）并持续冒出 ~ 血仆，在血池里停留 1.4 秒（或被新血池覆盖）时进化为血卫；无玩家增益。' },
  ember_rain: { name: '火星雨', color: '#ff9d5c', desc: '每 1.8 秒在视野内落 3 个火星点（0.9s 预警，r55，火焰伤害 12 + 0.8×波数 并点燃 2 秒）；每 5 秒诞生余烬火灵，被火星点命中时进化为余烬领主（免疫火焰）。' },
  blizzard: { name: '暴风雪', color: '#bfe9ff', desc: '全场移速 -10%、射程 -10%、弹速 -15%；每 5 秒诞生霜灵，每 3.2 秒落冰晶（r52，冰伤 + 霜寒 + 8% 冻结），命中普通霜灵使其进化为霜灵长老（免疫冰霜）。' },
  spirit_wind: { name: '灵风', color: '#9be0c8', desc: '每 6 秒改变风向；所有子弹（敌我）受到约 110 px/s² 的侧向加速度；不生成天气元素。' },
};
const WEATHER_CFG = {
  // V1.86：像 MC 一样不可预测的天气 —— 第 8 波起每个合格波次独立掷 4%（盲咒 ×1.5 = 6%），无冷却波次；
  //   进行中的天气在每次进入新一波时也有 28% 概率散掉、6% 概率直接换成另一种；
  //   持续时长改为逐秒几何随机（每 1 秒 3.5% 概率结束，平均约 35 秒、最早 8 秒、最长 240 秒），没有固定档位。
  fromWave: 8, chancePerWave: 0.04, minGapWaves: 0,
  waveEndChance: 0.28, waveSwapChance: 0.06,
  minDur: 8, maxDur: 240, durStepSec: 1, durStepEnd: 0.035,
  // 旧字段（V1.83 的四档时长）保留不再使用，避免旧测试 / 旧读数引用报错
  shortMax: 20, midMax: 45, longMax: 90,
  maxMobs: 4, paralyzeTime: 0.35, paralyzeCd: 1.5, markTime: 6,
  thunder: {
    interval: 2.2, r: 56, warn: 0.8, dmgBase: 10, dmgPerWave: 0.8, para: 0.12,
    weights: { player: 30, playerMarked: 55, elem: 20, elite: 8, enemy: 10, random: 18 },
  },
  fog: {
    zoneEvery: 4, zoneR: 120, zoneLife: 8, mobEvery: 12,
    weights: { player: 30, elem: 20, elite: 8, enemy: 12, random: 18 },
  },
  acid: {
    zoneEvery: 3, zoneR: 50, zoneLife: 5, mobEvery: 2.5, weakDmg: 0.10, weakHeal: 0.30, weakShield: 0.40,
    weights: { player: 28, elem: 20, elite: 8, enemy: 12, random: 18 },
  },
  blood: {
    zoneEvery: 5, zoneR: 60, zoneLife: 6, mobEvery: 1.6, speedMul: 1.15, spawnMul: 1.25, mimicChance: 0.30, eliteChance: 0.10,
    weights: { player: 25, elem: 20, elite: 8, enemy: 12, random: 20 },
  },
  ember_rain: {
    interval: 1.8, count: 3, r: 55, warn: 0.9, dmgBase: 12, dmgPerWave: 0.8, burnT: 2, mobEvery: 5,
    weights: { player: 30, elem: 20, elite: 8, enemy: 10, random: 18 },
  },
  blizzard: {
    speedMul: 0.9, rangeMul: 0.9, bulletMul: 0.85, mobEvery: 5,
    strikeEvery: 3.2, strikeR: 52, strikeWarn: 0.8, strikeDmgBase: 8, strikeDmgPerWave: 0.5, frost: 1, freezeChance: 0.08,
    weights: { player: 30, elem: 20, elite: 8, enemy: 10, random: 18 },
  },
  spirit_wind: { switchEvery: 6, accel: 110, maxSpeed: 280 },
};
// 天气元素（普通 + 精英进化）：所有参数都归在 ENEMY_TYPES / WEATHER_MOB_CFG 里；
// 精英从普通「被本天气效果再次命中」进化而来（天气效果不伤害该元素，只触发进化）。
const WEATHER_MOB_CFG = {
  thunder_elem:       { weather: 'thunder', elite: false, meleeWind: 0.45, meleeRange: 80, paraChance: 0.08, atkCd: 1.1 },
  thunder_elem_elite: {
    weather: 'thunder', elite: true, meleeWind: 0.5, meleeRange: 90, paraChance: 0.14, atkCd: 1.0,
    dashDist: 240, dashMul: 1.8, dashTime: 1.6, dashCd: 5,
    castWind: 0.25, castR: 50, castWarn: 0.5, castPara: 0.10, castCd: 4,
  },
  fog_wisp:    { weather: 'fog', elite: false, meleeWind: 0.45, meleeRange: 58, atkCd: 1.1 },
  fog_elder:   { weather: 'fog', elite: true, meleeWind: 0.5, meleeRange: 66, atkCd: 1.0 },
  acid_grub:   { weather: 'acid', elite: false, meleeWind: 0.45, meleeRange: 58, atkCd: 1.1 },
  acid_behemoth: { weather: 'acid', elite: true, meleeWind: 0.5, meleeRange: 70, atkCd: 1.1 },
  blood_thrall: { weather: 'blood', elite: false, meleeWind: 0.38, meleeRange: 56, atkCd: 0.95 },
  blood_guard: { weather: 'blood', elite: true, meleeWind: 0.45, meleeRange: 66, atkCd: 0.95 },
  ember_sprite: { weather: 'ember_rain', elite: false, meleeWind: 0.45, meleeRange: 58, atkCd: 1.1 },
  ember_lord:  { weather: 'ember_rain', elite: true, meleeWind: 0.5, meleeRange: 68, atkCd: 1.0 },
  frost_wraith: { weather: 'blizzard', elite: false, meleeWind: 0.45, meleeRange: 58, atkCd: 1.1 },
  frost_elder: { weather: 'blizzard', elite: true, meleeWind: 0.5, meleeRange: 68, atkCd: 1.0 },
};
const WEATHER_EVOLVE = {
  thunder_elem: 'thunder_elem_elite', fog_wisp: 'fog_elder', acid_grub: 'acid_behemoth',
  blood_thrall: 'blood_guard', ember_sprite: 'ember_lord', frost_wraith: 'frost_elder',
};
// V1.82：浓雾 / 酸雨 / 血月的普通天气元素在同类区域里停留 1.4 秒即可进化（雷暴 / 火星雨 / 暴风雪仍是本天气落点命中进化）
const WEATHER_EVOLVE_SOAK = 1.4;
const WEATHER_ZONE_KIND = { fog: 0, acid: 1, blood: 2 };
// 天气元素「本源」美术配色：c1 高亮核心 / c2 主体显色 / c3 环绕粒子
const WEATHER_ART = {
  thunder_elem:       { shape: 'bolt',  c1: '#bfe9ff', c2: '#5ab6ff', c3: '#8e6cff', elite: false },
  thunder_elem_elite: { shape: 'bolt',  c1: '#e6f7ff', c2: '#4f7dff', c3: '#7a3cff', elite: true },
  fog_wisp:           { shape: 'mote',  c1: '#c9d8e6', c2: '#7e93a8', c3: '#f4f8ff', elite: false },
  fog_elder:          { shape: 'mote',  c1: '#a9b8d6', c2: '#4e5a7d', c3: '#d8c8ff', elite: true },
  acid_grub:          { shape: 'drop',  c1: '#b8e04a', c2: '#6fae2a', c3: '#e9ffb0', elite: false },
  acid_behemoth:      { shape: 'drop',  c1: '#8fbf2c', c2: '#4a7d1c', c3: '#d9a6ff', elite: true },
  blood_thrall:       { shape: 'drop',  c1: '#d63b4a', c2: '#7a1424', c3: '#ffd7dc', elite: false },
  blood_guard:        { shape: 'drop',  c1: '#a51f3c', c2: '#4a0c1c', c3: '#ffc0cf', elite: true },
  ember_sprite:       { shape: 'flame', c1: '#ff8a32', c2: '#ffc46b', c3: '#fff3c4', elite: false },
  ember_lord:         { shape: 'flame', c1: '#d94a1f', c2: '#ff9a3c', c3: '#fffbe0', elite: true },
  frost_wraith:       { shape: 'shard', c1: '#e8fbff', c2: '#8fd4ff', c3: '#3f8dc4', elite: false },
  frost_elder:        { shape: 'shard', c1: '#ffffff', c2: '#7fbcff', c3: '#2c5f9e', elite: true },
};

// V1.67 第二轮起（第 2 个 Boss 及以后）的首领词条：诞生时随机 1/2/3 个，在 Boss 血条下方展示
const BOSS_AFFIX_COUNT = [
  { n: 1, p: 0.55 },
  { n: 2, p: 0.32 },
  { n: 3, p: 0.13 },
];
// tier：1 = 第一档（通用基础词条）；2 = 专属词条。多词条时第 2 / 3 个优先从第一档抽（V1.68）
const BOSS_AFFIX_DEFS = {
  vamp:  { tier: 1, name: '吸血', color: '#ff7b93', desc: '首领对队伍造成伤害的 25% 回复自身生命' },
  guard: { tier: 1, name: '坚甲', color: '#a8c0d8', desc: '首领受到的伤害 -20%' },
  haste: { tier: 1, name: '迅捷', color: '#7fe0c4', desc: '首领移速 +25%，技能冷却 -20%' },
  regen: { tier: 1, name: '再生', color: '#a8e06a', desc: '首领每秒回复 0.2% 最大生命' },
  ex_charge:   { tier: 2, name: '余震',     color: '#ff9d5c', kind: 'charge',   desc: '专属：冲锋落点震波范围 +40%' },
  ex_barrage:  { tier: 2, name: '增殖弹幕', color: '#d09bff', kind: 'barrage',  desc: '专属：奥术裂弹绽开为 6 发（普通 4 发）' },
  ex_summoner: { tier: 2, name: '契约加固', color: '#6fe6b0', kind: 'summoner', desc: '专属：每只契约随从提供的免伤 8% → 12%' },
  ex_splitter: { tier: 2, name: '裂变',     color: '#ffb066', kind: 'splitter', desc: '专属：分裂上限 +1，分身血量 50% → 75%' },
};
const BOSS_AFFIX_VAMP = 0.25;
const BOSS_AFFIX_GUARD = 0.20;
const BOSS_AFFIX_HASTE_SPD = 1.25;
const BOSS_AFFIX_HASTE_CD = 0.8;
const BOSS_AFFIX_REGEN = 0.002;
const BOSS_AFFIX_XP_PER = 0.35;   // V1.75：首领每带 1 个词条，击杀经验 +35%（1/2/3 词条 → ×1.35 / ×1.7 / ×2.05）

// V1.67 冲锋者：狂暴三段冲刺命中附带可叠加易伤（每层 +10% 受伤，持续 3s）
const CHARGE_VULN = { pct: 0.10, dur: 3 };
// V1.67 弹幕者：特殊子弹「奥术裂弹」——飞行 0.75s（或撞到掩体）后绽开成小弹
// V1.75 弹幕者增强：不提单发伤害，靠「弹速 / 密度 / 裂弹瞄准玩家」制造走位压力
const BARRAGE_SHOT = {
  splitTime: 0.62, shardDmgMul: 0.5, shardSpread: 0.32, shardSpeedMul: 1.15, cap: 280,
  normalN: 4, exN: 6, splitAim: true,
};
// V1.76 弹幕者机制：缺口狙击 / 弹幕符印 / 二阶段咏唱打断
// V1.91 弹幕者增强：新增第五招「奥术回旋」（弧线裂弹）并整体上调弹幕密度 / 弹速 / 冷却节奏
const BARRAGE_MECH = {
  // 缺口狙击：弹幕墙后 0.45 秒朝缺口方向补一轮扇射（V1.91：5/7 → 6/8 发，弹速 230 → 240，伤害 9 → 10）
  gapDelay: 0.45, gapFan: 6, gapFanP2: 8, gapSpread: 0.17, gapSpeed: 240, gapDmg: 10,
  // 弹幕符印：被奥术裂弹命中叠层（最多 3 层 / 6 秒），缩小裂弹散布；满层在当前位置延迟引爆（可躲）
  // V1.91：符阵半径 72 → 80、引爆伤害 12 → 16
  sigilMax: 3, sigilDur: 6, sigilSpreadShrink: 0.12,
  sigilBurstDelay: 0.8, sigilBurstR: 80, sigilBurstDmg: 16,
  // 二阶段咏唱：读条 2.5 秒，期间打掉 10% 最大生命可打断（短虚弱），否则放双缺口全屏弹幕墙
  // V1.91：周期 12 → 10 秒、弹幕墙 22 → 24 格、弹速 210 → 220、伤害 11 → 12
  castWind: 2.5, castHpPct: 0.10, castCd: 10, castWeak: 2.0, castWallN: 24, castWallSpeed: 220, castWallDmg: 12,
  // V1.91 奥术回旋：两圈反向弧线裂弹（一圈顺时针、一圈逆时针，交错成网；每圈 8 / 10 发）
  curveN: 8, curveNP2: 10, curveSpeed: 190, curveDmg: 8, curveSpin: 1.15, curveCd: 3.0, curveCdP2: 2.4,
};
// V1.67 召唤者：契约随从为召唤者提供免伤（每只 8%，最多 5 只；专属词条 → 12%）
const SUMMONER_BOND = { dr: 0.08, drEx: 0.12, max: 5 };

// ---- 首个 Boss 的出场演出（V1.31）----
// 开局第一只 Boss 不再「凭空出现」，而是先在玩家脚底画一个预警圈读秒，然后从空中砸下并造成一次高额范围伤害。
// 只对**本局第一只** Boss 生效（bossDropDone 标记），后续 Boss 保持原来的即时入场。
const BOSS_DROP = {
  wind: 2.6,       // 预警读秒时长（秒）
  r: 190,          // 落地范围伤害半径
  dmg: 45,         // 落地基础伤害（固定值；只在本局第一只 Boss 时触发一次）
  from: 560,       // 从多高的「天上」砸下来（表现用）
};

// ---- 首领「灵活性」层（V1.25 新增）----
// 首领移速只有 28~40，而部队是 240 —— 直线追击毫无意义，首领实质是「站着放技能的炮台」。
// 所以这一层不加基础移速（数值不动），而是给它两件事：
//   ① 轨道走位：维持各自的中距离 + 横向绕圈（玩家不能再无脑绕背）；
//   ② 位移：冲锋者冲刺 / 分裂者突进（爆发式移动，比堆移速更可控、也更好读）。
// 旧版的「滑步闪避」已全部取消（V1.25.1）：首领横移一下会让技能前摇读不清、表现突兀。
// 弹幕者「后跃 180」与召唤者「闪现 340」（两种纯挪位置、无伤害的位移）也于 V1.25.1 注释停用，代码保留以便恢复。
// V1.26.2：径向修正改按偏差比例给（旧版是开关式，会停在死区边缘）。
// V1.26.3：不再周期性翻转绕行方向 —— 首领只有 28~40 移速（60 秒才走 168° 的弧），
//   每 6~11s 折返一次等于「走一小段就原路退回」，实测 60 秒净绕行只有 -26°，看着像走蛇形。
const BOSS_MOVE = {
  band: 45,          // 径向修正满速带宽：偏差达到这个量给满速，内部按比例缩放（不再是开关式的 0/±1）
  strafe: 0.9,       // 绕圈速度占基础移速的比例
  turnRate: 3.2,     // 朝向平滑角速度（rad/s），防止每帧抖动
};
// const BOSS_LEAP = { time: 0.3 };         // （V1.25.1 停用）通用位移时长（速度 = 距离 / 时长），仅弹幕者后跃用
const BOSS_SHOCK = { r: 150, dmg: 20 };     // 冲锋落点震波
const BOSS_SUMMON = { wind: 0.9, r: 150 };  // 召唤阵：预警时长 / 阵半径
const BOSS_BITE = { speed: 760, time: 0.26, dmg: 20 };   // 分裂者突进撕咬
// const BOSS_BLINK = { r: 340, cd: 6 };    // （V1.25.1 停用）召唤者贴身闪现

// ==================== 敌人出招预警（V1.35 第二阶段需求 3） ====================
// 验收标准：敌人技能在真正造成伤害之前，至少有 0.5 秒的可视前摇。
//   · 远程怪 / 猎手：开火前 0.55s 亮起蓄能光点并拉出瞄准线，之后才发射
//   · 首领八向弹幕：0.5s 蓄能环；首领冲锋本来就有 1.0s 蓄力指示带（连冲段夹到 0.5s）
//   · 精英近战：贴身后 0.5s 的挥击前摇（地面上画红色扇环）
// 普通小怪（grunt / fast）的贴身碰撞不算「技能」，保持即时结算 —— 否则前期手感会变得很钝。
const ENEMY_WARN_MIN = 0.5;
const ENEMY_WARN_SHOT = 0.55;

// 武器（局外携带，攻击间隔作为 CD）
// V1.31：武器也进入装备体系 —— `cost` / `desc` 供装备页展示，`affixCount` = 词条条数上限，
//        武器词条走**专属池** WEAPON_AFFIXES，伤害落在该武器自己的独立乘区 w.dmgMul。
const WEAPON_DEFS = {
  // V1.39：步枪弹伤/弹速下调约 5%；散弹回调 7×6 / 560；狙击枪伤害回调 34；机枪伤害再次下调至 7.5；弹速与射速仍为下调后的值
  // V1.47：步枪单发伤害回调为 16（DPS 16.0）；补强改由弱点概率 25% → 35% 承担
  // V1.49：机枪白板射速下调（间隔 0.4 → 0.45，DPS 18.75 → 16.67）
  // V1.86：按武器定位重设攻击范围 —— 步枪中距离均衡、散弹近距离、机枪中近距离、狙击枪远距离
  rifle:  { name: '步枪', cost: 0, desc: '单发直射 · 中距离均衡', affixCount: 3, dmg: 16, reload: 1.0, speed: 610, range: 420, color: '#ffe066', baseCount: 1 },
  shotgun:{ name: '散弹', cost: 600, desc: '扇形多发弹丸 · 近距离', affixCount: 3, dmg: 5.5, reload: 1.65, speed: 560, range: 280, color: '#9be060', baseCount: 6, spread: 0.28, offset: 5, falloff: { near: 110, far: 170, nearMul: 1.4, farMul: 0.35 } },   // 6 枚弹丸 · 弹道自枪口起就是发散扇形（V1.23 去掉 converge 收束，不再交叉）；V1.55：单颗伤害 7 → 6.5；V1.85：单颗伤害 6.5 → 5.5（削弱散弹）；V1.91：射击间隔 1.5 → 1.65s（略微削弱）
  laser:  { name: '机枪', cost: 900, desc: '高速连射 · 中近距离压制', affixCount: 3, dmg: 7.5, reload: 0.45, speed: 800, range: 360, color: '#ff4d8d', baseCount: 1 },
  sniper: { name: '狙击枪', cost: 1200, desc: '高额单发伤害 · 自带穿透 · 超远射程', affixCount: 3, dmg: 34, reload: 2.2, speed: 1090, range: 720, color: '#c8b3ff', baseCount: 1, pierce: 1, tracer: true },
  // V1.73：鲜血祭坛专属武器（仅能在祭坛用 20% 生命换取，不在商店 / 装备页出现）
  // V1.80：数值与机制全面加强（血月弩：双发穿透 + 月蚀追击；祭焰炮：爆裂 + 余烬回响）
  bloodbow: { name: '血月弩', cost: 0, desc: '祭坛专属 · 双发穿透弩矢 · 中远距离精准射击 · 月蚀追击（同一目标 1.2s 内连中两箭触发 40% 月牙追击）', affixCount: 3, dmg: 12, reload: 0.85, speed: 860, range: 520, color: '#ff7b9c', baseCount: 2, spread: 0.08, pierce: 2, altarOnly: true },
  pyre:     { name: '祭焰炮', cost: 0, desc: '祭坛专属 · 高伤爆裂弹 · 中距离范围炮击 · 余烬回响（爆炸留下余烬持续火伤 + 对已点燃目标爆炸 +25%）', affixCount: 3, dmg: 34, reload: 1.65, speed: 620, range: 440, color: '#ff9d4d', baseCount: 1, aoe: 76, burnDps: 6, burnTime: 2.0, tracer: true, altarOnly: true },
};
// V1.80 祭坛双武器被动 / 专属卡参数
const BLOODBOW_CFG = { eclipseWindow: 1.2, eclipsePct: 0.4, eclipseCd: 1.5, extraPct: 0.8, extraEclipseMul: 1.25 };
const PYRE_CFG = { burningBonus: 1.25, echoR: 44, echoLife: 1.5, echoTick: 0.5, echoDmgPct: 0.2, echoBurnT: 1, coreR: 50, coreLife: 2.5, coreEvery: 3, bigR: 1.5, bigDmg: 1.4, coreRadiusMul: 1.25 };

// 机枪「狂暴」（V1.38）：开火时 15% 概率进入 3s 狂暴，期间射速 +50%；狂暴期间不重复触发 / 不刷新
const LASER_BERZERK = { chance: 0.15, time: 3, rate: 1.5 };

// 武器专属被动（V1.45）：四张「专属卡」各自只加机制、不加面板数值，均一次性（不可升级）
// V1.46：狙击斩首线 25/15/10% → 20/10/5%（偏强回调）；V1.49：回调回 25/15/10%
// V1.47：步枪基础伤害回调 16，弱点概率 25% → 35%
const RIFLE_WEAKSPOT = { chance: 0.35, mul: 2 };                 // 步枪：弱点（命中概率 ×2，暴击样式）
// V1.48 散弹专属卡「贴脸连喷」：近距倍率 1.25 → 1.4，并附带距离衰减降低（远距倍率 0.35 → 0.55）
// V1.54：连喷改为 0.14s 后的「紧接着再喷一次」；V1.82：不再要求贴脸 —— 远距也能以更低概率触发（近 20% → 远 8% 线性过渡）
const SHOTGUN_BLAST = { near: 110, dmgMul: 1.4, chance: 0.2, farChance: 0.08, followUp: 0.14 };

const SHOTGUN_FALLOFF = { farMul: 0.55 };
const IRON_GUARD_CD = 1.0;   // V1.62：进化 · 铁壁霰弹「近距离击杀回血回盾」内置冷却（秒）
const PET_GUARD_CD = 1.0;    // V1.62：宠物「守护」天赋「击杀回盾」内置冷却（秒）
const LASER_OVERHEAT = { maxLayers: 6, perLayer: 0.025, decaySec: 3, fullPierce: 2 }; // 机枪：过热层（敌人身上）
const SNIPER_EXECUTE = { normal: 0.25, elite: 0.15, boss: 0.10 }; // 狙击：斩首线（普通 / 精英 / 首领）
// V1.63 美术：枪口火光的位置系数与颜色（纯表现，不参与判定）
const MUZZLE_FX = {
  rifle:   { len: 2.30, color: '#ffe066' },
  shotgun: { len: 2.15, color: '#ffd07a' },
  laser:   { len: 2.25, color: '#ff7ab8' },
  sniper:  { len: 2.45, color: '#d6c4ff' },
  bloodbow:{ len: 2.15, color: '#ff7b9c' },
  pyre:    { len: 2.35, color: '#ff9d4d' },
};
const MUZZLE_FLASH_TIME = 0.085;

// 元素类（局内获得，走「元素伤害」乘区，不吃召唤物加成）
const ELEMENT_DEFS = {
  fireball: {
    cls: 'ele', name: '火球', dmg: 21, cd: 1.2, speed: 340, aoe: 70, burnDps: 7, color: '#ff9d3b',
    init: { aoeMul: 1, ignite: false, burnTime: 1, killExplode: false, killDmg: 15, killRadius: 60 },
  },
  lightning: {
    cls: 'ele', name: '雷电', dmg: 18, color: '#9de0ff',
    init: { chainLv: 0 },
  },
  ice: {
    cls: 'ele', name: '冰刺', dmg: 18, cd: 1.6, targets: 1, range: 260, speed: 470, spikeR: 7, slowMul: 0.55, slowTime: 2.2, color: '#8fe3ff',
    init: { extraTargets: 0, slowMul: 1, slowTime: 1, freezeChance: 0, freezeTime: 1.2, rangeMul: 1 },
  },
};

// 镰刀阻挡子弹（V1.60 削弱）：基础 10%，两张卡 +10% / +15% → 最高 35%；
//   进化 · 死神镰刀不再 100% 必挡：在卡片值之上再 +25%（合计最高 60%），避免弹幕被全部吃掉。
const SCYTHE_BLOCK_BASE = 0.10;
const SCYTHE_BLOCK_CARD_ADD = [0.10, 0.15];
const SCYTHE_BLOCK_CARD_MAX = 0.35;
const SCYTHE_BLOCK_EVO_ADD = 0.25;
const SCYTHE_BLOCK_CAP = 0.60;

// 召唤物（局内获得，走「召唤物伤害」乘区）
const SUMMON_DEFS = {
  scythe: {
    cls: 'summon', name: '镰刀', dmg: 10, orbitSpeed: 3.5, orbitRadius: 70, size: 15, hitR: 20.4, hitCd: 0.16, color: '#e8e8e8', baseCount: 1,   // V1.54：初始体积 12 → 15；V1.56：环绕半径 52 → 70；V1.73：判定半径 30 → 20.4（= 刀身绘制半径 size×1.36，范围与模型一致）
    init: { orbitAngle: 0, sizeMul: 1, blockChance: SCYTHE_BLOCK_BASE, knockback: false, lifesteal: 0 },
  },
  sword: {
    cls: 'summon', name: '飞剑', dmg: 12, hitCd: 0.52, speed: 450, range: 330, color: '#dff3ff', baseCount: 1,
    orbitRadius: 48, orbitSpeed: 2.3,   // 无敌人时绕角色环绕的半径与角速度（V1.85：前期手感加强，hitCd 0.6→0.52 / speed 380→450 / range 300→330 / orbitSpeed 2.0→2.3；V1.91：基础伤害 10 → 12）
    exitTime: 0.2,                      // 贯穿敌人后惯性滑行的时长（滑出去一段再冲下一个目标）
    awayDist: 60,                       // 滑行后若还没拉开这个距离，就再补一点再折返
    softAvoid: 0.35,                    // 软避让：这段时间内被穿过的敌人，优先让给别的飞剑
    guardRadius: 80,                    // 护身剑阵：小队这个范围内出现敌人，待机的剑立刻回身斩击
    hitStop: 0.02,                      // 贯穿命中时的极短顿帧，强化打击感
    init: { pierce: 0, rangeMul: 1, speedMul: 1, orbitAng: 0, exit: 0, sizeMul: 1, giant: false },
  },
};
const POWER_DEFS = Object.assign({}, ELEMENT_DEFS, SUMMON_DEFS);

// 宠物（4 只，各带一种元素与专属技能线）
// elem 决定普攻附带的状态：fire 点燃 / lightning 麻痹（短暂定身）/ ice 减速
// 局外养成路线见 PET_TREES：普攻强化 + 3 个技能节点（等级前置），技能本体在局内攒满能量才释放。
// V1.28：宠物定位为「辅助」—— 普攻与技能基础值整体下调约 40%（见 docs/需求方案.md 4.4 的实测 DPS）。
// V1.86：按宠物定位重设攻击范围 —— 龙蛋中距离（喷火 240）、火焰精灵远距离（火球 380）、雷电虫最远（雷电 420）、冰冻精灵近距离控场（320）
// V1.91：宠物基础数值略微加强（普攻伤害 5/4/4/4 → 6/5/5/5，约 +20%~25%）
const PET_DEFS = {
  dragon:  { name: '龙蛋',     elem: 'fire',      dmg: 6, range: 340, shootInterval: 1.0,  bulletSpeed: 420, color: '#ff8a5c', burnDps: 4, burnTime: 1 },
  fairy:   { name: '火焰精灵', elem: 'fire',      dmg: 5, range: 380, shootInterval: 0.6,  bulletSpeed: 460, color: '#ffb347', burnDps: 3, burnTime: 0.8 },
  thunder: { name: '雷电虫',   elem: 'lightning', dmg: 5, range: 420, shootInterval: 0.85, bulletSpeed: 520, color: '#9de0ff', chainMax: 2, chainFalloff: 0.6, stunChance: 0.25, stunTime: 0.45 },
  frost:   { name: '冰冻精灵', elem: 'ice',       dmg: 5, range: 320, shootInterval: 0.9,  bulletSpeed: 440, color: '#8fe3ff', slowMul: 0.6, slowTime: 1.6, freezeChance: 0.12, freezeTime: 0.9 },
};

// 宠物技能（每只 3 个，局外「天赋树加点解锁」）
// V1.28 起**不再按 CD 到点就放**：宠物普攻命中会积攒「能量」，能量攒满后按「大招 → 技能2 → 技能1」的
//   优先级释放第一个不在 CD 的技能（CD 保留，作为「同一技能别连着放」的下限）。
// req = 解锁所需宠物等级；dmg 只是基准值，实际伤害走「宠物乘区」，所以不会抢武器的主输出
// V1.91 宠物技能增强：大幅提升持续时间 / 范围；单体伤害技能提高基础伤害倍率（火球 13→18 / 连锁闪电 12→18·弹跳 4→5 / 雷暴 14→20）
const PET_SKILLS = {
  dragon: [
    { id: 'breath',  name: '喷火',   req: 3,  cd: 7,  dmg: 3, burnDps: 4,  range: 320, arc: 0.62, dur: 3.6, tick: 0.3, desc: '宠物朝敌人持续喷出扇形火焰（跟着宠物并平滑转向目标）：3.6 秒内每 0.3 秒对范围内敌人造成火焰伤害并点燃（射程 320）' },
    { id: 'cyclone', name: '火龙卷', req: 6,  cd: 13, dmg: 17, burnDps: 5,  range: 300, r: 180, dur: 3.6, pull: 110, desc: '在敌人脚下卷起火焰漩涡：把周围敌人吸向中心（聚怪），并造成一次燃烧伤害与持续点燃（半径 180、持续 3.6 秒）' },
    { id: 'awe',     name: '龙威',   req: 10, cd: 30, r: 340, dur: 8, tick: 2, vuln: 0.5, desc: '大招：周期性威慑周围敌人并标记它们，宠物与玩家对被标记的敌人造成 1.5 倍伤害（半径 340、持续 8 秒）' },
  ],
  fairy: [
    { id: 'fireball', name: '火球',   req: 3,  cd: 5,  dmg: 18, range: 440, burnDps: 4, aoe: 120, desc: '甩出一枚火球，落点 120 半径爆炸并点燃（伤害 18）' },
    { id: 'lava',     name: '熔岩',   req: 6,  cd: 10, dmg: 4,  range: 360, burnDps: 4, r: 125, dur: 8, tick: 0.5, desc: '在目标敌人脚下铺开熔岩，持续 8 秒：每 0.5 秒造成火焰伤害并点燃（半径 125）' },
    { id: 'meteor',   name: '豪火球', req: 10, cd: 30, dmg: 30, range: 400, burnDps: 6, r: 210, desc: '大招：从空中砸下大火球，落点半径 210 一次性火焰爆炸并点燃（伤害 30）' },
  ],
  thunder: [
    { id: 'chain', name: '连锁闪电', req: 3,  cd: 6,  dmg: 18, range: 460, jumps: 5, jumpFalloff: 0.75, stunChance: 0.4, stunTime: 0.6, desc: '向最近敌人放出一道连锁闪电（伤害 18），在最多 5 个敌人之间弹跳（每跳伤害 ×0.75），命中后 40% 概率麻痹 0.6s' },
    { id: 'field', name: '雷电场',   req: 6,  cd: 12, dmg: 4,  r: 210, dur: 5.5, tick: 0.5, slowMul: 0.5, slowTime: 0.8, stunChance: 0.25, stunTime: 0.4, desc: '自身周围张开电圈（跟着部队走），持续 5.5 秒：每 0.5 秒对半径 210 内敌人造成电击伤害并减速 50%，每次有 25% 概率麻痹 0.4s' },
    { id: 'storm', name: '雷暴',     req: 10, cd: 30, dmg: 20, r: 100, strikes: 10, span: 420, stunChance: 0.35, stunTime: 0.6, desc: '大招：在周围 420 范围内连续落下 10 道雷，每道半径 100、伤害 20，并有 35% 概率麻痹 0.6s' },
  ],
  frost: [
    { id: 'nova',   name: '霜冻新星', req: 3,  cd: 8,  dmg: 10, r: 240, freezeTime: 2.0, desc: '自身周围炸开寒潮：半径 240 冰霜伤害并冻结敌人 2s' },
    { id: 'chill',  name: '冰霜领域', req: 6,  cd: 12, dmg: 4,  range: 300, r: 200, dur: 6.5, tick: 0.5, slowMul: 0.45, slowTime: 1.0, freezeChance: 0.12, freezeTime: 1.0, desc: '在敌人脚下铺开寒冰地带（半径 200），持续 6.5 秒：每 0.5 秒造成冰霜伤害并减速 55%，每次有 12% 概率冻结 1s（≈每 1.5 秒 32%）' },
    { id: 'zero',   name: '绝对零度', req: 10, cd: 30, dmg: 18, r: 400, freezeTime: 3.0, vuln: 0.3, dur: 8, desc: '大招：半径 400 大范围冻结敌人 3s，并让它们 8 秒内受到的伤害提高 30%' },
  ],
};

// V1.66：喷火扇形转向目标的角速度上限（rad/s）—— 平滑追踪，不再每帧瞬间对齐
const PET_BREATH_TURN = 3.2;

// ==================== 宠物养成（局外） ====================
// V1.91：宠物后续养成数值大幅上调（技能节点每点：冷却 -8%→-12%、伤害 +15%→+25%、范围/持续 +10%→+18%、无范围/无持续补偿 +10%→+18%）
const PET_DEV_CFG = {
  lvMax: 20,
  starMax: 5,
  shardPerStar: 10,     // 升 1 星所需碎片
  expPerDmg: 0.1,       // 宠物造成 10 点伤害 = 1 点熟练度
  skillMax: 3,          // 每个技能节点最多投 3 点
  cdPerPoint: 0.12,     // 技能节点：每点冷却 -12%（V1.91：-8% → -12%）
  powerPerPoint: 0.25,  // 技能节点：每点效果（伤害）+25%（V1.91：+15% → +25%）
  rangePerPoint: 0.18,  // V1.73：带范围的技能——每点范围 / 半径 / 扇形距离 +18%（V1.91：+10% → +18%）
  nonRangePerPoint: 0.18, // V1.73：无范围技能补偿——每点额外伤害 +18%（V1.91：+10% → +18%）
  durationPerPoint: 0.18, // V1.85：带持续时间的技能——每点持续时间 +18%（含冻结 / 易伤时长；V1.91：+10% → +18%）
  nonDurationPerPoint: 0.18, // V1.85：无持续时间技能补偿——每点额外伤害 +18%（V1.91：+10% → +18%）
  chargeMax: 100,       // 技能能量上限：攒满才释放（V1.28 充能制）
  chargePerHit: 10,     // 宠物普攻每命中 1 个敌人积攒的能量（弹跳 / 贯穿的多目标会攒得更快）
};

// 宠物蛋（V1.28）：开蛋**不保证出宠物** —— 有概率直接孵出，否则给该宠物的**能量碎片**；
//   能量攒满 PET_ENERGY_NEED 后可手动「合成」该宠物；已拥有该宠物时开对应蛋只给能量（拿去升星）。
const EGG_DIRECT = { random: 0.25, fixed: 0.30 };            // 直接孵出宠物的概率
const EGG_ENERGY = { random: [20, 30], fixed: [50, 70] };    // 没孵出时的能量碎片区间
const PET_ENERGY = { dragon: '龙魂', fairy: '火元素', thunder: '雷元素', frost: '冰元素' };
const PET_ENERGY_NEED = 100;                                 // 能量满 100 可合成该宠物
const EGGS = {
  normal:  { name: '宠物蛋',     cost: 200, kind: 'random', desc: '随机挑一只还没合成的宠物，25% 直接孵出，否则给它的能量碎片。' },
  dragon:  { name: '龙蛋',       cost: 480, pet: 'dragon',  desc: '30% 直接孵出龙蛋，否则给龙魂。已拥有则只给龙魂。' },
  fairy:   { name: '火焰精灵蛋', cost: 560, pet: 'fairy',   desc: '30% 直接孵出火焰精灵，否则给火元素。已拥有则只给火元素。' },
  thunder: { name: '雷电虫蛋',   cost: 560, pet: 'thunder', desc: '30% 直接孵出雷电虫，否则给雷元素。已拥有则只给雷元素。' },
  frost:   { name: '冰冻精灵蛋', cost: 560, pet: 'frost',   desc: '30% 直接孵出冰冻精灵，否则给冰元素。已拥有则只给冰元素。' },
};

// 养成路线：普攻强化 + 3 个技能**专精**节点（每 2 级 1 点天赋，每节点最多 3 点）
// V1.29：技能本体改为**局内三选一**（见 buildUpgradePool 的 pet-skill 卡），
//         这里的技能节点只决定「选中那个技能后它有多强」——每点 冷却 -8% / 效果 +15%。
// V1.73：技能是否带「范围」（半径 / 爆炸 / 扇形距离 / 落雷散布）—— 有范围就吃每点 +10% 范围；没有则给伤害补偿
function petSkillHasArea(sk) {
  return !!(sk && (sk.r || sk.aoe || sk.span || sk.id === 'breath'));
}
// V1.85：技能是否带「持续时间」（持续场 / 扇形 / 冻结 / 易伤时长）—— 有则每点 +10% 持续，没有则给额外伤害补偿
function petSkillHasDuration(sk) {
  return !!(sk && (sk.dur || sk.freezeTime));
}
// 局内「强化 +40%」卡（skillMods.power）：伤害 / 范围 / 持续时间一起放大（V1.91：+25% → +40%）
function petSkillModProc(sk) {
  const mod = (pet && pet.skillMods && pet.skillMods[sk.id]) || {};
  return 1 + 0.40 * (mod.power || 0);
}
function petSkillAreaMul(sk, st) {
  return petSkillHasArea(sk) ? (1 + PET_DEV_CFG.rangePerPoint * ((st && st.lv) || 0)) * petSkillModProc(sk) : 1;
}
function petSkillDurationMul(sk, st) {
  return petSkillHasDuration(sk) ? (1 + PET_DEV_CFG.durationPerPoint * ((st && st.lv) || 0)) * petSkillModProc(sk) : 1;
}
// V1.85：专精描述按技能实际能力动态生成（范围 / 持续 / 对应补偿）；V1.91 数值直接读 PET_DEV_CFG
function petSkillNodeDetail(sk) {
  const pct = v => Math.round(v * 100);
  const bits = [`冷却 -${pct(PET_DEV_CFG.cdPerPoint)}%`, `伤害 +${pct(PET_DEV_CFG.powerPerPoint)}%`];
  bits.push(petSkillHasArea(sk) ? `范围 +${pct(PET_DEV_CFG.rangePerPoint)}%` : `无范围补偿：额外伤害 +${pct(PET_DEV_CFG.nonRangePerPoint)}%`);
  bits.push(petSkillHasDuration(sk) ? `持续 +${pct(PET_DEV_CFG.durationPerPoint)}%` : `无持续补偿：额外伤害 +${pct(PET_DEV_CFG.nonDurationPerPoint)}%`);
  return bits.join(' / ');
}
function petTree(id) {
  const atk = { id: 'atk', name: '基础强化', reqLv: 1, max: PET_DEV_CFG.skillMax, desc: '普攻伤害 +10% / 攻速 +8%（每点；V1.91：+6% / +5% → +10% / +8%）' };
  const nodes = (PET_SKILLS[id] || []).map(sk => ({
    id: sk.id, name: sk.name, reqLv: sk.req, max: PET_DEV_CFG.skillMax, skill: sk,
    desc: `专精：每点 ${petSkillNodeDetail(sk)}（局外选定并在局内解锁「${sk.name}」后生效）`,
  }));
  return [atk].concat(nodes);
}
const PET_TREES = { dragon: petTree('dragon'), fairy: petTree('fairy'), thunder: petTree('thunder'), frost: petTree('frost') };

// 升星词条池（3★ / 5★ 各解锁 1 个槽），带 elem 的只出给同元素宠物
const PET_AFFIXES = {
  ward:  { name: '守护', desc: '宠物击杀回复 1 点护盾（内置冷却 1 秒）', apply: b => { b.killShield += 1; } },
  rapid: { name: '迅捷', desc: '宠物攻速 +10%', apply: b => { b.rateMul *= 1.1; } },
  focus: { name: '聚焦', desc: '宠物伤害 +12%', apply: b => { b.dmgMul *= 1.12; } },
  chord: { name: '共鸣', desc: '宠物技能冷却 -10%', apply: b => { b.skillCdMul *= 0.9; } },
  blaze: { name: '烈焰之心', elem: 'fire', desc: '点燃伤害 +25%', apply: b => { b.burnMul *= 1.25; } },
  ember: { name: '余烬', elem: 'fire', desc: '点燃持续 +50%', apply: b => { b.burnTimeMul *= 1.5; } },
  volt:  { name: '电枢', elem: 'lightning', desc: '麻痹时长 +40%', apply: b => { b.stunMul *= 1.4; } },
  rime:  { name: '霜心', elem: 'ice', desc: '减速 / 冻结时长 +40%', apply: b => { b.slowTimeMul *= 1.4; b.freezeTimeMul *= 1.4; } },
};

// 护甲 / 饰品共用词条池（19 条）：带 `vals` 的是**三条数值档**（低 / 中 / 高），洗练时逐条 roll 档位；
// 带 `v` 的是**定值词条**（档位对它们没有意义）。
// 数值类词条（弹道 / 元素 / 召唤 / 兽伴 + 破甲）走**独立乘区**（`dmgMul` / `vulnGear`），
// 不与局内卡共用的加算区相加，所以 +8% 就是实打实的 +8%（不再被「强力子弹 +30%」稀释）。
const GEAR_AFFIXES = {
  hp:     { name: '健壮', vals: [0.05, 0.08, 0.12], desc: v => `生命上限 +${Math.round(v * 100)}%`, apply(b, v) { b.maxHp *= 1 + v; } },
  speed:  { name: '疾行', vals: [0.05, 0.08, 0.12], desc: v => `移速 +${Math.round(v * 100)}%`, apply(b, v) { b.moveSpeed *= 1 + v; } },
  regen:  { name: '再生', vals: [1, 2, 3], desc: v => `每秒回复 +${v}`, apply(b, v) { b.regen += v; } },
  pickup: { name: '磁吸', vals: [0.25, 0.4, 0.6], desc: v => `拾取范围 +${Math.round(v * 100)}%`, apply(b, v) { b.pickupRange *= 1 + v; } },
  shield: { name: '壁垒', vals: [10, 15, 22], desc: v => `护盾上限 +${v}`, apply(b, v) { b.shieldMax += v; } },
  immune: { name: '坚韧', vals: [0.1, 0.15, 0.22], desc: v => `受伤免疫 +${v}s`, apply(b, v) { b.invulnDuration += v; } },
  leech:  { name: '吸血', vals: [0.005, 0.01, 0.015], desc: v => `吸血 +${+(v * 100).toFixed(1)}%`, apply(b, v) { b.lifesteal += v; } },
  vuln:   { name: '破甲', vals: [0.05, 0.08, 0.12], desc: v => `敌人易伤 +${Math.round(v * 100)}%`, apply(b, v) { b.vulnGear += v; } },
  bullet: { name: '弹道', vals: [0.06, 0.08, 0.12], desc: v => `子弹伤害 +${Math.round(v * 100)}%`, apply(b, v) { b.dmgMul.bullet += v; } },
  ele:    { name: '元素', vals: [0.06, 0.08, 0.12], desc: v => `元素伤害 +${Math.round(v * 100)}%`, apply(b, v) { b.dmgMul.ele += v; } },
  summon: { name: '召唤', vals: [0.06, 0.08, 0.12], desc: v => `召唤物伤害 +${Math.round(v * 100)}%`, apply(b, v) { b.dmgMul.summon += v; } },
  pet:    { name: '兽伴', vals: [0.06, 0.08, 0.12], desc: v => `宠物伤害 +${Math.round(v * 100)}%`, apply(b, v) { b.dmgMul.pet += v; } },
  guard:  { name: '铁壁', vals: [0.95, 0.94, 0.92], desc: v => `受伤 ×${v}`, apply(b, v) { b.damageTaken *= v; } },
  xp:     { name: '学识', vals: [0.08, 0.12, 0.18], desc: v => `经验 +${Math.round(v * 100)}%`, apply(b, v) { b.xpMul *= 1 + v; } },
  coin:   { name: '财富', vals: [0.12, 0.2, 0.3], desc: v => `金币 +${Math.round(v * 100)}%`, apply(b, v) { b.coinMul *= 1 + v; } },
  luck:   { name: '灵巧', v: 1, desc: () => '开局重抽 +1', apply(b, v) { b.reroll += v; } },
  // ↓ 机制型词条（V1.30）：不吃数值稀释，靠机制本身生效
  pierce: { name: '破势', mech: true, v: 1, desc: () => '子弹穿透 +1', apply(b, v) { b.pierce += v; } },
  sunder: { name: '裂甲', mech: true, vals: [0.15, 0.25, 0.4], desc: v => `对带护盾的敌人伤害 +${Math.round(v * 100)}%`, apply(b, v) { b.sunder += v; } },
  thorns: { name: '荆棘', mech: true, vals: [0.5, 0.8, 1.2], desc: v => `受伤时对周围敌人造成该次伤害 ${Math.round(v * 100)}% 的伤害`, apply(b, v) { b.thorns += v; } },
};
// 武器专属词条池（V1.31 · 6 条；V1.34 收敛为 4 条）：只影响**出战的那把武器**。
// 与护甲 / 饰品池分开，是因为「射速 / 弹速 / 射程 / 弹丸数」对护甲毫无意义。
// V1.34 平衡：**去掉一切「直接加伤害」的词条**（`wpower` 武器伤害 +% / `wcount` 每轮弹丸 +1，
//   这两条都能直接抬 DPS，前期一 roll 到就没压力、容易滚雪球），并把剩下的数值整体压下来。
//   剩下的都是「手感 / 覆盖」类：射速 / 弹速 / 射程 / 穿透，不再凭空加伤害。
const WEAPON_AFFIXES = {
  wrate:  { name: '迅捷', vals: [0.03, 0.05, 0.08], desc: v => `武器射速 +${Math.round(v * 100)}%`, apply(b, v) { b.rate += v; } },
  wspeed: { name: '疾弹', vals: [0.06, 0.09, 0.14], desc: v => `弹速 +${Math.round(v * 100)}%`, apply(b, v) { b.speed += v; } },
  wrange: { name: '远射', vals: [0.05, 0.08, 0.12], desc: v => `射程 +${Math.round(v * 100)}%`, apply(b, v) { b.range += v; } },
  wpierce:{ name: '贯穿', mech: true, v: 1, desc: () => '子弹穿透 +1', apply(b, v) { b.pierce += v; } },
};
// 词条 id → 定义的总查找表（武器池与通用池 id 不重叠）
const ALL_AFFIXES = Object.assign({}, GEAR_AFFIXES, WEAPON_AFFIXES);

const GEAR_REROLL_COST = 200;             // 护甲 / 饰品洗练基础花费（金币）；每锁定 1 条词条 ×2
const WEAPON_REROLL_COST = 400;           // V1.34：武器词条影响面更大，洗练单独抬价（200 → 400）
const GEAR_MAX_AFFIX = 3;                 // 每件装备最多 3 条词条
const GEAR_UNLOCK2 = 5;                   // 累计洗练 5 次解锁第 2 条
const GEAR_UNLOCK3 = 15;                  // 累计洗练 15 次解锁第 3 条
const GEAR_TIER_W = [0.55, 0.32, 0.13];   // 档位权重：低档常见、高档稀有

// 护甲：主属性覆盖 受伤减免 / 血池上限 / 护盾 / 有盾时减伤
const ARMOR_DEFS = {
  none:    { name: '无',       cost: 0,    affixCount: 0, desc: '无额外效果' },
  cloth:   { name: '布衣',     cost: 350,  maxHpMul: 1.15, affixCount: 3, desc: '队伍血池上限 +15%' },
  leather: { name: '皮甲',     cost: 300,  damageTaken: 0.85, affixCount: 3, desc: '受伤 -15%' },
  iron:    { name: '铁甲',     cost: 750,  damageTaken: 0.78, shieldMax: 10, affixCount: 3, desc: '受伤 -22%，护盾上限 +10' },
  scale:   { name: '龙鳞甲',   cost: 1400, damageTaken: 0.72, maxHpMul: 1.10, affixCount: 3, desc: '受伤 -28%，队伍血池上限 +10%' },
  aegis:   { name: '守誓盾铠', cost: 1800, shieldMax: 30, shieldDamageTaken: 0.85, affixCount: 3, desc: '护盾上限 +30；有护盾时受伤 -15%（V1.89：-25% → -15%）' },
};
// 饰品：主属性 = 输出 / 功能 / 续航 / 资源（原「物品」池已并入，V1.31）
// `damageDealt` 是**四类伤害通吃**的独立乘区。
const TRINKET_DEFS = {
  none:    { name: '无',       cost: 0,    affixCount: 0, desc: '无额外效果' },
  // ---- 输出 / 功能 ----
  charm:   { name: '力量护符', cost: 450,  damageDealt: 1.15, affixCount: 3, desc: '造成伤害 +15%' },
  ring:    { name: '狂战戒指', cost: 1500, damageDealt: 1.3, damageTakenMul: 1.15, affixCount: 3, desc: '造成伤害 +30%，但受伤 +15%' },
  magnet:  { name: '磁石护符', cost: 600,  pickupMul: 1.6, affixCount: 3, desc: '拾取范围 +60%' },
  blood:   { name: '血珠',     cost: 900,  bloodOrb: 0.05, affixCount: 3, desc: '造成伤害时 5% 概率回复该次伤害的 5%' },
  vamp:    { name: '嗜血符',   cost: 1100, lifesteal: 0.025, affixCount: 3, desc: '造成伤害的 2.5% 回复队伍生命' },
  boots:   { name: '疾风之靴', cost: 850,  moveSpeedMul: 1.15, affixCount: 3, desc: '移速 +15%' },
  bramble: { name: '荆棘图腾', cost: 900,  thorns: 0.6, affixCount: 3, desc: '受伤时对周围敌人造成该次伤害 60% 的伤害' },
  // ---- 生存 / 续航 ----
  ward:    { name: '守护徽记', cost: 800,  shieldMax: 25, affixCount: 3, desc: '护盾上限 +25' },
  tonic:   { name: '生命药剂', cost: 1200, maxHpMul: 1.25, affixCount: 3, desc: '队伍血池上限 +25%' },
  orb:     { name: '回血宝珠', cost: 600,  regen: 2, affixCount: 3, desc: '每秒回复 2 点队伍生命' },
  kit:     { name: '急救包',   cost: 700,  invulnDuration: 0.3, affixCount: 3, desc: '受伤免疫 +0.3s（冷却 3s）' },
  // ---- 资源 ----
  coin:    { name: '幸运币',   cost: 900,  coinMul: 1.3, affixCount: 3, desc: '局内金币 +30%' },
  greed:   { name: '贪婪之眼', cost: 1000, coinMul: 1.25, pickupMul: 1.25, affixCount: 3, desc: '局内金币 +25%，拾取范围 +25%' },
  sage:    { name: '贤者之石', cost: 1000, xpMul: 1.2, affixCount: 3, desc: '获得经验 +20%' },
};
// 头盔（V1.75 新增）：主属性覆盖经验 / 护盾 / 减伤 / 点燃增伤 / 异常时长 / 资源
// 注：id 必须与其它槽位全局不重复（gearDef / gearSlotOf 按 id 反查槽位）
const HELMET_DEFS = {
  none:       { name: '无',       cost: 0,    affixCount: 0, desc: '无额外效果' },
  helmhood:   { name: '猎人兜帽', cost: 400,  xpMul: 1.15, pickupMul: 1.15, affixCount: 3, desc: '经验 +15%，拾取范围 +15%' },
  helmiron:   { name: '铁盔',     cost: 800,  damageTaken: 0.86, shieldMax: 12, affixCount: 3, desc: '受伤 -14%，护盾上限 +12' },
  helmember:  { name: '炎纹头冠', cost: 1200, burnMul: 1.3, affixCount: 3, desc: '点燃伤害 +30%' },
  helmfrost:  { name: '霜纹头冠', cost: 1200, statusDurMul: 1.2, damageTaken: 0.92, affixCount: 3, desc: '点燃 / 减速 / 冰冻持续时间 +20%，受伤 -8%' },
  helmcrown:  { name: '王者之冠', cost: 1600, xpMul: 1.2, coinMul: 1.15, shieldMax: 15, affixCount: 3, desc: '经验 +20%，金币 +15%，护盾上限 +15' },
};
// 战靴（V1.75 新增）：主属性覆盖移速 / 减伤 / 吸血 / 荆棘
const BOOTS_DEFS = {
  none:       { name: '无',       cost: 0,    affixCount: 0, desc: '无额外效果' },
  bootscout:  { name: '侦察靴',   cost: 400,  moveSpeedMul: 1.10, pickupMul: 1.15, affixCount: 3, desc: '移速 +10%，拾取范围 +15%' },
  bootiron:   { name: '铁靴',     cost: 750,  damageTaken: 0.90, shieldDamageTaken: 0.95, affixCount: 3, desc: '受伤 -10%，有护盾时受伤 -5%（V1.89：-10% → -5%）' },
  bootwind:   { name: '疾风战靴', cost: 1200, moveSpeedMul: 1.22, affixCount: 3, desc: '移速 +22%' },
  bootvamp:   { name: '血行战靴', cost: 1300, lifesteal: 0.02, moveSpeedMul: 1.10, affixCount: 3, desc: '吸血 +2%，移速 +10%' },
  bootthorn:  { name: '荆棘战靴', cost: 1100, thorns: 0.9, damageTaken: 0.95, affixCount: 3, desc: '受伤时对周围敌人造成该次伤害 90% 的伤害，受伤 -5%' },
};
const GEAR_DEFS = { weapon: WEAPON_DEFS, armor: ARMOR_DEFS, helmet: HELMET_DEFS, boots: BOOTS_DEFS, trinket1: TRINKET_DEFS, trinket2: TRINKET_DEFS };
const GEAR_SLOTS = ['weapon', 'armor', 'helmet', 'boots', 'trinket1', 'trinket2'];        // 全部装备槽（= meta.equipped 的 key）
const GEAR_BODY_SLOTS = ['armor', 'helmet', 'boots', 'trinket1', 'trinket2'];             // 走通用词条池的槽位（武器另算）
const GEAR_CAT = { weapon: 'weapons', armor: 'armor', helmet: 'helmet', boots: 'boots', trinket1: 'trinket', trinket2: 'trinket' };   // 槽位 → meta.unlocked 的分类名
const GEAR_SLOT_NAME = { weapon: '武器', armor: '护甲', helmet: '头盔', boots: '战靴', trinket1: '饰品 1', trinket2: '饰品 2' };

// 装备**主属性**的字段名 → 累加器写法。字段名与词条 apply() 共用同一套累加器，
// 所以「主属性」和「随机词条」可以无缝叠在同一份 buff 里（加一个新主属性只要在这里加一行）。
const MAIN_STAT_KEYS = {
  damageDealt:      (b, v) => { b.damageDealt *= v; },
  damageTaken:      (b, v) => { b.damageTaken *= v; },
  damageTakenMul:   (b, v) => { b.damageTaken *= v; },
  maxHpMul:         (b, v) => { b.maxHp *= v; },
  moveSpeedMul:     (b, v) => { b.moveSpeed *= v; },
  pickupMul:        (b, v) => { b.pickupRange *= v; },
  shieldMax:        (b, v) => { b.shieldMax += v; },
  shieldDamageTaken:(b, v) => { b.shieldDamageTaken *= v; },
  regen:            (b, v) => { b.regen += v; },
  invulnDuration:   (b, v) => { b.invulnDuration += v; },
  bloodOrb:         (b, v) => { b.bloodOrb += v; },
  lifesteal:        (b, v) => { b.lifesteal += v; },
  coinMul:          (b, v) => { b.coinMul *= v; },
  xpMul:            (b, v) => { b.xpMul *= v; },
  thorns:           (b, v) => { b.thorns += v; },
  burnMul:          (b, v) => { b.burnMul *= v; },        // V1.75：点燃伤害倍率（炎纹头冠）
  statusDurMul:     (b, v) => { b.statusDur *= v; },      // V1.75：点燃 / 减速 / 冰冻时长倍率（霜纹头冠）
};

const OVERLOAD_DMG = 25;                             // 过载：闪电击中燃烧敌人时的爆炸伤害
const OVERLOAD_RADIUS = 60;                          // 过载：爆炸半径
const SYNERGY_SWORD_CHANCE = 0.4;                    // 金雷竹剑 / 火焰刀：飞剑命中时的触发概率
const SYNERGY_LIGHTNING_PCT = 0.7;                   // 金雷竹剑：追加雷击 = 雷击伤害的 70%
const SYNERGY_SCYTHE_CHANCE = 0.4;                   // 紫电雷镰 / 烈焰镰：镰刀命中时的触发概率（V1.56）
const SYNERGY_SCYTHE_LIGHTNING_PCT = 0.7;            // 紫电雷镰：追加雷击 = 雷击伤害的 70%（V1.56）
// ===== V1.79b 武器 / 冰系协同卡参数 =====
const ARC_SHOT_CFG = { chance: 0.25, range: 150, pct: 0.4, critExtra: 1 };                 // 电弧连射（步枪 + 雷电）
const BURN_SHOTGUN_CFG = { splashR: 55, splashPct: 0.3, splashMax: 3, burstR: 90, burstCd: 0.6, burstStacks: 2 };   // 燃霰（散弹 + 火焰附魔）
const LASER_FROST_CFG = { add: 12, max: 100, decay: 10, freezeTime: 1.2 };               // 霜冻累积（机枪 + 霜冻附魔）
const PIERCE_FIRE_CFG = { lineLen: 140, lineW: 18, lineLife: 1.5, tick: 0.5, dmg: 6, burnT: 1, circleR: 70, circleLife: 3 };   // 贯穿火线（狙击 + 火焰附魔）
const FROST_SCYTHE_CFG = { spreadR: 120, spreadMax: 3, spreadMul: 0.75, spreadTime: 2.5, ringR: 80, ringPct: 0.6 };   // 霜华镰（镰刀 + 霜冻附魔）
const FROST_SWORD_CFG = { slowMul: 0.75, tick: 0.5, frostTime: 0.75, cageFreeze: 1.2 };   // 寒霜剑冢（飞剑 + 霜冻附魔）

const BOSS_BUFFS = [
  // V1.44：子弹系 Boss 奖励修正「净 DPS 为负」的问题（狂暴旧 1.66×0.5=0.83、力量权柄旧 1.5×0.8=1.20），
  //   元素亲和对子弹的惩罚 -50% → -20%（不再把子弹路线打到 30% 地板）
  { id: 'buff-rage', name: '狂暴', desc: '射速 +66%、子弹伤害 -20%（仅一次）', once: true, apply() { weapons.forEach(w => w.rateMul = (w.rateMul || 1) * 1.66); addDamageBonus('bullet', -0.2); } },
  { id: 'buff-might', name: '力量权柄', desc: '子弹伤害 +50%、元素伤害 -30%、射速 -10%（同类相加，与「元素亲和」二选一，仅一次）', once: true, exclusive: 'dmg-route', apply() { addDamageBonus('bullet', 0.5); addDamageBonus('ele', -0.3); weapons.forEach(w => w.rateMul = (w.rateMul || 1) * 0.9); } },
  { id: 'buff-ele-affinity', name: '元素亲和', desc: '子弹伤害 -20%、元素伤害 +35%、点燃/减速/冰冻的持续时间 +35%（同类相加，与「力量权柄」二选一，仅一次）', once: true, exclusive: 'dmg-route', apply() { addDamageBonus('bullet', -0.2); addDamageBonus('ele', 0.35); stats.statusDuration = (stats.statusDuration || 1) * 1.35; } },
  { id: 'buff-summon-power', name: '召唤之力', desc: '召唤物伤害 +50%、召唤物攻速 +50%（按各自机制生效，同类相加，仅一次）', once: true, apply() { addDamageBonus('summon', 0.5); summons.forEach(s => s.rateMul = (s.rateMul || 1) * 1.5); } },
  { id: 'buff-blink', name: '遁术', desc: '移动速度 +50%、闪避率 +30%（闪避上限仍为 60%，仅一次）', once: true, apply() { stats.moveSpeed *= 1.5; stats.dodge = Math.min(0.6, (stats.dodge || 0) + 0.3); } },
  // ===== 协同技（V1.35）：只在首领奖励池出现，**第一波首领不出**（见 openBossReward 的 bossKills 判断），
  //   且每张都有自己的前置（`req`）。全部为一次性（once），拿过就不再出现。=====
  {
    id: 'syn-frostfire', name: '冰霜火', synergy: true, once: true,
    desc: '施加霜冻（减速）或冰冻时同时点燃目标（点燃伤害为原本的一半）（需「火焰附魔」+「霜冻附魔」）',
    req: () => cardLv('enchant-fire') > 0 && cardLv('enchant-frost') > 0,
    apply() { stats.frostfire = true; },
  },
  {
    id: 'syn-overload', name: '过载', synergy: true, once: true,
    desc: `闪电击中燃烧中的敌人时引发 ${OVERLOAD_DMG} 点范围爆炸（需「元素：雷电」+「火焰附魔」）`,
    req: () => hasSummon('lightning') && cardLv('enchant-fire') > 0,
    apply() { stats.overload = true; },
  },
  {
    id: 'syn-summon-domain', name: '召唤领域', synergy: true, once: true,
    desc: '召唤物伤害 & 攻速 +35%，子弹伤害 -35%（需已有召唤物）（仅一次）',
    req: () => hasSummon('scythe') || hasSummon('sword'),
    apply() { addDamageBonus('summon', 0.35); summons.forEach(s => s.rateMul = (s.rateMul || 1) * 1.35); addDamageBonus('bullet', -0.35); },
  },
  {
    id: 'syn-thunder-sword', name: '金雷竹剑', synergy: true, once: true, exclusive: 'sword-enchant',
    desc: `飞剑攻击敌人时 ${Math.round(SYNERGY_SWORD_CHANCE * 100)}% 概率追加一次雷击（伤害为雷击的 ${Math.round(SYNERGY_LIGHTNING_PCT * 100)}%），剑身附带闪电特效（需「召唤：飞剑」+「元素：雷电」，与「火焰刀」二选一）`,
    req: () => hasSummon('sword') && hasSummon('lightning'),
    apply() { stats.swordLightning = true; const s = getSummon('sword'); if (s) s.enchant = 'lightning'; },
  },
  {
    id: 'syn-fire-sword', name: '火焰刀', synergy: true, once: true, exclusive: 'sword-enchant',
    desc: `飞剑攻击敌人时 ${Math.round(SYNERGY_SWORD_CHANCE * 100)}% 概率点燃目标，剑身附带火焰特效（需「召唤：飞剑」+「火焰附魔」，与「金雷竹剑」二选一）`,
    req: () => hasSummon('sword') && cardLv('enchant-fire') > 0,
    apply() { stats.swordFire = true; const s = getSummon('sword'); if (s) s.enchant = 'fire'; },
  },
  {
    id: 'syn-thunder-scythe', name: '紫电雷镰', synergy: true, once: true, exclusive: 'scythe-enchant',
    desc: `镰刀攻击敌人时 ${Math.round(SYNERGY_SCYTHE_CHANCE * 100)}% 概率追加一次雷击（伤害为雷击的 ${Math.round(SYNERGY_SCYTHE_LIGHTNING_PCT * 100)}%，只打被镰刀命中的目标、不触发范围溅射），刀刃附带闪电特效（需「召唤：镰刀」+「元素：雷电」，与「烈焰镰」二选一）`,
    req: () => hasSummon('scythe') && hasSummon('lightning'),
    apply() { stats.scytheLightning = true; const s = getSummon('scythe'); if (s) s.enchant = 'lightning'; },
  },
  {
    id: 'syn-fire-scythe', name: '烈焰镰', synergy: true, once: true, exclusive: 'scythe-enchant',
    desc: `镰刀攻击敌人时 ${Math.round(SYNERGY_SCYTHE_CHANCE * 100)}% 概率点燃目标，刀刃附带火焰特效（需「召唤：镰刀」+「火焰附魔」，与「紫电雷镰」二选一）`,
    req: () => hasSummon('scythe') && cardLv('enchant-fire') > 0,
    apply() { stats.scytheFire = true; const s = getSummon('scythe'); if (s) s.enchant = 'fire'; },
  },
  {
    id: 'syn-all-in', name: '我摊牌了不装了', synergy: true, once: true,
    desc: '移速清零（原地不动）、免伤 +40%（受伤 ×0.6）、拾取范围 +200%、子弹伤害 +200%、元素伤害 +50%、每秒回复清零（需已有元素伤害来源与武器）（仅一次）',
    req: () => hasElementalSource() && weapons.length > 0,
    apply() { stats.moveSpeed = 0; stats.damageTaken *= 0.6; stats.pickupRange *= 3; addDamageBonus('bullet', 2.0); addDamageBonus('ele', 0.5); stats.regen = 0; },
  },
  {
    id: 'syn-atomic-guard', name: '原子守护', synergy: true, once: true,
    desc: '拥有护盾时受伤 -35%（V1.89：-50% → -35%），没有护盾时受伤 +100%；护盾破裂时触发大范围伤害，并附带一次性点燃与减速（需「护盾 +20」）',
    req: () => !shieldBlocked() && squad.shieldMax > 0,
    apply() { stats.atomicGuard = true; },
  },
  {
    id: 'syn-faster-faster', name: '快点快点再快点', synergy: true, once: true,
    desc: '镰刀体型 +50%、镰刀转速 +50%、移速 +20%（需「召唤：镰刀」）',
    req: () => hasSummon('scythe'),
    apply() { const s = getSummon('scythe'); if (s) { s.sizeMul = (s.sizeMul || 1) * 1.5; s.rateMul = (s.rateMul || 1) * 1.5; } stats.moveSpeed *= 1.2; },
  },
  // ===== V1.79b 六张武器 / 冰系协同卡（首领奖励，先决前置） =====
  {
    id: 'syn-arc-shot', name: '电弧连射', synergy: true, once: true,
    desc: `步枪命中时 ${Math.round(ARC_SHOT_CFG.chance * 100)}% 概率向 150px 内最近敌人放出电弧（${Math.round(ARC_SHOT_CFG.pct * 100)}% 伤害、不连锁）；弱点洞察暴击必定触发并额外 +1 目标（需「步枪」+「元素：雷电」，仅一次）`,
    req: () => hasWeaponType('rifle') && hasSummon('lightning'),
    apply() { stats.arcShot = true; },
  },
  {
    id: 'syn-burn-shotgun', name: '燃霰', synergy: true, once: true,
    desc: `散弹弹丸命中正在点燃的敌人时，向 ${BURN_SHOTGUN_CFG.splashR}px 内最多 ${BURN_SHOTGUN_CFG.splashMax} 名敌人溅射 ${Math.round(BURN_SHOTGUN_CFG.splashPct * 100)}% 伤害；在玩家 110px 内击杀点燃敌人会引爆 ${BURN_SHOTGUN_CFG.burstR}px 范围爆炸并挂 ${BURN_SHOTGUN_CFG.burstStacks} 层点燃（${BURN_SHOTGUN_CFG.burstCd}s 内置冷却）（需「散弹」+「火焰附魔」，仅一次）`,
    req: () => hasWeaponType('shotgun') && cardLv('enchant-fire') > 0,
    apply() { stats.burnShotgun = true; },
  },
  {
    id: 'syn-laser-frost', name: '霜冻累积', synergy: true, once: true,
    desc: `机枪每次命中叠 ${LASER_FROST_CFG.add} 点霜冻值（上限 ${LASER_FROST_CFG.max}，${LASER_FROST_CFG.decay} 秒未命中清空），满值冻结 ${LASER_FROST_CFG.freezeTime} 秒并清空；敌人血条下方显示冰蓝色累积条（需「机枪」+「霜冻附魔」，仅一次）`,
    req: () => hasWeaponType('laser') && cardLv('enchant-frost') > 0,
    apply() { stats.laserFrost = true; },
  },
  {
    id: 'syn-pierce-fire', name: '贯穿火线', synergy: true, once: true,
    desc: `狙击每次穿透 / 命中留下 ${PIERCE_FIRE_CFG.lineLife}s 火线（宽 ${PIERCE_FIRE_CFG.lineW}，每 ${PIERCE_FIRE_CFG.tick}s 造成 ${PIERCE_FIRE_CFG.dmg} 火伤并点燃 ${PIERCE_FIRE_CFG.burnT}s）；斩首处决留下 r${PIERCE_FIRE_CFG.circleR} 火圈 ${PIERCE_FIRE_CFG.circleLife}s（需「狙击枪」+「火焰附魔」，仅一次）`,
    req: () => hasWeaponType('sniper') && cardLv('enchant-fire') > 0,
    apply() { stats.pierceFire = true; },
  },
  {
    id: 'syn-frost-scythe', name: '霜华镰', synergy: true, once: true, exclusive: 'scythe-enchant',
    desc: `镰刀命中减速敌人时向 ${FROST_SCYTHE_CFG.spreadR}px 内最多 ${FROST_SCYTHE_CFG.spreadMax} 名敌人扩散减速（${FROST_SCYTHE_CFG.spreadMul}× 移速 ${FROST_SCYTHE_CFG.spreadTime}s）；命中冰冻敌人引爆小冰环（r${FROST_SCYTHE_CFG.ringR}，${Math.round(FROST_SCYTHE_CFG.ringPct * 100)}% 镰刀伤害），刀刃附带冰霜特效（需「召唤：镰刀」+「霜冻附魔」，与雷 / 火镰二选一）`,
    req: () => hasSummon('scythe') && cardLv('enchant-frost') > 0,
    apply() { stats.frostScythe = true; const s = getSummon('scythe'); if (s) s.enchant = 'frost'; },
  },
  {
    id: 'syn-frost-sword', name: '寒霜剑冢', synergy: true, once: true, exclusive: 'sword-enchant',
    desc: `剑冢 / 剑笼内敌人移速 ×${FROST_SWORD_CFG.slowMul} 并每 ${FROST_SWORD_CFG.tick}s 叠霜寒；剑笼结束时冻结笼内敌人 ${FROST_SWORD_CFG.cageFreeze}s，飞剑附带冰霜特效（需「召唤：飞剑」+「霜冻附魔」，与雷 / 火剑二选一）`,
    req: () => hasSummon('sword') && cardLv('enchant-frost') > 0,
    apply() { stats.frostSword = true; const s = getSummon('sword'); if (s) s.enchant = 'frost'; },
  },
  // ↓ 以下 5 张是**可重复补位卡**（数值高于普通升级卡），只在一次性奖励凑不满面板时补位
  { id: 'buff-hp', name: '生命上限 +50%', desc: '队伍血池上限提升，并立刻回复等量生命（可重复获得）', repeat: true, apply() { stats.maxHp *= 1.5; const before = squadMaxHp; refreshSquadPool(); squadHp += Math.max(0, squadMaxHp - before); } },
  { id: 'buff-vuln', name: '易伤 +30%', desc: '敌人受到的所有伤害 +30%（同类相加，可重复获得）', repeat: true, apply() { stats.vuln = (stats.vuln || 0) + 0.3; } },
  { id: 'buff-regen', name: '每秒回复 +5', desc: '队伍血池每秒额外回复 5 点（可重复获得）', repeat: true, apply() { stats.regen = (stats.regen || 0) + 5; } },
  { id: 'buff-move', name: '移速 +30%', desc: '部队移动更快（可重复获得）', repeat: true, apply() { stats.moveSpeed *= 1.3; } },
  { id: 'buff-pickup', name: '拾取范围 +100%', desc: '经验光球磁吸更远（可重复获得）', repeat: true, apply() { stats.pickupRange *= 2; } },
];

// 进化 · 死神镰刀（V1.56）：每次攻击 1% 概率直接秒杀敌人（精英同样秒杀）；Boss 改为受到生命上限 10% 的伤害
const EVO_SCYTHE_KILL_CHANCE = 0.01;
const EVO_SCYTHE_BOSS_HP = 0.10;
const SOUL_HARVEST_PCT = 0.001;       // V1.57 灵魂收割：镰刀每击杀 1 名敌人，镰刀伤害 +0.1%（累加进独立乘区）
// 进化 · 万剑归宗（V1.57）：剑冢消失（到期 / 被击碎）后化为飞剑继续攻击 10s（伤害减半、不触发技能效果、击杀不留新冢）
const TOMB_SWORD = { life: 10, dmgMul: 0.5, max: 6 };
// V1.58：万剑归宗环绕改到外环（100px），与镰刀 70px 的内环分层，避免双进化时刀刃叠在一起
const EVO_SWORD_ORBIT_RADIUS = 100;

// 进化（终极形态）：需要本路线强化达到一定次数 + 满足专属前置，之后以低权重随机出现
const EVOLUTIONS = [
  {
    id: 'evo-rifle', name: '进化 · 穿甲连射', desc: '步枪：穿透 +3、伤害 +50%',
    route: 'rifle', need: 3,
    req: () => { const w = getWeapon('rifle'); return !!w && (w.pierce || 0) >= 3; },
    apply() { const w = getWeapon('rifle'); w.pierce = (w.pierce || 0) + 3; w.dmgMul *= 1.5; },
  },
  {
    id: 'evo-shotgun', name: '进化 · 霰弹风暴', desc: '散弹：击杀分裂弹丸 2 → 4 枚、伤害 +30%',
    route: 'shotgun', need: 3,
    req: () => { const w = getWeapon('shotgun'); return !!w && (w.splitChance || 0) >= 0.3; },
    apply() { const w = getWeapon('shotgun'); w.splitCount = 4; w.dmgMul *= 1.3; },
  },
  {
    id: 'evo-shotgun-guard', name: '进化 · 铁壁霰弹', desc: '散弹：近距离（110px 内）击杀敌人时回复 3 点队伍生命与 1 点护盾（每 1 秒最多触发一次）',
    route: 'shotgun', need: 3,
    req: () => { const w = getWeapon('shotgun'); return !!w && (w.extraCount || 0) > 0 && (w.spreadMul || 1) < 1; },
    apply() { getWeapon('shotgun').closeGuard = true; },
  },
  {
    id: 'evo-laser', name: '进化 · 死亡射线', desc: '机枪：攻速 +40%、穿透 +2',
    route: 'laser', need: 3,
    req: () => !!getWeapon('laser') && appliedIds.has('laser-special'),
    apply() { const w = getWeapon('laser'); if (w) { w.rateMul = (w.rateMul || 1) * 1.4; w.pierce = (w.pierce || 0) + 2; } },
  },
  {
    id: 'evo-sniper', name: '进化 · 湮灭狙击', desc: '狙击枪：穿透 +3、伤害 +70%',
    route: 'sniper', need: 3,
    req: () => { const w = getWeapon('sniper'); return !!w && (w.pierce || 0) >= 3; },
    apply() { const w = getWeapon('sniper'); w.pierce = (w.pierce || 0) + 3; w.dmgMul *= 1.7; },
  },
  {
    id: 'evo-lightning', name: '进化 · 苍穹雷暴', desc: '雷电：额外闪电 +2、伤害 +30%',
    route: 'lightning', need: 3,
    req: () => { const s = getSummon('lightning'); return !!s && (s.chainLv || 0) >= 3; },
    apply() { const s = getSummon('lightning'); s.chainLv = Math.min(4, (s.chainLv || 0) + 2); summonMul('lightning', 1.3); },
  },
  {
    id: 'evo-scythe', name: '进化 · 死神镰刀', desc: `镰刀：数量 +2、伤害 +40%、吸血 30%、子弹碰到刀刃有 45%~60% 概率被斩落（在「阻挡子弹」等级上加 25%）；每次攻击 ${Math.round(EVO_SCYTHE_KILL_CHANCE * 100)}% 概率直接秒杀敌人（精英也会被秒杀；Boss 改为受到最大生命 ${Math.round(EVO_SCYTHE_BOSS_HP * 100)}% 的伤害）；灵魂收割：镰刀每击杀一名敌人，镰刀伤害 +${(SOUL_HARVEST_PCT * 100).toFixed(1)}%（可无限累加）`,
    route: 'scythe', need: 3, needNote: '需先拿「饮血」+「阻挡子弹」',
    req: () => { const s = getSummon('scythe'); return !!s && (s.lifesteal || 0) >= 0.10 && (s.blockChance || 0.10) > 0.10; },
    apply() { const s = getSummon('scythe'); s.extraCount += 2; summonMore('scythe', 1.4); s.lifesteal = 0.30; s.evolved = true; },
  },
  {
    id: 'evo-sword', name: '进化 · 万剑归宗', desc: `飞剑：数量 +2、连斩 +2、伤害 +40%；无敌人时改为外环剑阵环绕（外环 ${EVO_SWORD_ORBIT_RADIUS}px、转速与镰刀相同，剑尖沿轨道切向）；万剑：剑冢消失（到期 / 被击碎）后化为飞剑继续攻击 ${TOMB_SWORD.life}s（伤害 ×${TOMB_SWORD.dmgMul}，不触发剑印 / 剑气 / 协同等技能效果，击杀也不会产生剑冢，最多同时 ${TOMB_SWORD.max} 柄）`,
    route: 'sword', need: 3, needNote: '需先拿「剑冢」（剑印→剑气→剑冢）',
    // V1.72 修复：原先只要求「连斩 ≥1」——与核心机制「万剑（剑冢化剑）」脱节，
    //   且玩家走完剑印→剑气→剑冢整条链却常因没拿连斩而永远刷不到进化。
    //   现改为要求「剑冢」（完成飞剑质变链；路线强化 3 次也随之必然满足）。
    req: () => !!getSummon('sword') && cardLv('sword-tomb') > 0,
    apply() { const s = getSummon('sword'); s.extraCount += 2; s.pierce = (s.pierce || 0) + 2; summonMore('sword', 1.4); s.evolved = true; },
  },
];

// 主动技能（时缓由局内升级解锁）
const SKILL_DEFS = {
  slow: { name: '时缓', cd: 16, duration: 3, mul: 0.45 },
};

// 可破坏物 / 掩体 / 树木
const OBSTACLE_DEFS = {
  barrel: { r: 15, hp: 40, coin: 1, xp: 8, color: '#9c6a35', dark: '#7d5327' },
  crate: { r: 17, hp: 60, coin: 2, xp: 12, color: '#b3813f', dark: '#8f6832' },
  pillar: { r: 20, hp: Infinity, coin: 0, xp: 0, color: '#8d97a1', dark: '#6f7883' },
  tree: { r: FLORA_CFG.tree.r, hp: Infinity, coin: 0, xp: 0, color: '#4e7a3a', dark: '#2f4a22' },
};

// V1.55：障碍物宝箱 —— 木桶 / 箱子被摧毁时按概率爆出，走上去自动开启。
//   奖励三选一：少量金币 / 大量金币 / 1~3 张「已选路线」上的卡牌（随机流走 combat）。
const CHEST_CFG = {
  chance: 0.20,          // 木桶 / 箱子被摧毁时掉宝箱的概率（赏金猎人 +0.15）
  pickupR: 34,           // 走近多少像素自动开启
  coinSmall: [14, 24],   // 少量金币（V1.75：6~12 → 8~16；V1.87：8~16 → 14~24）
  coinLarge: [55, 95],   // 大量金币（V1.75：24~48 → 32~60；V1.87：32~60 → 55~95）
  kindWeights: [['small', 45], ['large', 25], ['cards', 30]],
  cardCounts: [[1, 75], [2, 20], [3, 5]],   // V1.87：降低 2 / 3 张卡牌概率（55/30/15 → 75/20/5）
};

// ==================== V1.69 局内随机事件：行脚商人 / 鲜血祭坛 ====================
// 每 4 波（避开 10 的倍数首领波）在玩家附近随机刷一个事件点：商人 / 祭坛交替出现。
// 走近自动打开面板，打开期间 setState('merchant') 冻结世界与刷怪；关闭后事件点消耗掉。
// 联机暂不生成（只做单人）。位置用本局种子派生的独立随机序列，不消耗 world / combat 流。
// V1.72：刷新范围大幅拉远（650~1500px，不再保证在视野内），出场时给方向 / 距离横幅 + 屏幕边缘箭头指引；
//   存在时间 28s → 60s，超时消失（10 秒内名牌下方闪烁倒计时）。
const SITE_EVENT = {
  every: 4, r: 44, minDist: 650, maxDist: 1500, ttl: 60,
  hireWaves: 2, hirePulse: 8, hireFirst: 5,
  // V1.69 调整：回血 / 护盾效果下调；售价（含骰子）随波次与击败 Boss 数上浮
  // V1.73：基础价整体下调（第 4 波首个商人就能买得起治疗 / 骰子），Boss / 波次系数保持
  healPct: 0.2, shieldAdd: 10, rerollAdd: 1,
  cardBase: 90, cardPerBoss: 90, cardPerWave5: 40,
  hireBase: 150, hirePerBoss: 140, hirePerWave5: 70,
  healCost: 40, shieldCost: 70,
  rerollBase: 60, rerollPerBoss: 60, rerollPerWave5: 30,
  // V1.86：商店新增「召唤契约 / 宠物秘药 / 生命上限」
  summonBase: 200, summonPerBoss: 140, summonPerWave5: 60,
  petBase: 140, petPerBoss: 100, petPerWave5: 50,
  vitalityBase: 70, vitalityPerWave5: 30, vitalityPct: 0.15,
  altarCut: 0.20,          // V1.72：30% → 20%
  supplyHeal: 0.12, supplyShield: 15, supplyXpBase: 10, supplyCoin: 12,   // V1.75：补给金币 6 → 12
};
// V1.69 鲜血祭坛：献出最大生命开启挑选，从「血契」里拿 1 张（高收益 + 副作用；每张本局只能拿一次）
// V1.71：新增「赏金猎人」；玻璃大炮 / 背水一战 惩罚下调；背水一战改为「本局仅触发一次」的保命技；每局最多订立 2 张血契
// V1.72：献祭改为 20% 当前上限；每次只亮 1 张血契（收下 / 放弃 / 重抽，重抽同样再扣 20% 当前上限，100 → 80 → 64）
const ALTAR_PACTS = [
  { id: 'lastStand', tag: '保命', name: '背水一战', side: '移速 -20%；触发时清空护盾并 3 秒不回盾；触发后 1.5 秒禁疗',
    desc: '受到致命伤害时触发（本局仅一次）：生命立刻锁定为 1，0.8 秒内免疫所有伤害，立刻击退周围所有敌人（Boss 受抗性影响击退距离较短），期间全局伤害 +40%；0.8 秒后生命停留在 1。' },
  { id: 'bloodrage', tag: '通用', name: '狂血', side: '受到伤害 +20%；治疗效果 -25%；拾取范围 -30%',
    desc: '全局伤害 +30%。' },
  { id: 'glasscannon', tag: '武器', name: '玻璃大炮', side: '最大生命上限 -15%；受到伤害 +8%；移速 -5%；护盾恢复 -25%',
    desc: '枪械（武器子弹）伤害 +60%。' },
  { id: 'grit', tag: '通用', name: '愈战愈勇', side: '易伤体质：受到伤害 +15%；无法获得护盾（护盾上限 -100%）；无法获得无敌时间；后续不再出现护盾 / 受伤无敌类卡牌',
    desc: '生命值越低，全局伤害越高：满血 ×1.0，生命每损失 1% 额外 +0.8%（空血 ×1.8）。' },
  { id: 'bounty', tag: '经济', name: '赏金猎人', side: '每累计获得 2000 金币，受到伤害 +1%（易伤）',
    desc: '金币获取 +20%；木桶 / 箱子掉宝箱概率 20% → 35%、掉落金币 ×2；与商人交易 -20% 价格；本局每累计获得 1000 金币，全局伤害 +1%。' },
  { id: 'bloodbond', tag: '吸血', name: '饮血体质', side: '最大生命上限 -25%；渴血 10 秒内未回到 70% 生命 → 虚弱 5 秒（禁疗 + 受到伤害 +15%）；渴血每 60 秒只能触发一次',
    desc: '攻击命中获得额外 +10% 吸血（与嗜血同类相加）；生命值低于 20% 时进入「渴血」10 秒：本血契吸血加成翻倍（+20%）；10 秒内生命回到 70% 以上则避免虚弱。' },
  // V1.86：新增「召唤物 / 宠物 / 反伤」三张血契，补齐随从路线（V1.91 效果下调：+40% → +30% / -15% → -10% / 60% → 45%）
  { id: 'beastmaster', tag: '召唤物', name: '兽王誓约', side: '武器伤害 -20%',
    desc: '召唤物（镰刀 / 飞剑 / 雷电）伤害 +30%。' },
  { id: 'pack', tag: '宠物', name: '兽群血契', side: '最大生命上限 -15%',
    desc: '宠物伤害 +30%；宠物技能冷却 -10%。' },
  { id: 'bramble', tag: '生存', name: '荆棘血契', side: '治疗效果 -25%；最大生命上限 -10%',
    desc: '受到伤害时，对周围 70px 内敌人反弹该次伤害的 45%。' },
];
// V1.71：每局最多订立 2 张血契（同一张只能拿一次）；标准 20 波本来只有第 8 / 16 波两座祭坛
const ALTAR_PACT_MAX = 2;
// shieldLock：触发后护盾恢复停滞秒数（同时清空当前护盾）；healLock：触发后禁疗总秒数（含锁血）
// V1.91 血契调整：全局伤害整体下调 —— 背水一战 1.6→1.4（+60%→+40%）、狂血 1.5→1.3（+50%→+30%）
// V1.91 续：增伤下调后副作用同步放宽 —— 不回盾 4→3s、禁疗 2→1.5s（移速 -30%→-20% 见 chooseAltarPact）
const LAST_STAND = { dur: 0.8, radius: 320, knock: 1000, bossKnock: 360, dmgMul: 1.4, shieldLock: 3, healLock: 1.5 };
// V1.73 血契「愈战愈勇」：移除满血 -20%（base 1.0 = 不变），生命每损失 1% 额外 +perMissing（1.2 → 空血 ×2.2）；
//   代价改为「易伤体质 +20% / 无法获得护盾 / 无法获得无敌时间 / 后续不再出护盾与无敌卡」
// V1.91：perMissing 1.2 → 0.8（空血 ×2.2 → ×1.8），与狂血叠乘从最高 3.3× 降到 2.34×；V1.91 续：易伤 0.2 → 0.15
const GRIT_PACT = { base: 1.0, perMissing: 0.8, vuln: 0.15 };
// V1.73 血契「饮血体质」：最大生命 -33%，额外吸血 +10%（V1.74 采用推荐数值：+8% → +10%）；血量 <20% 时「渴血」10 秒（本血契吸血翻倍），
//   10 秒内没回到 70% 生命（原 80%）则进入虚弱 6 秒（原 10 秒；禁疗 + 受到伤害 +20%）；每 60 秒最多触发一次
// V1.91 续：惩罚放宽 —— 最大生命 -33%→-25%（hpMul 0.67→0.75）、虚弱 6→5 秒、虚弱易伤 +20%→+15%
const BLOODBOND_PACT = { hpMul: 0.75, leech: 0.10, thirstMul: 2, thirstDur: 10, thirstHp: 0.20, goalHp: 0.70, weakDur: 5, weakVuln: 0.15, cd: 60 };
// 血契「赏金猎人」：金币增益 / 宝箱概率 / 障碍物金币 / 商人折扣 / 每累计金币的增伤与易伤（数值可调）
// V1.91：全局伤害从「每 500 金币 +1%」放缓到「每 1000 金币 +1%」；V1.91 续：易伤放缓到每 2000 金币 +1%
const BOUNTY_PACT = {
  coinMul: 1.2, chestAdd: 0.15, obstacleCoinMul: 2, merchantDiscount: 0.2,
  dmgPer: 1000, dmgStep: 0.01, vulnPer: 2000, vulnStep: 0.01,
};

// 商店 / 局外解锁配置（V1.21：价格统一 ×3，配合局内金币减半，拉长局外养成周期）
// V1.31：装备四槽位 —— 武器 / 护甲 / 饰品 ×2（「物品」槽取消，并入饰品池）
const SHOP = {
  weapons: WEAPON_DEFS,
  armor: ARMOR_DEFS,
  helmet: HELMET_DEFS,
  boots: BOOTS_DEFS,
  trinket: TRINKET_DEFS,
  // 宠物不走商店解锁（V1.27 起改为「买蛋孵化」，见 EGGS / 宠物养成页）
};

