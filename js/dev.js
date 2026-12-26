// ==================== 开发者模式 · 局内调试面板（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：开发者模式入口（设置页连按音效 → SHA-256 密码解锁）/ 局外调试表单 / 局内调试面板
//      （调波次、刷怪、任选卡、游戏速度与单步、实时读数浮层）/ 全部调试开关状态与实时 DPS。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js（普通 <script>，共享全局作用域）。
// 维护：新调试开关加在下面「调试开关」状态区并在 devResetTransient() 复位；新面板按钮在 devInitHud() 里绑定。
// 注意：本文件加载时 DOM 已就绪，可直接写事件绑定；但初始化调用（devInitHud() 等）仍留在 js/game.js 末尾。

// ---- 开发者模式入口状态 ----
let soundTapCount = 0;        // 开发者模式入口：音效开关的连续切换计数
let devPanelShown = false;    // 开发者面板是否已填充（避免覆盖正在输入的值）
const SOUND_TAP_UNLOCK = 10;  // 连续切换多少次弹出密码验证
// 进入开发者模式的密码只存 SHA-256，仓库与文档都不写明文；改密码时用新的 sha256 替换这个值即可。
const DEV_PASSWORD_HASH = '8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918';

// 调试开关（局内调试面板，V1.26）
// devForcePool 为 true 时升级池放行全部「前置 / 上限 / 二选一」门控；它只被卡牌页临时打开（用于列出全部卡牌），
// 其余开关默认都是「不改变正常玩法」的状态，且每局重开时由 devResetTransient() 复位。
let devForcePool = false;      // 卡池忽略前置
let devSpeed = 1;              // 游戏速度倍率（乘在主循环的 dt 上）
let devFreezeWave = false;     // 冻结波次计时
let devInvuln = false;         // 玩家无敌
let devOneShot = false;        // 一击必杀
let devHudOpen = false;        // 调试面板是否展开
let devInfoOn = false;         // 是否显示信息浮层
let devCardCat = 'all';        // 卡牌页当前分类
let devNoSpawn = false;        // 停止刷怪（V1.31：连波次计时一起停）
let devGod = { mob: false, elite: false, boss: false };   // 怪物无敌（V1.31：分小怪 / 精英 / BOSS，伤害数字照常弹）
let devAllowPauseUpgrade = false;   // 允许在暂停状态下打开升级面板（V1.31）
let devUpgradeFromPause = false;    // 本次升级面板是从「暂停」里打开的
let devSelectedCardId = '';         // 卡牌页当前选中的卡（V1.31：点一下选中，再点一下取消）

// 怪物无敌判定：按类型分档（树怪归到精英档）
function devGodBlocks(e) {
  if (e.type === 'boss') return devGod.boss;
  if (e.type === 'elite' || e.type === 'treant') return devGod.elite;
  return devGod.mob;
}

// ---- 实时 DPS（V1.31 调试）：统计玩家最近 5 秒打出的伤害 ----
const DPS_WINDOW = 5;
let dpsHits = [];        // { t, dmg }
let dpsValue = 0;        // 实时 DPS
let dpsPeak = 0;         // 本局峰值
function addDps(dmg) {
  if (dmg > 0) dpsHits.push({ t: gameTime, dmg });
}
function updateDps() {
  const cut = gameTime - DPS_WINDOW;
  while (dpsHits.length && dpsHits[0].t < cut) dpsHits.shift();
  let sum = 0;
  for (const h of dpsHits) sum += h.dmg;
  dpsValue = sum / DPS_WINDOW;
  if (dpsValue > dpsPeak) dpsPeak = dpsValue;
}

// ==================== 开发者模式 ====================
// 入口：设置页「音效」连续切换 SOUND_TAP_UNLOCK 次 → 弹出密码验证 → 通过后解锁。
// 解锁状态写进账号（meta.devMode），换设备也保留；改动即时保存，仅对当前账号生效。
function devModeOn() { return !!meta.devMode; }

function devStatus(msg) {
  const el = document.getElementById('dev-status');
  if (el) el.textContent = msg;
}

function devGateStatus(msg) {
  const el = document.getElementById('dev-gate-status');
  if (el) el.textContent = msg;
}

function clampInt(v, min, max) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

async function sha256Hex(text) {
  const bits = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function setDevGate(show) {
  const gate = document.getElementById('dev-gate');
  if (!gate) return;
  gate.classList.toggle('hidden', !show);
  devGateStatus('');
  if (show) {
    document.getElementById('dev-pass').value = '';
    document.getElementById('dev-pass').focus();
  }
}

function fillPetDevFields() {
  const id = document.getElementById('dev-pet').value || Object.keys(PET_DEFS)[0];
  const d = petDev(id);
  document.getElementById('dev-pet-lv').value = d.lv;
  document.getElementById('dev-pet-star').value = d.star;
  document.getElementById('dev-pet-shards').value = d.energy;
}

function devInfo() {
  const el = document.getElementById('dev-info');
  if (!el) return;
  const size = new Blob([JSON.stringify(meta)]).size;
  const channel = usesHttpStore() ? '在线接口' : (window.furyStore ? 'Electron 本地文件' : '浏览器本地存储');
  // V1.32：把「存档结构版本 / 是否有备份 / 是否有坏档」摆在明面上，方便自查
  let backup = false, broken = false;
  try {
    backup = !!localStorage.getItem(metaBackupKey());
    broken = !!localStorage.getItem(metaBrokenKey());
  } catch (e) {}
  el.textContent = `${playerName()} · ${channel} · 存档 ${(size / 1024).toFixed(1)} KB`
    + ` · 结构 v${schemaVersionOf(meta)}`
    + (savedRun('standard') ? ' · 标准有未结束对局' : '')
    + (savedRun('endless') ? ' · 无尽有未结束对局' : '')
    + (backup ? ' · 有备份' : '')
    + (broken ? ' · 有坏档备查' : '');
}

function renderDevMode() {
  const box = document.getElementById('dev-mode');
  if (!box) return;
  if (!devModeOn()) {
    box.classList.add('hidden');
    setDevGate(false);
    devPanelShown = false;
    return;
  }
  box.classList.remove('hidden');
  setDevGate(false);
  if (devPanelShown) return;   // 已填充过就不覆盖，避免打断正在输入的值
  devPanelShown = true;
  document.getElementById('dev-coins').value = meta.coins;
  document.getElementById('dev-bestwave').value = meta.bestWave;
  document.getElementById('dev-pet').innerHTML =
    Object.keys(PET_DEFS).map(id => `<option value="${id}">${PET_DEFS[id].name}</option>`).join('');
  fillPetDevFields();
  devInfo();
}

document.getElementById('opt-sound').addEventListener('change', e => {
  meta.settings.sound = e.target.checked;
  saveMeta();
  syncMuteBtn();
  if (devModeOn()) return;
  soundTapCount++;
  if (soundTapCount >= SOUND_TAP_UNLOCK) {
    soundTapCount = 0;
    setDevGate(true);   // 不直接解锁：先要密码
  }
});

async function tryEnterDevMode() {
  const pass = document.getElementById('dev-pass').value;
  if (!pass) { devGateStatus('请输入密码'); return; }
  if (await sha256Hex(pass) !== DEV_PASSWORD_HASH) {
    document.getElementById('dev-pass').value = '';
    devGateStatus('密码不正确');
    return;
  }
  meta.devMode = true;
  saveMeta();
  renderDevMode();
  devStatus('已进入开发者模式');
}
document.getElementById('dev-enter').onclick = tryEnterDevMode;
document.getElementById('dev-cancel').onclick = () => { setDevGate(false); soundTapCount = 0; };
document.getElementById('dev-pass').addEventListener('keydown', e => {
  if (e.key === 'Enter') tryEnterDevMode();
});

document.getElementById('dev-exit').onclick = () => {
  meta.devMode = false;
  saveMeta();
  renderDevMode();          // 隐藏面板
  soundTapCount = 0;
};

document.getElementById('dev-pet').onchange = fillPetDevFields;

document.getElementById('dev-apply-basic').onclick = () => {
  const coins = clampInt(document.getElementById('dev-coins').value, 0, 9999999);
  const wave = clampInt(document.getElementById('dev-bestwave').value, 0, 9999);
  meta.coins = coins;
  meta.bestWave = wave;
  saveMeta();
  submitScore(meta.bestWave, meta.bestWave * 2 + 60);    // 开发者模式改动同样计入排行榜（声明足够的对局时长以通过合理性校验）
  renderMenu();
  devStatus(`已应用：金币 ${coins} · 最佳波次 ${wave}`);
};

document.getElementById('dev-unlock-all').onclick = () => {
  Object.keys(SHOP).forEach(cat => { meta.unlocked[cat] = Object.keys(SHOP[cat]); });
  meta.unlocked.pets = ['none'].concat(Object.keys(PET_DEFS));   // 宠物走孵蛋，不在商店里
  GEAR_SLOTS.forEach(slot => meta.unlocked[GEAR_CAT[slot]].forEach(id => { if (id !== 'none') ensureGearAffixes(id); }));
  saveMeta();
  renderMenu();
  devStatus('已解锁全部武器 / 护甲 / 饰品 / 物品 / 宠物（含随机词条）');
};

document.getElementById('dev-apply-pet').onclick = () => {
  const id = document.getElementById('dev-pet').value;
  const d = petDev(id);
  d.lv = clampInt(document.getElementById('dev-pet-lv').value, 1, PET_DEV_CFG.lvMax);
  d.star = clampInt(document.getElementById('dev-pet-star').value, 1, PET_DEV_CFG.starMax);
  d.energy = clampInt(document.getElementById('dev-pet-shards').value, 0, 999);
  d.exp = 0;
  saveMeta();
  renderMenu();
  devStatus(`${PET_DEFS[id].name}：Lv.${d.lv} · ★${d.star} · ${PET_ENERGY[id]} ${d.energy}`);
};

document.getElementById('dev-max-pet').onclick = () => {
  Object.keys(PET_DEFS).forEach(id => {
    const d = petDev(id);
    d.lv = PET_DEV_CFG.lvMax;
    d.star = PET_DEV_CFG.starMax;
    d.energy = 0;
    d.exp = 0;
    // 天赋点均摊到整棵技能树：保证三个技能都解锁，方便直接测技能
    d.talents = {};
    let left = petTalentTotal(d);
    const tree = PET_TREES[id] || [];
    for (let guard = 0; left > 0 && guard < 60; guard++) {
      let placed = false;
      for (const n of tree) {
        if (left <= 0) break;
        if ((d.talents[n.id] || 0) >= n.max) continue;
        d.talents[n.id] = (d.talents[n.id] || 0) + 1;
        left--;
        placed = true;
      }
      if (!placed) break;
    }
  });
  meta.unlocked.pets = ['none'].concat(Object.keys(PET_DEFS));   // 顺带把 4 只都解锁
  saveMeta();
  renderMenu();
  devStatus(`所有宠物已拉满并解锁（Lv.${PET_DEV_CFG.lvMax} · ★${PET_DEV_CFG.starMax} · 技能全解锁）`);
};

document.getElementById('dev-clear-run').onclick = () => {
  meta.runs = { standard: null, endless: null };
  saveMeta();
  renderMenu();
  devInfo();
  devStatus('已清空未结束对局（标准 / 无尽），主按钮回到「开始游戏」');
};

// ==================== 局内调试面板（V1.26） ====================
// 把以前只能开控制台手敲的测试动作做成按钮：调波次、刷 Boss / 精英 / 小怪（可站桩、可停手）、
// 任选升级卡（V1.77 起默认只看当前可选 / 遵守前置，可取消勾选切到全量列表）、玩家侧开关、游戏速度与单步、以及一个实时读数浮层。
// 只在开发者模式（meta.devMode）下可见；所有开关默认都不改变正常玩法，且每局重开时由 devResetTransient() 复位。
const DEV_SPEEDS = [0.25, 0.5, 1, 2, 4];
const DEV_CARD_CATS = [
  ['all', '全部'], ['basic', '生存功能'], ['weapon', '武器'], ['element', '元素'],
  ['summon', '召唤'], ['pet', '宠物'], ['evo', '进化'], ['boss', '首领奖励'],
];
const DEV_SPAWN_LABELS = {
  grunt: '普通怪', fast: '快速怪', ranged: '远程怪', elite: '精英', mimic: '宝箱怪', bomber: '自爆怪',
  hunter: '猎人', healer: '治疗兵', shielder: '护盾兵', summoner: '召唤兵', treant: '树怪',
  ember_wisp: '余烬鬼火', ember_spitter: '炽焰投手', frost_wolf: '霜牙狼', ice_archer: '冰晶射手',
  // V1.79 天气元素
  thunder_elem: '雷元素', thunder_elem_elite: '雷元素·精英',
  fog_wisp: '雾灵', fog_elder: '雾影长老',
  acid_grub: '酸蚀幼体', acid_behemoth: '酸蚀巨怪',
  blood_thrall: '血仆', blood_guard: '血卫',
  ember_sprite: '余烬火灵', ember_lord: '余烬领主',
  frost_wraith: '霜灵', frost_elder: '霜灵长老',
  barrel: '木桶', crate: '箱子', pillar: '石柱', tree: '树木',
};
let devFps = 60, devReadTick = 0;

function devQ(id) { return document.getElementById(id); }
function devHudStatus(msg) { const el = devQ('dev-hud-status'); if (el) el.textContent = msg; }

// 新对局：把会影响对局本身的开关复位（面板偏好，如当前分类 / 搜索词，保留）
function devResetTransient() {
  devSpeed = 1;
  devFreezeWave = false;
  devInvuln = false;
  devOneShot = false;
  devNoSpawn = false;
  devGod = { mob: false, elite: false, boss: false };
  devAllowPauseUpgrade = false;
  devUpgradeFromPause = false;
  devSelectedCardId = '';
  dpsHits = [];
  dpsValue = 0;
  dpsPeak = 0;
  ['dev-freeze-wave', 'dev-invuln', 'dev-oneshot', 'dev-no-spawn',
    'dev-god-mob', 'dev-god-elite', 'dev-god-boss', 'dev-pause-upgrade']
    .forEach(id => { const el = devQ(id); if (el) el.checked = false; });
  renderDevSpeedChips();
}

function devAvailable() { return devModeOn(); }

function setDevHud(open) {
  devHudOpen = !!open && devAvailable();
  const el = devQ('dev-hud');
  if (el) el.classList.toggle('hidden', !devHudOpen);
  // V1.35：横屏下面板贴右侧，会盖住右上角的「切换攻击目标」按钮 —— 面板展开时让按钮躲到左上
  const stage = document.getElementById('stage');
  if (stage) stage.classList.toggle('dev-open', devHudOpen);
  if (devHudOpen) {
    devSyncControls();
    devRenderCatChips();
    devRenderCards();
    devRefreshReadout();
    devHudStatus('');
  }
}

function toggleDevHud() {
  if (!devAvailable()) return;
  setDevHud(!devHudOpen);
}

// 每帧调用（loop 里）：入口按钮显隐 + 读数刷新 + 信息浮层
function devTickHud(rawDt) {
  if (rawDt > 0) devFps = devFps * 0.9 + (1 / rawDt) * 0.1;
  const usable = devAvailable() && (state === 'playing' || state === 'paused');
  const tgl = devQ('dev-toggle');
  if (tgl && tgl.classList.contains('hidden') !== !usable) tgl.classList.toggle('hidden', !usable);
  if (devHudOpen && !usable) setDevHud(false);           // 回到菜单 / 结算时自动收起
  if (devInfoOn && !usable) { devInfoOn = false; const el = devQ('dev-info-toggle'); if (el) el.checked = false; }
  const info = devQ('dev-info-hud');
  if (info) {
    if (info.classList.contains('hidden') !== !(devInfoOn && usable)) info.classList.toggle('hidden', !(devInfoOn && usable));
    info.classList.toggle('pushed', devHudOpen);      // 面板展开时把浮层挪到左下，避免被面板盖住
  }
  devReadTick -= rawDt;
  if (devReadTick > 0) return;
  devReadTick = 0.2;
  if (devHudOpen) devRefreshReadout();
  if (devInfoOn && usable) renderDevInfo();
}

function devRefreshReadout() {
  const waveEl = devQ('dev-wave-now');
  if (!waveEl) return;
  waveEl.textContent = wave;
  devQ('dev-wave-t').textContent = `${waveT.toFixed(1)}s / ${WAVE_TIME}s` + (devFreezeWave ? ' · 已冻结' : '');
  devQ('dev-self-hp').textContent = `${Math.ceil(squadHp)}/${Math.ceil(squadMaxHp)}`;
  devQ('dev-self-sum').textContent = `LV${level} · 敌 ${enemies.length} · 弹 ${bullets.length}/${enemyBullets.length}`;
  const dpsEl = devQ('dev-self-dps');
  if (dpsEl) dpsEl.textContent = `${Math.round(dpsValue)}/s`;
  const peakEl = devQ('dev-self-dps-peak');
  if (peakEl) peakEl.textContent = `峰值 ${Math.round(dpsPeak)}/s`;
}

function renderDevInfo() {
  const el = devQ('dev-info-hud');
  if (!el) return;
  const boss = enemies.find(e => e.type === 'boss');
  const bossText = boss
    ? `${(BOSS_KINDS[boss.kind] || {}).name || boss.kind} ${Math.max(0, Math.round(boss.hp))}/${Math.round(boss.maxHp)}${boss.phase2 ? ' P2' : ''}`
    : '无';
  const lines = [
    `fps ${devFps.toFixed(0)} · 速度 x${devSpeed}`,
    `波 ${wave} (${waveT.toFixed(1)}/${WAVE_TIME}s) · 时长 ${fmtTime(gameTime)}`,
    `敌 ${enemies.length} · 弹 ${bullets.length}/${enemyBullets.length} · 召唤 ${summons.length} · 掉落 ${drops.length}`,
    `血 ${Math.ceil(squadHp)}/${Math.ceil(squadMaxHp)} · LV${level} · Boss ${bossText}`,
    `DPS ${Math.round(dpsValue)}/s（峰值 ${Math.round(dpsPeak)}/s）`,
  ];
  if (devInvuln) lines.push('无敌 ON');
  if (devOneShot) lines.push('秒杀 ON');
  if (devFreezeWave) lines.push('波次计时已冻结');
  if (devNoSpawn) lines.push('停止刷怪 ON');
  const god = [];
  if (devGod.mob) god.push('小怪');
  if (devGod.elite) god.push('精英');
  if (devGod.boss) god.push('BOSS');
  if (god.length) lines.push(`怪物无敌：${god.join(' / ')}`);
  el.textContent = lines.join('\n');
}

// ---- 波次 ----
function devJumpWave(n) {
  wave = Math.max(1, Math.min(9999, Math.floor(n) || 1));
  waveT = 0;
  devHudStatus(`已跳到第 ${wave} 波（难度倍率不变，敌人血量按波次曲线重算）`);
  devRefreshReadout();
}

function devEndWave() {
  wave++;
  waveT = 0;
  if (wave % 10 === 0) spawnEnemy('boss');
  if (wave % 5 === 0) spawnEliteGroup(eliteGroupSize());
  devHudStatus(`已进入第 ${wave} 波`);
  devRefreshReadout();
}

function devClearEnemies() {
  const n = enemies.length;
  enemies = [];
  enemyBullets = [];
  bossArena = null;                    // 首领被清掉，竞技场一并解除
  devHudStatus(n ? `已清空场上 ${n} 个敌人` : '场上本来就没有敌人');
  devRefreshReadout();
}

// ---- 刷怪 ----
function devSpawnPoint(mode, i, n) {
  const cnt = Math.max(1, n);
  const a = (Math.PI * 2 / cnt) * i + rngWorld() * 0.35;
  if (mode === 'random') return { x: 60 + rngWorld() * (WORLD.w - 120), y: 60 + rngWorld() * (WORLD.h - 120) };
  if (mode === 'center') {
    const rr = 60 + rngWorld() * 90;
    return { x: camera.x + viewW() / 2 + Math.cos(a) * rr, y: camera.y + viewH() / 2 + Math.sin(a) * rr };
  }
  if (mode === 'edge') {                // 屏幕外一圈，像正常刷怪那样走进来
    const side = rngWorld();
    if (side < 0.5) return { x: camera.x + rngWorld() * viewW(), y: camera.y - 60 };
    if (side < 0.75) return { x: camera.x - 60, y: camera.y + rngWorld() * viewH() };
    if (side < 0.9) return { x: camera.x + viewW() + 60, y: camera.y + rngWorld() * viewH() };
    return { x: camera.x + rngWorld() * viewW(), y: camera.y + viewH() + 60 };
  }
  const rr = 130 + rngWorld() * 90;   // near：玩家周围一圈，保证在视野里
  return { x: squad.x + Math.cos(a) * rr, y: squad.y + Math.sin(a) * rr };
}

function devSpawnObstacle(type, p) {
  const def = OBSTACLE_DEFS[type];
  if (!def) return;
  if (type === 'tree') {
    obstacles.push({ x: p.x, y: p.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
  } else {
    obstacles.push({ x: p.x, y: p.y, r: def.r, type, hp: def.hp, maxHp: def.hp, dead: false, hitT: 0 });
  }
}

function devDoSpawn() {
  const sel = devQ('dev-spawn-type').value;
  const n = Math.max(1, Math.min(40, parseInt(devQ('dev-spawn-n').value, 10) || 1));
  const pos = devQ('dev-spawn-pos').value;
  const flags = { devStatic: devQ('dev-spawn-static').checked, devPeaceful: devQ('dev-spawn-peace').checked };

  if (sel.startsWith('ob:')) {          // 建筑：木桶 / 箱子 / 石柱 / 树木
    const type = sel.slice(3);
    for (let i = 0; i < n; i++) devSpawnObstacle(type, devSpawnPoint(pos, i, n));
    devHudStatus(`已刷出 ${n} 个建筑（${(OBSTACLE_DEFS[type] || {}).name || type}）`);
    return;
  }

  let type = sel, bossKind = null, affixes, eliteKind;
  if (sel.startsWith('boss:')) { type = 'boss'; bossKind = sel.slice(5); }
  if (sel === 'elite:0') { type = 'elite'; affixes = []; }      // 无词缀精英
  if (sel === 'elite:net') { type = 'elite'; eliteKind = 'net'; }
  if (sel === 'elite:buffer') { type = 'elite'; eliteKind = 'buffer'; }
  if (sel === 'elite:ember') { type = 'elite'; eliteKind = 'ember'; }   // V1.84 场景专属精英
  if (sel === 'elite:frost') { type = 'elite'; eliteKind = 'frost'; }

  for (let i = 0; i < n; i++) {
    const p = devSpawnPoint(pos, i, n);
    spawnEnemy(type, p.x, p.y, Object.assign({ bossKind, eliteKind }, flags, affixes ? { affixes } : {}));
  }
  const eliteName = eliteKind === 'net' ? ELITE_NET.name : (eliteKind === 'buffer' ? ELITE_BUFFER.name
    : (eliteKind && SCENE_ELITES[eliteKind] ? SCENE_ELITES[eliteKind].name : ''));
  const label = bossKind ? `BOSS · ${(BOSS_KINDS[bossKind] || {}).name || bossKind}` : (eliteName || DEV_SPAWN_LABELS[type] || type);
  devHudStatus(`已刷出 ${n} × ${label}${flags.devStatic ? '（站桩）' : ''}${flags.devPeaceful ? '（停手）' : ''}`);
  devRefreshReadout();
}

// 把「站桩 / 停手」一键套到场上所有敌人（有一个没开就全开）
function devMarkAll(field) {
  if (!enemies.length) { devHudStatus('场上没有敌人'); return; }
  const on = !enemies.every(e => e[field]);
  enemies.forEach(e => {
    e[field] = on;
    if (field === 'devStatic') { e.kbx = 0; e.kby = 0; }
  });
  devHudStatus(`${on ? '已开启' : '已关闭'}「${field === 'devStatic' ? '站桩' : '停手'}」· 共 ${enemies.length} 只`);
}

// ---- 卡牌任选 ----
// 收集卡牌：临时放行全部前置（devForcePool）看一遍升级池，再补上首领奖励；
// 严格模式则直接读当前真实可选的池子。
function devCardCatalog() {
  if (devQ('dev-card-strict').checked) {
    return buildUpgradePool().map(u => Object.assign({}, u, { boss: false }));
  }
  const savedIds = appliedIds, savedPicks = pickCount;
  appliedIds = new Set();
  pickCount = {};
  let pool = [];
  try {
    devForcePool = true;
    pool = buildUpgradePool();
  } finally {
    devForcePool = false;
    appliedIds = savedIds;
    pickCount = savedPicks;
  }
  const cards = pool.map(u => Object.assign({}, u, { boss: false }));
  BOSS_BUFFS.forEach(b => cards.push(Object.assign({}, b, { route: null, evo: false, boss: true })));
  return cards;
}

function devCardCategory(c) {
  if (c.boss) return 'boss';
  if (c.evo) return 'evo';
  if (c.route === 'scythe' || c.route === 'sword') return 'summon';
  if (c.route === 'lightning' || /^(enchant|burn|frost|elemental|blast|winter)/.test(c.id)) return 'element';
  if (['rifle', 'shotgun', 'laser', 'sniper'].includes(c.route)) return 'weapon';
  if (/^pet-/.test(c.id)) return 'pet';
  return 'basic';
}

function devRenderCatChips() {
  const box = devQ('dev-card-cats');
  if (!box) return;
  box.innerHTML = '';
  DEV_CARD_CATS.forEach(([val, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (devCardCat === val) b.classList.add('active');
    b.onclick = () => { devCardCat = val; devRenderCatChips(); devRenderCards(); };
    box.appendChild(b);
  });
}

function devRenderCards() {
  const box = devQ('dev-card-list');
  if (!box) return;
  const all = devCardCatalog();
  const q = (devQ('dev-card-search').value || '').trim().toLowerCase();
  const list = all.filter(c => (devCardCat === 'all' || devCardCategory(c) === devCardCat)
    && (!q || (c.name + ' ' + c.id + ' ' + (c.desc || '')).toLowerCase().includes(q)));
  // 选中项被过滤掉 / 已经不在了就自动取消选中
  if (devSelectedCardId && !list.some(c => c.id === devSelectedCardId)) devSelectedCardId = '';
  box.innerHTML = '';
  list.forEach(c => {
    const b = document.createElement('button');
    b.type = 'button';
    const picked = c.id === devSelectedCardId;
    b.className = 'dev-card' + (c.evo ? ' evo' : '') + (c.boss ? ' boss' : '') + (picked ? ' picked' : '');
    b.innerHTML = '<span class="dev-card-name">' + c.name + '</span>'
      + '<span class="dev-card-desc">' + (c.desc || '') + '</span>'
      + (picked ? '<span class="dev-card-got">选中</span>' : (appliedIds.has(c.id) ? '<span class="dev-card-got">已选</span>' : ''));
    // V1.31：改「点一下就应用」为「点一下选中、再点一下取消」，避免误点直接改构筑
    b.onclick = () => {
      devSelectedCardId = picked ? '' : c.id;
      devRenderCards();
    };
    box.appendChild(b);
  });
  devQ('dev-card-count').textContent = `显示 ${list.length} / 共 ${all.length} 张`
    + (devQ('dev-card-strict').checked ? '（严格：只列当前可选）' : '（已忽略前置）')
    + (devSelectedCardId ? ` · 已选中「${(list.find(c => c.id === devSelectedCardId) || {}).name || devSelectedCardId}」` : '');
  devSyncCardButtons();
}

function devSyncCardButtons() {
  const apply = devQ('dev-card-apply');
  const clear = devQ('dev-card-clear');
  if (apply) apply.disabled = !devSelectedCardId;
  if (clear) clear.disabled = !devSelectedCardId;
}

// 应用当前选中的卡（卡牌页的「应用选中」按钮）
function devApplySelectedCard() {
  if (!devSelectedCardId) { devHudStatus('先点一张卡把它选中'); return; }
  const card = devCardCatalog().find(c => c.id === devSelectedCardId);
  devSelectedCardId = '';
  if (!card) { devRenderCards(); devHudStatus('这张卡当前不在列表里'); return; }
  devRenderCards();     // 先把选中态清掉再应用，避免应用过程中的重绘把状态带错
  devApplyCard(card);
}

function devApplyCard(card) {
  // 进化卡在卡池里没带 route，回表里取；缺「容器」的先补上，否则武器 / 召唤物的卡取不到对象会报错
  const route = card.route || ((EVOLUTIONS.find(ev => ev.id === card.id) || {}).route);
  if (route) {
    if (WEAPON_DEFS[route] && !getWeapon(route)) addWeapon(route);
    if (POWER_DEFS[route] && !getSummon(route)) addSummon(route);
  }
  try {
    card.apply();
  } catch (err) {
    devHudStatus(`「${card.name}」暂时加不上：${err.message}`);
    return;
  }
  appliedIds.add(card.id);
  if (route) routePicks[route] = (routePicks[route] || 0) + 1;
  devHudStatus(`已获得「${card.name}」`);
  devRenderCards();
  devRefreshReadout();
}

// ---- 玩家 / 时间 ----
function renderDevSpeedChips() {
  const box = devQ('dev-speed');
  if (!box) return;
  box.innerHTML = '';
  DEV_SPEEDS.forEach(v => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'x' + v;
    if (devSpeed === v) b.classList.add('active');
    b.onclick = () => { devSpeed = v; renderDevSpeedChips(); devHudStatus(`游戏速度 x${v}`); };
    box.appendChild(b);
  });
}

function devStepFrame() {
  if (state !== 'paused') { devHudStatus('先暂停（暂停 / 继续），再单步'); return; }
  setState('playing');
  resumeT = 0;                                   // 单步要真的推进一帧，不能被「继续倒计时」挡住
  update(1 / 60);
  if (state === 'playing') setState('paused');   // update 可能把状态改掉（升级 / 结算），那就保持它
  devRefreshReadout();
  devHudStatus('已推进 1 帧（1/60s）');
}

function devSyncControls() {
  const set = (id, v) => { const el = devQ(id); if (el) el.checked = !!v; };
  set('dev-freeze-wave', devFreezeWave);
  set('dev-invuln', devInvuln);
  set('dev-oneshot', devOneShot);
  set('dev-info-toggle', devInfoOn);
  set('dev-no-spawn', devNoSpawn);
  set('dev-god-mob', devGod.mob);
  set('dev-god-elite', devGod.elite);
  set('dev-god-boss', devGod.boss);
  set('dev-pause-upgrade', devAllowPauseUpgrade);
  const wi = devQ('dev-wave-input');
  if (wi) wi.value = wave;
  renderDevSpeedChips();
}

function devInitHud() {
  const on = (id, fn) => { const el = devQ(id); if (el) el.onclick = fn; };
  const change = (id, fn) => { const el = devQ(id); if (el) el.onchange = () => fn(el.checked); };

  on('dev-toggle', toggleDevHud);
  on('dev-hud-close', () => setDevHud(false));

  document.querySelectorAll('.dev-tab').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.dev-tab').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.dev-pane').forEach(p => p.classList.toggle('active', p.dataset.devpane === btn.dataset.devtab));
      if (btn.dataset.devtab === 'card') devRenderCards();
    };
  });

  // 波次
  on('dev-wave-prev', () => devJumpWave(wave - 1));
  on('dev-wave-next', () => devJumpWave(wave + 1));
  on('dev-wave-jump', () => devJumpWave(parseInt(devQ('dev-wave-input').value, 10)));
  on('dev-wave-end', devEndWave);
  on('dev-clear', devClearEnemies);
  change('dev-freeze-wave', v => { devFreezeWave = v; devHudStatus(v ? '波次计时已冻结' : '波次计时已恢复'); });
  change('dev-no-spawn', v => { devNoSpawn = v; devHudStatus(v ? '停止刷怪（波次计时也停）' : '恢复刷怪'); });
  on('dev-scene-go', () => {
    const sel = devQ('dev-scene');
    const id = sel ? sel.value : 'forest';
    if (!applySceneShift(id, { force: true })) { devHudStatus('场景切换失败'); return; }
    devHudStatus(`已切换场景：${sceneDef(id).name}`);
    devRefreshReadout();
  });
  change('dev-god-mob', v => { devGod.mob = v; devGodStatus('小怪'); });
  change('dev-god-elite', v => { devGod.elite = v; devGodStatus('精英'); });
  change('dev-god-boss', v => { devGod.boss = v; devGodStatus('BOSS'); });
  on('dev-elite-group', () => {
    const n = eliteGroupSize();
    spawnEliteGroup(n);
    devHudStatus(`已刷出 ${n} 只精英`);
    devRefreshReadout();
  });
  on('dev-boss-now', () => {
    spawnEnemy('boss', undefined, undefined, { noDrop: true });   // 调试：跳过首王出场演出，立刻入场
    devHudStatus(`已刷出本波对应的首领（第 ${wave} 波）`);
    devRefreshReadout();
  });

  // 刷怪
  on('dev-spawn-go', devDoSpawn);
  on('dev-mark-static', () => devMarkAll('devStatic'));
  on('dev-mark-peace', () => devMarkAll('devPeaceful'));

  // 卡牌
  const search = devQ('dev-card-search');
  if (search) search.oninput = devRenderCards;
  change('dev-card-strict', () => devRenderCards());
  on('dev-card-apply', devApplySelectedCard);
  on('dev-card-clear', () => { devSelectedCardId = ''; devRenderCards(); devHudStatus('已取消选择'); });

  // 玩家 / 时间
  change('dev-invuln', v => { devInvuln = v; devHudStatus(v ? '无敌已开启' : '无敌已关闭'); });
  change('dev-oneshot', v => { devOneShot = v; devHudStatus(v ? '秒杀已开启' : '秒杀已关闭'); });
  on('dev-soldier-add', () => {
    addSoldier();
    devHudStatus(`士兵 +1（当前 ${soldiers.length} 名）`);
    devRefreshReadout();
  });
  on('dev-soldier-del', () => {
    if (soldiers.length <= 1) { devHudStatus('至少保留 1 名士兵'); return; }
    squadHp = Math.max(1, squadHp - soldierMaxHp());    // 掉一格血池 → 少一个小人
    dropSoldiersToFitPool();
    devHudStatus(`士兵 −1（当前 ${soldiers.length} 名）`);
    devRefreshReadout();
  });
  on('dev-heal', () => { squadHp = squadMaxHp; devHudStatus('血池已回满'); devRefreshReadout(); });
  on('dev-levelup', () => {
    // V1.31：勾了「允许暂停中升级」后，暂停态也能直接开升级面板，选完卡自动回到暂停
    const fromPause = state === 'paused' && devAllowPauseUpgrade;
    if (state !== 'playing' && !fromPause) {
      devHudStatus(devAllowPauseUpgrade ? '对局中或暂停中才能升级' : '对局进行中才能升级（先继续游戏；也可勾「允许暂停中升级」）');
      return;
    }
    devUpgradeFromPause = fromPause;
    beginLevelUp();    // 与「经验满级」同一条入口：双人时会给每名玩家各抽一份（含客机）
    devHudStatus(fromPause ? '已从暂停中打开升级（选完自动回到暂停）' : '已触发升级选卡');
  });
  on('dev-xp-add', () => {
    if (state !== 'playing') { devHudStatus('对局进行中才能加经验（先继续游戏）'); return; }
    collectXp(200);
    devHudStatus('经验 +200（按当前经验倍率结算）');
    devRefreshReadout();
  });
  on('dev-reroll-add', () => {
    rerollLeft += 3;
    updateRerollButton();
    devHudStatus(`重掷次数 +3（当前 ${rerollLeft} 次）`);
  });
  change('dev-pause-upgrade', v => {
    devAllowPauseUpgrade = v;
    devHudStatus(v ? '已允许在暂停中打开升级面板' : '暂停中不再允许升级');
  });
  on('dev-pause', () => {
    if (state === 'playing') pauseGame();
    else if (state === 'paused') resumeGame();
    else devHudStatus('当前状态不能暂停');
  });
  on('dev-step', devStepFrame);
  change('dev-info-toggle', v => {
    devInfoOn = v;
    const el = devQ('dev-info-hud');
    if (el) el.classList.toggle('hidden', !v);
    if (v) renderDevInfo();
  });

  renderDevSpeedChips();
  devRenderCatChips();
}
