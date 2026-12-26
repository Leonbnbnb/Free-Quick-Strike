// ==================== 局外养成 · 装备（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：装备词条 / 主属性结算（blankGearBuff / applyMainStats / gearBuff / weaponBuff / refineGear / toggleGearLock 等）
//      与装备页三级视图（装备台 → 候选列表 → 铁砧洗练：renderEquipPage / gearSlotCard 等）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：装备数值表 / 词条表在 js/data.js；装备特写绘制（drawArmorModel 等）仍在 js/game.js；
//      新洗练规则放 gearRollCost / refineGear，新页面交互放 renderEquipPage。

// ==================== 局外装备（V1.75 六槽位：武器 / 护甲 / 头盔 / 战靴 / 饰品 ×2） ====================
// 槽位：**武器**（输出本体）/ **护甲**（生存）/ **头盔**（资源 / 异常）/ **战靴**（机动 / 续航）/ **饰品 ×2**（输出 / 功能 / 续航）。
// V1.31 起「物品」槽取消，原本的回血宝珠 / 急救包 / 幸运币 / 生命药剂并入**饰品池**，
// 饰品槽因此扩为 2 个（trinket1 / trinket2），可以同时带两件特色饰品。
// 每件装备 = **固定主属性**（写在 def 里的字段，见 MAIN_STAT_KEYS）+ **随机词条**（最多 GEAR_MAX_AFFIX 条，逐条靠洗练解锁）。
// 词条在**解锁那一刻 roll 第 1 条**，之后花金币「洗练」（refineGear()）：累计 5 / 15 次解锁第 2 / 3 条，
// 每次重 roll 全部**未锁定**的词条，锁定的那条保留（每锁定 1 条费用 ×2）。
// 词条效果由 gearBuff() 汇总成一份 buff，再在 startGame 里一次性写进 stats。

function affixPoolOf(id) { return WEAPON_DEFS[id] ? WEAPON_AFFIXES : GEAR_AFFIXES; }

function blankGearBuff() {
  return {
    maxHp: 1, moveSpeed: 1, pickupRange: 1, damageTaken: 1, shieldDamageTaken: 1,
    damageDealt: 1, coinMul: 1, xpMul: 1, burnMul: 1, statusDur: 1,
    regen: 0, shieldMax: 0, invulnDuration: 0, lifesteal: 0, bloodOrb: 0,
    vulnGear: 0, pierce: 0, sunder: 0, thorns: 0, reroll: 0,
    dmgMul: { bullet: 0, ele: 0, summon: 0, pet: 0 },
  };
}
function applyMainStats(def, b) {
  Object.keys(MAIN_STAT_KEYS).forEach(k => { const v = def[k]; if (v !== undefined) MAIN_STAT_KEYS[k](b, v); });
}

// ===== 词条存档结构（V1.30 洗练）=====
// meta.gear[装备 id] = { affixes: [{ id, t }], rolls: 累计洗练次数, lock: [bool, ...] }
//   affixes 只存**已解锁**的词条（1 ~ 3 条），条数由 rolls 决定（5 次解锁第 2 条 / 15 次解锁第 3 条）；
//   t = 档位（0 / 1 / 2）；lock[i] = 第 i 条是否锁定（锁定的洗练时不重 roll，但费用翻倍）。
function affixTier(t) { return Math.max(0, Math.min(2, t | 0)); }
function affixValue(def, t) { return def.vals ? def.vals[affixTier(t)] : def.v; }
function affixDesc(id, t) {
  const def = ALL_AFFIXES[id];
  return def ? def.desc(affixValue(def, t)) : String(id);
}
// 一条词条的展示文案与档位角标（定值词条没有角标）
function affixText(a) {
  const def = ALL_AFFIXES[a.id];
  return def ? `${def.name}（${affixDesc(a.id, a.t)}）` : String(a.id);
}
function affixTierText(a) {
  const def = ALL_AFFIXES[a.id];
  return def && def.vals ? `T${affixTier(a.t) + 1}` : '';
}
// 抽一条词条（可排除已有的，保证同一件装备内不重复）；数值档按 GEAR_TIER_W 加权（高档稀有）
function rollAffixTier() {
  const r = Math.random();
  let acc = 0;
  for (let i = 0; i < GEAR_TIER_W.length; i++) { acc += GEAR_TIER_W[i]; if (r < acc) return i; }
  return 0;
}
// pool 由装备类型决定：武器走 WEAPON_AFFIXES，护甲 / 饰品走 GEAR_AFFIXES
function sampleAffix(existing, pool) {
  const src = pool || GEAR_AFFIXES;
  const used = new Set((existing || []).map(a => a.id));
  const cand = Object.keys(src).filter(id => !used.has(id));
  if (!cand.length) return null;
  const id = cand[Math.floor(Math.random() * cand.length)];
  const def = src[id];
  return { id, t: def.vals ? rollAffixTier() : 0 };
}
// 累计洗练次数 → 已解锁词条条数
function gearAffixCount(g) {
  return Math.min(GEAR_MAX_AFFIX, 1 + (g.rolls >= GEAR_UNLOCK2 ? 1 : 0) + (g.rolls >= GEAR_UNLOCK3 ? 1 : 0));
}
// 归一化一件装备的词条存档（兼容 V1.29 的纯 id 数组：旧值 = 现在的中档 t1，并按其条数补足洗练次数）
function gearStateOf(store, id) {
  let g = store[id];
  if (Array.isArray(g)) {
    const affixes = g.map(a => ({ id: a, t: 1 }));
    const rolls = affixes.length >= GEAR_MAX_AFFIX ? GEAR_UNLOCK3 : (affixes.length === 2 ? GEAR_UNLOCK2 : 0);
    g = { affixes, rolls, lock: affixes.map(() => false) };
    store[id] = g;
  }
  if (!g || typeof g !== 'object') g = { affixes: [], rolls: 0, lock: [] };
  if (!Array.isArray(g.affixes)) g.affixes = [];
  g.rolls = Math.max(0, Math.floor(g.rolls || 0));
  g.affixes = g.affixes.filter(a => a && ALL_AFFIXES[a.id]).map(a => ({ id: a.id, t: affixTier(a.t) }));
  if (!Array.isArray(g.lock)) g.lock = [];
  while (g.lock.length < g.affixes.length) g.lock.push(false);
  g.lock.length = g.affixes.length;
  store[id] = g;
  return g;
}
function gearState(id) {
  if (!meta.gear) meta.gear = {};
  return gearStateOf(meta.gear, id);
}
function gearDef(id) {
  for (const slot of GEAR_SLOTS) if (GEAR_DEFS[slot][id]) return GEAR_DEFS[slot][id];
  return null;
}
function gearAffixes(id) { return gearState(id).affixes; }
// 把已解锁条数补到「洗练进度」应有的数量（解锁 / 旧档迁移用；不会重 roll 已有词条）
function ensureGearAffixes(id) {
  const def = gearDef(id);
  if (!def || !def.affixCount) return null;
  const pool = affixPoolOf(id);
  const g = gearState(id);
  const n = gearAffixCount(g);
  while (g.affixes.length < n) {
    const a = sampleAffix(g.affixes, pool);
    if (!a) break;
    g.affixes.push(a);
  }
  while (g.lock.length < g.affixes.length) g.lock.push(false);
  return g;
}
// 解锁那一刻：给第 1 条词条，洗练次数从 0 开始
function rollGearAffixes(id) {
  const def = gearDef(id);
  if (!def || !def.affixCount) return null;
  const a = sampleAffix([], affixPoolOf(id));
  if (!meta.gear) meta.gear = {};
  meta.gear[id] = { affixes: a ? [a] : [], rolls: 0, lock: [false] };
  return meta.gear[id];
}
function gearAffixText(id) {
  const list = gearAffixes(id);
  if (!list.length) return '';
  return list.map(affixText).join('、');
}
// 当前出战**护甲 + 饰品 ×2** 的汇总 buff：主属性（MAIN_STAT_KEYS）与随机词条叠在同一份累加器里
function gearBuff() {
  const b = blankGearBuff();
  GEAR_BODY_SLOTS.forEach(slot => {
    const id = meta.equipped[slot];
    const def = GEAR_DEFS[slot][id];
    if (!def) return;
    applyMainStats(def, b);
    gearAffixes(id).forEach(a => {
      const d = GEAR_AFFIXES[a.id];
      if (d) d.apply(b, affixValue(d, a.t));
    });
  });
  return b;
}
// 出战**武器**的专属词条汇总（V1.31）：只在 startGame 里一次性写进该武器的实例字段
function weaponBuff() {
  const b = { dmg: 0, rate: 0, speed: 0, range: 0, pierce: 0, count: 0 };
  const id = meta.equipped.weapon;
  if (!WEAPON_DEFS[id]) return b;
  gearAffixes(id).forEach(a => {
    const d = WEAPON_AFFIXES[a.id];
    if (d) d.apply(b, affixValue(d, a.t));
  });
  return b;
}
function gearSlotOf(id) {
  for (const slot of GEAR_SLOTS) if (GEAR_DEFS[slot][id]) return slot;
  return null;
}
// 洗练费用：基础 200（武器 400），每锁定 1 条词条 ×2
function gearRollCost(id) {
  const base = WEAPON_DEFS[id] ? WEAPON_REROLL_COST : GEAR_REROLL_COST;
  return base * Math.pow(2, gearState(id).lock.filter(Boolean).length);
}
// 洗练：累加次数（够 5 / 15 次解锁第 2 / 3 条），重 roll 全部**未锁定**的词条
function refineGear(id) {
  const slot = gearSlotOf(id);
  const def = gearDef(id);
  if (!slot || !def || !def.affixCount || !isUnlocked(GEAR_CAT[slot], id)) return false;
  const cost = gearRollCost(id);
  if (meta.coins < cost) { toastNeedCoins(cost); return false; }
  meta.coins -= cost;
  const g = gearState(id);
  g.rolls += 1;
  const n = gearAffixCount(g);
  const old = g.affixes;
  const pool = affixPoolOf(id);
  const next = [];
  for (let i = 0; i < Math.max(n, old.length); i++) {
    if (old[i] && g.lock[i]) { next.push({ id: old[i].id, t: old[i].t }); continue; }
    const a = sampleAffix(next, pool);
    if (a) next.push(a);
  }
  g.affixes = next;
  g.lock = next.map((_, i) => !!(old[i] && g.lock[i]));
  saveMeta();
  renderMenu(true);          // 就地刷新：别把玩家从铁砧页弹回装备台
  return true;
}
// 锁定 / 解锁第 i 条词条（免费切换；只影响之后的洗练费用）
function toggleGearLock(id, i) {
  const slot = gearSlotOf(id);
  if (!slot || !isUnlocked(GEAR_CAT[slot], id)) return false;
  const g = gearState(id);
  if (i < 0 || i >= g.affixes.length) return false;
  g.lock[i] = !g.lock[i];
  saveMeta();
  renderMenu(true);          // 就地刷新：锁 / 解锁也留在铁砧页
  return true;
}
// 装备带来的全局倍率（经验 / 金币 / 开局重抽）—— startGame 与 restoreRun 共用
function refreshGearGlobals() {
  const gb = gearBuff();
  gearXpMul = gb.xpMul;
  gearCoinMul = gb.coinMul;
  gearRerollBonus = gb.reroll;
}

// ==================== 装备页（V1.35：装备台 → 挑选装备 → 铁砧洗练 三级视图） ====================
// 与首页「你的冒险者」同一套实时渲染：中间站人，两侧四个空栏位，点栏位进候选列表，
// 候选里点「铁砧」进入词条洗练（上方装备特写 + 下方洗练面板）。
let equipLv = 'stage';         // stage | list | anvil
let equipSelSlot = 'weapon';
let equipSelId = null;         // 铁砧页正在洗的装备 id
const EQUIP_BACK_TO = { list: 'stage', anvil: 'list' };
const SHOP_KEY_OF_SLOT = { weapon: 'weapons', armor: 'armor', helmet: 'helmet', boots: 'boots', trinket1: 'trinket', trinket2: 'trinket' };

// 栏位 / 铁砧图标（内联 SVG，跟着文字色走）
const GEAR_SLOT_ICON = {
  weapon: '<svg viewBox="0 0 24 24"><path d="M14.6 3.4 20.6 9.4l-8.9 8.9-1.7-1.7-3 3-3.4-3.4 3-3-1.6-1.6z"/></svg>',
  armor: '<svg viewBox="0 0 24 24"><path d="M12 3l7 2.8V12c0 4.4-2.9 7.6-7 9-4.1-1.4-7-4.6-7-9V5.8z"/></svg>',
  helmet: '<svg viewBox="0 0 24 24"><path d="M4 14a8 8 0 0 1 16 0v2H4z"/><path d="M7 16v3h10v-3"/><path d="M12 6v8"/></svg>',
  boots: '<svg viewBox="0 0 24 24"><path d="M7 4v8.5L4.4 16c-.8 1-.3 3 1.2 3H18c1.6 0 2.4-1.5 1.5-2.8L16 11V4z"/><path d="M7 8h4"/></svg>',
  trinket: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.6" r="4.6"/><path d="M9.7 12.8 7.2 21l4.8-2.3L16.8 21l-2.5-8.2"/></svg>',
};
const ANVIL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.6h10.6c2.6 0 4.7-1 5.7-2.9.4 2.8-.9 5.6-3.4 6.6h-2.2v1.6h2.2v1.8H6.7v-1.8h2.3v-1.6H3z"/><path d="M8.6 19.4h6.8"/></svg>';

// 装备台上的一个栏位：图标 + 槽位名 + 已装备的名字 + 词条进度
function gearSlotCard(slot) {
  const id = meta.equipped[slot];
  const def = GEAR_DEFS[slot][id];
  const ico = GEAR_SLOT_ICON[slot] || GEAR_SLOT_ICON.trinket;
  const n = def ? gearAffixes(id).length : 0;
  return `<button class="gear-slot${def ? '' : ' empty'}" data-nav="slot" data-slot="${slot}" type="button">`
    + `<span class="gear-slot-ico">${ico}</span>`
    + `<span class="gear-slot-kind">${GEAR_SLOT_NAME[slot]}</span>`
    + `<span class="gear-slot-item">${def ? def.name : '空'}</span>`
    + (def && def.affixCount ? `<span class="gear-slot-affix">词条 ${n}/${GEAR_MAX_AFFIX}</span>` : '')
    + `</button>`;
}

function renderEquipPage() {
  const body = document.getElementById('equip-body');
  const title = document.getElementById('equip-title');
  if (!body) return;
  if (!GEAR_SLOTS.includes(equipSelSlot)) equipSelSlot = GEAR_SLOTS[0];
  const anvilDef = (equipLv === 'anvil' && equipSelId) ? gearDef(equipSelId) : null;

  if (equipLv === 'anvil' && anvilDef) {
    if (title) title.textContent = `装备 · ${anvilDef.name}`;
    body.innerHTML = gearAnvilHtml(equipSelId, anvilDef);
  } else if (equipLv === 'list') {
    if (title) title.textContent = `装备 · ${GEAR_SLOT_NAME[equipSelSlot]}`;
    body.innerHTML = `<div class="gear-list-head"><strong>${GEAR_SLOT_NAME[equipSelSlot]}</strong>`
      + `<span class="dim">已解锁的装备可以点「铁砧」洗练词条</span></div><div id="gear-list"></div>`;
    renderGearRows('gear-list', GEAR_CAT[equipSelSlot], SHOP[SHOP_KEY_OF_SLOT[equipSelSlot]], equipSelSlot);
  } else {
    equipLv = 'stage';
    if (title) title.textContent = '装备';
    body.innerHTML = `<div class="gear-stage-wrap gear-stage-6">
        <div class="gear-side">${gearSlotCard('weapon')}${gearSlotCard('armor')}${gearSlotCard('helmet')}</div>
        <div class="gear-stage-mid"><canvas id="gear-stage"></canvas><span class="gear-stage-cap">${playerName()}</span></div>
        <div class="gear-side">${gearSlotCard('boots')}${gearSlotCard('trinket1')}${gearSlotCard('trinket2')}</div>
      </div>
      <p class="dim gear-tip">点击两侧栏位挑选装备（武器 / 护甲 / 头盔 / 战靴 / 饰品 ×2）· 铁砧处可洗练词条</p>`;
  }
  renderGearPreviews(performance.now());
}

// 铁砧页：上方装备特写（画布 #gear-anvil-stage）+ 下方词条洗练面板
function gearAnvilHtml(id, def) {
  const g = gearState(id);
  const cost = gearRollCost(id);
  const locked = g.lock.filter(Boolean).length;
  const afford = meta.coins >= cost;
  const n = g.affixes.length;
  const progress = n >= GEAR_MAX_AFFIX
    ? `词条 ${n}/${GEAR_MAX_AFFIX}（已满）`
    : `词条 ${n}/${GEAR_MAX_AFFIX} · 再洗练 ${Math.max(0, (n === 1 ? GEAR_UNLOCK2 : GEAR_UNLOCK3) - g.rolls)} 次解锁第 ${n + 1} 条`;
  return `<div class="gear-anvil-wrap"><canvas id="gear-anvil-stage"></canvas></div>
    <div class="gear-anvil">
      <div class="anvil-head">
        <span class="anvil-ico-wrap">${ANVIL_ICON}</span>
        <div class="item-info"><div class="item-name">${def.name}</div><div class="item-desc">${def.desc}</div></div>
      </div>
      <div class="item-desc">${progress} · 累计洗练 ${g.rolls} 次 · 当前 ${Math.floor(meta.coins)}🪙</div>
      <div class="gear-affixes">${gearAffixLines(id, true)}</div>
      <button class="item-btn${afford ? '' : ' locked'} gear-refine" data-act="refine" data-id="${id}"${afford ? '' : ' disabled'}>洗练 ${cost}🪙${locked ? ` · 锁 ${locked} 条` : ''}</button>
      <p class="dim gear-tip">洗练会重 roll 未锁定的词条；每锁定 1 条，费用翻倍</p>
    </div>`;
}

// 宠物养成面板：抽蛋 / 等级熟练度 / 升星词条 / 天赋加点
// 宠物普攻的元素特性说明
const PET_ELEM_LABEL = {
  fire: '火焰：命中点燃',
  lightning: '雷电：直接劈出闪电，弹跳 2 个目标、概率麻痹',
  ice: '冰霜：命中减速、概率冻结',
};
const PET_ELEM_TAG = { fire: '火焰', lightning: '雷电', ice: '冰霜' };

// 技能一行摘要（含冷却）
function petSkillLine(sk) {
  const bits = [`CD ${sk.cd}s`];
  if (sk.dmg) bits.push(`伤害 ${sk.dmg}`);
  if (sk.burnDps) bits.push(`点燃 ${sk.burnDps}/s`);
  if (sk.r) bits.push(`半径 ${sk.r}`);
  if (sk.dur) bits.push(`持续 ${sk.dur}s`);
  if (sk.freezeTime) bits.push(`冻结 ${sk.freezeTime}s`);
  if (sk.vuln) bits.push(`易伤 +${Math.round(sk.vuln * 100)}%`);
  return bits.join(' · ');
}

// 宠物蛋列表（孵化视图）：每颗蛋一行，点「孵化」打开开蛋界面
function renderEggRows(containerId) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = '';
  Object.entries(EGGS).forEach(([id, egg]) => {
    const afford = meta.coins >= egg.cost;
    const own = egg.pet && isUnlocked('pets', egg.pet);
    let extra = '';
    if (egg.pet) {
      const d = petDev(egg.pet);
      extra = own
        ? `（已拥有：只给${PET_ENERGY[egg.pet]}，当前 ${d.energy}）`
        : `（${PET_ENERGY[egg.pet]} ${d.energy}/${PET_ENERGY_NEED}）`;
    }
    const row = document.createElement('div');
    row.className = 'item-row';
    row.innerHTML = `<div class="item-info"><div class="item-name">${egg.name}</div><div class="item-desc">${egg.desc}${extra}</div></div>
      <button class="item-btn${afford ? '' : ' locked'}" data-act="egg" data-egg="${id}"${afford ? '' : ' disabled'}>孵化 ${egg.cost}🪙</button>`;
    box.appendChild(row);
  });
}
