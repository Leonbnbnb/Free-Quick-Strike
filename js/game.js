// ==================== 模块边界（V1.32） ====================
// 分层的硬性约定（不是风格建议，是**可验证的不变量**，见 tests/visual-smoke.js 的边界断言）：
//   · V1.91 起已把 [数据 DATA] 层的常量 / 数值表拆到 js/data.js、核心状态与存档拆到 js/core.js、
//     音效与打击反馈拆到 js/audio.js、开发者模式与调试面板拆到 js/dev.js、联机对战拆到 js/net.js、
//     排行榜 / 好友 / 聊天 / 合作房间拆到 js/social.js、装备与宠物养成拆到 js/gear.js · js/pet.js、
//     场景系统（地形 / 换场 / 事件 / 天气 / 场景 Boss）拆到 js/scenes.js、
//     隐藏 BOSS / 树林祝福拆到 js/hidden.js、行脚商人 / 鲜血祭坛拆到 js/site.js、主动技能 · 宠物技能拆到 js/skills.js、
//     角色外观 / 装备特写 / 预览台拆到 js/charart.js、单位 / 技能 / 召唤物 / 宠物绘制拆到 js/actors.js、首领 / 敌人模型 / 头像绘制拆到 js/enemyart.js
//     （顺序 data → core → audio → dev → net → social → gear → pet → scenes → hidden → site → skills → charart → actors → enemyart → game，普通 <script> 共享全局作用域）；
//     本文件保留 LOGIC / RENDER / UI 三层与少量尚未搬出的数据定义，后续按下面的清单继续搬。
//   · **渲染层只读世界**：draw* / render() 不修改实体（squad / soldiers / enemies / bullets / squadHp…），
//     也不消耗世界流与战斗流（表现自己的随机一律走 fxRng）—— 这样「回放同一局」不会因为画面设置不同而跑偏。
//   · **UI 层只发起动作**：面板渲染与事件绑定只改 DOM 与调用逻辑层的入口，不直接改世界数据。
//   · **逻辑层不碰 DOM**：唯一的例外是状态机 setState()，它天生要负责遮罩显隐（那部分见 UI 层）。
//
// ┌ [数据 DATA]  只定义「是什么」，不含行为
// │   · 常量与配置（W / WORLD / ZOOM / CFG / S）      · 敌人与首领定义（ENEMY_TYPES / BOSS_KINDS / 词缀 / 曲线）
// │   · 四条线的基础数值（WEAPON / ELEMENT / SUMMON / PET_DEFS）  · 宠物技能与养成（PET_SKILLS / PET_TREES / PET_DEV_CFG）
// │   · 进化表（EVOLUTIONS）                          · 装备与词条表（GEAR_* / WEAPON_AFFIXES / ARMOR / TRINKET）
// │   · 卡池权重常量（W_LOW / W_MED / W_NORM / BOSS_BUFFS）      · 存档结构（defaultMeta / normalizeMeta / META_MIGRATIONS）
// │   · 表现常量（配色 / 火焰层 / 粒子参数）          · 模式表（GAME_MODES）
// ├ [逻辑 LOGIC] 规则与状态推进，改数据但不画
// │   · 状态机（STATE_DEFS / setState / isLive）      · 随机流（mulberry32 / seedRun / rngWorld|Combat|Fx）
// │   · 对局生命周期（reset / startGame / pauseGame / resumeGame / gameOver / winRun / 快照与读档）
// │   · 战斗（update* / hitEnemy / killEnemy / updateWeapons / 各条线行为 / Boss AI / 自爆怪 / 首王演出）
// │   · 养成与存档（petDev / gearBuff / refineGear / hatchEgg / saveMeta / loadMetaFor / 排行榜提交）
// │   · 输入（键盘 / 摇杆 → 只改 target 与状态机，不直接画）
// ├ [渲染 RENDER] 只读世界，往 canvas 上画
// │   · render() 与所有 draw*（角色 / 敌人 / 子弹 / 特效 / HUD / 地形缓存 buildTerrain）
// │   · 表现层自己的数据（particles / petFx / blasts / damageNumbers / 屏幕抖动）由渲染层自行推进
// └ [UI VIEW] DOM 与交互
//     · 主菜单各页渲染（renderMenu / renderEquipPage / renderPetDev / renderCharOptions / renderDisplaySettings）
//     · 局内面板（升级卡 / 首领奖励 / 暂停 / 结算 / 孵化界面）与遮罩显隐
//     · 事件绑定（按钮 / 输入框 / 快捷键）与开发者面板（devInitHud / renderDevMode）


// 主题只控制界面与 HUD；世界绘制不读取这些颜色。
const UI_THEMES = {
  classic: { name: '原始精简', desc: '原版灰黑 · 明黄按钮', scene: '无尽模式', panel: '#232323ee', line: '#ffffff44', text: '#ffffff', muted: '#bbbbbb', accent: '#ffd54f' },
  forest: { name: '暮色森林', desc: '林间月色 · 青绿暖金', scene: '暮色森林', panel: '#0c242bdd', line: '#a5c9b733', text: '#e7efdb', muted: '#b6cfc0', accent: '#f2cc83' },
  neon: { name: '霓虹街机', desc: '电光网格 · 紫粉撞色', scene: '霓虹行动', panel: '#17142bee', line: '#8af4ef66', text: '#f6eaff', muted: '#c9bce1', accent: '#ff8ecb' },
  paper: { name: '暖纸手绘', desc: '浅色纸纹 · 棕墨朱红', scene: '冒险手记', panel: '#f6ecd9f2', line: '#84634877', text: '#40392f', muted: '#705f4e', accent: '#a43f32' },
  midnight: { name: '深海星夜', desc: '靛蓝星轨 · 银白冰蓝', scene: '星夜远征', panel: '#111e3bee', line: '#8faee955', text: '#e5eeff', muted: '#acbfdf', accent: '#b6d3ff' },
};

function activeTheme() { return UI_THEMES[meta.settings.theme] || UI_THEMES.forest; }
function applyTheme() {
  const id = Object.hasOwn(UI_THEMES, meta.settings.theme) ? meta.settings.theme : 'forest';
  document.documentElement.dataset.theme = id;
  const scene = document.querySelector('.mission-strip strong');
  if (scene) scene.textContent = UI_THEMES[id].scene;
}
function renderThemeOptions() {
  const box = document.getElementById('theme-options');
  if (!box) return;
  box.innerHTML = Object.entries(UI_THEMES).map(([id, theme]) =>
    `<button type="button" class="theme-choice" data-theme-choice="${id}" aria-pressed="${meta.settings.theme === id}"><span class="theme-sample theme-sample-${id}" aria-hidden="true"><i></i><b>✦</b></span><span class="theme-name">${theme.name}</span><span class="theme-desc">${theme.desc}</span><span class="theme-selected" aria-hidden="true">✓</span></button>`
  ).join('');
  document.getElementById('theme-status').textContent = '当前主题：' + activeTheme().name + ' · 已随账号保存';
}
function selectTheme(id) {
  // 从暂停、升级或结算中无法切换；已有对局快照不限制回到局外后修改。
  if (!currentUser || state !== 'menu' || document.getElementById('menu').classList.contains('hidden') || !Object.hasOwn(UI_THEMES, id)) return false;
  meta.settings.theme = id;
  applyTheme(); saveMeta(); renderThemeOptions();
  return true;
}
document.addEventListener('click', e => {
  const button = e.target.closest('[data-theme-choice]');
  if (button) selectTheme(button.dataset.themeChoice);
});


// 角色外观 / 装备特写 / 预览台 已搬到 js/charart.js

// 局内金币（V1.21：整体砍到约一半，配合局外价格 ×3；V1.71：再小幅下调 ~15%）
// —— 普通杂兵（grunt / fast / ranged / hunter）只有 42% 概率掉 1 枚（期望 0.42；V1.71：0.5 → 0.42），它们占了绝大多数击杀；
// —— 其余来源直接把基数下调：精英 5→3、Boss 50→25→22、树怪 6→3、木桶 3→1、箱子 5→2、特殊小怪 2~3 → 1。
// 大额来源保持「必掉」，避免击杀首领 / 精英时偶尔颗粒无收的观感。
function mobCoinChance() { return wave <= 5 ? EARLY_COIN_CHANCE : MOB_COIN_CHANCE; }
function coinDrop(type) {
  const base = (ENEMY_TYPES[type] || {}).coin || 0;
  if (!base) return 0;
  // V1.84 场景掉落倾向：余烬荒原击杀 / 障碍物金币 ×1.2
  const val = base * (sceneDropBias().coinMul || 1);
  // V1.87：精英 / Boss 必掉且追加「双倍爆金币」概率（精英 40% / Boss 60%）
  if (type === 'elite') return val * (rngCombat() < ELITE_DOUBLE_COIN_CHANCE ? 2 : 1);
  if (type === 'boss') return val * (rngCombat() < BOSS_DOUBLE_COIN_CHANCE ? 2 : 1);
  return (MOB_TYPES.has(type) && rngCombat() >= mobCoinChance()) ? 0 : val;
}
// V1.71 血契「赏金猎人」：局内金币相关辅助
function bountyPactOn() { return !!(squad && squad.altarPacts && squad.altarPacts.bounty); }
// V1.73 血契「饮血体质」：额外吸血 + 渴血期间本血契吸血翻倍
function bloodbondPactOn() { return !!(squad && squad.altarPacts && squad.altarPacts.bloodbond); }
function lifestealOf() {
  let ls = stats.lifesteal || 0;
  if (bloodbondPactOn() && (squad.thirstT || 0) > 0) ls += BLOODBOND_PACT.leech * (BLOODBOND_PACT.thirstMul - 1);
  return ls;
}
// V1.73 护盾获取倍率：愈战愈勇把 shieldMaxMul 设成 0（-100%），这里不能用 `|| 1` 把它当回 1
function shieldGainMul() { return stats.shieldMaxMul === undefined ? 1 : Math.max(0, stats.shieldMaxMul); }
function shieldBlocked() { return !!(squad && squad.altarPacts && squad.altarPacts.grit) || stats.shieldMaxMul === 0; }
function bountyDmgBonus() { return bountyPactOn() ? Math.floor(runCoinsEarned / BOUNTY_PACT.dmgPer) * BOUNTY_PACT.dmgStep : 0; }
function bountyVulnBonus() { return bountyPactOn() ? Math.floor(runCoinsEarned / BOUNTY_PACT.vulnPer) * BOUNTY_PACT.vulnStep : 0; }
// 入账金币统一走这里（同时累计 runCoinsEarned；赏金猎人期间金币获取 +20%）
function gainCoins(amount) {
  // V1.81 七咒之戒：每条诅咒让本局金币 / 经验收益 +12%
  const add = amount * (bountyPactOn() ? BOUNTY_PACT.coinMul : 1) * ringRewardMul();
  runCoins += add;
  runCoinsEarned += add;
  return add;
}
// V1.75：每清完一波额外发放波次奖励金币；V1.87：4 + 2×波次 → 6 + 3×波次（标准 20 波合计 500 → 750）
function waveClearCoin(w) { return 6 + Math.max(1, w | 0) * 3; }
function grantWaveClearCoins(w) {
  const add = Math.round(gainCoins(waveClearCoin(w) * (gearCoinMul || 1)));
  if (add > 0 && typeof spawnFloatText === 'function' && typeof squad !== 'undefined' && squad) {
    spawnFloatText(squad.x, squad.y - 44, `波次奖励 +${add} 金币`, '#ffd54f');
  }
  return add;
}

function eliteColorOf(e) {
  if (e.type !== 'elite') return (ENEMY_TYPES[e.type] || {}).color || '#b05fe0';
  if (e.eliteKind === 'net') return ELITE_NET.color;
  if (e.eliteKind === 'buffer') return ELITE_BUFFER.color;
  if (e.eliteKind && SCENE_ELITES[e.eliteKind]) return SCENE_ELITES[e.eliteKind].color;   // V1.84 场景专属精英
  return ENEMY_TYPES.elite.color;
}

// 随机抽取 n 个不重复词缀（n 由当前波次决定）
function rollAffixes() {
  const n = wave >= ELITE_AFFIX_TWO_WAVE ? 2 : 1;
  const pool = Object.keys(AFFIX_DEFS);
  const out = [];
  while (out.length < n && pool.length) {
    out.push(pool.splice(Math.floor(rngWorld() * pool.length), 1)[0]);
  }
  return out;
}

function sceneEliteKind() { return SCENE_ELITES[sceneId] ? sceneId : ''; }
function sceneEventDef() { return SCENE_EVENT_CFG[sceneId] || null; }
function sceneDropBias() { return SCENE_DROP_BIAS[sceneId] || SCENE_DROP_BIAS.forest; }
let bossArena = null;        // { x, y, r } —— 场心取首领出场时的玩家位置
function sceneBossCfg(kind) { return kind ? SCENE_BOSS_CFG[kind] : null; }
function sceneBossCdMul(e) { return (e.phase2 ? 0.75 : 1) * bossCdMul(e); }
function sceneBossWindMul(e) { return e.phase2 ? 0.8 : 1; }

let bossDrop = null;         // { x, y, t, maxT, pending } —— pending 是已构造好、等落地才入场的首领
let bossDropDone = false;    // 本局是否已经播过首王出场演出



function shotgunTwinChance(target) {
  const w = getWeapon('shotgun');
  const maxR = Math.max(SHOTGUN_BLAST.near + 1, playerWeaponRange(w || { rangeMul: 1 }, WEAPON_DEFS.shotgun));
  const d = target ? Math.hypot(target.x - squad.x, target.y - squad.y) : 0;
  if (d <= SHOTGUN_BLAST.near) return SHOTGUN_BLAST.chance;
  const k = Math.min(1, (d - SHOTGUN_BLAST.near) / (maxR - SHOTGUN_BLAST.near));
  return SHOTGUN_BLAST.chance + (SHOTGUN_BLAST.farChance - SHOTGUN_BLAST.chance) * k;
}
function scytheBlockChance(s) {
  if (!s) return 0;
  const card = Math.min(SCYTHE_BLOCK_CARD_MAX, Math.max(0, s.blockChance || 0));
  return Math.min(SCYTHE_BLOCK_CAP, card + (s.evolved ? SCYTHE_BLOCK_EVO_ADD : 0));
}


// 局外装备逻辑与装备页 UI 已搬到 js/gear.js；宠物养成逻辑 / 宠物页 / 孵化界面已搬到 js/pet.js


// Boss 击败后的强力 Buff（首领专属，池子里不会有普通升级卡）
// 「力量权柄 / 元素亲和」是一对**互斥的路线取舍卡**：一次性（once）且二选一（exclusive），
// 选了一张另一张本局不再出现。代价只走加算区，所以另一条线之后仍可继续投资把它补回来
// （参考 20 Minutes Till Dawn 的取舍型 Synergy）。
// V1.16：一次性奖励**全部去掉前置**（原本元素线要 `hasElementalSource`、闪电 / 召唤之力要
// 已解锁对应召唤物），改成任何时候都能被抽到与选择——选到对自己当前 Build 无用的卡由玩家自负。
// 奖励分两类：
//   ① 一次性奖励（`once`）：机制级质变卡，每张只能拿一次，靠 appliedIds 去重。
//      **不带前置**：任何一张任何时候都能被抽到、被选择（代价自负，见各卡 desc）；
//      只有「力量权柄 / 元素亲和」保留互斥（`exclusive`），二者选一张另一张本局不再出现。
//   ② 可重复补位卡（`repeat`）：通用数值成长卡。**平时不出现在面板上**，只有当一次性奖励
//      被拿空、候选凑不满面板张数时，才拿来补满（见 `openBossReward()`），避免出现空格子。
//      它们的数值刻意高于普通升级卡（普通卡：移速 +12% / 生命 +20% / 拾取 +30%），
//      作为后期的「无限成长出口」。
// ===== 协同技（V1.35）：全部只在首领奖励里出现，第一波首领不出 =====
// 这三个常量必须声明在 BOSS_BUFFS **之前** —— 卡面 desc 是模板字符串，数组定义时就求值了。
function hasWeaponType(t) { return weapons.some(w => w && w.type === t); }


// 某个互斥组是否已经有卡被选过（用于 Boss 奖励的去重与二选一）
function hasExclusivePicked(group) {
  return BOSS_BUFFS.some(b => b.exclusive === group && appliedIds.has(b.id));
}



const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ==================== 渐变缓存（V1.59 性能） ====================
// CanvasGradient 的坐标按「绘制时的当前变换矩阵」解释，因此在局部坐标里建一次渐变后，
// 可以在所有 translate / rotate / scale 到不同位置的绘制中复用。
// 此前敌人模型 / 燃烧 / 流血 / 刀剑等每帧、每个单位都新建渐变（160 敌 ≈ 每帧 160+ 次），
// 统一改成按「局部坐标 + 参数」缓存，外观不变、少掉大量对象分配与渐变解析。
const GRAD_CACHE = new WeakMap();
function cachedGradient(c, key, make) {
  let m = GRAD_CACHE.get(c);
  if (!m) { m = new Map(); GRAD_CACHE.set(c, m); }
  let g = m.get(key);
  if (!g) { g = make(c); m.set(key, g); }
  return g;
}





// ==================== 账号流程（注册 / 登录 / 进入游戏 / 登出） ====================
async function register(username, password) {
  username = (username || '').trim();
  if (!username || !password) { loginError('请输入用户名和密码'); return false; }
  const u = { username, password, meta: defaultMeta() };

  // 在线通道：服务端负责哈希并下发令牌
  if (usesHttpStore()) {
    let res;
    try {
      res = await registerAccount(u);
    } catch (e) {
      loginError(`注册失败：${(e && e.message) || e}`);
      return false;
    }
    if (res.conflict) { loginError('用户名已存在'); return false; }
    setToken(res.token || '');
    users.push({ username, password: '', meta: u.meta });
    enterGame(username, u.meta);
    return true;
  }

  // 本地通道（Electron / localStorage）：口令先哈希再落盘
  u.password = await hashPassword(password);
  users.push(u);
  saveUsers();
  enterGame(username, u.meta);
  return true;
}

async function login(username, password) {
  username = (username || '').trim();
  if (!username || !password) { loginError('请输入用户名和密码'); return false; }

  // 在线通道：密码比对在服务端完成，口令不出服务端
  if (usesHttpStore()) {
    let r;
    try {
      r = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', username, password }),
      });
    } catch (e) {
      loginError(`登录失败：${(e && e.message) || e}`);
      return false;
    }
    if (!r.ok) { loginError('用户名或密码错误'); return false; }
    const d = await r.json().catch(() => null);
    if (!d || !d.user) { loginError('登录失败：返回数据异常'); return false; }
    setToken(d.token || '');
    enterGame(d.user.username, d.user.meta);
    return true;
  }

  // 本地通道：自行比对；老存档里的明文口令在登录成功后升级为哈希
  const u = users.find(x => x.username === username);
  const verdict = u ? await checkPassword(password, u.password) : 'bad';
  if (verdict === 'bad') { loginError('用户名或密码错误'); return false; }
  if (verdict === 'legacy') { u.password = await hashPassword(password); saveUsers(); }
  setToken('');
  enterGame(u.username, u.meta);
  return true;
}

// 登录成功后的统一入口
function enterGame(username, rawMeta) {
  currentUser = username;
  localStorage.setItem('fury_current_user', username);
  // 在线通道：若本机镜像比云端新（上次同步失败），先问用户要不要用本机的
  meta = loadMetaFor(username, rawMeta);
  renderMenu();
  showMenu();
  renderCoop();    // 房间面板初始状态（不在房里 → 显示「生成房间码 / 加入房间」）
  // 带 ?room=<code> 的邀请链接：自动打开好友面板并把房间码填进输入框（整次会话只处理一次）
  if (!coopUrlHandled) { coopUrlHandled = true; coopHandleUrl(); }
  loadFriends();   // 主页好友入口要显示「未处理申请 + 收到的房间邀请」的红点
}

function logout() {
  currentUser = null;
  meta = defaultMeta();
  friendData.friends = []; friendData.incoming = []; friendData.outgoing = [];   // 换账号，别把上一个人的好友带过来
  coopRoom = null; coopInvites = [];   // 同理，房间与房间邀请也不能留给下一个账号
  setToken('');
  localStorage.removeItem('fury_current_user');
  showLogin();
}

function showLogin() {
  applyTheme();
  applyOrientation();
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('login').classList.remove('hidden');
  setLoginMode(false);
  document.getElementById('login-user').value = '';
  document.getElementById('login-pass').value = '';
}

function showMenu() {
  setState('menu', { clean: true });
  applyTheme();
  document.getElementById('login').classList.add('hidden');
  document.getElementById('intro').classList.add('hidden');
  applyOrientation();
  playIntro();
  showHome();
}

// ==================== 主页 / 子页面 ====================
function showHome() {
  closeBoard();
  closeFriends();
  document.querySelector('#menu .menu-panel').scrollTop = 0;
  document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.getElementById('tab-home').classList.add('active');
}

// ==================== 开场动画 ====================
let introPlayed = false;
let introTimer = null;

function playIntro() {
  const el = document.getElementById('intro');
  if (introPlayed) return;
  introPlayed = true;
  const inner = el.querySelector('.intro-inner');
  el.classList.remove('hidden');
  inner.classList.remove('play');
  void inner.offsetWidth; // 强制重排以重播动画
  inner.classList.add('play');
  clearTimeout(introTimer);
  introTimer = setTimeout(endIntro, 2600);
}

function endIntro() {
  clearTimeout(introTimer);
  introTimer = null;
  document.getElementById('intro').classList.add('hidden');
}

document.getElementById('intro').addEventListener('pointerdown', endIntro);

// ==================== 登录 / 注册切换 ====================
let registerMode = false;

function loginError(msg) {
  const el = document.getElementById('login-error');
  if (el) el.textContent = msg || '';
}

function setLoginMode(on) {
  registerMode = on;
  document.getElementById('login-pass2').classList.toggle('hidden', !on);
  document.getElementById('btn-login').classList.toggle('hidden', on);
  document.getElementById('btn-back').classList.toggle('hidden', !on);
  document.getElementById('btn-register').textContent = on ? '确认注册' : '注册';
  document.getElementById('login-pass2').value = '';
  loginError('');
}

// ==================== 属性派生 ====================
// V1.53：每次升级队伍基础最大生命 +10（按等级派生，读档自动恢复；外层仍乘 stats.maxHp 的百分比加成）
const LEVEL_HP_BONUS = 10;
function soldierMaxHp() { return (CFG.soldierMaxHp + Math.max(0, level - 1) * LEVEL_HP_BONUS) * stats.maxHp; }
// 移速：「守护」的「有盾加速」是条件倍率，放在最终值上乘（不写回 stats.moveSpeed，
// 这样破盾/回盾会实时切换，不需要反复增减）
function moveSpeed() {
  const g = squad.shield > 0 ? 1 + (stats.guardianMove || 0) : 1;
  return CFG.moveSpeed * stats.moveSpeed * g;
}
function pickupRange() { return CFG.pickupBase * stats.pickupRange * ringPickupMul(); }   // V1.81 盲咒：拾取 -50%

// ==================== 武器 / 召唤物工具 ====================
function makeWeapon(type) { return { type, dmgMul: 1, extraCount: 0, rateMul: 1, speedMul: 1, spreadMul: 1, cd: 0, pierce: WEAPON_DEFS[type].pierce || 0, berserk: false, berserkT: 0, weakspot: false, closeBlast: false, falloffSoft: false, overheat: false, execute: false, twinT: 0, twinPending: false, centerShot: 0, eclipseMul: 1, furnaceCore: false, shotN: 0 }; }
function addWeapon(type) { weapons.push(makeWeapon(type)); }
function getWeapon(type) { return weapons.find(w => w.type === type); }
function weaponMul(type, mul) { const w = getWeapon(type); if (w) w.dmgMul *= mul; }
function weaponRate(type, mul) { const w = getWeapon(type); if (w) w.rateMul = (w.rateMul || 1) * mul; }

function addSummon(type) {
  const def = POWER_DEFS[type];
  if (!def) return;
  summons.push(Object.assign({
    type, cls: def.cls, dmgMul: 1, dmgAdd: 0, dmgMore: 1, rateMul: 1, cd: 0, extraCount: 0,
  }, def.init || {}));
}
function hasSummon(type) { return summons.some(s => s.type === type); }
function getSummon(type) { return summons.find(s => s.type === type); }
// 是否拥有元素伤害来源（雷电 / 带点燃的宠物）
function hasElementalSource() {
  return hasSummon('lightning') || !!pet;
}
// 局内能力（元素类 / 召唤物）伤害：升级卡走「加算区」，进化走「独立乘区」，
// 最终折算成 dmgMul；元素类只吃元素伤害，召唤物只吃召唤物伤害。
// 独立乘区只做纯乘、不带下限（下限统一留在 stats.elementalDamage / summonDamage 的加算区那层），
// 否则数量卡叠到 0.9ⁿ 触底后惩罚会失效，进化乘区也会被一起截断。
function refreshSummonMul(s) {
  s.dmgMul = (1 + (s.dmgAdd || 0)) * (s.dmgMore || 1);
}
function powerBaseDamage(s) {
  return s.cls === 'ele' ? stats.elementalDamage : stats.summonDamage;
}
function summonMul(type, mul) {
  const s = getSummon(type);
  if (!s) return;
  s.dmgAdd = (s.dmgAdd || 0) + (mul - 1);
  refreshSummonMul(s);
}
function summonMore(type, mul) {
  const s = getSummon(type);
  if (!s) return;
  s.dmgMore = (s.dmgMore || 1) * mul;
  refreshSummonMul(s);
}
function summonRate(type, mul) { const s = getSummon(type); if (s) s.rateMul = (s.rateMul || 1) * mul; }

// ==================== 升级池（动态生成） ====================
function buildUpgradePool() {
  const pool = [];
  const W_LOW = 0.35, W_MED = 0.6, W_NORM = 1;

  // 生存 / 功能型选项
  pool.push({ id: 'speed', name: '移速 +12%', desc: '部队移动更快', weight: W_LOW, apply() { stats.moveSpeed *= 1.12; } });
  // V1.77：补 markPick('hp') —— 之前漏记，导致巨人线前置 cardLv('hp') > 0 永远不成立
  pool.push({ id: 'hp', name: '生命上限 +20%', desc: '小兵更抗打（血池上限同步提升）', weight: W_MED, apply() { markPick('hp'); stats.maxHp *= 1.2; const before = squadMaxHp; refreshSquadPool(); squadHp += Math.max(0, squadMaxHp - before); } });
  pool.push({ id: 'heal', name: '医疗包', desc: '全队回复 40% 生命', weight: W_LOW, apply() { healAll(CFG.healAmount); } });
  // V1.53：增援卡已移除（队伍规模固定）；弹速固定为武器数值（弹速卡已移除）
  pool.push({ id: 'pickup', name: '拾取范围 +30%', desc: '经验光球磁吸更远', weight: W_NORM, apply() { stats.pickupRange *= 1.3; } });
  // V1.61：护盾牌改为最多 4 次（原来无上限、可无限叠盾上限并当场回满 20 盾）
  // V1.73：血契「愈战愈勇」后不再出现护盾 / 受伤无敌相关卡牌
  if (!shieldBlocked() && poolGate(canPick('shield', SHIELD_CARD_MAX))) {
    pool.push({ id: 'shield', name: '护盾 +20', desc: `护盾抵挡伤害，破盾 5 秒后恢复（最多 ${SHIELD_CARD_MAX} 次）`, weight: W_NORM, apply() { markPick('shield'); const gain = 20 * shieldGainMul(); squad.shieldMax += gain; squad.shield += gain; learnTag('护盾：受伤先扣盾，破盾 5 秒后恢复'); } });
  }
  // ===== 守护线（V1.35）：守护 → 盾反 → 坚定守护，严格按顺序解锁 =====
  if (!shieldBlocked() && poolGate(squad.shieldMax > 0)) {
    const gLv = cardLv('guardian');
    if (poolGate(gLv < 3)) {
      pool.push({
        id: 'guardian', name: '守护',
        desc: `护盾上限 +${GUARDIAN_SHIELD[gLv]}（累计）、拥有护盾时移速 +${Math.round(GUARDIAN_MOVE[gLv] * 100)}%（累计）（共 3 次，需先选「护盾 +20」）`,
        weight: W_NORM,
        apply() {
          markPick('guardian');
          const lv = cardLv('guardian') - 1;
          const add = GUARDIAN_SHIELD[lv] - (stats.guardianShieldAdd || 0);   // 累计值 → 只补差值
          stats.guardianShieldAdd = GUARDIAN_SHIELD[lv];
          stats.guardianMove = GUARDIAN_MOVE[lv];
          const gain = add * shieldGainMul();                       // V1.70：护盾获取倍率同样作用于守护线；V1.73 愈战愈勇为 0
          squad.shieldMax += gain; squad.shield += gain;
        },
      });
    }
    if (gLv >= 1 && poolGate(cardLv('shield-thorns') < 3)) {
      const tLv = cardLv('shield-thorns');
      pool.push({
        id: 'shield-thorns', name: '盾反',
        desc: `护盾激活时，受到伤害反弹 ${Math.round(SHIELD_THORNS[tLv] * 100)}% + 护盾上限 ${Math.round(SHIELD_THORNS_SHIELD[tLv] * 100)}% 给周围敌人；若伤害超出护盾量，护盾炸开对四周造成 ${Math.round(SHIELD_BURST[tLv] * 100)}% + 护盾上限 ${Math.round(SHIELD_THORNS_SHIELD[tLv] * 100)}% 伤害并击退（共 3 次，需先选「守护」）`,
        weight: W_NORM,
        apply() {
          markPick('shield-thorns');
          const lv = cardLv('shield-thorns') - 1;
          stats.shieldThornsPct = SHIELD_THORNS[lv];
          stats.shieldBurstPct = SHIELD_BURST[lv];
          // V1.88：盾反的护盾值加成 = 追加「当前护盾上限 × 比例」的伤害（逐级 8% / 12% / 16%，可成长；不再提升护盾上限）
          stats.shieldThornsShieldPct = SHIELD_THORNS_SHIELD[lv];
        },
      });
    }
    if (cardLv('shield-thorns') >= 1 && poolGate(cardLv('guardian-steady') < 3)) {
      const sLv = cardLv('guardian-steady');
      pool.push({
        id: 'guardian-steady', name: '坚定守护',
        desc: `护盾恢复冷却 -${STEADY_CUT[sLv]}s（共 3 次，需先选「盾反」）`,
        weight: W_NORM,
        apply() { markPick('guardian-steady'); stats.shieldRegenCut = STEADY_CUT[cardLv('guardian-steady') - 1]; },
      });
    }
  }
  if (!shieldBlocked() && poolGate(stats.invulnDuration < 1.0)) {
    pool.push({ id: 'invuln', name: '受伤免疫 +0.5s', desc: '受击后 0.5 秒内免疫伤害（冷却 5s，仅扣血触发）', weight: W_NORM, apply() { stats.invulnDuration = Math.min(1.0, stats.invulnDuration + 0.5); } });
  }
  // ===== 巨人线（V1.35）：需先「增加部队生命」；小小巨人 / 大大巨人互斥（体型影响受伤碰撞体积）=====
  if (cardLv('hp') > 0 && poolGate(!appliedIds.has('giant-lite') && !appliedIds.has('giant-big'))) {
    pool.push({
      id: 'giant-lite', name: '小小巨人',
      desc: '体型 -50%（更难顶开怪）、移速 +20%、生命上限 -40%、每秒回复 +8（需先选「生命上限 +20%」，与「大大巨人」二选一）',
      weight: W_NORM,
      apply() {
        stats.bodyMul = bodyMul() * 0.5;
        stats.moveSpeed *= 1.2;
        stats.maxHp *= 0.6;
        refreshSquadPool();
        squadHp = Math.min(squadHp, squadMaxHp);
        stats.regen = (stats.regen || 0) + 8;   // V1.86：每秒回复 +5 → +8
      },
    });
    pool.push({
      id: 'giant-big', name: '大大巨人',
      desc: '体型 +50%（更容易顶开怪）、移速 -20%、生命上限 +50%（需先选「生命上限 +20%」，与「小小巨人」二选一）',
      weight: W_NORM,
      apply() {
        stats.bodyMul = bodyMul() * 1.5;
        stats.moveSpeed *= 0.8;
        stats.maxHp *= 1.5;                     // V1.86：生命上限 +30% → +50%
        const before = squadMaxHp;
        refreshSquadPool();
        squadHp += Math.max(0, squadMaxHp - before);
      },
    });
  }
  if (poolGate(choiceCount < 6)) {
    pool.push({ id: 'choices', name: '升级选项 +1', desc: '每次升级多 1 个选项（最多 6 个）', weight: 1.1, apply() { choiceCount = Math.min(6, choiceCount + 1); } });
  }

  // 特殊选项
  // V1.44：旧版带「射速 -20%」，净 DPS 只有 ×1.04（等于拿一张卡没变强）；现在子弹 +30% 不再扣射速，击退 +10% 保留
  pool.push({ id: 'power-bullet', name: '强力子弹', desc: '子弹伤害 +30%（同类相加），击退 +10%', weight: W_NORM, apply() { addDamageBonus('bullet', 0.3); stats.bulletKnockback = Math.min(1, stats.bulletKnockback + 0.1); } });
  // 元素法师（子弹→元素 转换卡）：走加算区，且每局最多 2 次；V1.44 子弹惩罚 -30% → -15%（避免压到 0.3 地板）
  if (poolGate(hasElementalSource()) && canPick('elemental-mage', 2)) {
    pool.push({ id: 'elemental-mage', name: '元素法师', desc: '子弹加成 -15%、元素加成 +20%（同类相加，最多 2 次）', weight: W_NORM, apply() { markPick('elemental-mage'); addDamageBonus('bullet', -0.15); addDamageBonus('ele', 0.2); } });
  }
  if (poolGate(stats.dodge < 0.6)) {
    pool.push({ id: 'dodge', name: '闪避 +20%', desc: '概率规避伤害（最多 60%）', weight: W_NORM, apply() { stats.dodge = Math.min(0.6, stats.dodge + 0.2); } });
  }
  // 嗜血：易伤与吸血都进各自的「同类加算区」（易伤只在最终伤害上乘一次）
  // V1.89：易伤 20% → 10%/层，并设上限 5 层（最多 +50% 易伤 / +5% 吸血）
  if (poolGate(canPick('bloodthirst', BLOODTHIRST_MAX))) {
    pool.push({
      id: 'bloodthirst', name: '嗜血',
      desc: `敌人受到的伤害 +${Math.round(BLOODTHIRST_VULN * 100)}%（易伤，同类相加，最多 ${BLOODTHIRST_MAX} 次）；造成伤害的 ${Math.round(BLOODTHIRST_LEECH * 100)}% 回复队伍生命`,
      weight: W_MED,
      apply() {
        markPick('bloodthirst');
        stats.vuln = (stats.vuln || 0) + BLOODTHIRST_VULN;
        stats.lifesteal = (stats.lifesteal || 0) + BLOODTHIRST_LEECH;
      },
    });
  }

  // 主动技能（时缓需解锁）
  if (poolGate(!skills.slow.owned)) {
    pool.push({ id: 'skill-slow', name: '主动技能：时缓', desc: '让所有敌人减速 3 秒（技能位 · 冷却 16s）', weight: 1.4, apply() { skills.slow.owned = true; skills.slow.cd = 0; } });
  }
  if (poolGate(skills.slow.owned)) {
    if (poolGate(skills.slow.duration < 6)) {
      pool.push({ id: 'slow-time', name: '时缓：时长 +1s', desc: '减速持续时间延长', weight: W_NORM, apply() { skills.slow.duration += 1; } });
    }
    if (poolGate(skills.slow.cdMax > 8)) {
      pool.push({ id: 'slow-cd', name: '时缓：冷却 -20%', desc: '技能转得更快', weight: W_NORM, apply() { skills.slow.cdMax = Math.max(8, Math.round(skills.slow.cdMax * 0.8)); } });
    }
  }

  // 携带武器：射速 / 弹丸 / 弹速（伤害成长走「强力子弹」，各卡均为无限次）
  // 调试（devForcePool）：把全部武器线都列出来，方便测未携带武器的卡
  const poolWtypes = devForcePool ? Object.keys(WEAPON_DEFS).filter(t => !WEAPON_DEFS[t].altarOnly) : weapons.map(w => w.type);
  poolWtypes.forEach(wtype => {
    const def = WEAPON_DEFS[wtype];
    pool.push({ id: `${wtype}-rate`, name: `${def.name}：射速 +12%`, desc: '攻击速度提升', weight: W_NORM, route: wtype, apply() { weaponRate(wtype, 1.12); } });
    // 弹丸 +1 组：多射出一组原弹丸（数量 = def.baseCount，如散弹 6 发），代价是子弹伤害 ×0.9（独立乘区，不与其它子弹加成互抵）
    if (canPick(`${wtype}-pellet`, 4)) {
      pool.push({ id: `${wtype}-pellet`, name: `${def.name}：弹丸 +${def.baseCount}`, desc: `每次攻击多射出一组弹丸（${def.baseCount} 发），子弹伤害 ×0.9（独立乘算，最多 4 次）`, weight: W_NORM, route: wtype, apply() { markPick(`${wtype}-pellet`); getWeapon(wtype).extraCount += def.baseCount; weaponMul(wtype, 0.9); } });
    }
    // V1.53：弹速不再作为局内卡牌（固定为武器基础数值，见 WEAPON_DEFS[].speed）
  });

  // 武器特殊选项
  const wtype = weapons[0] && weapons[0].type;
  const devW = t => poolGate(wtype === t);   // 调试：三条武器专属分支都列出来
  // 子弹穿透 +1（V1.22）：通用卡，替换掉原来只对步枪 / 狙击枪生效的「武器穿透 +1」。
  // 代价与「弹丸 +1 组」同一套算法——子弹伤害 ×0.9（独立乘区，不与其它子弹加成互抵），最多 4 次。
  if (canPick('bullet-pierce', 4)) {
    pool.push({
      id: 'bullet-pierce', name: '子弹穿透 +1',
      desc: '子弹可多穿透 1 名敌人，子弹伤害 ×0.9（独立乘算，最多 4 次）',
      weight: W_NORM, route: wtype,
      apply() { markPick('bullet-pierce'); weapons.forEach(w => { w.pierce = (w.pierce || 0) + 1; weaponMul(w.type, 0.9); }); },
    });
  }
  if (devW('rifle')) {
    if (!appliedIds.has('rifle-weakspot')) {
      pool.push({
        id: 'rifle-weakspot', name: '步枪：弱点洞察',
        desc: `命中敌人时 ${Math.round(RIFLE_WEAKSPOT.chance * 100)}% 概率触发弱点：该次伤害 ×${RIFLE_WEAKSPOT.mul}（金色加粗暴击「!」，仅一次）`,
        weight: 0.4, route: 'rifle', weaponCard: true,
        apply() { const w = getWeapon('rifle'); if (w) w.weakspot = true; },
      });
    }
  }
  if (devW('shotgun')) {
    const w = getWeapon('shotgun') || {};
    if (!appliedIds.has('shotgun-closeblast')) {
      pool.push({
        id: 'shotgun-closeblast', name: '散弹：贴脸连喷',
        desc: `命中 ${SHOTGUN_BLAST.near}px 内敌人的弹丸伤害 ×${SHOTGUN_BLAST.dmgMul}；正常开火时${Math.round(SHOTGUN_BLAST.chance * 100)}% 概率（远距也可触发，随距离降至 ${Math.round(SHOTGUN_BLAST.farChance * 100)}%）在 ${SHOTGUN_BLAST.followUp}s 后快速补喷一轮（连喷不再触发连喷）；距离衰减降低：${WEAPON_DEFS.shotgun.falloff.far}px 外 ×${WEAPON_DEFS.shotgun.falloff.farMul} → ×${SHOTGUN_FALLOFF.farMul}（仅一次）`,
        weight: 0.4, route: 'shotgun', weaponCard: true,
        apply() { const w = getWeapon('shotgun'); if (w) { w.closeBlast = true; w.falloffSoft = true; } },
      });
    }
    if (poolGate((w.splitChance || 0) < 0.3)) {
      pool.push({ id: 'shotgun-split', name: '散弹：击杀分裂 +10%', desc: '击杀敌人概率分裂 2 枚弹丸（最多 30%）', weight: W_NORM, route: 'shotgun', weaponCard: true, apply() { const w = getWeapon('shotgun'); if (!w) return; w.splitChance = Math.min(0.3, (w.splitChance || 0) + 0.1); } });
    }
    if (poolGate((w.spreadMul || 1) > 0.45)) {
      pool.push({ id: 'shotgun-focus', name: '散弹：散布 -15%', desc: '弹丸更集中，单体命中更高（最多收紧到 45%）', weight: W_NORM, route: 'shotgun', weaponCard: true, apply() { const w = getWeapon('shotgun'); if (!w) return; w.spreadMul = Math.max(0.45, (w.spreadMul || 1) * 0.85); } });
    }
  }
  if (devW('laser')) {
    // 狂暴（V1.38）：改为开火时概率进入短时狂暴，不再永久牺牲移速与伤害
    if (!appliedIds.has('laser-special')) {
      pool.push({ id: 'laser-special', name: '机枪：狂暴', desc: '开火时 15% 概率进入狂暴 3 秒：射速 +50%（狂暴期间不可再次触发，仅一次）', weight: 0.3, route: 'laser', weaponCard: true, apply() { const w = getWeapon('laser'); if (w) w.berserk = true; } });
    }
    // V1.45：过热膛线（敌人身上叠层，不要求停火）
    if (!appliedIds.has('laser-overheat')) {
      pool.push({
        id: 'laser-overheat', name: '机枪：过热膛线',
        desc: `机枪命中使敌人叠加「过热」（最多 ${LASER_OVERHEAT.maxLayers} 层，${LASER_OVERHEAT.decaySec} 秒未命中掉 1 层）：每层使其受到的伤害 +${(LASER_OVERHEAT.perLayer * 100).toFixed(1)}%；满层时对该目标的子弹穿透 +${LASER_OVERHEAT.fullPierce}（仅一次）`,
        weight: 0.4, route: 'laser', weaponCard: true,
        apply() { const w = getWeapon('laser'); if (w) w.overheat = true; },
      });
    }
  }
  if (devW('bloodbow') && !appliedIds.has('bloodbow-extra')) {
    pool.push({
      id: 'bloodbow-extra', name: '血月弩：血月连珠',
      desc: `每次攻击多射 1 支居中弩矢（${Math.round(BLOODBOW_CFG.extraPct * 100)}% 伤害）；「月蚀追击」伤害 +${Math.round((BLOODBOW_CFG.extraEclipseMul - 1) * 100)}%（仅一次）`,
      weight: 0.4, route: 'bloodbow', weaponCard: true,
      apply() { const w = getWeapon('bloodbow'); if (!w) return; w.centerShot = (w.centerShot || 0) + 1; w.eclipseMul = (w.eclipseMul || 1) * BLOODBOW_CFG.extraEclipseMul; },
    });
  }
  if (devW('pyre') && !appliedIds.has('pyre-furnace')) {
    pool.push({
      id: 'pyre-furnace', name: '祭焰炮：熔炉核心',
      desc: `爆炸半径 +${Math.round((PYRE_CFG.coreRadiusMul - 1) * 100)}%；余烬回响持续 ${PYRE_CFG.coreLife}s、半径 ${PYRE_CFG.coreR}；每第 ${PYRE_CFG.coreEvery} 发触发大爆炸（半径 ×${PYRE_CFG.bigR}、伤害 +${Math.round((PYRE_CFG.bigDmg - 1) * 100)}%）（仅一次）`,
      weight: 0.4, route: 'pyre', weaponCard: true,
      apply() { const w = getWeapon('pyre'); if (w) w.furnaceCore = true; },
    });
  }
  if (devW('sniper')) {
    pool.push({ id: 'sniper-range', name: '狙击枪：射程 +20%', desc: '可以在更远处开火', weight: W_NORM, route: 'sniper', weaponCard: true, apply() { const w = getWeapon('sniper'); if (!w) return; w.rangeMul = (w.rangeMul || 1) * 1.2; } });
    if (!appliedIds.has('sniper-charge')) {
      // V1.44：旧 +30% / -25% 净 DPS ×0.975（反而降输出）；改为 +45% / -15%（净 ×1.2325）
      pool.push({ id: 'sniper-charge', name: '狙击枪：蓄力弹', desc: '子弹伤害加成 +45%（同类相加），射速 -15%（仅一次）', weight: 0.5, route: 'sniper', weaponCard: true, apply() { addDamageBonus('bullet', 0.45); weaponRate('sniper', 0.85); } });
    }
    // V1.45：斩首（按怪档斩杀线处决）
    if (!appliedIds.has('sniper-execute')) {
      pool.push({
        id: 'sniper-execute', name: '狙击：斩首',
        desc: `狙击命中时若目标生命已低于斩杀线则直接处决：普通 ${Math.round(SNIPER_EXECUTE.normal * 100)}% / 精英 ${Math.round(SNIPER_EXECUTE.elite * 100)}% / 首领 ${Math.round(SNIPER_EXECUTE.boss * 100)}%（显示白色 9999，仅一次）`,
        weight: 0.4, route: 'sniper', weaponCard: true,
        apply() { const w = getWeapon('sniper'); if (w) w.execute = true; },
      });
    }
  }

  // ===== 元素类（走元素伤害，不吃召唤物加成） =====
  // 火球 / 冰刺已下架（定义与实现保留，后续交给宠物用），当前元素线只有雷电。
  // 雷电：子弹「开火」时按概率召唤闪电，无冷却；额外闪电走 chainLv（1~4 道，覆盖式）
  if (poolGate(!hasSummon('lightning'))) {
    pool.push({ id: 'unlock-lightning', name: '元素：雷电', desc: '子弹开火时 50% 概率召唤闪电攻击 1 名敌人（元素伤害）', weight: 1.2, route: 'lightning', apply() { addSummon('lightning'); } });
  }
  if (poolGate(hasSummon('lightning'))) {
    const lmLv = cardLv('lightning-mastery');
    // V1.53：雷电增伤卡改为「闪电专精 3 段选完之后」才出现（否则会和专精的累计增伤同池抢卡）
    if (poolGate(lmLv >= 3)) {
      pool.push({ id: 'lightning-dmg', name: '雷电伤害 +30%', desc: '雷电伤害提升（同类相加；需先选满「闪电专精」）', weight: W_NORM, route: 'lightning', apply() { summonMul('lightning', 1.3); } });
    }
    if (canPick('lightning-chain', 4)) {
      pool.push({ id: 'lightning-chain', name: '闪电：额外闪电 +1', desc: '额外召唤 1/2/3/4 道闪电，总伤害 -10%/-20%/-30%/-40%；满 4 层触发概率翻倍（100%）', weight: W_NORM, route: 'lightning', apply() { markPick('lightning-chain'); const s = getSummon('lightning'); s.chainLv = Math.min(4, (s.chainLv || 0) + 1); } });
    }
    // 闪电专精（V1.33）：三段纯数值成长 —— 第 1 段就把落雷从单体变成范围伤害
    if (poolGate(lmLv < 3)) {
      pool.push({
        id: 'lightning-mastery', name: '闪电专精',
        desc: `雷击附带 ${Math.round(LIGHTNING_SPLASH_PCT[lmLv] * 100)}% 范围伤害（半径 ${LIGHTNING_SPLASH_R[lmLv]}），闪电伤害 +${Math.round(LIGHTNING_MASTERY_DMG[lmLv] * 100)}%（共 3 次，数值为累计）`,
        weight: W_NORM,
        apply() {
          markPick('lightning-mastery');
          const lv = cardLv('lightning-mastery') - 1;
          stats.lightningMastery = LIGHTNING_MASTERY_DMG[lv];
          stats.lightningSplashR = LIGHTNING_SPLASH_R[lv];
          stats.lightningSplashPct = LIGHTNING_SPLASH_PCT[lv];
        },
      });
    }
  }

  // ===== 子弹附魔与状态（V1.10） =====
  // 附魔为「子弹命中时 roll 概率」，各 4 层、覆盖式递进；点燃 / 减速 / 冰冻受各自抗性限制
  const fireLv = cardLv('enchant-fire');
  if (poolGate(fireLv < 4)) {
    pool.push({ id: 'enchant-fire', name: '火焰附魔', desc: `子弹命中时 ${Math.round(ENCH_FIRE_CHANCE[fireLv] * 100)}% 概率点燃敌人 ${BURN_TIME}s（最多 4 次）`, weight: W_NORM, apply() { markPick('enchant-fire'); } });
  }
  const frostLv = cardLv('enchant-frost');
  if (poolGate(frostLv < 4)) {
    pool.push({ id: 'enchant-frost', name: '霜冻附魔', desc: `子弹命中时 ${Math.round(ENCH_FROST_CHANCE[frostLv] * 100)}% 概率减速敌人 ${FROST_TIME}s（最多 4 次）`, weight: W_NORM, apply() { markPick('enchant-frost'); } });
  }
  const burnLv = cardLv('burn-boost');
  if (poolGate(cardLv('enchant-fire') > 0) && poolGate(burnLv < 4)) {
    pool.push({ id: 'burn-boost', name: '严重灼伤', desc: `点燃伤害 +${Math.round(SEVERE_BURN[burnLv] * 100)}%（最多 4 次，需先选「火焰附魔」）`, weight: W_NORM, apply() { markPick('burn-boost'); stats.burnDamage = SEVERE_BURN[Math.max(0, cardLv('burn-boost') - 1)]; } });
  }
  if (poolGate(burnLv > 0) && poolGate(cardLv('blast') < 1)) {
    pool.push({ id: 'blast', name: '爆裂', desc: `被点燃的敌人死亡时小范围爆炸（伤害 = 其生命上限 ${Math.round(BLAST_HP * 100)}%），被波及的敌人再挂 2 层点燃（仅一次，需先选「严重灼伤」）`, weight: 0.8, apply() { markPick('blast'); } });
  }
  const biteLv = cardLv('frostbite');
  if (poolGate(cardLv('enchant-frost') > 0) && poolGate(biteLv < 4)) {
    pool.push({ id: 'frostbite', name: '冻伤', desc: `被减速的敌人 ${Math.round(FROSTBITE_CHANCE[biteLv] * 100)}% 概率被冰冻 ${FREEZE_TIME}s，并立即扣除当前生命的 ${Math.round(FROSTBITE_HP[biteLv] * 100)}%（精英 5% / Boss 1%；需先选「霜冻附魔」）`, weight: W_NORM, apply() { markPick('frostbite'); } });
  }
  if (poolGate(biteLv > 0) && poolGate(cardLv('winter') < 1)) {
    pool.push({ id: 'winter', name: '凛冬', desc: `被冰冻的敌人阵亡后造成小范围冰冻爆炸，伤害 = 其生命上限 ${Math.round(WINTER_HP * 100)}%（仅一次，需先选「冻伤」）`, weight: 0.8, apply() { markPick('winter'); } });
  }
  // 火焰专精（V1.33）：三段纯数值成长 —— 固定火焰伤害直接加在点燃的基础 dps 上，点燃时长同理。
  // V1.34：门槛只看**玩家自己的点燃来源**「火焰附魔」。**宠物元素伤害不算拥有前置**
  //（龙蛋的火伤不提供本体点燃基础值，拿在手里是空的），所以不再接受 `petElem() === 'fire'`。
  const fmLv = cardLv('fire-mastery');
  if (poolGate(cardLv('enchant-fire') > 0) && poolGate(fmLv < 3)) {
    pool.push({
      id: 'fire-mastery', name: '火焰专精',
      desc: `火焰伤害 +${FIRE_MASTERY_DMG[fmLv]}（固定值）、点燃时间 +${FIRE_MASTERY_TIME[fmLv]}s（共 3 次，数值为累计）`,
      weight: W_NORM,
      apply() {
        markPick('fire-mastery');
        const lv = cardLv('fire-mastery') - 1;
        stats.fireFlat = FIRE_MASTERY_DMG[lv];
        stats.fireBurnTime = FIRE_MASTERY_TIME[lv];
      },
    });
  }

  // ===== 召唤物（走召唤物伤害） =====
  // 镰刀：环绕自身旋转
  if (poolGate(!hasSummon('scythe'))) {
    pool.push({ id: 'unlock-scythe', name: '召唤：镰刀', desc: '环绕自身旋转，接触造成伤害', weight: 1.2, route: 'scythe', apply() { addSummon('scythe'); } });
  }
  if (poolGate(hasSummon('scythe'))) {
    const sc = getSummon('scythe') || {};
    if (canPick('scythe-more', 4)) {
      pool.push({ id: 'scythe-more', name: '镰刀数量 +1', desc: '多一把环绕的镰刀（额外刀刃只扩大覆盖面，不降低伤害，最多 4 次）', weight: W_NORM, route: 'scythe', apply() { markPick('scythe-more'); getSummon('scythe').extraCount += 1; } });
    }
    pool.push({ id: 'scythe-speed', name: '镰刀飞行速度 +10%', desc: '镰刀转得更快', weight: W_NORM, route: 'scythe', apply() { summonRate('scythe', 1.1); } });
    // V1.53：召唤物增伤卡与雷电同规则 —— 等本线专精 3 段选满后才进池
    if (poolGate(cardLv('scythe-mastery') >= 3)) {
      pool.push({ id: 'scythe-dmg', name: '镰刀伤害 +30%', desc: '镰刀伤害提升（同类相加；需先选满「镰刀专精」）', weight: W_NORM, route: 'scythe', apply() { summonMul('scythe', 1.3); } });
    }
    pool.push({ id: 'scythe-size', name: '镰刀变大', desc: '刀刃体积与判定 +40%（环半径不变，更容易扫到贴身敌人）', weight: W_NORM, route: 'scythe', apply() { getSummon('scythe').sizeMul = (getSummon('scythe').sizeMul || 1) * 1.4; } });
    if (poolGate((sc.lifesteal || 0) < 0.20)) {
      pool.push({ id: 'scythe-leech', name: '镰刀：饮血 +10%', desc: '镰刀造成伤害的 10% 回复队伍生命（最多叠 2 次）', weight: W_NORM, route: 'scythe', apply() { const s = getSummon('scythe'); s.lifesteal = Math.min(0.20, (s.lifesteal || 0) + 0.10); } });
    }
    // V1.53：镰刀阻挡子弹合并为一张可叠 2 次的卡（原 block1 +15% / block2 +20% 拆成了两张同效果卡）
    const bkLv = cardLv('scythe-block');
    if (poolGate(bkLv < 2)) {
      pool.push({
        id: 'scythe-block', name: '镰刀阻挡子弹',
        desc: `概率挡掉敌方子弹（第 1 次 +10%、第 2 次 +15%，最高 35%；共 2 次）`,
        weight: W_NORM, route: 'scythe',
        apply() {
          markPick('scythe-block');
          const s = getSummon('scythe');
          const lv = cardLv('scythe-block');
          const cur = Math.min(s.blockChance || SCYTHE_BLOCK_BASE, SCYTHE_BLOCK_CARD_MAX);
          s.blockChance = Math.min(SCYTHE_BLOCK_CARD_MAX, cur + SCYTHE_BLOCK_CARD_ADD[lv - 1]);
        },
      });
    }
    // V1.89 前置审计：击退是开关型效果，只该出现一次（原先无上限、重复选无效果）
    if (poolGate(!appliedIds.has('scythe-knockback'))) {
      pool.push({ id: 'scythe-knockback', name: '镰刀：击退', desc: '命中击退敌人（仅一次）', weight: W_NORM, route: 'scythe', apply() { getSummon('scythe').knockback = true; } });
    }
    // 镰刀专精（V1.33）：固定伤害 + 命中冷却，与飞剑专精同一套结构
    const smLv = cardLv('scythe-mastery');
    if (poolGate(smLv < 3)) {
      pool.push({
        id: 'scythe-mastery', name: '镰刀专精',
        desc: `镰刀伤害 +${SCYTHE_MASTERY_DMG[smLv]}（固定值）、命中冷却 -${Math.round(SCYTHE_MASTERY_CD[smLv] * 100)}%（共 3 次，数值为累计）`,
        weight: W_NORM,
        apply() {
          markPick('scythe-mastery');
          const lv = cardLv('scythe-mastery') - 1;
          stats.scytheFlat = SCYTHE_MASTERY_DMG[lv];
          stats.scytheHitCdMul = 1 - SCYTHE_MASTERY_CD[lv];
        },
      });
    }

    // 质变链（V1.22）：割裂 → 噬魂 → 死神降临（结构与附魔线一致：基础 4 层 → 进阶 4 层 → 一次性大招）
    const bleed = cardLv('scythe-bleed');
    if (poolGate(bleed < 4)) {
      pool.push({
        id: 'scythe-bleed', name: '镰刀：割裂',
        desc: `镰刀命中时 ${Math.round(SCYTHE_BLEED_CHANCE[bleed] * 100)}% 概率使敌人割裂 ${BLEED_TIME}s，割裂期间每秒受到镰刀单次伤害的 ${Math.round(SCYTHE_BLEED_PCT[bleed] * 100)}%（最多 4 次）`,
        weight: W_NORM, route: 'scythe', apply() { markPick('scythe-bleed'); },
      });
    }
    const reap = cardLv('scythe-reap');
    if (poolGate(bleed > 0) && poolGate(reap < 4)) {
      pool.push({
        id: 'scythe-reap', name: '镰刀：噬魂',
        desc: `对已被割裂的敌人伤害 +${Math.round(SCYTHE_REAP_DMG[reap] * 100)}%，并把该次伤害的 ${Math.round(SCYTHE_REAP_LEECH[reap] * 100)}% 转化为队伍生命（最多 4 次，需先选「割裂」）`,
        weight: W_NORM, route: 'scythe', apply() { markPick('scythe-reap'); },
      });
    }
    if (poolGate(reap > 0) && poolGate(cardLv('scythe-execute') < 1)) {
      pool.push({
        id: 'scythe-execute', name: '镰刀：死神降临',
        desc: `被割裂的敌人生命低于 ${Math.round(EXECUTE_HP * 100)}% 时，镰刀掠过直接处决（显示白色 9999!）；精英 / Boss 改为额外受到生命上限 ${Math.round(EXECUTE_HEAVY_HP * 100)}% 的伤害（同一敌人 ${EXECUTE_CD}s 一次，仅一次，需先选「噬魂」）`,
        weight: 0.8, route: 'scythe', apply() { markPick('scythe-execute'); },
      });
    }
  }

  // 飞剑：常驻实体，在视野内的敌人之间穿梭斩击，无敌人时像镰刀一样绕角色环绕（剑阵）
  if (poolGate(!hasSummon('sword'))) {
    pool.push({ id: 'unlock-sword', name: '召唤：飞剑', desc: '召唤一柄飞剑在敌人之间穿梭贯穿；视野内没有敌人时如镰刀般绕你环绕（剑阵）', weight: 1.2, route: 'sword', apply() { addSummon('sword'); } });
  }
  if (poolGate(hasSummon('sword'))) {
    const sw = getSummon('sword') || {};
    // V1.53：召唤物增伤卡与雷电同规则 —— 等本线专精 3 段选满后才进池
    if (poolGate(cardLv('sword-mastery') >= 3)) {
      pool.push({ id: 'sword-dmg', name: '飞剑伤害 +30%', desc: '飞剑伤害提升（同类相加；需先选满「飞剑专精」）', weight: W_NORM, route: 'sword', apply() { summonMul('sword', 1.3); } });
    }
    if (canPick('sword-more', 4)) {
      pool.push({ id: 'sword-more', name: '飞剑 +1', desc: '多一柄飞剑同时穿梭，飞剑伤害 ×0.93（独立乘算，最多 4 次）', weight: W_NORM, route: 'sword', apply() { markPick('sword-more'); getSummon('sword').extraCount += 1; summonMore('sword', 0.93); } });
    }
    // V1.56：攻速 / 索敌范围合并为一张（原 sword-cd + sword-range）
    pool.push({
      id: 'sword-tempo', name: '飞剑：攻速与索敌',
      desc: '飞剑攻速 +10%、索敌范围 +20%（同时提升，可叠加）',
      weight: W_NORM, route: 'sword',
      apply() { summonRate('sword', 1.1); const s = getSummon('sword'); if (s) s.rangeMul = (s.rangeMul || 1) * 1.2; },
    });
    pool.push({ id: 'sword-speed', name: '飞剑：飞行速度 +20%', desc: '飞剑穿梭得更快', weight: W_NORM, route: 'sword', apply() { const s = getSummon('sword'); s.speedMul = (s.speedMul || 1) * 1.2; } });
    if (poolGate((sw.pierce || 0) < 2)) {
      pool.push({ id: 'sword-pierce', name: '飞剑：连斩 +1', desc: '斩击时额外波及命中点附近的敌人（最多 2）', weight: W_NORM, route: 'sword', apply() { const s = getSummon('sword'); s.pierce = Math.min(2, (s.pierce || 0) + 1); } });
    }
    if (poolGate(!sw.giant)) {               // 巨剑术：整条线只能拿一次
      pool.push({ id: 'sword-giant', name: '巨剑术', desc: '飞剑体型 +50%、伤害 +30%；剑身变长变宽，碰到它的敌人都会受伤（仅此一张）', weight: 0.8, route: 'sword', apply() { const s = getSummon('sword'); s.giant = true; s.sizeMul = 1.5; summonMul('sword', 1.3); } });
    }
    // 飞剑专精（V1.33）：固定伤害 + 命中冷却（命中冷却就是飞剑输出被「每趟 0.6s」锁死的那道闸）
    const wmLv = cardLv('sword-mastery');
    if (poolGate(wmLv < 3)) {
      pool.push({
        id: 'sword-mastery', name: '飞剑专精',
        desc: `飞剑伤害 +${SWORD_MASTERY_DMG[wmLv]}（固定值）、命中冷却 -${Math.round(SWORD_MASTERY_CD[wmLv] * 100)}%（共 3 次，数值为累计）`,
        weight: W_NORM,
        apply() {
          markPick('sword-mastery');
          const lv = cardLv('sword-mastery') - 1;
          stats.swordFlat = SWORD_MASTERY_DMG[lv];
          stats.swordHitCdMul = 1 - SWORD_MASTERY_CD[lv];
        },
      });
    }

    // 质变链（V1.22）：剑印 → 剑气 → 剑冢（结构与附魔线一致：基础 4 层 → 进阶 4 层 → 一次性大招）
    const mark = cardLv('sword-mark');
    if (poolGate(mark < 4)) {
      pool.push({
        id: 'sword-mark', name: '飞剑：剑印',
        desc: `飞剑命中时 ${Math.round(SWORD_MARK_CHANCE[mark] * 100)}% 概率留下剑印 ${SWORD_MARK_TIME}s，被剑印标记的敌人受到的伤害 +${Math.round(SWORD_MARK_VULN[mark] * 100)}%（与「嗜血」同类相加，最多 4 次）`,
        weight: W_NORM, route: 'sword', apply() { markPick('sword-mark'); },
      });
    }
    const qi = cardLv('sword-qi');
    if (poolGate(mark > 0) && poolGate(qi < 4)) {
      pool.push({
        id: 'sword-qi', name: '飞剑：剑气',
        desc: `飞剑命中时向四周溅射剑气，对 ${SWORD_QI_RADIUS}px 内最多 4 名其他敌人造成本次斩击伤害的 ${Math.round(SWORD_QI_PCT[qi] * 100)}%（最多 4 次，需先选「剑印」）`,
        weight: W_NORM, route: 'sword', apply() { markPick('sword-qi'); },
      });
    }
    if (poolGate(qi > 0) && poolGate(cardLv('sword-tomb') < 1)) {
      pool.push({
        id: 'sword-tomb', name: '飞剑：剑冢',
        desc: `带剑印的敌人阵亡时原地落下幻影剑，对 ${TOMB_RADIUS}px 内敌人造成其生命上限 ${Math.round(TOMB_HP * 100)}% 的伤害并重新挂上剑印；有 ${Math.round(SWORD_TOMB.spawnChance * 100)}% 概率在原地留下剑冢（${SWORD_TOMB.life}s，每 ${SWORD_TOMB.shockSec}s 震荡周围 ${SWORD_TOMB.shockR}px 造成飞剑单次伤害 ${Math.round(SWORD_TOMB.shockPct * 100)}%）；相邻 ≤${SWORD_TOMB.linkDist}px 的 ${SWORD_TOMB.minCount} 个剑冢会组成囚笼把敌人关在里面并持续 ${SWORD_TOMB.cageDur}s（无协同向笼内发射可反弹的剑气，每次反弹伤害 ×${SWORD_TOMB.qiBounceMul} / 金雷竹剑持续落雷（吃闪电范围伤害）/ 火焰刀持续挂上可与点燃叠加的焰伤害），囚笼持续伤害也会按剑印概率附带剑印；第 4 个起每多 1 个囚笼伤害 +${Math.round(SWORD_TOMB.extraDmgMul * 100)}%、持续 +${SWORD_TOMB.extraDur}s；剑冢可被笼内敌人与首领击碎（仅一次，需先选「剑气」）`,
        weight: 0.8, route: 'sword', apply() { markPick('sword-tomb'); },
      });
    }
  }

  // 宠物（唯一，若选择）
  if (pet) {
    const pd = PET_DEFS[pet.type];
    // V1.54：宠物技能改为「局外先选定 → 局内抽到解锁卡后生效」；只出已选定那一个技能的解锁卡
    if (pet.skillPick) {
      // V1.91：宠物局内伤害卡 +30% → +40%
      pool.push({ id: 'pet-dmg', name: `${pd.name}伤害 +40%`, desc: `${pd.name}伤害提升（同类相加；需先解锁宠物技能）`, weight: W_NORM, apply() { pet.dmgAdd = (pet.dmgAdd || 0) + 0.4; pet.dmgMul = (pet.baseMul || 1) * (1 + pet.dmgAdd); } });
    }
    // V1.91：宠物攻速卡 +10% → +15%
    pool.push({ id: 'pet-speed', name: `${pd.name}攻速 +15%`, desc: `${pd.name}攻击更快`, weight: W_NORM, apply() { pet.rateMul *= 1.15; } });
    const skills = PET_SKILLS[pet.type] || [];
    if (!pet.skillPick) {
      const chosen = skills.find(sk => sk.id === pet.skillChosen) || skills[0];
      if (chosen) {
        const st = pet.skills && pet.skills[chosen.id];
        const own = st && st.lv > 0 ? `（已专精 ${st.lv}/3）` : '';
        pool.push({
          id: `pet-skill-${chosen.id}`, name: `宠物技能 · ${chosen.name}`,
          desc: `${chosen.desc}（CD ${chosen.cd}s · 局外已选定，抽到后本局解锁）${own}`,
          weight: W_NORM,
          apply() { pet.skillPick = chosen.id; pet.skillName = chosen.name; pet.energy = 0; },
        });
      }
    } else {
      // 已解锁 → 才出针对**这一个技能**的强化卡（升级靠局内）
      const sk = skills.find(s => s.id === pet.skillPick);
      if (sk) {
        const mods = pet.skillMods[sk.id] || (pet.skillMods[sk.id] = { cd: 0, power: 0 });
        if (poolGate(mods.cd < 3)) {
          // V1.91：技能冷却卡 -20% → -25%
          pool.push({
            id: `pet-skill-cd-${sk.id}`, name: `${sk.name}·冷却 -25%`, desc: `${sk.name}冷却更短（每级 -25%，最多 3 级）`, weight: W_NORM,
            apply() { mods.cd++; },
          });
        }
        if (poolGate(mods.power < 3)) {
          // V1.91：技能强化卡 +25% → +40%
          pool.push({
            id: `pet-skill-pow-${sk.id}`, name: `${sk.name}·强化 +40%`, desc: `${sk.name}的伤害 / 范围 / 持续 +40%（每级，最多 3 级）`, weight: W_NORM,
            apply() { mods.power++; },
          });
        }
      }
    }
  }

  // 进化：需「本路线强化次数」达标 + 专属前置满足，之后以低权重随机出现（不再保底）
  EVOLUTIONS.forEach(ev => {
    if (appliedIds.has(ev.id)) return;
    const need = ev.need || 3;
    if (!poolGate((routePicks[ev.route] || 0) >= need)) return;
    if (!poolGate(ev.req())) return;
    pool.push({ id: ev.id, name: ev.name, desc: `${ev.desc}（本路线强化需满 ${need} 次${ev.needNote ? '；' + ev.needNote : ''}）`, weight: ev.weight || 0.8, evo: true, apply: ev.apply });
  });

  return pool;
}

// ==================== 初始化 / 重置 ====================
function makeSoldier() {
  // V1.37：带上归属。敌人索敌会跨两名玩家找「最近的那个兵」，扣血要能找回自己的血池。
  // **存的是玩家 id（数字），不是玩家对象引用** —— 引用会让 soldiers ⇄ player 成环，
  // snapshotRun() / saveRun() 的 JSON.stringify 会直接抛「Converting circular structure to JSON」，
  // 结果是「返回主菜单后继续」静默失效。见 playerOf()。
  return { x: squad.x, y: squad.y, owner: activePlayer ? activePlayer.id : 0 };
}

function addSoldier() {
  soldiers.push(makeSoldier());
  squadMaxHp = soldiers.length * soldierMaxHp();
  squadHp = Math.min(squadMaxHp, squadHp + soldierMaxHp());   // 新兵自带一整格血
}

// 共享血池上限（小兵数 / 生命上限变化后重算）
function refreshSquadPool() {
  squadMaxHp = soldiers.length * soldierMaxHp();
  squadHp = Math.max(0, Math.min(squadHp, squadMaxHp));
}

// 血池掉掉一格（= 一个小兵的血量）就消失一个小人
function dropSoldiersToFitPool() {
  const per = soldierMaxHp();
  const want = Math.max(0, Math.ceil(squadHp / per - 1e-6));
  while (soldiers.length > want) {
    const gone = soldiers.pop();
    spawnParticles(gone.x, gone.y, '#ff8f8f', 14);
    sfxHurt();
  }
  refreshSquadPool();
}

function healSquad(amount) {
  if (!(amount > 0) || !soldiers.length) return;
  // V1.70/71 血契「背水一战」：锁血期间生命锁定在 1；触发后 2 秒内禁疗
  if ((squad.lastStandT || 0) > 0) { squadHp = 1; return; }
  if ((squad.noHealT || 0) > 0) return;
  if ((squad.weakT || 0) > 0) return;     // V1.73 饮血体质虚弱：禁疗（BLOODBOND_PACT.weakDur 秒）
  // V1.70 血契「狂血」副作用：治疗效果打折（吸血 / 回血 / 治疗包 / 补给 / 祝福都走这里）
  // V1.79 酸雨虚弱：酸池内治疗 -30%
  const acidHeal = acidWeakOn() ? 1 - WEATHER_CFG.acid.weakHeal : 1;
  // V1.81 蚀咒：玩家治疗 -40%
  squadHp = Math.min(squadMaxHp, squadHp + amount * (stats.healMul || 1) * acidHeal * ringHealMul());
}

function healAll(ratio) {
  healSquad(squadMaxHp * ratio);
}

// V1.73：所有玩家侧恢复效果统一用同一种治疗绿（#7ff0a0），不再把吸血标成红色
const HEAL_COLOR = '#7ff0a0';
// 吸血回复：按伤害比例回队伍血池（V1.31：显示**实际**回血量；V1.73：统一绿色并加「生命」后缀）
const LEECH_COLOR = HEAL_COLOR;
let lastLeechText = 0;
function leechHeal(amount) {
  if (!(amount > 0) || !soldiers.length) return;
  const before = squadHp;
  healSquad(amount);
  const healed = squadHp - before;              // 真实回血（被血池上限截断后的值）
  if (healed <= 0) return;                      // 已经满血：不再弹出提示，免得与实际不符
  if (gameTime - lastLeechText > 0.5) {
    lastLeechText = gameTime;
    spawnFloatText(squad.x, squad.y - 38, '吸血 +' + Math.max(1, Math.round(healed)), HEAL_COLOR);
  }
}

function initDecorations() {
  decorations = [];
  terrainCache = null;
  const types = ['grass', 'grass', 'grass', 'rock', 'rock', 'flower'];
  // 数量随世界面积同步（V1.10 地图扩大后保持原有植被密度）
  const count = Math.round(90 * AREA_SCALE);
  for (let i = 0; i < count; i++) {
    decorations.push({ x: rngWorld() * WORLD.w, y: rngWorld() * WORLD.h, type: types[Math.floor(rngWorld() * types.length)] });
  }
}

// 木桶 / 箱子（打碎掉金币与经验）与石柱（挡子弹的掩体）
function initObstacles() {
  obstacles = [];
  const kinds = ['barrel', 'barrel', 'barrel', 'crate', 'crate', 'pillar', 'pillar'];
  // 数量与尝试次数都随面积等比（V1.10 地图扩大后保持原有掩体密度）
  const target = Math.round(18 * AREA_SCALE);
  let guard = 0;
  while (obstacles.length < target && guard++ < target * 30) {
    const type = kinds[Math.floor(rngWorld() * kinds.length)];
    const def = OBSTACLE_DEFS[type];
    const x = 60 + rngWorld() * (WORLD.w - 120);
    const y = 60 + rngWorld() * (WORLD.h - 120);
    if (Math.hypot(x - squad.x, y - squad.y) < 170) continue;              // 不挡出生点
    if (obstacles.some(o => Math.hypot(o.x - x, o.y - y) < o.r + def.r + 60)) continue;
    obstacles.push({ x, y, r: def.r, type, hp: def.hp, maxHp: def.hp, dead: false, hitT: 0 });
  }
}

function damageObstacle(o, dmg, crushed) {
  o.hitT = 0.15;
  spawnParticles(o.x, o.y, OBSTACLE_DEFS[o.type].color, 3);
  if (!crushed && !isFinite(o.hp)) return;                                // 石柱 / 树木不可破坏（首领碾压走 crushed）
  o.hp -= dmg;
  if (!crushed && o.hp > 0) return;
  o.dead = true;
  const def = OBSTACLE_DEFS[o.type];
  if (!crushed) {                                                         // 首领碾碎的残骸不给奖励：金币与经验都不掉
    // V1.71 赏金猎人：障碍物掉落金币 ×2；掉宝箱概率 +15%（20% → 35%）
    // V1.84 场景掉落倾向：余烬金币 ×1.2 / 森林与冰原宝箱概率提升
    gainCoins(def.coin * (gearCoinMul || 1) * (sceneDropBias().coinMul || 1) * (bountyPactOn() ? BOUNTY_PACT.obstacleCoinMul : 1));
    if (def.xp > 0) drops.push({ x: o.x, y: o.y, r: 6, value: def.xp });
    // V1.55：木桶 / 箱子被摧毁时有概率爆出宝箱（石柱 / 树木不可破坏，走不到这里）
    // V1.79 血月：新宝箱 30% 为宝箱怪（伪装成普通宝箱，靠近才触发）
    if (rngCombat() < CHEST_CFG.chance + (sceneDropBias().chestChanceAdd || 0) + (bountyPactOn() ? BOUNTY_PACT.chestAdd : 0)) {
      // V1.81 盲咒：宝箱怪出现率 +50%
      const mimic = weatherId === 'blood' && rngCombat() < Math.min(1, WEATHER_CFG.blood.mimicChance * ringMimicMul());
      chests.push({ x: o.x, y: o.y, r: 13, mimic });
    }
  }
  spawnParticles(o.x, o.y, def.color, 14);
  sfxKill();
}

// 地形 / 场景变换 / 场景事件 / 短时天气 / 场景 Boss 已搬到 js/scenes.js

// ==================== V1.78 宝箱怪（Mimic）行为 ====================
// 咬中叠 1 层「咬伤」：每层移速 -8%（V1.83：旧 -6%）、最多 4 层；3 秒不被咬就开始逐层掉（每 1 秒掉 1 层）。
function applyMimicSlow(soldier) {
  if (!soldier) return;
  const owner = playerOf(soldier);
  if (!owner) return;
  withCtx(owner, () => {
    if (!soldiers.length || (squad.invulnT || 0) > 0) return;
    const st = Math.min(MIMIC_CFG.stackMax, (squad.mimicStacks || 0) + 1);
    squad.mimicStacks = st;
    squad.mimicSlowT = MIMIC_CFG.stackDur;
    spawnFloatText(squad.x, squad.y - bodyR() - 16, '咬伤 ×' + st, '#e0a86b');
  });
}
function mimicBiteHit(e) {
  const reach = e.r + MIMIC_CFG.rangeExtra + bodyR();
  const owners = new Map();
  forEachSoldierAll(so => { if (Math.hypot(so.x - e.x, so.y - e.y) <= reach) owners.set(playerOf(so), so); });
  if (!owners.size) return false;
  owners.forEach((so, owner) => {
    withCtx(owner, () => {
      if (!soldiers.length || (squad.invulnT || 0) > 0) return;
      // V1.87 修复：先叠「咬伤」再结算伤害 ——
      //   带「受伤免疫」卡时 damageSoldier 会当场挂上 squad.invulnT，旧顺序紧接着调用 applyMimicSlow
      //   会被其中的 invuln 检查直接挡掉，表现为「宝箱怪咬中却完全没减速」。
      applyMimicSlow(so);
      damageSoldier(so, enemyDmg(e), 'melee');
    });
  });
  spawnParticles(e.x, e.y, '#e0a86b', 6);
  spawnImpactFx(e.x, e.y, '#ffd9a0', false);   // V1.85：咬合命中追加一圈浅金冲击环，强化快速撕咬反馈
  return true;
}
function updateMimic(e, target, dt) {
  // 触发后开盖睁眼 + 瞬间变大（期间不动、不出招）
  if (e.revealT > 0) {
    e.revealT -= dt;
    const k = Math.min(1, 1 - Math.max(0, e.revealT) / (e.revealMax || MIMIC_CFG.revealTime));
    e.r = MIMIC_CFG.revealR0 + (MIMIC_CFG.r - MIMIC_CFG.revealR0) * k;
    if (e.revealT <= 0) {
      e.revealT = 0;
      e.r = MIMIC_CFG.r;
      spawnParticles(e.x, e.y, '#e0a86b', 12);
      spawnFloatText(e.x, e.y - e.r - 18, '宝箱怪！', '#ffd35c');
      shake = Math.min(8, shake + 2);
    }
    return;
  }
  // 撕咬前摇：站定、盖子大张
  if (e.swingT > 0) {
    e.swingT -= dt;
    if (e.swingT <= 0) { e.chompLeft = MIMIC_CFG.chomps; e.chompT = 0; }
    return;
  }
  // 连续开合咬 3 口（V1.85：每口间隔 0.09s；一轮咬完才进入 atkCd，间隔 0.28s，几乎不停撕咬）
  if (e.chompLeft > 0) {
    e.chompT -= dt;
    if (e.chompT <= 0) {
      e.chompLeft--;
      e.chompT = MIMIC_CFG.chompGap;
      if (!e.devPeaceful) mimicBiteHit(e);
      if (e.chompLeft <= 0) e.atkCd = MIMIC_CFG.atkCd;
    }
    return;
  }
  if (e.devPeaceful) { moveEnemy(e, target, dt * MIMIC_CFG.chaseMul); return; }
  const tx = target && target.x !== undefined ? target.x : squad.x;
  const ty = target && target.y !== undefined ? target.y : squad.y;
  const d = Math.hypot(tx - e.x, ty - e.y);
  const reach = e.r + MIMIC_CFG.rangeExtra + bodyR() + 4;
  if (d > reach) moveEnemy(e, { x: tx, y: ty }, dt * MIMIC_CFG.chaseMul);   // V1.83：追击更快，贴脸后持续撕咬
  e.atkCd -= dt;
  if (e.atkCd <= 0 && d <= reach) {
    e.atkCd = 0;
    e.swingT = MIMIC_CFG.wind;
  }
}

// V1.78 伪装宝箱：每局 1~2 个（独立派生随机，不消耗 rngWorld / rngCombat / 地形随机流），
// 藏在离出生点 280~1100px 的空地上，外观与普通宝箱一致；玩家靠近 60px 触发成宝箱怪。
function spawnMimicChests() {
  const rnd = mulberry32(((runSeed >>> 0) ^ 0x51e3a7c9) >>> 0);
  const n = 1 + Math.floor(rnd() * 2);
  let placed = 0, tries = 0;
  const sx = WORLD.w / 2, sy = WORLD.h / 2;
  while (placed < n && tries++ < 80) {
    const a = rnd() * Math.PI * 2, d = 280 + rnd() * 820;
    const x = Math.max(80, Math.min(WORLD.w - 80, sx + Math.cos(a) * d));
    const y = Math.max(80, Math.min(WORLD.h - 80, sy + Math.sin(a) * d));
    if (Math.hypot(x - squad.x, y - squad.y) < 240) continue;
    if (terrains.some(t => Math.hypot(t.x - x, t.y - y) < t.r + 30)) continue;
    if (obstacles.some(o => Math.hypot(o.x - x, o.y - y) < o.r + 26)) continue;
    if (chests.some(c => Math.hypot(c.x - x, c.y - y) < 50)) continue;
    chests.push({ x: Math.round(x), y: Math.round(y), r: 13, mimic: true });
    placed++;
  }
}



// 隐藏 BOSS（毁灭树人）与树林祝福 / 庇护 已搬到 js/hidden.js

// ==================== V1.68 Boss 词条徽章（血条下方，类似 Buff 样式，点击看效果） ====================
function bossAffixIconSvg(id) {
  switch (id) {
    case 'vamp':    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4 5 6.4 5 9.4A5 5 0 0 1 7 12.4C7 9.4 9 7 12 3z"/><path d="M12 11v4"/></svg>';
    case 'guard':   return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>';
    case 'haste':   return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8l5 4-5 4M13 8l5 4-5 4"/></svg>';
    case 'regen':   return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/></svg>';
    case 'ex_charge':   return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.6"/><path d="M5.5 12a6.5 6.5 0 0 1 13 0M3 12a9 9 0 0 1 18 0"/><path d="M5.5 16.5a6.5 6.5 0 0 0 13 0"/></svg>';
    case 'ex_barrage':  return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2"/><circle cx="5" cy="6" r="1.7"/><circle cx="19" cy="6" r="1.7"/><circle cx="5" cy="18" r="1.7"/><circle cx="19" cy="18" r="1.7"/></svg>';
    case 'ex_summoner':
    case 'contract':    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11 7.3"/><path d="M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.8-1.8"/></svg>';
    case 'ex_splitter': return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M11 10L6 4M13 10l5-6M11 14l-5 6M13 14l5 6"/></svg>';
    default:        return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/></svg>';
  }
}
// 当前场上 Boss 的词条徽章：词条 + 召唤者的「契约 N/5」
function bossBuffEntries() {
  let boss = null;
  for (const e of enemies) {
    if (!e.dead && e.type === 'boss') { boss = e; break; }
  }
  if (!boss) return [];
  const list = [];
  for (const id of (boss.bossAffixes || [])) {
    const a = BOSS_AFFIX_DEFS[id];
    if (!a) continue;
    list.push({ key: 'affix:' + id, kind: 'affix', id, name: a.name, color: a.color, desc: a.desc });
  }
  if (boss.kind === 'summoner') {
    const n = Math.min(SUMMONER_BOND.max, contractMinionCount());
    const ex = hasBossAffix(boss, 'ex_summoner');
    const per = ex ? SUMMONER_BOND.drEx : SUMMONER_BOND.dr;
    list.push({
      key: 'contract', kind: 'contract', id: 'contract', name: '灵魂契约', color: '#5fe0a8',
      label: `契约 ${n}/${SUMMONER_BOND.max}`,
      desc: `召唤者的契约随从（绿色灵魂连线）：每只存活契约随从为召唤者提供 ${Math.round(per * 100)}% 免伤，最多 5 只；当前 ${n} 只 → 减伤 ${Math.round(n * per * 100)}%。清掉契约随从即可解除免伤。`,
    });
  }
  return list;
}
let lastBossBuffSig = '', lastBossBuffDetailKey = null, lastBossBuffLayout = '';
let bossBuffDetailId = '';
let bossBuffsRef = null, bossBuffIconsRef = null, bossBuffDetailRef = null;
function syncBossBuffs() {
  if (!bossBuffsRef) {
    bossBuffsRef = document.getElementById('boss-buffs');
    bossBuffIconsRef = document.getElementById('boss-buff-icons');
    bossBuffDetailRef = document.getElementById('boss-buff-detail');
  }
  const bar = bossBuffsRef;
  if (!bar) return;
  const list = runInfoVisible() ? bossBuffEntries() : [];
  const sig = list.map(c => c.key + (c.label ? '|' + c.label : '')).join(',');
  if (sig !== lastBossBuffSig) {
    lastBossBuffSig = sig;
    if (bossBuffIconsRef) {
      bossBuffIconsRef.innerHTML = list.map(c => {
        const active = c.key === bossBuffDetailId ? ' active' : '';
        const style = ` style="--bc:${c.color}"`;
        if (c.kind === 'contract') {
          return `<button type="button" class="boss-buff-btn boss-buff-pill${active}" data-bboss="${c.key}" title="${c.name}" aria-label="${c.name}"${style}>${bossAffixIconSvg('contract')}<span>${c.label}</span></button>`;
        }
        return `<button type="button" class="boss-buff-btn${active}" data-bboss="${c.key}" title="${c.name}" aria-label="${c.name}"${style}>${bossAffixIconSvg(c.id)}</button>`;
      }).join('');
    }
    if (!list.some(c => c.key === bossBuffDetailId)) bossBuffDetailId = '';
    bar.classList.toggle('hidden', list.length === 0);
  }
  if (!bar.classList.contains('hidden')) {
    const layoutKey = state + '|' + H;
    if (layoutKey !== lastBossBuffLayout) {
      lastBossBuffLayout = layoutKey;
      if (state === 'paused') {
        // 暂停时挪到右上角、高于暂停遮罩，仍可点开详情
        bar.style.top = '8px'; bar.style.left = 'auto'; bar.style.right = '8px';
        bar.style.transform = 'none'; bar.style.alignItems = 'flex-end'; bar.style.zIndex = '12';
      } else {
        // 对局中：贴在 Boss 血条面板正下方（逻辑 y = 124 + 44 + 4）
        bar.style.top = ((124 + 48) / H * 100).toFixed(3) + '%';
        bar.style.left = '50%'; bar.style.right = 'auto';
        bar.style.transform = 'translateX(-50%)'; bar.style.alignItems = 'center'; bar.style.zIndex = '7';
      }
    }
  }
  const cur = list.find(c => c.key === bossBuffDetailId);
  const detail = bossBuffDetailRef;
  if (detail) {
    const key = cur ? cur.key + '|' + (cur.desc || '') : '';
    if (key !== lastBossBuffDetailKey) {
      lastBossBuffDetailKey = key;
      if (cur) detail.innerHTML = `<strong>${cur.name}</strong><p>${cur.desc}</p>`;
      detail.classList.toggle('hidden', !cur);
    }
  }
}
function toggleBossBuffDetail(key) {
  bossBuffDetailId = bossBuffDetailId === key ? '' : key;
  lastBossBuffSig = '';
  syncBossBuffs();
}

// ==================== 上把进度（返回主菜单时保留） ====================
// 把整局状态存进账号存档；再次点「开始游戏」直接回到当时的暂停 / 设置界面
function snapshotRun() {
  return {
    v: 1,
    squad, soldiers, weapons, summons, pet,
    enemies: enemies.map(e => Object.assign({}, e, { skillHit: null })),
    bullets: bullets.map(b => Object.assign({}, b, { hit: null, target: null })),
    enemyBullets, enemyStrikes, drops, chests, tombs, cages, tombSeq, obstacles, vines, terrains,
    synZones: synZones.map(z => Object.assign({}, z)),
    // V1.69：事件点 / 雇佣商人（事件点只存纯数据字段；打开面板时的临时卡牌不写入快照）
    siteEvent: siteEvent ? { type: siteEvent.type, x: siteEvent.x, y: siteEvent.y, r: siteEvent.r, ttl: siteEvent.ttl } : null,
    siteSeq,
    merchantHire: merchantHire ? { t: merchantHire.t, next: merchantHire.next, pulse: merchantHire.pulse, x: merchantHire.x, y: merchantHire.y } : null,
    netEliteKills, hiddenBossState, hiddenBossActive, hiddenBossDone, hiddenReviveUsed,
    hiddenGrowT, forestBlessing, treeSpiritBless, forestBlessed, forestAllies, ruinSeeds, seeds: ruinSeeds,
    ruinShots: ruinShots.map(s => ({ kind: s.kind, sx: s.sx, sy: s.sy, tx: s.tx, ty: s.ty, r: s.r, dmg: s.dmg, t: s.t, dur: s.dur })),
    stats, camera, skills, bossArena,
    dmgBonus, dmgBase, pickCount,
    appliedIds: [...appliedIds],
    routePicks, affinity,
    squadRootedT, enemySlowT, squadHp, squadMaxHp,
    wave, kills, runCoins, runCoinsEarned, level, xp, xpToNext, choiceCount, gameTime,
    bossKills, spawnTimer, waveT, bossLevelUpPending,
    dividers, decorations,
    // 本局随机种子 + 三条流已取用的次数（V1.32）：读出这份存档就能复现同一张地图与同一套战斗判定
    seed: runSeed,
    rngCounts: { world: rngCount.world, combat: rngCount.combat, fx: rngCount.fx },
    mode: runMode,                 // V1.32：本局模式（标准 / 无尽），读档后继续同一模式
    // V1.74 场景变换状态；V1.84 场景事件
    sceneId, sceneFadeFrom, sceneFadeT, sceneRollChance, sceneShiftCount, sceneLastShiftWave,
    sceneEventId, sceneEventT, sceneEventDur, sceneEventLastWave, sceneEventNextWave, sceneEventStrikeT,
    // V1.79 短时天气状态
    weatherId, weatherT, weatherDur, weatherLastWave, weatherNextWave, weatherWindAng, weatherWindT,
    weatherStrikeT, weatherZoneT, weatherMobT, weatherZones,
    // V1.81 七咒之戒：本局背负的诅咒随快照保存（读档不会按当前菜单重算）
    ringCurses: runRingCurses.slice(),
  };
}

// V1.73：标准 / 无尽各自独立存档读写入口（meta.runs.standard / meta.runs.endless）
function savedRun(mode) {
  const key = (mode === 'endless' || mode === 'standard') ? mode : (meta.mode === 'endless' ? 'endless' : 'standard');
  if (!meta.runs || typeof meta.runs !== 'object') meta.runs = { standard: null, endless: null };
  return meta.runs[key] || null;
}
function setSavedRun(mode, snap) {
  const key = mode === 'endless' ? 'endless' : 'standard';
  if (!meta.runs || typeof meta.runs !== 'object') meta.runs = { standard: null, endless: null };
  if (meta.runs.standard === undefined) meta.runs.standard = null;
  if (meta.runs.endless === undefined) meta.runs.endless = null;
  meta.runs[key] = snap || null;
}
function saveRun(opts) {
  try {
    setSavedRun(runMode, JSON.parse(JSON.stringify(snapshotRun())));
  } catch (e) {
    // 序列化失败时保留上一份好快照，不要用 null 把它抹掉
    console.warn('[save] 对局快照序列化失败：' + ((e && e.message) || e));
    saveMeta(opts);
    return;
  }
  saveMeta(opts);
}

// 自动保存（V1.40）：只在单人对局进行中 / 暂停时写 meta.run。
//   · 每 20 秒存一次（防浏览器崩溃 / 手机后台杀进程丢进度）；
//   · 页面隐藏 / 关闭时立即存一份（visibilitychange hidden + pagehide）。
//   · 升级 / 首领奖励等冻结面板不存 —— 避免把「已升级但还没选卡」的半截状态存进去。
const RUN_AUTOSAVE_MS = 20000;
let lastRunAutosaveAt = 0;
function canAutosaveRun() {
  return !!currentUser && !netRole && soldiers.length > 0 && (state === 'playing' || state === 'paused');
}
function autosaveRun(force) {
  if (!canAutosaveRun()) return false;
  const now = performance.now();
  const gap = force ? 800 : RUN_AUTOSAVE_MS;   // 同一轮关闭流程里的 hidden + pagehide 只写一次
  if (now - lastRunAutosaveAt < gap) return false;
  lastRunAutosaveAt = now;
  saveRun(force ? { keepalive: true } : undefined);
  return true;
}
window.addEventListener('pagehide', () => autosaveRun(true));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') autosaveRun(true);
});

function restoreRun(s) {
  // V1.92：先整体校验结构再落地 —— 坏快照在读档前就拒绝，避免读到一半抛错把全局改乱
  if (!validateRunSnapshot(s).ok || !Array.isArray(s.obstacles)) return false;
  try {
    // 存档只保存「当前生效玩家」那套上下文（见 snapshotRun），读档一律回到单人槽位 ——
    // 否则上一局联机残留的双人槽位（players[1] 还是旧对象）会被带进来
    players = [P1];
    activePlayer = P1;
    P1.pendingPick = null; P1.pickLeft = 0; P1.pickTotal = 0;
    squad = s.squad;
    soldiers = s.soldiers || [];
    weapons = s.weapons || [];
    summons = s.summons || [];
    pet = s.pet || null;
    enemies = s.enemies || [];
    bullets = s.bullets || [];
    enemyBullets = s.enemyBullets || [];
    enemyStrikes = s.enemyStrikes || [];
    netEliteKills = s.netEliteKills || 0;
    hiddenBossState = s.hiddenBossState || null;
    hiddenBossActive = !!s.hiddenBossActive;
    hiddenBossDone = !!s.hiddenBossDone;
    hiddenReviveUsed = !!s.hiddenReviveUsed;
    hiddenGrowT = s.hiddenGrowT || 0;
    forestBlessing = !!s.forestBlessing;
    treeSpiritBless = !!s.treeSpiritBless;
    forestBlessed = !!s.forestBlessed;
    forestAllies = s.forestAllies || [];
    ruinShots = s.ruinShots || [];
    ruinSeeds = s.ruinSeeds || s.seeds || [];
    drops = s.drops || [];
    chests = s.chests || [];
    // V1.69：旧档没有事件点 / 雇佣商人 → 置空
    siteEvent = (s.siteEvent && (s.siteEvent.type === 'merchant' || s.siteEvent.type === 'altar')
      && Number.isFinite(s.siteEvent.x) && Number.isFinite(s.siteEvent.y))
      ? { type: s.siteEvent.type, x: s.siteEvent.x, y: s.siteEvent.y, r: s.siteEvent.r || SITE_EVENT.r,
          ttl: s.siteEvent.ttl || SITE_EVENT.ttl, bought: {}, cards: null, pickMode: false, offerId: null, offerN: 0, altarMode: '', result: '' }
      : null;
    siteSeq = s.siteSeq || 0;
    merchantHire = s.merchantHire && Number.isFinite(s.merchantHire.t)
      ? { t: s.merchantHire.t, next: s.merchantHire.next || SITE_EVENT.hirePulse, pulse: s.merchantHire.pulse || 0,
          x: s.merchantHire.x || 0, y: s.merchantHire.y || 0 }
      : null;
    tombs = s.tombs || [];
    cages = s.cages || [];
    cageQis = [];
    tombSeq = s.tombSeq || 0;
    inTombDmg = 0;
    scytheKillDepth = 0;
    obstacles = s.obstacles || [];
    vines = s.vines || [];
    synZones = Array.isArray(s.synZones) ? s.synZones.filter(z => z && z.kind && z.life > 0) : [];
    terrainTickT = 0;
    // V1.74 场景与玩家负面状态：旧快照没有这些字段 → 默认暮色森林 / 无负面状态
    sceneId = SCENE_DEFS[s.sceneId] ? s.sceneId : 'forest';
    vines.forEach(v => { if (!v.scene) v.scene = sceneId; });   // V1.86：旧档藤蔓按当前场景补齐
    sceneFadeFrom = SCENE_DEFS[s.sceneFadeFrom] ? s.sceneFadeFrom : sceneId;
    sceneFadeT = Number.isFinite(s.sceneFadeT) ? Math.max(0, s.sceneFadeT) : 0;
    sceneRollChance = Number.isFinite(s.sceneRollChance) ? s.sceneRollChance : SCENE_CFG.baseChance;
    sceneShiftCount = Number.isFinite(s.sceneShiftCount) ? s.sceneShiftCount : 0;
    sceneLastShiftWave = Number.isFinite(s.sceneLastShiftWave) ? s.sceneLastShiftWave : -999;
    // V1.84 场景事件：旧快照没有这些字段 → 默认无事件、冷却按当前波次起算
    const v184EvDef = sceneEventDef();
    const v184Wave = s.wave || 1;
    sceneEventId = v184EvDef && s.sceneEventId === v184EvDef.id ? s.sceneEventId : '';
    sceneEventT = Number.isFinite(s.sceneEventT) ? Math.max(0, s.sceneEventT) : 0;
    sceneEventDur = Number.isFinite(s.sceneEventDur) ? Math.max(0, s.sceneEventDur) : 0;
    sceneEventLastWave = Number.isFinite(s.sceneEventLastWave) ? s.sceneEventLastWave : -999;
    sceneEventNextWave = Number.isFinite(s.sceneEventNextWave) ? Math.min(s.sceneEventNextWave, v184Wave + SCENE_EVENT_CFG.minGapWaves) : v184Wave + SCENE_EVENT_CFG.minGapWaves;
    sceneEventStrikeT = Number.isFinite(s.sceneEventStrikeT) ? s.sceneEventStrikeT : 1.0;
    // V1.81 七咒之戒：旧快照没有该字段 → 本局不背诅咒
    runRingCurses = Array.isArray(s.ringCurses) ? s.ringCurses.filter((id, i) => RING_CURSE_IDS.includes(id) && s.ringCurses.indexOf(id) === i) : [];
    // V1.79 短时天气：旧快照没有这些字段 → 默认无天气
    weatherId = WEATHER_DEFS[s.weatherId] ? s.weatherId : '';
    weatherT = Number.isFinite(s.weatherT) ? Math.max(0, s.weatherT) : 0;
    weatherDur = Number.isFinite(s.weatherDur) ? Math.max(0, s.weatherDur) : 0;
    weatherLastWave = Number.isFinite(s.weatherLastWave) ? s.weatherLastWave : -999;
    weatherNextWave = Number.isFinite(s.weatherNextWave) ? Math.min(s.weatherNextWave, wave + WEATHER_CFG.minGapWaves) : wave;   // V1.83：旧档的排期波次只当冷却闸，最多等 minGapWaves 波
    weatherWindAng = Number.isFinite(s.weatherWindAng) ? s.weatherWindAng : 0;
    weatherWindT = Number.isFinite(s.weatherWindT) ? s.weatherWindT : WEATHER_CFG.spirit_wind.switchEvery;
    weatherStrikeT = Number.isFinite(s.weatherStrikeT) ? s.weatherStrikeT : 0;
    weatherZoneT = Number.isFinite(s.weatherZoneT) ? s.weatherZoneT : 0;
    weatherMobT = Number.isFinite(s.weatherMobT) ? s.weatherMobT : 0;
    weatherZones = Array.isArray(s.weatherZones) ? s.weatherZones.filter(z => z && WEATHER_ZONE_KIND[z.kind] !== undefined
      && Number.isFinite(z.x) && Number.isFinite(z.y) && z.r > 0 && z.t > 0) : [];
    if (Array.isArray(s.terrains)) {
      terrains = s.terrains.filter(t => t && TERRAIN_DEFS[t.type]
        && Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.r) && t.r > 0);
    } else {
      initTerrains((s.seed === undefined ? runSeed : s.seed) >>> 0);   // 旧存档补生成地形
    }
    P1.terrainIn = null; P1.terrainTipCd = 0;
    stats = s.stats;
    stats.vuln = stats.vuln || 0;              // 兼容旧快照（缺字段会算出 NaN）
    stats.vulnGear = stats.vulnGear || 0;      // V1.30：装备「破甲」独立乘区
    stats.sunder = stats.sunder || 0;          // V1.30：「裂甲」
    stats.thorns = stats.thorns || 0;          // V1.30：「荆棘」
    stats.shieldDamageTaken = stats.shieldDamageTaken || 1;   // V1.31：「有护盾时受伤倍率」
    stats.lifesteal = stats.lifesteal || 0;
    stats.regen = stats.regen || 0;
    stats.bloodOrb = stats.bloodOrb || 0;
    stats.healMul = stats.healMul || 1;               // V1.70：旧快照补默认值
    stats.shieldRegenMul = stats.shieldRegenMul || 1;
    if (stats.shieldMaxMul === undefined) stats.shieldMaxMul = 1;   // V1.73：0 是合法值（愈战愈勇无法获得护盾），不能用 || 1 救回 1
    stats.shieldRegenDelayMul = stats.shieldRegenDelayMul || 1;
    stats.gunDamageMul = stats.gunDamageMul || 1;
    stats.burnDamage = stats.burnDamage || 0;
    stats.statusDuration = stats.statusDuration || 1;
    // V1.33：四线专精（旧快照缺字段，给回默认值；倍率类默认 1，其余默认 0）
    stats.fireFlat = stats.fireFlat || 0;
    stats.fireBurnTime = stats.fireBurnTime || 0;
    stats.lightningMastery = stats.lightningMastery || 0;
    stats.lightningSplashR = stats.lightningSplashR || 0;
    stats.lightningSplashPct = stats.lightningSplashPct || 0;
    stats.swordFlat = stats.swordFlat || 0;
    stats.swordHitCdMul = stats.swordHitCdMul || 1;
    stats.scytheFlat = stats.scytheFlat || 0;
    stats.scytheHitCdMul = stats.scytheHitCdMul || 1;
    // V1.35：守护线 / 巨人线 / 协同技（旧快照缺字段时补默认值）
    stats.guardianShieldAdd = stats.guardianShieldAdd || 0;
    stats.guardianMove = stats.guardianMove || 0;
    stats.shieldThornsPct = stats.shieldThornsPct || 0;
    stats.shieldBurstPct = stats.shieldBurstPct || 0;
    stats.shieldThornsShieldPct = stats.shieldThornsShieldPct || 0;
    stats.shieldRegenCut = stats.shieldRegenCut || 0;
    stats.bodyMul = stats.bodyMul || 1;
    stats.frostfire = !!stats.frostfire;
    stats.overload = !!stats.overload;
    stats.swordLightning = !!stats.swordLightning;
    stats.swordFire = !!stats.swordFire;
    stats.scytheLightning = !!stats.scytheLightning;
    stats.scytheFire = !!stats.scytheFire;
    stats.atomicGuard = !!stats.atomicGuard;
    stats.arcShot = !!stats.arcShot;
    stats.burnShotgun = !!stats.burnShotgun;
    stats.laserFrost = !!stats.laserFrost;
    stats.pierceFire = !!stats.pierceFire;
    stats.frostScythe = !!stats.frostScythe;
    stats.frostSword = !!stats.frostSword;
    refreshGearGlobals();                      // 倍率不进快照：按当前装备重算
    rngRestore({ seed: s.seed, counts: s.rngCounts });   // 随机流推回存档时的位置（旧档没有 seed 则保持当前流）
    runMode = s.mode === 'endless' ? 'endless' : 'standard';   // V1.32：接着原来的模式打
    camera = s.camera || { x: 0, y: 0 };
    bossArena = s.bossArena || null;      // 首领战途中存档：场地封锁一并恢复
    skills = s.skills;
    if (s.dmgBonus) {
      dmgBonus = s.dmgBonus;
      // 旧版「子弹 +50%（元素归零）」把元素加算区写成 -1，改成对称的 -30% 后把这类旧值抬回来，
      // 否则该存档的元素线会被永久压在 0
      if (dmgBonus.ele <= -1) dmgBonus.ele = -0.3;
      dmgBase = s.dmgBase || dmgBase;
      pickCount = s.pickCount || {};
      recalcDamage();                       // 乘区与 stats 保持一致
    }
    appliedIds = new Set(s.appliedIds || []);
    // 旧版 Boss 卡的 id 迁移：旧 id 直接映射到新 id，避免同名奖励被重复获取
    if (appliedIds.delete('buff-bullet50-ele0')) appliedIds.add('buff-might');       // 子弹 +50% / 元素归零
    if (appliedIds.delete('buff-ele100')) appliedIds.add('buff-ele-affinity');       // 旧「元素 +100%」
    if (appliedIds.delete('buff-bullet-mastery')) appliedIds.add('buff-might');      // 实弹专精 → 力量权柄
    if (appliedIds.delete('buff-ele-mastery')) appliedIds.add('buff-ele-affinity');  // 元素专精 → 元素亲和
    if (appliedIds.delete('buff-reload100')) appliedIds.add('buff-rage');            // 射速 +100% → 狂暴
    routePicks = s.routePicks || {};
    affinity = s.affinity || {};
    // V1.38：旧快照没有狂暴计时 / 标记，读档时按已获得卡补齐（否则旧档的机枪狂暴失效）
    weapons.forEach(w => {
      if (w.berserkT === undefined) w.berserkT = 0;
      if (w.twinT === undefined) w.twinT = 0;
      if (w.twinPending === undefined) w.twinPending = false;
      if (w.type === 'laser' && appliedIds.has('laser-special')) w.berserk = true;
      // V1.45 武器专属被动：按已获得卡补齐标记
      if (w.type === 'rifle' && appliedIds.has('rifle-weakspot')) w.weakspot = true;
      if (w.type === 'shotgun' && appliedIds.has('shotgun-closeblast')) { w.closeBlast = true; w.falloffSoft = true; }
      if (w.type === 'laser' && appliedIds.has('laser-overheat')) w.overheat = true;
      if (w.type === 'sniper' && appliedIds.has('sniper-execute')) w.execute = true;
    });
    squadRootedT = s.squadRootedT || 0;
    enemySlowT = s.enemySlowT || 0;
    squadHp = s.squadHp || 0;
    squadMaxHp = s.squadMaxHp || 0;
    if (squadMaxHp <= 0) refreshSquadPool();          // 兼容旧快照
    if (!(squadHp > 0)) squadHp = squadMaxHp;
    if (!squad.invulnT) squad.invulnT = 0;
    if (!squad.invulnCdT) squad.invulnCdT = 0;
    if (!squad.netT) squad.netT = 0;                 // V1.38：旧快照补默认值
    if (!squad.rootImmuneT) squad.rootImmuneT = 0;
    if (!squad.chargeVulnT) squad.chargeVulnT = 0;   // V1.67：旧快照补默认值
    if (!squad.chargeVulnStacks) squad.chargeVulnStacks = 0;
    if (!squad.altarPacts) squad.altarPacts = {};    // V1.69：旧快照补默认值
    if (!squad.lastStandT) squad.lastStandT = 0;
    if (!squad.lastStandUsed) squad.lastStandUsed = false;   // V1.71：背水一战本局仅触发一次（旧档默认未用）
    if (!squad.noShieldT) squad.noShieldT = 0;       // V1.70：背水一战的回盾停滞 / 禁疗计时
    if (!squad.noHealT) squad.noHealT = 0;
    if (!squad.thirstT) squad.thirstT = 0;           // V1.73：饮血体质渴血 / 冷却 / 虚弱计时
    if (!squad.thirstCd) squad.thirstCd = 0;
    if (!squad.weakT) squad.weakT = 0;
    if (!squad.burnT) squad.burnT = 0;               // V1.74：场景负面状态（灼烧 / 霜寒 / 冰冻）
    if (!squad.burnDps) squad.burnDps = 0;
    if (!squad.burnTick) squad.burnTick = 0;
    if (!squad.frostT) squad.frostT = 0;
    if (!squad.frostStacks) squad.frostStacks = 0;
    if (!squad.freezeT) squad.freezeT = 0;
    if (!squad.freezeCd) squad.freezeCd = 0;
    if (!squad.mimicStacks) squad.mimicStacks = 0;        // V1.78：宝箱怪咬伤层数 / 计时
    if (!squad.mimicSlowT) squad.mimicSlowT = 0;
    if (!squad.paralyzeT) squad.paralyzeT = 0;            // V1.79：麻痹 / 内置冷却 / 引雷
    if (!squad.paralyzeCd) squad.paralyzeCd = 0;
    if (!squad.thunderMarkT) squad.thunderMarkT = 0;
    if (!squad.barrageSigil) squad.barrageSigil = 0;      // V1.76：弹幕符印层数 / 计时
    if (!squad.barrageSigilT) squad.barrageSigilT = 0;
    if (squad.altarPacts && squad.altarPacts.grit) {
      // 旧档里已订立的愈战愈勇：按 V1.73 新规则补齐无法获得护盾 / 无敌
      stats.shieldMaxMul = 0;
      squad.shield = 0; squad.shieldMax = 0; stats.invulnDuration = 0;
    }
    wave = s.wave || 1;
    kills = s.kills || 0;
    runCoins = s.runCoins || 0;
    runCoinsEarned = s.runCoinsEarned !== undefined ? (s.runCoinsEarned || 0) : runCoins;   // V1.71：旧档没有累计值就按当前余额兜底
    level = s.level || 1;
    xp = s.xp || 0;
    xpToNext = s.xpToNext || XP_BASE;
    choiceCount = s.choiceCount || 3;
    gameTime = s.gameTime || 0;
    bossKills = s.bossKills || 0;
    bossLevelUpPending = !!s.bossLevelUpPending;
    spawnTimer = s.spawnTimer || 1;
    waveT = s.waveT || 0;
    dividers = s.dividers || [];
    decorations = s.decorations || [];
    terrainCache = null;
    particles = [];
    lightningBolts = [];
    iceSpikes = [];
    petFx = [];
    synZones = [];
    blasts = [];
    scytheFrostFx = [];
    impactFx = [];
    swordSlashes = [];
    swordQiFx = [];
    pendingLightning = [];
    lightningCdT = 0;
    lightningPending = false;
    hitStop = 0;
    banner = { text: '', t: 0 };

    // 修正 JSON 存不下 / 会丢类型的字段
    enemies.forEach(e => { if (!e.skillHit || typeof e.skillHit.has !== 'function') e.skillHit = null; });
    bullets.forEach(b => { if (!b.hit || typeof b.hit.has !== 'function') b.hit = null; });
    // 兼容旧快照：补齐局内能力的类别与新增字段（否则元素类会错吃召唤物加成）
    summons.forEach(s => {
      const def = POWER_DEFS[s.type];
      if (!def) return;
      if (!s.cls) s.cls = def.cls;
      Object.entries(def.init || {}).forEach(([k, v]) => { if (s[k] === undefined) s[k] = v; });
      // 旧版雷电用 chain（链式反应，最多 3）描述额外闪电，迁移到新的 chainLv（1~4 道）
      if (s.type === 'lightning' && s.chain !== undefined && !s.chainLv) s.chainLv = Math.min(4, s.chain);
      // V1.56 / V1.57：镰刀、飞剑的进化 / 协同视觉标记按已获得状态补齐（旧快照没有 evolved / enchant）
      if (s.type === 'scythe') {
        if (appliedIds.has('evo-scythe')) s.evolved = true;
        if (stats.frostScythe) s.enchant = 'frost';
        else if (stats.scytheLightning) s.enchant = 'lightning';
        else if (stats.scytheFire) s.enchant = 'fire';
      } else if (s.type === 'sword') {
        if (appliedIds.has('evo-sword')) s.evolved = true;
        if (stats.frostSword) s.enchant = 'frost';
        else if (stats.swordLightning) s.enchant = 'lightning';
        else if (stats.swordFire) s.enchant = 'fire';
        if (!Array.isArray(s.tempBlades)) s.tempBlades = [];
      }
      refreshSummonMul(s);          // 旧快照的 dmgMul 里带着旧下限，统一重算
    });
    if (pet && pet.baseMul) pet.dmgMul = pet.baseMul * (1 + (pet.dmgAdd || 0));   // 同上
    // V1.54：旧快照没有「局外选定技能」字段 → 用已解锁的技能（旧版三选一的结果）或该宠物第一个技能补齐
    if (pet && !pet.skillChosen) {
      const psk = PET_SKILLS[pet.type] || [];
      pet.skillChosen = psk.some(sk => sk.id === pet.skillPick) ? pet.skillPick : ((psk[0] || {}).id || null);
    }
    obstacles.forEach(o => {
      if (o.type === 'pillar' || o.type === 'tree') { o.hp = Infinity; o.maxHp = Infinity; }
    });
    captureCtx(activePlayer);   // V1.37：读档直接改写了那些全局，同步一次槽位镜像
    return true;
  } catch (e) {
    return false;
  }
}

// 开始游戏：有存档回到上把的暂停界面，没有就开始新局（V1.73：按当前选择的模式取对应存档）
// V1.92：读档失败（存档损坏）→ 丢掉该模式这一份并提示，直接开新局（不再默默失败）
function continueRun(mode) {
  const key = ((mode || meta.mode) === 'endless') ? 'endless' : 'standard';
  const snap = savedRun(key);
  if (!snap) { startGame(); return; }
  if (!restoreRun(snap)) {
    setSavedRun(key, null);
    saveMeta();
    if (typeof showToast === 'function') showToast('上一局存档已损坏，已丢弃并开始新一局');
    startGame();
    return;
  }
  initAudio();
  startMusic();
  applyOrientation();
  setState('playing', { clean: true });
  updateCamera();
  last = performance.now();
  fpsAccum = 0;
  pauseGame();
}

// 一名玩家开局时的 build 数值（V1.37：抽成函数，双人时 P2 也要一份独立的）。
// **新增机制字段时这里和 makePlayer 的注释要一起看** —— 每名玩家各持一份，不能共享。
function defaultStats() {
  return {
    moveSpeed: 1, maxHp: 1,
    bulletDamage: 1, elementalDamage: 1, summonDamage: 1, petDamage: 1,
    pickupRange: 1, invulnDuration: 0, damageTaken: 1, shieldDamageTaken: 1, dodge: 0, bulletKnockback: 0,
    burnDamage: 0,
    gearBurnMul: 1,      // V1.75：装备带来的点燃伤害倍率（炎纹头冠）
    statusDuration: 1,
    vuln: 0, lifesteal: 0, regen: 0, bloodOrb: 0,
    healMul: 1, shieldRegenMul: 1,   // V1.70 血契副作用：治疗效果倍率 / 护盾恢复速度倍率
    shieldMaxMul: 1, shieldRegenDelayMul: 1, gunDamageMul: 1,   // V1.70：护盾获取倍率 / 护盾回复等待倍率 / 枪械伤害倍率（玻璃大炮 · 愈战愈勇）
    // 四线专精（V1.33）：默认无加成
    fireFlat: 0, fireBurnTime: 0,
    lightningMastery: 0, lightningSplashR: 0, lightningSplashPct: 0,
    swordFlat: 0, swordHitCdMul: 1,
    scytheFlat: 0, scytheHitCdMul: 1,
    // 守护线 / 巨人线 / 协同技（V1.35）
    guardianShieldAdd: 0, guardianMove: 0, shieldThornsPct: 0, shieldBurstPct: 0, shieldThornsShieldPct: 0, shieldRegenCut: 0,
    bodyMul: 1,
    frostfire: false, overload: false, swordLightning: false, swordFire: false, scytheLightning: false, scytheFire: false, atomicGuard: false,
    arcShot: false, burnShotgun: false, laserFrost: false, pierceFire: false, frostScythe: false, frostSword: false,
  };
}

// ==================== 双人对战 · 玩家槽位与 build 上下文（V1.37） ====================
// 单人局只有 players[0]（本机）。联机时房主额外持有 players[1] = 客机的整套状态。
//
// **三条硬性约定，改之前先读**：
//
// 1) `squad` / `soldiers` / `squadHp` / `squadMaxHp` / `squadRootedT` / `stats` / `weapons` /
//    `summons` / `pet` / `skills` / `pickCount` / `routePicks` / `appliedIds` / `dmgBonus` /
//    `dmgBase` / `lightningCdT` / `lightningPending` / `hurtBy` / `lastHurt` / `petRunExp`
//    这些全局，**始终代表「当前生效的那个玩家」**，不再等于「本机玩家」。
//    单人局里两者恰好相同，所以老代码照常工作。
//    （后 5 个是 V1.37 补进来的 —— 它们原本是全局单份，双人下会互相干扰：
//      客机打出的雷会卡住房主的雷、两人的受伤混进同一份阵亡原因。）
//
// 2) 每帧按槽位循环：进入某槽位前把它的字段换进全局，跑完恢复（`switchTo`）。
//    这样现有 40+ 个「只认全局」的战斗函数一行都不用改 —— 这是这套设计存在的唯一理由。
//    **单人局 `switchTo(P1)` 是空操作**（`p === activePlayer` 直接返回），因此零开销、零行为变化。
//
// 3) **跨帧 / 跨玩家的延迟效果必须带 owner**（飞行中的子弹、延迟落雷、宠物持续技），
//    命中时用 `withCtx(owner, fn)` 切回主人的上下文再结算。否则 B 打出的子弹会吃 A 的
//    易伤、给 A 回血，命中触发的火球也会用错人的召唤物 —— 静默算错，极难查。
//
// 渲染层不受影响：`render()` 只读全局，本机玩家渲染前把槽位切回自己即可。

let players = [];          // [本机, 客机?]；单人局长度 1。槽位顺序即渲染顺序
let activePlayer = null;   // 当前全局状态属于谁

// 一名玩家「与别人无关」的全部状态。id：0 = 本机 / 1 = 客机。
function makePlayer(id) {
  return {
    id,
    name: '',
    squad: { x: 0, y: 0, shield: 0, shieldMax: 0, shieldRegenTimer: 0, invulnT: 0, invulnCdT: 0, aimAng: -Math.PI / 2, chargeVulnStacks: 0, chargeVulnT: 0, altarPacts: {}, lastStandT: 0, lastStandUsed: false, noShieldT: 0, noHealT: 0, thirstT: 0, thirstCd: 0, weakT: 0, burnT: 0, burnDps: 0, burnTick: 0, frostT: 0, frostStacks: 0, freezeT: 0, freezeCd: 0, barrageSigil: 0, barrageSigilT: 0, mimicStacks: 0, mimicSlowT: 0, paralyzeT: 0, paralyzeCd: 0, thunderMarkT: 0 },
    soldiers: [],
    hp: 0, hpMax: 0,
    rootedT: 0,
    weapons: [], summons: [], pet: null, skills: {},
    stats: defaultStats(),
    dmgBonus: 0, dmgBase: 0,
    pickCount: {}, routePicks: {}, affinity: {}, appliedIds: new Set(),
    // 对局内的「按玩家分」的零散状态（V1.37）：雷电那条线的硬性触发间隔、受伤来源统计、宠物熟练度。
    // 这些原本是全局单份，双人下会互相干扰（客机打出的雷会卡住房主的雷、两人的受伤混进同一份阵亡原因）。
    lightningCdT: 0, lightningPending: false,
    hurtBy: {}, lastHurt: '',
    petRunExp: 0,
    terrainIn: null, terrainTipCd: 0,   // V1.64：当前所在地形 / 进入提示节流
    // 本局「这名玩家打出的伤害 / 它击杀的敌人」（V1.37 结算页按玩家拆）。
    //   **只增不减的累计值，所以直接写槽位、不进全局镜像**（不像 stats / squad 那种「一份状态」）——
    //   这样跨玩家记账不需要 withCtx 切换，也不会互相覆盖。归属规则见 creditPlayer()。
    dmgDealt: 0, killsCount: 0,
    // V1.37：本次升级待选的卡（各自选卡用）。**不要塞进网络快照** —— 卡对象里带 apply 闭包，
    // 序列化不了；客机那边只需要房主抽好的 id + 文案（见 netGuestPick）。
    pendingPick: null,
    pickLeft: 0, pickTotal: 0,   // V1.53：本次升级还可选几张 / 本次一共可选几张（Boss 额外升级多选用）
  };
}

const P1 = makePlayer(0);

// 把当前全局状态存回某个玩家的槽位（引用式，对象身份保持不变 —— `soldier.owner === P1` 因此成立）
function captureCtx(p) {
  if (!p) return;
  p.squad = squad; p.soldiers = soldiers; p.hp = squadHp; p.hpMax = squadMaxHp; p.rootedT = squadRootedT;
  p.weapons = weapons; p.summons = summons; p.pet = pet; p.skills = skills; p.stats = stats;
  p.dmgBonus = dmgBonus; p.dmgBase = dmgBase;
  p.pickCount = pickCount; p.routePicks = routePicks; p.affinity = affinity; p.appliedIds = appliedIds;
  p.lightningCdT = lightningCdT; p.lightningPending = lightningPending;
  p.hurtBy = hurtBy; p.lastHurt = lastHurt; p.petRunExp = petRunExp;
}

function loadCtx(p) {
  squad = p.squad; soldiers = p.soldiers; squadHp = p.hp; squadMaxHp = p.hpMax; squadRootedT = p.rootedT;
  weapons = p.weapons; summons = p.summons; pet = p.pet; skills = p.skills; stats = p.stats;
  dmgBonus = p.dmgBonus; dmgBase = p.dmgBase;
  pickCount = p.pickCount; routePicks = p.routePicks; affinity = p.affinity || {}; appliedIds = p.appliedIds;
  lightningCdT = p.lightningCdT; lightningPending = p.lightningPending;
  hurtBy = p.hurtBy; lastHurt = p.lastHurt; petRunExp = p.petRunExp;
}

// 切换「全局代表谁」。已是目标玩家时是空操作（单人局恒为这条路径）。
function switchTo(p) {
  if (!p || p === activePlayer) return false;
  if (activePlayer) captureCtx(activePlayer);
  loadCtx(p);
  activePlayer = p;
  return true;
}

// 在某个玩家的上下文里执行 fn（跨玩家边界的唯一入口：命中结算、按 owner 扣血等）
function withCtx(p, fn) {
  if (!p || p === activePlayer) return fn();
  const prev = activePlayer;
  switchTo(p);
  try { return fn(); } finally { switchTo(prev); }
}

// 小兵 / 子弹 / 特效上的 owner 是**玩家 id**；这里解析回玩家对象。
// 解析不到（单人局的旧快照、或该玩家已离场）一律退回 P1，绝不返回 undefined。
function playerOf(s) { return (s && players[s.owner]) || P1; }
function idOfActive() { return activePlayer ? activePlayer.id : 0; }

// 给某位玩家记一笔「这一击算谁的」。归属规则（V1.37 结算页按玩家拆）：
//   · **直击 / 召唤物 / 宠物 / 子弹** —— 这些都在 `withCtx(那名玩家, …)` 里跑（见 update 的两个相位、
//     以及 updateBullets / updatePetFx 按 owner 推进），所以「当前生效玩家」就是出手的人。
//   · **DoT（点燃 / 割裂）** —— 在世界相位（updateEnemies）按 dt 结算、那时没有上下文，
//     所以由施加者记在敌人身上（`e.burnBy` / `e.bleedBy`，见 applyBurn / applyBleed），记账时显式传进来。
//   解析不到就退回 P1（与 playerOf 同一口径）—— 单人局恒为 P1，双人下极少数无主来源算在房主头上。
function creditPlayer(id, dmg, killed) {
  const p = players[id] || P1;
  if (!p) return;
  if (dmg > 0) p.dmgDealt += dmg;
  if (killed) p.killsCount++;
}

// 结算页要的那份「按玩家拆的战绩」（房主侧实测；客机侧由房主随 run:end 下发）
function playerStats() {
  return players.map(p => ({ id: p.id, name: p.name || '', d: Math.round(p.dmgDealt), k: p.killsCount }));
}

// 取某个玩家的字段。**当前生效玩家的存储就是那些全局变量本身** —— 直接改全局的地方
// （reset / restoreRun）不会回头同步对象字段，所以对 activePlayer 一律走全局，避免读到陈旧值。
function soldiersOf(p) { return p === activePlayer ? soldiers : p.soldiers; }
function squadOf(p) { return p === activePlayer ? squad : p.squad; }
function hpOf(p) { return p === activePlayer ? squadHp : p.hp; }

// 跨全部玩家找最近的小兵（敌人索敌、范围伤害都从这里进）
function nearestSoldier(x, y) {
  let best = null, bd = Infinity;
  for (const p of players) {
    for (const s of soldiersOf(p)) {
      const d = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
  }
  return best;
}

// 半径内是否有**任意玩家**的小兵（V1.37 双人）：返回第一个命中的，用于扣血与特效定位。
// 判半径要用**那名玩家自己的**体型（`bodyR()` 读当前上下文的 stats.bodyMul），所以逐个切上下文取。
// 单人局走快路径，与改动前完全等价。
function anySoldierIn(x, y, r) {
  if (players.length <= 1) return soldiers.find(s => Math.hypot(s.x - x, s.y - y) < r + bodyR()) || null;
  for (const p of players) {
    const arr = soldiersOf(p);
    if (!arr.length) continue;
    const br = withCtx(p, () => bodyR());
    for (const s of arr) if (Math.hypot(s.x - x, s.y - y) < r + br) return s;
  }
  return null;
}

// 跨全部玩家遍历小兵（站位分离、敌弹命中这类「对每个兵都过一遍」的地方用）
function forEachSoldierAll(fn) {
  for (const p of players) {
    for (const s of soldiersOf(p)) if (fn(s, p) === false) return;
  }
}

// 造一名「队友」玩家（槽位 1）。两个入口共用：
//   · 联机开局时由房主调用（netHostGo）—— 客机的整套状态就挂在这里；
//   · 回归台 / 调试里直接调用，用于在不联机的情况下验证「两名玩家各自独立」。
// `loadout` = 这名队友的**局外配置**（客机上报过来的那份，见 buildLoadout / sanitizeLoadout）；
//   不传就用房主自己那份（回归台与「队友没上报」时的兜底，等价于 V1.37 之前的行为）。
function coopSpawnLocalAlly(loadout) {
  if (players.length > 1) return players[1];
  const p2 = makePlayer(1);
  p2.squad = {
    x: Math.min(WORLD.w - 40, squad.x + 120), y: squad.y + 70,
    shield: 0, shieldMax: 0, shieldRegenTimer: 0, invulnT: 0, invulnCdT: 0, aimAng: -Math.PI / 2,
    altarPacts: {}, lastStandT: 0, lastStandUsed: false, noShieldT: 0, noHealT: 0, thirstT: 0, thirstCd: 0, weakT: 0,
    burnT: 0, burnDps: 0, burnTick: 0, frostT: 0, frostStacks: 0, freezeT: 0, freezeCd: 0,
    mimicStacks: 0, mimicSlowT: 0, paralyzeT: 0, paralyzeCd: 0, thunderMarkT: 0,
  };
  p2.skills = { slow: { owned: false, cd: 0, cdMax: SKILL_DEFS.slow.cd, duration: SKILL_DEFS.slow.duration } };
  players.push(p2);
  // 在 P2 自己的上下文里落地它的局外配置、再造小兵 ——
  //   顺序不能反：`stats.maxHp` 是血池上限的来源（`soldierMaxHp()`），先造兵的话兵是按默认血池生出来的。
  const prev = activePlayer;
  switchTo(p2);
  try {
    applyLoadout(loadout || buildLoadout());
    for (let i = 0; i < CFG.soldierCount; i++) addSoldier();
  } finally {
    switchTo(prev);
  }
  return p2;
}

// ==================== 局外配置（装备 · 武器词条 · 宠物）的落地与传递（V1.37） ====================
// 为什么要有这一层：装备（主属性 + 随机词条）、出战武器的专属词条、宠物养成，原本都直接读**本机**的
//   `meta`，且只在 `reset()` 里写给本机玩家。双人局的队友槽位是房主现造的 —— 客机不带一份自己的配置
//   上来，它这一局就只有房主那把裸武器：没有词条、没有宠物（实测只有房主约 71% 的输出，而「双人难度
//   放大」那个 2.0 倍是按双方对等定的）。
//
// 传的是**算好的结果**（`gearBuff()` / `weaponBuff()` / `petBonus()` 的产物），不是装备 id 列表：
//   · 房主不必重跑那三套逻辑 —— 它们都直接读全局 `meta`，替别人算就得临时换掉全局 `meta`，风险更大；
//   · 宠物的养成数据顺带整个带过来，房主不必伪造一份 `meta.petDev[...]`（`petDev()` 会在房主的存档里
//     凭空建一条记录，那是实打实的副作用）。
// 代价是远端那份要**按白名单核对**（`sanitizeLoadout()`）—— 一条畸形广播不能把房主那局打崩。
const LOADOUT_WB_TPL = { dmg: 0, rate: 0, speed: 0, range: 0, pierce: 0, count: 0 };
const LOADOUT_PB_TPL = {
  star: 1, lv: 1, dmgMul: 1, rateMul: 1, extraShots: 0, rangeMul: 1, hitHeal: 0, killShield: 0,
  burnMul: 1, burnTimeMul: 1, igniteSpread: false, skillCdMul: 1, stunMul: 1, slowTimeMul: 1, freezeTimeMul: 1,
};

// 本机侧：把「我现在的局外配置」算成一份纯数据（可 JSON 序列化）
function buildLoadout() {
  const petId = (meta.equipped.pet && meta.equipped.pet !== 'none') ? meta.equipped.pet : null;
  if (!petId) return { weapon: meta.equipped.weapon, gb: gearBuff(), wb: weaponBuff(), pet: null };
  const d = petDev(petId);
  return {
    weapon: meta.equipped.weapon, gb: gearBuff(), wb: weaponBuff(),
    pet: Object.assign({ type: petId, star: d.star, lv: d.lv, chosen: petChosenSkill(petId) }, petBonus(petId)),
  };
}

// 把一份局外配置落地到**当前上下文**（stats / dmgBonus / dmgBase / weapons / pet）。
// `reset()` 与 `coopSpawnLocalAlly()` 共用它 —— 单人局走的就是原来那段代码，行为一行没变。
function applyLoadout(lo) {
  const gb = lo.gb;
  const gm = gb.dmgMul;
  dmgBonus = { bullet: 0, ele: 0, summon: 0, pet: 0 };
  dmgBase = {
    bullet: gb.damageDealt * (1 + gm.bullet),
    ele:    gb.damageDealt * (1 + gm.ele),
    summon: gb.damageDealt * (1 + gm.summon),
    pet:    gb.damageDealt * (1 + gm.pet),
  };
  recalcDamage();
  stats.damageTaken = gb.damageTaken;
  stats.shieldDamageTaken = gb.shieldDamageTaken;   // 「有护盾时受伤 ×0.6」这类主属性
  stats.bloodOrb = gb.bloodOrb;                     // 血珠
  stats.regen = gb.regen;                           // 回血宝珠 + 「再生」词条
  stats.maxHp = gb.maxHp;                           // 生命药剂 / 布衣 / 龙鳞甲 + 「健壮」词条
  stats.moveSpeed = gb.moveSpeed;
  stats.pickupRange = gb.pickupRange;
  stats.invulnDuration = gb.invulnDuration;         // 急救包 + 「坚韧」词条
  stats.lifesteal = gb.lifesteal;                   // 嗜血符 + 「吸血」词条
  stats.vuln = 0;
  stats.vulnGear = gb.vulnGear;        // 「破甲」词条：独立乘区
  stats.sunder = gb.sunder;            // 「裂甲」词条：对带护盾的敌人加伤
  stats.thorns = gb.thorns;            // 「荆棘」词条 / 荆棘图腾：受伤时反伤
  stats.gearBurnMul = gb.burnMul || 1; // V1.75 炎纹头冠：点燃伤害倍率（applyBurn 内乘）
  stats.statusDuration = gb.statusDur || 1;   // V1.75 霜纹头冠：异常持续时间倍率（重置后写入，卡牌再乘）
  gearXpMul = gb.xpMul;
  gearCoinMul = gb.coinMul;
  gearRerollBonus = gb.reroll;
  squad.shieldMax += gb.shieldMax;                              // 守护徽记 / 铁甲 + 「壁垒」词条
  squad.shield = squad.shieldMax;

  // 携带武器 + 武器专属词条（V1.31：伤害 / 射速 / 弹速 / 射程 / 穿透 / 弹丸，都只作用在这把武器上）
  // 注意取的是**刚加进来的这一把**（`weapons[len - 1]`），不是 `weapons[0]` —— 队友槽位可能是复用来的。
  if (lo.weapon) {
    addWeapon(lo.weapon);
    const w0 = weapons[weapons.length - 1];
    const wb = lo.wb;
    if (w0) {
      w0.dmgMul *= 1 + wb.dmg;
      w0.rateMul *= 1 + wb.rate;
      w0.speedMul *= 1 + wb.speed;
      w0.rangeMul = (w0.rangeMul || 1) * (1 + wb.range);
      w0.pierce = (w0.pierce || 0) + wb.pierce;
      w0.extraCount = (w0.extraCount || 0) + wb.count;
    }
  }
  if (gb.pierce) weapons.forEach(w => { w.pierce = (w.pierce || 0) + gb.pierce; });   // 「破势」词条：子弹穿透 +1

  // 宠物（唯一）：把局外养成（等级 / 升星 / 天赋树 / 词条）折算成局内基础值
  if (lo.pet) {
    const pb = lo.pet;
    const sk = {};
    Object.entries(pb.skills || {}).forEach(([id, s]) => { sk[id] = { lv: s.lv, cdMul: s.cdMul, power: s.power, cd: 1.5 }; });
    pet = {
      type: pb.type, dmgMul: pb.dmgMul, dmgAdd: 0, rateMul: pb.rateMul, shootCd: 0,
      baseMul: pb.dmgMul, baseRate: pb.rateMul, extraShots: pb.extraShots, rangeMul: pb.rangeMul,
      hitHeal: pb.hitHeal, killShield: pb.killShield, burnMul: pb.burnMul, burnTimeMul: pb.burnTimeMul,
      igniteSpread: pb.igniteSpread, skills: sk, skillMods: {}, energy: 0,
      // V1.54：局外先选定技能（skillChosen），局内抽到解锁卡后才写入 skillPick
      skillChosen: pb.chosen || ((PET_SKILLS[pb.type] || [])[0] || {}).id || null,
      skillPick: null, skillName: '',
      stunMul: pb.stunMul, slowTimeMul: pb.slowTimeMul, freezeTimeMul: pb.freezeTimeMul,
      star: pb.star, lv: pb.lv, flashT: 0,
    };
  } else {
    pet = null;
  }
  petRunExp = 0;
}

// 网络边界：按模板递归重建远端数据 —— 数字取数字、布尔取布尔、对象按模板的键逐个过，
// 类型不对一律退回模板值（多出来的键直接丢掉）。畸形数据不会漏进 `applyLoadout()`。
function mergeShape(tpl, raw) {
  if (typeof tpl === 'boolean') return !!raw;
  if (tpl && typeof tpl === 'object') {
    const out = {};
    Object.keys(tpl).forEach(k => { out[k] = mergeShape(tpl[k], (raw && typeof raw === 'object') ? raw[k] : undefined); });
    return out;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : tpl;
}

// 队友上报的局外配置（`netPeerLoadout`）。返回 null = 这份数据不能用，调用方退回「用房主自己的配置」。
function sanitizeLoadout(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw.pet && typeof raw.pet === 'object' ? raw.pet : null;
  const petType = (body && PET_DEFS[body.type]) ? body.type : null;
  let pet = null;
  if (petType) {
    const tpl = Object.assign({ skills: {} }, LOADOUT_PB_TPL);
    (PET_SKILLS[petType] || []).forEach(sk => { tpl.skills[sk.id] = { lv: 0, cdMul: 1, power: 1 }; });
    pet = mergeShape(tpl, body);
    pet.type = petType;                    // `type` 是字符串、不进 mergeShape（它只核对数字 / 布尔 / 对象）
    const petSkills = PET_SKILLS[petType] || [];
    pet.chosen = petSkills.some(sk => sk.id === body.chosen) ? body.chosen : (petSkills[0] ? petSkills[0].id : null);
  }
  return {
    weapon: WEAPON_DEFS[raw.weapon] ? raw.weapon : null,
    gb: mergeShape(blankGearBuff(), raw.gb),
    wb: mergeShape(LOADOUT_WB_TPL, raw.wb),
    pet,
  };
}

function reset(seed) {
  seedRun(seed);      // 新对局：重掷本局种子（随机流从零开始，种子随存档写进 meta.run.seed）；传 seed 可复现同一局
  runMode = modeSelectable(meta.mode) ? meta.mode : 'standard';   // V1.32：本局模式（未解锁的无尽模式一律退回标准）
  // V1.81 七咒之戒：解锁后按局外选择拷贝本局诅咒（未解锁一律不生效；已进行的存档由快照自带）
  runRingCurses = ringUnlocked(meta) ? ringCursesOf(meta) : [];
  squad = { x: WORLD.w / 2, y: WORLD.h / 2, tx: WORLD.w / 2, ty: WORLD.h / 2, moving: false, shield: 0, shieldMax: 0, shieldRegenTimer: 0, invulnT: 0, invulnCdT: 0, aimAng: -Math.PI / 2, netT: 0, rootImmuneT: 0, cageT: 0, cageTick: 0, ironGuardCd: 0, petGuardCd: 0, chargeVulnStacks: 0, chargeVulnT: 0, altarPacts: {}, lastStandT: 0, lastStandUsed: false, noShieldT: 0, noHealT: 0, thirstT: 0, thirstCd: 0, weakT: 0, burnT: 0, burnDps: 0, burnTick: 0, frostT: 0, frostStacks: 0, freezeT: 0, freezeCd: 0, barrageSigil: 0, barrageSigilT: 0, mimicStacks: 0, mimicSlowT: 0, paralyzeT: 0, paralyzeCd: 0, thunderMarkT: 0 };   // V1.62：铁壁霰弹 / 宠物守护 内置冷却；V1.67：冲锋者易伤层数 / 计时；V1.69：血契 / 背水一战（V1.70 补禁疗 / 回盾停滞计时；V1.71 背水一战改为本局仅一次；V1.73 饮血体质渴血 / 虚弱计时；V1.74 场景负面状态：灼烧 / 霜寒 / 冰冻；V1.79：麻痹 / 引雷）
  soldiers = [];
  squadHp = 0;
  squadMaxHp = 0;
  weapons = [];
  summons = [];
  pet = null;
  enemies = [];
  bullets = [];
  enemyBullets = [];
  enemyStrikes = [];
  bombs = [];
  drops = [];
  chests = [];
  tombs = [];
  cages = [];
  cageQis = [];
  tombSeq = 0;
  inTombDmg = 0;
  scytheKillDepth = 0;
  particles = [];
  lightningBolts = [];
  iceSpikes = [];
    petFx = [];
    synZones = [];
    blasts = [];
    scytheFrostFx = [];
    impactFx = [];
    swordSlashes = [];
    swordQiFx = [];
    pendingLightning = [];
    lightningCdT = 0;
    lightningPending = false;
    hitStop = 0;
    obstacles = [];
  vines = [];
  squadRootedT = 0;
  stats = defaultStats();
  camera = { x: 0, y: 0 };
  bossArena = null;
  wave = 1;
  kills = 0;
  runCoins = 0;
  runCoinsEarned = 0;   // V1.71：赏金猎人按「本局累计获得金币」结算
  level = 1;
  xp = 0;
  xpToNext = XP_BASE;
  choiceCount = 3;
  gameTime = 0;
  bossKills = 0;
  bossLevelUpPending = false;
  spawnTimer = 1;
  waveT = 0;
  // 首局引导（V1.35）：没引导过就这次走一遍；结算页的「本局学到的机制」也在这里清空
  guideStep = 0;
  guideMoved = 0;
  guideOn = !meta.guide.done;
  runLearned = [];
  hurtBy = {};             // 死亡原因统计也按局清零
  lastHurt = '';
  eliteIntroDone = false;  // 第一次精英怪的登场提示每局重播一次
  resumeT = 0;             // 新对局不带走上一局的续玩倒计时
  bossDrop = null;
  bossDropDone = false;    // 首王出场演出每局播一次（V1.31）
  siteEvent = null;        // V1.69：局内商人 / 鲜血祭坛事件点
  siteSeq = 0;
  merchantHire = null;
  enemyStrikes = [];
  bombs = [];
  netEliteKills = 0;
  hiddenBossState = null;
  hiddenBossActive = false;
  hiddenBossDone = false;
  hiddenReviveUsed = false;
  hiddenGrowT = 0;
  forestBlessing = false;
  treeSpiritBless = false;
  forestBlessed = false;
  forestAllies = [];
  ruinShots = [];
  ruinSeeds = [];
  aimMode = 'nearest';     // 目标优先级每局回到默认（V1.31）
  devResetTransient();     // 调试：新对局把「无敌 / 秒杀 / 冻结波次 / 速度」恢复默认，避免带进正常游玩

  // 双人对战（V1.37）：重建玩家槽位。单人局就是 [P1]；联机时由握手流程再补上 P2。
  // 先把 activePlayer 指到 P1，下面的 addSoldier() / addWeapon() 才知道新兵属于谁。
  players = [P1];
  activePlayer = P1;
  P1.pendingPick = null; P1.pickLeft = 0; P1.pickTotal = 0;    // 新对局不留上一局的待选（P1 是复用对象，会跨局带过来）
  P1.dmgDealt = 0; P1.killsCount = 0;   // 战绩同样清零（客机那条 P2 是新 makePlayer 造的，本来就是 0）
  P1.treeSpiritTickT = 0;
  P1.terrainIn = null; P1.terrainTipCd = 0;

  // 应用局外装备（V1.31：武器 / 护甲 / 饰品 ×2 的**主属性** + **随机词条**）+ 宠物。
  // 这一段与「队友槽位」共用 `applyLoadout()`（见上）—— 双人局里客机那份是自己的配置，
  // 单人局就是本机这份，行为与改动前完全一致。
  pickCount = {};
  applyLoadout(buildLoadout());

  dividers = [];
  const dn = 2 + Math.floor(rngWorld() * 2);
  for (let i = 0; i < dn; i++) dividers.push(rngWorld() * WORLD.h);

  for (let i = 0; i < CFG.soldierCount; i++) addSoldier();

  initDecorations();
  initObstacles();
  terrainTickT = 0;
  sceneId = 'forest'; sceneFadeFrom = 'forest'; sceneFadeT = 0;   // V1.74：新局从暮色森林开始
  sceneRollChance = SCENE_CFG.baseChance; sceneShiftCount = 0; sceneLastShiftWave = -999;
  // V1.84 场景事件：新局无事件、第 12 波起可掷
  sceneEventId = ''; sceneEventT = 0; sceneEventDur = 0; sceneEventLastWave = -999;
  sceneEventNextWave = SCENE_EVENT_CFG.fromWave; sceneEventStrikeT = 1.0;
  // V1.79 短时天气：新局从无天气开始；V1.83 改为每波独立随机（第 8 波起开始掷，无固定排期）
  weatherId = ''; weatherT = 0; weatherDur = 0; weatherLastWave = -999;
  weatherNextWave = WEATHER_CFG.fromWave;
  weatherWindAng = 0; weatherWindT = 0; weatherStrikeT = 0; weatherZoneT = 0; weatherMobT = 0;
  weatherZones = [];
  initTerrains();   // V1.64：地形（独立种子派生，不消耗世界 / 战斗随机流）
  spawnMimicChests();   // V1.78：每局 1~2 个伪装宝箱（独立派生随机，不污染其他随机流）

  // 主动技能 / 重掷 / 已获升级
  skills = {
    slow: { owned: false, cd: 0, cdMax: SKILL_DEFS.slow.cd, duration: SKILL_DEFS.slow.duration },
  };
  enemySlowT = 0;
  slowFxT = 0;
  appliedIds = new Set();
  routePicks = {};
  affinity = {};
  rerollLeft = 3 + (gearRerollBonus || 0);   // 基础 3 次 + 装备「灵巧」词条
  lastRunAutosaveAt = performance.now();     // 新局先等满一个自动保存周期
  updateCamera();

  // 开局这一通全局写入之后，把 P1 的槽位同步一次（P1 的存储就是这些全局变量的镜像）
  captureCtx(P1);
}

// ==================== 输入 ====================
// 输入框（登录 / 注册 / 开发者口令）里不拦截快捷键，否则输密码时会误触暂停、选卡等
function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

// 键盘快捷键。返回 true 表示这次按键被快捷键消费掉。
//   卡牌面板（升级 / 首领奖励）：1~6 直接选第 N 张；升级面板另有 R 重掷
//   对局中：Esc / P 暂停、Q 时缓
//   暂停中：Esc / P / 回车 / 空格 继续
//   结算中：R / 回车 再来一局
function handleHotkey(e) {
  const k = e.key.toLowerCase();
  // 开发者模式：` / F1 开关局内调试面板（对局内外都可以切，方便快速对照）
  if (devModeOn() && (k === '`' || k === 'f1')) { toggleDevHud(); return true; }
  if (state === 'upgrade' || state === 'bossreward') {
    const idx = '123456'.indexOf(e.key);
    if (idx >= 0) {
      if (state === 'upgrade') {
        if (upgrades[idx]) applyUpgrade(upgrades[idx].id);
      } else if (bossRewardOptions[idx]) {
        pickBossReward(bossRewardOptions[idx]);
      }
      return true;   // 超出卡数也吃掉按键，避免落回移动键
    }
    if (k === 'r' && state === 'upgrade') { rerollUpgrades(); return true; }
    return false;
  }
  if (state === 'paused') {
    if (k === 'escape' || k === 'p' || k === 'enter' || k === ' ') { resumeGame(); return true; }
    return false;
  }
  if (state === 'gameover') {
    if (k === 'r' || k === 'enter') { startGame(); return true; }
    return false;
  }
  if (state === 'playing') {
    if (k === 'escape' || k === 'p') { pauseGame(); return true; }
    if (k === 'q') { useSkill('slow'); return true; }
    if (k === 'tab') { cycleAimMode(); return true; }     // 切换自动攻击目标优先级（V1.31）
  }
  return false;
}

window.addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  initAudio();
  if (isTypingTarget(e.target)) return;
  if (handleHotkey(e)) e.preventDefault();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function screenPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (W / rect.width),
    y: (e.clientY - rect.top) * (H / rect.height),
  };
}

canvas.addEventListener('pointerdown', e => {
  initAudio();
  if (state !== 'playing') return;
  const p = screenPoint(e);
  joystick.active = true;
  joystick.ox = p.x; joystick.oy = p.y;
  joystick.dx = 0; joystick.dy = 0;
  joystick.id = e.pointerId;
});
canvas.addEventListener('pointermove', e => {
  if (state !== 'playing' || !joystick.active || e.pointerId !== joystick.id) return;
  const p = screenPoint(e);
  let dx = p.x - joystick.ox, dy = p.y - joystick.oy;
  const len = Math.hypot(dx, dy);
  const max = 50;
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  joystick.dx = dx; joystick.dy = dy;
});
canvas.addEventListener('pointerup', e => { if (e.pointerId === joystick.id) joystick.active = false; });
canvas.addEventListener('pointercancel', () => { joystick.active = false; });

// ==================== 更新逻辑 ====================
// 边界视角（V1.35）：镜头允许**在四边越界**一小段（0.3 × 可视范围，且不超过 300 世界像素）。
//   旧版把镜头严格夹在世界内，贴到边缘时角色会被顶到屏幕最角落、被边角 UI（摇杆 / 技能键 / HUD）挡住视野；
//   越界后角色始终留在屏幕中央区（约 30% ~ 70%），代价是边缘外露出一条深色「世界之外」的边框。
const CAM_OVERSCAN = 0.3;
const CAM_OVERSCAN_MAX = 300;
function updateCamera() {
  const ox = Math.min(viewW() * CAM_OVERSCAN, CAM_OVERSCAN_MAX);
  const oy = Math.min(viewH() * CAM_OVERSCAN, CAM_OVERSCAN_MAX);
  camera.x = Math.max(-ox, Math.min(WORLD.w - viewW() + ox, squad.x - viewW() / 2));
  camera.y = Math.max(-oy, Math.min(WORLD.h - viewH() + oy, squad.y - viewH() / 2));
}

// 本机的移动意图（单位向量）。键盘与虚拟摇杆合在一处 —— `updateSquad` 与联机的输入上行共用它，
// 保证「客机自己按的手感」与「房主看到客机怎么走」完全同源。
function joyVec() {
  let mx = 0, my = 0;
  if (keys['a'] || keys['arrowleft']) mx -= 1;
  if (keys['d'] || keys['arrowright']) mx += 1;
  if (keys['w'] || keys['arrowup']) my -= 1;
  if (keys['s'] || keys['arrowdown']) my += 1;
  // 虚拟摇杆（保留 WASD）
  if (joystick.active && (joystick.dx || joystick.dy)) {
    const jl = Math.hypot(joystick.dx, joystick.dy);
    if (jl > 8) { mx += joystick.dx / jl; my += joystick.dy / jl; }
  }
  const l = Math.hypot(mx, my);
  if (l > 1) { mx /= l; my /= l; }
  return { x: mx, y: my };
}

function updateSquad(dt) {
  if (squadRootedT > 0) squadRootedT = Math.max(0, squadRootedT - dt);
  if ((squad.netT || 0) > 0) squad.netT = Math.max(0, squad.netT - dt);
  if ((squad.rootImmuneT || 0) > 0) squad.rootImmuneT = Math.max(0, squad.rootImmuneT - dt);
  if ((squad.cageT || 0) > 0) squad.cageT = Math.max(0, squad.cageT - dt);   // V1.51：被树困住的持续时间

  // 输入（V1.37）：槽位 0 是本机，读键盘 / 摇杆；其余槽位（联机时 = 客机）读 remoteInput，
  // 那份意图由联机通道下行（见 netOn 的 'in'）。
  let mx = 0, my = 0;
  if (!activePlayer || activePlayer.id === 0) {
    const v = joyVec();
    mx = v.x; my = v.y;
  } else {
    mx = remoteInput.x; my = remoteInput.y;
  }

  if (squadRootedT > 0) { mx = 0; my = 0; }   // 被藤蔓 / 网缠住时无法移动
  if ((squad.freezeT || 0) > 0) { mx = 0; my = 0; }   // V1.74：被冻住时无法移动
  if ((squad.paralyzeT || 0) > 0) { mx = 0; my = 0; }   // V1.79：被雷电麻痹时停顿（0.35s）
  squad.moving = !!(mx || my);                 // V1.63：供表现层画移动扬尘（只读）
  if (mx || my) squad.mvAng = Math.atan2(my, mx);

  if (mx || my) {
    const l = Math.hypot(mx, my);
    const dx = mx / l, dy = my / l;
    let step = moveSpeed() * terrainPlayerMoveMul() * playerSlowMul() * weatherPlayerMoveMul() * dt;   // V1.64：泥沼 / 浅水减速；V1.74：霜寒减速；V1.77：按脚底落点判定地形；V1.79：暴风雪
    // V1.86：顶着怪物走改为「有阻力」—— 减速而不是被生硬弹回；体型越大越容易把怪顶开
    const resist = squadContactResist(dx, dy);
    if (resist > 0) step *= (1 - resist);
    squad.x += dx * step;
    squad.y += dy * step;
    // 首局引导第 1 步：累计走出一小段就算「会移动了」
    if (guideOn && guideStep === 0) {
      guideMoved += step;
      if (guideMoved > 90) { learnTag('移动：WASD / 方向键 / 拖动屏幕'); guideAdvance('move'); }
    }
  }

  // 枪口朝向（V1.35）：只在**武器射程内**取靶 —— 与 updateWeapons 真正开火的目标同一口径，
  // 避免「枪死盯着打不到的优先目标、子弹却打身边的敌人」的错位感。
  // 射程内没有目标时：移动则朝移动方向，静止则保持上一帧朝向。
  const wAim = weapons[0];
  const wAimDef = wAim && WEAPON_DEFS[wAim.type];
  const aimT = wAimDef ? pickTarget(squad.x, squad.y, playerWeaponRange(wAim, wAimDef)) : null;
  if (aimT) squad.aimAng = Math.atan2(aimT.y - squad.y, aimT.x - squad.x);
  else if (mx || my) squad.aimAng = Math.atan2(my, mx);

  resolveObstacleCollision(squad, S.soldierR);   // 木桶 / 箱子 / 石柱 / 树木阻挡
  clampToBossArena(squad, 0);                    // 首领战中禁止走出竞技场
  squad.x = Math.max(S.soldierR, Math.min(WORLD.w - S.soldierR, squad.x));
  squad.y = Math.max(S.soldierR, Math.min(WORLD.h - S.soldierR, squad.y));
  // V1.37：镜头不在这里更新了 —— 双人时这个函数会对两名玩家各跑一遍，而镜头只能跟**本机**，
  // 所以改成由 update() 在玩家循环之后统一算一次（见 updateCamera 的调用处）。
}

function updateShield(dt) {
  if (squad.shieldMax <= 0 || stats.shieldMaxMul === 0) return;
  if (squad.shieldRegenTimer > 0) {
    squad.shieldRegenTimer -= dt;
  } else if (squad.shield < squad.shieldMax) {
    // V1.70/71 血契副作用：背水一战触发后 3 秒不回盾；玻璃大炮护盾恢复速度 -25%（V1.91 放宽）
    if ((squad.noShieldT || 0) > 0) return;
    // V1.79 酸雨虚弱：酸池内护盾恢复 -40%
    const acidShield = acidWeakOn() ? 1 - WEATHER_CFG.acid.weakShield : 1;
    squad.shield = Math.min(squad.shieldMax, squad.shield + CFG.shieldRegenRate * (stats.shieldRegenMul || 1) * acidShield * ringHealMul() * dt);   // V1.81 蚀咒：护盾恢复 -40%
  }
}

function formationOffset(i, n) {
  const perRow = 4;
  const row = Math.floor(i / perRow);
  const col = i % perRow;
  const inRow = Math.min(n - row * perRow, perRow);
  const startX = -(inRow - 1) * S.spacing / 2;
  return { ox: startX + col * S.spacing, oy: -row * S.spacing };
}

function nearestEnemy(x, y, maxDist) {
  let best = null, bd = maxDist * maxDist;
  for (const e of enemies) {
    if (e.dead) continue;     // V1.54：被击杀的敌人（同帧还没被清掉）不再当作目标，否则分裂弹会瞄准尸体
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

// ==================== 自动攻击的目标优先级（V1.31） ====================
// 默认仍是「最近」，但可切换到「最强 / 首领优先 / 精英优先」。
// 起因：解除波次限制后小怪数量爆炸且移速快，「最近」会把火力全吸在小怪上，
//       弹幕者那类躲在后排的 Boss 永远吃不到输出。
const AIM_MODES = [
  { id: 'nearest', name: '最近' },
  { id: 'strong',  name: '最强' },
  { id: 'boss',    name: '首领优先' },
  { id: 'elite',   name: '精英优先' },
];
// 「优先」档的权重表：先按权重挑大档，同档再比距离（权重差乘 1e9，远到足够压过距离项）
const AIM_WEIGHT = {
  boss:  { boss: 8, elite: 3, treant: 2 },
  elite: { elite: 8, boss: 3, treant: 2 },
};
let aimMode = 'nearest';

function aimModeName() {
  const m = AIM_MODES.find(x => x.id === aimMode);
  return m ? m.name : AIM_MODES[0].name;
}
function cycleAimMode() {
  const i = AIM_MODES.findIndex(x => x.id === aimMode);
  aimMode = AIM_MODES[(i + 1) % AIM_MODES.length].id;
  syncAimButton();
}
// V1.65 UI：统一线性图标（瞄准按钮 = 准星 + 档位名；技能按钮 = 沙漏 + 名称 / 冷却秒数）
function aimBtnHtml(label) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg><span>' + label + '</span>';
}
function setAimButtonText(btn, label) {
  if (!btn) return;
  if (btn.dataset.txt !== label) { btn.dataset.txt = label; btn.innerHTML = aimBtnHtml(label); }
}
function syncAimButton() {
  const btn = document.getElementById('btn-aim');
  if (btn) setAimButtonText(btn, aimModeName());
}

// V1.55「最强」档：按怪物类型分档（首领 > 精英 > 高级怪 > 小怪），同档再比强度（血量上限）与距离。
//   小怪 = 近战 / 远程小兵（grunt / fast / ranged）；高级怪 = 其余特殊怪（盾兵 / 炸弹兵 / 猎人 / 治疗 / 召唤 / 树怪）；
//   精英 = elite（含织网者 / 增益者）；首领 = boss。
function enemyAimTier(e) {
  const t = e && e.type;
  if (t === 'boss') return 3;
  const wm = WEATHER_MOB_CFG[t];
  if (wm) return wm.elite ? 2 : 0;   // V1.79 天气元素：精英按精英档、普通按小怪档
  if (t === 'elite' || t === 'mimic') return 2;   // V1.78：宝箱怪按精英档索敌
  return (t === 'grunt' || t === 'fast' || t === 'ranged'
    || t === 'ember_wisp' || t === 'ember_spitter' || t === 'frost_wolf' || t === 'ice_archer') ? 0 : 1;
}

// 取自动攻击目标：近战/远程 / 宠物 / 飞剑 / 连锁弹跳 / 分裂弹等**所有自动索敌**都走这一处，
// 保证切了档位（最近 / 最强 / 首领优先 / 精英优先）立刻生效。exclude 用于弹跳 / 分裂排除已命中目标。
function pickTargetExcept(x, y, maxDist, exclude) {
  if (aimMode === 'nearest') {
    let best = null, bd = maxDist * maxDist;
    for (const e of enemies) {
      if (e.dead || (exclude && exclude.has(e))) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  const md = maxDist * maxDist;
  let best = null, bestScore = -Infinity;
  let bestTier = -1, bestHp = -1, bestD2 = Infinity;
  for (const e of enemies) {
    if (e.dead || (exclude && exclude.has(e))) continue;
    const d2 = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d2 > md) continue;
    if (aimMode === 'strong') {
      const tier = enemyAimTier(e);
      const hp = e.maxHp || 0;
      if (tier > bestTier
        || (tier === bestTier && (hp > bestHp || (hp === bestHp && d2 < bestD2)))) {
        bestTier = tier; bestHp = hp; bestD2 = d2; best = e;
      }
      continue;
    }
    const score = ((AIM_WEIGHT[aimMode] || {})[e.type] || 0) * 1e9 - d2;
    if (score > bestScore) { bestScore = score; best = e; }
  }
  return best;
}
function pickTarget(x, y, maxDist) { return pickTargetExcept(x, y, maxDist, null); }
// V1.75：按当前瞄准档位依次取多个目标（冰刺 / 多目标技能用）
function pickTargetList(x, y, maxDist, count) {
  const out = [], seen = new Set();
  for (let i = 0; i < count; i++) {
    const t = pickTargetExcept(x, y, maxDist, seen);
    if (!t) break;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function updateSoldiers(dt) {
  soldiers.forEach((s, i) => {
    const off = formationOffset(i, soldiers.length);
    const tx = squad.x + off.ox;
    const ty = squad.y + off.oy;
    s.x += (tx - s.x) * Math.min(1, dt * 10);
    s.y += (ty - s.y) * Math.min(1, dt * 10);
    resolveObstacleCollision(s, S.soldierR * 0.85);
  });
  if (squad.invulnT > 0) squad.invulnT = Math.max(0, squad.invulnT - dt);
  if (squad.invulnCdT > 0) squad.invulnCdT = Math.max(0, squad.invulnCdT - dt);
}


// 主动技能与宠物技能 已搬到 js/skills.js

// ==================== 状态与抗性（V1.10） ====================
// 点燃 / 减速 / 冰冻三类**各自独立**计时抗性：施加成功即进入抗性，抗性期间免疫同类施加。
// 抗性时长：普通 0.5s、精英 1.0s、Boss 1.5s。点燃与减速不可叠加（覆盖式），
// 只有「爆裂」的额外点燃层可单独叠加。
const BURN_DPS = 6;                                   // 火焰附魔的点燃基础伤害（每秒）
const BURN_TIME = 3;                                  // 火焰附魔点燃持续（V1.23：2s → 3s）
const FROST_MUL = 0.6;                                // 霜冻附魔减速后的移速倍率（= 减速 40%）
const FROST_TIME = 2;                                 // 霜冻附魔减速持续（V1.23：1s → 2s）
const FREEZE_TIME = 3;                                // 冻伤的冰冻持续
const ENCH_FIRE_CHANCE = [0.10, 0.25, 0.40, 0.60];    // 火焰附魔 1~4 层
const ENCH_FROST_CHANCE = [0.10, 0.20, 0.35, 0.50];   // 霜冻附魔 1~4 层
const SEVERE_BURN = [0.10, 0.20, 0.35, 0.50];         // 严重灼伤：点燃伤害加成（覆盖式）
const FROSTBITE_CHANCE = [0.10, 0.20, 0.35, 0.50];    // 冻伤：冰冻概率（覆盖式）
const FROSTBITE_HP = [0.05, 0.10, 0.15, 0.25];        // 冻伤：扣除当前生命（精英 5% / Boss 1%）
const BLAST_RADIUS = 70, BLAST_HP = 0.05;             // 爆裂：范围与按生命上限的百分比伤害
const WINTER_RADIUS = 90, WINTER_HP = 0.25;           // 凛冬：同上

// ===== 召唤物质变链（V1.22）：镰刀「出血斩杀」 / 飞剑「剑印剑气」 =====
// 结构照搬附魔线：基础卡可叠 4 层 → 进阶卡（需先选基础卡）可叠 4 层 → 一次性大招（需先选进阶卡）
const BLEED_TIME = 3;                                   // 割裂持续（每次命中刷新）
const SCYTHE_BLEED_CHANCE = [0.20, 0.35, 0.50, 0.70];   // 割裂 1~4 层：命中触发概率
const SCYTHE_BLEED_PCT = [0.35, 0.70, 1.05, 1.40];      // 割裂每秒伤害 = 镰刀单次伤害 × 该比例（V1.91：0.5/1/1.5/2 → 全部 -30%）
const SCYTHE_REAP_DMG = [0.18, 0.30, 0.42, 0.55];       // 噬魂 1~4 层：对被割裂目标的额外伤害（V1.91：20/35/50/70% → 18/30/42/55%）
const SCYTHE_REAP_LEECH = [0.02, 0.04, 0.06, 0.08];     // 噬魂：命中被割裂目标的吸血比例（V1.91：3/5/7/10% → 2/4/6/8%）
const EXECUTE_HP = 0.15;                                // 死神降临：处决线（生命低于上限的该比例）
const EXECUTE_HEAVY_HP = 0.06;                          // 精英 / Boss 在处决线以下改吃「生命上限 6%」的伤害
const EXECUTE_CD = 2;                                   // 同一敌人两次处决判定的最小间隔
const SWORD_MARK_TIME = 3;                              // 剑印持续
const SWORD_MARK_CHANCE = [0.20, 0.35, 0.50, 0.70];     // 剑印 1~4 层：命中触发概率
const SWORD_MARK_VULN = [0.08, 0.14, 0.20, 0.28];       // 被剑印标记的敌人受到的伤害 +N%（与嗜血同类加算）
const SWORD_QI_RADIUS = 70;                             // 剑气溅射半径
const SWORD_QI_PCT = [0.25, 0.40, 0.55, 0.75];          // 剑气：溅射伤害 = 本次斩击伤害 × 该比例（最多波及 4 名）
// V1.56 剑冢改版：阵亡爆发降低（80px / 8% → 60px / 5%），并改为「留冢 + 自身震荡 + 组合囚笼」
const TOMB_RADIUS = 60, TOMB_HP = 0.05;
const SWORD_TOMB = {
  life: 6, max: 6, hp: 120,                  // 剑冢寿命 6s / 同屏上限 6 / 血量 120（笼内敌人与 Boss 可击碎）
  spawnChance: 0.35,                         // 带印敌人阵亡时留下剑冢的概率
  linkDist: 180, minCount: 3, minArea: 300,  // V1.73：成笼相邻距离 130 → 180（扩大组合范围，大剑冢再按体型额外加距离）
  mergeDist: 58,                             // V1.73：剑冢扎堆时合体成更大剑冢的距离
  mergeShockAdd: 0.80,                       // 每融合 1 个：震荡伤害 +80%
  mergeRadiusAdd: 0.20,                      // 每融合 1 个：震荡半径 +20%（与更大体型匹配）
  cageDur: 3, tickSec: 0.5,                  // 组合囚笼基础持续 3s，每 0.5s 结算一次
  extraDmgMul: 0.10, extraDur: 0.5,          // V1.56b：每多 1 个剑冢（第 4 个起）囚笼伤害 +10%、持续时间 +0.5s
  slashPct: 0.25,                            // 无协同：每次发射剑气的伤害 = 飞剑单次伤害 × 25%
  qiSpeed: 520, qiR: 10, qiLife: 1.6, qiMaxSpawn: 3,   // 囚笼内反弹的剑气：速度 / 判定半径 / 寿命 / 每跳最多发射数
  qiMaxBounce: 2, qiBounceMul: 0.6,          // 剑气最多反弹 2 次，每次反弹后伤害 ×0.6
  lightningPct: 0.25,                        // 金雷竹剑持续落雷 = lightningBoltDamage(25%)
  fireTickDps: BURN_DPS * 2, cageBurnTime: 1, // 火焰刀持续挂焰伤害 = 2 × 基础点燃 dps（可与点燃叠加，离开后留存 1s）
  shockR: 50, shockSec: 1, shockPct: 0.10,   // 每冢低伤震荡：每 1s 对 50px 内造成飞剑单次伤害的 10%
  siegeDps: 10, bossSmashCd: 1.2,            // 笼内每只敌人每秒对剑冢 10 伤害；Boss 每 1.2s 击碎一个剑冢
};
function tombStack(t) { return Math.max(1, (t && t.stack) || 1); }
function tombRadiusOf(t) { return 13 + 4 * (tombStack(t) - 1); }
function tombShockMul(t) { return 1 + SWORD_TOMB.mergeShockAdd * (tombStack(t) - 1); }
function tombShockRadius(t) { return SWORD_TOMB.shockR * (1 + SWORD_TOMB.mergeRadiusAdd * (tombStack(t) - 1)); }
function tombLinkRange(a, b) { return SWORD_TOMB.linkDist + (tombRadiusOf(a) - 13) + (tombRadiusOf(b) - 13); }
let burstDepth = 0;                                   // 死亡爆炸递归深度（>0 时不再触发，防连锁）
let thornsDepth = 0;                                  // 装备「荆棘」反伤的递归深度（反伤再引发受伤时不再触发）
const THORNS_RADIUS = 90;                             // 「荆棘」反伤半径

// ===== 四线「专精」（V1.33）：火焰 / 雷电 / 飞剑 / 镰刀各一条**三段纯数值成长** =====
// 与「质变链」的分工：质变链是**概率触发的机制**（割裂 / 剑印 / 冻伤），专精是**确定的数值成长**。
// 前面所有伤害都是「基础值 × 倍率」，专精补的是**固定值直接加在基础伤害上**（加完再吃该线原有乘区，
// 所以中期不会失效）；三段给的是**累计值**，卡面显示的也是「这次选完之后的累计值」。
const FIRE_MASTERY_DMG = [3, 6, 12];                 // 火焰专精：固定火焰伤害（加到点燃的每秒基础值上）
const FIRE_MASTERY_TIME = [0.3, 0.8, 1.5];           // 火焰专精：点燃时长 +N 秒
const LIGHTNING_MASTERY_DMG = [0.10, 0.20, 0.35];    // 闪电专精：闪电伤害 +10% / +20% / +35%
const LIGHTNING_SPLASH_R = [90, 130, 180];           // 闪电专精：落雷范围伤害的半径（第 1 段就开出范围）
const LIGHTNING_SPLASH_PCT = [0.30, 0.45, 0.60];     // 闪电专精：范围伤害 = 本次雷击伤害 × 该比例
const SWORD_MASTERY_DMG = [3, 7, 12];                // 飞剑专精：固定伤害（V1.53 加强：2/5/9 → 3/7/12）
const SWORD_MASTERY_CD = [0.10, 0.18, 0.28];         // 飞剑专精：命中冷却 -10% / -18% / -28%（V1.53 加强：8/15/25 → 10/18/28）
const SCYTHE_MASTERY_DMG = [2, 5, 9];                // 镰刀专精：固定伤害
const SCYTHE_MASTERY_CD = [0.08, 0.15, 0.25];        // 镰刀专精：命中冷却 -8% / -15% / -25%

// ===== 嗜血（V1.89：削弱易伤特质并设上限）=====
const BLOODTHIRST_MAX = 5;                           // 最多选 5 次
const BLOODTHIRST_VULN = 0.10;                       // 每层易伤 +10%（旧 20%）
const BLOODTHIRST_LEECH = 0.01;                      // 每层吸血 +1%

// ===== 守护线（V1.35）：护盾 → 守护 → 盾反 → 坚定守护，四级严格前置 =====
const SHIELD_CARD_MAX = 4;                           // V1.61：「护盾 +20」最多选 4 次（原无上限）
const GUARDIAN_SHIELD = [5, 15, 30];                 // 守护：护盾上限 +N（累计值）
const GUARDIAN_MOVE = [0.05, 0.10, 0.15];            // 守护：拥有护盾时移速 +N%（累计值）
const SHIELD_THORNS = [0.10, 0.25, 0.40];            // 盾反：护盾激活时受击反弹伤害的比例（受击原始伤害）
const SHIELD_BURST = [0.40, 0.50, 0.70];             // 盾反：护盾被击穿时炸开的伤害比例
const SHIELD_THORNS_SHIELD = [0.08, 0.12, 0.16];     // V1.88：盾反护盾值加成 —— 反伤 / 炸盾追加「当前护盾上限 × 8% / 12% / 16%」的伤害（逐级成长；V1.87 误做成护盾上限成长已改回）
const SHIELD_BURST_R = 70;                           // 盾反：炸开半径
const SHIELD_BURST_KNOCK = 240;                      // 盾反：炸开击退初速（与镰刀击退同级）
const STEADY_CUT = [0.2, 0.5, 1.0];                  // 坚定守护：护盾恢复冷却 -N 秒
const ATOMIC_BURST_R = 150;                          // 原子守护：护盾破裂时的大范围半径

// 护盾恢复延迟（受「坚定守护」削减，最低 0.5s；V1.70 血契「愈战愈勇」再乘 shieldRegenDelayMul）
function shieldRegenDelay() { return Math.max(0.5, (CFG.shieldRegenDelay - (stats.shieldRegenCut || 0)) * (stats.shieldRegenDelayMul || 1)); }
// 受伤碰撞体积倍率（巨人线：体型影响被命中的判定半径）
function bodyMul() { return stats.bodyMul || 1; }
function bodyR() { return S.soldierR * bodyMul(); }

function statusResistTime(e) {
  return e.type === 'boss' ? 1.5 : (e.type === 'elite' ? 1.0 : 0.5);
}
// 已选层数（上限 4）；爆裂 / 凛冬这类一次性卡用 > 0 判断是否拥有
function cardLv(id) { return Math.min(4, pickCount[id] || 0); }

// 异常元素效果的持续时间倍率（「元素亲和」+35%）；抗性计时不受它影响
function statusDur() { return stats.statusDuration || 1; }

// 点燃：不可叠加（覆盖旧层），受抗性拦截；Boss 元素效果减半
function applyBurn(e, burnDps, burnTime) {
  if (!(burnDps > 0)) return false;
  if (enemyElemImmune(e, 'fire')) return false;   // V1.75：火系小怪免疫火伤
  if (e.resistBurnT > 0) return false;
  const f = e.type === 'boss' ? 0.5 : 1;
  // V1.33「火焰专精」：固定伤害加在**基础值**上（加完再吃点燃的百分比乘区，中期不失效），
  // 时长同理加在基础时长上（再吃「元素亲和」的 statusDur）。注意点燃是**施加瞬间的快照**，
  // 所以后天拿到的专精只对之后新挂上的点燃生效。
  e.burnDps = (burnDps + (stats.fireFlat || 0)) * (1 + (stats.burnDamage || 0)) * stats.elementalDamage * f * sceneElemDmgMul('fire') * (stats.gearBurnMul || 1);
  e.burnT = ((burnTime || BURN_TIME) + (stats.fireBurnTime || 0)) * f * statusDur() * sceneElemTimeMul('fire');
  e.resistBurnT = statusResistTime(e);
  e.burnBy = idOfActive();     // 记账用：DoT 在世界相位结算，得先记住「是谁挂上去的」
  // V1.78 霜牙领主被动「霜甲融化」：被点燃时移速 -15% 持续 2s（内置冷却 4s），给火系 Build 反制窗口
  if (e.type === 'boss' && e.kind === 'frost_lord' && !((e.sbMeltCd || 0) > 0)) {
    e.sbMeltCd = 4;
    e.sbMeltT = 2;
    spawnFloatText(e.x, e.y - e.r - 22, '霜甲融化', '#ffb347');
  }
  return true;
}

// 爆裂的额外点燃层：单独叠加、无视抗性（即卡面写的「双倍点燃伤害」）
function pushBurnStacks(e, n) {
  if (enemyElemImmune(e, 'fire')) return;
  const f = e.type === 'boss' ? 0.5 : 1;
  const dps = BURN_DPS * (1 + (stats.burnDamage || 0)) * stats.elementalDamage * f * sceneElemDmgMul('fire') * (stats.gearBurnMul || 1);
  if (!e.burnExtra) e.burnExtra = [];
  for (let i = 0; i < n; i++) e.burnExtra.push({ dps, t: BURN_TIME * f * statusDur() * sceneElemTimeMul('fire') });
  e.burnBy = idOfActive();     // 记账用（额外层也走同一位施加者）
}

// 当前点燃总伤害（主层 + 爆裂的额外层）
function burnTotalDps(e) {
  let d = (e.burnT > 0 && e.burnDps > 0) ? e.burnDps : 0;
  if (e.burnExtra) for (const b of e.burnExtra) d += b.dps;
  return d;
}

// ===== 镰刀：割裂 / 斩杀（V1.22） =====
// 割裂是 DoT：覆盖式刷新（不叠层），伤害直接快照「镰刀单次伤害 × 比例」，Boss 减半（与点燃一致）。
// 不给抗性——镰刀命中频率高，割裂本来就是要靠投资把它顶成常驻。
function applyBleed(e, dps, time) {
  if (!(dps > 0)) return false;
  const f = e.type === 'boss' ? 0.5 : 1;
  e.bleedDps = dps * f;
  e.bleedT = time || BLEED_TIME;
  e.bleedBy = idOfActive();    // 记账用（割裂同样是世界相位结算的 DoT）
  return true;
}

// 死神降临：被割裂的目标进入处决线后，镰刀掠过直接斩落。
// 普通怪直接处决；精英 / Boss 改为额外吃一次「生命上限 6%」的伤害（同样不进任何伤害乘区），
// 同一敌人 2s 内只判一次，避免多把镰刀在同一帧反复结算。
function tryExecute(e) {
  if (cardLv('scythe-execute') <= 0) return false;
  if (e.dead) return false;
  if ((e.bleedT || 0) <= 0) return false;
  if (e.hp > e.maxHp * EXECUTE_HP) return false;
  if ((e.execT || 0) > gameTime - EXECUTE_CD) return false;
  e.execT = gameTime;
  if (e.type === 'boss' || e.type === 'elite') {
    const dmg = e.maxHp * EXECUTE_HEAVY_HP;
    e.hp -= dmg;
    creditPlayer(idOfActive(), dmg, false);      // 结算页战绩（处决伤害也不走 hitEnemy）
    spawnDamageNumber(e.x, e.y - e.r - 10, dmg, '#ff6b6b');
    spawnFloatText(e.x, e.y - e.r - 26, '死神降临', '#ff8080');
    if (e.hp <= 0) killEnemy(e);
  } else {
    creditPlayer(idOfActive(), e.hp, false);     // 处决普通怪：把它剩下的血量记进战绩
    spawnDamageNumber(e.x, e.y - e.r - 10, 9999, '#ffffff', true);   // V1.59：处决提示统一显示白色 9999!
    spawnFloatText(e.x, e.y - e.r - 28, '处决', '#ff6b6b');
    spawnParticles(e.x, e.y, '#ff6b6b', 12);
    e.hp = 0;
    killEnemy(e);
  }
  return true;
}

// V1.57 灵魂收割：只有「镰刀击杀」才给镰刀的灵魂计数 +1（进化 · 死神镰刀）。
// 记在镰刀召唤物的 souls 上（随存档 / 快照保存）；按玩家 id 切上下文，双人下也记在出手者身上。
function creditScytheSoul(pid) {
  const p = players[pid] || players[0] || activePlayer;
  if (!p) return;
  withCtx(p, () => {
    const s = getSummon('scythe');
    if (s && s.evolved) s.souls = (s.souls || 0) + 1;
  });
}

// 进化 · 死神镰刀（V1.56）：每次攻击 1% 概率直接秒杀敌人（精英同样秒杀），Boss 改为受到生命上限 10% 的伤害。
// 秒杀 / Boss 伤害均不进任何伤害乘区（与「死神降临」同一口径），并记入当前生效玩家的战绩。
function tryEvoScytheReap(e) {
  if (!e || e.dead || e.hp <= 0) return false;
  if (rngCombat() >= EVO_SCYTHE_KILL_CHANCE) return false;
  if (e.type === 'boss') {
    const dmg = e.maxHp * EVO_SCYTHE_BOSS_HP;
    e.hp -= dmg;
    creditPlayer(idOfActive(), dmg, false);
    spawnDamageNumber(e.x, e.y - e.r - 10, dmg, '#efb4d6');
    spawnFloatText(e.x, e.y - e.r - 26, '死神收割', '#efb4d6');
    if (e.hp <= 0) killEnemy(e);
  } else {
    creditPlayer(idOfActive(), e.hp, false);     // 秒杀：把剩余血量记进战绩
    spawnFloatText(e.x, e.y - e.r - 16, '死神收割', '#efb4d6');
    spawnParticles(e.x, e.y, '#efb4d6', 14);
    e.hp = 0;
    killEnemy(e);
  }
  return true;
}

// ===== 飞剑：剑印 / 剑气 / 剑冢（V1.22） =====
// 剑印：命中时按概率留印，被标记的敌人受到的伤害提高（在 hitEnemy 的加算区里结算）
function rollSwordMark(e) {
  const lv = cardLv('sword-mark');
  if (lv <= 0 || e.dead) return;
  if (rngCombat() < SWORD_MARK_CHANCE[lv - 1]) e.markT = SWORD_MARK_TIME;
}

// 剑气：斩击命中时向四周溅射，对附近其他敌人造成本次伤害的一部分（最多波及 4 名，避免怪群爆炸）
function swordQi(src, dmg) {
  const lv = cardLv('sword-qi');
  if (lv <= 0 || !src || src.dead) return;
  const pct = SWORD_QI_PCT[lv - 1];
  let n = 0;
  for (const o of enemies) {
    if (o === src || o.dead || o.hp <= 0) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > SWORD_QI_RADIUS + o.r) continue;
    hitEnemy(o, dmg * pct, 0, 0);
    rollSwordMark(o);
    if (++n >= 4) break;
  }
  if (n > 0) {
    spawnParticles(src.x, src.y, '#dff3ff', 6);
    // V1.73：剑气溅射表现 —— 以命中点为中心的青色月牙扩散环 + 放射剑光
    swordQiFx.push({ x: src.x, y: src.y, r: SWORD_QI_RADIUS * (0.6 + 0.05 * lv), seed: rngFx() * 6.283, t: 0.24, life: 0.24, expiresAt: performance.now() + 240 });
    if (swordQiFx.length > 40) swordQiFx.shift();
  }
}

// 剑冢：带剑印的敌人阵亡时原地落下一柄幻影剑，对范围内敌人造成其生命上限的伤害并重新挂印；
//   V1.56：爆发降低（60px / 5%），并有概率在原地留下剑冢（留冢→同簇 ≥3 个成笼）。
function tombBurst(src) {
  spawnBlast(src.x, src.y, TOMB_RADIUS);
  spawnParticles(src.x, src.y, '#dff3ff', 14);
  sfxExplode();
  for (const o of enemies) {
    if (o.dead || o === src) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > TOMB_RADIUS + o.r) continue;
    hitEnemy(o, o.maxHp * TOMB_HP, 0, 0);
    if (!o.dead) o.markT = SWORD_MARK_TIME;
  }
  // 剑冢伤害（震荡 / 囚笼 / 爆发连锁）导致的击杀不再留冢，避免无限续笼
  if (inTombDmg <= 0 && rngCombat() < SWORD_TOMB.spawnChance) spawnTomb(src.x, src.y, idOfActive());
}

// ===== 剑冢 · 震荡 / 囚笼（V1.56 改版） =====
function signedPolyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  lo.pop(); up.pop();
  const hull = lo.concat(up);
  return signedPolyArea(hull) < 0 ? hull.reverse() : hull;   // 统一为逆时针（内部恒在边左侧）
}
function polyArea(poly) {
  return Math.abs(signedPolyArea(poly));
}
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}
function tombByTid(tid) {
  for (const t of tombs) if (t.tid === tid && !t.dead) return t;
  return null;
}
// 囚笼规模加成：3 个为基准；第 4 个起每多 1 个伤害 +10%、持续时间 +0.5s（同屏上限 6 → 最多 +30% / +1.5s）
function cageBonusMul(n) { return 1 + Math.max(0, (n || 0) - SWORD_TOMB.minCount) * SWORD_TOMB.extraDmgMul; }
function cageDurFor(n) { return SWORD_TOMB.cageDur + Math.max(0, (n || 0) - SWORD_TOMB.minCount) * SWORD_TOMB.extraDur; }
function swordSingleHitDmg() {
  const s = getSummon('sword');
  if (!s) return 0;
  return (SUMMON_DEFS.sword.dmg + (stats.swordFlat || 0)) * s.dmgMul * powerBaseDamage(s);
}
function tombCageKind(owner) {
  const p = players[owner] || activePlayer;
  return withCtx(p, () => (stats.frostSword ? 'frost' : (stats.swordLightning ? 'lightning' : (stats.swordFire ? 'fire' : 'slash'))));
}
function ownerHasFrostSword(owner) {
  const p = players[owner] || activePlayer;
  if (!p) return false;
  return p === activePlayer ? !!stats.frostSword : !!(p.stats && p.stats.frostSword);
}
function spawnTomb(x, y, owner) {
  const own = owner === undefined ? idOfActive() : owner;
  // V1.73：多个剑冢距离较近时合体成更大的剑冢（大剑冢也能继续吸收后来者）；每融合 1 个震荡伤害 +80%
  let host = null, hd = Infinity;
  for (const o of tombs) {
    if (o.dead || o.owner !== own) continue;
    const dist = Math.hypot(o.x - x, o.y - y);
    if (dist <= SWORD_TOMB.mergeDist + (tombRadiusOf(o) - 13) && dist < hd) { hd = dist; host = o; }
  }
  if (host) {
    host.stack = tombStack(host) + 1;
    host.r = tombRadiusOf(host);
    host.maxHp = SWORD_TOMB.hp * (1 + 0.4 * (host.stack - 1));
    host.hp = Math.min(host.maxHp, host.hp + SWORD_TOMB.hp * 0.4);
    host.life = Math.max(host.life, SWORD_TOMB.life);
    host.mergeFx = 0.35;
    spawnParticles(x, y, '#bfe8ff', 10);
    spawnParticles(host.x, host.y, '#dff3ff', 8);
    spawnFloatText(host.x, host.y - 30, '剑冢合体 ×' + host.stack, '#dff3ff');
    return host;
  }
  const t = {
    tid: ++tombSeq, x, y, r: 13, hp: SWORD_TOMB.hp, maxHp: SWORD_TOMB.hp,
    life: SWORD_TOMB.life, shockT: SWORD_TOMB.shockSec, shockFx: 0,
    frostTickT: 0,
    used: false, owner: own, stack: 1, mergeFx: 0,
  };
  tombs.push(t);
  while (tombs.length > SWORD_TOMB.max) { const old = tombs.shift(); old.dead = true; }
  spawnParticles(x, y, '#bfe8ff', 12);
  spawnFloatText(x, y - 18, '剑冢', '#bfe8ff');
  return t;
}
function damageTomb(t, dmg) {
  if (!t || t.dead) return;
  t.hp -= dmg;
  if (t.hp <= 0) {
    t.dead = true;
    spawnParticles(t.x, t.y, '#bfe8ff', 14);
    spawnFloatText(t.x, t.y - 18, '剑冢破碎', '#bfe8ff');
    spawnTombSword(t.x, t.y, t.owner);     // V1.57 万剑归宗：被击碎的剑冢也会化为飞剑
  }
}
// V1.57 万剑归宗 · 万剑：剑冢消失（到期 / 被击碎）后化为飞剑继续攻击 10s。
//   · 伤害 ×0.5；不触发剑印 / 剑气 / 协同等技能效果（updateSword 里按 b.tmp 分支）
//   · 击杀不产生新剑冢（updateSword 用 inTombDmg 护栏包住命中结算）
//   · 仅当该玩家已进化「万剑归宗」（sword 召唤物 s.evolved）时触发；同时最多 TOMB_SWORD.max 柄，超出顶掉最旧的
function spawnTombSword(x, y, owner) {
  const p = players[owner === undefined ? idOfActive() : owner] || P1;
  if (!p) return false;
  return withCtx(p, () => {
    const sw = getSummon('sword');
    if (!sw || !sw.evolved) return false;
    if (!sw.tempBlades) sw.tempBlades = [];
    if (sw.tempBlades.length >= TOMB_SWORD.max) {
      const old = sw.tempBlades.shift();
      if (old) spawnParticles(old.x, old.y, '#bfe8ff', 6);
    }
    sw.tempBlades.push({
      x, y, ang: -Math.PI / 2, cool: 0, tgt: null, last: null, bob: (sw.orbitAng || 0) * 3,
      exit: 0, spd: 0, hot: false, hitSet: [], guardT: 0,
      tmp: true, life: TOMB_SWORD.life, maxLife: TOMB_SWORD.life,
    });
    spawnParticles(x, y, '#dff3ff', 12);
    spawnFloatText(x, y - 18, '万剑', '#dff3ff');
    return true;
  });
}
function nearestTombTo(x, y, maxD, owner, members) {
  let best = null, bd = maxD === undefined ? Infinity : maxD;
  for (const t of tombs) {
    if (t.dead) continue;
    if (owner !== undefined && t.owner !== owner) continue;
    if (members && members.indexOf(t.tid) < 0) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= bd) { bd = d; best = t; }
  }
  return best;
}
function pruneTombsAndCages() {
  tombs = tombs.filter(t => !t.dead);
  for (const c of cages) {
    if (c.dead) continue;
    const kept = c.members.filter(tid => !!tombByTid(tid));
    if (kept.length < SWORD_TOMB.minCount) { c.dead = true; continue; }
    if (kept.length !== c.members.length) {
      c.members = kept;
      const poly = convexHull(kept.map(tid => { const t = tombByTid(tid); return { x: t.x, y: t.y }; }));
      if (poly.length < 3 || polyArea(poly) < SWORD_TOMB.minArea) { c.dead = true; continue; }
      c.poly = poly;
      c.weight = kept.reduce((s, tid) => s + tombStack(tombByTid(tid)), 0);
      c.bonusMul = cageBonusMul(c.weight);   // 被击碎后规模加成按剩余成员（含合体层数）回落
    }
  }
  cages = cages.filter(c => !c.dead);
}
// 火焰刀·焰伤害：单独一条与点燃并存的火伤层（追加到 burnExtra，标记 cage；可与主点燃 / 爆裂额外层叠加）
function applyCageBurn(e, dps, time) {
  if (!(dps > 0)) return;
  if (!e.burnExtra) e.burnExtra = [];
  let entry = null;
  for (const b of e.burnExtra) { if (b.cage) { entry = b; break; } }
  if (entry) { entry.dps = dps; entry.t = time; }
  else e.burnExtra.push({ dps, t: time, cage: true });
  e.burnBy = idOfActive();
}
// 剑气弹射：伤害随反弹次数衰减（每次反弹 ×0.6）
function cageQiHitDmg(base, bounces) { return base * Math.pow(SWORD_TOMB.qiBounceMul, bounces || 0); }
// 无协同：每跳向笼内最多 3 个不同敌人各发射一枚可反弹的剑气
function spawnCageQis(c) {
  const inside = [];
  for (const e of enemies) if (!e.dead && e.hp > 0 && pointInPoly(e.x, e.y, c.poly)) inside.push(e);
  if (!inside.length) return;
  const dmg = swordSingleHitDmg() * SWORD_TOMB.slashPct * (c.bonusMul || 1);
  if (!(dmg > 0)) return;
  const members = c.members.map(tid => tombByTid(tid)).filter(Boolean);
  const pool = inside.slice();
  const n = Math.min(pool.length, SWORD_TOMB.qiMaxSpawn);
  for (let i = 0; i < n; i++) {
    const tgt = pool.splice(Math.floor(rngCombat() * pool.length), 1)[0];
    let src = null, sd = Infinity;
    for (const m of members) {
      const dd = Math.hypot(m.x - tgt.x, m.y - tgt.y);
      if (dd < sd) { sd = dd; src = m; }
    }
    const sx = src ? src.x : c.poly[0].x, sy = src ? src.y : c.poly[0].y;
    const ang = Math.atan2(tgt.y - sy, tgt.x - sx);
    cageQis.push({
      x: sx, y: sy, vx: Math.cos(ang) * SWORD_TOMB.qiSpeed, vy: Math.sin(ang) * SWORD_TOMB.qiSpeed,
      dmg, bounces: 0, hit: new Set(), cage: c, owner: c.owner, life: SWORD_TOMB.qiLife,
    });
  }
}
// 凸包边界反弹：内部在边左侧 → 找越界最严重的边，按外侧法线反射
function reflectQiOnPoly(q, poly) {
  const s = signedPolyArea(poly) >= 0 ? 1 : -1;
  let worst = 0, best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const cr = s * (ex * (q.y - a.y) - ey * (q.x - a.x));
    if (cr < worst) { worst = cr; best = { ex, ey }; }
  }
  if (!best) return false;
  const len = Math.hypot(best.ex, best.ey) || 1;
  const nx = s * best.ey / len, ny = -s * best.ex / len;
  const dot = q.vx * nx + q.vy * ny;
  if (dot > 0) { q.vx -= 2 * dot * nx; q.vy -= 2 * dot * ny; }
  return true;
}
function updateCageQis(dt) {
  if (!cageQis.length) return;
  cageQis = cageQis.filter(q => q.cage && !q.cage.dead && q.cage.t > 0 && cages.indexOf(q.cage) >= 0);
  if (!cageQis.length) return;
  const steps = Math.max(1, Math.ceil(dt / 0.05));
  const h = dt / steps;
  for (const q of cageQis) {
    q.life -= dt;
    if (q.life <= 0) { q.dead = true; continue; }
    const owner = players[q.owner] || activePlayer;
    withCtx(owner, () => {
      for (let s = 0; s < steps && !q.dead; s++) {
        const ox = q.x, oy = q.y;
        q.x += q.vx * h; q.y += q.vy * h;
        if (!pointInPoly(q.x, q.y, q.cage.poly)) {
          if (q.bounces >= SWORD_TOMB.qiMaxBounce) { q.dead = true; break; }
          reflectQiOnPoly(q, q.cage.poly);
          q.bounces++;
          q.x = ox; q.y = oy;
        }
        for (const e of enemies.slice()) {
          if (e.dead || e.hp <= 0 || q.hit.has(e)) continue;
          if (Math.hypot(e.x - q.x, e.y - q.y) > SWORD_TOMB.qiR + e.r) continue;
          q.hit.add(e);
          inTombDmg++;
          try { hitEnemy(e, cageQiHitDmg(q.dmg, q.bounces), 0, 0); rollSwordMark(e); } finally { inTombDmg--; }
          if (q.dead) break;
        }
      }
    });
  }
  cageQis = cageQis.filter(q => !q.dead);
}
function cageTick(c) {
  const owner = players[c.owner] || activePlayer;
  withCtx(owner, () => {
    const bonus = c.bonusMul || 1;
    // V1.79b 寒霜剑冢：笼内敌人持续减速标记 + 每 0.5s 霜寒
    if (stats.frostSword) {
      for (const e of enemies.slice()) {
        if (e.dead || e.hp <= 0) continue;
        if (!pointInPoly(e.x, e.y, c.poly)) continue;
        e.frostTombT = 0.18;
        tryApplyFrost(e, FROST_SWORD_CFG.slowMul, FROST_SWORD_CFG.frostTime);
      }
    }
    if (c.kind === 'slash' || c.kind === 'frost') { spawnCageQis(c); return; }
    if (c.kind === 'lightning') {
      // 金雷竹剑：持续对笼内敌人落雷；走 strikeEnemy，因此有闪电范围伤害时会照常溅射，
      //   且不调用 triggerLightning / 不碰 lightningCdT / lightningPending，与原本的闪电不冲突
      const dmg = lightningBoltDamage(SWORD_TOMB.lightningPct) * bonus;
      if (!(dmg > 0)) return;
      const hit = new Set();
      for (const e of enemies.slice()) {
        if (e.dead || e.hp <= 0) continue;
        if (!pointInPoly(e.x, e.y, c.poly)) continue;
        inTombDmg++;
        try { strikeEnemy(e, dmg, hit); rollSwordMark(e); } finally { inTombDmg--; }
      }
      return;
    }
    if (c.kind === 'fire') {
      // 火焰刀：持续挂上与点燃叠加的焰伤害（burnExtra 的独立 cage 层）
      const dps = (SWORD_TOMB.fireTickDps + (stats.fireFlat || 0)) * (1 + (stats.burnDamage || 0)) * stats.elementalDamage * bonus * sceneFireDmgMul();
      if (!(dps > 0)) return;
      for (const e of enemies.slice()) {
        if (e.dead || e.hp <= 0) continue;
        if (!pointInPoly(e.x, e.y, c.poly)) continue;
        applyCageBurn(e, dps * (e.type === 'boss' ? 0.5 : 1), SWORD_TOMB.cageBurnTime);
        rollSwordMark(e);   // 焰伤害每 0.5s 判定一次剑印（不随 DoT 每帧判定）
      }
    }
  });
}
function updateTombs(dt) {
  if (!tombs.length && !cages.length) { if (cageQis.length) cageQis = []; return; }
  // 寿命衰减
  for (const t of tombs) {
    t.life -= dt;
    if (t.life <= 0) {
      t.dead = true;
      spawnParticles(t.x, t.y, '#8fb8cc', 8);
      spawnTombSword(t.x, t.y, t.owner);   // V1.57 万剑归宗：剑冢到期后化为飞剑
    }
    if (t.shockFx > 0) t.shockFx = Math.max(0, t.shockFx - dt);
    if (t.mergeFx > 0) t.mergeFx = Math.max(0, t.mergeFx - dt);
  }
  pruneTombsAndCages();
  if (!tombs.length && !cages.length) { cageQis = []; return; }

  // V1.79b 寒霜剑冢：剑冢震荡圈内的敌人持续移速 ×0.75，每 0.5s 叠霜寒
  for (const t of tombs) {
    if (!ownerHasFrostSword(t.owner)) continue;
    const sr = tombShockRadius(t);
    for (const e of enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - t.x, e.y - t.y) <= sr + e.r) e.frostTombT = 0.18;
    }
    t.frostTickT = (t.frostTickT || 0) - dt;
    if (t.frostTickT <= 0) {
      t.frostTickT += FROST_SWORD_CFG.tick;
      const fOwner = players[t.owner] || activePlayer;
      withCtx(fOwner, () => {
        if (!stats.frostSword) return;
        for (const e of enemies.slice()) {
          if (e.dead || e.hp <= 0) continue;
          if (Math.hypot(e.x - t.x, e.y - t.y) > sr + e.r) continue;
          tryApplyFrost(e, FROST_SWORD_CFG.slowMul, FROST_SWORD_CFG.frostTime);
        }
      });
    }
  }

  // 1) 每冢低伤震荡（不挂印、击杀不留冢）
  for (const t of tombs) {
    t.shockT -= dt;
    if (t.shockT > 0) continue;
    t.shockT += SWORD_TOMB.shockSec;
    t.shockFx = 0.35;
    const owner = players[t.owner] || activePlayer;
    withCtx(owner, () => {
      // V1.73：每融合 1 个 +80% 震荡伤害，半径 +20%
      const dmg = swordSingleHitDmg() * SWORD_TOMB.shockPct * tombShockMul(t);
      if (!(dmg > 0)) return;
      const shockR = tombShockRadius(t);
      inTombDmg++;
      try {
        for (const e of enemies.slice()) {
          if (e.dead || e.hp <= 0) continue;
          if (Math.hypot(e.x - t.x, e.y - t.y) > shockR + e.r) continue;
          hitEnemy(e, dmg, 0, 0);
        }
      } finally { inTombDmg--; }
    });
  }

  // 2) 活动囚笼：边界限制 / 笼内敌人攻击剑冢 / 持续伤害 / 新剑冢并入（4+ 联动）
  for (const c of cages) {
    c.t -= dt;
    if (c.t <= 0) {
      // V1.79b 寒霜剑冢：剑笼结束时冻结笼内敌人 1.2s
      if (ownerHasFrostSword(c.owner)) {
        const fOwner = players[c.owner] || activePlayer;
        withCtx(fOwner, () => {
          if (!stats.frostSword) return;
          for (const e of enemies.slice()) {
            if (e.dead || e.hp <= 0) continue;
            if (!pointInPoly(e.x, e.y, c.poly)) continue;
            tryApplyFreeze(e, FROST_SWORD_CFG.cageFreeze);
          }
          const cp = c.poly[0];
          if (cp) spawnParticles(cp.x, cp.y, '#bfe8ff', 14);
        });
      }
      c.dead = true;
      continue;
    }
    // V1.56b：囚笼存续期间新落下的剑冢，若与任一成员相邻 ≤linkDist 会自动并入：伤害 +10%、剩余时间 +0.5s
    const memberTombs = c.members.map(tid => tombByTid(tid)).filter(Boolean);
    for (const t of tombs) {
      if (t.dead || t.used || t.owner !== c.owner) continue;
      if (!memberTombs.some(m => Math.hypot(m.x - t.x, m.y - t.y) <= tombLinkRange(m, t))) continue;
      const newPoly = convexHull(memberTombs.concat([t]).map(m => ({ x: m.x, y: m.y })));
      if (newPoly.length < 3 || polyArea(newPoly) < SWORD_TOMB.minArea) continue;
      t.used = true;
      c.members.push(t.tid);
      c.poly = newPoly;
      memberTombs.push(t);
      const maxDur = cageDurFor(SWORD_TOMB.max);   // 总时长封顶 6 个剑冢的 4.5s，避免持续补冢无限续笼
      const addDur = Math.max(0, Math.min(SWORD_TOMB.extraDur, maxDur - c.dur));
      c.dur += addDur;
      c.t = Math.min(maxDur, c.t + addDur);
      // V1.73：合体剑冢按层数计入囚笼规模（大剑冢 + 小剑冢也能一起强化囚笼）
      c.weight = (c.weight || 0) + tombStack(t);
      c.bonusMul = cageBonusMul(c.weight);
      spawnParticles(t.x, t.y, '#bfe8ff', 10);
      spawnFloatText(t.x, t.y - 18, '剑冢归阵', '#bfe8ff');
    }
    for (const e of enemies) {
      if (e.dead || e.type === 'boss') continue;
      const px = Number.isFinite(e.px) ? e.px : e.x;
      const py = Number.isFinite(e.py) ? e.py : e.y;
      const wasIn = pointInPoly(px, py, c.poly);
      let nowIn = pointInPoly(e.x, e.y, c.poly);
      if (wasIn !== nowIn) { e.x = px; e.y = py; nowIn = wasIn; }   // 笼内出不去、笼外进不来
      if (!nowIn) continue;
      if (ownerHasFrostSword(c.owner)) e.frostTombT = 0.18;   // V1.79b 寒霜剑笼：笼内移速 ×0.75
      e.tombSiegeT = (e.tombSiegeT === undefined ? 0.5 : e.tombSiegeT) - dt;
      if (e.tombSiegeT <= 0) {
        e.tombSiegeT += 1;
        const t = nearestTombTo(e.x, e.y, Infinity, c.owner, c.members);
        if (t) damageTomb(t, SWORD_TOMB.siegeDps + (e.type === 'elite' ? 8 : 0));
      }
    }
    c.tickT -= dt;
    if (c.tickT <= 0) {
      c.tickT += SWORD_TOMB.tickSec;
      cageTick(c);
    }
  }
  // Boss 不参与囚笼，但会主动击碎附近剑冢
  for (const b of enemies) {
    if (b.dead || b.type !== 'boss') continue;
    const near = nearestTombTo(b.x, b.y, b.r + 80);
    if (!near) { b.tombSmashT = 0; continue; }
    b.tombSmashT = (b.tombSmashT || 0) + dt;
    if (b.tombSmashT >= SWORD_TOMB.bossSmashCd) {
      b.tombSmashT = 0;
      damageTomb(near, near.hp + 1);
    }
  }
  pruneTombsAndCages();

  // 3) 未参与组合的剑冢成簇 → 成笼（同属主、链式相邻 ≤ linkDist、≥3 且凸包面积达标）
  const unused = tombs.filter(t => !t.used && !t.dead);
  const seen = new Set();
  for (const start of unused) {
    if (seen.has(start.tid)) continue;
    const comp = [];
    const stack = [start];
    seen.add(start.tid);
    while (stack.length) {
      const cur = stack.pop();
      comp.push(cur);
      for (const o of unused) {
        if (seen.has(o.tid) || o.owner !== cur.owner) continue;
        if (Math.hypot(o.x - cur.x, o.y - cur.y) <= tombLinkRange(cur, o)) { seen.add(o.tid); stack.push(o); }
      }
    }
    if (comp.length < SWORD_TOMB.minCount) continue;
    const poly = convexHull(comp.map(t => ({ x: t.x, y: t.y })));
    if (poly.length < 3 || polyArea(poly) < SWORD_TOMB.minArea) continue;
    comp.forEach(t => { t.used = true; });
    const owner = comp[0].owner;
    const kind = tombCageKind(owner);
    const weight = comp.reduce((s, t) => s + tombStack(t), 0);   // V1.73：合体层数也计入囚笼规模
    const dur = cageDurFor(weight);
    cages.push({ owner, members: comp.map(t => t.tid), poly, t: dur, dur, tickT: 0, kind, weight, bonusMul: cageBonusMul(weight) });
    spawnParticles(comp[0].x, comp[0].y, kind === 'fire' ? '#ff9d3b' : '#9de0ff', 18);
    if (kind === 'lightning') sfxThunder();
    else if (kind === 'fire') sfxExplode();
    else sfxHit();
  }
  tombs = tombs.filter(t => !t.dead);
  cages = cages.filter(c => !c.dead);
  updateCageQis(dt);   // 无协同剑气：移动 / 撞墙反弹 / 命中
}

// 雷电麻痹（V1.79 修订）：独立于冰冻的短硬控，免疫雷电的敌人不吃；表现走蓝色电弧而非冰壳
function tryApplyParalyze(e, time) {
  if (!e || e.dead) return false;
  if (enemyElemImmune(e, 'lightning')) return false;
  if ((e.resistParaT || 0) > 0) return false;
  e.paralyzeT = Math.max(e.paralyzeT || 0, (time || 0.4) * (e.type === 'boss' ? 0.5 : 1));
  e.resistParaT = statusResistTime(e);
  return true;
}
// 冰冻（硬控）：与点燃 / 减速各自独立抗性
function tryApplyFreeze(e, time) {
  if (enemyElemImmune(e, 'ice')) return false;   // V1.75：冰系小怪免疫冰冻
  if (e.resistFreezeT > 0) return false;
  e.freezeT = Math.max(e.freezeT || 0, (time || FREEZE_TIME) * (e.type === 'boss' ? 0.5 : 1) * statusDur() * sceneElemTimeMul('ice'));
  e.resistFreezeT = statusResistTime(e);
  // V1.78 熔核巨像被动：被冰冻时僵直 0.5s（内置冷却 6s）并打断冲锋蓄力，给冰系 Build 反制窗口
  if (e.type === 'boss' && e.kind === 'ember_colossus' && !((e.sbStaggerCd || 0) > 0)) {
    e.sbStaggerCd = 6;
    e.sbStaggerT = 0.5;
    if (e.skillState === 'charge') { e.skillState = 'idle'; e.skillT = 0; }
    spawnFloatText(e.x, e.y - e.r - 22, '熔核僵直', '#9fe8ff');
  }
  // 协同「冰霜火」（V1.35）：施加冰冻时同时点燃（点燃伤害为原本的一半）；霜冻（减速）那条路见 tryApplyFrost
  if (stats.frostfire) applyBurn(e, BURN_DPS * 0.5, BURN_TIME);
  return true;
}

// 冻伤：减速成功后按概率冰冻，并立即扣除当前生命的百分比
function rollFrostbite(e) {
  const lv = cardLv('frostbite');
  if (lv <= 0) return;
  if (rngCombat() >= FROSTBITE_CHANCE[lv - 1]) return;
  if (!tryApplyFreeze(e, FREEZE_TIME)) return;
  const pct = e.type === 'boss' ? 0.01 : (e.type === 'elite' ? 0.05 : FROSTBITE_HP[lv - 1]);
  const dmg = e.hp * pct;
  e.hp -= dmg;
  creditPlayer(idOfActive(), dmg, false);          // 结算页战绩（冻伤也不走 hitEnemy）
  spawnDamageNumber(e.x, e.y - e.r - 10, dmg, '#bfe8ff');
  spawnFloatText(e.x, e.y - e.r - 26, '冻伤', '#8fe3ff');
  if (e.hp <= 0) killEnemy(e);
}

// 子弹附魔：命中时按概率挂点燃 / 减速（召唤物命中不触发）
function rollEnchants(e) {
  const fa = cardLv('enchant-fire');
  if (fa > 0 && rngCombat() < ENCH_FIRE_CHANCE[fa - 1]) applyBurn(e, BURN_DPS, BURN_TIME);
  const fb = cardLv('enchant-frost');
  if (fb > 0 && rngCombat() < ENCH_FROST_CHANCE[fb - 1]) tryApplyFrost(e, FROST_MUL, FROST_TIME);
}

// 状态死亡爆炸：爆裂（被点燃的敌人）/ 凛冬（被冰冻的敌人）/ 剑冢（带剑印的敌人）
// 百分比伤害不进任何伤害乘区；被爆炸杀死的不再触发死亡爆炸（burstDepth 防连锁）
function statusDeathBurst(e) {
  if (burstDepth > 0) return;
  const blast = cardLv('blast') > 0 && (e.burnT || 0) > 0;
  const winter = cardLv('winter') > 0 && (e.freezeT || 0) > 0;
  const tomb = cardLv('sword-tomb') > 0 && (e.markT || 0) > 0;
  if (!blast && !winter && !tomb) return;
  burstDepth++;
  if (blast) burstArea(e, BLAST_RADIUS, e.maxHp * BLAST_HP, true);
  if (winter) burstArea(e, WINTER_RADIUS, e.maxHp * WINTER_HP, false);
  if (tomb) tombBurst(e);
  burstDepth--;
}

function burstArea(src, radius, dmg, refuel) {
  spawnBlast(src.x, src.y, radius);
  spawnParticles(src.x, src.y, refuel ? '#ff9d3b' : '#8fe3ff', 14);
  sfxExplode();
  const elem = refuel ? 'fire' : 'ice';
  const opts = { elem };
  for (const o of enemies) {
    if (o.dead || o === src) continue;
    if (Math.hypot(o.x - src.x, o.y - src.y) > radius + o.r) continue;
    hitEnemy(o, dmg, 0, 0, opts);
    if (refuel) pushBurnStacks(o, 2);     // 爆裂：被波及的敌人再挂 2 层点燃
  }
}

// V1.45 机枪过热：命中叠 1 层（上限 6），并刷新衰减计时
function applyOverheat(e) {
  e.heat = Math.min(LASER_OVERHEAT.maxLayers, (e.heat || 0) + 1);
  e.heatT = gameTime;
}
// V1.45 狙击斩首线：普通 / 精英（含树怪）/ 首领三档
function executeLineOf(e) {
  if (e.type === 'boss') return SNIPER_EXECUTE.boss;
  if (e.type === 'elite' || e.type === 'treant') return SNIPER_EXECUTE.elite;
  return SNIPER_EXECUTE.normal;
}

function hitEnemy(e, dmg, burnDps, burnTime, opts) {
  const exec = !!(opts && opts.exec);       // V1.45 狙击斩首：直接打穿剩余血量
  const crit = !!(opts && opts.crit);       // V1.45 步枪弱点：暴击样式数字
  // V1.75 场景专属小怪元素免疫：火怪免疫一切火焰伤害（含火焰爆炸），冰怪免疫一切冰霜伤害（含冰暴）
  const elem = opts && opts.elem;
  if (elem && enemyElemImmune(e, elem)) {
    immuneHint(e);
    return;
  }
  if (elem) dmg *= sceneElemDmgMul(elem);   // V1.75 场景全局元素增伤（敌我同享）
  if (devOneShot) dmg = e.hp + (e.shield || 0) + 1;   // 调试：秒杀（连盾一起打穿）
  if (exec) dmg = (e.shield || 0) + e.hp;
  // V1.51 毁灭树人垂死挣扎期间血量锁定为 1（不再吃伤害）
  if (e.type === 'boss' && e.kind === 'ruin' && e.deathStarted && !e.deathDone) {
    spawnDamageNumber(e.x, e.y - e.r, 1, '#ffffff');
    return;
  }
  e.hitFlashUntil = gameTime + 0.09;
  // 易伤：敌人受到的伤害加成（同类加算，只乘一次）。剑印（被飞剑标记）、嗜血、宠物标记（龙威 / 绝对零度）共用这个加算区
  const markLv = e.markT > 0 ? cardLv('sword-mark') : 0;
  const markVuln = markLv > 0 ? SWORD_MARK_VULN[markLv - 1] : 0;
  const petVuln = petVulnOf(e);
  const heatVuln = (e.heat || 0) * LASER_OVERHEAT.perLayer;   // V1.45 机枪过热：每层 +2.5%
  if (stats.vuln > 0 || markVuln > 0 || petVuln > 0 || heatVuln > 0) dmg *= 1 + stats.vuln + markVuln + petVuln + heatVuln;
  if (acidWeakOn()) dmg *= 1 - WEATHER_CFG.acid.weakDmg;   // V1.79 酸雨：站在酸池里造成伤害 -10%
  if (stats.vulnGear > 0) dmg *= 1 + stats.vulnGear;    // 装备「破甲」：独立乘区（不被加算区稀释）
  // 敌方护盾优先吸收（破盾后 3 秒开始恢复）
  const shielded = e.shieldMax > 0 && e.shield > 0;
  if (shielded && stats.sunder > 0) dmg *= 1 + stats.sunder;   // 装备「裂甲」：对带护盾的敌人加伤
  // V1.62 树灵祝福：站在树旁伤害 +5%（特殊乘区，结算在易伤 / 装备等乘区之后）
  if (treeSpiritBless && !(opts && opts.noTreeBonus) && nearTreeBless(squad.x, squad.y)) dmg *= HIDDEN_BOSS.treeSpiritDmgMul;
  // V1.67 首领减伤：词条「坚甲」-20%；召唤者「灵魂契约」每只存活契约随从 -8%（上限 5 只）
  if (e.type === 'boss') {
    if (hasBossAffix(e, 'guard')) dmg *= 1 - BOSS_AFFIX_GUARD;
    const bond = summonerBondDR(e);
    if (bond < 1) dmg *= bond;
  }
  // 血契全局伤害乘区：狂血 +30% / 愈战愈勇（满血 ×1.0 ~ 空血 +80%）/ 背水一战期间 +40% / 赏金猎人（每 1000 金币 +1%）（V1.91 下调）
  const altarMul = altarDamageMul();
  if (altarMul !== 1) dmg *= altarMul;
  addDps(dmg);                                                 // 实时 DPS（V1.31 调试）：按结算前伤害统计
  creditPlayer(idOfActive(), dmg, false);                      // 结算页战绩：这一击算出手的人（含打在护盾上的部分，口径与 DPS 一致）
  const god = devGodBlocks(e);                                 // 调试：怪物无敌
  if (shielded && !god) {
    const absorb = Math.min(e.shield, dmg);
    e.shield -= absorb;
    e.shieldRegenT = CFG.shieldRegenDelay;
    dmg -= absorb;
    spawnDamageNumber(e.x, e.y - e.r - 12, absorb, '#7fd8ff');
    sfxHit();
    if (!(opts && opts.quiet)) spawnImpactFx(e.x, e.y, '#7fd8ff', false);
    if (e.shield <= 0) spawnParticles(e.x, e.y, '#7fd8ff', 10);
    if (dmg <= 0) return;
  }
  // V1.45：斩首显示白色「9999」暴击样式；弱点显示金色加粗暴击
  const shown = exec ? 9999 : dmg;
  const dmgColor = exec ? '#ffffff' : (crit ? '#ffb02e' : '#ffe066');
  const big = exec || crit;
  // 调试：怪物无敌 —— 伤害数字与打击反馈照常，但不掉血也不破盾（用来核对数值）
  if (god) {
    spawnDamageNumber(e.x, e.y - e.r, shown, dmgColor, big);
    sfxHit();
    spawnParticles(e.x, e.y, '#ffffff', 2);
    return;
  }
  e.shieldRegenT = CFG.shieldRegenDelay;            // V1.59：破盾后继续掉血同样刷新恢复计时（须连续 5 秒未受击才回盾）
  e.hp -= dmg;
  spawnDamageNumber(e.x, e.y - e.r, shown, dmgColor, big);
  if (e.type === 'boss' && e.kind === 'barrage') damageBarrageCast(e, dmg);   // V1.76：咏唱期间承伤累计，满阈值打断
  sfxHit();
  // V1.63 美术：命中火花（普通淡金 / 暴击金色 / 处决白色；树灵祝福的持续跳伤不刷火花避免刷屏）
  if (!(opts && opts.quiet)) spawnImpactFx(e.x, e.y, exec ? '#ffffff' : (crit ? '#ffb02e' : '#fff0c2'), big);
  // V1.51 毁灭树人进食时被攻击：30% 概率打断 → 原地眩晕 0.5s
  if (e.type === 'boss' && e.kind === 'ruin' && e.ruinState === 'eat' && e.hp > 0 && rngCombat() < HIDDEN_BOSS.eatInterrupt) {
    e.ruinState = ''; e.ruinT = 0; e.stunT = HIDDEN_BOSS.eatStun; e.eatCd = HIDDEN_BOSS.eatCd;
    e.eatHealAcc = 0; e.eatTick = 0;
    spawnFloatText(e.x, e.y - e.r - 18, '被打断！', '#ffe066');
    spawnParticles(e.x, e.y, '#ffe066', 10);
  }
  const ls = lifestealOf();
  if (ls > 0) leechHeal(dmg * ls);   // 嗜血 / 饮血体质：造成伤害后按比例回血（渴血期间本血契部分翻倍）
  if (stats.bloodOrb > 0 && rngCombat() < stats.bloodOrb) leechHeal(dmg * 0.05);   // 血珠
  if (burnDps > 0) applyBurn(e, burnDps, burnTime);
  spawnParticles(e.x, e.y, '#ffffff', 2);
  triggerFireball();
  // 分裂者被动：血量每损失一档就裂出一只分身（见 tryBossSplitOff）
  if (e.type === 'boss' && e.kind === 'splitter' && e.hp > 0) tryBossSplitOff(e);
  if (e.hp <= 0) killEnemy(e);
}

// byId = 这次击杀记在谁头上（玩家 id）。不传就按「当前生效玩家」——
//   直击 / 召唤物 / 宠物 / 子弹都在 withCtx 里跑，所以那个默认值是对的；
//   只有「世界相位按 dt 结算的 DoT」（点燃 / 割裂）必须显式传施加者（见 updateEnemies）。
function killEnemy(e, byId, scytheKill) {
  if (e.dead) return;
  // V1.51 毁灭树人：血量归零先锁血为 1 进入「垂死挣扎」，搏斗结束才真正结算死亡（deathDone）
  //   失智的毁灭树人没有锁血挣扎，直接死亡
  if (e.type === 'boss' && e.kind === 'ruin' && !e.mindless && !e.deathDone) {
    if (!e.deathStarted) {
      e.deathStarted = true;
      e.hp = 1;
      e.ruinState = 'dying'; e.dyingMode = ''; e.dyingT = 0; e.dyingHit = false; e.dyingDashDone = false; e.dyingWait = 0;
      e.burnT = 0; e.bleedT = 0; e.burnDps = 0; e.bleedDps = 0;
      spawnParticles(e.x, e.y, '#b7c0b8', 24);
      shake = Math.min(12, shake + 5);
      return;
    }
    if (!e.deathDone) return;
  }
  e.dead = true;
  kills++;
  // V1.57 灵魂收割：镰刀击杀（含死神收割 / 死神降临 / 镰刀协同雷击 / 割裂 DoT）才计入灵魂
  if (scytheKill || scytheKillDepth > 0) creditScytheSoul(byId === undefined ? idOfActive() : byId);
  creditPlayer(byId === undefined ? idOfActive() : byId, 0, true);
  // 装备「财富」词条 / 幸运币在此放大；V1.71 走 gainCoins（累计 + 赏金猎人 +20%）
  const coinAdded = gainCoins(coinDrop(e.type) * (gearCoinMul || 1));
  // V1.87：精英 / Boss 爆金币时飘字提示（含双倍爆金币的幸运一击）
  if (coinAdded > 0 && (e.type === 'elite' || e.type === 'boss')) {
    spawnFloatText(e.x, e.y - e.r - 16, `+${Math.round(coinAdded)} 金币`, '#ffd54f');
  }
  shake = Math.min(10, shake + (e.type === 'boss' ? 8 : 1.5));
  sfxKill();
  spawnParticles(e.x, e.y, ENEMY_TYPES[e.type].color, 8);
  spawnImpactFx(e.x, e.y, '#ffefc0', true);   // V1.63 美术：击杀瞬间的扩散环
  if (e.type === 'bomber') bomberFuseOnDeath(e);   // 自爆怪：死亡改挂**延迟引信**（V1.31）
  if (e.affixVolatile) affixExplode(e);          // 殉爆词缀：死亡原地爆炸
  if (e.affixSplit) spawnSplitElites(e);         // 分裂词缀：死亡裂成 2 只残血小精英
  dropXp(e);
  killExplosionAt(e.x, e.y);
  statusDeathBurst(e);                           // 爆裂 / 凛冬：状态死亡爆炸
  // V1.78 宝箱怪：击杀必掉 1 张已选路线卡牌 + 一大笔金币（伪装宝箱的高风险回报）
  if (e.type === 'mimic' && typeof chestPickCards === 'function') {
    const names = chestPickCards(MIMIC_CFG.rewardCard);
    if (names.length) spawnFloatText(e.x, e.y - e.r - 20, `宝箱怪：${names.join('、')}`, '#ffe066');
    if (typeof chestCoinAmount === 'function' && typeof chestGrantCoins === 'function') {
      chestGrantCoins(e.x, e.y, chestCoinAmount('large'));
    }
  }
  if (e.type === 'elite' && e.eliteKind === 'net') netEliteKills++;   // V1.51：绿色精英（灌木）累计击杀，用于触发隐藏 BOSS
  if (e.type === 'boss') {
    queueBossLevelUp();                            // V1.52：击杀 Boss 补满当前经验条 → 升一级（等首领奖励选完后弹升级选卡）
    if (e.kind === 'ruin') {
      if (e.mindless) finishMindlessVictory();     // 失智的毁灭树人：死亡后才给一次 BOSS 奖励（不给树林庇护）
      else finishHiddenBossVictory();              // V1.51 隐藏 BOSS：额外「树林庇护」+ BOSS 奖励（不占普通首领进度）
    } else {
      bossKills++;
      rerollLeft++;
      bossArena = null;                            // 首领阵亡：解除场地封锁
      // 世界变化：地图上长出树木与藤蔓，并提升经验与出怪（V1.73：横幅只简洁提示「难度上升」）
      spawnFlora(6 + Math.min(4, bossKills), 4 + Math.min(3, Math.floor(bossKills / 2)));
      showBanner('难度上升', 2.2);
      openBossReward();
    }
  }
}

function explodeAt(x, y, radius, dmg, burnDps, burnTime, elem) {
  spawnBlast(x, y, radius * 0.85);
  spawnParticles(x, y, elem === 'ice' ? '#bfe8ff' : '#ff9d3b', 14);
  const opts = elem ? { elem } : null;
  for (const e of enemies) {
    if (e.dead) continue;
    if (Math.hypot(e.x - x, e.y - y) < radius + e.r) {
      hitEnemy(e, dmg, burnDps, burnTime, opts);
    }
  }
}

function killExplosionAt(x, y) {
  const fb = getSummon('fireball');
  if (!fb || !fb.killExplode) return;
  const dmg = (fb.killDmg || 15) * stats.elementalDamage;
  const radius = fb.killRadius || 60;
  const burnDps = fb.ignite ? ELEMENT_DEFS.fireball.burnDps : 0;
  const burnTime = fb.ignite ? (fb.burnTime || 1) : 0;
  explodeAt(x, y, radius, dmg, burnDps, burnTime, 'fire');   // V1.75：火球击杀爆炸算火焰伤害
}

const DROP_EDGE_MARGIN = 20;   // V1.55：边缘外怪物死亡后，经验落在最近的边缘内侧（玩家可拾取范围）
function dropXp(e) {
  let value = ENEMY_TYPES[e.type].xp;
  value *= sceneDropBias().xpMul || 1;   // V1.84 场景掉落倾向：霜雾冰原经验光球 +15%
  // V1.54：隐藏 BOSS 期间（触发 → 战斗结束）树怪 / 灌木（织网者）经验 ×3，仅限这段时间
  if ((hiddenBossActive || hiddenBossState) && (e.type === 'treant' || (e.type === 'elite' && e.eliteKind === 'net'))) {
    value *= HIDDEN_BOSS.xpMul;
  }
  // V1.75：带词条的首领击杀获得额外经验（每词条 +35%）
  if (e.type === 'boss' && e.bossAffixes && e.bossAffixes.length) {
    const mul = 1 + BOSS_AFFIX_XP_PER * e.bossAffixes.length;
    value *= mul;
    spawnFloatText(e.x, e.y - e.r - 28, `词条额外经验 ×${mul.toFixed(2)}`, '#b5d4ff');
  }
  // V1.55：怪物在边缘外死亡（出怪点可能被推到世界外）时，经验落到最近的边缘处，不留在世界外吃不到
  const x = Math.max(DROP_EDGE_MARGIN, Math.min(WORLD.w - DROP_EDGE_MARGIN, e.x));
  const y = Math.max(DROP_EDGE_MARGIN, Math.min(WORLD.h - DROP_EDGE_MARGIN, e.y));
  drops.push({ x, y, r: 6, value });
}

// 自爆怪爆炸结算（V1.31）：对小兵与**其它怪物**都造成范围伤害（敌我不分）
// 共享血池：对小兵一侧只结算一次伤害（不随命中士兵人数翻倍）；bomberDepth 防止敌人互相引爆无限连锁
let bomberDepth = 0;
function bomberBlast(x, y, r, dmg, peaceful) {
  shake = Math.min(10, shake + 4);
  sfxExplode();
  spawnBlast(x, y, r * 0.8);
  spawnParticles(x, y, '#ff9d3b', 22);
  const hit = anySoldierIn(x, y, r);                     // V1.37：跨两名玩家判定
  if (hit && !peaceful) damageSoldier(hit, dmg, 'aoe');            // 调试：停手的敌人爆炸不掉血
  if (bomberDepth > 0) return;                              // 连锁爆炸只结算一层，避免递归爆炸
  bomberDepth++;
  for (const o of enemies.slice()) {
    if (o.dead) continue;
    if (Math.hypot(o.x - x, o.y - y) > r + o.r) continue;
    hitEnemy(o, dmg, 0, 0);
  }
  bomberDepth--;
}
// 被击杀：不再立即爆炸，改为挂一个**延迟引信**（炸之前还会原地闪烁预警）
function bomberFuseOnDeath(e) {
  const def = ENEMY_TYPES.bomber;
  bombs.push({ x: e.x, y: e.y, t: BOMBER_FUSE.death, maxT: BOMBER_FUSE.death, r: def.boomR, dmg: def.boomDmg * enemyDmgScale(), peaceful: e.devPeaceful });
}
// 引信推进：到点引爆。先把待处理表摘出来，避免爆炸炸死其它自爆怪时污染正在遍历的数组
function updateBombs(dt) {
  if (!bombs.length) return;
  const pending = bombs;
  bombs = [];
  for (const b of pending) {
    b.t -= dt;
    if (b.t <= 0) bomberBlast(b.x, b.y, b.r, b.dmg, b.peaceful);
    else bombs.push(b);
  }
}
// 引信预警：地面上的红圈随剩余时间收拢（给玩家「快炸了」的读数）
function drawBombs() {
  for (const b of bombs) {
    const p = 1 - Math.max(0, b.t) / (b.maxT || 1);          // 0 → 1
    ctx.save();
    ctx.globalAlpha = 0.30 + 0.35 * Math.abs(Math.sin(gameTime * 14));
    ctx.fillStyle = 'rgba(255,90,50,0.35)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#ff7a3c';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (1.15 - 0.35 * p), 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

// V1.50 织网者的网：用藤蔓 + 叶片织出的圆形大网（斜向菱格 + 辐射藤条 + 外圈藤环），明显区别于普通藤蔓
// 纯读取（只读参数与 gameTime），不写实体、不消耗随机流
function drawVineNet(x, y, r, fade) {
  const a = Math.max(0, Math.min(1, fade));
  const sway = Math.sin(gameTime * 2.2 + x * 0.01) * 0.03;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 0.25 + 0.75 * a;
  ctx.rotate(sway);
  // 淡绿底色
  ctx.fillStyle = 'rgba(40,120,60,0.16)';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  // 菱形网面（裁剪在圆内）
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, r - 2, 0, Math.PI * 2); ctx.clip();
  const step = Math.max(14, r * 0.34);
  ctx.strokeStyle = '#3c8a3f';
  ctx.lineWidth = 2.2;
  for (let k = -r * 2; k <= r * 2; k += step) {
    ctx.beginPath(); ctx.moveTo(k - r, -r); ctx.lineTo(k + r, r); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(k + r, -r); ctx.lineTo(k - r, r); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(150,235,150,0.55)';
  ctx.lineWidth = 1;
  for (let k = -r * 2; k <= r * 2; k += step) {
    ctx.beginPath(); ctx.moveTo(k - r + 1, -r); ctx.lineTo(k + r + 1, r); ctx.stroke();
  }
  ctx.restore();
  // 外圈藤环（深色藤 + 亮色高光）
  ctx.strokeStyle = '#2f6f33';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#8fe06a';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(0, 0, r - 2, 0, Math.PI * 2); ctx.stroke();
  // 辐射藤条 + 叶片
  for (let i = 0; i < 8; i++) {
    const ang = (Math.PI * 2 / 8) * i + 0.35;
    const ex = Math.cos(ang) * r, ey = Math.sin(ang) * r;
    const mx = Math.cos(ang + 0.25) * r * 0.5, my = Math.sin(ang + 0.25) * r * 0.5;
    drawTaper(0, 0, mx, my, ex, ey, 4.2, 1.6, i % 2 ? '#4c8c2c' : '#3c7a30');
    drawLeaf(ex, ey, ang + 0.5, 9, '#8fe06a');
  }
  // V1.53 美术：外圈更多叶片 + 中心微光脉动
  for (let i = 0; i < 8; i++) {
    const ang = (Math.PI * 2 / 8) * i + 0.35 + Math.PI / 8;
    drawLeaf(Math.cos(ang) * (r - 5), Math.sin(ang) * (r - 5), ang + 0.9, 7, '#6fbf52');
  }
  const corePulse = 0.5 + 0.5 * Math.sin(gameTime * 4 + x * 0.02);
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 0.55);
  glow.addColorStop(0, `rgba(170,240,140,${0.22 + corePulse * 0.16})`);
  glow.addColorStop(1, 'rgba(120,220,120,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2); ctx.fill();
  // 中心绳结
  ctx.fillStyle = '#5aaa45';
  ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#9be060';
  ctx.beginPath(); ctx.arc(-1.4, -1.4, 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// V1.50 敌方落点技能预警 / 落网显示：补网与落石都在落点画红色预警圈（内圈收缩读条），时间到才生效
// V1.79 天气区域地面层（雾区 / 酸池 / 血池）：纯读取（gameTime 驱动动画，不消耗随机流）
function drawWeatherZones() {
  if (!weatherZones.length) return;
  for (const z of weatherZones) {
    const fade = Math.max(0, Math.min(1, z.t / (z.maxT || 1)));
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 3.2 + z.x * 0.02);
    ctx.save();
    if (z.kind === 'fog') {
      for (let i = 0; i < 3; i++) {
        const off = Math.sin(gameTime * 0.7 + i * 2.1 + z.x * 0.03) * z.r * 0.18;
        const offy = Math.cos(gameTime * 0.55 + i * 1.7 + z.y * 0.03) * z.r * 0.12;
        const rr = z.r * (0.82 + i * 0.10);
        ctx.globalAlpha = (0.08 + 0.05 * i) * fade;
        ctx.fillStyle = '#dce8f2';
        ctx.beginPath(); ctx.arc(z.x + off, z.y + offy, rr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = `rgba(226,240,250,${((0.22 + pulse * 0.12) * fade).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([10, 9]);
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r * 0.94, gameTime * 0.25, gameTime * 0.25 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    } else if (z.kind === 'acid') {
      const g = ctx.createRadialGradient(z.x, z.y, 2, z.x, z.y, z.r);
      g.addColorStop(0, `rgba(200,240,110,${((0.30 + pulse * 0.12) * fade).toFixed(3)})`);
      g.addColorStop(0.7, `rgba(120,190,50,${((0.24 + pulse * 0.08) * fade).toFixed(3)})`);
      g.addColorStop(1, 'rgba(60,110,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(190,235,100,${(0.5 * fade).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r * 0.92, 0, Math.PI * 2); ctx.stroke();
      for (let k = 0; k < 4; k++) {
        const ph = (gameTime * 0.6 + k * 0.25 + z.x * 0.01) % 1;
        const bx = z.x + Math.sin(k * 2.3 + z.x) * z.r * 0.5;
        const by = z.y + Math.cos(k * 1.7 + z.y) * z.r * 0.45;
        ctx.fillStyle = `rgba(225,255,160,${((1 - ph) * 0.5 * fade).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(bx, by - ph * 8, 2 + (1 - ph) * 2, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      const g = ctx.createRadialGradient(z.x, z.y, 2, z.x, z.y, z.r);
      g.addColorStop(0, `rgba(255,80,95,${((0.26 + pulse * 0.12) * fade).toFixed(3)})`);
      g.addColorStop(0.7, `rgba(160,20,40,${((0.24 + pulse * 0.08) * fade).toFixed(3)})`);
      g.addColorStop(1, 'rgba(80,8,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(255,110,130,${(0.45 * fade).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r * (0.9 + 0.06 * pulse), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawEnemyStrikes() {
  if (!enemyStrikes.length) return;
  for (const s of enemyStrikes) {
    if (s.phase === 'active') {
      if (s.kind === 'net') drawVineNet(s.x, s.y, s.r, (s.t || 0) / (s.maxT || 1));
      continue;
    }
    // V1.78 场景 Boss 持续地面带（岩浆带 / 霜寒带）
    if (s.phase === 'zone') {
      const fade = Math.max(0, Math.min(1, (s.t || 0) / (s.maxT || 1)));
      const pulse = 0.5 + 0.5 * Math.sin(gameTime * 6 + s.x * 0.05);
      ctx.save();
      if (s.zone === 'lava') {
        // V1.82 岩浆带：暗红烙底 + 锯齿熔壳 + 冒泡熔岩团 + 上升火星（与本天气 / 其他地面圈区分）
        const t = gameTime, seed = s.x * 0.071 + s.y * 0.053;
        const g = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.r);
        g.addColorStop(0, `rgba(255,225,130,${((0.40 + pulse * 0.16) * fade).toFixed(3)})`);
        g.addColorStop(0.42, `rgba(255,120,35,${((0.32 + pulse * 0.12) * fade).toFixed(3)})`);
        g.addColorStop(0.82, `rgba(140,30,10,${((0.26 + pulse * 0.06) * fade).toFixed(3)})`);
        g.addColorStop(1, 'rgba(40,8,4,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,155,65,${(0.46 * fade).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 14; i++) {
          const a = i * Math.PI * 2 / 14;
          const rr = s.r * (0.88 + 0.06 * Math.sin(t * 3 + i * 1.7 + seed));
          if (i === 0) ctx.moveTo(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr);
          else ctx.lineTo(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.stroke();
        for (let k = 0; k < 5; k++) {                     // 冒泡熔岩团
          const ph = (t * 0.7 + k * 0.23 + seed) % 1;
          const a = k * 2.1 + seed;
          const rr = s.r * (0.16 + 0.56 * ((k * 0.37 + seed * 3) % 1));
          const bx = s.x + Math.cos(a) * rr, by = s.y + Math.sin(a) * rr;
          const br = 2.0 + (1 - ph) * 3.2;
          ctx.fillStyle = `rgba(255,230,145,${(((1 - ph) * 0.55 + 0.18) * fade).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
        }
        for (let k = 0; k < 4; k++) {                     // 上升火星
          const ph = (t * 0.55 + k * 0.31 + seed) % 1;
          const a = k * 1.57 + seed;
          const rr = s.r * 0.55;
          ctx.fillStyle = `rgba(255,190,95,${((1 - ph) * 0.5 * fade).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr - ph * s.r * 0.7, 1.6 + (1 - ph), 0, Math.PI * 2); ctx.fill();
        }
      } else {
        ctx.fillStyle = `rgba(150,220,255,${((0.16 + pulse * 0.06) * fade).toFixed(3)})`;
        ctx.strokeStyle = `rgba(190,235,255,${(0.5 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = `rgba(225,248,255,${(0.42 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        for (let k = 0; k < 3; k++) {
          const a = -0.6 + k * 1.05;
          ctx.beginPath();
          ctx.moveTo(s.x + Math.cos(a) * s.r * 0.25, s.y + Math.sin(a) * s.r * 0.25);
          ctx.lineTo(s.x + Math.cos(a + 0.25) * s.r * 0.8, s.y + Math.sin(a + 0.25) * s.r * 0.8);
          ctx.stroke();
        }
      }
      ctx.restore();
      continue;
    }
    const p = 1 - Math.max(0, s.t) / (s.maxT || 1);          // 0 → 1
    const hot = p > 0.7;
    const isNet = s.kind === 'net';
    const isSigil = s.kind === 'sigil';
    const isThunder = s.kind === 'thunder';                    // V1.79 雷暴落雷（蓝色）
    const isBlizzard = s.kind === 'blizzard';                  // V1.79 暴风雪冰晶（冰蓝）
    const isEmber = s.kind === 'ember';                        // V1.79 火星雨（橙）
    const isSceneStrike = s.kind === 'scene_event' || s.kind === 'scene_elite';   // V1.84 场景事件 / 场景专属精英
    const isElem = s.kind === 'erupt' || s.kind === 'burst' || isEmber || isBlizzard || isSceneStrike;   // V1.78：地火喷发 / 爆裂；V1.79 天气落点
    const isIce = isElem && (s.elem === 'ice' || isBlizzard);
    const isPoison = isSceneStrike && s.elem === 'poison';
    const colFill = isPoison ? `rgba(170,110,255,${0.08 + p * 0.18})`
      : isThunder ? `rgba(90,150,255,${0.10 + p * 0.20})`
      : isSigil ? `rgba(160,90,255,${0.08 + p * 0.18})`
        : isNet ? `rgba(80,210,140,${0.07 + p * 0.15})`
          : isElem ? (isIce ? `rgba(110,190,255,${0.08 + p * 0.18})` : `rgba(255,140,50,${0.08 + p * 0.18})`)
            : `rgba(255,70,60,${0.08 + p * 0.16})`;
    const colStroke = isPoison
      ? (hot ? `rgba(225,190,255,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(195,150,255,0.8)')
      : isThunder
      ? (hot ? `rgba(190,225,255,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(140,190,255,0.85)')
      : isSigil
        ? (hot ? `rgba(225,180,255,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(190,130,255,0.8)')
        : isNet
          ? (hot ? `rgba(150,255,190,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(110,230,160,0.75)')
          : isElem
            ? (isIce
              ? (hot ? `rgba(190,240,255,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(140,215,255,0.8)')
              : (hot ? `rgba(255,180,100,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(255,140,70,0.8)'))
            : (hot ? `rgba(255,130,120,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(255,90,80,0.75)');
    const colInner = isPoison ? `rgba(240,225,255,${0.5 + p * 0.45})`
      : isThunder ? `rgba(228,246,255,${0.5 + p * 0.45})`
      : isSigil ? `rgba(244,230,255,${0.5 + p * 0.45})`
        : isNet ? `rgba(215,255,230,${0.5 + p * 0.45})`
          : isElem ? (isIce ? `rgba(220,246,255,${0.5 + p * 0.45})` : `rgba(255,230,200,${0.5 + p * 0.45})`)
            : `rgba(255,215,200,${0.5 + p * 0.45})`;
    ctx.save();
    // V1.51：落点预警圈按招式分色 —— 藤网（控制）青绿、落石（普攻）橙红；V1.76 符印引爆紫；V1.78 场景 Boss 招式橙 / 冰蓝
    ctx.fillStyle = colFill;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = colStroke;
    ctx.lineWidth = hot ? 3.5 : 2.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.stroke();
    // 内圈收缩读条（缩到中心 = 落地）
    ctx.strokeStyle = colInner;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(5, s.r * (1 - p * 0.88)), 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    if (s.kind === 'net') {
      // 落点中心：待张开的藤网提示（V1.53 美术：旋转藤须 + 隐约网纹）
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(gameTime * 0.5);
      ctx.strokeStyle = 'rgba(150,235,160,0.85)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      ctx.beginPath(); ctx.arc(0, 0, s.r * 0.34, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 / 8) * i;
        ctx.strokeStyle = i % 2 ? 'rgba(140,225,150,0.7)' : 'rgba(190,255,200,0.6)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * s.r * 0.2, Math.sin(a) * s.r * 0.2);
        ctx.lineTo(Math.cos(a) * (s.r * 0.34 + p * s.r * 0.12), Math.sin(a) * (s.r * 0.34 + p * s.r * 0.12));
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(150,235,160,0.8)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(s.x - s.r * 0.28, s.y); ctx.lineTo(s.x + s.r * 0.28, s.y);
      ctx.moveTo(s.x, s.y - s.r * 0.28); ctx.lineTo(s.x, s.y + s.r * 0.28);
      ctx.moveTo(s.x - s.r * 0.2, s.y - s.r * 0.2); ctx.lineTo(s.x + s.r * 0.2, s.y + s.r * 0.2);
      ctx.moveTo(s.x - s.r * 0.2, s.y + s.r * 0.2); ctx.lineTo(s.x + s.r * 0.2, s.y - s.r * 0.2);
      ctx.stroke();
      // 外圈旋转藤条
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(-gameTime * 0.8);
      ctx.strokeStyle = `rgba(120,220,140,${0.35 + p * 0.35})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 9]);
      ctx.beginPath(); ctx.arc(0, 0, s.r * 0.82, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    } else if (isSigil) {
      // V1.76 弹幕符印：中央旋转菱形符文阵（缩圈倒计时 = 引爆）
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(gameTime * 1.3);
      ctx.strokeStyle = `rgba(224,184,255,${0.55 + p * 0.4})`;
      ctx.lineWidth = 1.8;
      const rr = s.r * (0.3 + p * 0.16);
      ctx.beginPath();
      ctx.moveTo(0, -rr); ctx.lineTo(rr, 0); ctx.lineTo(0, rr); ctx.lineTo(-rr, 0); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, rr * 0.56, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-rr * 0.72, 0); ctx.lineTo(rr * 0.72, 0);
      ctx.moveTo(0, -rr * 0.72); ctx.lineTo(0, rr * 0.72);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = `rgba(232,210,255,${0.5 + p * 0.4})`;
      for (let i = 0; i < 4; i++) {
        const a = gameTime * 2 + i * Math.PI / 2;
        ctx.beginPath(); ctx.arc(s.x + Math.cos(a) * s.r * 0.72, s.y + Math.sin(a) * s.r * 0.72, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (isElem || isThunder) {
      // V1.78 地火喷发 / 爆裂；V1.79 天气落点：元素色裂纹警示（不画落石）；V1.82 熔岩招式专属表现
      ctx.save();
      ctx.translate(s.x, s.y);
      if (s.kind === 'erupt') {
        // 熔核巨像 · 地火喷发：焦黑裂谷 + 锯齿熔岩裂缝 + 熔核脉冲 + 上浮火星
        const t = gameTime, seed = s.x * 0.07 + s.y * 0.05;
        const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, s.r);
        cg.addColorStop(0, `rgba(255,205,110,${(0.12 + p * 0.30).toFixed(3)})`);
        cg.addColorStop(0.55, `rgba(86,26,10,${(0.24 + p * 0.16).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(20,8,6,0.04)');
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.arc(0, 0, s.r, 0, Math.PI * 2); ctx.fill();
        ctx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          const a = k * Math.PI / 3 + 0.36 + Math.sin(t * 0.7 + k * 1.3 + seed) * 0.07;
          ctx.strokeStyle = `rgba(255,${150 + Math.round(p * 70)},60,${(0.45 + p * 0.5).toFixed(3)})`;
          ctx.lineWidth = 1.8 + p * 1.6;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * s.r * 0.16, Math.sin(a) * s.r * 0.16);
          ctx.lineTo(Math.cos(a + 0.17) * s.r * (0.42 + 0.06 * Math.sin(k * 2 + t)), Math.sin(a + 0.17) * s.r * (0.42 + 0.06 * Math.sin(k * 2 + t)));
          ctx.lineTo(Math.cos(a - 0.11) * s.r * 0.68, Math.sin(a - 0.11) * s.r * 0.68);
          ctx.lineTo(Math.cos(a + 0.06) * s.r * (0.94 - (1 - p) * 0.22), Math.sin(a + 0.06) * s.r * (0.94 - (1 - p) * 0.22));
          ctx.stroke();
        }
        ctx.fillStyle = `rgba(255,225,140,${(0.22 + p * 0.52).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(0, 0, s.r * (0.14 + p * 0.26 + 0.03 * Math.sin(t * 9)), 0, Math.PI * 2); ctx.fill();
        for (let k = 0; k < 5; k++) {
          const ph = (t * 0.9 + k * 0.27 + seed) % 1;
          const a = k * 1.7 + seed;
          const rr = s.r * (0.24 + 0.55 * ((k * 0.41 + seed) % 1));
          ctx.fillStyle = `rgba(255,190,90,${((1 - ph) * 0.6).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr - ph * s.r * 0.55, 1.7 + (1 - ph) * 1.8, 0, Math.PI * 2); ctx.fill();
        }
        ctx.textAlign = 'center';
        ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,8,4,0.85)';
        ctx.fillStyle = hot ? '#ffe0a6' : '#ffb36b';
        ctx.strokeText('地火喷发', 0, -s.r - 8);
        ctx.fillText('地火喷发', 0, -s.r - 8);
      } else if (s.kind === 'burst' && !isIce) {
        // 熔核爆裂：熔岩齿轮环 + 放射岩浆尖刺
        const t = gameTime, seed = s.x * 0.03;
        ctx.save();
        ctx.rotate(gameTime * 0.8);
        ctx.strokeStyle = `rgba(255,150,60,${(0.55 + p * 0.4).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) {
          const a = i * Math.PI / 8;
          const rr = s.r * (i % 2 ? 0.86 : 1.02);
          if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.stroke();
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4;
          ctx.strokeStyle = `rgba(255,210,120,${(0.34 + p * 0.5).toFixed(3)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * s.r * 0.55, Math.sin(a) * s.r * 0.55);
          ctx.lineTo(Math.cos(a) * s.r * (0.92 + 0.06 * Math.sin(t * 10 + k + seed)), Math.sin(a) * s.r * (0.92 + 0.06 * Math.sin(t * 10 + k + seed)));
          ctx.stroke();
          ctx.fillStyle = `rgba(255,195,90,${(0.4 + p * 0.5).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(Math.cos(a) * s.r * 0.9, Math.sin(a) * s.r * 0.9, 2.4 + (1 - p) * 1.4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = `rgba(255,220,140,${(0.16 + p * 0.34).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(0, 0, s.r * (0.22 + p * 0.3), 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.rotate(gameTime * (isIce ? 0.8 : 1.6));
        ctx.strokeStyle = isPoison ? `rgba(225,195,255,${0.55 + p * 0.4})`
          : isThunder ? `rgba(200,235,255,${0.55 + p * 0.4})`
          : isIce ? `rgba(200,240,255,${0.55 + p * 0.4})` : `rgba(255,205,150,${0.55 + p * 0.4})`;
        ctx.lineWidth = 1.8;
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          const bend = isIce ? 0.35 : -0.35;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * s.r * 0.2, Math.sin(a) * s.r * 0.2);
          ctx.lineTo(Math.cos(a + bend) * s.r * (0.34 + p * 0.12), Math.sin(a + bend) * s.r * (0.34 + p * 0.12));
          ctx.stroke();
        }
        if (isThunder) {
          ctx.strokeStyle = `rgba(235,248,255,${0.5 + p * 0.45})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -s.r * 0.7); ctx.lineTo(s.r * 0.16, -s.r * 0.2); ctx.lineTo(-s.r * 0.14, 0);
          ctx.lineTo(s.r * 0.18, s.r * 0.32); ctx.lineTo(0, s.r * 0.72);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (s.kind === 'burst') {
        ctx.textAlign = 'center';
        ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 3; ctx.strokeStyle = isIce ? 'rgba(6,18,30,0.85)' : 'rgba(20,8,4,0.85)';
        ctx.fillStyle = isIce ? '#d6f3ff' : '#ffcf8a';
        const bt = (isIce ? '寒潮爆裂' : '熔核爆裂') + (s.waveIdx ? ' ' + s.waveIdx + '/3' : '');
        ctx.strokeText(bt, 0, -s.r - 8);
        ctx.fillText(bt, 0, -s.r - 8);
      } else if (isSceneStrike) {
        // V1.84 场景事件 / 场景专属精英：落点上方写招式名（客机没有 s.label 时按元素回退）
        const ev = s.kind === 'scene_event' ? sceneEventDef() : null;
        const lb = s.label || (ev ? ev.name : (isIce ? '冰棱爆发' : '熔火喷发'));
        ctx.textAlign = 'center';
        ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = isPoison ? 'rgba(20,10,30,0.85)' : isIce ? 'rgba(6,18,30,0.85)' : 'rgba(20,8,4,0.85)';
        ctx.fillStyle = isPoison ? '#e3ccff' : isIce ? '#d6f3ff' : '#ffcf8a';
        ctx.strokeText(lb, 0, -s.r - 8);
        ctx.fillText(lb, 0, -s.r - 8);
      }
      ctx.restore();
    } else {
      // 落石：从上方朝落点砸下的石块（随读条下降；V1.53 美术：旋转石块 + 拖尾 + 落点碎裂纹）
      const fy = s.y - (1 - p) * 110;
      ctx.strokeStyle = `rgba(255,150,100,${0.25 + p * 0.3})`;
      ctx.lineWidth = 1.6;
      const cr = s.r * 0.55;
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + 0.4;
        ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(a) * cr * 0.25, s.y + Math.sin(a) * cr * 0.25);
        ctx.lineTo(s.x + Math.cos(a) * cr, s.y + Math.sin(a) * cr);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(200,150,105,${0.35 + p * 0.35})`;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x + 3, fy - 16); ctx.lineTo(s.x, fy - 3); ctx.stroke();
      ctx.save();
      ctx.translate(s.x, fy);
      ctx.rotate((1 - p) * 4);
      ctx.fillStyle = 'rgba(70,52,38,0.9)';
      ctx.beginPath();
      ctx.moveTo(-10, -6); ctx.lineTo(2, -11); ctx.lineTo(11, -3); ctx.lineTo(9, 8); ctx.lineTo(-3, 11); ctx.lineTo(-11, 4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(170,140,105,0.95)';
      ctx.beginPath(); ctx.arc(-3, -3, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(230,210,180,0.55)';
      ctx.beginPath(); ctx.arc(-4, -4.5, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}

// 增益精英（V1.38）的光环倍率：移速 / 伤害分别走 buffSpd / buffDmg（各取最高光环，不叠加）
function treeSlowMul(e) {
  return e && e.treeSlowT > 0 ? HIDDEN_BOSS.treeSpiritSlow : 1;   // V1.62 树灵祝福光环减速
}

function enemySpeed(e) {
  // V1.54：树林祝福复活后，绿色树怪进入 revertT 并逐渐减速（最后变回树木，见 updateEnemies）
  const rev = e.revertT > 0 ? Math.max(0, Math.min(1, e.revertT / HIDDEN_BOSS.revertTime)) : 1;
  return e.speed * (e.buffSpd || 1) * rev * weatherEnemySpeedMul();   // V1.79：血月 +15% / 暴风雪 -10%
}
function enemyDmg(e, base) { return (base === undefined ? e.dmg : base) * (e.buffDmg || 1); }

// V1.61：前进方向上的障碍物绕行。只对「在正前方锥形内、已经靠得很近」的障碍物生效；
// 沿障碍物切线滑过去（用障碍物→目标方向选同侧，纯几何决定、无需额外状态），避免顶在树 / 石柱上原地卡住。
function enemySteer(e, target, ux, uy) {
  if (!obstacles.length) return null;
  let best = null, bestD = 1e9;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o.dead) continue;
    const or = o.type === 'tree' ? ((o.grow || 0) < 1 ? 0 : o.r) : o.r;
    if (or <= 0) continue;
    const limit = e.r + or + 30;
    const dx = o.x - e.x, dy = o.y - e.y;
    if (dx > limit || dx < -limit || dy > limit || dy < -limit) continue;   // 粗筛，跳过绝大部分障碍物
    const d = Math.hypot(dx, dy);
    if (d > limit || d < 1e-4) continue;
    if (dx * ux + dy * uy < d * 0.15) continue;                            // 在身后 / 侧后方不绕
    if (d < bestD) { bestD = d; best = o; }
  }
  if (!best) return null;
  const rx = e.x - best.x, ry = e.y - best.y;
  const rl = Math.hypot(rx, ry) || 1;
  const t1x = -ry / rl, t1y = rx / rl;                 // 障碍物切线方向
  const tgx = target.x - best.x, tgy = target.y - best.y;
  const sign = (t1x * tgx + t1y * tgy) >= 0 ? 1 : -1;  // 取朝向目标那一侧的切线
  const tx = t1x * sign, ty = t1y * sign;
  // 切向为主 + 少量朝目标的推进分量：既绕得开，也不会绕着障碍物原地转圈
  const nx = tx * 0.84 + ux * 0.16, ny = ty * 0.84 + uy * 0.16;
  const nl = Math.hypot(nx, ny) || 1;
  return { x: nx / nl, y: ny / nl };
}

function moveEnemy(e, target, dt) {
  if (e.devStatic) return;                                           // 调试：站桩敌人不移动
  if (e.freezeT > 0) return;                                        // 冰冻：完全无法移动
  if ((e.paralyzeT || 0) > 0) return;                                // 麻痹：短停顿
  const dx = target.x - e.x, dy = target.y - e.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const steer = enemySteer(e, target, ux, uy);                      // V1.61：绕障转向（无遮挡时 null，原路径不变）
  const slow = (enemySlowT > 0 ? SKILL_DEFS.slow.mul : 1) * (e.frostT > 0 ? (e.frostMul || 1) : 1)
    * ((e.frostTombT || 0) > 0 ? FROST_SWORD_CFG.slowMul : 1)
    * treeSlowMul(e) * terrainEnemyMoveMul(e) * (e.sbMeltT > 0 ? 0.85 : 1);
  const sp = enemySpeed(e) * slow;
  e.x += (steer ? steer.x : ux) * sp * dt;
  e.y += (steer ? steer.y : uy) * sp * dt;
}

function fireEnemyBullet(e, target) {
  const def = ENEMY_TYPES[e.type];
  const dx = target.x - e.x, dy = target.y - e.y;
  const len = Math.hypot(dx, dy) || 1;
  // V1.79 天气：暴风雪弹速 -15%；射手在浓雾雾区内再 -20%
  const bSpd = def.bulletSpeed * weatherBulletMul() * ((weatherId === 'fog' && inWeatherZoneAt('fog', e.x, e.y)) ? 0.8 : 1);
  enemyBullets.push({
    x: e.x, y: e.y,
    vx: (dx / len) * bSpd,
    vy: (dy / len) * bSpd,
    speed: bSpd,
    homing: !!def.homing,
    dmg: def.dmg * (e.buffDmg || 1),
    r: 5,
    // V1.74 场景小怪子弹附带负面效果（火球点燃 / 冰锥霜寒 + 低概率冻结）
    burnT: def.bulletBurn || 0,
    burnDps: def.bulletBurn ? undefined : 0,
    frostStacks: def.bulletFrost || 0,
    frostDur: PLAYER_DEBUFF_CFG.frost.dur,
    freezeChance: def.bulletFreeze || 0,
    freezeDur: PLAYER_DEBUFF_CFG.freeze.dur,
    fire: !!def.bulletFire,
    ice: !!def.bulletIce,
  });
}

// 织网者（V1.50 重做）：所有攻击都是「落点预警 → 范围结算」
// 落点处先出现红色预警圈（drawEnemyStrikes），时间到才生效；网与落岩都走这里。
function beginEliteStrike(e, kind, target) {
  const net = kind === 'net';
  const wind = net ? ELITE_NET.netWind : ELITE_NET.rockWind;
  e.castKind = kind;
  e.castX = target.x; e.castY = target.y;
  e.warnT = wind;
  enemyStrikes.push({
    kind, x: target.x, y: target.y,
    r: net ? ELITE_NET.netR : ELITE_NET.rockR,
    t: wind, maxT: wind, phase: 'warn',
    dmg: net ? 0 : enemyDmg(e) * ELITE_NET.rockMul,
  });
}

// V1.84 场景专属精英落点技能（熔核行刑者「熔火喷发」/ 寒霜督军「冰棱爆发」）：
//   与织网者同一套「落点预警圈 → 到点结算」；元素伤害 + 灼烧 / 霜寒 / 低概率冻结
function beginSceneEliteStrike(e, sc, target) {
  e.castKind = sc.kind;
  e.castX = target.x; e.castY = target.y;
  e.warnT = sc.wind;
  enemyStrikes.push({
    kind: 'scene_elite', elem: sc.elem, x: target.x, y: target.y,
    r: sc.strikeR, t: sc.wind, maxT: sc.wind, phase: 'warn',
    dmg: enemyDmg(e) * sc.dmgMul,
    burnT: sc.burnT || 0, frost: sc.frost || 0, freezeChance: sc.freezeChance || 0,
    label: sc.strikeName,
  });
}

// 落点结算：网 → 范围内所有玩家小兵尝试禁锢（各自走免疫检查）；落石 → 范围内所有玩家小兵受范围伤害
function resolveEnemyStrike(s) {
  const hits = [];
  forEachSoldierAll(so => { if (Math.hypot(so.x - s.x, so.y - s.y) <= s.r + 6) hits.push(so); });
  if (s.kind === 'net') {
    hits.forEach(so => applyNetRoot(so));
    spawnParticles(s.x, s.y, ELITE_NET.color, hits.length ? 16 : 8);
    if (hits.length) shake = Math.min(8, shake + 2);
  } else if (s.kind === 'sigil') {
    // V1.76 弹幕符印引爆：0.8 秒预警符阵后对圈内玩家结算一次低伤害范围伤害（可走出圈躲开）
    hits.forEach(so => damageSoldier(so, s.dmg, 'skill'));
    spawnParticles(s.x, s.y, '#d09bff', 22);
    spawnParticles(s.x, s.y, '#f2e3ff', 10);
    sfxExplode();
    shake = Math.min(10, shake + (hits.length ? 3 : 1));
  } else if (s.kind === 'erupt' || s.kind === 'burst') {
    // V1.78 场景 Boss 地火喷发 / 熔核爆裂 / 寒潮爆裂：范围伤害 + 对应元素负面
    const elem = s.elem || 'fire';
    hits.forEach(so => {
      const owner = playerOf(so);
      withCtx(owner, () => {
        if (!soldiers.length) return;
        damageSoldier(so, s.dmg, 'skill', elem);
        if (elem === 'fire') applyPlayerBurn(playerBurnDps(), s.burnT || 3);
        else {
          if (s.frost) applyPlayerFrost(s.frost, 2.5);
          if (s.freeze > 0 && !(squad.invulnT > 0)) {
            squad.freezeT = Math.max(squad.freezeT || 0, s.freeze * sceneElemTimeMul('ice'));
            spawnFloatText(squad.x, squad.y - 40, '冻结！', '#a9e7ff');
          }
        }
      });
    });
    spawnBlast(s.x, s.y, s.r);
    spawnParticles(s.x, s.y, elem === 'fire' ? '#ff9d3b' : '#a9e4ff', 20);
    spawnParticles(s.x, s.y, elem === 'fire' ? '#ffe2b8' : '#e8fbff', 8);
    sfxExplode();
    shake = Math.min(10, shake + (hits.length ? 4 : 1));
  } else if (s.kind === 'scene_event' || s.kind === 'scene_elite') {
    // V1.84 场景事件 / 场景专属精英：范围元素伤害 + 对应负面（火 → 灼烧 / 冰 → 霜寒 + 低概率冻结 / 毒 → 仅伤害）
    const elem = s.elem || 'fire';
    hits.forEach(so => {
      const owner = playerOf(so);
      withCtx(owner, () => {
        if (!soldiers.length) return;
        damageSoldier(so, s.dmg, 'skill', elem);
        if (elem === 'fire') {
          if (s.burnT) applyPlayerBurn(playerBurnDps(), s.burnT);
        } else if (elem === 'ice') {
          if (s.frost) applyPlayerFrost(s.frost, 2.5);
          if (s.freezeChance && rngCombat() < s.freezeChance) tryFreezePlayer(1, PLAYER_DEBUFF_CFG.freeze.dur);
        }
      });
    });
    spawnBlast(s.x, s.y, s.r);
    spawnParticles(s.x, s.y, elem === 'ice' ? '#a9e4ff' : elem === 'poison' ? '#c49bff' : '#ff9d3b', 18);
    spawnParticles(s.x, s.y, elem === 'ice' ? '#e8fbff' : elem === 'poison' ? '#efe4ff' : '#ffe2b8', 7);
    sfxExplode();
    shake = Math.min(10, shake + (hits.length ? 3 : 1));
  } else if (s.kind === 'thunder' || s.kind === 'ember' || s.kind === 'blizzard') {
    // V1.79 天气落点：雷暴（雷伤 + 麻痹）/ 火星雨（火伤 + 点燃）/ 暴风雪冰晶（冰伤 + 霜寒 + 低概率冻结）
    const isT = s.kind === 'thunder', isE = s.kind === 'ember';
    const elem = isT ? 'lightning' : (isE ? 'fire' : 'ice');
    hits.forEach(so => {
      const owner = playerOf(so);
      withCtx(owner, () => {
        if (!soldiers.length) return;
        damageSoldier(so, s.dmg, 'skill', elem);
        if (isT) {
          if (s.para && rngCombat() < s.para) applyPlayerParalyze(1);
        } else if (isE) {
          if (s.burnT) applyPlayerBurn(playerBurnDps(), s.burnT);
        } else {
          applyPlayerFrost(s.frost || 1, 2.5);
          if (s.freezeChance && rngCombat() < s.freezeChance) tryFreezePlayer(1, PLAYER_DEBUFF_CFG.freeze.dur);
        }
      });
    });
    if (isT) {
      if (!s.noSpawn) {
        // 命中普通雷元素 → 进化；未命中且场上不足 4 只 → 诞生普通雷元素；其他敌人受雷伤
        const hitW = weatherStrikeEnemies(s, 'lightning', 'thunder_elem', { dmg: s.dmg });
        if (!hitW && weatherMobCount('thunder') < WEATHER_CFG.maxMobs) spawnWeatherMob('thunder_elem', s.x, s.y);
      }
      spawnLightningBolt(s.x, s.y, 0);
      spawnParticles(s.x, s.y, '#bfe9ff', 12);
      if (typeof sfxThunder === 'function') sfxThunder();
      shake = Math.min(10, shake + (hits.length ? 3 : 1));
    } else if (isE) {
      weatherStrikeEnemies(s, 'fire', 'ember_sprite', { dmg: s.dmg, burnDps: 4, burnT: 2 });
      spawnBlast(s.x, s.y, s.r * 0.7);
      spawnParticles(s.x, s.y, '#ff9d3b', 12);
      spawnParticles(s.x, s.y, '#ffe2b8', 6);
      sfxExplode();
      shake = Math.min(10, shake + (hits.length ? 2 : 0.5));
    } else {
      weatherStrikeEnemies(s, 'ice', 'frost_wraith', { dmg: s.dmg });
      spawnParticles(s.x, s.y, '#bfe8ff', 12);
      spawnParticles(s.x, s.y, '#f2fbff', 6);
      shake = Math.min(10, shake + (hits.length ? 2 : 0.5));
    }
  } else {
    hits.forEach(so => damageSoldier(so, s.dmg, 'aoe'));
    spawnBlast(s.x, s.y, s.r);
    spawnParticles(s.x, s.y, '#b08a5a', 18);
    spawnParticles(s.x, s.y, '#7a6a58', 10);
    sfxExplode();
    shake = Math.min(10, shake + (hits.length ? 3 : 1));
  }
}

// V1.78 场景 Boss 持续地面带（冲锋留下的岩浆带 / 霜寒带、寒冰吐息留下的霜寒带）：
// 不一次性结算，按 tickEvery 周期对圈内玩家生效；没有预警阶段，直接进入 phase='zone'。
function resolveEnemyZone(s) {
  const hits = [];
  forEachSoldierAll(so => { if (Math.hypot(so.x - s.x, so.y - s.y) <= s.r + 6) hits.push(so); });
  if (!hits.length) return;
  hits.forEach(so => {
    const owner = playerOf(so);
    withCtx(owner, () => {
      if (!soldiers.length) return;
      if (s.zone === 'lava') {
        if (s.dmg > 0) damageSoldier(so, s.dmg, 'skill', 'fire');
        applyPlayerBurn(playerBurnDps(), s.burnT || 2.5);
      } else {
        applyPlayerFrost(s.frost || 1, s.frostTime || 2);
      }
    });
  });
}

function updateEnemyStrikes(dt) {
  if (!enemyStrikes.length) return;
  for (const s of enemyStrikes) {
    if (s.phase === 'zone') {
      s.t -= dt;
      s.tick = (s.tick || 0) + dt;
      if (s.t <= 0) { s.dead = true; continue; }
      if (s.tick >= (s.tickEvery || 0.5)) {
        s.tick -= (s.tickEvery || 0.5);
        resolveEnemyZone(s);
      }
      continue;
    }
    // V1.86：场景 Boss 三波震击改为跟随震击 —— 预警期间缓慢追向最近的玩家小兵（玩家移速更快可甩开）
    if (s.kind === 'burst' && s.follow && s.phase === 'warn' && s.t > 0) {
      const ft = nearestSoldier(s.x, s.y);
      if (ft) {
        const dx = ft.x - s.x, dy = ft.y - s.y, dl = Math.hypot(dx, dy);
        if (dl > 1) {
          const mv = Math.min(dl, BURST_FOLLOW_SPEED * dt);
          s.x += dx / dl * mv; s.y += dy / dl * mv;
        }
      }
    }
    s.t -= dt;
    if (s.phase === 'warn' && s.t <= 0) {
      resolveEnemyStrike(s);
      if (s.kind === 'net') { s.phase = 'active'; s.t = ELITE_NET.root; s.maxT = ELITE_NET.root; }
      else s.dead = true;
    } else if (s.phase === 'active' && s.t <= 0) {
      s.dead = true;
    }
  }
  enemyStrikes = enemyStrikes.filter(s => !s.dead);
}

// 被网缠住：给小兵所属玩家上禁锢（1.5s），结束后 3s 内免疫再次被网，避免多只织网者无限连控
function applyNetRoot(s) {
  const owner = playerOf(s);
  if (!owner) return;
  withCtx(owner, () => {
    if ((squad.rootImmuneT || 0) > 0 || squad.invulnT > 0) return;
    squadRootedT = Math.max(squadRootedT, ELITE_NET.root);
    squad.netT = Math.max(squad.netT || 0, ELITE_NET.root);
    squad.rootImmuneT = ELITE_NET.root + ELITE_NET.immune;
    spawnFloatText(s.x, s.y - 34, '被网住！', '#8ff09c');
    spawnParticles(s.x, s.y, ELITE_NET.color, 12);
    shake = Math.min(8, shake + 2);
  });
}

// ==================== 首领词条 / 契约 / 特殊弹（V1.67） ====================
function hasBossAffix(e, id) { return !!(e && e.bossAffixes && e.bossAffixes.indexOf(id) >= 0); }
function bossCdMul(e) { return (e && e.bossCdMul) || 1; }
// 随机 1 / 2 / 3 个词条（55% / 32% / 13%）：通用词条 + 该首领的专属词条，不重复
// V1.68：第 1 个词条从完整池抽；第 2 / 3 个优先从第一档（通用基础词条）抽，抽空才补专属 —— 避免多词条强度过高
function rollBossAffixes(kind, extra) {
  const pool = Object.keys(BOSS_AFFIX_DEFS).filter(id => {
    const a = BOSS_AFFIX_DEFS[id];
    return !a.kind || a.kind === kind;
  });
  const r = rngWorld();
  let n = 1;
  if (r >= 0.87) n = 3; else if (r >= 0.55) n = 2;
  n += Math.max(0, extra | 0);   // V1.81 王咒：+1 词条
  const out = [];
  const takeFrom = (cands) => {
    const idx = Math.floor(rngWorld() * cands.length) % cands.length;
    const id = cands[idx];
    pool.splice(pool.indexOf(id), 1);
    out.push(id);
  };
  for (let i = 0; i < n && pool.length; i++) {
    if (i === 0) { takeFrom(pool.slice()); continue; }
    const tier1 = pool.filter(id => BOSS_AFFIX_DEFS[id].tier === 1);
    takeFrom(tier1.length ? tier1 : pool.slice());
  }
  return out;
}
function applyBossAffixes(e, list) {
  e.bossAffixes = list.slice();
  if (hasBossAffix(e, 'haste')) { e.speed *= BOSS_AFFIX_HASTE_SPD; e.bossCdMul = BOSS_AFFIX_HASTE_CD; }
  if (hasBossAffix(e, 'ex_splitter')) e.splitLeft = (e.splitLeft || 2) + 1;   // 裂变：分裂上限 +1
}
// 「吸血」：首领自身造成的伤害按 25% 回复生命（不超过上限；飘字节流）
function bossLifesteal(e, dealt) {
  if (!e || e.dead || !hasBossAffix(e, 'vamp') || !(dealt > 0)) return;
  const heal = Math.min(e.maxHp - e.hp, dealt * BOSS_AFFIX_VAMP);
  if (heal <= 0) return;
  e.hp += heal;
  if (gameTime - (e.vampFxT || 0) > 0.3) {
    e.vampFxT = gameTime;
    spawnFloatText(e.x, e.y - e.r - 22, '+' + Math.round(heal), '#ff9db0');
  }
}
// 首领子弹的吸血：命中队伍时给带「吸血」词条的首领回血
function bossVampHeal(amount) {
  for (const e of enemies) {
    if (!e.dead && e.type === 'boss' && hasBossAffix(e, 'vamp')) { bossLifesteal(e, amount); break; }
  }
}
// 召唤者「灵魂契约」：每只存活契约随从提供免伤（上限 5 只；专属词条 8% → 12%）
function contractMinionCount() {
  let n = 0;
  for (const o of enemies) if (!o.dead && o.contractMinion) n++;
  return n;
}
function summonerBondDR(e) {
  if (!e || e.type !== 'boss' || e.kind !== 'summoner') return 1;
  const n = Math.min(SUMMONER_BOND.max, contractMinionCount());
  if (n <= 0) return 1;
  const per = hasBossAffix(e, 'ex_summoner') ? SUMMONER_BOND.drEx : SUMMONER_BOND.dr;
  return 1 - n * per;
}
// 冲锋者专属「余震」：落点震波范围 +40%
function bossShockRadius(e) { return BOSS_SHOCK.r * (hasBossAffix(e, 'ex_charge') ? 1.4 : 1); }
// 冲锋者狂暴三段冲刺命中：给被命中的玩家叠一层易伤（+10% 受伤 / 3s）
function applyChargeVuln(s) {
  if (!s) return;
  const owner = playerOf(s);
  if (!owner) return;
  withCtx(owner, () => {
    if (squad.invulnT > 0) return;
    squad.chargeVulnStacks = (squad.chargeVulnStacks || 0) + 1;
    squad.chargeVulnT = CHARGE_VULN.dur;
    spawnFloatText(s.x, s.y - bodyR() - 16, '易伤 ×' + squad.chargeVulnStacks, '#ff9d6b');
  });
}
// 弹幕者特殊子弹「奥术裂弹」：飞行 0.75s 或撞上掩体后绽开成一排小弹
// V1.91：可选 spin（rad/s）—— 弧线裂弹（「奥术回旋」），飞行中持续转向
function makeBarrageBullet(e, a, speed, dmg, spin) {
  enemyBullets.push({
    x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
    dmg: dmg * (e.buffDmg || 1), r: 5.5, color: '#b47cff',
    barrage: true, shard: false, splitT: BARRAGE_SHOT.splitTime,
    splitN: hasBossAffix(e, 'ex_barrage') ? BARRAGE_SHOT.exN : BARRAGE_SHOT.normalN,
    vamp: hasBossAffix(e, 'vamp') ? 1 : 0,
    spin: spin || 0,
  });
}
function splitBarrageBullet(b) {
  if (enemyBullets.length >= BARRAGE_SHOT.cap) return;
  const spd = Math.hypot(b.vx, b.vy) || 1;
  let ang = Math.atan2(b.vy, b.vx);
  let spreadMul = 1;
  // V1.75：裂弹绽开时朝当前玩家方向扇射（不再沿原弹道直散），逼玩家横向走位
  // V1.76：目标身上的「弹幕符印」层数会让裂弹扇面更集中（每层 -12%，最多 3 层）
  if (BARRAGE_SHOT.splitAim) {
    const tgt = nearestSoldier(b.x, b.y);
    if (tgt) {
      ang = Math.atan2(tgt.y - b.y, tgt.x - b.x);
      const ow = playerOf(tgt);
      const stacks = (ow && ow.squad && ow.squad.barrageSigil) || 0;
      spreadMul = Math.max(0.4, 1 - BARRAGE_MECH.sigilSpreadShrink * stacks);
    }
  }
  const n = b.splitN || BARRAGE_SHOT.normalN;
  for (let i = 0; i < n; i++) {
    if (enemyBullets.length >= BARRAGE_SHOT.cap) break;
    const a = ang + (i - (n - 1) / 2) * BARRAGE_SHOT.shardSpread * spreadMul;
    const s = spd * BARRAGE_SHOT.shardSpeedMul;
    enemyBullets.push({
      x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      dmg: b.dmg * BARRAGE_SHOT.shardDmgMul, r: 3.4, color: '#d6b0ff',
      barrage: true, shard: true, vamp: b.vamp || 0,
    });
  }
}

// V1.76 弹幕符印：被弹幕者的奥术裂弹命中叠 1 层（最多 3 层 / 6 秒）；满层在当前位置刻下延迟符阵（0.8 秒后炸，可躲）
function applyBarrageSigil(soldier) {
  const owner = playerOf(soldier);
  if (!owner) return;
  withCtx(owner, () => {
    if (!soldiers.length || (squad.invulnT || 0) > 0) return;
    const st = Math.min(BARRAGE_MECH.sigilMax, (squad.barrageSigil || 0) + 1);
    squad.barrageSigil = st;
    squad.barrageSigilT = BARRAGE_MECH.sigilDur;
    if (st >= BARRAGE_MECH.sigilMax) {
      squad.barrageSigil = 0;
      squad.barrageSigilT = 0;
      enemyStrikes.push({
        kind: 'sigil', x: squad.x, y: squad.y, r: BARRAGE_MECH.sigilBurstR,
        t: BARRAGE_MECH.sigilBurstDelay, maxT: BARRAGE_MECH.sigilBurstDelay, phase: 'warn',
        dmg: BARRAGE_MECH.sigilBurstDmg * enemyDmgScale(),
      });
      spawnFloatText(squad.x, squad.y - 42, '符印引爆！', '#d09bff');
    } else {
      spawnFloatText(squad.x, squad.y - 40, '弹幕符印 ×' + st, '#d09bff');
    }
  });
}

function fireBossBurst(e) {
  const n = 8;
  const dmg = 10 * (e.buffDmg || 1);
  const vamp = hasBossAffix(e, 'vamp') ? 1 : 0;   // V1.67：带「吸血」词条时，八向弹幕同样回血
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 / n) * i;
    enemyBullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, dmg, r: 5, vamp });
  }
}

// 环形弹幕（可指定发数 / 速度 / 起始角度）—— V1.67：弹幕者的子弹改为特殊「奥术裂弹」
function fireBossRing(e, count, speed, dmg, offset) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 / count) * i + (offset || 0);
    if (e.kind === 'barrage') makeBarrageBullet(e, a, speed, dmg);
    else enemyBullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, dmg: dmg * (e.buffDmg || 1), r: 5 });
  }
}

// 瞄准扇射：朝小兵方向铺开一排子弹；baseAng 可指定固定扇心（V1.76 缺口狙击用）
function fireBossFan(e, target, count, spread, speed, dmg, baseAng) {
  const base = baseAng !== undefined ? baseAng
    : (target ? Math.atan2(target.y - e.y, target.x - e.x) : rngCombat() * Math.PI * 2);
  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * spread;
    if (e.kind === 'barrage') makeBarrageBullet(e, a, speed, dmg);
    else enemyBullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, dmg: dmg * (e.buffDmg || 1), r: 5 });
  }
}

// 弹幕墙：整圈铺满并随机留缺口，必须从缺口穿过去
// V1.76 支持 cfg：{ count, speed, dmg, gapCount, noGapShot }（咏唱双缺口弹幕墙复用同一函数）
function fireBarrageWall(e, cfg) {
  const c = cfg || {};
  const n = c.count || 20;             // V1.91：18 → 20 格（缺口仍 2 格，更密）
  const speed = c.speed || 200;        // V1.91：190 → 200
  const dmg = c.dmg || 12;             // V1.91：11 → 12
  const gapCount = c.gapCount || 1;
  const gapCells = 1 + (c.gapCells || 1);           // 每个缺口占几格（默认 2 格）
  const start = Math.floor(rngCombat() * n);
  const skip = new Set();
  for (let g = 0; g < gapCount; g++) {
    const base = (start + Math.round(g * n / gapCount)) % n;
    for (let k = 0; k < gapCells; k++) skip.add((base + k) % n);
  }
  for (let i = 0; i < n; i++) {
    if (skip.has(i)) continue;
    const a = (Math.PI * 2 / n) * i;
    makeBarrageBullet(e, a, speed, dmg);
  }
  spawnParticles(e.x, e.y, '#c08bff', 16);
  // V1.76 缺口狙击：0.45 秒后朝第一个缺口方向补一轮瞄准扇射
  if (!c.noGapShot) {
    e.gapShotT = BARRAGE_MECH.gapDelay;
    e.gapShotAng = (Math.PI * 2 / n) * (start + 0.5);
  }
}

// ==================== 首领 AI（V1.25） ====================
// 行为总入口。状态优先级：位移中 > 蓄力 > 施法中 > 常规走位 + 技能模组。
// 「灵活性」由通用层提供（轨道走位 / 位移），各 Boss 只负责自己的招牌技能。
function updateBoss(e, target, dt) {
  // if (e.blinkCd > 0) e.blinkCd -= dt;   // （V1.25.1 停用）召唤者闪现的冷却，随闪现一起注释

  // 二阶段：血量降到一半后狂暴（各 Boss 的追加效果不同；失智的毁灭树人没有二阶段）
  if (!e.mindless && !e.phase2 && e.hp <= e.maxHp * 0.5) enterBossPhase2(e);

  // V1.51 隐藏 BOSS · 毁灭树人：完全独立的 AI（无场地限制、无轨道走位）
  if (e.kind === 'ruin') { updateRuinBoss(e, target, dt); return; }

  // V1.67 首领词条「再生」：每秒回复 0.4% 最大生命
  if (hasBossAffix(e, 'regen') && e.hp > 0 && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * BOSS_AFFIX_REGEN * dt);

  // V1.78 场景 Boss：被动计时（熔核僵直 / 霜甲融化）与僵直期间停止行动
  if (SCENE_BOSS_CFG[e.kind]) {
    if (e.sbStaggerCd > 0) e.sbStaggerCd = Math.max(0, e.sbStaggerCd - dt);
    if (e.sbMeltCd > 0) e.sbMeltCd = Math.max(0, e.sbMeltCd - dt);
    if (e.sbMeltT > 0) e.sbMeltT = Math.max(0, e.sbMeltT - dt);
    if (e.sbStaggerT > 0) {
      e.sbStaggerT = Math.max(0, e.sbStaggerT - dt);
      e.skillState = 'idle';
      if (e.dashT > 0) e.dashT = 0;
      return;
    }
  }

  // ---- 调试：停手的首领只走位（不出招、不放弹幕、不撞人）----
  if (e.devPeaceful) {
    if (e.dashT > 0) e.dashT = 0;                    // 取消进行中的位移，避免停在半路
    e.skillState = 'idle';
    e.castT = 0;
    moveBoss(e, target, dt);
    return;
  }

  // ---- 位移中（冲锋冲刺 / 分裂突进）：完全接管移动 ----
  // 位移距离严格按「速度 × 时长」结算（末帧只走剩余时间），不多走一帧的余量；
  // 且位移期间只吃世界边界、不吃竞技场软限制 —— 否则会被边界顶住提前停下，
  // 与地面上按 bossDashReach 画出的预警条长度对不上。
  if (e.dashT > 0) {
    const stepT = Math.min(dt, e.dashT);
    e.dashT -= dt;
    const step = e.dashSpd * stepT;
    if (!e.devStatic) {                              // 调试：站桩首领原地完成位移（伤害与表现照常）
      e.x += e.skillDirX * step;
      e.y += e.skillDirY * step;
      clampBossWorld(e);
    }
    spawnParticles(e.x, e.y, e.dashKind === 'charge' ? '#ff9d3b' : '#ffd0a0', 2);
    if (SCENE_BOSS_CFG[e.kind]) dropSceneBossTrail(e, dt);   // V1.78：冲锋路径留下岩浆带 / 霜寒带
    if (e.dashDamage > 0) {
      // 共享血池：一次位移只结算一次伤害（不随命中人数翻倍）
      if (!e.skillHit) e.skillHit = new Set();
      if (!e.skillHit.has('squad')) {
        const hit = anySoldierIn(e.x, e.y, e.r);       // V1.37：跨两名玩家判定
        if (hit) {
          e.skillHit.add('squad');
          const dmg = enemyDmg(e, e.dashDamage * enemyDmgScale());
          damageSoldier(hit, dmg, 'skill');
          // V1.67：冲锋者狂暴阶段的三段冲刺命中附带易伤（可叠层，每层 +10% 受伤 / 3s）
          if (e.kind === 'charge' && e.phase2) applyChargeVuln(hit);
          bossLifesteal(e, dmg);
        }
      }
    }
    if (e.dashT <= 0) onBossDashEnd(e);
    return;
  }

  // ---- 蓄力（冲刺前摇）：原地不动，地面显示指示条 ----
  // 蓄力前 trackFrac 比例持续把方向转向目标，之后锁定：地面上画的那条指示带与实际冲刺用的是
  // 同一个方向向量，因此「指示带指哪儿 = 首领就冲哪儿」，不会出现玩家按指示躲避却仍被撞中的误判。
  if (e.skillState === 'charge') {
    aimBossCharge(e, target, dt);
    e.skillT -= dt;
    if (e.skillT <= 0) startBossDash(e, target);
    return;
  }

  // ---- 施法中（召唤阵）：站桩读条，位置由预警圈提前告诉玩家 ----
  if (e.castT > 0) {
    e.castT -= dt;
    if (e.castT <= 0) resolveBossCast(e);
    return;
  }

  // V1.76 弹幕者二阶段咏唱：站桩读条（不移动、不普攻），交给弹幕模块推进/结算
  if (e.kind === 'barrage' && e.barrageCastT > 0) {
    updateBarrageBoss(e, target, dt);
    return;
  }

  // V1.78 场景 Boss：熔岩弹幕 / 寒冰吐息前摇期间站定（只推进模块、不移动）
  if (SCENE_BOSS_CFG[e.kind] && (e.sbFanWind > 0 || e.sbBreathT > 0)) {
    updateSceneBoss(e, target, dt);
    return;
  }

  // ---- 常规：维持距离 + 绕圈 ----
  moveBoss(e, target, dt);
  e.atkCd -= dt;
  if (target !== squad) {
    const d = Math.hypot(e.x - target.x, e.y - target.y);
    if (d < e.r + bodyR() + CONTACT_PAD && e.atkCd <= 0) {
      const dmg = enemyDmg(e);
      damageSoldier(target, dmg);
      // V1.86：场景 Boss（熔核巨像 / 霜牙领主）近战接触附带自身场景元素（点燃 / 霜寒）
      const sbCfg = SCENE_BOSS_CFG[e.kind];
      if (sbCfg) applySceneHitDebuff(target, e, { elem: sbCfg.passive, burnChance: 0.55, freezeChance: 0.12 });
      bossLifesteal(e, dmg);
      e.atkCd = 1.0;
    }
  }

  if (e.kind === 'barrage') updateBarrageBoss(e, target, dt);
  else if (e.kind === 'summoner') updateSummonerBoss(e, target, dt);
  else if (e.kind === 'splitter') updateSplitterBoss(e, target, dt);
  else if (SCENE_BOSS_CFG[e.kind]) updateSceneBoss(e, target, dt);   // V1.78 场景 Boss 常驻模块
  else updateChargeBoss(e, target, dt);

  // 通用八向弹幕：给不走「技能模组」的 Boss 兜底（弹幕者 / 场景 Boss 有完整模块，不需要）
  if (e.kind !== 'barrage' && !SCENE_BOSS_CFG[e.kind]) {
    if (e.burstWarnT > 0) {
      e.burstWarnT -= dt;                                  // V1.35：先亮 0.5s 蓄能环再放弹幕
      if (e.burstWarnT <= 0) {
        fireBossBurst(e);
        e.burstCd = (e.kind === 'summoner' ? 3.5 : (e.phase2 ? 2 : 2.5)) * bossCdMul(e);
      }
    } else {
      e.burstCd -= dt;
      if (e.burstCd <= 0) e.burstWarnT = ENEMY_WARN_MIN;
    }
  }
}

// 首领位置约束：不越出世界；有竞技场时不跑出「场地 + 220」。
// 它是「维持距离」型 AI，不做约束会绕着玩家一路漂到玩家够不到的地方。
function clampBossInWorld(e) {
  clampBossWorld(e);
  if (!bossArena) return;
  const dx = e.x - bossArena.x, dy = e.y - bossArena.y;
  const d = Math.hypot(dx, dy);
  const lim = bossArena.r + 220;
  if (d > lim) { e.x = bossArena.x + (dx / d) * lim; e.y = bossArena.y + (dy / d) * lim; }
}

// 仅世界边界。冲刺 / 突进期间用它：位移是短促的爆发，允许短暂越出竞技场软范围，
// 换来的好处是「位移距离 = 预警条长度」，玩家能按指示带准确读出落点。
function clampBossWorld(e) {
  e.x = Math.max(e.r, Math.min(WORLD.w - e.r, e.x));
  e.y = Math.max(e.r, Math.min(WORLD.h - e.r, e.y));
}

// 轨道走位：维持各自的中距离（orbitR）+ 横向绕圈。
// 绕行方向在出场时随机定一次就不再改（V1.26.3）：首领移速远低于部队，来回折返只会看着像走蛇形。
// 朝向做平滑处理，避免每帧改向导致的抖动；减速 / 冰冻沿用与小怪一致的规则。
function moveBoss(e, target, dt) {
  if (e.devStatic) return;                       // 调试：站桩首领不做轨道走位
  if (e.freezeT > 0) return;
  if ((e.paralyzeT || 0) > 0) return;

  const orbitR = (BOSS_KINDS[e.kind] || {}).orbitR || 250;
  const dx = target.x - e.x, dy = target.y - e.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;

  // 径向修正按偏差比例给：越接近 orbitR 修正越小，首领真正停在目标距离上。
  // 旧版是「出死区就给满速」的开关式，落点会停在死区边缘（实测冲锋者停在 206、分裂者停在 60），
  // 叠上频繁折返，看起来就是「原地打转」。
  const radial = Math.max(-1, Math.min(1, (d - orbitR) / BOSS_MOVE.band));

  const vx = ux * radial + (-uy * e.orbitDir) * BOSS_MOVE.strafe;
  const vy = uy * radial + (ux * e.orbitDir) * BOSS_MOVE.strafe;
  const slow = (enemySlowT > 0 ? SKILL_DEFS.slow.mul : 1) * (e.frostT > 0 ? (e.frostMul || 1) : 1) * treeSlowMul(e) * terrainEnemyMoveMul(e);
  const sp = enemySpeed(e) * slow;

  const want = Math.atan2(vy, vx);
  if (e.moveAng == null) e.moveAng = want;
  let diff = want - e.moveAng;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const maxTurn = BOSS_MOVE.turnRate * dt;
  e.moveAng += Math.max(-maxTurn, Math.min(maxTurn, diff));

  e.x += Math.cos(e.moveAng) * sp * dt;
  e.y += Math.sin(e.moveAng) * sp * dt;
  clampBossInWorld(e);
}

// （V1.25.1 停用）通用位移（后跃 / 突进）：速度 = 距离 / 固定时长，走「爆发式移动」而不是堆基础移速。
// 现在没有调用方（唯一的调用者「弹幕者后跃」已注释），整段保留以便恢复。
// function bossLeap(e, angle, dist) {
//   e.skillDirX = Math.cos(angle);
//   e.skillDirY = Math.sin(angle);
//   e.dashSpd = dist / BOSS_LEAP.time;
//   e.dashT = BOSS_LEAP.time;
//   e.dashDamage = 0;
//   e.dashKind = 'leap';
// }

// 进入冲刺蓄力。wind 可缩短（二阶段连冲用）
// 每次都把方向清空，让 aimBossCharge 在蓄力第一帧直接朝向玩家：否则方向会从「上一次冲刺的方向」
// 继续转，而连冲段前摇只有 0.45s（追踪窗口 0.18s × 6 rad/s ≈ 62°），玩家跑到背后就再也转不过来 ——
// 实测连冲段平均偏 68°、最差 120°，等于冲着空气冲。
function enterBossCharge(e, wind) {
  e.skillState = 'charge';
  const w = Math.max(wind || BOSS_SKILL.chargeTime, ENEMY_WARN_MIN);   // 连冲段也保证 ≥0.5s 预警
  e.skillT = w;
  e.chargeWind = w;
  e.skillDirX = 0;
  e.skillDirY = 0;
}

// 蓄力期间的瞄准：前 trackFrac 比例按 aimRate 把冲刺方向逐渐转到目标身上，之后**锁定方向**。
// 追踪阶段让指示带先指向玩家（冲刺不至于白放），锁定阶段留出明确的躲避窗口。
// 画在地面上的指示带读的就是 e.skillDirX/Y，冲刺也用它 —— 两者天然一致（锁定后一起停住）。
function aimBossCharge(e, target, dt) {
  if (!target) return;
  const dx = target.x - e.x, dy = target.y - e.y;
  if (Math.hypot(dx, dy) < 1) return;
  const want = Math.atan2(dy, dx);
  if (!e.skillDirX && !e.skillDirY) {              // 首次冲刺：直接朝向目标
    e.skillDirX = Math.cos(want);
    e.skillDirY = Math.sin(want);
    return;
  }
  // 追踪窗口结束 → 方向锁定（前摇越短，窗口也越短）
  const wind = e.chargeWind || BOSS_SKILL.chargeTime;
  if (wind - e.skillT >= wind * BOSS_SKILL.trackFrac) return;
  let cur = Math.atan2(e.skillDirY, e.skillDirX);
  let diff = want - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const maxTurn = BOSS_SKILL.aimRate * dt;
  cur += Math.max(-maxTurn, Math.min(maxTurn, diff));
  e.skillDirX = Math.cos(cur);
  e.skillDirY = Math.sin(cur);
}

// 一次冲刺实际能走的距离：撞到世界边界就缩短（与位移时的 clampBossWorld 一致）。
// 指示带的长度也用它，这样箭头尖端画在哪儿，首领就停在哪儿。
function bossDashReach(e, ax, ay) {
  const want = BOSS_SKILL.dashSpeed * BOSS_SKILL.dashTime;
  let lim = want;
  const pad = 2;
  if (ax > 1e-4) lim = Math.min(lim, (WORLD.w - e.r - pad - e.x) / ax);
  else if (ax < -1e-4) lim = Math.min(lim, (e.r + pad - e.x) / ax);
  if (ay > 1e-4) lim = Math.min(lim, (WORLD.h - e.r - pad - e.y) / ay);
  else if (ay < -1e-4) lim = Math.min(lim, (e.r + pad - e.y) / ay);
  return Math.max(0, lim);
}

// 蓄力结束 → 真的冲出去（方向沿用蓄力期间瞄准好的 e.skillDirX/Y）
function startBossDash(e, target) {
  if (!e.skillDirX && !e.skillDirY) {              // 兜底：没有瞄准数据时朝目标
    const a = target ? Math.atan2(target.y - e.y, target.x - e.x) : rngCombat() * Math.PI * 2;
    e.skillDirX = Math.cos(a);
    e.skillDirY = Math.sin(a);
  }
  e.skillState = 'idle';
  e.dashSpd = bossDashReach(e, e.skillDirX, e.skillDirY) / BOSS_SKILL.dashTime;
  e.dashT = BOSS_SKILL.dashTime;
  const cfg = SCENE_BOSS_CFG[e.kind];
  e.dashDamage = cfg ? cfg.charge.dmg : BOSS_SKILL.damage;   // V1.78：场景 Boss 冲锋伤害走自己的配置
  e.dashKind = 'charge';
  e.skillHit = new Set();
  if (cfg) e.sbTrailT = 0;                                    // 冲锋起步立刻落第一块岩浆 / 霜寒带
  sfxExplode();
  shake = Math.min(10, shake + 3);
}

// 位移结束：冲锋要结算落点震波，并决定要不要接下一段连冲
function onBossDashEnd(e) {
  const kind = e.dashKind;
  e.dashDamage = 0;
  e.dashKind = '';
  if (kind !== 'charge') return;
  // V1.78 场景 Boss：不震波（伤害在路径岩浆 / 霜寒带），狂暴最多二连冲
  const cfg = SCENE_BOSS_CFG[e.kind];
  if (cfg) {
    spawnBlast(e.x, e.y, 52);
    spawnParticles(e.x, e.y, cfg.passive === 'fire' ? '#ff9d3b' : '#9fd8ff', 14);
    sfxExplode();
    shake = Math.min(10, shake + 2);
    if (e.phase2 && e.chargeCombo < 1) {
      e.chargeCombo++;
      enterBossCharge(e, BOSS_SKILL.comboWind * bossCdMul(e));
    } else {
      e.chargeCombo = 0;
      e.sbChargeCd = cfg.charge.cd * sceneBossCdMul(e);
      e.sbCastCd = 0.6;
    }
    return;
  }
  bossShockwave(e);
  if (e.phase2 && e.chargeCombo < 2) {                 // 二阶段：最多三段连冲
    e.chargeCombo++;
    enterBossCharge(e, BOSS_SKILL.comboWind * bossCdMul(e));   // V1.67：连冲间隔 0.5s → 1.0s（不再紧贴连撞）
  } else {
    e.chargeCombo = 0;
    e.skillCd = BOSS_SKILL.cooldown * bossCdMul(e);
  }
}

// 冲锋落点震波：冲刺结束原地炸一圈，逼玩家不要在落点站桩
function bossShockwave(e) {
  const sr = bossShockRadius(e);                          // V1.67 专属词条「余震」：半径 ×1.4
  spawnBlast(e.x, e.y, sr * 0.8);
  spawnParticles(e.x, e.y, '#ff9d3b', 16);
  sfxExplode();
  shake = Math.min(10, shake + 3);
  const hit = anySoldierIn(e.x, e.y, sr);                 // V1.37：跨两名玩家判定
  if (hit) {
    const dmg = enemyDmg(e, BOSS_SHOCK.dmg * enemyDmgScale());
    damageSoldier(hit, dmg, 'skill');
    bossLifesteal(e, dmg);
  }
}

function enterBossPhase2(e) {
  e.phase2 = true;
  shake = Math.min(12, shake + 6);
  spawnParticles(e.x, e.y, '#ffd54f', 28);
  showBanner(e.kind === 'ruin' ? '毁灭树人 · 狂暴！' : 'BOSS 狂暴化！', 1.6);
  sfxExplode();
  if (e.kind === 'ruin') { if (!e.mindless) e.seedCd = Math.min(e.seedCd === undefined ? HIDDEN_BOSS.seedCd : e.seedCd, 0.8); }   // 狂暴：更快播撒种子 + 移速 ×1.6（见 updateRuinBoss / moveRuinToward）
  else if (e.kind === 'splitter') spawnMinionsAround(e, 'elite', 2);      // 分裂者：再裂出两个精英
  else if (e.kind === 'summoner') spawnMinionsAround(e, 'fast', 4, { contractMinion: true });   // V1.67：同样算契约随从
  else if (e.kind === 'charge') enterBossCharge(e, Math.max(ENEMY_WARN_MIN, BOSS_SKILL.chargeTime * 0.5 * bossCdMul(e)));  // 冲锋者：立刻起手
  else if (e.kind === 'barrage') { e.burstCd = 0.4; e.barrageCastCd = 4.0; }   // 弹幕者：立刻开一轮；V1.76 稍后进入首次咏唱
  else if (SCENE_BOSS_CFG[e.kind]) {
    // V1.78 场景 Boss 狂暴：技能组不换，只缩短冷却 / 提前爆裂阈值 / 加速；清掉正在蓄的条，立刻进入高节奏
    const cfg = SCENE_BOSS_CFG[e.kind];
    e.sbBurstNext = Math.min(e.sbBurstNext > 0 ? e.sbBurstNext : cfg.burst.p2Start, cfg.burst.p2Start);
    e.sbAoeCd = Math.min(e.sbAoeCd > 0 ? e.sbAoeCd : cfg.aoe.cd, 1.2);
    e.sbFanCd = Math.min(e.sbFanCd > 0 ? e.sbFanCd : cfg.fan.cd, 1.0);
    e.sbChargeCd = Math.min(e.sbChargeCd > 0 ? e.sbChargeCd : cfg.charge.cd, 1.6);
    e.sbSummonCd = Math.min(e.sbSummonCd > 0 ? e.sbSummonCd : cfg.summon.cd, 2.0);
    e.sbCastCd = 0.5;
    e.speed *= 1.15;                                   // P2 移速 +15%（与 sceneBossWindMul 的冷却 / 前摇缩减叠加）
    if (e.skillState === 'charge') { e.skillState = 'idle'; e.skillT = 0; }
    e.sbFanWind = 0; e.sbBreathT = 0;
    e.sbComboMax = 2;
    spawnParticles(e.x, e.y, cfg.passiveColor, 18);
  }
}

// 冲锋者：蓄力 → 冲刺（二阶段三段连冲）→ 落点震波
function updateChargeBoss(e, target, dt) {
  e.skillCd -= dt;
  if (e.skillCd <= 0) enterBossCharge(e, BOSS_SKILL.chargeTime);
}



// 场景 Boss（熔核巨像 / 霜牙领主）已搬到 js/scenes.js
// ==================== 死亡原因（V1.35 第二阶段需求 5） ====================
// 小兵共享血池归零就结算。结算页要能说清「这一下是什么打死的」，所以每次掉血都带一个来源标签：
//   melee 近战接触 / aoe 范围爆炸 / shot 敌弹 / skill 首领技能 / env 藤蔓等环境机制
const HURT_CAUSES = {
  melee: { kill: '被近战伤害击杀', from: '近战伤害' },
  aoe:   { kill: '被范围爆炸命中阵亡', from: '范围爆炸' },
  shot:  { kill: '被敌弹击中阵亡', from: '敌方子弹' },
  skill: { kill: '被首领技能命中阵亡', from: '首领技能' },
  env:   { kill: '被藤蔓 / 环境机制拖住阵亡', from: '藤蔓 / 环境机制' },
  terrain: { kill: '被地形（毒雾 / 裂隙）伤害击杀', from: '毒雾 / 裂隙' },
  burn:  { kill: '被灼烧伤害击杀', from: '灼烧 / 余烬裂缝' },
};
let hurtBy = {};          // 本局各类来源累计造成的扣血（结算页排序用）
let lastHurt = '';        // 最后一次「扣到血」的来源

function damageSoldier(s, dmg, cause, elem) {
  if (!s) return;
  // V1.37：伤害一律记在**这个小兵的主人**头上。敌人 / 敌方子弹是在全局上下文（= 本机玩家）
  // 里跑的，直接扣会把客机挨的打算到房主身上 —— 所以先切到主人的上下文再走原来的逻辑。
  const owner = playerOf(s);
  if (owner !== activePlayer) { withCtx(owner, () => damageSoldier(s, dmg, cause, elem)); return; }
  if (!soldiers.length) return;
  // V1.69 血契「背水一战」：锁血期间生命固定在 1、免疫一切伤害（V1.71：0.8s 且本局仅一次）
  if ((squad.lastStandT || 0) > 0) { squadHp = 1; return; }
  if (squad.invulnT > 0) return;
  if (stats.dodge > 0 && rngCombat() < stats.dodge) {
    spawnParticles(s.x, s.y, '#9fe0ff', 4);
    // V1.86：成功闪避时在角色头顶标出 MISS（0.22s 节流，避免多段伤害刷屏）
    if (!((squad.missT || 0) > 0)) {
      squad.missT = 0.22;
      spawnFloatText(s.x, s.y - 26, 'MISS', '#9fe0ff');
    }
    return;
  }
  if (elem) dmg *= sceneElemDmgMul(elem);   // V1.75：场景全局元素增伤（敌人的火 / 冰攻击同样吃）
  dmg *= stats.damageTaken;
  // V1.71 血契「赏金猎人」副作：本局每累计获得 2000 金币，受到伤害 +1%（易伤；V1.91 放宽）
  const bountyVuln = bountyVulnBonus();
  if (bountyVuln > 0) dmg *= 1 + bountyVuln;
  // V1.73 饮血体质虚弱：受到伤害 +15%（V1.91：+20% → +15%）
  if ((squad.weakT || 0) > 0) dmg *= 1 + BLOODBOND_PACT.weakVuln;
  // V1.67 冲锋者易伤：狂暴三段冲刺命中叠层，每层 +10% 受伤（持续 3s）
  if ((squad.chargeVulnStacks || 0) > 0) dmg *= 1 + CHARGE_VULN.pct * squad.chargeVulnStacks;
  // 原子守护（V1.35；V1.89：有盾减伤 -50% → -35%）：有护盾时 ×0.65，没有护盾时 ×2
  if (stats.atomicGuard) dmg *= squad.shield > 0 ? 0.65 : 2;
  if (squad.shield > 0) {
    if (stats.shieldDamageTaken < 1) dmg *= stats.shieldDamageTaken;   // V1.31「有护盾时受伤 ×0.6」这类主属性
    const raw = dmg;                                  // 「受到伤害」：护盾吸收前的这一份 —— 盾反 / 炸开的计算基准
    const shieldBefore = squad.shield;
    const absorb = Math.min(squad.shield, dmg);
    squad.shield -= absorb;
    squad.shieldRegenTimer = shieldRegenDelay();      // V1.35：延迟受「坚定守护」削减
    dmg -= absorb;
    // 盾反（V1.35）：护盾激活期间，受到伤害反弹一部分给周围敌人
    // V1.88：反弹伤害 = 受击原始伤害 × 反弹比例 + 当前护盾上限 × 护盾值加成比例
    const shieldBonusFlat = squad.shieldMax * (stats.shieldThornsShieldPct || 0);
    if (stats.shieldThornsPct > 0 && thornsDepth === 0) {
      thornsDepth++;
      const thornsDmg = raw * stats.shieldThornsPct + shieldBonusFlat;
      for (const e of enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - s.x, e.y - s.y) > SHIELD_BURST_R + e.r) continue;
        hitEnemy(e, thornsDmg, 0, 0);
      }
      thornsDepth--;
    }
    // 伤害超出护盾量 → 护盾炸开：对四周小范围造成爆炸伤害与击退
    if (raw > shieldBefore) {
      if (stats.shieldBurstPct > 0) shieldBurstAt(s, raw * stats.shieldBurstPct + shieldBonusFlat);
      if (stats.atomicGuard) atomicShieldBurst(s, raw);   // 原子守护：大范围伤害 + 一次性点燃 / 减速
    }
    if (dmg <= 0) return;
  }
  squad.shieldRegenTimer = shieldRegenDelay();      // V1.59：破盾后掉血同样刷新恢复计时（须连续 5 秒未受击才回盾）
  // V1.69 血契「背水一战」：这次伤害会致死 → 触发锁血 0.8s / 击退 / 期间伤害 +60%（V1.71：本局仅一次）
  if (squadHp - dmg <= 0 && squad.altarPacts && squad.altarPacts.lastStand && !squad.lastStandUsed) {
    triggerLastStand(s);
    return;
  }
  squadHp -= dmg;                                   // 伤害统一进共享血池
  // 记死亡原因（只统计真正扣到血的那部分，扣盾不算）
  const ck = HURT_CAUSES[cause] ? cause : 'melee';
  hurtBy[ck] = (hurtBy[ck] || 0) + dmg;
  lastHurt = ck;
  // 装备「荆棘」：受伤时对周围敌人反伤（伤害量按本次受伤比例，随敌人强度自然成长）
  if (stats.thorns > 0 && thornsDepth === 0) {
    thornsDepth++;
    for (const e of enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - s.x, e.y - s.y) > THORNS_RADIUS + e.r) continue;
      hitEnemy(e, dmg * stats.thorns, 0, 0);
    }
    thornsDepth--;
  }
  spawnDamageNumber(s.x, s.y - bodyR(), dmg, '#ff5555');
  sfxHurt();
  // 受伤免疫：冷却好了才触发，触发后同时进入免疫与冷却（冷却从触发时刻起算）
  if (stats.invulnDuration > 0 && squad.invulnCdT <= 0) {
    squad.invulnT = stats.invulnDuration;
    squad.invulnCdT = INVULN_CD;
  }
  spawnParticles(s.x, s.y, '#ff5555', 4);
  dropSoldiersToFitPool();                          // 血池不足一格就少一个小人
}

// 盾反 · 护盾炸开（V1.35）：伤害超出护盾量时对四周小范围造成爆炸伤害并击退
function shieldBurstAt(s, dmg) {
  spawnBlast(s.x, s.y, SHIELD_BURST_R);
  spawnParticles(s.x, s.y, '#8fdcff', 16);
  sfxExplode();
  for (const e of enemies) {
    if (e.dead) continue;
    const dx = e.x - s.x, dy = e.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > SHIELD_BURST_R + e.r) continue;
    hitEnemy(e, dmg, 0, 0);
    if (e.type !== 'boss' && e.kbT <= 0) {       // Boss 免疫击退
      const kl = d || 1;
      e.kbx = (dx / kl) * SHIELD_BURST_KNOCK;
      e.kby = (dy / kl) * SHIELD_BURST_KNOCK;
      e.kbT = 1;
    }
  }
}

// 原子守护（V1.35）：护盾破裂时触发大范围伤害，并附带一次性点燃与减速
function atomicShieldBurst(s, dmg) {
  spawnBlast(s.x, s.y, ATOMIC_BURST_R);
  spawnParticles(s.x, s.y, '#c8f0ff', 24);
  sfxExplode();
  for (const e of enemies) {
    if (e.dead) continue;
    if (Math.hypot(e.x - s.x, e.y - s.y) > ATOMIC_BURST_R + e.r) continue;
    hitEnemy(e, dmg, 0, 0);
    applyBurn(e, BURN_DPS, BURN_TIME);                 // 一次性点燃
    tryApplyFrost(e, 0.55, FROST_TIME);                // 一次性减速
  }
}

// ==================== 宝箱（V1.55） ====================
// 开启结果三选一：少量金币 / 大量金币 / 1~3 张「已选路线」上的卡牌。
function rollChestWeight(pairs) {
  const total = pairs.reduce((s, p) => s + p[1], 0);
  let r = rngCombat() * total;
  for (const p of pairs) { r -= p[1]; if (r <= 0) return p[0]; }
  return pairs[pairs.length - 1][0];
}
function chestCoinAmount(kind) {
  const rg = kind === 'large' ? CHEST_CFG.coinLarge : CHEST_CFG.coinSmall;
  return rg[0] + Math.floor(rngCombat() * (rg[1] - rg[0] + 1));
}
// 本局「已选择的路线」：选过对应路线卡（routePicks）+ 当前携带的武器（含通用武器卡 route）+
//   已选过的宠物 / 火焰 / 霜冻 / 守护线（这些卡没有 route 字段，按卡牌 / 已获得 id 反推）。
function chosenBuildRoutes() {
  const set = new Set();
  for (const k of Object.keys(routePicks)) if ((routePicks[k] || 0) > 0) set.add(k);
  weapons.forEach(w => { if (w && w.type) set.add(w.type); });
  if (cardLv('enchant-fire') > 0 || appliedIds.has('enchant-fire')) set.add('fire');
  if (cardLv('enchant-frost') > 0 || appliedIds.has('enchant-frost')) set.add('frost');
  if (appliedIds.has('shield') || appliedIds.has('guardian') || appliedIds.has('shield-thorns') || appliedIds.has('guardian-steady')) set.add('guard');
  for (const id of appliedIds) { if (String(id).startsWith('pet-')) { set.add('pet'); break; } }
  return set;
}
// 宝箱卡池：只从「已选择路线」上的当前可抽卡里取（buildUpgradePool 已处理前置 / 上限 / 已获得）
function chestCardPool() {
  const chosen = chosenBuildRoutes();
  return buildUpgradePool().filter(u => {
    const r = cardAffinityOf(u) || u.route;
    return !!r && chosen.has(r);
  });
}
// 逐张抽取并直接生效（每抽一张重建卡池：互斥卡 / 一次性卡 / 前置条件都按最新状态判定）
function chestPickCards(n) {
  const picked = [];
  for (let i = 0; i < n; i++) {
    const pool = chestCardPool();
    if (!pool.length) break;
    const total = pool.reduce((s, u) => s + cardDrawWeight(u), 0);
    let r = rngCombat() * total;
    let idx = 0;
    for (let j = 0; j < pool.length; j++) {
      r -= cardDrawWeight(pool[j]);
      if (r <= 0) { idx = j; break; }
    }
    const card = pool[idx];
    applyUpgradeCard(card);
    picked.push(card.name);
  }
  return picked;
}
function chestGrantCoins(x, y, n) {
  const gain = Math.round(gainCoins(Math.max(0, n * (gearCoinMul || 1))));
  spawnFloatText(x, y - 16, `+${gain} 金币`, '#ffd54f');
  spawnParticles(x, y, '#ffd54f', 12);
  sfxPickup();
  return gain;
}
// 开启一个宝箱：返回本次结果（供测试 / 表现使用）
function openChestReward(x, y) {
  const kind = rollChestWeight(CHEST_CFG.kindWeights);
  spawnParticles(x, y, '#ffd54f', 16);
  if (kind === 'cards') {
    const n = rollChestWeight(CHEST_CFG.cardCounts);
    const names = chestPickCards(n);
    if (names.length) {
      spawnFloatText(x, y - 16, `宝箱：${names.join('、')}`, '#ffe066');
      sfxPickup();
      return { kind: 'cards', cards: names, coins: 0 };
    }
    // 已选路线暂时没有可抽卡（例如路线卡全满）→ 改为大量金币，宝箱不空
    const gain = chestGrantCoins(x, y, chestCoinAmount('large'));
    return { kind: 'large', cards: [], coins: gain };
  }
  const gain = chestGrantCoins(x, y, chestCoinAmount(kind));
  return { kind, cards: [], coins: gain };
}

function updateDrops(dt) {
  const pr = pickupRange();
  for (const d of drops) {
    const dx = squad.x - d.x, dy = squad.y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist < pr && dist > 0) {
      d.x += (dx / dist) * 360 * dt;
      d.y += (dy / dist) * 360 * dt;
    }
    if (dist < 28) {
      d.dead = true;
      collectXp(d.value);
      learnTag('经验光球：走过去自动吸取');
      guideAdvance('pickup');
    }
  }
  drops = drops.filter(d => !d.dead);
  // V1.55：宝箱 —— 走近自动开启（不磁吸）；V1.78：伪装宝箱（mimic）靠近 60px 先触发成宝箱怪
  for (const c of chests) {
    if (c.mimic) {
      if (Math.hypot(squad.x - c.x, squad.y - c.y) < MIMIC_CFG.triggerR) {
        c.dead = true;
        spawnEnemy('mimic', c.x, c.y, { revealT: MIMIC_CFG.revealTime });
      }
      continue;
    }
    if (Math.hypot(squad.x - c.x, squad.y - c.y) < CHEST_CFG.pickupR) {
      c.dead = true;
      openChestReward(c.x, c.y);
    }
  }
  chests = chests.filter(c => !c.dead);
}

// ==================== 怪物成长（V1.39：全部改为随波次线性、无阶跃） ====================
// 旧版血量 / 伤害按「未击败首领 / 击败后」分段，并带二次项与击杀首领时的 +0.55 / +0.10 阶跃；
// 经验只在击败首领时 +20%，同样会在首领阵亡瞬间跳变。V1.39 起三者统一为「每波固定增量」：
//   血量 +10% / 波、伤害 +4% / 波、经验 +2% / 波、移速 +1% / 波（移速上限 +60%）。
// 不再读取 bossKills（仅首领血量仍按已击败首领数 1+bossKills 递增）；前 3 波新手减负仍保留。
const ENEMY_GROWTH = {
  hp: 0.10,      // 前 10 波：每波基础血量倍率 +10%（第 n 波 = 1 + 0.10 × (n - 1)）
  dmg: 0.04,     // 前 10 波：每波伤害倍率 +4%
  xp: 0.02,      // 每波经验获取倍率 +2%
  speed: 0.01,   // 每波移速倍率 +1%（封顶 1.6）
  // V1.60：第 11 波起（首个 Boss 之后）进入中后期，血量 / 伤害成长斜率上调
  // V1.89：中后期再大幅上调（中后期「切菜」）—— 中后期每波血量 0.20 → 0.32、伤害 0.07 → 0.11（前 10 波不变）
  midWave: 10,   // 前 10 波按基础斜率；wave > 10 的每波改按中后期斜率
  midHp: 0.32,   // 中后期每波血量 +32%（V1.60 为 +20%）
  midDmg: 0.11,  // 中后期每波伤害 +11%（V1.60 为 +7%）
};
function enemyWave() { return Math.max(0, wave - 1); }
function lateWave() { return Math.max(0, wave - ENEMY_GROWTH.midWave); }
function xpScale() { return 1 + ENEMY_GROWTH.xp * enemyWave(); }
function enemyHpScale() { return 1 + ENEMY_GROWTH.hp * enemyWave() + (ENEMY_GROWTH.midHp - ENEMY_GROWTH.hp) * lateWave(); }
function enemyDmgScale() { return 1 + ENEMY_GROWTH.dmg * enemyWave() + (ENEMY_GROWTH.midDmg - ENEMY_GROWTH.dmg) * lateWave(); }
function enemySpeedScale() { return Math.min(1.6, 1 + ENEMY_GROWTH.speed * enemyWave()); }

// 新手阶段（V1.35 第二阶段需求 2）：**前 3 波**小怪接触伤害更低。
//   V1.41：原先前 3 波出怪间隔统一 ×1.3（波 1 要 5.2s 一只），清完一只就空场等刷怪；
//   改为按波略密：波 1 ×0.80（3.2s）/ 波 2 ×0.90（2.67s）/ 波 3 ×1.10（2.59s），第 4 波起为 1。
//   V1.42：不再继续加密度，改为「逼走位」——前 3 波远程怪占比 18% → 30%（见 pickType）、小怪移速 ×1.1。
//   V1.43：前 3 波近战怪（grunt / fast）血量 ×1.3 —— 让它们没那么快被秒、能真正走到玩家身边逼出移动；
//     远程怪不加（远程本来就不贴脸），避免「又肉又在远处射」把新手直接打穿。
const EARLY_WAVES = 3;
const EARLY_SPAWN_MUL = [0.80, 0.90, 1.10];
const EARLY_SPEED_MUL = 1.1;
const EARLY_MELEE_HP_MUL = 1.3;
function earlyEase() { return wave <= EARLY_WAVES && bossKills === 0; }
function earlySpawnMul() { return earlyEase() ? (EARLY_SPAWN_MUL[wave - 1] ?? 1) : 1; }
function earlyDmgMul() { return earlyEase() ? 0.7 : 1; }
function earlySpeedMul() { return earlyEase() ? EARLY_SPEED_MUL : 1; }
function earlyHpMul(t) { return earlyEase() && (t === 'grunt' || t === 'fast') ? EARLY_MELEE_HP_MUL : 1; }
// 出怪倍率：每个 Boss +12%；第一个 Boss 后基础值再抬一档，并随波次持续增长
function spawnScale() {
  let s = 1 + 0.12 * bossKills;
  if (bossKills >= 1) s += 0.10 + 0.05 * Math.max(0, wave - 10);
  return s;
}
// 双人难度放大（V1.37）：单人时恒为 1 —— **零行为变化**（`players.length - 1 === 0`）。
//   实测依据（同一套 build 打同一批靶子、同一随机种子）：两人队伍的总输出是单人的
//   **1.84 ~ 1.98 倍**（只用步枪时正好 2.00 倍），而怪的血量 / 数量原本一点没变 —— 所以双人明显更轻松。
//   这里把「压力」按同一比例补回来：**血量 ×1.6 与出怪节奏 ×1.25 相乘正好 2.0 倍**，
//   与实测区间基本对齐（刻意略高一点点，别让合作变成「更累」）。
//   伤害刻意不动：两名玩家各有各的血池、怪又会分成两拨，受伤本来就比单人宽松。
//   出怪节奏走 `spawnInterval()` 的 pace（间隔 = 4.8 / pace，pace ×1.25 → 间隔 ×0.8）；
//   血量在 `spawnEnemy()` 里乘 —— 首领 / 精英 / 分裂子体 / 被召唤的小怪都同一条路，一起放大。
const COOP_HP = 0.6, COOP_SPAWN = 0.25;      // 每多一名玩家叠加的比例
function coopExtra() { return Math.max(0, players.length - 1); }
function coopHpMul() { return 1 + COOP_HP * coopExtra(); }
function coopSpawnMul() { return 1 + COOP_SPAWN * coopExtra(); }
// 首领血量倍率（V1.11 大幅加强）：第 1 个首领为基准，之后每个 +100%（后期血量是旧版的数倍）
function bossHpScale() { return 1 + bossKills; }
// 单只小怪的最终基础血量（精英 / 树怪走折半曲线，见 HEAVY_HP_CURVE；V1.38 再乘全时段上调 ENEMY_HP_MUL；
// V1.43 前 3 波近战怪再乘 earlyHpMul）
function scaledEnemyHp(t) {
  const s = enemyHpScale();
  const heavy = HEAVY_HP_CURVE[t];
  return ENEMY_TYPES[t].hp * (heavy ? 1 + (s - 1) * heavy : s) * ENEMY_HP_MUL * earlyHpMul(t);
}

function collectXp(v) {
  xp += v * xpScale() * ringRewardMul();   // V1.81 七咒之戒：经验同样按咒值放大
  if (xp >= xpToNext) {
    // V1.82 修复：击杀 Boss 同帧拾取经验球时，bossLevelUpPending 已把 xp 补到线上了 ——
    //   这里再走普通升级会把刚弹出的「首领奖励」面板顶掉（状态 bossreward → upgrade），首领奖励就永远看不到了。
    //   首领奖励没选完之前只攒经验、不弹普通升级（选完由 triggerBossLevelUp 接着弹 Boss 额外升级）。
    if (bossLevelUpPending || state !== 'playing') return;
    xp -= xpToNext;
    beginLevelUp();     // V1.37：升级入口统一走这里（单人局等价于原来的「升级 + 弹面板」）
  }
}

// 波次推进（V1.18 改）：**固定时长**驱动，不再等「本波刷完 + 场上清空」。
//   · 每波 `WAVE_TIME` 秒（V1.88 起 18 秒），到点即 wave++ 并重算出怪节奏，**不看场上还剩多少**；
//   · 出怪走纯速率：波次越深间隔越短（`spawnInterval()`），刷到同屏上限 `MAX_ALIVE` 就先停手。
//     旧版「清空才进下一波」会把节奏完全交给玩家的清怪速度（清得快越推越快、清不干净就永远卡住），
//     现在节奏由时间决定，玩家强度体现在「能不能压住不断累积的怪」；
//   · **首领存活 / 场地封锁期间波次计时暂停**：否则上一只首领还没死就会刷出下一只，
//     两个竞技场还会互相覆盖。
const WAVE_TIME = 18;      // 每波时长（秒；V1.88 方案 A：20 → 18，整体节奏与出 Boss 提前 10%，出怪间隔同步 ×0.9 补偿）
const MAX_ALIVE = 180;     // 同屏敌人上限：到顶就先停刷，等玩家清掉一批再继续（防止后期堆积到卡顿）
const MAX_ALIVE_BOSS = 80; // V1.51：Boss 战期间「非首领」同屏上限（压住「不打 Boss 就无限堆怪」）
const BOSS_SPAWN_RELIEF = 1.35;   // V1.51：Boss 存活期间出怪间隔倍率（1.35 ≈ 出怪量 -26%）

// 波次目标（V1.35 第二阶段需求 4）：算出「距下一次精英 / 下一个首领」还有多少秒。
//   精英出现在 5 / 10 / 15 / 20… 波（V1.38：频率提高为每 5 波一次，首领波也同场刷精英），
//   首领出现在 10 / 20 / 30… 波，每波固定 WAVE_TIME 秒。
//   当前波剩余 + 中间整波 × 波数；标准模式超过 20 波就没有了，返回 Infinity 由 waveEta() 显示成「—」。
function waveGoalInfo() {
  const remain = Math.max(0, WAVE_TIME - waveT);
  const eta = target => remain + Math.max(0, target - wave - 1) * WAVE_TIME;
  let eW = wave + 1;
  while (!isEliteWave(eW)) eW++;   // V1.81 铁咒：精英波次整体提前 2 波（3/8/13/18…）
  let bW = wave + 1;
  while (bW % 10 !== 0) bW++;
  const capped = runMode === 'standard';
  return {
    eliteWave: eW,
    bossWave: bW,
    elite: (capped && eW > STANDARD_WAVES) ? Infinity : eta(eW),
    boss: (capped && bW > STANDARD_WAVES) ? Infinity : eta(bW),
  };
}

function waveEta(sec) { return Number.isFinite(sec) ? fmtTime(sec) : '—'; }

// 出怪间隔：随波次线性收紧（`4.0 / pace`），`spawnScale()`（Boss 数）再乘一档加速（封顶 2 倍）；
// 双人再按 `coopSpawnMul()` 收一档（×1.25 出怪量）；下限 0.10s。
// V1.38：基数 4.8 → 4.0（全时段出怪量约 +20%）。
// V1.41：前 3 波不再 ×1.3 拉长（改为 ×0.80 / ×0.90 / ×1.10），波 1 出怪 4 → 7 只（5.2s → 3.2s 一只）、
//   波 2 5 → 7 只、波 3 7 → 7 只（间隔 3.06s → 2.59s）；波 10 ≈ 21、波 20 ≈ 66、波 30 ≈ 112、波 50 ≈ 182（同屏上限 180 兜底）。
// V1.42 不再改密度，改的是前 3 波怪物池（远程 18% → 30%）与移速（×1.1）。
function spawnInterval() {
  const pace = (1 + 0.35 * (wave - 1)) * Math.min(2.0, spawnScale()) * coopSpawnMul() * ringSpawnMul();   // V1.81 潮咒：出怪 +20%
  // V1.51：Boss 存活期间出怪间隔 ×1.35（出怪量约 -26%），避免打 Boss 时小怪越堆越多
  const bossRelief = (bossArena || enemies.some(e => e.type === 'boss')) ? BOSS_SPAWN_RELIEF : 1;
  // V1.79 血月：出怪量 -20%（间隔 ×1.25）
  const weatherMul = weatherId === 'blood' ? WEATHER_CFG.blood.spawnMul : 1;
  // V1.88 方案 A：每波 20 → 18 秒，出怪间隔同步 ×(18/20) 补偿 —— 每波出怪量 / 经验 / 金币保持不变，只压缩波次节奏
  const wavePace = WAVE_TIME / 20;
  return Math.max(0.10, (4.0 / pace) * earlySpawnMul() * wavePace * bossRelief * weatherMul);
}

function updateSpawning(dt) {
  if (devNoSpawn) return;                      // 调试：停止刷怪（波次计时一并停住，避免空转推进波次）
  if (hiddenBossActive || hiddenBossState) return;   // V1.51：隐藏 BOSS 战 / 汇聚期间暂停刷怪与波次推进
  const bossAlive = !!bossArena || enemies.some(e => e.type === 'boss');

  if (!bossAlive && !devFreezeWave) {          // 调试：冻结波次计时（勾选后不再自动推进波次）
    waveT += dt;
    if (waveT >= WAVE_TIME) {
      waveT -= WAVE_TIME;
      wave++;
      if (wave % 10 === 0 && weatherId) endWeather(true);      // V1.79 修订：天气可跨波持续，仅在进入 Boss 波时提前结束
      if (wave % 10 === 0 && sceneEventId) endSceneEvent(true);   // V1.84：场景事件进入 Boss 波提前结束（不另计冷却）
      grantWaveClearCoins(wave - 1);                           // V1.75：清完一波发放波次奖励金币
      // V1.32：标准模式打完第 20 波即通关（波次推进到 21 的那一刻结算）；无尽模式没有上限
      if (runMode === 'standard' && wave > STANDARD_WAVES) { winRun(); return; }
      if (wave % 10 === 0) spawnEnemy('boss');                 // 第 10 / 20 / 30… 波：开局就上首领
      if (isEliteWave(wave)) spawnEliteGroup(eliteGroupSize());   // V1.38：第 5 / 10 / 15 / 20… 波：开局上一群精英（首领波同场）；V1.81 铁咒提前 2 波
      maybeSpawnSiteEvent();                                   // V1.69：第 4 / 8 / 12 / 16… 波（非首领波）刷行脚商人 / 鲜血祭坛
      maybeSceneShiftOnWave();                                 // V1.87：MC 式随机换场（第 6 波起每合格波次 5%，无必换）
      maybeStartWeatherOnWave();                               // V1.79：第 3 波起每波 22% 出现短时天气（Boss 波不触发）
      maybeStartSceneEventOnWave();                            // V1.84：第 12 波起按场景触发场景事件
    }
  }

  spawnTimer -= dt;
  // V1.51：Boss 战期间非首领同屏上限压到 80（防「不打 Boss 就无限堆怪」）；普通波仍为 MAX_ALIVE = 180
  const aliveCap = bossAlive ? MAX_ALIVE_BOSS : MAX_ALIVE;
  const aliveCount = bossAlive ? enemies.reduce((n, e) => n + (e.type === 'boss' ? 0 : 1), 0) : enemies.length;
  if (spawnTimer > 0 || aliveCount >= aliveCap) return;
  spawnEnemy();
  spawnTimer = spawnInterval();
}

function spawnEnemy(type, px, py, opts = {}) {
  const m = 50;
  const placed = px !== undefined;        // 调用方指定了落点（分裂 / 召唤 / 调试）→ 不做出屏兜底
  let x, y;
  if (px !== undefined) {
    x = px; y = py;
  } else {
    const side = rngWorld();
    if (side < 0.5) { x = camera.x + rngWorld() * viewW(); y = camera.y - m; }
    else if (side < 0.75) { x = camera.x - m; y = camera.y + rngWorld() * viewH(); }
    else if (side < 0.9) { x = camera.x + viewW() + m; y = camera.y + rngWorld() * viewH(); }
    else { x = camera.x + rngWorld() * viewW(); y = camera.y + viewH() + m; }
  }

  x = Math.max(10, Math.min(WORLD.w - 10, x));
  y = Math.max(10, Math.min(WORLD.h - 10, y));

  // V1.35：镜头允许越界（见 updateCamera）后，世界边缘会落进视野里，上面的夹取可能把出怪点
  //   拽回屏幕内，造成敌人「凭空出现在眼前」。这里兜底：若夹取后的落点仍在可视范围内，
  //   就沿最近的一边把它推出可视范围，保证出怪永远在屏幕外。
  //   只对「随机出怪」生效 —— 分裂 / 召唤 / 调试这类显式落点是就地出生，推出屏反而会瞬移。
  if (!placed) {
    const svx0 = camera.x - 12, svy0 = camera.y - 12;
    const svx1 = camera.x + viewW() + 12, svy1 = camera.y + viewH() + 12;
    if (x > svx0 && x < svx1 && y > svy0 && y < svy1) {
      const dl = x - svx0, dr = svx1 - x, dtp = y - svy0, db = svy1 - y;
      const mn = Math.min(dl, dr, dtp, db);
      if (mn === dl) x = svx0;
      else if (mn === dr) x = svx1;
      else if (mn === dtp) y = svy0;
      else y = svy1;
    }
  }

  // V1.79 血月：普通出怪有 10% 概率直接是精英（「精英更早更多」）
  const t = type || ((weatherId === 'blood' && rngWorld() < WEATHER_CFG.blood.eliteChance) ? 'elite' : pickType());
  const def = ENEMY_TYPES[t];

  // Boss 种类：每 10 波轮换（冲锋 → 弹幕 → 召唤 → 分裂）；调试面板可直接指定 opts.bossKind
  let kind = t === 'boss'
    ? (opts.bossKind || BOSS_ORDER[Math.max(0, Math.floor(wave / 10 - 1)) % BOSS_ORDER.length])
    : null;
  // V1.78：场景 Boss 替换 —— 余烬荒原 / 霜雾冰原遇到任意原 Boss 都替换为场景 Boss（V1.79 修订）
  if (t === 'boss' && !opts.bossKind) {
    const rep = SCENE_BOSS_REPLACE[sceneId];
    if (rep) kind = rep;
  }
  const bossDef = kind ? BOSS_KINDS[kind] : null;

  // 血量：小怪走 scaledEnemyHp（前 / 中 / 后三段曲线，精英与树怪折半），首领走「种类血量 × bossHpScale」
  // hpMul 供分裂出的子精英使用（同一套曲线，只按比例缩水）；双人再乘 coopHpMul()（见上）
  const hp = (bossDef ? bossDef.hp * bossHpScale() * ENEMY_HP_MUL : scaledEnemyHp(t)) * (opts.hpMul || 1) * coopHpMul() * ringEnemyHpMul(t);   // V1.81 七咒：血咒 / 铁咒（精英）/ 王咒
  // 护盾：护盾兵 50%；精英的护盾改为「护盾词缀」提供（见 AFFIX_DEFS）
  const shield = t === 'shielder' ? Math.round(hp * 0.5) : 0;

  const e = {
    x, y, hp, maxHp: hp,
    speed: (bossDef ? bossDef.speed : def.speed) * enemySpeedScale() * earlySpeedMul() * ENEMY_SPEED_MUL * (opts.speedMul || 1) * ringEnemySpeedMul(),   // V1.81 疾咒
    r: def.r,
    // V1.39：接触伤害统一走线性成长（首领 / 小怪同一条曲线；小怪额外吃前 3 波减负档）
    dmg: def.dmg * enemyDmgScale() * earlyDmgMul() * (opts.dmgMul || 1),
    type: t, kind,
    atkCd: 0, shootCd: def.shootInterval || 0, burstCd: t === 'boss' ? 2.5 : 0,
    burnDps: 0, burnT: 0, burnExtra: [], scytheT: 0, kbx: 0, kby: 0, kbT: 0,
    bleedDps: 0, bleedT: 0, execT: -1e9, markT: 0,
    // DoT 的施加者（玩家 id）：世界相位按 dt 结算时靠它记账（见 creditPlayer），0 = 本机
    burnBy: 0, bleedBy: 0,
    frostT: 0, frostMul: 1, freezeT: 0,
    paralyzeT: 0, resistParaT: 0,   // V1.79 修订：雷电麻痹（独立于冰冻）
    frostAccum: 0, frostAccumT: 0,  // V1.79b 霜冻累积（机枪协同）
    frostTombT: 0,                  // V1.79b 寒霜剑冢区域减速标记
    bowHitT: -999, bowEclCd: 0,     // V1.80 血月弩：月蚀追击（上次命中时间 / 内置冷却）
    resistBurnT: 0, resistFrostT: 0, resistFreezeT: 0,
    shield, shieldMax: shield, shieldRegenT: 0,
    healCd: def.healInterval || 0, giftCd: def.giftInterval || 0, sumCd: t === 'boss' ? 4 : 0,
    phase2: false, spiral: 0, spiralT: 0, spiralFireT: 0, spiralDual: false, skillIdx: 0,
    gapShotT: 0, gapShotAng: 0, barrageCastT: 0, barrageCastHp: 0, barrageCastAcc: 0, barrageCastCd: 0,   // V1.76 弹幕者机制
    skillCd: t === 'boss' ? (kind === 'charge' ? BOSS_SKILL.firstDelay : 2) : 0,   // 非冲锋者给 2s 起手缓冲（分裂者靠它）
    skillState: 'idle', skillT: 0, chargeWind: BOSS_SKILL.chargeTime, skillDirX: 0, skillDirY: 0, skillHit: null,
    warnT: 0, burstWarnT: 0, swingT: 0, biteWind: 0,   // 出招预警倒计时（V1.35：远程 / 弹幕 / 精英近战 / 撕咬）
    // V1.78 场景 Boss 模块计时器 / 宝箱怪撕咬状态
    sbCastCd: 0, sbAoeCd: 0, sbFanCd: 0, sbChargeCd: 0, sbSummonCd: 0, sbFanWind: 0,
    sbBreathT: 0, sbBreathMax: 1, sbBreathAng: 0, sbBurstNext: 0,
    sbStaggerT: 0, sbStaggerCd: 0, sbMeltT: 0, sbMeltCd: 0, sbTrailT: 0,
    revealT: 0, revealMax: 0, chompLeft: 0, chompT: 0, summonedBy: opts.summonedBy || '',
    // 首领「灵活性」层（V1.25）：轨道走位 / 短距位移 / 施法读条
    orbitDir: rngWorld() < 0.5 ? 1 : -1, moveAng: null,
    dashT: 0, dashSpd: 0, dashDamage: 0, dashKind: '', chargeCombo: 0,
    castT: 0, castType: '', castX: 0, castY: 0,   // blinkCd: 2,  ← V1.25.1 停用（召唤者闪现的冷却）
    splitAt: 0.8, splitLeft: 2,
    affixes: [], affixSplit: false, affixVolatile: false, affixBerserk: false, affixWard: false,
    berserkOn: false, wardCd: 0,
    eliteKind: t === 'elite' ? (opts.eliteKind && opts.eliteKind !== 'normal' ? opts.eliteKind : null) : null,
    netCd: 0, rockCd: 0,      // 织网者：补网 / 落石冷却（V1.50 新增 rockCd）
    sceneEliteCd: 0,          // V1.84 场景专属精英：落点技能冷却
    castKind: '', castX: 0, castY: 0,  // 织网者当前落点技能的蓄力类型与落点（V1.50）
    // V1.51：隐藏 BOSS 相关标记（汇聚 / 灰化从属 / BOSS 播种的怪 / 毁灭树人自身状态机）
    fromBoss: !!opts.fromBoss, enraged: false, revertT: 0,
    greyT: undefined, bossMinion: false, conv: false, convX: 0, convY: 0, mergeMass: 1,
    contractMinion: !!opts.contractMinion,   // V1.67 召唤者契约随从（存活时为召唤者提供免伤）
    bossAffixes: [], bossCdMul: 1,          // V1.67 第二轮起首领词条 / 词条冷却倍率
    ruinState: '', ruinT: 0, seedCd: HIDDEN_BOSS.seedCd, eatCd: 0, throwCd: 0, stunT: 0,
    eatHealAcc: 0, eatTick: 0,
    mindless: !!opts.mindless, castDir: 0,   // V1.51：失智的毁灭树人标记 / 普攻蓄力方向
    eatKind: '', eatFromBoss: false, eatRef: null,
    deathStarted: false, deathDone: false, dyingMode: '', dyingT: 0, dyingHit: false,
    buffSpd: 1, buffDmg: 1,   // 增益精英光环：每帧刷新，1 = 无增益（取最高，不叠加）
    heat: 0, heatT: 0,        // V1.45 机枪过热：叠层（上限 6）与最近一次命中时间（3 秒未命中掉 1 层）
    // 调试标记（V1.26 局内调试面板）：站桩 = 不移动 / 不吃击退，停手 = 不造成任何伤害
    devStatic: !!opts.devStatic, devPeaceful: !!opts.devPeaceful,
    bomberT: 0,      // 自爆怪引信倒计时（V1.31）
    // V1.79 天气元素状态（普通 / 精英由 WEATHER_MOB_CFG 判别）
    weatherMob: !!WEATHER_MOB_CFG[t], wmKind: WEATHER_MOB_CFG[t] ? WEATHER_MOB_CFG[t].weather : '',
    wmDashT: 0, wmDashCd: 0, wmStrikeCd: 0, wmCastT: 0, wmZoneT: 0,
    wmEvolveT: 0, wmEvolveMax: 0.5, wmChargeT: 0, wmAttackFxT: 0,
  };
  enemies.push(e);

  // 精英：生成时一次性挂上词缀（护盾 / 迅捷 直接改面板，其余在行为与死亡逻辑里生效）
  if (t === 'elite') {
    if (e.eliteKind === 'net') { e.netCd = 1.2; e.rockCd = 1.2; }   // 首次补网留一点起手时间，之后网冷却期间落石
    if (e.eliteKind && SCENE_ELITES[e.eliteKind]) e.sceneEliteCd = 1.4;   // V1.84 场景专属精英：首次落点技能留 1.4s 起手
    for (const id of (opts.affixes || rollAffixes())) {
      const a = AFFIX_DEFS[id];
      if (!a) continue;
      e.affixes.push(id);
      a.apply(e);
    }
  }
  // V1.78 宝箱怪：从宝箱触发时先小后大（reveal 期间只放大不出招）
  if (t === 'mimic' && opts.revealT > 0) {
    e.revealT = opts.revealT;
    e.revealMax = opts.revealT;
    e.r = MIMIC_CFG.revealR0;
  }

  if (t === 'boss') {
    if (kind === 'ruin') return;                 // V1.51 隐藏 BOSS：无场地限制、无首王砸落演出，入场提示由 spawnHiddenBossAt 负责
    // V1.78 场景 Boss：初始化 6 个常驻模块的独立冷却（P1 都可用，狂暴只改冷却 / 前摇 / 数量）
    if (kind === 'ember_colossus' || kind === 'frost_lord') {
      const cfg = SCENE_BOSS_CFG[kind];
      e.sbAoeCd = cfg.aoe.first;
      e.sbFanCd = cfg.fan.first;
      e.sbChargeCd = cfg.charge.first;
      e.sbSummonCd = cfg.summon.first;
      e.sbBurstNext = cfg.burst.start;
      e.sbCastCd = 0.8;
      e.sbBreathT = 0; e.sbFanWind = 0;
      e.sbStaggerT = 0; e.sbStaggerCd = 0; e.sbMeltT = 0; e.sbMeltCd = 0; e.sbTrailT = 0;
    }
    // V1.67 首领词条：第 2 个 Boss 起（bossKills >= 1）诞生时随机 1/2/3 个；opts.bossAffixes 可指定（调试 / 测试）
    // V1.81 王咒：额外 +1 词条（首王也带 1 个词条）
    const ringKing = ringCurseOn('king');
    if (Array.isArray(opts.bossAffixes)) {
      applyBossAffixes(e, opts.bossAffixes.filter(id => BOSS_AFFIX_DEFS[id]));
    } else if ((bossKills >= 1 || ringKing) && !opts.noBossAffixes) {
      applyBossAffixes(e, rollBossAffixes(kind, ringKing ? 1 : 0));
    }
    const affTxt = e.bossAffixes.length ? ` · 词条：${e.bossAffixes.map(id => BOSS_AFFIX_DEFS[id].name).join(' / ')}` : '';
    // 首王（本局第一只·由波次系统自然刷出的那只）：先在玩家脚底读秒预警，再从空中砸下（V1.31）
    // 显式给了坐标的（调试面板 / 测试）与 opts.noDrop 的直接即时入场，避免演出打断调试与断言
    const natural = px === undefined;
    if (natural && !bossDropDone && !opts.noDrop) {
      bossDropDone = true;
      const at = enemies.indexOf(e);
      if (at >= 0) enemies.splice(at, 1);          // 先不入场，等砸落那一刻再放进来
      const dx = Math.max(60, Math.min(WORLD.w - 60, squad.x + (rngWorld() - 0.5) * 70));
      const dy = Math.max(60, Math.min(WORLD.h - 60, squad.y + (rngWorld() - 0.5) * 70));
      e.x = dx; e.y = dy;
      // V1.73：首王先砸落入场，落地后（updateBossDrop）再框场地圈，不再提前封锁
      showBanner(`BOSS · ${BOSS_KINDS[kind].name}`, 2.4);
      bossDrop = { x: dx, y: dy, t: BOSS_DROP.wind, maxT: BOSS_DROP.wind, pending: e };
      return;                                    // 暂不入场，等砸落那一刻才 push 进 enemies
    }
    openBossArena(e);
    showBanner(`BOSS · ${BOSS_KINDS[kind].name} · 场地封锁${affTxt}`, 2.4);
  }
}

// 首王砸落（V1.31）：读秒结束 → 落地结算一次高额范围伤害（对小兵与怪物），再把首领正式放进场
function updateBossDrop(dt) {
  if (!bossDrop) return;
  bossDrop.t -= dt;
  if (bossDrop.t > 0) return;
  const d = bossDrop;
  bossDrop = null;
  spawnBlast(d.x, d.y, BOSS_DROP.r * 0.9);
  spawnParticles(d.x, d.y, '#ff9d3b', 30);
  spawnParticles(d.x, d.y, '#c0392b', 22);
  shake = Math.min(18, shake + 12);
  sfxExplode();
  const dmg = BOSS_DROP.dmg;
  const hit = anySoldierIn(d.x, d.y, BOSS_DROP.r);       // V1.37：跨两名玩家判定
  if (hit) damageSoldier(hit, dmg, 'aoe');               // 共享血池：只结算一次伤害（首领落地砸击）
  for (const o of enemies.slice()) {              // 先结算场上敌人，再把首领放进场（免得它被自己的落地砸到）
    if (o.dead) continue;
    if (Math.hypot(o.x - d.x, o.y - d.y) > BOSS_DROP.r + o.r) continue;
    hitEnemy(o, dmg, 0, 0);
  }
  d.pending.x = d.x; d.pending.y = d.y;             // 首领就落在预警圈的位置
  enemies.push(d.pending);
  // V1.73：首领真正出现之后再以玩家当前位置框场地圈（不再先框圈再出现）
  openBossArena(d.pending, true);
  showBanner(`BOSS · ${BOSS_KINDS[d.pending.kind].name} · 场地封锁`, 2.0);
}

// 首王落点预警圈（地面层）：外圈 + 半透明范围 + 随读秒收缩的金色内圈
function drawBossDropRing() {
  if (!bossDrop) return;
  const p = 1 - Math.max(0, bossDrop.t) / bossDrop.maxT;
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#ff5a3c';
  ctx.beginPath(); ctx.arc(bossDrop.x, bossDrop.y, BOSS_DROP.r, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = '#ff5a3c';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(bossDrop.x, bossDrop.y, BOSS_DROP.r, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 0.2 + 0.6 * Math.abs(Math.sin(gameTime * 9));
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(bossDrop.x, bossDrop.y, BOSS_DROP.r * (1 - p), 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

// 首王下落中的身影（空中层）：从天上加速砸下来
function drawBossDropFall() {
  if (!bossDrop) return;
  const p = 1 - Math.max(0, bossDrop.t) / bossDrop.maxT;
  const yy = bossDrop.y - BOSS_DROP.from * (1 - p) * (1 - p);
  const r = ENEMY_TYPES.boss.r;
  ctx.save();
  ctx.globalAlpha = 0.22 + 0.25 * (1 - p);
  ctx.fillStyle = '#c0392b';
  ctx.beginPath(); ctx.ellipse(bossDrop.x, yy - 52, r * 0.42, r * 1.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(bossDrop.x, yy, 2, bossDrop.x, yy, r * 1.6);
  g.addColorStop(0, '#e8553f');
  g.addColorStop(1, '#7a1d12');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(bossDrop.x, yy, r * 0.62, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2a0b06';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

// 精英成群刷新：一波精英从一个屏幕外基准点成簇出现（低压成群定位，见 ENEMY_TYPES.elite）
// 体量：第 5 波 2 只起，之后每 10 波 +1，封顶 5 只。
function eliteGroupSize() { return Math.min(5, 2 + Math.floor(Math.max(0, wave - ringEliteFirstWave()) / 10)); }   // V1.81 铁咒：精英波次提前 2 波，数量节奏随首个精英波对齐
function spawnEliteGroup(n) {
  const first = !eliteIntroDone;      // V1.35：第一次遇到精英给一段更清楚的登场提示
  eliteIntroDone = true;
  const m = 60;
  const side = rngWorld();
  let bx, by;
  if (side < 0.5) { bx = camera.x + rngWorld() * viewW(); by = camera.y - m; }
  else if (side < 0.75) { bx = camera.x - m; by = camera.y + rngWorld() * viewH(); }
  else if (side < 0.9) { bx = camera.x + viewW() + m; by = camera.y + rngWorld() * viewH(); }
  else { bx = camera.x + rngWorld() * viewW(); by = camera.y + viewH() + m; }
  // V1.38：每只精英 30% 织网者 / 25% 增益者 / 45% 普通；每群至少保证 1 只特殊精英
  // V1.84：余烬 / 冰原场景加入场景专属精英（22% 织网 / 20% 增益 / 26% 场景精英 / 32% 普通）
  const se = sceneEliteKind();
  const kinds = [];
  for (let i = 0; i < n; i++) {
    const r = rngWorld();
    kinds.push(se ? (r < 0.22 ? 'net' : r < 0.42 ? 'buffer' : r < 0.68 ? se : 'normal')
      : (r < 0.30 ? 'net' : r < 0.55 ? 'buffer' : 'normal'));
  }
  if (!kinds.some(k => k !== 'normal')) kinds[0] = se || (rngWorld() < 0.5 ? 'net' : 'buffer');
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 / n) * i;
    spawnEnemy('elite', bx + Math.cos(a) * 70, by + Math.sin(a) * 70, { eliteKind: kinds[i] });
  }
  showBanner(first ? '精英怪来袭！落点红圈预警，绿网定身，金环增益' : `精英来袭 ×${n}`, first ? 3.0 : 1.6);
}

// 分裂词缀：死亡时裂成 2 只「无词缀的残血小精英」（不再带分裂，避免无限递归）
function spawnSplitElites(e) {
  for (let i = 0; i < 2; i++) {
    const a = rngWorld() * Math.PI * 2;
    const d = 40 + rngWorld() * 30;
    spawnEnemy('elite', e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, { affixes: [], hpMul: ELITE_SPLIT_HP });
  }
  spawnParticles(e.x, e.y, '#c07bff', 16);
}

// 殉爆词缀：死亡时原地爆炸（与自爆怪同款结算，一次只结算一次伤害）
function affixExplode(e) {
  shake = Math.min(10, shake + 3);
  sfxExplode();
  spawnBlast(e.x, e.y, ELITE_BOOM_R * 0.8);
  spawnParticles(e.x, e.y, '#ff9d3b', 18);
  const hit = anySoldierIn(e.x, e.y, ELITE_BOOM_R);      // V1.37：跨两名玩家判定
  if (hit) damageSoldier(hit, ELITE_BOOM_DMG * enemyDmgScale(), 'aoe');
}

// 首领出场：以玩家当前位置为场心划出竞技场，并把首领从屏幕外拉到场内（首领本身不受场地限制）
function openBossArena(boss, keepPos) {
  const r = BOSS_ARENA_R;
  bossArena = { x: squad.x, y: squad.y, r };
  // keepPos（V1.73 首王砸落）：首领已落在预警圈位置，只框场地、不再把它拉远
  if (!keepPos) {
    // 出场位置按首领相对玩家的方向放到面前，距离取「0.62r」与 220 中的较小值（半径变大后仍要落在视野内）
    const a = Math.atan2(boss.y - squad.y, boss.x - squad.x);
    const dist = Math.min(r * 0.62, 220);
    const bx = squad.x + Math.cos(a) * dist;
    const by = squad.y + Math.sin(a) * dist;
    boss.x = Math.max(boss.r, Math.min(WORLD.w - boss.r, bx));
    boss.y = Math.max(boss.r, Math.min(WORLD.h - boss.r, by));
    spawnParticles(boss.x, boss.y, '#d64c3a', 18);
    shake = Math.min(10, shake + 6);
  }
}

// 把实体限制在首领竞技场内（pad 为该实体的半径，贴边时留出余量）
// 只在 `updateSquad` 里对玩家调用：首领与小怪不调用，可以自由进出场地
function clampToBossArena(e, pad) {
  if (!bossArena) return;
  const dx = e.x - bossArena.x, dy = e.y - bossArena.y;
  const d = Math.hypot(dx, dy);
  const lim = Math.max(0, bossArena.r - (pad || 0));
  if (d > lim) {
    e.x = bossArena.x + dx / d * lim;
    e.y = bossArena.y + dy / d * lim;
  }
}

// 在指定敌人周围召唤小兵（召唤兵 / 召唤型 Boss）
function spawnMinionsAround(e, type, n, opts) {
  for (let i = 0; i < n; i++) {
    const a = rngWorld() * Math.PI * 2;
    const d = 45 + rngWorld() * 45;
    spawnEnemy(type, e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, opts);
  }
  spawnParticles(e.x, e.y, '#a06cd0', 12);
}



// 局内商人 / 鲜血祭坛 / 雇佣商人 已搬到 js/site.js
// 特殊敌人随「击败 Boss 数」逐步开放：打完第一个 Boss 开始出现新怪物
function pickType() {
  // V1.42：前 3 波把远程怪占比 18% → 30%（grunt 62→50），让「站着不动」会持续吃弹、必须走位
  const table = earlyEase() ? [['grunt', 50], ['fast', 20], ['ranged', 30]] : [['grunt', 62], ['fast', 20], ['ranged', 18]];
  if (bossKills >= 1) table.push(['bomber', 12]);
  if (bossKills >= 2) table.push(['hunter', 10]);
  if (bossKills >= 3) table.push(['healer', 8]);
  if (bossKills >= 4) table.push(['shielder', 8]);
  if (bossKills >= 5) table.push(['summoner', 6]);
  // V1.74 场景专属小怪（火系 / 雪系）
  if (sceneId === 'ember') table.push(['ember_wisp', 14], ['ember_spitter', 9]);
  else if (sceneId === 'frost') table.push(['frost_wolf', 13], ['ice_archer', 9]);
  let total = 0;
  for (const [, w] of table) total += w;
  let r = rngWorld() * total;
  for (const [t, w] of table) { r -= w; if (r <= 0) return t; }
  return 'grunt';
}

function updateParticles(dt) {
  // V1.59 性能：原地压缩（避免每帧 filter 分配新数组）
  let j = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt * 2;
    if (p.life > 0) particles[j++] = p;
  }
  particles.length = j;
}

function updateObstacles(dt) {
  const c = FLORA_CFG.tree;
  for (const o of obstacles) {
    if (o.hitT > 0) o.hitT -= dt;
    if (o.type !== 'tree') continue;
    // 生长动画期间不积累进度（长成后才可被「靠近」触发）
    if ((o.grow || 0) < 1) {
      o.grow = Math.min(1, (o.grow || 0) + dt / c.growTime);
      if (o.grow >= 1) spawnParticles(o.x, o.y - o.r * 0.6, '#8fd06a', 10);
      continue;
    }
    // V1.62 树灵祝福：树木不再读条变身（不积累苏醒进度、也不自动苏醒）
    if (treeSpiritBless) { o.aggro = 0; continue; }
    // V1.51 隐藏 BOSS 战期间长出的树：长成后倒计时自动苏醒（拖得越久树怪越多）
    if (o.wakeT !== undefined && hiddenBossActive) {
      o.wakeT -= dt;
      if (o.wakeT <= 0) { awakenTree(o); continue; }
    }
    // 苏醒倒计时 / 隐藏 BOSS 诞生期间所有树统一等倒计时结束再苏醒，不因玩家靠近而提前变成树怪
    if (hiddenBossState) continue;
    // 树木：被长时间靠近会苏醒为树怪（离开则逐步消退）；树林庇护下树灵已满时不再继续读条
    const near = nearestSoldier(o.x, o.y);
    const d = near ? Math.hypot(near.x - o.x, near.y - o.y) : Infinity;
    const allyFull = forestBlessed && forestAllies.length >= HIDDEN_BOSS.allyMax;
    if (d < c.nearR && !allyFull) o.aggro = (o.aggro || 0) + dt;
    else o.aggro = Math.max(0, (o.aggro || 0) - dt * c.decay);
    // V1.89：友方树灵唤醒更快（3.5s）；树怪仍 5.0s
    const wakeNeed = (forestBlessed && !treeSpiritBless) ? HIDDEN_BOSS.allyWakeTime : c.aggroTime;
    if (o.aggro >= wakeNeed) awakenTree(o);
  }
  obstacles = obstacles.filter(o => !o.dead);
}

// 藤蔓：靠近后有前摇（可躲避），命中则缠住玩家；存在一段时间后自行消失
function updateVines(dt) {
  const c = FLORA_CFG.vine;
  for (const v of vines) {
    v.life -= dt;
    if (v.cool > 0) v.cool -= dt;
    if (v.life <= 0) { v.state = 'dead'; continue; }
    const d = Math.hypot(squad.x - v.x, squad.y - v.y);

    // V1.51 联动：毁灭树人战期间藤蔓「活化」—— 触发范围 110 → 150、前摇 0.9s → 0.45s
    const active = hiddenBossActive;
    const trigR = active ? HIDDEN_BOSS.vineActiveR : c.triggerR;
    const windT = active ? HIDDEN_BOSS.vineActiveWind : c.windTime;
    if (v.state === 'grow') {
      // 长出动画期间不可触发
      v.t -= dt;
      if (v.t <= 0) { v.state = 'idle'; spawnParticles(v.x, v.y, '#6fd04a', 8); }
    } else if (v.state === 'idle') {
      if (v.cool <= 0 && squadRootedT <= 0 && d < trigR) { v.state = 'wind'; v.t = windT; v.windMax = windT; }
    } else if (v.state === 'wind') {
      v.t -= dt;
      if (v.t <= 0) {
        if (d < c.grabR) {
          v.state = 'hold';
          v.t = c.holdTime;
          squadRootedT = Math.max(squadRootedT, c.holdTime);
          shake = Math.min(10, shake + 2);
          sfxHurt();
          const vp = vinePalette(v.scene || sceneId);
          spawnParticles(squad.x, squad.y, vp.hold, 12);
          spawnFloatText(squad.x, squad.y - 34, '被缠住！', vp.leaf);
          // V1.86：藤蔓跟随场景 —— 缠绕命中附带对应场景元素（余烬点燃 / 冰原霜寒 + 低概率冻结）
          const ve = sceneElem();
          if (ve) {
            const vt = nearestSoldier(squad.x, squad.y) || soldiers[0];
            if (vt) applySceneHitDebuff(vt, null, { elem: ve, burnChance: 0.6, freezeChance: 0.12 });
          }
        } else {
          v.state = 'idle';        // 被躲开
          v.cool = c.cooldown;
          spawnParticles(v.x, v.y, '#5fae3a', 6);
        }
      }
    } else if (v.state === 'hold') {
      v.t -= dt;
      if (v.t <= 0) { v.state = 'dead'; spawnParticles(v.x, v.y, '#5fae3a', 10); }
    }
  }
  vines = vines.filter(v => v.state !== 'dead');
}

const PARTICLE_MAX = 360;   // V1.59 性能：同屏粒子上限（满了先丢最旧的，再放入新粒子）
function spawnParticles(x, y, color, n) {
  if (!(n > 0)) return;
  if (n > PARTICLE_MAX) n = PARTICLE_MAX;
  const over = particles.length + n - PARTICLE_MAX;
  if (over > 0) particles.splice(0, Math.min(particles.length, over));
  for (let i = 0; i < n; i++) {
    const a = rngFx() * Math.PI * 2;
    const sp = 40 + rngFx() * 120;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2 + rngFx() * 3, life: 0.5, color });
  }
}


// 虚拟摇杆绘制（触屏）
function drawJoystick() {
  if (!joystick.active) return;
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(joystick.ox, joystick.oy, 50, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.arc(joystick.ox + joystick.dx, joystick.oy + joystick.dy, 20, 0, Math.PI * 2); ctx.fill();
}

// 音效 / 打击反馈（音效、背景音乐、伤害数字、浮动文字、横幅）已搬到 js/audio.js

// ==================== 升级 · 各自选卡（V1.37 双人） ====================
// 等级与经验是**共享**的（谁捡到经验都算），但**候选卡各抽各的** —— 用各自那份
// pickCount / routePicks / appliedIds 建池（见 buildUpgradePool）。世界在**所有人都选完之前**保持冻结。
//
// 房主权威：候选由房主替两个人各抽一份；客机那份通过 `pick` 消息发过去（带上 id 与文案，
// 客机就不必为了显示卡片而重建一套卡池），客机选完回 `pick:choose`，房主在客机的上下文里落地。
//
// 单人局：players 只有 P1，流程与改动前完全一致（一条 pendingPick，选完立刻解冻）。

// 本机操控的是哪个槽位：房主 = 0，客机 = 1
function localPlayer() {
  if (netRole === 'guest') return players[1] || P1;
  return players[0] || P1;
}

// 给某名玩家抽一份候选（在他的上下文里建池，卡池因此属于那一名玩家）
function rollPickFor(p) {
  return withCtx(p, () => pickUpgrades(choiceCount));
}

// 升级入口：给每名玩家各挂一份待选；客机那份发过去，本机那份弹面板
// V1.51：中后期升级经验减负 —— 1~9 级保持 V1.38 的 ×1.20+6；10 级起改为 ×1.17+6
//   （怪物血量 +10%/波、经验获取只 +2%/波，旧的 ×1.20 复利会让中期之后升级明显掉队）
function xpRequirementAfter(cur, level) {
  return Math.floor(cur * (level >= 10 ? 1.17 : 1.20) + 6);
}

function beginLevelUp(bossBonus) {
  level++;
  xpToNext = xpRequirementAfter(xpToNext, level);
  // V1.53：每次升级队伍最大生命 +10（soldierMaxHp 按等级派生；这里同步抬高血池上限并把新增部分补进当前血量）
  players.forEach(p => withCtx(p, () => {
    const beforeMax = squadMaxHp;
    refreshSquadPool();
    squadHp = Math.min(squadMaxHp, squadHp + Math.max(0, squadMaxHp - beforeMax));
  }));
  // 每名玩家各抽一份候选；抽空了就置 null（**不能用空数组**：空数组是真值，会让「等所有人选完」永远判不成立）
  players.forEach(p => {
    const c = rollPickFor(p);
    p.pendingPick = (c && c.length) ? c : null;
    // V1.53：Boss 额外升级可以拿多张（选项数 − 1：3 选拿 2、6 选拿 5）；普通升级仍是 1 张
    p.pickLeft = p.pendingPick ? (bossBonus ? Math.max(1, Math.min(choiceCount - 1, p.pendingPick.length)) : 1) : 0;
    p.pickTotal = p.pickLeft;
  });
  if (!players.some(p => p.pendingPick)) return;      // 全员都没得选：当作没升级，世界不冻结
  const guest = players.find(p => p.id !== 0);
  if (guest && guest.pendingPick) {
    netSend('pick', {
      level,
      left: guest.pickLeft,
      total: guest.pickTotal,
      cards: guest.pendingPick.map(c => ({ id: c.id, name: c.name, desc: c.desc, k: cardKindOf(c) })),
    });
  }
  openLocalPick();
}

// **候选是同一条数组引用**：面板（upgrades）与待选槽位（pendingPick）必须指向同一份，
// 否则重掷之后 resolvePick 会拿着旧数组按 id 找不到卡（选了等于没选）。本机候选的赋值一律走这里。
function setLocalCards(cards) {
  upgrades = cards;
  const me = localPlayer();
  if (me) me.pendingPick = cards;
  return cards;
}

// V1.53：升级面板三种形态（普通选卡 / 首领额外升级多选 / 首领奖励）与等待态统一在这里切换文案与样式 ——
// 多选形态有独立的金边面板 + 「多选」提示条（已选 X / 共 Y 张），与普通选卡一眼区分。
function setUpgradePanelMode(mode, info = {}) {
  const overlay = document.getElementById('upgrade');
  if (!overlay) return;
  overlay.classList.toggle('multi', mode === 'multi');
  overlay.classList.toggle('boss', mode === 'boss');
  const eyebrow = document.getElementById('upgrade-eyebrow');
  const sub = document.getElementById('upgrade-sub');
  const title = document.getElementById('upgrade-title');
  const hint = document.getElementById('upgrade-multi');
  if (eyebrow) eyebrow.textContent = mode === 'multi' ? 'BOSS EXTRA LEVEL UP' : mode === 'boss' ? 'BOSS REWARD' : 'CHOOSE YOUR POWER';
  if (sub) {
    sub.textContent = mode === 'multi' ? '首领额外升级：本次可以连续选择多张卡牌。'
      : mode === 'boss' ? '击败首领的奖励：从下列奖励中选择 1 项。'
        : '每一次选择，都让小队更强。';
  }
  if (title) {
    title.textContent = mode === 'multi' ? `首领额外升级 · 还可选 ${info.left || 0} 张`
      : mode === 'boss' ? 'BOSS 奖励：选择 1 项'
        : mode === 'wait' ? '等待队友' : '选择升级';
  }
  if (hint) {
    const left = info.left || 0;
    if (mode === 'multi' && left > 0) {
      const total = Math.max(left, info.total || left);
      const picked = Math.max(0, total - left);
      let pips = '';
      for (let i = 0; i < total; i++) pips += '<i class="multi-pip' + (i < picked ? ' done' : '') + '"></i>';
      hint.innerHTML = '<span class="multi-chip">多选</span><span class="multi-pips" aria-hidden="true">' + pips + '</span><span>已选 ' + picked + ' / ' + total + ' 张 · 还可选 ' + left + ' 张（选完自动继续）</span>';
      hint.classList.remove('hidden');
    } else {
      hint.innerHTML = '';
      hint.classList.add('hidden');
    }
  }
}

// 弹出「本机那一份」候选（单人局就是原来的 openUpgrade）
function openLocalPick() {
  const mine = localPlayer();
  if (!mine || !mine.pendingPick || !mine.pendingPick.length) { renderPickWaiting(); return; }
  setLocalCards(mine.pendingPick);
  sfxLevelup();
  renderUpgradeCards();
  const multi = (mine.pickLeft || 1) > 1;
  setUpgradePanelMode(multi ? 'multi' : 'normal', { left: mine.pickLeft, total: mine.pickTotal || mine.pickLeft });
  // 客机不给重掷；Boss 多选面板也不重掷（避免重抽后已选张数对不上）
  document.getElementById('btn-reroll').classList.toggle('hidden', rerollLeft <= 0 || netRole === 'guest' || multi);
  updateRerollButton();
  guideAdvance('levelup');
  setState('upgrade');
}

// 冻结世界、显示「等待队友」：本机已选完，或本机这轮没得选但队友还挂着待选
function renderPickWaiting() {
  upgrades = [];
  const box = document.getElementById('upgrade-cards');
  if (box) box.innerHTML = '<p class="pick-wait">已选好，等待队友…</p>';
  setUpgradePanelMode('wait');
  document.getElementById('btn-reroll').classList.add('hidden');
  setState('upgrade');
}

// 某名玩家选定了某张卡：在他的上下文里落地，然后看是不是所有人都选完了
// V1.53：Boss 额外升级可多选（p.pickLeft > 1）—— 选完一张后从候选里移除并保留面板，选满为止
function resolvePick(p, id) {
  if (!p || !p.pendingPick) return;
  const card = p.pendingPick.find(c => c.id === id);
  if (!card) return;
  withCtx(p, () => applyUpgradeCard(card));
  p.pickLeft = Math.max(0, (p.pickLeft || 1) - 1);
  if (p.pickLeft > 0 && p.pendingPick.length > 1) {
    const idx = p.pendingPick.indexOf(card);
    if (idx >= 0) p.pendingPick.splice(idx, 1);
    if (p !== localPlayer()) {
      // 队友还有待选：把剩余候选发过去
      netSend('pick', { level, left: p.pickLeft, total: p.pickTotal || p.pickLeft, cards: p.pendingPick.map(c => ({ id: c.id, name: c.name, desc: c.desc, k: cardKindOf(c) })) });
    } else {
      // 本机：upgrades 与 pendingPick 是同一条数组引用，splice 后直接重绘
      renderUpgradeCards();
      setUpgradePanelMode('multi', { left: p.pickLeft, total: p.pickTotal || p.pickLeft });
    }
    return;
  }
  p.pendingPick = null;
  p.pickLeft = 0;
  p.pickTotal = 0;
  // 只要还有人挂着待选，世界继续冻结；本机先选完就先给个「等待队友」的提示
  if (players.some(q => q.pendingPick)) { if (p === localPlayer()) renderPickWaiting(); return; }
  finishUpgrade();
}

// V1.84 经验溢出续级：一次拾取 / Boss 奖励后 xp 仍超过下一级门槛时，选完当前升级面板立刻接着弹下一次升级
//   （修复「经验条已满但没有升级」：Boss 同帧拾取经验球、或单个超大经验球跨过多级门槛时，剩余经验不再压在满条上）
function chainXpLevelUp() {
  if (netRole === 'guest' || bossLevelUpPending || state !== 'playing') return false;
  let opened = false, guard = 0;
  while (xp >= xpToNext && guard++ < 30) {
    xp -= xpToNext;
    beginLevelUp();
    if (state === 'upgrade') { opened = true; break; }
  }
  return opened;
}

// 升级面板收场：回到对局（这次升级若是从暂停里打开的，选完回到暂停）
function finishUpgrade() {
  upgrades = [];
  setUpgradePanelMode('normal');
  setState('playing');
  if (devUpgradeFromPause) { devUpgradeFromPause = false; pauseGame(); return; }
  chainXpLevelUp();
}

// 把一张卡落到「当前上下文所属的那名玩家」身上（调用前上下文必须已经切到该玩家）
function applyUpgradeCard(card) {
  if (!card) return;
  card.apply();
  appliedIds.add(card.id);
  if (card.route) routePicks[card.route] = (routePicks[card.route] || 0) + 1;   // 累计本路线强化次数（进化门槛）
  bumpAffinity(card);                                                           // V1.53：刷新所选路线亲和并衰减其它路线
  // 结算页的「本局学到的机制」：记下这次选了什么（最多记 4 张，避免列表过长）
  if (runLearned.filter(t => t.startsWith('升级卡：')).length < 4) learnTag('升级卡：' + card.name);
  if (card.evo) learnTag('终极进化：' + card.name);
}

// 面板上点了一张卡 / 按了数字键 / 测试台直接调用
function applyUpgrade(id) {
  if (netRole === 'guest') {           // 客机：把选择回给房主，由房主在客机的上下文里落地
    const me = localPlayer();
    const left = me && me.pendingPick ? (me.pickLeft || 1) : 1;
    netSend('pick:choose', { id });
    if (left > 1 && me && me.pendingPick) {
      // V1.53 客机多选：本机先移除这张并等房主发来剩余候选 / 结算
      me.pickLeft = left - 1;
      const arr = me.pendingPick;
      const idx = arr.findIndex(c => c.id === id);
      if (idx >= 0) arr.splice(idx, 1);
      setLocalCards(arr);
      if (me.pickLeft > 0 && arr.length) {
        renderUpgradeCards();
        setUpgradePanelMode('multi', { left: me.pickLeft, total: me.pickTotal || me.pickLeft });
      } else finishUpgrade();
    } else {
      finishUpgrade();
    }
    return;
  }
  const me = localPlayer();
  if (me && me.pendingPick) resolvePick(me, id);   // 没待选就忽略（等队友 / 面板残留的重复点击）
}

// 客机收到「你该选卡了」：直接把房主抽好的候选摆出来（客机本地没有卡池，也不需要）
function netGuestPick(p) {
  const cards = Array.isArray(p.cards) ? p.cards : [];
  if (!cards.length) return;
  const box = document.getElementById('upgrade-cards');
  box.innerHTML = '';
  const panel = document.querySelector('#upgrade .panel');
  if (panel) panel.scrollTop = 0;
  cards.forEach((c, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    const kind = c.k === 'weapon' ? 'weapon' : (c.k === 'evo' ? 'evo' : '');
    el.className = 'card' + (kind ? ' ' + kind : '');
    const copy = document.createElement('span');
    copy.className = 'card-copy';
    if (kind) {
      const tag = document.createElement('span');
      tag.className = kind === 'evo' ? 'evo-tag' : 'weapon-tag';
      tag.textContent = kind === 'evo' ? '终极进化' : '武器专属';
      copy.appendChild(tag);
    }
    const name = document.createElement('strong');
    name.className = 'name';
    name.textContent = (i + 1) + '. ' + (c.name || '升级');   // 文案来自房主，一律 textContent
    const desc = document.createElement('p');
    desc.className = 'desc';
    desc.textContent = c.desc || '';
    copy.append(name, desc);
    el.appendChild(copy);
    el.onclick = () => applyUpgrade(c.id);
    box.appendChild(el);
  });
  const arr = cards.map(c => ({ id: c.id }));
  setLocalCards(arr);
  const me = localPlayer();
  if (me) {
    me.pickLeft = Math.max(1, Math.min(Number(p.left) || 1, arr.length));
    me.pickTotal = Math.max(me.pickLeft, Number(p.total) || me.pickLeft);
  }
  sfxLevelup();
  const multi = !!(me && me.pickLeft > 1);
  setUpgradePanelMode(multi ? 'multi' : 'normal', { left: me && me.pickLeft, total: me && me.pickTotal });
  document.getElementById('btn-reroll').classList.add('hidden');
  setState('upgrade');
}

// ==================== 升级 ====================
// 只给「本机」抽一份并弹面板（测试台 / 开发者工具用）；正式流程走 beginLevelUp，会给每名玩家各抽一份
function openUpgrade() {
  setLocalCards(rollPickFor(localPlayer()));
  openLocalPick();
}

// 重掷：重新抽一次当前升级选项（每局 3 次，击败 Boss +1）
function rerollUpgrades() {
  if (rerollLeft <= 0) return;
  const me = localPlayer();
  if (me && (me.pickLeft || 1) > 1) return;   // V1.53：Boss 多选面板不重掷
  rerollLeft--;
  setLocalCards(pickUpgrades(choiceCount));   // 候选换了数组，待选槽位要跟着换（见 setLocalCards）
  renderUpgradeCards();
  updateRerollButton();
  sfxPickup();
}

function updateRerollButton() {
  const btn = document.getElementById('btn-reroll');
  btn.textContent = `重掷（剩余 ${rerollLeft} 次 · R）`;
  btn.disabled = rerollLeft <= 0;
}

// ===== 路线亲和（V1.53）=====
// 选过某路线的一张卡后，该路线后续卡权重 +10%（只叠一层：同路线再选只刷新回 +10%，不会累加）；
// 之后每做一次选择（无论选了什么）所有路线的亲和 ×0.75 衰减，第 3 次后续选择后清零（<0.05 清掉）。
// 只加不减：不降低其它路线权重；与 routePicks（进化门槛）完全分开，不影响进化条件。
const AFFINITY_BOOST = 0.10;
const AFFINITY_DECAY = 0.75;
const AFFINITY_MIN = 0.05;
function cardAffinityOf(u) {
  if (!u) return null;
  const id = u.id || '';
  if (id === 'bullet-pierce') return null;                 // 通用穿透卡：不算武器路线
  if (/^rifle-/.test(id)) return 'rifle';
  if (/^shotgun-/.test(id)) return 'shotgun';
  if (/^laser-/.test(id)) return 'laser';
  if (/^sniper-/.test(id)) return 'sniper';
  if (/^lightning-/.test(id) || id === 'unlock-lightning') return 'lightning';
  if (/^scythe-/.test(id) || id === 'unlock-scythe') return 'scythe';
  if (/^sword-/.test(id) || id === 'unlock-sword') return 'sword';
  if (/^pet-/.test(id)) return 'pet';
  if (id === 'enchant-fire' || id === 'burn-boost' || id === 'blast' || id === 'fire-mastery') return 'fire';
  if (id === 'enchant-frost' || id === 'frostbite' || id === 'winter') return 'frost';
  if (id === 'shield' || id === 'guardian' || id === 'shield-thorns' || id === 'guardian-steady') return 'guard';
  // 进化卡在卡池对象里**不带 route**（routePicks 只靠 applyUpgradeCard 的 card.route 累计，进化卡刻意不算），按 id 归组
  if (id === 'evo-rifle') return 'rifle';
  if (id === 'evo-shotgun' || id === 'evo-shotgun-guard') return 'shotgun';
  if (id === 'evo-laser') return 'laser';
  if (id === 'evo-sniper') return 'sniper';
  if (id === 'evo-lightning') return 'lightning';
  if (id === 'evo-scythe') return 'scythe';
  if (id === 'evo-sword') return 'sword';
  return null;
}
function affinityWeightMul(u) {
  const a = cardAffinityOf(u);
  return a ? 1 + (affinity[a] || 0) : 1;
}
function cardDrawWeight(u) { return (u.weight || 1) * affinityWeightMul(u); }
function bumpAffinity(card) {
  for (const k of Object.keys(affinity)) {
    affinity[k] *= AFFINITY_DECAY;
    if (affinity[k] < AFFINITY_MIN) delete affinity[k];
  }
  const a = cardAffinityOf(card);
  if (a) affinity[a] = AFFINITY_BOOST;   // 只叠一层：刷新回基础值，不累加
}

function pickUpgrades(n) {
  const pool = buildUpgradePool();
  const copy = pool.slice();
  const picked = [];
  while (picked.length < n && copy.length > 0) {
    const total = copy.reduce((s, u) => s + cardDrawWeight(u), 0);
    let r = rngCombat() * total;
    let idx = 0;
    for (let i = 0; i < copy.length; i++) {
      r -= cardDrawWeight(copy[i]);
      if (r <= 0) { idx = i; break; }
    }
    picked.push(copy[idx]);
    copy.splice(idx, 1);
  }
  return picked;
}

// V1.53：卡牌视觉分类 —— 终极进化（金）/ 武器专属（冷蓝）/ 普通
function cardKindOf(u) { return u.evo ? 'evo' : (u.weaponCard ? 'weapon' : ''); }

function upgradeCardHtml(u, hotkey) {
  const kind = cardKindOf(u);
  const tag = kind === 'evo' ? '<span class="evo-tag">终极进化</span>'
    : kind === 'weapon' ? '<span class="weapon-tag">武器专属</span>' : '';
  const text = u.name + ' ' + (u.route || '');
  const icon = u.evo ? '✦' : /火|焰|灼/.test(text) ? '♨' : /雷|电/.test(text) ? 'ϟ' : /冰|霜|冻|凛/.test(text) ? '❄' : /爆/.test(text) ? '✹' : /剑|镰/.test(text) ? '⚔' : /生命|医疗|回复/.test(text) ? '✚' : /枪|弹/.test(text) ? '⌁' : /宠|龙/.test(text) ? '♧' : '◇';
  // 数字角标：提示「按这个数字键可以直接选这张卡」
  const key = hotkey ? '<i class="card-key">' + hotkey + '</i>' : '';
  return '<span class="card-icon" aria-hidden="true">' + icon + key + '</span><span class="card-copy">' + tag + '<span class="name">' + u.name + '</span><span class="desc">' + u.desc + '</span></span><span class="card-arrow" aria-hidden="true">›</span>';
}

function renderUpgradeCards() {
  document.querySelector('#upgrade .panel').scrollTop = 0;
  const box = document.getElementById('upgrade-cards');
  box.innerHTML = '';
  upgrades.forEach((u, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    const kind = cardKindOf(u);
    el.className = 'card' + (kind ? ' ' + kind : '');
    el.innerHTML = upgradeCardHtml(u, i + 1);
    el.onclick = () => applyUpgrade(u.id);
    box.appendChild(el);
  });
}

// V1.52：击杀 Boss 直接升一级 —— 先把当前经验条补满，首领奖励选完后再弹出升级选卡
function queueBossLevelUp() {
  xp = xpToNext;
  bossLevelUpPending = true;
}
function triggerBossLevelUp() {
  if (!bossLevelUpPending) return;
  bossLevelUpPending = false;
  if (xp >= xpToNext) xp -= xpToNext;
  beginLevelUp(true);   // V1.53：Boss 额外升级可多选（选项数 − 1 张）
  if (state === 'playing') chainXpLevelUp();   // V1.84：没有可等面板时继续消耗溢出经验
}

// Boss 奖励：候选全部来自首领专属奖励池（不混入普通升级卡），且只选 1 项
function openBossReward() {
  const cap = choiceCount;                                         // 面板张数跟随升级选项数（3~6）
  const pool = BOSS_BUFFS.filter(b => {
    if (b.repeat) return false;                                     // 可重复卡不参与首轮筛选，只用来补位
    if (b.synergy && bossKills <= 1) return false;                  // V1.35：协同技从第 2 个首领起才进池（第一波首领奖励不出）
    if (b.req && !b.req()) return false;                            // 前置不满足（如没有元素伤害来源）则不出现
    if (b.once && appliedIds.has(b.id)) return false;               // 一次性奖励：拿过就不再出现
    if (b.exclusive && hasExclusivePicked(b.exclusive)) return false; // 二选一奖励：同组已选过则不再出现
    return true;
  });
  for (let i = pool.length - 1; i > 0; i--) {                       // 打乱一次性候选
    const j = Math.floor(rngCombat() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  bossRewardOptions = pool.slice(0, cap);
  learnTag('首领奖励：击败首领后二选一');
  // 一次性奖励会被拿空，此时候选少于面板张数；用可重复的补位卡补满，避免留出空格子。
  // （补位卡不够时允许在同一面板内重复出现，保证一定填满。）
  if (bossRewardOptions.length < cap) {
    const fillers = BOSS_BUFFS.filter(b => b.repeat);
    for (let i = fillers.length - 1; i > 0; i--) {
      const j = Math.floor(rngCombat() * (i + 1));
      [fillers[i], fillers[j]] = [fillers[j], fillers[i]];
    }
    for (let i = 0; bossRewardOptions.length < cap; i++) {
      bossRewardOptions.push(fillers[i % fillers.length]);
    }
  }
  if (!bossRewardOptions.length) {
    showBanner('首领奖励已全部获得', 2.2);
    setState('playing');
    triggerBossLevelUp();        // V1.52：没有奖励面板可等 → 立刻把 Boss 击杀的升级弹出来
    return;
  }
  renderBossRewardCards();
  setUpgradePanelMode('boss');
  document.getElementById('btn-reroll').classList.add('hidden');
  setState('bossreward');
}

function renderBossRewardCards() {
  document.querySelector('#upgrade .panel').scrollTop = 0;
  const box = document.getElementById('upgrade-cards');
  box.innerHTML = '';
  bossRewardOptions.forEach((u, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    const kind = cardKindOf(u);
    el.className = 'card' + (kind ? ' ' + kind : '');
    el.innerHTML = upgradeCardHtml(u, i + 1);
    el.onclick = () => pickBossReward(u);
    box.appendChild(el);
  });
}

function pickBossReward(u) {
  u.apply();
  appliedIds.add(u.id);
  if (u.route) routePicks[u.route] = (routePicks[u.route] || 0) + 1;
  bossRewardOptions = [];
  setState('playing');     // 收起首领奖励面板
  triggerBossLevelUp();    // V1.52：首领奖励选完 → 弹出 Boss 击杀带来的升级选卡
}

// ==================== 渲染 ====================
// 地形只在新地图生成时烘焙一次；逐帧仅拷贝当前视口。
function buildTerrain() {
  terrainCache = document.createElement('canvas');
  terrainCache.width = WORLD.w; terrainCache.height = WORLD.h;
  const c = terrainCache.getContext('2d');
  c.fillStyle = '#203a36'; c.fillRect(0, 0, WORLD.w, WORLD.h);
  // 确定性纹理不消耗游戏随机数。
  for (let i = 0; i < 950; i++) {
    const x = (i * 173.31 + 31) % WORLD.w, y = (i * 397.73) % WORLD.h;
    c.fillStyle = i % 3 ? '#9ca87b07' : '#0b282a19';
    c.beginPath(); c.ellipse(x, y, 14 + i % 41, 6 + i % 19, i, 0, Math.PI * 2); c.fill();
  }
  // V1.63 美术：大块柔和明暗苔斑，给地面一层缓慢起伏的体积感（确定性生成，不进随机流）
  for (let i = 0; i < 26; i++) {
    const x = (i * 523.7 + 140) % WORLD.w;
    const y = (i * 811.3 + 220) % WORLD.h;
    const rr = 150 + (i % 5) * 42;
    const light = i % 2 === 0;
    const g = c.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, light ? 'rgba(92,138,112,0.13)' : 'rgba(6,28,32,0.20)');
    g.addColorStop(0.65, light ? 'rgba(70,115,95,0.05)' : 'rgba(6,28,32,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath(); c.ellipse(x, y, rr, rr * 0.72, (i % 7) * 0.3, 0, Math.PI * 2); c.fill();
  }
  // V1.65：可平铺地面细纹（苔点 / 草纤维 / 碎石）叠在底纹与大色块之上
  fillArtTexture(c, 'ground', 0.9);
  // 遗迹石板和远离中央活动区的苔藓。
  for (let y = 60; y < WORLD.h; y += 120) {
    for (let x = 55; x < WORLD.w; x += 112) {
      const k = Math.floor(x / 112 + y / 120);
      if (k % 4 === 0) continue;
      const w = 65 + k % 17;
      c.fillStyle = '#91a88d06'; c.strokeStyle = '#8fa89214'; c.lineWidth = 1;
      c.beginPath(); c.roundRect(x, y, w, 64, 5); c.fill(); c.stroke();
      c.strokeStyle = '#071e252e'; c.beginPath(); c.moveTo(x + 12, y); c.lineTo(x + 21, y + 13); c.lineTo(x + 16, y + 22); c.stroke();
    }
  }
  decorations.forEach(d => {
    if (d.type === 'grass') {
      c.strokeStyle = '#658e6380'; c.lineWidth = 1.5;
      for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(d.x, d.y); c.quadraticCurveTo(d.x + i * 5, d.y - 10, d.x + i * 6, d.y - 12 + Math.abs(i) * 2); c.stroke(); }
    } else if (d.type === 'rock') {
      c.fillStyle = '#0b25274d'; c.beginPath(); c.ellipse(d.x + 2, d.y + 3, 9, 5, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#587166'; c.beginPath(); c.moveTo(d.x-7,d.y+2); c.lineTo(d.x-4,d.y-5); c.lineTo(d.x+4,d.y-6); c.lineTo(d.x+8,d.y+1); c.closePath(); c.fill();
      c.fillStyle = '#93a082'; c.fillRect(d.x-3,d.y-5,5,2);
    } else {
      c.fillStyle = '#91b990'; c.beginPath(); c.arc(d.x,d.y,2,0,Math.PI*2); c.fill();
      c.fillStyle = '#e4d393'; c.fillRect(d.x-1,d.y-1,2,2);
    }
  });
  // V1.63 美术：低对比草丛 / 落叶 / 野花 / 碎石点缀（确定性坐标，不改变地形判定）
  for (let i = 0; i < 190; i++) {
    const x = (i * 947.3 + 77) % WORLD.w;
    const y = (i * 613.9 + 191) % WORLD.h;
    const k = i % 10;
    if (k < 4) {
      const h = 5 + (i % 5);
      c.strokeStyle = i % 2 ? 'rgba(100,145,96,0.42)' : 'rgba(120,165,108,0.32)';
      c.lineWidth = 1.1;
      for (let j = -1; j <= 1; j++) {
        c.beginPath(); c.moveTo(x + j * 2, y);
        c.quadraticCurveTo(x + j * 3 + (i % 3 - 1), y - h * 0.6, x + j * 4 + (i % 5 - 2) * 0.6, y - h);
        c.stroke();
      }
    } else if (k < 6) {
      c.save(); c.translate(x, y); c.rotate((i % 17) * 0.4);
      c.fillStyle = i % 2 ? 'rgba(178,150,74,0.30)' : 'rgba(135,160,86,0.28)';
      c.beginPath(); c.ellipse(0, 0, 4.2, 2, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    } else if (k < 8) {
      c.fillStyle = i % 3 === 0 ? 'rgba(236,214,132,0.58)' : (i % 3 === 1 ? 'rgba(230,170,190,0.48)' : 'rgba(210,230,220,0.44)');
      for (let p = 0; p < 4; p++) {
        const a = p * Math.PI / 2 + 0.4;
        c.beginPath(); c.arc(x + Math.cos(a) * 2.2, y + Math.sin(a) * 2.2, 1.4, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = 'rgba(255,238,170,0.78)'; c.beginPath(); c.arc(x, y, 1.1, 0, Math.PI * 2); c.fill();
    } else {
      c.fillStyle = 'rgba(30,48,50,0.35)'; c.beginPath(); c.ellipse(x, y, 4, 2.4, (i % 5) * 0.4, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(160,178,160,0.35)'; c.beginPath(); c.ellipse(x - 0.8, y - 0.8, 2.2, 1.2, 0, 0, Math.PI * 2); c.fill();
    }
  }
  // V1.64 地形：静态底图（泥沼 / 浅水与毒雾 / 裂隙）；动态涟漪与毒雾脉冲见 drawTerrainOverlay()
  terrains.forEach(t => {
    const r = t.r, s = t.seed || 1;
    c.save();
    c.translate(t.x, t.y);
    if (t.type === 'swamp') {
      c.save(); c.scale(1, 0.72);
      const rim = c.createRadialGradient(0, 0, r * 0.45, 0, 0, r + 16);
      rim.addColorStop(0, 'rgba(12,34,32,0)');
      rim.addColorStop(0.72, 'rgba(12,36,34,0.58)');
      rim.addColorStop(1, 'rgba(8,22,24,0)');
      c.fillStyle = rim; c.beginPath(); c.arc(0, 0, r + 16, 0, Math.PI * 2); c.fill();
      const water = c.createRadialGradient(-r * 0.16, -r * 0.2, r * 0.08, 0, 0, r * 0.94);
      water.addColorStop(0, 'rgba(70,122,108,0.66)');
      water.addColorStop(0.55, 'rgba(38,78,70,0.72)');
      water.addColorStop(1, 'rgba(16,42,42,0.78)');
      c.fillStyle = water; c.beginPath(); c.arc(0, 0, r * 0.94, 0, Math.PI * 2); c.fill();
      // V1.65：水面 / 泥斑可平铺纹理（裁剪在泥沼圆内）
      if (ART_TEX.swamp) {
        c.save();
        c.beginPath(); c.arc(0, 0, r * 0.92, 0, Math.PI * 2); c.clip();
        c.translate(-t.x, -t.y);                 // 让纹理坐标与世界对齐（避免每块泥沼纹理起点错位）
        c.globalAlpha = 0.82;
        fillArtTexture(c, 'swamp', 1);
        c.restore();
      }
      for (let i = 0; i < 6; i++) {
        const a = terrainRand(s, i + 5) * Math.PI * 2, d = r * (0.2 + terrainRand(s, i + 15) * 0.58);
        c.fillStyle = i % 2 ? 'rgba(22,48,44,0.5)' : 'rgba(96,134,104,0.16)';
        c.beginPath(); c.ellipse(Math.cos(a) * d, Math.sin(a) * d, r * (0.16 + terrainRand(s, i + 25) * 0.14), r * 0.12, a, 0, Math.PI * 2); c.fill();
      }
      c.strokeStyle = 'rgba(188,226,200,0.28)'; c.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = terrainRand(s, i + 40) * Math.PI * 2, d = r * (0.3 + terrainRand(s, i + 45) * 0.4);
        const rx = r * 0.18, ry = rx * 0.5;
        c.beginPath(); c.ellipse(Math.cos(a) * d, Math.sin(a) * d, rx, ry, a, Math.PI * 0.15, Math.PI * 0.9); c.stroke();
      }
      c.restore();
      for (let i = 0; i < 5; i++) {
        const a = terrainRand(s, i + 55) * Math.PI * 2;
        const rx = Math.cos(a) * r * 0.92, ry = Math.sin(a) * r * 0.68;
        c.strokeStyle = i % 2 ? 'rgba(116,160,112,0.65)' : 'rgba(86,132,96,0.65)';
        c.lineWidth = 1.4;
        for (let j = -1; j <= 1; j++) {
          c.beginPath(); c.moveTo(rx + j * 2, ry);
          c.quadraticCurveTo(rx + j * 4, ry - 7, rx + j * 6 + 2, ry - 14 - Math.abs(j) * 2);
          c.stroke();
        }
      }
    } else if (t.type === 'miasma') {
      const outer = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r + 12);
      outer.addColorStop(0, 'rgba(24,12,30,0.35)');
      outer.addColorStop(0.78, 'rgba(14,8,20,0.72)');
      outer.addColorStop(1, 'rgba(10,6,14,0)');
      c.fillStyle = outer; c.beginPath(); c.arc(0, 0, r + 12, 0, Math.PI * 2); c.fill();
      const core = c.createRadialGradient(-r * 0.15, -r * 0.18, r * 0.08, 0, 0, r * 0.92);
      core.addColorStop(0, 'rgba(150,84,190,0.62)');
      core.addColorStop(0.35, 'rgba(86,44,110,0.72)');
      core.addColorStop(0.8, 'rgba(36,20,48,0.78)');
      core.addColorStop(1, 'rgba(18,10,24,0.2)');
      c.fillStyle = core; c.beginPath(); c.arc(0, 0, r * 0.94, 0, Math.PI * 2); c.fill();
      // V1.65：紫烟 / 毒光可平铺纹理（裁剪在毒雾圆内）
      if (ART_TEX.miasma) {
        c.save();
        c.beginPath(); c.arc(0, 0, r * 0.92, 0, Math.PI * 2); c.clip();
        c.translate(-t.x, -t.y);
        c.globalAlpha = 0.72;
        fillArtTexture(c, 'miasma', 1);
        c.restore();
      }
      for (let i = 0; i < 9; i++) {
        const a = terrainRand(s, i + 3) * Math.PI * 2;
        const len = r * (0.55 + terrainRand(s, i + 30) * 0.5);
        let px = Math.cos(a) * r * 0.1, py = Math.sin(a) * r * 0.1;
        c.strokeStyle = 'rgba(10,5,16,0.8)'; c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(px, py);
        for (let j = 1; j <= 3; j++) {
          const aa = a + (terrainRand(s, i * 7 + j) - 0.5) * 0.55;
          px += Math.cos(aa) * len / 3; py += Math.sin(aa) * len / 3;
          c.lineTo(px, py);
        }
        c.stroke();
        c.strokeStyle = 'rgba(204,146,255,0.32)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(Math.cos(a) * r * 0.25, Math.sin(a) * r * 0.25); c.lineTo(px * 0.9, py * 0.9); c.stroke();
      }
      for (let i = 0; i < 5; i++) {
        const a = terrainRand(s, i + 60) * Math.PI * 2;
        const d = r * (0.15 + terrainRand(s, i + 70) * 0.55);
        const gx = Math.cos(a) * d, gy = Math.sin(a) * d;
        const gg = c.createRadialGradient(gx, gy, 0, gx, gy, r * 0.28);
        gg.addColorStop(0, 'rgba(216,158,255,0.38)');
        gg.addColorStop(0.5, 'rgba(126,226,164,0.14)');
        gg.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = gg; c.beginPath(); c.arc(gx, gy, r * 0.28, 0, Math.PI * 2); c.fill();
      }
      for (let i = 0; i < 7; i++) {
        const a = terrainRand(s, i + 90) * Math.PI * 2;
        const d = r * (0.2 + terrainRand(s, i + 100) * 0.62);
        const bx = Math.cos(a) * d, by = Math.sin(a) * d;
        c.fillStyle = 'rgba(30,14,40,0.75)'; c.beginPath(); c.arc(bx, by, 2.4 + (i % 3), 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(220,170,255,0.45)'; c.lineWidth = 1; c.beginPath(); c.arc(bx, by, 2.4 + (i % 3), 0, Math.PI * 2); c.stroke();
      }
    } else if (t.type === 'ember') {
      // V1.74 余烬裂缝：焦黑岩壳 + 熔岩裂纹 + 余烬亮斑
      const outer = c.createRadialGradient(0, 0, r * 0.28, 0, 0, r + 12);
      outer.addColorStop(0, 'rgba(40,16,10,0.42)');
      outer.addColorStop(0.8, 'rgba(26,10,8,0.66)');
      outer.addColorStop(1, 'rgba(16,8,6,0)');
      c.fillStyle = outer; c.beginPath(); c.arc(0, 0, r + 12, 0, Math.PI * 2); c.fill();
      const core = c.createRadialGradient(-r * 0.12, -r * 0.15, r * 0.08, 0, 0, r * 0.92);
      core.addColorStop(0, 'rgba(96,38,20,0.78)');
      core.addColorStop(0.65, 'rgba(52,22,16,0.82)');
      core.addColorStop(1, 'rgba(26,12,10,0.55)');
      c.fillStyle = core; c.beginPath(); c.arc(0, 0, r * 0.92, 0, Math.PI * 2); c.fill();
      for (let i = 0; i < 8; i++) {
        const a = terrainRand(s, i + 3) * Math.PI * 2;
        const len = r * (0.45 + terrainRand(s, i + 20) * 0.45);
        let px = Math.cos(a) * r * 0.08, py = Math.sin(a) * r * 0.08;
        c.strokeStyle = 'rgba(30,8,4,0.9)'; c.lineWidth = 3.4;
        c.beginPath(); c.moveTo(px, py);
        for (let j = 1; j <= 3; j++) {
          const aa = a + (terrainRand(s, i * 7 + j) - 0.5) * 0.6;
          px += Math.cos(aa) * len / 3; py += Math.sin(aa) * len / 3;
          c.lineTo(px, py);
        }
        c.stroke();
        c.strokeStyle = 'rgba(255,132,52,0.62)'; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(Math.cos(a) * r * 0.12, Math.sin(a) * r * 0.12);
        c.quadraticCurveTo(Math.cos(a + 0.15) * r * 0.4, Math.sin(a + 0.15) * r * 0.4, px * 0.92, py * 0.92); c.stroke();
      }
      for (let i = 0; i < 6; i++) {
        const a = terrainRand(s, i + 60) * Math.PI * 2;
        const d = r * (0.18 + terrainRand(s, i + 70) * 0.55);
        const gx = Math.cos(a) * d, gy = Math.sin(a) * d;
        const gg = c.createRadialGradient(gx, gy, 0, gx, gy, r * 0.22);
        gg.addColorStop(0, 'rgba(255,150,64,0.36)');
        gg.addColorStop(1, 'rgba(255,90,30,0)');
        c.fillStyle = gg; c.beginPath(); c.arc(gx, gy, r * 0.22, 0, Math.PI * 2); c.fill();
      }
    } else if (t.type === 'ice') {
      // V1.74 冰面：半透明浅蓝冰面 + 白色冰裂纹 + 反光
      const rim = c.createRadialGradient(0, 0, r * 0.45, 0, 0, r + 10);
      rim.addColorStop(0, 'rgba(170,222,255,0)');
      rim.addColorStop(0.78, 'rgba(150,208,244,0.30)');
      rim.addColorStop(1, 'rgba(190,235,255,0)');
      c.fillStyle = rim; c.beginPath(); c.arc(0, 0, r + 10, 0, Math.PI * 2); c.fill();
      const sheet = c.createRadialGradient(-r * 0.18, -r * 0.22, r * 0.06, 0, 0, r * 0.9);
      sheet.addColorStop(0, 'rgba(214,246,255,0.62)');
      sheet.addColorStop(0.55, 'rgba(150,214,244,0.48)');
      sheet.addColorStop(1, 'rgba(92,152,194,0.36)');
      c.fillStyle = sheet; c.beginPath(); c.ellipse(0, 0, r * 0.94, r * 0.82, 0.18, 0, Math.PI * 2); c.fill();
      for (let i = 0; i < 7; i++) {
        const a = terrainRand(s, i + 5) * Math.PI * 2;
        const len = r * (0.34 + terrainRand(s, i + 30) * 0.48);
        c.strokeStyle = 'rgba(238,251,255,0.55)'; c.lineWidth = 1.2;
        c.beginPath(); c.moveTo(0, 0);
        let px = 0, py = 0;
        for (let j = 1; j <= 2; j++) {
          const aa = a + (terrainRand(s, i * 9 + j) - 0.5) * 0.8;
          px += Math.cos(aa) * len / 2; py += Math.sin(aa) * len / 2;
          c.lineTo(px, py);
        }
        c.stroke();
      }
      c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2;
      c.beginPath(); c.ellipse(-r * 0.28, -r * 0.26, r * 0.3, r * 0.14, -0.5, 0, Math.PI * 2); c.stroke();
    }
    c.restore();
  });
  c.strokeStyle = '#8fbfa524'; c.lineWidth = 1;
  dividers.forEach(y => {
    c.beginPath(); c.moveTo(20,y); c.lineTo(WORLD.w-20,y); c.stroke();
    for (let x = 40; x < WORLD.w; x += 80) {
      c.fillStyle = '#a9c69c38'; c.save(); c.translate(x,y); c.rotate(Math.PI/4); c.fillRect(-2,-2,4,4); c.restore();
    }
  });
  c.strokeStyle = '#a5b98a66'; c.lineWidth = 8; c.strokeRect(4,4,WORLD.w-8,WORLD.h-8);
}
// V1.64 地形动态层（纯表现，只读 terrains / gameTime）：泥沼涟漪、毒雾裂隙的 0.5s 脉冲环与上升气泡
function drawTerrainOverlay() {
  if (!terrains.length) return;
  const x0 = camera.x - 220, x1 = camera.x + viewW() + 220, y0 = camera.y - 220, y1 = camera.y + viewH() + 220;
  const rich = richEffects();
  const tNow = reducedMotion.matches ? 0 : gameTime;
  for (const t of terrains) {
    if (t.x + t.r < x0 || t.x - t.r > x1 || t.y + t.r < y0 || t.y - t.r > y1) continue;
    if (t.type === 'miasma') {
      const phase = (reducedMotion.matches ? 0 : ((tNow % 0.5) + 0.5) % 0.5 / 0.5);   // 0 → 1：与伤害跳同步
      ctx.save();
      ctx.translate(t.x, t.y);
      const rr = t.r * (0.55 + 0.38 * phase);
      ctx.strokeStyle = `rgba(196,126,255,${(0.35 * (1 - phase)).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 9]); ctx.lineDashOffset = -tNow * 18;
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(210,150,255,${(0.18 + 0.18 * (1 - phase)).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, t.r - 2, 0, Math.PI * 2); ctx.stroke();
      if (rich) {
        for (let i = 0; i < 6; i++) {
          const ph = (tNow * 0.55 + i * 0.19 + terrainRand(t.seed, i) * 0.5) % 1;
          const a = terrainRand(t.seed, i + 10) * Math.PI * 2;
          const d = t.r * (0.2 + 0.55 * terrainRand(t.seed, i + 20));
          const bx = Math.cos(a) * d;
          const by = Math.sin(a) * d * 0.8 - ph * 16;
          const br = 1.4 + (i % 3) * 0.7;
          ctx.fillStyle = `rgba(216,170,255,${(0.42 * (1 - ph)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    } else if (t.type === 'swamp' && rich) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(terrainRand(t.seed, 0) * Math.PI);
      for (let k = 0; k < 2; k++) {
        const ph = (tNow * 0.35 + k * 0.5) % 1;
        const rx = t.r * (0.35 + ph * 0.5);
        const ry = rx * 0.62;
        ctx.strokeStyle = `rgba(170,214,190,${(0.22 * (1 - ph)).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    } else if (t.type === 'ember') {
      // V1.74 余烬裂缝：平静脉冲 / 预警红圈 / 喷发熔光
      const ph = emberEruptPhase(t);
      ctx.save();
      ctx.translate(t.x, t.y);
      if (ph === 1) {
        const wk = 0.5 + 0.5 * Math.sin(tNow * 12);
        ctx.fillStyle = `rgba(255,110,40,${(0.10 + 0.06 * wk).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(0, 0, t.r * 0.94, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,120,60,${(0.55 + 0.35 * wk).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([9, 8]); ctx.lineDashOffset = -tNow * 22;
        ctx.beginPath(); ctx.arc(0, 0, t.r * 0.9, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      } else if (ph === 2) {
        const pulse = 0.5 + 0.5 * Math.sin(tNow * 16);
        const g = ctx.createRadialGradient(0, 0, t.r * 0.1, 0, 0, t.r);
        g.addColorStop(0, `rgba(255,190,90,${(0.42 + 0.16 * pulse).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(255,110,40,${(0.26 + 0.10 * pulse).toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,80,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, t.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,210,130,${(0.65 + 0.25 * pulse).toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, t.r * (0.72 + 0.16 * pulse), 0, Math.PI * 2); ctx.stroke();
        if (rich) {
          for (let i = 0; i < 9; i++) {
            const a = terrainRand(t.seed || 1, i + 200) * Math.PI * 2;
            const d = t.r * (0.15 + 0.65 * terrainRand(t.seed || 1, i + 220));
            const ph2 = (tNow * 1.7 + i * 0.23) % 1;
            ctx.fillStyle = `rgba(255,${160 + i % 3 * 20},70,${(0.7 * (1 - ph2)).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d - ph2 * 30, 2.2 + (1 - ph2) * 1.8, 0, Math.PI * 2); ctx.fill();
          }
        }
      } else {
        const glow = 0.5 + 0.5 * Math.sin(tNow * 2.2 + t.x * 0.02);
        ctx.strokeStyle = `rgba(255,120,60,${(0.10 + 0.10 * glow).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, t.r * 0.86, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    } else if (t.type === 'ice' && rich) {
      // V1.74 冰面反光
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(terrainRand(t.seed || 1, 1) * Math.PI);
      const ph = (tNow * 0.25) % 1;
      ctx.strokeStyle = `rgba(230,248,255,${(0.22 * (1 - Math.abs(ph * 2 - 1))).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, t.r * 0.72, t.r * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
}

function drawBackground() {
  if (!terrainCache) buildTerrain();
  // V1.35：镜头可越界，先在可视范围铺一层「世界之外」的暗色，再叠上世界地形。
  //   这样贴边时露出的边框是刻意的深色，而不是 stage 底色漏出来的生硬色块。
  ctx.fillStyle = '#0b1f1f';
  ctx.fillRect(camera.x, camera.y, viewW(), viewH());
  const x = Math.max(0, camera.x - 12), y = Math.max(0, camera.y - 12);
  const w = Math.min(viewW() + 24, WORLD.w - x), h = Math.min(viewH() + 24, WORLD.h - y);
  ctx.drawImage(terrainCache, x, y, w, h, x, y, w, h);
  drawTerrainOverlay();   // V1.64：泥沼涟漪 / 毒雾裂隙脉冲环
  if (!richEffects()) return;
  // 低对比萤火只作环境点缀，不覆盖敌人的危险预警；V1.63：加上呼吸明暗与轻微光晕
  const t = reducedMotion.matches ? 0 : gameTime;
  for (let i = 0; i < 24; i++) {
    const px = (i * 137.7) % WORLD.w + Math.sin(t * .4 + i) * 14;
    const py = (i * 293.3) % WORLD.h + Math.cos(t * .3 + i) * 12;
    if (px < camera.x - 10 || px > camera.x + viewW() + 10 || py < camera.y - 10 || py > camera.y + viewH() + 10) continue;
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 1.7);
    ctx.fillStyle = `rgba(210,232,163,${(0.18 + pulse * 0.28).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(px, py, 1.1 + pulse * 0.6, 0, Math.PI * 2); ctx.fill();
    if (i % 3 === 0) {
      ctx.fillStyle = `rgba(210,232,163,${(0.05 + pulse * 0.06).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 4.2 + pulse * 1.6, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawBar(x, y, w, h, ratio, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x - w / 2, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, ratio)), h);
}

// V1.55：敌人血条附加显示（纯读取世界，不消耗随机流）
//   护盾条 = 接在血条**右侧**的蓝色条，长度按「护盾值 / 生命上限」换算（满盾时与血条等宽的比例）
function hasExecuteWeapon() { return weapons.some(w => w && w.execute); }
function enemyShieldBarGeom(e, barY) {
  if (!e || !(e.shieldMax > 0)) return null;
  const bw = (e.r || 0) * 2;
  const maxW = bw * Math.max(0, Math.min(1, e.shieldMax / Math.max(1, e.maxHp || 0)));
  const fillW = maxW * Math.max(0, Math.min(1, (e.shield || 0) / e.shieldMax));
  return { x: e.x + bw / 2 + 2, y: barY, w: maxW, h: 4, fillW };
}
//   狙击斩首线 = 血条上按 executeLineOf(e) 比例（普通 25% / 精英·树怪 15% / 首领 10%）标出的竖线
function executeMarkGeom(e, barY) {
  const bw = (e.r || 0) * 2;
  return { x: e.x - bw / 2 + bw * executeLineOf(e), y: barY };
}
//   V1.56 镰刀「死神降临」处决线 = 血条上按 EXECUTE_HP（15%）标出的红色竖线（与狙击白线并存）
function hasScytheExecute() { return cardLv('scythe-execute') > 0; }
function scytheExecuteMarkGeom(e, barY) {
  const bw = (e.r || 0) * 2;
  return { x: e.x - bw / 2 + bw * EXECUTE_HP, y: barY };
}

// 首领竞技场：地面红环 + 呼吸脉冲，明确「能走到哪里」
function drawBossArena() {
  if (!bossArena) return;
  const { x, y, r } = bossArena;
  const pulse = reducedMotion.matches ? 0.5 : 0.5 + 0.5 * Math.sin(gameTime * 2.2);
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(208, 70, 58, 0.07)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = `rgba(214, 76, 58, ${0.45 + 0.3 * pulse})`;
  ctx.shadowColor = 'rgba(214, 76, 58, 0.9)';
  ctx.shadowBlur = 18;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.setLineDash([16, 12]);
  ctx.lineDashOffset = -gameTime * 24;
  ctx.strokeStyle = `rgba(255, 176, 120, ${0.3 + 0.3 * pulse})`;
  ctx.beginPath(); ctx.arc(x, y, r - 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawDrops() {
  const rich = richEffects();   // V1.59：每帧只取一次设置
  ctx.save();
  drops.forEach(d => {
    if (d.x < camera.x - 20 || d.x > camera.x + viewW() + 20 || d.y < camera.y - 20 || d.y > camera.y + viewH() + 20) return;
    // V1.64 美术：经验光球轻微浮动 + 呼吸光晕（确定性相位，不消耗随机流）
    const bob = rich ? Math.sin(gameTime * 2.4 + d.x * 0.03 + d.y * 0.017) * 1.1 : 0;
    const pulse = rich ? 0.5 + 0.5 * Math.sin(gameTime * 4.2 + d.x * 0.07) : 0.5;
    const r = d.r + 1 + (rich ? pulse * 0.35 : 0);
    const cy = d.y + bob;
    if (rich) {
      ctx.fillStyle = `rgba(105,216,205,${(0.10 + pulse * 0.09).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(d.x, cy, r * (2.4 + pulse * 0.5), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#7dddd0'; ctx.beginPath(); ctx.moveTo(d.x, cy - r); ctx.lineTo(d.x + r * .75, cy); ctx.lineTo(d.x, cy + r); ctx.lineTo(d.x - r * .75, cy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#d9f8d6'; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(d.x, cy - r + 1); ctx.lineTo(d.x - r * .5, cy); ctx.stroke();
    if (rich) {
      ctx.fillStyle = 'rgba(238,255,246,0.85)';
      ctx.beginPath(); ctx.arc(d.x + r * .18, cy - r * .26, Math.max(.7, r * .16), 0, Math.PI * 2); ctx.fill();
    }
  });
  ctx.restore();
}
// V1.55：宝箱（木箱 + 金边 + 锁扣 + 呼吸闪光）
function drawChests() {
  if (!chests.length) return;
  ctx.save();
  chests.forEach(c => {
    if (c.x < camera.x - 30 || c.x > camera.x + viewW() + 30 || c.y < camera.y - 30 || c.y > camera.y + viewH() + 30) return;
    const bob = Math.sin(gameTime * 3 + c.x * 0.02) * 1.5;
    const x = c.x, y = c.y + bob;
    if (richEffects()) {
      const glow = ctx.createRadialGradient(x, y, 2, x, y, 26);
      glow.addColorStop(0, 'rgba(255,214,92,0.28)');
      glow.addColorStop(1, 'rgba(255,214,92,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(6,25,28,0.35)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y + 12, 13, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2e1d0e';
    ctx.lineWidth = 1.6;
    ctx.fillStyle = '#7a4f26';
    ctx.beginPath(); ctx.roundRect(x - 12, y - 7, 24, 17, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a56e34';
    ctx.beginPath(); ctx.roundRect(x - 13, y - 12, 26, 9, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f2c94c';
    ctx.fillRect(x - 12, y - 3, 24, 3);
    ctx.fillRect(x - 2.5, y - 12, 5, 14);
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.arc(x, y - 1, 2, 0, Math.PI * 2); ctx.fill();
    const tw = 0.5 + 0.5 * Math.sin(gameTime * 5 + c.x * 0.05);
    ctx.globalAlpha = 0.35 + tw * 0.6;
    ctx.fillStyle = '#fff6c9';
    ctx.beginPath();
    ctx.moveTo(x + 9, y - 14); ctx.lineTo(x + 10.2, y - 11.2); ctx.lineTo(x + 13, y - 10); ctx.lineTo(x + 10.2, y - 8.8);
    ctx.lineTo(x + 9, y - 6); ctx.lineTo(x + 7.8, y - 8.8); ctx.lineTo(x + 5, y - 10); ctx.lineTo(x + 7.8, y - 11.2);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}

// V1.56：剑冢与组合囚笼（纯读取；地面笼阵 + 插地幻影剑 + 震荡波 + 蓄势连线）
// V1.57：剑冢表现放大重画（符文地阵 + 光柱 + 幻影巨剑 + 环绕光点 + 剩余寿命环），囚笼加成员虚线连线
// V1.79b 协同地面持续区：贯穿火线 / 处决火圈（纯读取，gameTime 驱动）
function drawSynZones() {
  if (!synZones.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const z of synZones) {
    const fade = Math.min(1, Math.max(0, z.life / 0.3));
    if (z.kind === 'fireline') {
      const ang = Math.atan2(z.y2 - z.y1, z.x2 - z.x1);
      const len = Math.hypot(z.x2 - z.x1, z.y2 - z.y1);
      ctx.save();
      ctx.translate(z.x, z.y);
      ctx.rotate(ang);
      const w = z.w || 18;
      const g = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
      g.addColorStop(0, 'rgba(255,90,30,0)');
      g.addColorStop(0.18, `rgba(255,130,45,${(0.42 * fade).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(255,220,140,${(0.72 * fade).toFixed(3)})`);
      g.addColorStop(0.82, `rgba(255,130,45,${(0.42 * fade).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(-len / 2, -w / 2, len, w, w / 2);
      ctx.fill();
      // 火线核心闪动与飞溅火星（确定性相位）
      ctx.strokeStyle = `rgba(255,248,220,${(0.5 + 0.35 * Math.abs(Math.sin(gameTime * 14))).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-len / 2 + 8, 0); ctx.lineTo(len / 2 - 8, 0); ctx.stroke();
      for (let k = 0; k < 4; k++) {
        const ph = (gameTime * 1.8 + k * 0.27 + z.y * 0.01) % 1;
        const fx = -len / 2 + ph * len;
        const fy = Math.sin(ph * 11 + k * 2.1 + z.x * 0.02) * (w * 0.3);
        ctx.fillStyle = `rgba(255,210,120,${(0.75 * (1 - ph) * fade).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(fx, fy, 2.2 * (1 - ph * 0.4), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else {
      const r = z.r || 70;
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(gameTime * 5 + z.x * 0.02));
      const g = ctx.createRadialGradient(z.x, z.y, r * 0.15, z.x, z.y, r);
      g.addColorStop(0, `rgba(255,220,140,${(0.26 * fade * pulse).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(255,120,40,${(0.22 * fade * pulse).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(z.x, z.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(255,160,70,${(0.55 * fade * pulse).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(z.x, z.y, r * (0.92 + 0.08 * pulse), 0, Math.PI * 2); ctx.stroke();
      for (let k = 0; k < 5; k++) {
        const a = gameTime * 1.4 + k * (Math.PI * 2 / 5) + z.y * 0.01;
        const rr = r * (0.35 + 0.5 * ((gameTime * 0.8 + k * 0.2) % 1));
        ctx.fillStyle = `rgba(255,220,150,${(0.5 * fade).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawTombs() {
  if (!tombs.length && !cages.length && !swordQiFx.length && !cageQis.length) return;
  ctx.save();
  // 地面囚笼
  for (const c of cages) {
    if (!(c.t > 0) || !c.poly || c.poly.length < 3) continue;
    const col = c.kind === 'lightning' ? '157,224,255' : (c.kind === 'fire' ? '255,157,59' : (c.kind === 'frost' ? '176,232,255' : '223,243,255'));
    const pulse = 0.5 + 0.5 * Math.abs(Math.sin(gameTime * 6));
    // 成员之间的蓄势连线（流动虚线；兼容没有 members 的旧快照 / 手动构造的囚笼）
    if (c.members && c.members.length >= 2) {
      ctx.globalAlpha = 0.28 + 0.2 * pulse;
      ctx.strokeStyle = `rgb(${col})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 6]);
      ctx.lineDashOffset = -gameTime * 18;
      for (let i = 0; i < c.members.length; i++) {
        const a = tombByTid(c.members[i]), b = tombByTid(c.members[(i + 1) % c.members.length]);
        if (!a || !b) continue;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }
    ctx.globalAlpha = 0.12 + 0.08 * pulse;
    ctx.fillStyle = `rgb(${col})`;
    ctx.beginPath();
    c.poly.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.55 + 0.35 * pulse;
    ctx.strokeStyle = `rgb(${col})`;
    ctx.lineWidth = c.kind === 'lightning' ? 2.6 : 2;
    ctx.shadowColor = `rgba(${col},0.9)`;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    c.poly.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.closePath(); ctx.stroke();
    ctx.shadowBlur = 0;
    if (c.kind === 'lightning') {
      for (let i = 0; i < c.poly.length; i++) {
        const a = c.poly[i], b = c.poly[(i + 1) % c.poly.length];
        const mid = 0.5 + 0.5 * Math.sin(gameTime * 13 + i * 2.3);
        ctx.globalAlpha = 0.35 + 0.4 * mid;
        ctx.strokeStyle = '#e8f8ff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo((a.x + b.x) / 2 + Math.sin(gameTime * 17 + i) * 7, (a.y + b.y) / 2 + Math.cos(gameTime * 15 + i * 1.7) * 7);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    } else if (c.kind === 'fire') {
      for (const p of c.poly) {
        const k = (gameTime * 1.6 + p.x * 0.03) % 1;
        ctx.globalAlpha = (1 - k) * 0.55;
        ctx.fillStyle = '#ff9d3b';
        ctx.beginPath(); ctx.arc(p.x, p.y - 6 - k * 12, 2.5 + (1 - k) * 2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (c.kind === 'frost') {
      for (const p of c.poly) {
        const k = (gameTime * 1.2 + p.x * 0.05) % 1;
        ctx.globalAlpha = (1 - k) * 0.6;
        ctx.fillStyle = '#dff6ff';
        ctx.beginPath(); ctx.arc(p.x + Math.sin(gameTime * 2 + p.y) * 6, p.y + k * 16, 1.8 + (1 - k) * 1.5, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      const cx = c.poly.reduce((s, p) => s + p.x, 0) / c.poly.length;
      const cy = c.poly.reduce((s, p) => s + p.y, 0) / c.poly.length;
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = '#eaf8ff';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(cx, cy, 18 + 6 * Math.sin(gameTime * 4), gameTime * 2.5, gameTime * 2.5 + 1.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 26, gameTime * 2 + 2, gameTime * 2 + 3.2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // 剑冢本体（V1.57 放大重画）
  for (const t of tombs) {
    if (t.dead) continue;
    if (t.x < camera.x - 60 || t.x > camera.x + viewW() + 60 || t.y < camera.y - 90 || t.y > camera.y + viewH() + 60) continue;
    const dim = t.used ? 0.55 : 1;
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 4 + t.x * 0.05);
    const glowCol = t.used ? '143,167,180' : '157,224,255';
    // 震荡波：双重扩散环
    if ((t.shockFx || 0) > 0) {
      const k = 1 - t.shockFx / 0.35;
      for (let r = 0; r < 2; r++) {
        const kk = Math.max(0, Math.min(1, k - r * 0.2));
        ctx.globalAlpha = Math.max(0, 1 - kk) * 0.5 * dim;
        ctx.strokeStyle = '#bfe8ff';
        ctx.lineWidth = 2 - r * 0.6;
        ctx.beginPath(); ctx.arc(t.x, t.y, tombShockRadius(t) * (0.3 + 0.7 * kk), 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // 地面符文阵（旋转双环 + 六道刻度）与光柱
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.globalAlpha = dim * (0.45 + 0.25 * pulse);
    ctx.strokeStyle = `rgb(${glowCol})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 6, 22, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = dim * 0.4;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 6, 15, 6, 0, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 6; k++) {
      const a = gameTime * (t.used ? -0.8 : 1.1) + k * Math.PI / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 16, 6 + Math.sin(a) * 6.2);
      ctx.lineTo(Math.cos(a) * 20, 6 + Math.sin(a) * 7.8);
      ctx.stroke();
    }
    ctx.globalAlpha = dim * (0.12 + 0.1 * pulse);
    // V1.59：光柱渐变按光色缓存（同一个渐变在 translate 到不同剑冢后复用）
    ctx.fillStyle = cachedGradient(ctx, `tombBeam|${glowCol}`, (c) => {
      const beam = c.createLinearGradient(0, 6, 0, -58);
      beam.addColorStop(0, `rgba(${glowCol},0.75)`);
      beam.addColorStop(1, `rgba(${glowCol},0)`);
      return beam;
    });
    ctx.fillRect(-9, -58, 18, 64);
    ctx.restore();
    // 地面土堆与阴影
    ctx.globalAlpha = dim;
    ctx.fillStyle = 'rgba(6,25,28,0.4)';
    ctx.beginPath(); ctx.ellipse(t.x, t.y + 9, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3e5560';
    ctx.beginPath(); ctx.ellipse(t.x, t.y + 5, 11, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    // V1.73：剑冢改为「剑尖朝下插进地面」的插地巨剑；合体层数越高剑越大、光晕越强
    const stackN = tombStack(t);
    ctx.save();
    ctx.translate(t.x, t.y + 4);
    const sc = (t.used ? 1.28 : 1.48) * (1 + 0.30 * (stackN - 1));
    ctx.rotate(-0.06 + 0.12 * ((t.x * 0.013) % 1));
    ctx.scale(sc, sc);
    ctx.shadowColor = `rgba(${glowCol},0.95)`;
    ctx.shadowBlur = t.used ? 6 : (14 + 4 * (stackN - 1));
    if (stackN > 1) {
      // 合体强化：两侧半透明残影剑，强调「多柄合体」
      ctx.save();
      ctx.globalAlpha = dim * 0.32;
      ctx.fillStyle = `rgb(${glowCol})`;
      for (const off of [-7, 7]) {
        ctx.beginPath(); ctx.moveTo(off, 25); ctx.lineTo(off + 3.4, 4); ctx.lineTo(off - 3.4, 4); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    const bladeGrad = cachedGradient(ctx, t.used ? 'tombBladePlanted|used' : 'tombBladePlanted|idle', (c) => {
      const g = c.createLinearGradient(0, -13, 0, 24);
      if (t.used) { g.addColorStop(0, '#9fb4c0'); g.addColorStop(1, '#6f8591'); }
      else { g.addColorStop(0, '#f2fbff'); g.addColorStop(0.45, '#c9ecff'); g.addColorStop(1, '#8fbfd8'); }
      return g;
    });
    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(0, 25);                  // 剑尖插入地面
    ctx.lineTo(4.2, 10);
    ctx.lineTo(4.2, -10);
    ctx.lineTo(-4.2, -10);
    ctx.lineTo(-4.2, 10);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = t.used ? 'rgba(40,55,65,0.7)' : 'rgba(60,120,160,0.75)';
    ctx.lineWidth = 0.9; ctx.stroke();
    // 剑脊高光 / 血槽
    ctx.strokeStyle = t.used ? 'rgba(210,225,235,0.45)' : 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 19); ctx.lineTo(0, -9); ctx.stroke();
    // 护手
    ctx.fillStyle = t.used ? '#7c929e' : '#9ad7f2';
    ctx.beginPath();
    ctx.moveTo(-7.5, -10.5);
    ctx.quadraticCurveTo(0, -8.2, 7.5, -10.5);
    ctx.lineTo(7.5, -8.4);
    ctx.quadraticCurveTo(0, -6, -7.5, -8.4);
    ctx.closePath(); ctx.fill();
    // 剑柄（朝上）与剑首
    ctx.fillRect(-1.5, -20, 3, 10);
    ctx.strokeStyle = 'rgba(20,40,50,0.5)'; ctx.lineWidth = 0.6;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(-1.5, -18 + k * 2.6); ctx.lineTo(1.5, -18 + k * 2.6); ctx.stroke(); }
    ctx.fillStyle = t.used ? '#8ea3b0' : '#bfe8ff';
    ctx.beginPath(); ctx.arc(0, -22, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 插地处的泥土 / 遮挡：让剑尖看起来埋在地面以下
    ctx.globalAlpha = dim;
    ctx.fillStyle = '#2c4049';
    ctx.beginPath(); ctx.ellipse(t.x, t.y + 8, 10 + 2.5 * (stackN - 1), 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3e5560';
    ctx.beginPath(); ctx.ellipse(t.x, t.y + 6, 6 + 2 * (stackN - 1), 2.6, 0, 0, Math.PI * 2); ctx.fill();
    // 合体瞬间的扩散光环
    if ((t.mergeFx || 0) > 0) {
      const mk = 1 - t.mergeFx / 0.35;
      ctx.globalAlpha = (1 - mk) * 0.7 * dim;
      ctx.strokeStyle = '#dff3ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(t.x, t.y, 14 + 34 * mk, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = dim;
    }
    ctx.shadowBlur = 0;
    // 环绕光点（未组合时更亮）
    if (!t.used) {
      ctx.fillStyle = '#dff3ff';
      for (let k = 0; k < 3; k++) {
        const a = gameTime * 1.8 + k * 2.094 + t.x * 0.02;
        const rr = 15 + 2 * Math.sin(gameTime * 3 + k);
        ctx.globalAlpha = 0.45 + 0.35 * Math.abs(Math.sin(gameTime * 5 + k * 1.3));
        ctx.beginPath();
        ctx.arc(t.x + Math.cos(a) * rr, t.y + 4 + Math.sin(a) * rr * 0.55 - 8, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = dim;
    // 剩余寿命细环
    const lifeK = Math.max(0, Math.min(1, t.life / SWORD_TOMB.life));
    ctx.strokeStyle = `rgba(${glowCol},0.6)`;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(t.x, t.y + 7, 13, Math.PI * 0.15, Math.PI * 0.15 + Math.PI * 1.7 * lifeK); ctx.stroke();
    // 血条（受伤时）
    if (t.maxHp > 1 && t.hp < t.maxHp) drawBar(t.x, t.y - 56, 28, 3.5, t.hp / t.maxHp, '#bfe8ff');
    ctx.globalAlpha = 1;
  }
  // V1.73：飞剑「剑气」溅射表现（扩散月牙环 + 放射剑光）
  if (swordQiFx.length) {
    updateSwordQiFx();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const q of swordQiFx) {
      const k = Math.max(0, Math.min(1, q.t / q.life));   // 1 → 0
      const rr = q.r * (0.35 + 0.75 * (1 - k));
      ctx.globalAlpha = k * 0.85;
      const g = ctx.createRadialGradient(q.x, q.y, rr * 0.2, q.x, q.y, rr);
      g.addColorStop(0, 'rgba(200,240,255,0)');
      g.addColorStop(0.7, 'rgba(160,230,255,0.16)');
      g.addColorStop(1, 'rgba(235,250,255,0.55)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(q.x, q.y, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(225,248,255,0.75)';
      ctx.lineWidth = 1.6 * k + 0.4;
      ctx.beginPath(); ctx.arc(q.x, q.y, rr, 0, Math.PI * 2); ctx.stroke();
      // 6 道放射剑光（短促细线）
      for (let i = 0; i < 6; i++) {
        const a = q.seed + i * Math.PI / 3 + (1 - k) * 0.5;
        const r0 = rr * 0.42, r1 = rr * 0.88;
        ctx.strokeStyle = `rgba(235,250,255,${0.55 * k})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(q.x + Math.cos(a) * r0, q.y + Math.sin(a) * r0);
        ctx.lineTo(q.x + Math.cos(a) * r1, q.y + Math.sin(a) * r1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  // 无协同：囚笼内反弹的剑气（V1.73 重画：月牙剑气 + 拖尾 + 光芯）
  if (cageQis.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const q of cageQis) {
      const ang = Math.atan2(q.vy, q.vx);
      const fade = Math.max(0.25, Math.min(1, (q.life || 1) / 0.6));
      ctx.save();
      ctx.translate(q.x, q.y);
      ctx.rotate(ang);
      // 拖尾
      const trail = ctx.createLinearGradient(-30, 0, 6, 0);
      trail.addColorStop(0, 'rgba(140,220,255,0)');
      trail.addColorStop(0.65, `rgba(170,235,255,${0.40 * fade})`);
      trail.addColorStop(1, `rgba(235,250,255,${0.85 * fade})`);
      ctx.strokeStyle = trail; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(6, 0); ctx.stroke();
      // 月牙剑气：外弧亮、内弧暗
      ctx.shadowColor = 'rgba(157,224,255,0.95)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = `rgba(230,249,255,${0.95 * fade})`;
      ctx.beginPath();
      ctx.arc(4, 0, 10, -1.08, 1.08);
      ctx.arc(-2, 0, 7.2, 0.95, -0.95, true);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgba(120,205,255,${0.55 * fade})`;
      ctx.beginPath(); ctx.arc(2, 0, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.restore();
}

// 木桶 / 箱子 / 石柱

function drawBarrel(r) {
  const w = r * 0.82, top = -r * 0.72, bot = r * 0.9;
  ctx.fillStyle = '#9c6a35';
  ctx.beginPath();
  ctx.moveTo(-w, top);
  ctx.quadraticCurveTo(-w * 1.2, (top + bot) / 2, -w, bot);
  ctx.lineTo(w, bot);
  ctx.quadraticCurveTo(w * 1.2, (top + bot) / 2, w, top);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 桶盖
  ctx.fillStyle = '#b8813f';
  ctx.beginPath();
  ctx.ellipse(0, top, w, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // 盖板缝
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-w * 0.62, top + r * 0.02);
  ctx.lineTo(-w * 0.22, top - r * 0.16);
  ctx.moveTo(w * 0.62, top + r * 0.02);
  ctx.lineTo(w * 0.22, top - r * 0.16);
  ctx.stroke();
  // 金属箍
  ctx.fillStyle = '#5f6469';
  ctx.fillRect(-w * 1.1, top + r * 0.44, w * 2.2, r * 0.15);
  ctx.fillRect(-w * 1.14, bot - r * 0.42, w * 2.28, r * 0.15);
}

// 箱子：方箱 + 外框木条 + 交叉斜条 + 四角铁钉
function drawCrate(r) {
  const s = r * 0.9;
  ctx.fillStyle = '#b3813f';
  ctx.beginPath();
  ctx.rect(-s, -s * 0.92, s * 2, s * 1.84);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = '#7a5a30';
  ctx.lineWidth = 3;
  ctx.strokeRect(-s * 0.76, -s * 0.7, s * 1.52, s * 1.4);
  ctx.beginPath();
  ctx.moveTo(-s * 0.76, -s * 0.7);
  ctx.lineTo(s * 0.76, s * 0.7);
  ctx.moveTo(s * 0.76, -s * 0.7);
  ctx.lineTo(-s * 0.76, s * 0.7);
  ctx.stroke();
  ctx.fillStyle = '#cfd4d8';
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
    ctx.beginPath();
    ctx.arc(sx * s * 0.76, sy * s * 0.7, 1.8, 0, Math.PI * 2);
    ctx.fill();
  });
}

// 石柱：柱身 + 柱头 + 底座 + 竖向凹槽
function drawPillar(r) {
  const w = r * 0.6, top = -r * 1.0, bot = r * 0.86;
  ctx.fillStyle = '#8d97a1';
  ctx.beginPath();
  ctx.rect(-w, top, w * 2, bot - top);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.14)';           // 受光面
  ctx.fillRect(-w, top, w * 0.7, bot - top);
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';                // 竖向凹槽
  ctx.lineWidth = 1.5;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(i * w * 0.5, top + r * 0.28);
    ctx.lineTo(i * w * 0.5, bot - r * 0.3);
    ctx.stroke();
  }
  ctx.fillStyle = '#a7b1ba';                           // 柱头
  ctx.beginPath(); ctx.rect(-w * 1.35, top - r * 0.2, w * 2.7, r * 0.3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#6f7883';                           // 底座
  ctx.beginPath(); ctx.rect(-w * 1.5, bot - r * 0.12, w * 3, r * 0.34); ctx.fill(); ctx.stroke();
}

function drawObstacles() {
  // V1.59：视野外剔除（树木冠幅较大，留足 150~180px 余量；满场 100+ 棵树时省掉大量离屏绘制）
  const cullL = camera.x - 150, cullR = camera.x + viewW() + 150, cullT = camera.y - 180, cullB = camera.y + viewH() + 150;
  obstacles.forEach(o => {
    if (o.x < cullL || o.x > cullR || o.y < cullT || o.y > cullB) return;
    const def = OBSTACLE_DEFS[o.type];
    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.hitT > 0) ctx.translate((rngFx() - 0.5) * 3, (rngFx() - 0.5) * 3);

    if (o.type === 'tree') {          // 树木单独绘制（无血条、无敌）
      drawTree(o, def);
      ctx.restore();
      return;
    }

    // 地面阴影
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(0, o.r * 0.8, o.r * 0.95, o.r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    if (o.type === 'barrel') drawBarrel(o.r);
    else if (o.type === 'crate') drawCrate(o.r);
    else drawPillar(o.r);

    ctx.restore();

    if (isFinite(o.hp) && o.hp < o.maxHp) {
      drawBar(o.x, o.y - o.r - 6, o.r * 2, 3, o.hp / o.maxHp, '#ffd54f');
    }
  });
}


// 单位 / 技能 / 召唤物 / 宠物绘制 已搬到 js/actors.js


// 首领 / 敌人模型 / 头像绘制 已搬到 js/enemyart.js

// ==================== 敌人出招预警的可视化（V1.35 第二阶段需求 3） ====================
// 纯读取（不写任何实体字段、不消耗随机流），符合「渲染层只读世界」的不变量。
//   warnT      远程怪开火前的蓄能：枪口亮起 + 一条拉向目标的虚线瞄准线
//   burstWarnT 首领八向弹幕 / 弹幕者技能前摇：向外扩张的蓄能环
//   swingT     精英近战前摇：地面上的一圈红色扇环（半径 = 实际命中距离）
//   biteWind   分裂者撕咬前摇：更宽的外圈警示
function drawEnemyWarnings(e) {
  const isSceneEliteCast = e.type === 'elite' && !!SCENE_ELITES[e.eliteKind];
  if (e.warnT > 0 && (e.type === 'ranged' || e.type === 'hunter' || e.type === 'ember_spitter' || e.type === 'ice_archer'
    || (e.type === 'elite' && (e.eliteKind === 'net' || isSceneEliteCast)))) {
    const isNetter = e.type === 'elite' && !isSceneEliteCast;
    const seSc = isSceneEliteCast ? SCENE_ELITES[e.eliteKind] : null;
    const wind = isNetter ? (e.castKind === 'rock' ? ELITE_NET.rockWind : ELITE_NET.netWind) : (seSc ? seSc.wind : ENEMY_WARN_SHOT);
    const k = 1 - Math.max(0, Math.min(1, e.warnT / wind));   // 0 → 1 越来越亮
    if (seSc) {
      // V1.84 场景专属精英蓄力：虚线锁定落点 + 本体蓄力光 + 外圈进度弧
      const ice = seSc.elem === 'ice';
      if (e.castX || e.castY) {
        ctx.strokeStyle = ice ? `rgba(150,220,255,${0.18 + k * 0.45})` : `rgba(255,160,90,${0.18 + k * 0.45})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.castX, e.castY); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = ice ? `rgba(150,220,255,${0.28 + k * 0.5})` : `rgba(255,150,80,${0.28 + k * 0.5})`;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.45 + k * 0.7), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = ice ? `rgba(190,235,255,${0.5 + k * 0.45})` : `rgba(255,190,125,${0.5 + k * 0.45})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 9 + k * 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
    } else if (isNetter) {
      // 织网者（V1.50）：拉一条虚线到**锁定的落点**（落点另有红色预警圈），本体蓄力光按招式着色
      const rock = e.castKind === 'rock';
      if (e.castX || e.castY) {
        ctx.strokeStyle = rock ? `rgba(255,160,120,${0.18 + k * 0.4})` : `rgba(110,235,145,${0.18 + k * 0.45})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.castX, e.castY); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = rock ? `rgba(255,170,120,${0.3 + k * 0.55})` : `rgba(100,225,135,${0.3 + k * 0.55})`;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.45 + k * 0.7), 0, Math.PI * 2); ctx.fill();
      // V1.53 美术：本体蓄力进度弧（橙 = 落石 / 绿 = 藤网）
      ctx.strokeStyle = rock ? `rgba(255,185,125,${0.5 + k * 0.45})` : `rgba(130,240,160,${0.5 + k * 0.45})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 9 + k * 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
    } else {
      const t = nearestSoldier(e.x, e.y);
      if (t) {
        ctx.strokeStyle = `rgba(255,110,110,${0.16 + k * 0.4})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(t.x, t.y); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = `rgba(255,140,120,${0.3 + k * 0.6})`;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.45 + k * 0.7), 0, Math.PI * 2); ctx.fill();
    }
  }
  if (e.burstWarnT > 0) {
    const k = 1 - Math.max(0, Math.min(1, e.burstWarnT / ENEMY_WARN_MIN));
    ctx.strokeStyle = `rgba(255,120,180,${0.32 + k * 0.5})`;
    ctx.lineWidth = 2 + k * 3;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 10 + k * 26, 0, Math.PI * 2); ctx.stroke();
  }
  if (e.swingT > 0) {
    const wm = WEATHER_MOB_CFG[e.type];
    const windMax = wm ? (wm.meleeWind || 0.45) : ENEMY_WARN_MIN;
    const k = 1 - Math.max(0, Math.min(1, e.swingT / windMax));
    const rr = wm ? (wm.meleeRange || 60) : (e.r + bodyR() + CONTACT_PAD);
    const isThunder = e.type === 'thunder_elem' || e.type === 'thunder_elem_elite';
    ctx.fillStyle = isThunder ? `rgba(110,180,255,${0.08 + k * 0.16})` : `rgba(224,85,85,${0.10 + k * 0.22})`;
    ctx.beginPath(); ctx.arc(e.x, e.y, rr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = isThunder ? `rgba(160,215,255,${0.4 + k * 0.5})` : `rgba(255,120,110,${0.4 + k * 0.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(e.x, e.y, rr * (0.45 + k * 0.55), 0, Math.PI * 2); ctx.stroke();
  }
  // V1.79 雷元素精英「引雷」前摇：蓝色蓄力环 + 指向玩家的虚线
  if (e.wmCastT > 0) {
    const wind = (WEATHER_MOB_CFG[e.type] || {}).castWind || 0.25;
    const k = 1 - Math.max(0, Math.min(1, e.wmCastT / wind));
    const t = nearestSoldier(e.x, e.y);
    if (t) {
      ctx.strokeStyle = `rgba(150,205,255,${0.2 + k * 0.5})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = `rgba(150,205,255,${0.4 + k * 0.5})`;
    ctx.lineWidth = 2 + k * 2;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8 + k * 22, 0, Math.PI * 2); ctx.stroke();
  }
  if (e.biteWind > 0) {
    const k = 1 - Math.max(0, Math.min(1, e.biteWind / ENEMY_WARN_MIN));
    ctx.strokeStyle = `rgba(255,150,90,${0.35 + k * 0.5})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 12 + k * 30, 0, Math.PI * 2); ctx.stroke();
  }
  // V1.76 弹幕者：缺口狙击扇区预警 + 二阶段咏唱读条
  if (e.type === 'boss' && e.kind === 'barrage') {
    if (e.gapShotT > 0) {
      const k = 1 - Math.max(0, Math.min(1, e.gapShotT / BARRAGE_MECH.gapDelay));
      const ang = e.gapShotAng || 0;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.fillStyle = `rgba(180,120,255,${0.06 + k * 0.12})`;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 300, ang - 0.36, ang + 0.36); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(215,170,255,${0.35 + k * 0.5})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * e.r, Math.sin(ang) * e.r);
      ctx.lineTo(Math.cos(ang) * 300, Math.sin(ang) * 300);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    if (e.barrageCastT > 0) {
      const wind = BARRAGE_MECH.castWind;
      const k = 1 - Math.max(0, Math.min(1, e.barrageCastT / wind));
      const pulse = 0.5 + 0.5 * Math.abs(Math.sin(gameTime * 14));
      ctx.strokeStyle = `rgba(205,140,255,${0.45 + k * 0.45})`;
      ctx.lineWidth = 3 + k * 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 14 + k * 36 + pulse * 4, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = `rgba(250,235,255,${0.6 + pulse * 0.35})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      // 头顶两条读条：上 = 咏唱剩余进度，下 = 打断所需伤害进度
      const bw = 66, bh = 5, bx = e.x - bw / 2, by = e.y - e.r - 30;
      ctx.fillStyle = 'rgba(18,8,28,0.78)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#d09bff'; ctx.fillRect(bx, by, bw * k, bh);
      const ip = Math.min(1, (e.barrageCastAcc || 0) / (e.barrageCastHp || 1));
      ctx.fillStyle = 'rgba(18,8,28,0.78)'; ctx.fillRect(bx - 1, by + bh + 2, bw + 2, 5);
      ctx.fillStyle = '#ffe066'; ctx.fillRect(bx, by + bh + 3, bw * ip, 3);
    }
  }
}

// ==================== 敌人模型贴图缓存（V1.59 性能） ====================
// drawEnemyModel 是几十条 path 的矢量绘制；怪多时（150+）每帧要发几千次 fill/stroke。
// 对造型静态的敌人（普通 / 高级怪、非织网者精英）按「类型 · 精英种类 · 半径 · 配色 · 是否受击闪白」
// 预渲染到离屏 canvas（2× 分辨率），之后每只只画一次 drawImage；有动画的（织网者 / 自爆怪 / 首领 / 树怪）仍走矢量绘制。
const ENEMY_SPRITES = new Map();
let ENEMY_SPRITE_SCALE = 2;   // V1.90：随 renderScale 分档 2× / 2.5× / 3×（见 enemySpriteScaleFor）
function enemySpriteEligible(e) {
  if (e.type === 'boss' || e.type === 'treant' || e.type === 'bomber') return false;
  if (WEATHER_MOB_CFG[e.type]) return false;   // V1.79 天气元素动态美术走矢量
  if (e.type === 'elite' && e.eliteKind === 'net') return false;   // 灌木有摇曳 / 挥枝 / 蓄力光晕
  return e.type === 'grunt' || e.type === 'fast' || e.type === 'ranged' || e.type === 'elite'
    || e.type === 'hunter' || e.type === 'healer' || e.type === 'shielder' || e.type === 'summoner';
}
function enemySprite(type, kind, eliteKind, r, color, flash) {
  const key = `${type}|${kind || ''}|${eliteKind || ''}|${r}|${color}|${flash ? 1 : 0}`;
  let spr = ENEMY_SPRITES.get(key);
  if (spr) return spr;
  const size = Math.ceil(r * 3.2);
  const px = Math.ceil(size * ENEMY_SPRITE_SCALE);
  const cv = document.createElement('canvas');
  cv.width = px; cv.height = px;
  spr = { img: cv, size };
  ENEMY_SPRITES.set(key, spr);
  try {
    const c2 = cv.getContext('2d');
    c2.setTransform(ENEMY_SPRITE_SCALE, 0, 0, ENEMY_SPRITE_SCALE, 0, 0);
    // 假单位只喂 drawEnemyModel 真正读到的字段（与头像系统同一做法）
    drawEnemyModel({ type, kind, eliteKind, r, x: size / 2, y: size / 2, hitFlashUntil: flash ? 1e9 : -1 }, color, c2);
  } catch (err) {
    spr.img = null;   // 离屏 canvas 不可用时退回直接绘制
  }
  return spr;
}

const DRAW_ENEMY_BUF = [];   // V1.59：drawEnemies 的可见敌人缓存（复用数组，避免每帧分配）
function drawEnemies() {
  const showExecLine = hasExecuteWeapon();   // V1.55：只有拿到狙击「斩首」后才标斩杀线
  const showScytheExecLine = hasScytheExecute();   // V1.56：拿到镰刀「死神降临」后标 15% 处决线
  // V1.59：先收集可见敌人，并把所有地面阴影合并成一条路径一次填充（原来每敌一次 beginPath+fill）
  const camL = camera.x - 110, camR = camera.x + viewW() + 110, camT = camera.y - 110, camB = camera.y + viewH() + 110;
  DRAW_ENEMY_BUF.length = 0;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.x < camL || e.x > camR || e.y < camT || e.y > camB) continue;
    DRAW_ENEMY_BUF.push(e);
  }
  if (!DRAW_ENEMY_BUF.length) return;
  ctx.fillStyle = '#06191c55';
  ctx.beginPath();
  for (let i = 0; i < DRAW_ENEMY_BUF.length; i++) {
    const e = DRAW_ENEMY_BUF[i];
    ctx.moveTo(e.x + 2 + e.r * 1.1, e.y + e.r * .8);
    ctx.ellipse(e.x + 2, e.y + e.r * .8, e.r * 1.1, e.r * .4, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  DRAW_ENEMY_BUF.forEach(e => {
    const def = ENEMY_TYPES[e.type];
    // 增益精英（V1.38）：脚下金色光环圈；血量 <10% 时转红并闪烁（增益翻倍）
    if (e.type === 'elite' && e.eliteKind === 'buffer') {
      const low = e.hp <= e.maxHp * ELITE_BUFFER.lowHp;
      const pulse = low ? 0.45 + 0.35 * Math.abs(Math.sin(gameTime * 9)) : 0.22;
      if (low) {
        ctx.fillStyle = `rgba(255,120,80,${0.05 + 0.05 * Math.abs(Math.sin(gameTime * 9))})`;
        ctx.beginPath(); ctx.arc(e.x, e.y, ELITE_BUFFER.radius, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = low ? `rgba(255,130,90,${pulse})` : `rgba(255,205,90,${pulse})`;
      ctx.lineWidth = low ? 2.4 : 1.4;
      ctx.beginPath(); ctx.arc(e.x, e.y, ELITE_BUFFER.radius, 0, Math.PI * 2); ctx.stroke();
    }
    if (e.type === 'elite') {
      ctx.fillStyle = eliteColorOf(e);
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 / 6) * i + 0.3;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r);
        ctx.lineTo(e.x + Math.cos(a + 0.4) * (e.r + 8), e.y + Math.sin(a + 0.4) * (e.r + 8));
        ctx.lineTo(e.x + Math.cos(a - 0.4) * (e.r + 8), e.y + Math.sin(a - 0.4) * (e.r + 8));
        ctx.closePath(); ctx.fill();
      }
    }
    // V1.53 美术：灌木读条时脚下亮起招式色地面光环（落石橙 / 藤网绿），区分普攻与控制
    if (e.type === 'elite' && e.eliteKind === 'net' && (e.warnT || 0) > 0) {
      const rockCast = e.castKind === 'rock';
      const k = 1 - Math.max(0, Math.min(1, e.warnT / (rockCast ? ELITE_NET.rockWind : ELITE_NET.netWind)));
      ctx.save();
      ctx.strokeStyle = rockCast ? `rgba(255,170,110,${0.35 + k * 0.5})` : `rgba(120,235,150,${0.35 + k * 0.5})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r * 0.62, e.r * (0.95 + k * 0.3), e.r * (0.42 + k * 0.12), 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    if (e.type === 'boss') {
      ctx.fillStyle = '#f1c40f';
      ctx.beginPath();
      ctx.moveTo(e.x - 14, e.y - e.r);
      ctx.lineTo(e.x - 7, e.y - e.r - 14);
      ctx.lineTo(e.x, e.y - e.r - 4);
      ctx.lineTo(e.x + 7, e.y - e.r - 16);
      ctx.lineTo(e.x + 14, e.y - e.r);
      ctx.closePath();
      ctx.fill();
    }

    // 特殊敌人的标识光环
    if (e.type === 'healer') {
      ctx.strokeStyle = 'rgba(77,208,122,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, def.healR * 0.5, 0, Math.PI * 2); ctx.stroke();
    } else if (e.type === 'summoner') {
      ctx.strokeStyle = 'rgba(160,108,208,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 6, 0, Math.PI * 2); ctx.stroke();
    } else if (e.type === 'hunter') {
      ctx.strokeStyle = 'rgba(208,106,138,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 4, -0.6, 0.6); ctx.stroke();
    } else if (e.type === 'bomber') {
      const blink = 0.5 + 0.5 * Math.sin(gameTime * 14);
      ctx.fillStyle = `rgba(255,90,60,${0.4 + blink * 0.6})`;
      ctx.beginPath(); ctx.arc(e.x, e.y - e.r * 0.9, 3.5, 0, Math.PI * 2); ctx.fill();
    }

    drawEnemyWarnings(e);   // 出招预警（V1.35）：蓄能光点 / 瞄准线 / 蓄能环 / 近战扇环

    if (e.type === 'treant') {
      // V1.51：从属树怪按 greyT 逐渐灰化；V1.54：改用调色板混色（drawTreant 内部），不再用 ctx.filter = grayscale ——
      //   多棵灰化树怪同时存在时，canvas filter 会逐条绘制指令走软件合成，是隐藏 BOSS 触发瞬间「很卡」的主因。
      drawTreant(e);                                       // 树怪：用树的造型 + 眼睛手脚
    } else if (e.type === 'boss' && e.kind === 'ruin') {
      drawRuinBoss(e);                                     // V1.51 隐藏 BOSS：灰色鬼怪大树
    } else {
      const enemyColor = e.type === 'boss' ? BOSS_KINDS[e.kind].color : (e.type === 'elite' ? eliteColorOf(e) : def.color);
      const flash = e.hitFlashUntil > gameTime;
      // V1.59：静态造型敌人走离屏贴图（一次 drawImage 代替几十条 path）
      const spr = enemySpriteEligible(e) ? enemySprite(e.type, e.kind, e.eliteKind, e.r, enemyColor, flash) : null;
      if (spr && spr.img) {
        const dx = e.x - spr.size / 2, dy = e.y - spr.size / 2;
        if (flash) {
          ctx.save(); ctx.globalAlpha = .92;
          ctx.drawImage(spr.img, dx, dy, spr.size, spr.size);
          ctx.restore();
        } else {
          ctx.drawImage(spr.img, dx, dy, spr.size, spr.size);
        }
      } else {
        ctx.save();
        if (flash) {
          ctx.globalAlpha = .92;
          drawEnemyModel(e, '#fff0cf');
        } else {
          drawEnemyModel(e, enemyColor);
        }
        ctx.restore();
      }
    }
    // 狂暴（毁灭树人播种的怪）：身周红环提示
    if (e.enraged) {
      ctx.save();
      ctx.strokeStyle = `rgba(255,90,60,${0.45 + 0.35 * Math.abs(Math.sin(gameTime * 8))})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.x, e.y - e.r * 0.3, e.r + 9, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // 被毁灭树人举起 / 食用的目标已从场上移除，无需额外隐藏

    // 点燃：身上着火的动态火焰特效（V1.59：内联判断，省掉每敌一次函数调用）
    if ((e.burnT > 0 && e.burnDps > 0) || (e.burnExtra && e.burnExtra.length)) drawBurning(e);

    // 冰刺：霜冻减速 / 冰冻的冰雪特效；雷电麻痹：独立蓝色电弧（V1.79 修订，不再显示成冰壳）
    if (e.freezeT > 0) drawIceBlock(e);
    else if (e.frostT > 0) drawFrost(e);
    if ((e.paralyzeT || 0) > 0) drawEnemyParalyzed(e);

    // 镰刀割裂：出血特效；飞剑剑印：头顶印记
    if (e.bleedT > 0) drawBleed(e);
    if (e.markT > 0) drawSwordMark(e);

    // 护盾环（护盾词缀 / 护盾兵 / 守卫给的盾）
    if (e.shieldMax > 0 && e.shield > 0) {
      ctx.strokeStyle = 'rgba(120,210,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 5, 0, Math.PI * 2); ctx.stroke();
    }

    // 时缓：减速标记
    if (enemySlowT > 0) {
      ctx.strokeStyle = 'rgba(157,224,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8, 0, Math.PI * 2); ctx.stroke();
    }

    // Boss 二阶段：狂暴红环
    if (e.type === 'boss' && e.phase2) {
      ctx.strokeStyle = 'rgba(255,80,80,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 11, 0, Math.PI * 2); ctx.stroke();
    }

    // 守卫词缀：把光环范围画出来，方便判断该先切谁
    if (e.affixWard) {
      ctx.strokeStyle = 'rgba(95,176,208,0.18)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, ELITE_WARD_R, 0, Math.PI * 2); ctx.stroke();
    }

    // 树怪整体更高，血条抬到树冠上方
    const barY = e.type === 'treant' ? e.y - e.r * 2.05 - 6 : e.y - e.r - 6;

    // 精英词缀标识：血条上方一排彩色圆点，颜色对应 AFFIX_DEFS
    if (e.type === 'elite' && e.affixes && e.affixes.length) {
      const gap = 12;
      const sx = e.x - (e.affixes.length - 1) * gap / 2;
      e.affixes.forEach((id, i) => {
        const a = AFFIX_DEFS[id];
        if (!a) return;
        ctx.fillStyle = a.color;
        ctx.beginPath(); ctx.arc(sx + i * gap, barY - 11, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#0b1e24'; ctx.lineWidth = 1.2; ctx.stroke();
      });
    }

    // 狂暴词缀触发后：套一层红环（与 Boss 二阶段同款提示）
    if (e.type === 'elite' && e.berserkOn) {
      ctx.strokeStyle = 'rgba(255,107,74,0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 7, 0, Math.PI * 2); ctx.stroke();
    }

    drawBar(e.x, barY, e.r * 2, 4, e.hp / e.maxHp, '#f66');
    // V1.55：护盾改为接在血条右侧的蓝色条（按护盾值占生命上限的比例变长 / 变短）
    const sg = enemyShieldBarGeom(e, barY);
    if (sg) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(sg.x, sg.y, sg.w, sg.h);
      if (sg.fillW > 0) {
        ctx.fillStyle = '#7fd8ff';
        ctx.fillRect(sg.x, sg.y, sg.fillW, sg.h);
      }
    }
    // V1.55：拥有狙击「斩首」时，在血条上标出该敌人的斩杀线
    if (showExecLine) {
      const mk = executeMarkGeom(e, barY);
      ctx.fillStyle = 'rgba(15,25,30,0.9)';
      ctx.fillRect(mk.x - 1.5, mk.y - 2, 3, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mk.x - 0.75, mk.y - 1.5, 1.5, 7);
    }
    // V1.56：拥有镰刀「死神降临」时，在血条上标出 15% 处决线（红色，与狙击白色斩首线并存）
    if (showScytheExecLine) {
      const mk = scytheExecuteMarkGeom(e, barY);
      ctx.fillStyle = 'rgba(30,10,15,0.9)';
      ctx.fillRect(mk.x - 1.5, mk.y - 2, 3, 8);
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(mk.x - 0.75, mk.y - 1.5, 1.5, 7);
    }
    // V1.45 机枪过热层数：血条下方 6 格橙色小条（满层转亮橙红）
    if ((e.heat || 0) > 0) {
      const n = LASER_OVERHEAT.maxLayers;
      const full = e.heat >= n;
      const pw = 4, pg = 2, total = n * pw + (n - 1) * pg;
      const px0 = e.x - total / 2, py0 = barY + 9;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i < e.heat ? (full ? '#ff7a2f' : '#ffb347') : 'rgba(255,255,255,0.14)';
        ctx.fillRect(px0 + i * (pw + pg), py0, pw, 3);
      }
    }
    // V1.79b 霜冻累积（机枪协同）：血条下方冰蓝色小条（满值即冻结）
    if ((e.frostAccum || 0) > 0) {
      const bw = Math.max(24, e.r * 2);
      const pct = Math.max(0, Math.min(1, e.frostAccum / LASER_FROST_CFG.max));
      const py0 = barY + 9 + ((e.heat || 0) > 0 ? 6 : 0);
      ctx.fillStyle = 'rgba(8,20,30,0.7)';
      ctx.fillRect(e.x - bw / 2, py0, bw, 3);
      ctx.fillStyle = '#9fe4ff';
      ctx.fillRect(e.x - bw / 2, py0, bw * pct, 3);
      ctx.fillStyle = 'rgba(240,252,255,0.9)';
      ctx.fillRect(e.x - bw / 2 + bw * pct - 1, py0 - 0.5, 2, 4);
    }

    // 被增益者光环覆盖的敌人（V1.41）：身周金色细环 + 头顶金色「▲」；光环翻倍（+60%）时转橙红并叠双箭头
    const buffMark = enemyBuffMark(e);
    if (buffMark) {
      const strong = buffMark === 2;
      const buffCol = strong ? 'rgba(255,138,76,' : 'rgba(255,211,90,';
      const pulse = 0.78 + 0.22 * Math.abs(Math.sin(gameTime * 7 + e.x * 0.05));
      ctx.save();
      ctx.strokeStyle = buffCol + (strong ? 0.58 : 0.42) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 3, 0, Math.PI * 2); ctx.stroke();
      const by = barY - (e.type === 'elite' && e.affixes && e.affixes.length ? 24 : 15);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = buffCol + '0.22)';
      ctx.beginPath(); ctx.arc(e.x, by, 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = strong ? '#ff8a4c' : '#ffd35a';
      ctx.strokeStyle = '#2a1a06';
      ctx.lineWidth = 1;
      const tri = (cx, cy, s) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - s);
        ctx.lineTo(cx + s * 0.9, cy + s * 0.7);
        ctx.lineTo(cx - s * 0.9, cy + s * 0.7);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      };
      if (strong) { tri(e.x, by - 1.6, 4.4); tri(e.x, by + 3.2, 3.8); }
      else tri(e.x, by + 0.8, 4.6);
      ctx.restore();
    }
  });
}

function drawBullets() {
  bullets.forEach(b => {
    if (b.petShot) {                    // 宠物弹丸：炽热小火球 + 短拖尾
      const ang = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, b.r * 3.2);
      g.addColorStop(0, 'rgba(255,248,220,0.95)');
      g.addColorStop(0.35, 'rgba(255,186,86,0.5)');
      g.addColorStop(1, 'rgba(255,90,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, b.r * 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(ang);
      const lg = ctx.createLinearGradient(-b.r * 4.5, 0, 0, 0);
      lg.addColorStop(0, 'rgba(255,90,0,0)');
      lg.addColorStop(1, 'rgba(255,204,120,0.5)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(0, -b.r * 0.8); ctx.lineTo(-b.r * 4.5, 0); ctx.lineTo(0, b.r * 0.8);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      return;
    }
    if (b.fireball) {                   // 火球：炽白核心 + 翻卷火舌 + 火焰拖尾
      const t = gameTime;
      const ang = Math.atan2(b.vy, b.vx);
      const flick = 0.86 + 0.14 * Math.sin(t * 36 + b.x * 0.12);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.globalCompositeOperation = 'lighter';
      // 外层火光晕
      const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, b.r * 4.4 * flick);
      halo.addColorStop(0, 'rgba(255,196,96,0.55)');
      halo.addColorStop(0.42, 'rgba(255,116,32,0.28)');
      halo.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(0, 0, b.r * 4.4 * flick, 0, Math.PI * 2); ctx.fill();
      // 后方拖尾火舌（沿飞行方向）
      ctx.rotate(ang);
      for (let i = 0; i < 3; i++) {
        const len = b.r * (2.4 + i * 1.6) * flick;
        const wj = Math.sin(t * 24 + i * 2.1) * b.r * 0.55;
        const lg = ctx.createLinearGradient(-len, 0, 0, 0);
        lg.addColorStop(0, 'rgba(255,60,0,0)');
        lg.addColorStop(0.5, `rgba(255,${110 + i * 25},22,0.3)`);
        lg.addColorStop(1, 'rgba(255,206,110,0.5)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(0, -b.r * 0.9 * (1 - i * 0.2));
        ctx.quadraticCurveTo(-len * 0.5, -b.r * 0.45 + wj, -len, wj * 0.6);
        ctx.quadraticCurveTo(-len * 0.5, b.r * 0.45 + wj, 0, b.r * 0.9 * (1 - i * 0.2));
        ctx.closePath(); ctx.fill();
      }
      ctx.rotate(-ang);
      // 橙焰球体 + 炽白核心
      ctx.fillStyle = 'rgba(255,148,52,0.95)';
      ctx.beginPath(); ctx.arc(0, 0, b.r * 1.05, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,246,206,0.95)';
      ctx.beginPath(); ctx.arc(0, 0, b.r * 0.54, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }
    if (b.ice) {                        // 冰刺：锐利冰晶 + 寒气拖尾
      const ang = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.globalCompositeOperation = 'lighter';
      const tg = ctx.createLinearGradient(-30, 0, 4, 0);
      tg.addColorStop(0, 'rgba(143,227,255,0)');
      tg.addColorStop(1, 'rgba(205,246,255,0.5)');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(-30, -2.4); ctx.lineTo(4, -4.6); ctx.lineTo(4, 4.6); ctx.lineTo(-30, 2.4);
      ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createLinearGradient(-9, 0, 14, 0);
      g.addColorStop(0, 'rgba(206,246,255,0.95)');
      g.addColorStop(1, 'rgba(118,203,245,0.95)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(15, 0); ctx.lineTo(-1, -5.2); ctx.lineTo(-9, 0); ctx.lineTo(-1, 5.2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(12, 0); ctx.stroke();
      ctx.restore();
      return;
    }
    if (b.wtype === 'pyre') {           // V1.80 祭焰炮：炽热爆裂弹（大爆炸更亮更大）
      const ang = Math.atan2(b.vy, b.vx);
      const big = !!b.pyreBig;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.globalCompositeOperation = 'lighter';
      const gr = b.r * (big ? 4.6 : 3.4);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, gr);
      g.addColorStop(0, 'rgba(255,250,225,0.95)');
      g.addColorStop(0.4, big ? 'rgba(255,170,70,0.72)' : 'rgba(255,145,60,0.55)');
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(ang);
      const len = big ? 34 : 24;
      const lg = ctx.createLinearGradient(-len, 0, 0, 0);
      lg.addColorStop(0, 'rgba(255,90,20,0)');
      lg.addColorStop(1, big ? 'rgba(255,215,130,0.85)' : 'rgba(255,190,100,0.6)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(0, -b.r * (big ? 1.4 : 1));
      ctx.lineTo(-len, 0);
      ctx.lineTo(0, b.r * (big ? 1.4 : 1));
      ctx.closePath(); ctx.fill();
      ctx.restore();
      return;
    }
    if (b.tracer) {                     // 狙击枪：细长弹道
      const ang = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      const g = ctx.createLinearGradient(-34, 0, 8, 0);
      g.addColorStop(0, 'rgba(200,179,255,0)');
      g.addColorStop(1, b.color);
      ctx.fillStyle = g;
      ctx.fillRect(-34, -1.6, 44, 3.2);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }
    // 各武器自己的子弹造型（V1.31）：不再统一是「白点 + 尾巴」
    if (b.wtype) {
      const ang = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      if (b.wtype === 'shotgun') {                   // 散弹：小圆弹丸 + 短拖尾（V1.62：恢复统一造型，表现重点放在多组弹丸的扇形排布）
        ctx.strokeStyle = 'rgba(155,224,96,0.45)';
        ctx.lineWidth = b.r * 1.1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(155,224,96,0.5)';
        ctx.beginPath(); ctx.arc(0, 0, b.r * 2.1, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#e9ffd0';
        ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      } else if (b.wtype === 'laser') {              // 机枪：粉色能量束
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,77,141,0.5)';
        ctx.beginPath(); ctx.arc(0, 0, b.r * 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        const g = ctx.createLinearGradient(-16, 0, 6, 0);
        g.addColorStop(0, 'rgba(255,77,141,0)');
        g.addColorStop(1, 'rgba(255,190,220,0.95)');
        ctx.fillStyle = g;
        ctx.fillRect(-16, -1.4, 22, 2.8);
        ctx.fillStyle = '#fff0f6';
        ctx.fillRect(-1, -1, 5, 2);
      } else if (b.wtype === 'bloodbow') {            // V1.80 血月弩：猩红月牙弩矢
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255,90,140,${(b.bbEclMul && b.bbEclMul > 1 ? 0.55 : 0.4)})`;
        ctx.beginPath(); ctx.arc(0, 0, b.r * 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        const bg = ctx.createLinearGradient(-18, 0, 6, 0);
        bg.addColorStop(0, 'rgba(255,80,120,0)');
        bg.addColorStop(1, 'rgba(255,190,210,0.95)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(b.r * 2.2, 0); ctx.lineTo(-6, -b.r * 1.2); ctx.lineTo(-16, 0); ctx.lineTo(-6, b.r * 1.2);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff0f5';
        ctx.beginPath(); ctx.arc(b.r * 0.4, 0, b.r * 0.45, 0, Math.PI * 2); ctx.fill();
        if (b.bbEclMul && b.bbEclMul > 1) {
          ctx.strokeStyle = 'rgba(255,215,230,0.85)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(0, 0, b.r * 2, 0, Math.PI * 2); ctx.stroke();
        }
      } else {                                       // 步枪：黄铜尖头弹
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,224,102,0.42)';
        ctx.beginPath(); ctx.arc(0, 0, b.r * 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#ffe066';
        ctx.beginPath();
        ctx.moveTo(b.r * 1.9, 0); ctx.lineTo(-b.r * 0.5, -b.r); ctx.lineTo(-b.r * 1.6, 0); ctx.lineTo(-b.r * 0.5, b.r);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fffbe6';
        ctx.beginPath(); ctx.arc(b.r * 0.4, 0, b.r * 0.42, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      return;
    }
    ctx.save();
    const speed = Math.hypot(b.vx, b.vy) || 1;
    ctx.strokeStyle = b.color; ctx.lineWidth = b.r * 1.4; ctx.lineCap = 'round'; ctx.globalAlpha = .4;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx / speed * 14, b.y - b.vy / speed * 14); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = '#fff3cd';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  });
}

// V1.67 召唤者「灵魂契约」：首领与契约随从之间的绿色灵魂连线 + 随从脚环（纯表现）
function drawBossBonds() {
  let boss = null;
  for (const e of enemies) {
    if (!e.dead && e.type === 'boss' && e.kind === 'summoner') { boss = e; break; }
  }
  if (!boss) return;
  const pulse = 0.5 + 0.5 * Math.sin(gameTime * 4);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const o of enemies) {
    if (o.dead || o === boss || !o.contractMinion) continue;
    ctx.strokeStyle = `rgba(92,232,168,${(0.26 + 0.22 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    const mx = (boss.x + o.x) / 2 + Math.sin(gameTime * 3 + o.x * 0.05) * 14;
    const my = (boss.y + o.y) / 2 + Math.cos(gameTime * 3 + o.y * 0.05) * 14;
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y);
    ctx.quadraticCurveTo(mx, my, o.x, o.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(120,244,186,${(0.34 + 0.24 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(o.x, o.y, o.r + 5, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function drawEnemyBullets() {
  ctx.save();
  enemyBullets.forEach(b => {
    if (b.barrage) {                  // V1.67 弹幕者「奥术裂弹」：紫色符文弹 / 绽开的小弹（V1.73 整体加亮、加大光晕与符文环）
      const spd = Math.hypot(b.vx || 0, b.vy || 0);
      if (spd > 1) {
        const ang = Math.atan2(b.vy, b.vx);
        const tl = b.shard ? 7 : 15;
        const tg = ctx.createLinearGradient(b.x - Math.cos(ang) * tl, b.y - Math.sin(ang) * tl, b.x, b.y);
        tg.addColorStop(0, 'rgba(176,124,255,0)');
        tg.addColorStop(0.55, b.shard ? 'rgba(205,165,255,0.34)' : 'rgba(190,145,255,0.52)');
        tg.addColorStop(1, b.shard ? 'rgba(228,200,255,0.65)' : 'rgba(232,208,255,0.9)');
        ctx.strokeStyle = tg;
        ctx.lineWidth = b.r * (b.shard ? 1.25 : 1.55); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x - Math.cos(ang) * tl, b.y - Math.sin(ang) * tl);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      if (b.shard) {
        const sg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r + 7);
        sg.addColorStop(0, 'rgba(236,214,255,0.75)');
        sg.addColorStop(0.5, 'rgba(190,140,255,0.35)');
        sg.addColorStop(1, 'rgba(140,90,255,0)');
        ctx.fillStyle = sg;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ead6ff';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,246,255,0.95)'; ctx.lineWidth = 1.4; ctx.stroke();
        return;
      }
      const near = b.splitT !== undefined && b.splitT <= 0.22;   // 即将绽开：符文环迅速亮起
      const pulse = 0.5 + 0.5 * Math.sin(gameTime * 8 + b.x * 0.05);
      const pr = b.r + 5 + (near ? 3 + 1.6 * Math.sin(gameTime * 22) : pulse * 1.2);
      // 大范围柔光晕（比普通红弹明显更大更亮）
      const glow = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, pr + 9);
      glow.addColorStop(0, near ? 'rgba(232,196,255,0.72)' : 'rgba(196,150,255,0.55)');
      glow.addColorStop(0.55, 'rgba(152,96,255,0.28)');
      glow.addColorStop(1, 'rgba(110,60,220,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(b.x, b.y, pr + 9, 0, Math.PI * 2); ctx.fill();
      // 符文外环 + 4 枚旋转刻度
      ctx.strokeStyle = near ? '#ffffff' : '#e4ccff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(b.x, b.y, pr, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = near ? '#fff5ff' : '#d9b8ff';
      for (let k = 0; k < 4; k++) {
        const ra = gameTime * 2.4 + k * Math.PI / 2;
        ctx.beginPath(); ctx.arc(b.x + Math.cos(ra) * pr, b.y + Math.sin(ra) * pr, 1.5, 0, Math.PI * 2); ctx.fill();
      }
      // 内核：亮紫 + 白色光芯
      ctx.fillStyle = '#b178ff';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f8f0ff';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.55, 0, Math.PI * 2); ctx.fill();
      return;
    }
    if (b.net) {                      // V1.38 织网者的网弹：绿色网状圆盘
      ctx.fillStyle = 'rgba(62,207,110,0.30)';
      ctx.strokeStyle = '#9df5b4';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(b.x - b.r, b.y); ctx.lineTo(b.x + b.r, b.y);
      ctx.moveTo(b.x, b.y - b.r); ctx.lineTo(b.x, b.y + b.r);
      ctx.moveTo(b.x - b.r * .7, b.y - b.r * .7); ctx.lineTo(b.x + b.r * .7, b.y + b.r * .7);
      ctx.moveTo(b.x - b.r * .7, b.y + b.r * .7); ctx.lineTo(b.x + b.r * .7, b.y - b.r * .7);
      ctx.stroke();
      return;
    }
    // V1.74 场景小怪子弹：火焰弹（橙红） / 冰锥弹（冰蓝）
    if (b.fire || b.ice) {
      const col = b.fire
        ? { glow: 'rgba(255,130,50,0.60)', core: '#ffb347', edge: '#ffe2b8' }
        : { glow: 'rgba(130,215,255,0.60)', core: '#a9e4ff', edge: '#f0fbff' };
      const spd = Math.hypot(b.vx || 0, b.vy || 0);
      if (spd > 1) {
        const ang = Math.atan2(b.vy, b.vx);
        const tg = ctx.createLinearGradient(b.x - Math.cos(ang) * 16, b.y - Math.sin(ang) * 16, b.x, b.y);
        tg.addColorStop(0, 'rgba(0,0,0,0)');
        tg.addColorStop(1, col.glow);
        ctx.strokeStyle = tg; ctx.lineWidth = b.r * 1.35; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x - Math.cos(ang) * 16, b.y - Math.sin(ang) * 16);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r + 7);
      g.addColorStop(0, col.glow);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col.core; ctx.strokeStyle = col.edge; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(b.x - b.r * .25, b.y - b.r * .25, b.r * .32, 0, Math.PI * 2); ctx.fill();
      return;
    }
    // V1.64 美术：敌弹拖尾（低速 / 无速度场时跳过；用纯色描边避免高速弹幕下逐弹建渐变）
    const espd = Math.hypot(b.vx || 0, b.vy || 0);
    if (espd > 1) {
      ctx.strokeStyle = 'rgba(255,130,104,0.26)';
      ctx.lineWidth = b.r * 1.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x - (b.vx / espd) * (b.r + 7), b.y - (b.vy / espd) * (b.r + 7));
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.fillStyle = '#ff705d33'; ctx.beginPath(); ctx.arc(b.x,b.y,b.r+4,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#e46b62'; ctx.strokeStyle = '#ffc8a0'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff1d1'; ctx.beginPath(); ctx.arc(b.x-b.r*.25,b.y-b.r*.25,b.r*.35,0,Math.PI*2); ctx.fill();
  });
  ctx.restore();
}
// 闪电路径（可整体轻微抖动，模拟电弧闪动）

function strokeBoltPath(b, dx) {
  ctx.beginPath();
  ctx.moveTo(b.segs[0].x + dx * 0.4, b.segs[0].y);
  for (let i = 1; i < b.segs.length; i++) ctx.lineTo(b.segs[i].x + dx, b.segs[i].y);
  ctx.stroke();
}

function drawLightningBolts() {
  lightningBolts.forEach(b => {
    // k 钳在 [0, 1]：渲染层不允许被数据异常打死（曾经因为 life 反涨到 maxLife 之上，
    // 算出负半径的地面环 → ellipse 抛 IndexSizeError → 整帧渲染中断）
    const k = Math.max(0, Math.min(1, b.life / b.maxLife));          // 1 → 0
    const flash = k > 0.6 ? 1 : k / 0.6;

    // 落点闪光（V1.59：局部坐标缓存径向渐变，用 globalAlpha 控制闪烁强度）
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.globalAlpha = flash;
    ctx.fillStyle = cachedGradient(ctx, 'boltFlash', (c) => {
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 44);
      g.addColorStop(0, 'rgba(225,250,255,0.55)');
      g.addColorStop(1, 'rgba(140,220,255,0)');
      return g;
    });
    ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 地面冲击环
    const ringR = 10 + (1 - k) * 30;
    ctx.strokeStyle = `rgba(190,240,255,${0.75 * k})`;
    ctx.lineWidth = 3 * k + 0.6;
    ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, ringR, ringR * 0.42, 0, 0, Math.PI * 2); ctx.stroke();

    // 范围圈（V1.33 闪电专精）：从半径处往外淡出，标示这一劈实际波及多大一片
    if (b.radius > 0) {
      const grow = b.radius * (0.82 + 0.18 * (1 - k));
      ctx.strokeStyle = `rgba(150,225,255,${0.5 * k})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, grow, grow * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = `rgba(140,215,255,${0.10 * k})`;
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, grow, grow * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    }

    const dx = Math.sin(gameTime * 70 + b.seed) * 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // 外发光 → 中层 → 白色内核
    ctx.strokeStyle = `rgba(110,200,255,${0.30 * k})`;
    ctx.lineWidth = 10;
    strokeBoltPath(b, dx);
    ctx.strokeStyle = `rgba(180,235,255,${0.65 * k})`;
    ctx.lineWidth = 5;
    strokeBoltPath(b, dx);
    ctx.strokeStyle = `rgba(255,255,255,${0.95 * k})`;
    ctx.lineWidth = 1.8;
    strokeBoltPath(b, dx);

    // 分叉
    ctx.strokeStyle = `rgba(200,240,255,${0.7 * k})`;
    ctx.lineWidth = 2;
    (b.forks || []).forEach(f => {
      ctx.beginPath();
      ctx.moveTo(f.x1, f.y1);
      ctx.lineTo((f.x1 + f.x2) / 2 + dx * 2, (f.y1 + f.y2) / 2);
      ctx.lineTo(f.x2, f.y2);
      ctx.stroke();
    });
  });
}

// 冰刺命中：碎冰炸裂（向外飞散的锋利冰晶 + 外扩霜圈 + 中心寒芒）
function drawIceSpikes() {
  iceSpikes.forEach(s => {
    const k = Math.max(0, s.life / s.maxLife);   // 1 → 0
    const grow = 1 - k;                          // 0 → 1
    ctx.save();
    ctx.globalAlpha = k;

    // 外扩霜圈
    const ringR = s.r * (0.45 + grow * 1.15);
    ctx.strokeStyle = 'rgba(200,240,255,0.7)';
    ctx.lineWidth = 2.6 * k + 0.6;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, ringR, ringR * 0.44, 0, 0, Math.PI * 2); ctx.stroke();

    // 中心寒芒（V1.59：局部坐标缓存径向渐变；外层 globalAlpha 已经是 k，这里再乘 k 保持原来的 k² 淡出）
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.globalAlpha = k * k;
    ctx.fillStyle = cachedGradient(ctx, `iceSpikeHalo|${s.r}`, (c) => {
      const cg = c.createRadialGradient(0, 0, 0, 0, 0, s.r * 1.15);
      cg.addColorStop(0, 'rgba(240,252,255,0.8)');
      cg.addColorStop(1, 'rgba(140,220,255,0)');
      return cg;
    });
    ctx.beginPath(); ctx.arc(0, 0, s.r * 1.15, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 四散碎冰：向外飞散并逐渐缩短
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = s.seed + (Math.PI * 2 / n) * i;
      const d = s.r * (0.25 + grow * 0.9);
      const px = s.x + Math.cos(a) * d;
      const py = s.y + Math.sin(a) * d * 0.72 - (1 - grow) * s.r * 0.25;
      const len = s.r * 0.72 * (1 - grow * 0.5);
      const w = s.r * 0.17 * (1 - grow * 0.35);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, 'rgba(120,200,240,0.95)');
      g.addColorStop(1, 'rgba(240,252,255,0.95)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(len, 0); ctx.lineTo(0, -w); ctx.lineTo(0, w);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  });
}

// 火球爆炸：中心闪光 + 膨胀火环 + 上飘火团
function drawBlasts() {
  blasts.forEach(b => {
    const k = Math.max(0, b.life / b.maxLife);   // 1 → 0
    const grow = 1 - k;                          // 0 → 1
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const flash = Math.max(0, k - 0.45) / 0.55;
    if (flash > 0) {
      const fr = b.r * (0.35 + grow * 0.45);
      const fg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, fr);
      fg.addColorStop(0, `rgba(255,250,222,${0.85 * flash})`);
      fg.addColorStop(0.42, `rgba(255,180,72,${0.5 * flash})`);
      fg.addColorStop(1, 'rgba(255,90,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.arc(b.x, b.y, fr, 0, Math.PI * 2); ctx.fill();
    }

    const rr = b.r * (0.32 + grow * 0.95);
    const rg = ctx.createRadialGradient(b.x, b.y, rr * 0.45, b.x, b.y, rr);
    rg.addColorStop(0, 'rgba(255,120,20,0)');
    rg.addColorStop(0.72, `rgba(255,142,32,${0.42 * k})`);
    rg.addColorStop(1, 'rgba(255,60,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(b.x, b.y, rr, 0, Math.PI * 2); ctx.fill();

    for (let i = 0; i < 5; i++) {
      const a = b.seed + i * 1.257 + grow * 1.6;
      const d = b.r * grow * (0.5 + 0.35 * Math.sin(i * 3.1 + b.seed));
      const px = b.x + Math.cos(a) * d;
      const py = b.y + Math.sin(a) * d * 0.7 - grow * b.r * 0.5;
      const pr = b.r * 0.34 * k + 2;
      const pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
      pg.addColorStop(0, `rgba(255,212,124,${0.42 * k})`);
      pg.addColorStop(1, 'rgba(255,80,0,0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  });
}

// V1.89 霜华镰扩散减速范围提示：以被命中怪为圆心画 120px 冰环 + 指向受影响目标的连线（纯表现，只读 fx）
function drawScytheFrostFx() {
  if (!scytheFrostFx.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of scytheFrostFx) {
    const k = Math.max(0, f.life / f.maxLife);
    const grow = 1 - k;
    const rr = f.r * (0.55 + grow * 0.45);
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(150,220,255,0.10)';
    ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(170,230,255,0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -gameTime * 24;
    ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(190,238,255,0.55)';
    ctx.lineWidth = 1.2;
    for (const t of f.targets) {
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(t.x, t.y, 9 + grow * 5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

// V1.63 美术：命中火花 / 击杀扩散环（加色混合；只读 impactFx，不消耗随机流）
function drawImpactFx() {
  if (!impactFx.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of impactFx) {
    const k = Math.max(0, f.life / f.maxLife);
    const grow = 1 - k;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.globalAlpha = k * 0.85;
    ctx.strokeStyle = f.color;
    ctx.lineWidth = f.big ? 2 : 1.2;
    const rr = (f.big ? 7 : 3.5) + grow * (f.big ? 15 : 7);
    ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    const rays = f.big ? 6 : 4;
    for (let i = 0; i < rays; i++) {
      const a = f.seed + i * (Math.PI * 2 / rays) + grow * 0.3;
      const r0 = rr * 0.55, r1 = rr + (f.big ? 5 : 3) * k + 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawParticles() {
  if (!particles.length) return;
  const rich = richEffects();   // V1.59：每帧只取一次环境特效设置
  const x0 = camera.x - 20, x1 = camera.x + viewW() + 20, y0 = camera.y - 20, y1 = camera.y + viewH() + 20;
  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;   // 视野外剔除
    ctx.globalAlpha = Math.max(0, p.life);
    if (rich) {
      ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(.7, p.r * .65);
      ctx.beginPath(); ctx.moveTo(p.x - p.vx * .025, p.y - p.vy * .025); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function hudPanel(x, y, w, h) {
  const theme = activeTheme();
  ctx.fillStyle = theme.panel; ctx.strokeStyle = theme.line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x,y,w,h,12); ctx.fill(); ctx.stroke();
}
// V1.65 美术：本地程序化纹理（Python Pillow/numpy 生成的可平铺叠加层；不依赖网络，加载失败自动退回纯程序化绘制）
const ART_TEX = { ground: null, swamp: null, miasma: null };
function loadArtTextures() {
  const files = { ground: 'assets/tex-ground.png', swamp: 'assets/tex-swamp.png', miasma: 'assets/tex-miasma.png' };
  Object.keys(files).forEach(key => {
    const img = new Image();
    img.onload = () => { ART_TEX[key] = img; terrainCache = null; };   // 贴图到位后重建静态地形缓存（首帧未加载完时退回纯程序化底图）
    img.onerror = () => { ART_TEX[key] = null; };
    img.src = files[key];
  });
}
// V1.65 美术：给静态地形画布叠一层可平铺纹理（调用方负责 clip / 变换）
function fillArtTexture(c, key, alpha) {
  const img = ART_TEX[key];
  if (!img) return;
  const pat = c.createPattern(img, 'repeat');
  if (!pat) return;
  const prev = c.globalAlpha;
  c.globalAlpha = prev * alpha;
  c.fillStyle = pat;
  c.fillRect(0 - WORLD.w, 0 - WORLD.h, WORLD.w * 3, WORLD.h * 3);
  c.globalAlpha = prev;
}

// V1.64 美术：HUD 圆角渐变条（底槽 + 高光层 + 可选脉冲描边）；敌人头顶血条继续走轻量的 drawBar
function drawHudBar(x, y, w, h, ratio, color, pulse) {
  const r = Math.max(0, Math.min(1, ratio));
  const pad = 2;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath(); ctx.roundRect(x - w / 2 - pad, y - pad, w + pad * 2, h + pad * 2, (h + pad * 2) / 2); ctx.fill();
  if (r > 0) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.30)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.20)');
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, h / 2); ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y, w * r, h);
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, y, w * r, h);
    ctx.restore();
  }
  if (pulse > 0) {
    ctx.strokeStyle = `rgba(255,126,104,${(0.32 + pulse * 0.5).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x - w / 2 - pad, y - pad, w + pad * 2, h + pad * 2, (h + pad * 2) / 2); ctx.stroke();
  }
  ctx.restore();
}
function drawHUD() {
  ctx.save();
  const theme = activeTheme();
  hudPanel(10, 10, W - 20, 110);
  ctx.textAlign = 'left'; ctx.font = 'bold 16px "Microsoft YaHei", sans-serif'; ctx.fillStyle = theme.accent;
  // 标准模式显示「7/20 波」进度；无尽模式标出「无尽」（V1.32）
  const waveText = runMode === 'standard'
    ? `第 ${String(Math.min(wave, STANDARD_WAVES)).padStart(2, '0')}/${STANDARD_WAVES} 波`
    : `第 ${String(wave).padStart(2, '0')} 波 无尽`;
  ctx.fillText(waveText, 24, 34);
  const sceneLabel = sceneDef(sceneId);
  let hudX = 24 + ctx.measureText(waveText).width + 8;
  if (sceneId !== 'forest') {
    ctx.font = '10px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = sceneLabel.tipColor;
    ctx.fillText(sceneLabel.name, hudX, 34);
    hudX += ctx.measureText(sceneLabel.name).width + 8;
  }
  if (weatherId) {
    ctx.font = '10px "Microsoft YaHei", sans-serif';
    const wDef = WEATHER_DEFS[weatherId];
    ctx.fillStyle = wDef ? wDef.color : '#cfe3d8';
    const wTxt = '天气·' + (wDef || { name: weatherId }).name;
    ctx.fillText(wTxt, hudX, 34);
    // V1.82：天气名下方补一条剩余时间进度条（无播报也能一眼看到还剩多久）
    const ww = ctx.measureText(wTxt).width;
    const wRemain = Math.max(0, Math.min(1, (weatherT || 0) / Math.max(0.01, weatherDur || 1)));
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(hudX, 38, ww, 2);
    ctx.fillStyle = wDef ? wDef.color : '#cfe3d8';
    ctx.fillRect(hudX, 38, ww * wRemain, 2);
    hudX += ww + 8;
  }
  // V1.84 场景事件：HUD 事件名 + 剩余时间条（与天气同款表现，无播报）
  if (sceneEventId) {
    const ev = sceneEventDef();
    if (ev && ev.id === sceneEventId) {
      ctx.font = '10px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = ev.color;
      const eTxt = '事件·' + ev.name;
      ctx.fillText(eTxt, hudX, 34);
      const ew = ctx.measureText(eTxt).width;
      const eRemain = Math.max(0, Math.min(1, (sceneEventT || 0) / Math.max(0.01, sceneEventDur || 1)));
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      ctx.fillRect(hudX, 38, ew, 2);
      ctx.fillStyle = ev.color;
      ctx.fillRect(hudX, 38, ew * eRemain, 2);
    }
  }
  ctx.textAlign = 'center'; ctx.fillStyle = theme.text; ctx.font = 'bold 14px monospace'; ctx.fillText(fmtTime(gameTime), W / 2, 32);
  ctx.textAlign = 'right'; ctx.fillStyle = theme.muted; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText('击杀 ' + kills + '  ·  金币 ' + Math.floor(runCoins), W - 24, 33);
  ctx.textAlign = 'left'; ctx.fillStyle = theme.muted; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText('小队 ' + soldiers.length + ' 人', 24, 58);
  ctx.textAlign = 'right'; ctx.fillStyle = theme.text;
  ctx.fillText('生命 ' + Math.ceil(squadHp) + ' / ' + Math.ceil(squadMaxHp), W - 24, 58);
  const barW = (W - 48) * .43;
  const hpLow = squadMaxHp > 0 && squadHp < squadMaxHp * .3;
  drawHudBar(W - 24 - barW / 2, 65, barW, 5, squadMaxHp ? squadHp / squadMaxHp : 0, hpLow ? '#ed9681' : '#8bdabd', hpLow ? 0.5 + 0.5 * Math.sin(gameTime * 7) : 0);
  ctx.textAlign = 'left'; ctx.fillStyle = theme.muted; ctx.font = '10px monospace'; ctx.fillText('LV.' + String(level).padStart(2,'0'), 24, 88);
  drawHudBar((W + 65 - 24) / 2, 81, W - 89, 6, xp / xpToNext, '#b5d4a1');
  if (squad.shieldMax > 0) {
    ctx.fillStyle = theme.muted; ctx.font = '10px sans-serif'; ctx.fillText('护盾 ' + Math.ceil(squad.shield) + '/' + Math.ceil(squad.shieldMax), 100, 58);
  }
  // 本波目标（V1.35 第二阶段需求 4）：剩余敌人 / 距下一次精英 / 距下一个首领
  //   波次计时在首领存活时冻结，所以这三个数字在首领战里会自然停住，与实际节奏一致。
  const bossNow = enemies.find(e => e.type === 'boss' && !e.dead);
  const goal = waveGoalInfo();
  ctx.font = '10px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left'; ctx.fillStyle = theme.muted;
  ctx.fillText('剩余敌人 ' + enemies.length, 24, 100);
  ctx.textAlign = 'center'; ctx.fillStyle = bossNow ? theme.muted : theme.text;
  ctx.fillText('精英 ' + waveEta(goal.elite), W / 2, 100);
  ctx.textAlign = 'right'; ctx.fillStyle = bossNow ? theme.accent : theme.text;
  ctx.fillText(bossNow ? '首领 交战中' : '首领 ' + waveEta(goal.boss), W - 24, 100);
  const boss = bossNow;
  if (boss) {
    const bw = Math.min(W - 60, 480), bx = (W - bw) / 2;
    hudPanel(bx, 124, bw, 44);
    ctx.textAlign = 'center'; ctx.fillStyle = theme.accent; ctx.font = 'bold 11px sans-serif';
    ctx.fillText('首领 / ' + (BOSS_KINDS[boss.kind]?.name || 'BOSS'), W / 2, 142);
    drawHudBar(W / 2, 152, bw - 24, 6, boss.hp / boss.maxHp, '#e98d7c');
    // V1.68：词条徽章 / 契约 N/5 改为 DOM 条（#boss-buffs，见 syncBossBuffs），可点击看详情、暂停也能看
  }
  // 已获得的武器与能力，让当前构筑随时可查。
  // V1.57：进化后的镰刀在标签里显示「灵魂」层数（灵魂收割累计击杀数）
  const loadout = [...weapons.map(w => WEAPON_DEFS[w.type].name), ...summons.map(p => (p.type === 'scythe' && p.evolved && (p.souls || 0) > 0) ? `镰刀 · 灵魂${p.souls}` : POWER_DEFS[p.type].name)];
  if (pet) loadout.push(PET_DEFS[pet.type].name);
  const rowWidth = W - 110;
  ctx.font = '10px "Microsoft YaHei", sans-serif';
  const slots = []; let px = 0, row = 0;
  loadout.forEach(name => {
    const width = ctx.measureText(name).width + 18;
    if (px + width > rowWidth) { px = 0; row++; }
    slots.push({ name, x: px, row, width }); px += width + 5;
  });
  slots.forEach(slot => {
    const x = 12 + slot.x, y = H - 32 - (row - slot.row) * 27;
    ctx.fillStyle = theme.panel; ctx.strokeStyle = theme.line; ctx.beginPath(); ctx.roundRect(x,y,slot.width,22,6); ctx.fill(); ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = theme.text; ctx.fillText(slot.name,x+9,y+15);
  });
  if (gameTime < 7 && isLive()) {
    ctx.textAlign = 'center'; ctx.fillStyle = '#c5d5c1'; ctx.font = '11px sans-serif';
    ctx.fillText('WASD / 方向键 / 拖动移动 · 自动攻击', W/2, H-78);
  }
  ctx.restore();
}
// V1.79 短时天气滤镜：全屏色调 + 确定性粒子（不消耗随机流）；灵风额外画风向条
function drawWeatherLayer() {
  if (!weatherId) return;
  const t = reducedMotion.matches ? 0 : gameTime;
  ctx.save();
  if (weatherId === 'thunder') {
    ctx.fillStyle = 'rgba(20,24,64,0.16)'; ctx.fillRect(0, 0, W, H);
    const flash = Math.pow(Math.max(0, Math.sin(t * 5.7)), 16) * 0.16;
    if (flash > 0.005) { ctx.fillStyle = `rgba(200,225,255,${flash.toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
    ctx.strokeStyle = 'rgba(190,215,255,0.18)'; ctx.lineWidth = 1;
    for (let i = 0; i < 26; i++) {
      const px = ((i * 71.3 + t * 340) % (W + 40)) - 20;
      const py = ((i * 113.7 + t * 560) % (H + 40)) - 20;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 4, py + 14); ctx.stroke();
    }
  } else if (weatherId === 'fog') {
    ctx.fillStyle = 'rgba(205,220,232,0.16)'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 5; i++) {
      const px = ((i * 123.4 + t * (8 + i * 3)) % (W + 120)) - 60;
      const py = H * (0.12 + i * 0.19) + Math.sin(t * 0.5 + i) * 12;
      ctx.fillStyle = `rgba(230,240,248,${(0.05 + 0.015 * i).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(px, py, 120, 34, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (weatherId === 'acid') {
    ctx.fillStyle = 'rgba(130,200,70,0.10)'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(200,240,120,0.22)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 22; i++) {
      const px = ((i * 83.1 + Math.sin(t + i) * 6) % W);
      const py = ((i * 149.3 + t * (260 + (i % 4) * 30)) % (H + 30)) - 10;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 2, py + 12); ctx.stroke();
    }
  } else if (weatherId === 'blood') {
    ctx.fillStyle = 'rgba(120,12,26,0.16)'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.72);
    g.addColorStop(0, 'rgba(200,30,50,0)');
    g.addColorStop(1, `rgba(190,20,45,${(0.16 + 0.04 * Math.sin(t * 2)).toFixed(3)})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // V1.82：右上角血月剪影 + 斜向血雾丝（天气辨识度）
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#e2455d';
    ctx.beginPath(); ctx.arc(W - 58, 148, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(70,8,18,0.9)';
    ctx.beginPath(); ctx.arc(W - 49, 141, 21, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#ff8a9b'; ctx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const px = ((i * 91.3 + t * 22) % (W + 60)) - 30;
      const py = ((i * 137.9 + t * 40) % (H + 60)) - 30;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + 22, py + 6, px + 46, py + 2); ctx.stroke();
    }
    ctx.restore();
  } else if (weatherId === 'ember_rain') {
    ctx.fillStyle = 'rgba(255,120,40,0.07)'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 24; i++) {
      const px = ((i * 137.9 + Math.sin(t * 0.8 + i) * 22) % W + W) % W;
      const py = H - ((i * 101.3 + t * (30 + (i % 5) * 12)) % (H + 30)) + 8;
      ctx.fillStyle = `rgba(255,${110 + (i % 3) * 35},50,${(0.25 + 0.3 * Math.abs(Math.sin(t * 2.4 + i))).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 1.4 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (weatherId === 'blizzard') {
    ctx.fillStyle = 'rgba(200,230,255,0.14)'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 34; i++) {
      const px = ((i * 61.3 + t * (50 + (i % 4) * 22)) % (W + 30)) - 15;
      const py = ((i * 97.7 + t * (60 + (i % 3) * 26)) % (H + 24)) - 12;
      ctx.fillStyle = `rgba(240,250,255,${(0.20 + (i % 3) * 0.08).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 1 + (i % 3) * 0.6, 0, Math.PI * 2); ctx.fill();
    }
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(220,242,255,0)'); vg.addColorStop(1, 'rgba(220,242,255,0.14)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  } else if (weatherId === 'spirit_wind') {
    ctx.fillStyle = 'rgba(140,220,190,0.05)'; ctx.fillRect(0, 0, W, H);
    const ang = weatherWindAng || 0;
    ctx.strokeStyle = 'rgba(190,240,220,0.22)'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 16; i++) {
      const k = ((t * (0.22 + (i % 3) * 0.05) + i * 0.17) % 1);
      const bx = ((i * 173.3) % (W + 80)) - 40 + Math.cos(ang) * k * 90;
      const by = ((i * 119.7) % (H + 80)) - 40 + Math.sin(ang) * k * 90;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + Math.cos(ang) * 18 + Math.sin(ang) * 5, by + Math.sin(ang) * 18 - Math.cos(ang) * 5,
        bx + Math.cos(ang) * 34, by + Math.sin(ang) * 34);
      ctx.stroke();
    }
    // 风向条（界面顶部，箭头指向当前风向）
    ctx.save();
    ctx.translate(W / 2, 134);
    ctx.fillStyle = 'rgba(10,26,28,0.62)';
    ctx.strokeStyle = 'rgba(160,230,205,0.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-62, -11, 124, 22, 11); ctx.fill(); ctx.stroke();
    ctx.rotate(ang);
    ctx.strokeStyle = '#c8f4e2'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-30, 0); ctx.lineTo(26, 0);
    ctx.moveTo(18, -6); ctx.lineTo(30, 0); ctx.lineTo(18, 6);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(228,250,240,0.9)'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('灵风风向', W / 2, 153);
  }
  // V1.82：所有天气统一叠一层对应色调的屏幕边缘暗角，远看就能分辨当前天气
  const wVig = {
    thunder: '110,150,255', fog: '220,235,245', acid: '150,210,70',
    blood: '210,34,54', ember_rain: '255,130,50', blizzard: '200,235,255', spirit_wind: '150,225,195',
  }[weatherId];
  if (wVig) {
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(${wVig},0.18)`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}
// V1.74 场景滤镜：色调交叉渐变 + 余烬火星 / 飘雪（纯表现，确定性相位，不消耗随机流）
function drawSceneLayer() {
  const cur = sceneDef(sceneId);
  const prev = sceneDef(sceneFadeFrom);
  const fadeK = sceneFadeT > 0 ? Math.max(0, Math.min(1, sceneFadeT / SCENE_CFG.fadeTime)) : 0;
  ctx.save();
  if (fadeK > 0 && sceneFadeFrom !== sceneId) {
    ctx.fillStyle = prev.tint; ctx.globalAlpha = fadeK; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = cur.tint; ctx.globalAlpha = 1 - fadeK; ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = cur.tint; ctx.globalAlpha = 1; ctx.fillRect(0, 0, W, H);
  }
  ctx.globalAlpha = 1;
  const weather = (fadeK > 0.5 ? prev : cur).weather;
  const t = reducedMotion.matches ? 0 : gameTime;
  if (weather === 'ember') {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const sp = 18 + (i % 5) * 9;
      const px = ((i * 173.3 + Math.sin(t * 0.7 + i * 1.3) * 26) % W + W) % W;
      const py = H - ((i * 97.7 + t * sp) % (H + 30)) + 10;
      const a = 0.28 + 0.32 * Math.abs(Math.sin(t * 2 + i));
      ctx.fillStyle = `rgba(255,${120 + (i % 3) * 35},60,${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 1.2 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  } else if (weather === 'snow') {
    for (let i = 0; i < 40; i++) {
      const sp = 34 + (i % 4) * 14;
      const px = ((i * 131.7 + Math.sin(t * 0.8 + i) * 20) % W + W) % W;
      const py = ((i * 211.3 + t * sp) % (H + 24)) - 12;
      const rr = 1 + (i % 4) * 0.55;
      ctx.fillStyle = `rgba(238,250,255,${(0.22 + (i % 3) * 0.08).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, rr, 0, Math.PI * 2); ctx.fill();
    }
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(200,232,255,0)');
    vg.addColorStop(1, 'rgba(200,232,255,0.16)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}
// V1.84 场景事件滤镜（纯表现，按 gameTime 驱动，不消耗随机流）
function drawSceneEventLayer() {
  if (!sceneEventId) return;
  const ev = sceneEventDef();
  if (!ev || ev.id !== sceneEventId) return;
  const t = reducedMotion.matches ? 0 : gameTime;
  const k = Math.max(0, Math.min(1, (sceneEventT || 0) / Math.max(0.01, sceneEventDur || 1)));
  ctx.save();
  if (ev.elem === 'fire') {
    ctx.fillStyle = 'rgba(255,110,30,0.08)'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 36; i++) {
      const px = ((i * 157.3 + Math.sin(t * 1.1 + i * 1.7) * 30) % W + W) % W;
      const py = H - ((i * 89.9 + t * (60 + (i % 5) * 26)) % (H + 40)) + 10;
      ctx.fillStyle = `rgba(255,${110 + (i % 3) * 40},50,${(0.3 + 0.35 * Math.abs(Math.sin(t * 3 + i))).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 1.5 + (i % 3) * 0.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (ev.elem === 'ice') {
    ctx.fillStyle = 'rgba(190,225,255,0.10)'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 48; i++) {
      const sp = 60 + (i % 4) * 24;
      const px = ((i * 53.3 + t * sp) % (W + 40)) - 20;
      const py = ((i * 101.3 + t * (90 + (i % 3) * 34)) % (H + 30)) - 15;
      ctx.fillStyle = `rgba(242,251,255,${(0.24 + (i % 3) * 0.09).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 1.1 + (i % 3) * 0.65, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // 瘴气潮汐：紫绿雾团 + 上浮气泡
    ctx.fillStyle = 'rgba(120,80,180,0.09)'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) {
      const px = ((i * 131.7 + Math.sin(t * 0.5 + i * 1.9) * 40) % (W + 140)) - 70;
      const py = H * (0.14 + i * 0.15) + Math.cos(t * 0.4 + i) * 18;
      ctx.fillStyle = `rgba(180,140,255,${(0.05 + 0.015 * (i % 3)).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(px, py, 110, 30, 0, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 18; i++) {
      const ph = (t * (0.25 + (i % 3) * 0.08) + i * 0.17) % 1;
      const px = ((i * 97.3 + Math.sin(t + i) * 12) % W + W) % W;
      const py = H - ph * (H + 20) + 10;
      ctx.fillStyle = `rgba(210,180,255,${((1 - ph) * 0.4).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 2 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }
  }
  // 事件边缘色晕（越接近结束越淡）
  const vig = ev.elem === 'fire' ? '255,130,50' : ev.elem === 'ice' ? '180,225,255' : '175,130,255';
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, `rgba(${vig},${(0.20 * Math.min(1, k * 3)).toFixed(3)})`);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
function drawAtmosphere() {
  // 屏幕边缘表现不会改变世界坐标或碰撞。
  const low = squadMaxHp > 0 && squadHp / squadMaxHp < .3 && isLive();
  drawSceneLayer();   // V1.74 场景色调 + 天气粒子
  drawSceneEventLayer();   // V1.84 场景事件滤镜
  drawWeatherLayer(); // V1.79 短时天气滤镜 / 粒子 / 风向条
  // V1.63 美术：斜向林间光柱（缓慢摆动、纯表现；精简特效 / 减少动态时关闭）
  if (richEffects()) {
    const t = reducedMotion.matches ? 0 : gameTime;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const sway = Math.sin(t * 0.16 + i * 2.1) * 26;
      const x = W * (0.12 + i * 0.3) + sway;
      const g = ctx.createLinearGradient(x, 0, x + W * 0.22, H * 0.9);
      g.addColorStop(0, `rgba(198,236,196,${(0.045 + i * 0.012).toFixed(3)})`);
      g.addColorStop(0.45, 'rgba(170,220,190,0.02)');
      g.addColorStop(1, 'rgba(170,220,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - 26, 0); ctx.lineTo(x + 34, 0);
      ctx.lineTo(x + W * 0.22 + 150, H * 0.92); ctx.lineTo(x + W * 0.22 - 40, H * 0.92);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  const lowPulse = low ? 0.5 + 0.5 * Math.sin(gameTime * 6) : 0;
  const g = ctx.createRadialGradient(W/2,H/2,Math.min(W,H)*.3,W/2,H/2,Math.max(W,H)*.7);
  g.addColorStop(0,'#00000000');
  g.addColorStop(1, low ? `rgba(182,64,54,${(0.28 + lowPulse * 0.12).toFixed(3)})` : '#061c243b');
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
  if ((squad.lastStandT || 0) > 0) {
    // V1.69 血契「背水一战」表现：红色呼吸边框 + 内晕（纯表现，只读计时）
    const sp = 0.5 + 0.5 * Math.sin(gameTime * 22);
    ctx.save();
    const lg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.22, W / 2, H / 2, Math.max(W, H) * 0.62);
    lg.addColorStop(0, 'rgba(255,50,40,0)');
    lg.addColorStop(1, `rgba(255,46,36,${(0.20 + 0.12 * sp).toFixed(3)})`);
    ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = `rgba(255,120,90,${(0.55 + 0.3 * sp).toFixed(3)})`;
    ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6);
    ctx.restore();
  }
  if (enemySlowT > 0) {
    // V1.65 美术：时缓期间青色边框呼吸 + 淡青内晕；施放瞬间从屏幕中心扩散两圈波纹（纯表现）
    const sp = 0.5 + 0.5 * Math.sin(gameTime * 4);
    ctx.save();
    ctx.fillStyle = `rgba(120,210,230,${(0.03 + sp * 0.025).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = `rgba(163,229,231,${(0.28 + sp * 0.12).toFixed(3)})`;
    ctx.lineWidth = 5; ctx.strokeRect(3, 3, W - 6, H - 6);
    if (slowFxT > 0) {
      const k = 1 - slowFxT / 0.6;
      for (let i = 0; i < 2; i++) {
        const rr = Math.min(W, H) * (0.12 + k * 0.52) + i * 34;
        ctx.strokeStyle = `rgba(170,235,255,${(0.34 * (1 - k) * (i ? 0.5 : 1)).toFixed(3)})`;
        ctx.lineWidth = 3 - i;
        ctx.beginPath(); ctx.arc(W / 2, H / 2, rr, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function render() {
  // 每帧重置基准变换（V1.90：使用分辨率自适应得到的 renderScale），避免任何 save/restore 失衡导致错位
  const dpr = renderScale;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const sx = shake > 0 && !reducedMotion.matches ? (rngFx() - 0.5) * shake : 0;
  const sy = shake > 0 && !reducedMotion.matches ? (rngFx() - 0.5) * shake : 0;
  ctx.save();
  ctx.scale(ZOOM, ZOOM);                    // 镜头拉远：可见的世界范围 = W/ZOOM × H/ZOOM
  ctx.translate(-camera.x + sx, -camera.y + sy);
  drawBackground();
  drawBossArena();
  drawSiteEvent();                // V1.69：行脚商人 / 鲜血祭坛（地面层）
  drawDrops();
  drawChests();
  drawTombs();
  drawSynZones();                 // V1.79b：贯穿火线 / 处决火圈（地面层）
  drawObstacles();
  drawPetFx('ground');            // 宠物技能的地面层：熔岩池 / 领域 / 漩涡 / 新星…（压在单位下方）
  drawBombs();                    // 自爆怪的引信预警圈（V1.31）
  drawEnemyStrikes();             // 织网者的落点红圈预警 / 落网藤网（V1.50）
  drawWeatherZones();             // V1.79 天气区域：雾区 / 酸池 / 血池（地面层）
  drawRuinGround();               // 毁灭树人：种子 / 投掷红圈 / 蓄力预警（V1.51）
  drawBossDropRing();             // 首王落点预警圈（V1.31）
  drawScythes();      // V1.61：镰刀画在角色下层（体型放大后不会挡住角色）
  drawAllPlayers();   // V1.37：双人时两名玩家都画（各自的手持武器 / 护盾 / 血条）
  drawVines();
  drawSummons();
  drawPet();
  drawMerchantHire();             // V1.69：雇佣商人随行
  drawBossTelegraph();
  drawIceSpikes();
  drawEnemies();
  drawBossBonds();                // V1.67 召唤者：契约随从连线与契约环
  drawImpactFx();                 // V1.63 美术：命中火花 / 击杀扩散环（压在敌人上层）
  drawForestAllies();             // 树林庇护：友方树灵（V1.51）
  drawBullets();
  drawEnemyBullets();
  drawRuinAir();                  // 毁灭树人：投出的树在空中飞行（V1.51）
  drawLightningBolts();
  drawBlasts();
  drawScytheFrostFx();            // V1.89：霜华镰扩散减速的 120px 冰环提示
  drawPetFx('air');               // 宠物技能的空中层：喷火 / 闪电 / 落雷 / 陨石（盖在单位上方）
  drawBossDropFall();             // 首王下落中的身影（V1.31）
  drawSwordSlashes();
  drawParticles();
  drawDamageNumbers();
  ctx.restore();
  drawAtmosphere();
  drawHUD();
  drawSiteEventHint();   // V1.72：事件点在视野外时的屏幕边缘方向指引
  drawBanner();
  drawResumeCountdown();      // 继续游戏的 3 秒倒计时（V1.31）
  drawJoystick();
}

// 居中横幅（Boss 出场 / 狂暴）
function drawBanner() {
  if (banner.t <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, banner.t * 1.6);
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
  const size = Math.min(22, 22 * (W - 68) / Math.max(1, ctx.measureText(banner.text).width));
  ctx.font = 'bold ' + size + 'px "Microsoft YaHei", sans-serif';
  const width = Math.min(W - 30, ctx.measureText(banner.text).width + 38);
  hudPanel((W - width) / 2, H * .24 - 29, width, 44);
  ctx.fillStyle = activeTheme().accent;
  ctx.fillText(banner.text, W / 2, H * 0.24);
  ctx.restore();
}

// ==================== 主循环 ====================
let last = performance.now();
let fpsAccum = 0;

// 继续游戏的 3 秒倒计时（V1.31）：暂停面板点「继续」后先读秒，读完才解除逻辑冻结
const RESUME_COUNTDOWN = 3;
let resumeT = 0;

// 给「这一段里新产生的」子弹盖上归属戳。
// 依赖：`bullets` 是**世界级**数组（不属于任何玩家），且只有在 updateBullets 里才会被过滤掉，
// 所以在本函数同步执行期间，数组只会追加 —— 按长度差打戳是可靠的。
function stampNewBullets(p, from) {
  for (let i = from; i < bullets.length; i++) bullets[i].owner = p.id;
}

// 玩家侧相位一（V1.37）：小队移动、护盾、主动技能、开火 —— 全程跑在「这个玩家」的全局上下文里
function updatePlayerCombat(p, dt) {
  const prev = activePlayer;
  switchTo(p);
  const bulletFrom = bullets.length;
  try {
    updateSquad(dt);
    updateSoldiers(dt);
    updateShield(dt);
    if (squad.ironGuardCd > 0) squad.ironGuardCd = Math.max(0, squad.ironGuardCd - dt);   // V1.62：铁壁霰弹内置冷却
    if (squad.petGuardCd > 0) squad.petGuardCd = Math.max(0, squad.petGuardCd - dt);     // V1.62：宠物守护内置冷却
    // V1.67：冲锋者易伤计时（到时清空层数）
    if ((squad.chargeVulnT || 0) > 0) {
      squad.chargeVulnT = Math.max(0, squad.chargeVulnT - dt);
      if (squad.chargeVulnT <= 0) squad.chargeVulnStacks = 0;
    }
    // V1.76：弹幕符印计时（6 秒未续上就清空层数）
    if ((squad.barrageSigilT || 0) > 0) {
      squad.barrageSigilT = Math.max(0, squad.barrageSigilT - dt);
      if (squad.barrageSigilT <= 0) squad.barrageSigil = 0;
    }
    // V1.69：背水一战锁血计时（V1.71 本局仅一次，不再有冷却）；V1.70：回盾停滞 / 禁疗计时
    if ((squad.lastStandT || 0) > 0) squad.lastStandT = Math.max(0, squad.lastStandT - dt);
    if ((squad.noShieldT || 0) > 0) squad.noShieldT = Math.max(0, squad.noShieldT - dt);
    if ((squad.noHealT || 0) > 0) squad.noHealT = Math.max(0, squad.noHealT - dt);
    // V1.73 饮血体质：渴血（血量 <20% 触发 10s，吸血翻倍）→ 未回到 goalHp 生命则虚弱 weakDur 秒（禁疗 + 易伤）
    if (bloodbondPactOn()) {
      if ((squad.thirstCd || 0) > 0) squad.thirstCd = Math.max(0, squad.thirstCd - dt);
      if ((squad.weakT || 0) > 0) squad.weakT = Math.max(0, squad.weakT - dt);
      if ((squad.thirstT || 0) > 0) {
        const ratio = squadMaxHp > 0 ? squadHp / squadMaxHp : 1;
        if (ratio >= BLOODBOND_PACT.goalHp) {
          squad.thirstT = 0;
          spawnFloatText(squad.x, squad.y - 40, '渴血平息', HEAL_COLOR);
        } else {
          squad.thirstT = Math.max(0, squad.thirstT - dt);
          if (squad.thirstT <= 0) {
            squad.weakT = BLOODBOND_PACT.weakDur;
            spawnFloatText(squad.x, squad.y - 40, '虚弱！', '#ff8f8f');
          }
        }
      } else if ((squad.weakT || 0) <= 0 && (squad.thirstCd || 0) <= 0
        && squadMaxHp > 0 && squadHp / squadMaxHp < BLOODBOND_PACT.thirstHp) {
        squad.thirstT = BLOODBOND_PACT.thirstDur;
        squad.thirstCd = BLOODBOND_PACT.cd;
        spawnFloatText(squad.x, squad.y - 40, '渴血！', '#ff9db0');
      }
    }
    // V1.79 天气负面：麻痹 / 内置冷却 / 引雷
    if ((squad.missT || 0) > 0) squad.missT = Math.max(0, squad.missT - dt);   // V1.86：MISS 提示节流
    if ((squad.paralyzeT || 0) > 0) squad.paralyzeT = Math.max(0, squad.paralyzeT - dt);
    if ((squad.paralyzeCd || 0) > 0) squad.paralyzeCd = Math.max(0, squad.paralyzeCd - dt);
    if ((squad.thunderMarkT || 0) > 0) squad.thunderMarkT = Math.max(0, squad.thunderMarkT - dt);
    // V1.74 场景小怪负面状态：冰冻 / 霜寒减速 / 灼烧 DoT
    if ((squad.freezeCd || 0) > 0) squad.freezeCd = Math.max(0, squad.freezeCd - dt);
    if ((squad.freezeT || 0) > 0) squad.freezeT = Math.max(0, squad.freezeT - dt);
    if ((squad.frostT || 0) > 0) {
      squad.frostT = Math.max(0, squad.frostT - dt);
      if (squad.frostT <= 0) squad.frostStacks = 0;
    }
    // V1.78 宝箱怪「咬伤」：不持续被咬时先等 3 秒，然后每 1 秒掉 1 层
    if ((squad.mimicStacks || 0) > 0) {
      squad.mimicSlowT = Math.max(0, (squad.mimicSlowT || 0) - dt);
      if (squad.mimicSlowT <= 0) {
        squad.mimicStacks--;
        squad.mimicSlowT = squad.mimicStacks > 0 ? MIMIC_CFG.stackDropGap : 0;
      }
    }
    if ((squad.burnT || 0) > 0 && (squad.burnDps || 0) > 0) {
      squad.burnT = Math.max(0, squad.burnT - dt);
      squad.burnTick = (squad.burnTick || 0) + dt;
      const bTick = PLAYER_DEBUFF_CFG.burn.tick;
      while (squad.burnTick >= bTick) {
        squad.burnTick -= bTick;
        if (soldiers.length) damageSoldier(soldiers[0], squad.burnDps * bTick, 'burn');
      }
      if (squad.burnT <= 0) { squad.burnDps = 0; squad.burnTick = 0; }
    }
    if (stats.regen > 0) healSquad(stats.regen * dt);   // 回血宝珠：每秒回血
    // 树林庇护：V1.89 常驻每 4s 回 0.3% 最大生命；站在树木 / 友方树灵 / 藤蔓旁每 2s 再回 0.3%
    if (stats.forestBless) {
      p.forestRegenT = (p.forestRegenT || 0) + dt;
      if (p.forestRegenT >= HIDDEN_BOSS.blessRegenSec) {
        p.forestRegenT -= HIDDEN_BOSS.blessRegenSec;
        healSquad(squadMaxHp * HIDDEN_BOSS.blessPct);
      }
      if (nearForestTree(squad.x, squad.y, HIDDEN_BOSS.blessTreeR)) {
        p.treeRegenT = (p.treeRegenT || 0) + dt;
        if (p.treeRegenT >= HIDDEN_BOSS.blessTreeRegenSec) {
          p.treeRegenT -= HIDDEN_BOSS.blessTreeRegenSec;
          healSquad(squadMaxHp * HIDDEN_BOSS.blessPct);
        }
      } else p.treeRegenT = 0;
    }
    updateSkills(dt);
    updateWeapons(dt);
  } finally {
    stampNewBullets(p, bulletFrom);
    switchTo(prev);
  }
}

// 玩家侧相位二（V1.37）：召唤物与宠物。刻意放在「延迟落雷」之后 ——
// 单人局的执行顺序是 weapons → pendingLightning → summons → pet，拆两个相位才能保持一致。
function updatePlayerCompanions(p, dt) {
  const prev = activePlayer;
  switchTo(p);
  const bulletFrom = bullets.length;
  const fxFrom = petFx.length;
  try {
    updateSummons(dt);
    updatePet(dt);
  } finally {
    stampNewBullets(p, bulletFrom);
    // 宠物持续技（喷火 / 熔岩 / 领域…）会在之后的世界相位里逐帧结算伤害，
    // 所以条目本身要记住是谁的 —— 见 updatePetFx 里的 withCtx。
    for (let i = fxFrom; i < petFx.length; i++) petFx[i].owner = p.id;
    switchTo(prev);
  }
}

function update(dt) {
  if (!isLive()) return;                 // 非对局状态（菜单 / 暂停 / 升级 / 首领奖励 / 商人 / 结算）世界一律静止
  // V1.37 客机：**不跑模拟** —— 世界完全由房主的快照驱动，这里只把快照贴回全局
  if (netRole === 'guest') { netGuestTick(dt); return; }
  if (resumeT > 0) { resumeT = Math.max(0, resumeT - dt); return; }   // 读秒期间世界静止
  if (devInvuln) squad.invulnT = Math.max(squad.invulnT, 0.2);   // 调试：无敌（复用受伤免疫）
  gameTime += dt;
  if (sceneFadeT > 0) sceneFadeT = Math.max(0, sceneFadeT - dt);   // V1.74 场景换场渐变计时
  // 玩家侧（V1.37）：单人局这里只循环一次，与改动前完全等价；双人时每名玩家各跑一遍自己的 build。
  for (const p of players) updatePlayerCombat(p, dt);
  updateCamera();               // 镜头只跟本机玩家（玩家循环结束后全局已切回本机）
  updatePendingLightning(dt);   // 延迟落雷
  for (const p of players) updatePlayerCompanions(p, dt);
  updatePetFx(dt);
  updateBullets(dt);
  updateTreeSpiritAura(dt);     // V1.62：树灵祝福光环（树旁减速 + 持续伤害）
  for (const e of enemies) { e.px = e.x; e.py = e.y; }   // V1.56：囚笼边界判定用「本帧移动前」的位置
  updateEnemies(dt);
  updateTerrains(dt);           // V1.64：地形（进入提示 / 毒雾裂隙持续伤害）
  updateWeather(dt);            // V1.79：短时天气（落雷 / 雾区 / 酸池 / 血池 / 火星雨 / 暴风雪 / 灵风）
  updateSceneEvent(dt);         // V1.84：场景事件（余烬风暴 / 极地风暴 / 瘴气潮汐）
  maybeTriggerHiddenBoss();     // V1.51：绿色精英击杀够数 → 树怪汇聚隐藏 BOSS
  updateHiddenConverge(dt);
  updateRuinWorld(dt);
  updateRuinSeeds(dt);
  updateRuinShots(dt);
  updateForestAllies(dt);
  updateEnemyStrikes(dt);       // 织网者的落点技能（补网 / 落石，V1.50）
  updateBombs(dt);              // 自爆怪的延迟引信（V1.31）
  updateBossDrop(dt);           // 首王砸落读秒（V1.31）
  updateSiteEvent(dt);          // V1.69：行脚商人 / 鲜血祭坛（靠近打开面板并冻结世界）
  updateMerchantHire(dt);       // V1.69：雇佣商人的跟随与周期补给
  updateDps();                  // 实时 DPS 窗口滚动（V1.31 调试）
  crushObstaclesByBosses(dt);   // 首领碾碎挡路的建筑 / 撞醒树木（要赶在下面的推出之前）
  resolveEnemyCollisions();   // 敌人也被障碍物挡住
  updateTombs(dt);            // V1.56：剑冢寿命 / 震荡 / 囚笼边界与持续伤害
  updateSynZones(dt);         // V1.79b：协同地面持续区（贯穿火线 / 处决火圈）
  updateEnemyBullets(dt);
  updateLightningBolts(dt);
  updateIceSpikes(dt);
  updateBlasts(dt);
  updateImpactFx(dt);     // V1.63 美术：命中火花 / 击杀环寿命
  updateDrops(dt);
  updateSpawning(dt);
  updateObstacles(dt);
  updateVines(dt);
  updateParticles(dt);
  updateDamageNumbers(dt);
  if (banner.t > 0) banner.t -= dt;
  shake = Math.max(0, shake - dt * 50);
  // V1.37：双人时**两人都倒**才结算；单人局等价于原来的 soldiers.length === 0
  // V1.51：隐藏 BOSS 战中首次团灭触发一次性「树林庇护」复活（不给获胜后的友谊效果）
  if (!players.some(p => p.soldiers.length) && !tryHiddenBossRevive()) gameOver();
}

// 把 rAF 的原始帧间隔（毫秒）换算成逻辑 dt（秒），钳到 [0, 0.05]（V1.35 修正）：
//   startGame / resumeGame / applyOrientation 会把 last 设成 performance.now()，而 rAF 回调拿到的是
//   **本帧开始**的时间戳 —— 若这一帧中途执行了长任务（测试台的同步检查、卡顿），now 就可能小于 last，
//   raw 变负数。负 dt 会让所有 `x -= dt` 的计时器倒着走（实测：落雷特效 life 反涨到 maxLife 的 1.4 倍，
//   画出负半径的地面环，直接抛 IndexSizeError 打断这一帧的渲染）。上限则是原有的「单帧最多推进 50ms」。
function frameDt(raw) { return Math.max(0, Math.min(0.05, raw / 1000)); }

function loop(now) {
  requestAnimationFrame(loop);
  const raw = now - last;
  last = now;
  // 表现计时独立于游戏逻辑：顿帧、暂停和升级时也按实际时间清理斩痕。
  updateSwordSlashes(now);
  updateSwordQiFx(now);

  const cap = meta.settings.fps || 0;   // 0 = 不限制
  let dt;
  if (cap > 0) {
    const frame = 1000 / cap;
    fpsAccum += raw;
    if (fpsAccum < frame) return;
    fpsAccum = Math.min(fpsAccum - frame, frame);   // 限制追帧，避免卡顿后爆发
    dt = frame / 1000;
  } else {
    fpsAccum = 0;
    dt = frameDt(raw);
  }

  // 贯穿命中顿帧：极短地冻结逻辑（渲染照常），强化打击感
  if (hitStop > 0) hitStop = Math.max(0, hitStop - dt);
  else update(dt * devSpeed);          // 调试：devSpeed 为游戏速度倍率（默认 1，不改变正常玩法）
  if (netRole === 'guest' && isLive()) netSendInput();   // V1.37 客机：把移动意图上行给房主（非对局态不必发）
  if (netRole === 'guest' && netJoined) netGuestPresence(dt);   // V1.92 客机存活心跳（暂停 / 选卡时也发，房主据此判断队友掉线）
  autosaveRun(false);                                   // V1.40 单人局每 20 秒自动保存进度
  render();
  devTickHud(raw / 1000);              // 调试面板：刷新读数 / 信息浮层 / 入口按钮显隐

  // 自动攻击目标按钮（V1.31）：显隐已由状态机（setState）负责，这里只同步档位文案
  screenAimLabel();
  renderSkillButtons();
  syncBuffBar();                      // V1.54：树林祝福 / 庇护的 Buff 图标条（仅在需要时写 DOM）
  syncBossBuffs();                    // V1.68：Boss 血条下方词条徽章（点击看效果；暂停时仍可查看）
}

// 只在文案变了才写 DOM，避免每帧触发重排
let lastAimLabel = '';
let aimBtnEl = null;   // V1.59：元素引用缓存（每帧不再 getElementById）
function screenAimLabel() {
  if (!aimBtnEl) aimBtnEl = document.getElementById('btn-aim');
  const aimBtn = aimBtnEl;
  if (!aimBtn || aimBtn.classList.contains('hidden')) return;
  const label = aimModeName();
  if (label !== lastAimLabel) { setAimButtonText(aimBtn, label); lastAimLabel = label; }
}

// V1.86：局内静音按键 —— 与设置页「音效」开关共用 meta.settings.sound；静音时同时挂起 AudioContext
function syncMuteBtn() {
  const b = document.getElementById('btn-mute');
  if (!b) return;
  const off = !meta.settings.sound;
  b.classList.toggle('muted', off);
  b.title = off ? '取消静音' : '静音';
  b.setAttribute('aria-label', off ? '取消静音' : '静音');
  if (!b.dataset.bound) {
    b.dataset.bound = '1';
    b.onclick = () => {
      meta.settings.sound = !meta.settings.sound;
      saveMeta();
      const cb = document.getElementById('opt-sound');
      if (cb) cb.checked = !!meta.settings.sound;
      if (meta.settings.sound) initAudio();
      else if (audioCtx && audioCtx.state === 'running') { try { audioCtx.suspend(); } catch (e) {} }
      syncMuteBtn();
    };
  }
}

// ==================== 暂停 / 显示设置 ====================
// V1.90：局外小画布（角色预览 / 头像 / 蛋等）用的像素比（上限 2 倍，兼顾性能）
function canvasDpr() { return Math.min(window.devicePixelRatio || 1, 2); }

// V1.90：游戏画面分辨率自适应 —— 后备缓冲倍率按「舞台实际 CSS 尺寸 × 设备像素比」计算，
//   让 1 个画布像素尽量对应 1 个物理像素：桌面大窗口不再被固定 450 拉糊，3x 手机也不再偏软。
//   下限 1×（不低于逻辑分辨率）、上限 3×、总像素预算 320 万（避免大屏 / 低端机被高分辨率拖慢）。
const RENDER_SCALE_MIN = 1;
const RENDER_SCALE_MAX = 3;
const RENDER_PIXEL_BUDGET = 3200000;
let renderScale = 1;   // applyOrientation 计算、render() 每帧复用
function renderScaleFor(cssW, cssH) {
  const dpr = window.devicePixelRatio || 1;
  const byScreen = Math.min((cssW * dpr) / W, (cssH * dpr) / H);
  const byBudget = Math.sqrt(RENDER_PIXEL_BUDGET / (W * H));
  return Math.max(RENDER_SCALE_MIN, Math.min(RENDER_SCALE_MAX, byScreen, byBudget));
}
// 敌人贴图缓存倍率（V1.59 定 2×；V1.90 随渲染倍率分档 2× / 2.5× / 3×）
function enemySpriteScaleFor(rs) {
  return Math.max(2, Math.min(3, Math.ceil(rs * 2) / 2));
}

// 竖屏允许的宽高比区间：16:9(1.78) ~ 22:9(2.44) 覆盖主流手机；横屏为倒数区间
const ASPECT_PORTRAIT = [9 / 22, 9 / 16];
const ASPECT_LANDSCAPE = [16 / 9, 22 / 9];

function applyOrientation() {
  const land = meta.settings.orient === 'landscape';
  const doc = document.documentElement;
  const vw = doc.clientWidth || window.innerWidth || 1;
  const vh = doc.clientHeight || window.innerHeight || 1;
  const [lo, hi] = land ? ASPECT_LANDSCAPE : ASPECT_PORTRAIT;
  const ar = Math.min(Math.max(vw / vh, lo), hi);

  // 逻辑分辨率跟随屏幕比例，手机屏内满屏显示且不变形
  if (land) { H = 450; W = Math.round(H * ar); }
  else { W = 450; H = Math.round(W / ar); }

  const stage = document.getElementById('stage');
  stage.classList.toggle('landscape', land);
  stage.style.setProperty('--arw', String(W / H));
  // V1.90：分辨率自适应 —— 用舞台真实 CSS 尺寸（百分比定位 / dvh 都算进去）× 设备像素比
  const rect = stage.getBoundingClientRect();
  const cssW = rect.width > 0 ? rect.width : Math.min(vw, vh * ar);
  const cssH = rect.height > 0 ? rect.height : cssW / ar;
  renderScale = renderScaleFor(cssW, cssH);
  canvas.width = Math.round(W * renderScale);
  canvas.height = Math.round(H * renderScale);
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  // 敌人贴图缓存倍率跟随渲染倍率（换档时清空重烘，避免高倍率屏上贴图发虚）
  const nextSprScale = enemySpriteScaleFor(renderScale);
  if (nextSprScale !== ENEMY_SPRITE_SCALE) {
    ENEMY_SPRITE_SCALE = nextSprScale;
    ENEMY_SPRITES.clear();
  }
  document.getElementById('btn-pause').style.top = (42 / H * 100) + '%';
  const muteBtn = document.getElementById('btn-mute');
  if (muteBtn) muteBtn.style.top = (42 / H * 100) + '%';
  updateCamera();
}

// 屏幕尺寸/方向变化时重新适配（含手机旋转、桌面窗口缩放）
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(applyOrientation, 120);
});

function pauseGame() {
  if (state !== 'playing') return;
  document.getElementById('pause-stats').textContent =
    `${modeDef(runMode).name}模式 · 对局时长 ${fmtTime(gameTime)} · 波次 ${wave}`
    + (runMode === 'standard' ? `/${STANDARD_WAVES}` : '')
    + ` · 击杀 ${kills}` +
    (wave > 1 ? ` · 经验 +${Math.round((xpScale() - 1) * 100)}%` : '') +
    (bossKills > 0 ? ` · 出怪 +${Math.round((spawnScale() - 1) * 100)}%` : '');
  learnTag('暂停 / 继续（Esc / P）');
  guideAdvance('pause');       // 首局引导第 4 步
  setState('paused');
}

function resumeGame() {
  if (state !== 'paused') return;
  setState('playing');
  resumeT = RESUME_COUNTDOWN;     // 先读 3 秒，读完才恢复世界（V1.31）
  last = performance.now();
  fpsAccum = 0;
}

// 继续游戏的倒计时：暗幕 + 居中大数字（每秒跳一次，数字带一次缩放脉冲）
function drawResumeCountdown() {
  if (!isLive() || resumeT <= 0) return;
  const n = Math.ceil(resumeT);
  const frac = 1 - (resumeT - Math.floor(resumeT));      // 0 → 1
  ctx.save();
  ctx.fillStyle = 'rgba(6,20,26,0.45)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = 0.35 + 0.65 * (1 - frac);
  ctx.fillStyle = activeTheme().accent;
  ctx.font = `bold ${Math.round(76 + 18 * (1 - frac))}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(String(n), W / 2, H / 2);
  ctx.globalAlpha = 1;
  ctx.font = '13px "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#cfe3d8';
  ctx.fillText('准备', W / 2, H / 2 + 68);
  ctx.restore();
}

function renderDisplaySettings() {
  const orient = meta.settings.orient || 'portrait';
  const fps = meta.settings.fps || 0;
  const effects = meta.settings.effects || 'full';
  const chip = (group, value, label, active) =>
    `<button class="chip${active ? ' active' : ''}" data-group="${group}" data-value="${value}">${label}</button>`;
  const html = `
    <div class="opt-group">
      <div class="opt-name">显示方向</div>
      <div class="chip-row">
        ${chip('orient', 'portrait', '竖屏', orient === 'portrait')}
        ${chip('orient', 'landscape', '横屏', orient === 'landscape')}
      </div>
    </div>
    <div class="opt-group">
      <div class="opt-name">环境特效</div>
      <div class="chip-row">
        ${chip('effects', 'full', '完整', effects === 'full')}
        ${chip('effects', 'lite', '精简', effects === 'lite')}
      </div>
    </div>
    <div class="opt-group">
      <div class="opt-name">帧率上限</div>
      <div class="chip-row">
        ${chip('fps', 30, '30', fps === 30)}
        ${chip('fps', 60, '60', fps === 60)}
        ${chip('fps', 120, '120', fps === 120)}
        ${chip('fps', 0, '不限', fps === 0)}
      </div>
    </div>`;
  document.querySelectorAll('.disp-settings').forEach(el => { el.innerHTML = html; });
}

// 头像可选的怪物（V1.34）：复用已有的怪物模型，每个只给一个中文短名 + 描边色块。
// 树怪 treant 不在列表里 —— 它有自己的绘制函数 `drawTreant()`，不吃 context 参数。
const AVATAR_MONSTERS = [
  { id: 'grunt', name: '杂兵' },
  { id: 'fast', name: '疾行怪' },
  { id: 'ranged', name: '远程怪' },
  { id: 'bomber', name: '自爆怪' },
  { id: 'hunter', name: '猎人' },
  { id: 'healer', name: '治疗兵' },
  { id: 'shielder', name: '护盾兵' },
  { id: 'summoner', name: '召唤兵' },
  { id: 'elite', name: '精英' },
  { id: 'boss', name: '首领' },
].map(m => ({ id: m.id, name: m.name, color: ENEMY_TYPES[m.id].color }));
const AVATAR_ITEMS = [{ name: '角色外观' }].concat(AVATAR_MONSTERS);
function avatarIndex(av) {
  if (!av || av.kind !== 'monster') return 0;
  const i = AVATAR_MONSTERS.findIndex(m => m.id === av.type);
  return i < 0 ? 0 : i + 1;
}
function avatarAt(i) {
  return i > 0 && AVATAR_MONSTERS[i - 1] ? { kind: 'monster', type: AVATAR_MONSTERS[i - 1].id } : { kind: 'char' };
}
// 头像上的短标签（好友列表里显示「用什么当的头像」）
function avatarLabel(av) {
  const i = avatarIndex(av);
  return AVATAR_ITEMS[i] ? AVATAR_ITEMS[i].name : '角色外观';
}

function renderCharOptions() {
  const ch = meta.character;
  const group = (name, key, items) => {
    const chips = items.map((it, i) => {
      const sw = it.color ? `<span class="swatch" style="background:${it.color}"></span>` : '';
      return `<button class="chip${ch[key] === i ? ' active' : ''}" data-group="char" data-key="${key}" data-index="${i}">${sw}${it.name}</button>`;
    }).join('');
    return `<div class="opt-group"><div class="opt-name">${name}</div><div class="chip-row">${chips}</div></div>`;
  };
  const av = avatarIndex(meta.avatar);
  const avChips = AVATAR_ITEMS.map((it, i) => {
    const sw = it.color ? `<span class="swatch" style="background:${it.color}"></span>` : '';
    return `<button class="chip${av === i ? ' active' : ''}" data-group="avatar" data-index="${i}">${sw}${it.name}</button>`;
  }).join('');
  document.getElementById('char-opts').innerHTML =
    group('物种', 'species', CHAR_SPECIES) +
    group('毛色', 'fur', CHAR_FUR) +
    group('服装', 'cloth', CHAR_CLOTH) +
    group('头饰', 'hat', CHAR_HAT) +
    group('眼睛', 'eye', CHAR_EYE) +
    group('体型', 'size', CHAR_SIZE) +
    `<div class="opt-group"><div class="opt-name">头像</div>
       <div class="avatar-pick">
         <div class="avatar-slot" id="avatar-preview"></div>
         <div class="chip-row">${avChips}</div>
       </div>
     </div>`;
  // 选中的头像长什么样，直接画出来（chip 上只有色块，看不出模型细节）
  const slot = document.getElementById('avatar-preview');
  if (slot) slot.appendChild(avatarCanvasOf(72, meta.avatar, meta.character));
}

// 角色 / 显示设置的选择（事件委托）
document.addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  const g = chip.dataset.group;
  if (g === 'char') {
    meta.character[chip.dataset.key] = Number(chip.dataset.index);
  } else if (g === 'avatar') {
    meta.avatar = avatarAt(Number(chip.dataset.index));   // V1.34：头像只存「用哪种模型」
  } else if (g === 'orient') {
    meta.settings.orient = chip.dataset.value;
    applyOrientation();
  } else if (g === 'effects') {
    meta.settings.effects = chip.dataset.value;
  } else if (g === 'fps') {
    meta.settings.fps = Number(chip.dataset.value);
    fpsAccum = 0;
    last = performance.now();
  } else {
    return;
  }
  saveMeta();
  renderCharOptions();
  renderDisplaySettings();
});

// ==================== 流程控制 ====================
function startGame() {
  const nextMode = modeSelectable(meta.mode) ? meta.mode : 'standard';
  if (savedRun(nextMode)) { setSavedRun(nextMode, null); saveMeta(); }   // 开新局：只丢弃该模式的上把进度
  reset();
  initAudio();
  startMusic();
  applyOrientation();
  last = performance.now();
  fpsAccum = 0;
  setState('playing', { clean: true });
}

// 通关（V1.32）：标准模式打完第 20 波。给一个明显的结算演出，然后走共用结算面板。
function winRun() {
  if (state !== 'playing') return;
  showBanner(`第 ${STANDARD_WAVES} 波完成 · 通关！`, 2.6);
  sfxLevelup();
  shake = Math.min(12, shake + 6);
  spawnParticles(squad.x, squad.y, '#ffe066', 40);
  gameOver(true);
}

function gameOver(won, opts) {
  stopMusic();
  const win = !!won;
  const manual = !!(opts && opts.manual);   // V1.74：暂停面板「结束对局」主动结算（非阵亡 / 非通关）
  if (win) meta.standardCleared = true;   // 通关标准模式 → 开放无尽模式
  meta.coins += Math.round(runCoins);    // 装备金币加成会带小数，结算时取整
  // 通关那一帧波次已经推进到 21，成绩按「实际打完的波数」上报，不给排行榜白算一波
  const cleared = win ? STANDARD_WAVES : wave;
  if (cleared > meta.bestWave) meta.bestWave = cleared;
  submitScore(cleared, gameTime);   // 上报本局成绩（只增不减与合理性校验由服务端保证）
  setSavedRun(runMode, null);    // 本局结束：只清除该模式的进度（另一模式存档保留）
  // 宠物熟练度结算：局内造成的伤害折算成养成经验
  let petText = '';
  if (pet && petRunExp > 0) {
    const id = pet.type;
    const up = gainPetExp(id, petRunExp);
    const d = petDev(id);
    petText = ` · 宠物熟练度 +${Math.round(petRunExp)}` + (up > 0 ? `（${PET_DEFS[id].name} 升到 Lv.${d.lv}）` : '');
  }
  saveMeta();
  renderGameOverPanel({
    win, manual, wave, kills, level, time: gameTime, coins: Math.round(runCoins), petText, causeKey: lastHurt,
    stats: playerStats(), meId: localPlayer().id,     // 按玩家拆的战绩（V1.37）：单人局一行、双人局分「你 / 队友」
    ringCount: ringCurseCount(),                      // V1.81 七咒之戒：结算行显示本局背负的诅咒与收益倍率
  });
  setState('gameover');     // 数字填好后再切状态，避免闪一下空结算面板
  // 双人（V1.37）：把结果下发给客机 —— 客机不跑模拟，没有这一步它只会停在冻结的战场上。
  // **账号结算只在房主这一侧做**（金币 / 成绩 / 宠物熟练度都是房主那份数据）。
  if (netRole === 'host') {
    const foe = players[1];
    netSend('run:end', {
      won: win, manual, wave: cleared, kills, level, time: gameTime, coins: Math.round(runCoins),
      cause: lastHurt || '',                     // 房主自己的阵亡原因
      peerCause: (foe && foe.lastHurt) || '',    // 客机自己的（扣血按 owner 记在各人账上，见 damageSoldier）
      // 按玩家拆的战绩也一起下发 —— 客机没跑过模拟，这两个数它自己算不出来。
      // （不传「谁是房主」：两边各自用 localPlayer().id 认自己那条，见 renderGameOverPanel。）
      stats: playerStats(),
      ringCount: ringCurseCount(),               // V1.81 七咒之戒：客机结算页也要显示
    });
  }
}

// 结算页的统一渲染（房主侧传实测数据；客机侧用房主下发的数据，`fromNet: true`）
//   阵亡原因：房主侧取最后一次扣到血的来源（`lastHurt`）；若本局重开过 / 读档续玩导致统计为空，就说「力竭而亡」。
//   学到的机制：本局实际触发过的系统（移动 / 拾取 / 升级卡 / 首领奖励…），最多列 6 条 —— 这份统计只有房主侧有。
//   按玩家拆的战绩（`stats` + `meId`）：单人局一行「本局」，双人局分「你 / 队友」；客机那份来自房主下发。
//   联机局的两处差异：金币与成绩由房主那侧结算（客机不重复结算）；出口只留「回到大厅」（「再来一局」要房主在房间里重新开局）。
function renderGameOverPanel(res) {
  const win = !!res.win;
  const manual = !!(res.manual && !win);
  const net = !!netRole;
  document.getElementById('go-eyebrow').textContent = win ? 'MISSION COMPLETE' : (manual ? 'SESSION SETTLED' : 'ADVENTURE PAUSED');
  document.getElementById('go-title').textContent = win ? '通关！' : (manual ? '本局已结算' : '冒险暂告一段落');
  document.getElementById('go-stats').textContent =
    `波次 ${res.wave} · 击杀 ${res.kills} · 等级 ${res.level} · 时长 ${fmtTime(res.time)}${res.petText || ''}`
    + (win ? `（标准模式 ${STANDARD_WAVES} 波全清，无尽模式已开放）` : '');
  // 按玩家拆的战绩：`meId` 各端自己算（房主 players[0] / 客机 players[1]，见 localPlayer），
  //   所以房主下发的载荷里不需要带「谁是房主」。
  const vs = document.getElementById('go-versus');
  if (vs) {
    const list = Array.isArray(res.stats) ? res.stats : [];
    const meId = res.meId === undefined ? 0 : res.meId;
    const me = list.find(s => s.id === meId);
    const others = list.filter(s => s.id !== meId);
    if (me) {
      const row = (label, s) => `<div class="go-vs-row"><b>${label}</b> <span>伤害 ${fmtNum(s.d)} · 击杀 ${s.k}</span></div>`;
      // 单人局没有队友，就别写「你」了 —— 直接说「本局」
      vs.innerHTML = [row(others.length ? '你' : '本局', me)]
        .concat(others.map(o => row(o.name || '队友', o))).join('');
      vs.classList.remove('hidden');
    } else {
      vs.innerHTML = '';
      vs.classList.add('hidden');
    }
  }
  const causeEl = document.getElementById('go-cause');
  if (win) {
    causeEl.textContent = '';
    causeEl.classList.remove('manual');
    causeEl.classList.add('hidden');
  } else if (manual) {
    causeEl.classList.remove('hidden');
    causeEl.classList.add('manual');
    causeEl.textContent = '主动结束对局：本局金币、最佳波次与宠物熟练度已正常结算，本局进度已清空。';
  } else {
    causeEl.classList.remove('hidden');
    causeEl.classList.remove('manual');
    const label = (HURT_CAUSES[res.causeKey] || {}).kill || '力竭而亡';
    // 再把「扣血最多」的那一类附上，避免玩家只看到致死一击、看不到主要压力来源（客机没有这份统计）
    const top = Object.entries(hurtBy).sort((a, b) => b[1] - a[1])[0];
    const extra = (!res.fromNet && top && top[0] !== res.causeKey && HURT_CAUSES[top[0]])
      ? ` · 本局掉血主要来自 ${HURT_CAUSES[top[0]].from}`
      : '';
    causeEl.textContent = `阵亡原因：${label}${extra}`;
  }
  const box = document.getElementById('go-learned');
  const learned = res.fromNet ? [] : runLearned;
  if (!learned.length) {
    box.innerHTML = '';
    box.classList.add('hidden');
  } else {
    box.classList.remove('hidden');
    const list = learned.slice(0, 6).map(t => `<li>${t}</li>`).join('');
    const more = learned.length > 6 ? `<p class="dim">还有 ${learned.length - 6} 条机制在下一局里等你发现</p>` : '';
    box.innerHTML = `<div class="go-learned-title">本局学到的机制</div><ul class="go-learned-list">${list}</ul>${more}`;
  }
  const coinsLine = document.getElementById('go-coins-line');
  if (coinsLine) {
    if (res.fromNet) coinsLine.textContent = '联机局：本局金币与成绩由房主那一侧结算';
    else coinsLine.innerHTML = `本局获得金币：<span id="go-coins">${Math.round(res.coins)}</span>`;
  }
  // V1.81 七咒之戒：结算行（未背诅咒时隐藏）
  const ringLine = document.getElementById('go-ring-line');
  if (ringLine) {
    const rc = res.ringCount !== undefined ? res.ringCount : ringCurseCount();
    const names = rc > 0 ? runRingCurses.map(id => (ringCurseDef(id) || {}).name).filter(Boolean).join(' / ') : '';
    ringLine.textContent = rc > 0
      ? `七咒之戒：背负 ${rc} 条诅咒${names ? `（${names}）` : ''} · 本局金币与经验 +${Math.round(RING_CFG.gainPerCurse * rc * 100)}%`
      : '';
    ringLine.classList.toggle('hidden', rc <= 0);
  }
  const restart = document.getElementById('btn-restart');
  const change = document.getElementById('btn-change');
  if (net) {
    restart.textContent = '回到大厅';
    change.classList.add('hidden');
  } else {
    restart.textContent = '再来一局';
    change.textContent = '返回主菜单';
    change.classList.remove('hidden');
  }
}

// ==================== 主菜单 ====================
function isUnlocked(cat, id) { return meta.unlocked[cat].includes(id); }

// 轻提示（V1.34）：底部浮出、2 秒后自动收起。msg 允许带 HTML（金币用 .t-gold 高亮）
let toastTimer = 0;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.innerHTML = msg;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); toastTimer = 0; }, 2000);
}

// 金币不足的统一提示（解锁 / 洗练 / 孵蛋共用）：说清「差多少 + 需要多少 + 现在多少」
function toastNeedCoins(need) {
  const have = Math.floor(meta.coins);
  const lack = Math.max(0, Math.ceil(need - meta.coins));
  showToast(`金币不足：还差 <span class="t-gold">${lack}🪙</span>（需要 ${need} · 现有 ${have}）`);
}

function equip(cat, key, id) {
  meta.equipped[key] = id;
  saveMeta();
  renderMenu(true);          // 就地刷新：换装后留在候选列表
}

function unlock(cat, key, id, cost) {
  if (meta.coins < cost) { toastNeedCoins(cost); return; }
  meta.coins -= cost;
  meta.unlocked[cat].push(id);
  meta.equipped[key] = id;
  if (gearDef(id)) rollGearAffixes(id);        // 装备：解锁那一刻 roll 一次词条（V1.29）
  saveMeta();
  renderMenu(true);          // 就地刷新：解锁后留在候选列表（可直接接着点铁砧）
}

// 词条明细行（装备台列表只读、铁砧页带锁定按钮）
function gearAffixLines(id, withLock) {
  const g = gearState(id);
  return g.affixes.map((a, i) => {
    const tier = affixTierText(a);
    const on = !!g.lock[i];
    return `<div class="gear-affix${on ? ' on' : ''}">`
      + `<span class="gear-affix-name">${affixText(a)}</span>`
      + (tier ? `<span class="gear-affix-tier">${tier}</span>` : '')
      + (withLock ? `<button class="item-btn gear-lock${on ? ' on' : ''}" data-act="lock" data-id="${id}" data-i="${i}">${on ? '已锁定' : '锁定'}</button>` : '')
      + `</div>`;
  }).join('');
}

// 装备候选行（四个槽位通用）：主属性 + 词条进度 + 解锁 / 装备 / 进铁砧
function renderGearRows(containerId, cat, defs, key) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = '';
  Object.entries(defs).forEach(([id, def]) => {
    if (def.altarOnly) return;   // V1.73：祭坛专属武器不在装备页 / 商店出现
    const row = document.createElement('div');
    row.className = 'item-row';
    const unlocked = isUnlocked(cat, id);
    const equipped = meta.equipped[key] === id;
    let affixLine = '';
    if (def.affixCount > 0) {
      if (!unlocked) {
        affixLine = `<div class="item-desc">词条：解锁后随机 roll（最多 ${GEAR_MAX_AFFIX} 条，靠洗练逐条解锁）</div>`;
      } else {
        const g = gearState(id);
        const n = g.affixes.length;
        const need = n === 1 ? GEAR_UNLOCK2 : GEAR_UNLOCK3;
        const progress = n >= GEAR_MAX_AFFIX
          ? `词条 ${n}/${GEAR_MAX_AFFIX}（已满）· 累计洗练 ${g.rolls} 次`
          : `词条 ${n}/${GEAR_MAX_AFFIX} · 再洗练 ${Math.max(0, need - g.rolls)} 次解锁第 ${n + 1} 条（累计 ${g.rolls}）`;
        affixLine = `<div class="item-desc">${progress}</div><div class="gear-affixes">${gearAffixLines(id, false)}</div>`;
      }
    }
    let btns = '';
    if (equipped) {
      btns = `<button class="item-btn equipped" disabled>已装备</button>`;
    } else if (unlocked) {
      btns = `<button class="item-btn" data-act="equip" data-cat="${cat}" data-key="${key}" data-id="${id}">装备</button>`;
    } else {
      const afford = meta.coins >= def.cost;
      btns = `<button class="item-btn${afford ? '' : ' locked'}" data-act="unlock" data-cat="${cat}" data-key="${key}" data-id="${id}" data-cost="${def.cost}">解锁 ${def.cost}🪙</button>`;
    }
    if (unlocked && def.affixCount > 0) {
      btns += `<button class="item-btn gear-anvil-btn" data-nav="anvil" data-id="${id}">${ANVIL_ICON}铁砧</button>`;
    }
    row.innerHTML = `<div class="item-info"><div class="item-name">${def.name}</div><div class="item-desc">${def.desc}</div>${affixLine}</div><div class="item-btns">${btns}</div>`;
    box.appendChild(row);
  });
}




// 装备页 / 宠物页 / 宠物蛋孵化界面已搬到 js/gear.js 与 js/pet.js（renderBag / 模式选择 / 七咒面板 / renderMenu 仍在这里）

function renderBag() {
  const box = document.getElementById('list-bag');
  box.innerHTML = '';
  const groups = [['weapons', '武器', SHOP.weapons], ['armor', '护甲', SHOP.armor], ['trinket', '饰品', SHOP.trinket]];
  let any = false;
  groups.forEach(([cat, label, defs]) => {
    Object.entries(defs).forEach(([id, def]) => {
      if (!isUnlocked(cat, id) || id === 'none') return;
      any = true;
      const row = document.createElement('div');
      row.className = 'item-row';
      const affix = def.affixCount > 0 ? `<div class="item-desc">词条：${gearAffixText(id) || '—'}</div>` : '';
      row.innerHTML = `<div class="item-info"><div class="item-name">${def.name} <span class="dim">${label}</span></div><div class="item-desc">${def.desc}</div>${affix}</div>`;
      box.appendChild(row);
    });
  });
  if (!any) box.innerHTML = '<p class="dim">背包为空</p>';
}

// 主页的模式选择（V1.32）：标准 / 无尽；无尽要「标准模式通关」之后才可点。
function renderModePick() {
  const box = document.getElementById('mode-pick');
  if (!box) return;
  box.innerHTML = '';
  GAME_MODES.forEach(def => {
    const locked = !modeSelectable(def.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mode-chip' + (meta.mode === def.id ? ' on' : '') + (locked ? ' locked' : '');
    b.dataset.mode = def.id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', meta.mode === def.id ? 'true' : 'false');
    b.innerHTML = `<span class="mode-name">${def.name}</span>`
      + `<span class="mode-tag">${locked ? '标准通关后开放' : (savedRun(def.id) ? def.tag + ' · 有存档' : def.tag)}</span>`;
    b.onclick = () => selectMode(def.id);
    box.appendChild(b);
  });
}

function selectMode(id) {
  if (!modeSelectable(id)) return false;      // 无尽未解锁：置灰的卡点了不生效
  if (meta.mode === id) return true;
  meta.mode = id;
  saveMeta();
  renderModePick();
  const bp = document.getElementById('btn-play');
  if (bp) bp.textContent = savedRun(meta.mode) ? '继续冒险' : `开始游戏 · ${modeDef(meta.mode).name}`;
  return true;
}

// 七咒之戒面板（V1.81）：7 条诅咒逐条开关 + 收益倍率汇总
function renderRingPanel() {
  const box = document.getElementById('ring-list');
  if (!box) return;
  const picked = ringCursesOf(meta);
  const unlocked = ringUnlocked(meta);
  const sum = document.getElementById('ring-summary');
  if (sum) {
    sum.innerHTML = unlocked
      ? `当前背负 <b>${picked.length}</b> / ${RING_CURSES.length} 条 · 本局金币与经验 <b>+${Math.round(RING_CFG.gainPerCurse * picked.length * 100)}%</b>`
      : `未解锁：标准模式通关或最高纪录达到 ${RING_CFG.unlockWave} 波后开放`;
  }
  box.innerHTML = RING_CURSES.map(c => {
    const on = picked.includes(c.id);
    return `<button type="button" class="ring-row${on ? ' on' : ''}" data-ring-curse="${c.id}" aria-pressed="${on ? 'true' : 'false'}"${unlocked ? '' : ' disabled'}>`
      + `<span class="ring-seal">${c.short}</span>`
      + `<span class="ring-info"><span class="ring-name">${c.name}</span><span class="ring-row-desc">${c.desc}</span></span>`
      + `<span class="ring-state">${on ? '已背负' : '未背负'}</span>`
      + `</button>`;
  }).join('');
}
function toggleRingCurse(id) {
  if (!RING_CURSE_IDS.includes(id) || !ringUnlocked(meta)) return;
  const list = ringCursesOf(meta).slice();
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else list.push(id);
  meta.ringCurses = list;
  saveMeta();
  renderRingPanel();
  renderRingEntry();
}
function renderRingEntry() {
  const e = document.getElementById('ring-entry');
  if (!e) return;
  const un = ringUnlocked(meta);
  e.classList.toggle('hidden', !un);
  if (!un) return;
  const n = ringCursesOf(meta).length;
  const tag = document.getElementById('ring-entry-tag');
  if (tag) tag.textContent = n > 0 ? `已背负 ${n} 咒 · 收益 +${Math.round(RING_CFG.gainPerCurse * n * 100)}%` : '未背负诅咒';
}

// keepView = 保留装备页 / 宠物页当前所在的那一层（V1.35 修复）：
//   洗练词条、锁定词条、装备 / 解锁装备都是从「三级视图」的里层发起的，
//   如果这里把 equipLv / petLv 复位到 'stage'，点一次洗练就会被弹回装备台。
function renderMenu(keepView) {
  applyTheme();
  renderThemeOptions();
  document.getElementById('btn-play').textContent = savedRun(meta.mode) ? '继续冒险' : `开始游戏 · ${modeDef(meta.mode).name}`;
  renderModePick();
  document.getElementById('coin-count').textContent = Math.floor(meta.coins);
  document.getElementById('coin-count2').textContent = Math.floor(meta.coins);
  document.getElementById('best-wave').textContent = meta.bestWave;
  renderRingEntry();       // V1.81 七咒之戒入口
  renderRingPanel();
  // 主页：用户名
  document.getElementById('home-user').textContent = playerName();
  renderCharOptions();
  renderDisplaySettings();
  if (!keepView) {
    equipLv = 'stage';
    petLv = 'stage';
  }
  renderEquipPage();
  renderPetDev();
  renderBag();
  document.getElementById('opt-sound').checked = !!meta.settings.sound;
  syncMuteBtn();
  renderDevMode();
}




// 排行榜 / 好友与聊天 / 合作房间 / 联机对战 已搬到 js/social.js 与 js/net.js
// ==================== 通用事件绑定（标签切换 / 局内按钮 / 登录注册入口） ====================
// 标签切换
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    // 装备 / 宠物页的「返回」：先逐层回退（铁砧 → 候选列表 → 装备台），到顶层才回主页
    if (btn.id === 'equip-back' && equipLv !== 'stage') {
      equipLv = EQUIP_BACK_TO[equipLv] || 'stage';
      renderEquipPage();
      return;
    }
    if (btn.id === 'pet-back' && petLv !== 'stage') {
      petLv = PET_BACK_TO[petLv] || 'stage';
      renderPetDev();
      return;
    }
    closeFriends();      // 从好友面板里点「更换头像」等入口时，先把面板收起来
    soundTapCount = 0;   // 离开设置页即打断「连续切换」计数
    document.querySelector('#menu .menu-panel').scrollTop = 0;
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    // 每次进入装备 / 宠物页都回到最外层（装备台 / 宠物台）
    if (btn.dataset.tab === 'equip') { equipLv = 'stage'; renderEquipPage(); }
    else if (btn.dataset.tab === 'pet') { petLv = 'stage'; renderPetDev(); }
    if (btn.dataset.tab === 'board') openBoard();
    else closeBoard();
  });
});

// 装备页 / 宠物页的三级视图跳转（V1.35）：栏位 → 候选列表 → 铁砧
function bindGearNav(boxId, onNav) {
  const box = document.getElementById(boxId);
  if (!box) return;
  box.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]');
    if (!nav || !box.contains(nav)) return;
    onNav(nav);
  });
}

// 七咒之戒：逐条切换诅咒（V1.81）
const ringListEl = document.getElementById('ring-list');
if (ringListEl) ringListEl.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('[data-ring-curse]');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  toggleRingCurse(btn.dataset.ringCurse);
});

bindGearNav('equip-body', nav => {
  const to = nav.dataset.nav;
  if (to === 'slot') {
    equipSelSlot = nav.dataset.slot;
    equipLv = 'list';
  } else if (to === 'anvil') {
    equipSelId = nav.dataset.id;
    equipLv = 'anvil';
  } else {
    return;
  }
  renderEquipPage();
});

bindGearNav('pet-body', nav => {
  const to = nav.dataset.nav;
  if (to === 'list') {
    petLv = 'list';
  } else if (to === 'egg') {
    petLv = 'egg';
  } else if (to === 'anvil') {
    petPreviewSel = nav.dataset.id;
    petLv = 'anvil';
  } else if (to === 'pet') {
    petPreviewSel = nav.dataset.id;      // 仅切换预览 / 养成对象，不写存档
    petLv = 'anvil';
  } else {
    return;
  }
  renderPetDev();
});

// 物品按钮（事件委托）
document.addEventListener('click', e => {
  const btn = e.target.closest('.item-btn');
  if (!btn || btn.disabled) return;
  const cat = btn.dataset.cat, key = btn.dataset.key, id = btn.dataset.id;
  if (btn.dataset.act === 'equip') {
    equip(cat, key, id);
  } else if (btn.dataset.act === 'unlock') {
    unlock(cat, key, id, Number(btn.dataset.cost));
  } else if (btn.dataset.act === 'egg') {
    openEggHud(btn.dataset.egg || 'normal');
  } else if (btn.dataset.act === 'star') {
    starUpPet(btn.dataset.id);
  } else if (btn.dataset.act === 'combine') {
    synthesizePet(btn.dataset.id);
  } else if (btn.dataset.act === 'refine') {
    refineGear(btn.dataset.id);
  } else if (btn.dataset.act === 'lock') {
    toggleGearLock(btn.dataset.id, Number(btn.dataset.i));
  } else if (btn.dataset.act === 'talent') {
    addPetTalent(btn.dataset.id, btn.dataset.branch);
  } else if (btn.dataset.act === 'petskill') {
    choosePetSkill(btn.dataset.id, btn.dataset.skill);
  }
});

document.getElementById('btn-play').onclick = () => {
  if (savedRun(meta.mode)) continueRun(meta.mode);   // 该模式有上把进度：回到当时的暂停 / 设置界面
  else startGame();
};
document.getElementById('btn-restart').onclick = () => {
  if (netRole) { netLeaveMatch(); return; }    // 联机局：回大厅（「再来一局」要房主在房间里重新开局）
  startGame();
};
document.getElementById('btn-pause').onclick = pauseGame;
const guideSkipBtn = document.getElementById('guide-skip');
if (guideSkipBtn) guideSkipBtn.onclick = skipGuide;      // 首局引导：一键跳过整段（V1.35）

// ==================== 移动端防误触（V1.35 第二阶段验收） ====================
// 面板可以拖动滚动，拇指「按下 → 拖着走 → 松手」时 pointerdown / pointerup 常落在同一个按钮上，
// 浏览器会照常派发一次 click —— 于是滑一下就误选了升级卡、误按了返回键。
// 这里做一个全局手势守卫（捕获阶段，早于元素自己的 onclick）：本次手势位移超过 TAP_SLOP 的一律不算点击。
// 只对「点错代价大」的元素生效：升级三选一卡牌、各页返回键、局内暂停 / 目标优先级 / 结算按钮。
const TAP_SLOP = 12;
const TAP_GUARD_SEL = '.card, .nav-back, #btn-pause, #btn-aim, #btn-mute, #btn-restart, #btn-change, #btn-resume, #btn-quit, #btn-end-run, .buff-btn, .boss-buff-btn, #btn-announce-ok';
let tapStartX = 0, tapStartY = 0, tapDown = false, tapMoved = 0;
document.addEventListener('pointerdown', e => { tapDown = true; tapMoved = 0; tapStartX = e.clientX; tapStartY = e.clientY; }, true);
document.addEventListener('pointerup', e => {
  if (tapDown) tapMoved = Math.hypot(e.clientX - tapStartX, e.clientY - tapStartY);
  tapDown = false;
}, true);
document.addEventListener('click', e => {
  if (tapMoved <= TAP_SLOP) return;
  const el = e.target && e.target.closest && e.target.closest(TAP_GUARD_SEL);
  if (!el) return;
  e.stopPropagation();
  e.preventDefault();
}, true);
document.getElementById('btn-aim').onclick = cycleAimMode;      // 自动攻击目标优先级（V1.31）
// V1.54：异变 / Buff 说明弹窗的确认（直接继续，无倒计时）；Buff 图标点击展开效果
document.getElementById('btn-announce-ok').onclick = confirmAnnounce;
const buffBarEl = document.getElementById('buff-bar');
if (buffBarEl) buffBarEl.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('.buff-btn');
  if (btn) { e.preventDefault(); toggleBuffDetail(btn.dataset.buff); }
});
// V1.68：Boss 词条徽章点击展开 / 收起效果（与 Buff 图标同一套交互）
const bossBuffsEl = document.getElementById('boss-buffs');
if (bossBuffsEl) bossBuffsEl.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('.boss-buff-btn');
  if (btn) { e.preventDefault(); toggleBossBuffDetail(btn.dataset.bboss); }
});
// V1.69：局内商人 / 鲜血祭坛面板交互
const merchantItemsEl = document.getElementById('merchant-items');
if (merchantItemsEl) merchantItemsEl.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('[data-mact]');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  onMerchantAction(btn.dataset.mact, Number(btn.dataset.idx), btn.dataset.pact, btn.dataset.w);
});
const btnMerchantLeave = document.getElementById('btn-merchant-leave');
if (btnMerchantLeave) btnMerchantLeave.onclick = closeSiteEvent;
document.getElementById('btn-resume').onclick = resumeGame;
document.getElementById('btn-newgame').onclick = () => {
  if (netRole) { netLeaveMatch(); return; }    // 联机局：回大厅，不在这儿新开一局单人
  // V1.73：已有存档 / 当前对局有进度时，先确认再开新局（避免误点丢进度与奖励）
  const hasSave = !!(savedRun('standard') || savedRun('endless'));
  if (hasSave || (soldiers.length && gameTime > 0)) {
    if (!confirm('确定开启新游戏吗？旧存档与当前对局进度将会丢失，未结算的局内奖励不会保留。')) return;
  }
  startGame();
};
document.getElementById('btn-end-run').onclick = () => {
  if (state !== 'paused' && state !== 'playing') return;
  if (netRole === 'guest') { showToast('联机局由房主结束对局并结算'); return; }
  if (!confirm('确定结束本局并结算奖励吗？本局金币、最佳波次与宠物熟练度会正常结算，本局进度将被清空。')) return;
  gameOver(false, { manual: true });
};
document.getElementById('btn-reroll').onclick = rerollUpgrades;
document.getElementById('skill-slow').onclick = () => useSkill('slow');
document.getElementById('btn-quit').onclick = () => {
  // 联机局不能「存进度后回主菜单」（对局快照只存当前生效玩家那套上下文，双人局本来就不能续玩）：
  // 改成通知队友并回大厅。
  if (netRole) { netLeaveMatch(); return; }
  saveRun();                        // 返回主菜单：保留上把进度
  stopMusic();
  renderMenu();
  showMenu();
};
document.getElementById('btn-change').onclick = () => {
  if (netRole) { netLeaveMatch(); return; }
  stopMusic();
  renderMenu();
  showMenu();
};

// ==================== V1.74 存档导出（普通入口，含当前对局详细信息） ====================
function buildSaveExport() {
  const liveStates = ['playing', 'paused', 'upgrade', 'bossreward', 'merchant'];
  let liveRun = null;
  if (liveStates.includes(state) && typeof soldiers !== 'undefined' && soldiers && soldiers.length) {
    try { liveRun = JSON.parse(JSON.stringify(snapshotRun())); } catch (e) { liveRun = null; }
  }
  const summary = liveRun ? {
    scene: sceneId, sceneName: sceneDef(sceneId).name,
    sceneFadeT: Math.round((sceneFadeT || 0) * 10) / 10, sceneShiftCount,
    wave, level, kills, runCoins: Math.floor(runCoins), gameTime: Math.round(gameTime * 10) / 10,
    squadHp: Math.ceil(squadHp), squadMaxHp: Math.ceil(squadMaxHp),
    weapons: weapons.map(w => w.type),
    summons: summons.map(s => s.type),
    pet: pet ? { type: pet.type, lv: pet.lv, star: pet.star, skillPick: pet.skillPick, skillChosen: pet.skillChosen } : null,
    pickCount: Object.assign({}, pickCount),
    appliedIds: [...appliedIds],
    bosses: bossKills,
    enemies: enemies.length,
    terrains: terrains.map(t => t.type),
    playerDebuffs: {
      burnT: squad.burnT || 0, burnDps: squad.burnDps || 0,
      frostT: squad.frostT || 0, frostStacks: squad.frostStacks || 0,
      freezeT: squad.freezeT || 0, freezeCd: squad.freezeCd || 0,
    },
  } : null;
  return {
    format: 'fury-strike-save-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    username: currentUser || '',
    schemaVersion: META_SCHEMA,
    activeMode: meta.mode,
    state,
    summary,
    meta,
    liveRun,
  };
}
function exportSaveJson() { return JSON.stringify(buildSaveExport(), null, 2); }
function downloadTextFile(filename, text) {
  try {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
    return true;
  } catch (e) { return false; }
}
function exportSaveFile(source) {
  const text = exportSaveJson();
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const user = (currentUser || 'guest').replace(/[^\w\u4e00-\u9fa5-]/g, '_');
  const fname = `fury-save-${user}-${stamp}.json`;
  const ok = downloadTextFile(fname, text);
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) {}
  }
  const kb = (text.length / 1024).toFixed(1);
  const msg = ok ? `已导出存档 ${fname}（${kb} KB）` : `导出失败：浏览器不支持下载（${kb} KB）`;
  const status = document.getElementById('save-export-status');
  if (status) status.textContent = msg;
  if (typeof showToast === 'function') showToast(msg);
  return { ok, filename: fname, text };
}
const btnExportSaveEl = document.getElementById('btn-export-save');
if (btnExportSaveEl) btnExportSaveEl.onclick = () => exportSaveFile('settings');
const btnExportPauseEl = document.getElementById('btn-export-pause');
if (btnExportPauseEl) btnExportPauseEl.onclick = () => exportSaveFile('pause');

document.getElementById('dev-export').onclick = () => {
  const box = document.getElementById('dev-json');
  box.value = JSON.stringify(meta, null, 2);
  devStatus(`已导出存档（${(new Blob([box.value]).size / 1024).toFixed(1)} KB），可复制备份`);
};

document.getElementById('dev-import').onclick = () => {
  const raw = document.getElementById('dev-json').value.trim();
  if (!raw) { devStatus('请先把存档 JSON 粘贴到上面的输入框'); return; }
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) { devStatus('JSON 解析失败：' + e.message); return; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { devStatus('存档必须是一个 JSON 对象'); return; }
  const imported = migrateMeta(parsed);        // V1.32：导入也要过校验 + 迁移，坏档直接拒绝
  if (!imported) { devStatus('存档校验未通过（结构不合法），已拒绝导入'); return; }
  meta = imported;
  meta.devMode = true;      // 导入的存档若不带该字段，保持开发者模式可用
  saveMeta();
  renderMenu();
  devPanelShown = false;
  renderDevMode();
  devStatus('存档已导入并保存');
};

// V1.32：用「上一次保存前的存档」覆盖当前档（坏档救援入口）
document.getElementById('dev-restore-backup').onclick = () => {
  const backup = readMetaBackup(currentUser);
  if (!backup) { devStatus('没有可用的备份（每次保存都会刷新这份备份，至少先正常保存一次）'); return; }
  if (!confirm('用「上一次保存前的存档」覆盖当前存档？')) return;
  const backupText = (() => { try { return localStorage.getItem(metaBackupKey()); } catch (e) { return null; } })();
  const restored = migrateMeta(backup);
  if (!restored) { devStatus('备份也无法通过校验，未做改动'); return; }
  meta = restored;
  meta.devMode = true;
  saveMeta();
  // 备份本身不能被这次保存覆盖掉，否则就再也回不去了
  try { if (backupText) localStorage.setItem(metaBackupKey(), backupText); } catch (e) {}
  renderMenu();
  devPanelShown = false;
  renderDevMode();
  devStatus('已恢复到上一次保存前的存档');
};

document.getElementById('btn-reset').onclick = () => {
  if (confirm('确定重置当前账号进度？')) {
    meta = defaultMeta();
    saveMeta();
    applyOrientation();
    renderMenu();
  }
};
document.getElementById('btn-login').onclick = () => {
  loginError('');
  login(document.getElementById('login-user').value, document.getElementById('login-pass').value);
};
document.getElementById('btn-register').onclick = async () => {
  if (!registerMode) { setLoginMode(true); return; }
  const u = document.getElementById('login-user').value.trim();
  const p = document.getElementById('login-pass').value;
  const p2 = document.getElementById('login-pass2').value;
  if (!u || !p) { loginError('请输入用户名和密码'); return; }
  if (p !== p2) { loginError('两次输入的密码不一致'); return; }
  // 本地列表可能落后于服务端（好友刚注册过同名），最终以 register() 里的服务端判重为准
  if (users.some(x => x.username === u)) { loginError('用户名已存在'); return; }
  if (await register(u, p)) setLoginMode(false);
};
document.getElementById('btn-back').onclick = () => setLoginMode(false);
document.getElementById('btn-logout').onclick = logout;


// 开发者模式与局内调试面板已搬到 js/dev.js（devInitHud 仍在这里调用，保证所有文件加载完毕后再绑定事件）
devInitHud();

// 启动：先确定账号数据来源并恢复登录态，再决定进主菜单还是登录页
loadUsers().then(() => {
  const savedUser = localStorage.getItem('fury_current_user');
  if (!savedUser) { showLogin(); return; }

  // 在线通道：凭令牌取回自己的存档（令牌失效则要求重新登录）
  if (usesHttpStore()) {
    const t = token();
    if (!t) { localStorage.removeItem('fury_current_user'); showLogin(); return; }
    return fetch(`/api/users?username=${encodeURIComponent(savedUser)}`, {
      headers: { Authorization: `Bearer ${t}` },
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d && d.user) enterGame(d.user.username, d.user.meta);
        else { setToken(''); localStorage.removeItem('fury_current_user'); showLogin(); }
      })
      .catch(() => showLogin());
  }

  const u = users.find(x => x.username === savedUser);
  if (u) enterGame(u.username, u.meta);
  else showLogin();
});
loadArtTextures();
requestAnimationFrame(loop);
requestAnimationFrame(charPreviewLoop);










