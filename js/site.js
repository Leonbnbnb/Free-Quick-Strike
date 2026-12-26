// ==================== 局内事件点：行脚商人 / 鲜血祭坛 / 雇佣商人（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：事件点刷新（maybeSpawnSiteEvent / spawnSiteEvent / updateSiteEvent）、现场面板（openSiteEvent / renderSiteEventPanel）、
//      行脚商人货品（buyMerchantItem / pickMerchantCard / 价格）、鲜血祭坛血契（altarDrawPact / altarOpenPacts / altarRerollPact /
//      chooseAltarPact）与雇佣商人随行（updateMerchantHire / drawMerchantHire）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：货品 / 血契 / 价格表在 js/data.js（SITE_EVENT / ALTAR_PACTS / LAST_STAND / GRIT_PACT / BLOODBOND_PACT / BOUNTY_PACT）。

// ==================== V1.69 局内商人 / 鲜血祭坛 / 雇佣商人 ====================
function isSiteEventWave(w) { return w % SITE_EVENT.every === 0 && w % 10 !== 0; }
function maybeSpawnSiteEvent() {
  if (!isSiteEventWave(wave)) return null;
  if (players.length > 1 || netRole) return null;   // 联机暂不生成（单人事件）
  const type = (siteSeq % 2 === 0) ? 'merchant' : 'altar';   // 4 波商人 → 8 波祭坛 → 12 波商人…
  siteSeq++;
  return spawnSiteEvent(type);
}
function spawnSiteEvent(type, fx, fy) {
  let x = fx, y = fy;
  if (x === undefined || y === undefined) {
    const rnd = mulberry32((((runSeed >>> 0) ^ 0x51a7e5c3) + Math.imul(wave + 3, 2654435761)) >>> 0);
    let best = null;
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2;
      const d = SITE_EVENT.minDist + rnd() * (SITE_EVENT.maxDist - SITE_EVENT.minDist);
      const px = squad.x + Math.cos(a) * d, py = squad.y + Math.sin(a) * d;
      if (px < 70 || py < 70 || px > WORLD.w - 70 || py > WORLD.h - 70) continue;
      if (obstacles.some(o => !o.dead && Math.hypot(o.x - px, o.y - py) < o.r + SITE_EVENT.r + 12)) continue;
      if (terrains.some(t => Math.hypot(t.x - px, t.y - py) < t.r + SITE_EVENT.r)) continue;
      best = { x: px, y: py };
      break;
    }
    if (!best) {
      // 角落兜底：朝世界中心方向退到最小距离处，不贴脸刷新
      const fx = squad.x < WORLD.w / 2 ? SITE_EVENT.minDist : -SITE_EVENT.minDist;
      const fy = squad.y < WORLD.h / 2 ? SITE_EVENT.minDist : -SITE_EVENT.minDist;
      best = { x: Math.max(70, Math.min(WORLD.w - 70, squad.x + fx)), y: Math.max(70, Math.min(WORLD.h - 70, squad.y + fy)) };
    }
    x = best.x; y = best.y;
  }
  siteEvent = { type, x, y, r: SITE_EVENT.r, ttl: SITE_EVENT.ttl, bought: {}, cards: null, pickMode: false, offerId: null, offerN: 0, altarMode: '', result: '', rewardName: '' };
  // V1.72：出场提示给方向 / 距离 / 限时（刷新点可能在很远的地方）
  const ddx = x - squad.x, ddy = y - squad.y;
  const dist = Math.hypot(ddx, ddy);
  const where = dist >= 260 ? `出现在${siteDirName(ddx, ddy)}方 · 约 ${Math.round(dist)}px` : '出现了';
  showBanner(type === 'merchant' ? `行脚商人${where} · 限时 ${SITE_EVENT.ttl} 秒` : `鲜血祭坛${where} · 限时 ${SITE_EVENT.ttl} 秒`, 2.8);
  return siteEvent;
}
// V1.72：把向量转成八方向中文（屏幕坐标：+y 向下为南）
function siteDirName(dx, dy) {
  const ang = Math.atan2(dy, dx);
  const idx = Math.round(((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return ['东', '东南', '南', '西南', '西', '西北', '北', '东北'][idx];
}
function updateSiteEvent(dt) {
  if (!siteEvent || state !== 'playing') return;
  if (siteEvent.ttl > 0) {
    siteEvent.ttl -= dt;
    if (siteEvent.ttl <= 0) { siteEvent = null; return; }
  }
  if (players.length > 1 || netRole) return;
  for (const p of players) {
    if (!p.soldiers.length) continue;
    if (Math.hypot(p.squad.x - siteEvent.x, p.squad.y - siteEvent.y) <= siteEvent.r + 4) {
      openSiteEvent(siteEvent);
      return;
    }
  }
}
function openSiteEvent(site) {
  if (!site || state !== 'playing') return false;
  siteEvent = site;
  site.ttl = 0;
  renderSiteEventPanel();
  setState('merchant');
  sfxPickup();
  return true;
}
function closeSiteEvent() {
  if (state !== 'merchant') return false;
  siteEvent = null;
  setState('playing');
  last = performance.now();
  fpsAccum = 0;
  resumeT = 0;
  return true;
}
// V1.71 赏金猎人：与商人交易 -20%（所有商品，向上取整到整数金币）
function merchantPrice(base) {
  return Math.max(1, Math.round(base * (bountyPactOn() ? 1 - BOUNTY_PACT.merchantDiscount : 1)));
}
function merchantCardCost() { return merchantPrice(SITE_EVENT.cardBase + SITE_EVENT.cardPerBoss * bossKills + SITE_EVENT.cardPerWave5 * Math.floor(wave / 5)); }
function merchantHireCost() { return merchantPrice(SITE_EVENT.hireBase + SITE_EVENT.hirePerBoss * bossKills + SITE_EVENT.hirePerWave5 * Math.floor(wave / 5)); }
function merchantRerollCost() { return merchantPrice(SITE_EVENT.rerollBase + SITE_EVENT.rerollPerBoss * bossKills + SITE_EVENT.rerollPerWave5 * Math.floor(wave / 5)); }
// V1.86：商店新增商品的价格（与旧商品同一套「Boss 数 + 波次/5」上浮规则）
function merchantSummonCost() { return merchantPrice(SITE_EVENT.summonBase + SITE_EVENT.summonPerBoss * bossKills + SITE_EVENT.summonPerWave5 * Math.floor(wave / 5)); }
function merchantPetCost() { return merchantPrice(SITE_EVENT.petBase + SITE_EVENT.petPerBoss * bossKills + SITE_EVENT.petPerWave5 * Math.floor(wave / 5)); }
function merchantVitalityCost() { return merchantPrice(SITE_EVENT.vitalityBase + SITE_EVENT.vitalityPerWave5 * Math.floor(wave / 5)); }
function altarPactOwned(id) { return !!(squad && squad.altarPacts && squad.altarPacts[id]); }
// V1.71：本局已订立的血契数量（每局最多 ALTAR_PACT_MAX 张）
function altarPactCount() {
  const p = (squad && squad.altarPacts) || {};
  let n = 0;
  for (const def of ALTAR_PACTS) if (p[def.id]) n++;
  return n;
}
function renderSiteEventPanel() {
  const site = siteEvent;
  if (!site) return;
  const ey = document.getElementById('merchant-eyebrow');
  const title = document.getElementById('merchant-title');
  const desc = document.getElementById('merchant-desc');
  const coins = document.getElementById('merchant-coins');
  const items = document.getElementById('merchant-items');
  const result = document.getElementById('merchant-result');
  const leave = document.getElementById('btn-merchant-leave');
  if (!title || !items) return;
  if (result) result.textContent = site.result || '';
  if (site.type === 'merchant') {
    if (ey) ey.textContent = 'WANDERING MERCHANT';
    if (title) title.textContent = '行脚商人';
    if (desc) desc.textContent = site.pickMode ? '挑一张你需要的卡牌吧。' : ('花本局金币换点东西：卡牌与补给 / 随从与伙伴 / 行商服务。打开面板时世界暂停，慢慢选。' + (bountyPactOn() ? ' 赏金猎人：全部商品 -20%。' : ''));
    if (coins) {
      coins.classList.remove('hidden');
      coins.innerHTML = '本局金币 <b>' + Math.floor(runCoins) + '</b>';
    }
    if (site.pickMode && site.cards && site.cards.length) {
      items.innerHTML = site.cards.map((u, i) => {
        const kind = cardKindOf(u);
        return `<button type="button" class="card${kind ? ' ' + kind : ''}" data-mact="pickcard" data-idx="${i}">${upgradeCardHtml(u, 0)}</button>`;
      }).join('');
    } else {
      const b = site.bought || {};
      const secs = [];
      const addSec = (title, rows) => {
        if (!rows.length) return;
        secs.push(`<div class="merchant-section"><div class="ms-title">${title}</div>${rows.join('')}</div>`);
      };
      let rows = [];
      const addRow = (key, ico, name, text, cost, sold, lockLabel) => {
        const locked = sold || !!lockLabel;
        const poor = !locked && runCoins < cost;
        const dis = locked || poor;
        const priceTxt = locked ? (sold ? '已购买' : lockLabel) : (cost + ' 金币');
        rows.push(`<button type="button" class="merchant-item${sold ? ' sold' : ''}${poor ? ' poor' : ''}" data-mact="${key}" ${dis ? 'disabled' : ''}>`
          + `<span class="mi-ico">${ico}</span>`
          + `<span class="mi-main"><span class="mi-name">${name}</span><span class="mi-desc">${text}</span></span>`
          + `<span class="mi-price">${priceTxt}</span></button>`);
      };
      // 卡牌与补给
      addRow('card', '卡', '神秘卡牌 · 三选一', '从当前可出的升级卡里选 1 张（打开面板时世界暂停，慢慢选）', merchantCardCost(), !!b.card);
      addRow('heal', '疗', '治疗包', `回复 ${Math.round(SITE_EVENT.healPct * 100)}% 最大生命`, merchantPrice(SITE_EVENT.healCost), !!b.heal);
      addRow('shield', '盾', '护盾充能', `护盾上限 +${Math.round(SITE_EVENT.shieldAdd * shieldGainMul())} 并充满`, merchantPrice(SITE_EVENT.shieldCost), !!b.shield, shieldBlocked() ? '无法获得护盾' : '');
      addRow('vitality', '命', '生命上限 +15%', `最大生命上限 +${Math.round(SITE_EVENT.vitalityPct * 100)}% 并回复等量生命`, merchantVitalityCost(), !!b.vitality);
      addSec('卡牌与补给', rows);
      // 随从与伙伴（V1.86 新增召唤物 / 宠物）
      rows = [];
      const missingSummons = ['scythe', 'sword', 'lightning'].filter(id => !getSummon(id));
      const summonTxt = missingSummons.length
        ? '随机获得一个尚未拥有的召唤物：' + missingSummons.map(id => POWER_DEFS[id].name).join(' / ')
        : '全部召唤物已拥有：所有召唤物伤害 +15%（同类加算）';
      addRow('summon', '召', '召唤契约', summonTxt, merchantSummonCost(), !!b.summon);
      addRow('pet', '宠', '宠物秘药',
        pet ? '本局宠物伤害 +20%（同类加算），并立刻充满宠物技能能量' : '未携带宠物',
        merchantPetCost(), !!b.pet, !pet ? '未携带宠物' : '');
      addSec('随从与伙伴', rows);
      // 行商服务
      rows = [];
      addRow('reroll', '骰', '奥术骰子', '下次升级重掷次数 +1', merchantRerollCost(), !!b.reroll);
      addRow('hire', '雇', '雇佣商人', '跟随 2 波（40 秒），每 8 秒丢一次补给', merchantHireCost(), !!b.hire, merchantHire ? '随行中' : '');
      addSec('行商服务', rows);
      items.innerHTML = secs.join('');
    }
    if (leave) leave.textContent = '离开';
  } else {
    if (ey) ey.textContent = 'BLOOD ALTAR';
    if (title) title.textContent = '鲜血祭坛';
    if (desc) desc.textContent = site.pickMode ? '血契已开启 · 挑选一张（高收益，副作用高）'
      : (site.altarMode === 'swap' ? '更换武器：保留子弹伤害加成 / 减成，失去原武器的一切专属强化。'
        : (site.altarMode === 'craft' ? '献祭换取祭坛专属武器（仅此处可获得）。'
          : '不花金币，用生命换血契、更换武器或换取祭坛武器。'));
    if (coins) {
      coins.classList.remove('hidden');
      coins.innerHTML = '当前生命 <b>' + Math.ceil(squadHp) + ' / ' + Math.ceil(squadMaxHp) + '</b>';
    }
    const done = !!(site.bought && site.bought.altar);
    const avail = ALTAR_PACTS.filter(p => !altarPactOwned(p.id));
    const pactCount = altarPactCount();
    const maxed = pactCount >= ALTAR_PACT_MAX;   // V1.71：本局最多订立 2 张血契
    const cutPct = Math.round(SITE_EVENT.altarCut * 100);
    const curWeapon = weapons[0] && weapons[0].type;
    if (site.altarMode && !site.pickMode) {
      // V1.73：祭坛换武器 / 祭坛专属武器列表（同样是 20% 当前最大生命上限）
      const isSwap = site.altarMode === 'swap';
      const list = Object.entries(WEAPON_DEFS).filter(([id, def]) => isSwap
        ? (!def.altarOnly && id !== curWeapon) : !!def.altarOnly);
      const paid = isSwap ? !!(site.bought && site.bought.swap) : !!(site.bought && site.bought.craft);
      const note = isSwap
        ? `换取新武器：只保留<b>子弹伤害加成 / 减成</b>，原武器的射速 / 弹丸 / 穿透 / 专属卡 / 进化等加成全部清空。消耗 <b>${cutPct}% 当前最大生命上限</b>。`
        : `献祭换取祭坛专属武器：同样消耗 <b>${cutPct}% 当前最大生命上限</b>，并清空原武器专属强化（保留子弹伤害加成 / 减成）。`;
      items.innerHTML = `<div class="merchant-altar-note">${note}<br>当前代价：约 <b>${Math.ceil(squadMaxHp * SITE_EVENT.altarCut)}</b> 点生命。</div>`
        + (list.length ? list.map(([id, def]) => `<button type="button" class="merchant-item" data-mact="pickweapon" data-w="${id}" ${paid ? 'disabled' : ''}>`
          + `<span class="mi-ico">武</span><span class="mi-main"><span class="mi-name">${def.name}</span><span class="mi-desc">${def.desc}</span></span>`
          + `<span class="mi-price">${paid ? '已完成' : '献祭'}</span></button>`).join('')
          : '<div class="merchant-altar-note">没有可选武器。</div>')
        + `<button type="button" class="merchant-item" data-mact="altarbak"><span class="mi-ico">返</span><span class="mi-main"><span class="mi-name">返回祭坛</span><span class="mi-desc">回到鲜血祭坛主菜单</span></span></button>`;
      if (leave) leave.textContent = '离开';
      return;
    }
    if (site.pickMode) {
      // V1.72：每次只亮 1 张血契 —— 收下 / 放弃 / 重抽（重抽同样再扣 20% 当前上限）
      const offer = ALTAR_PACTS.find(p => p.id === site.offerId) || avail[0] || null;
      if (!offer) {
        items.innerHTML = '<div class="merchant-altar-note">没有可挑选的血契了。</div>';
        if (leave) leave.textContent = '离开';
      } else {
        if (site.offerId !== offer.id) site.offerId = offer.id;
        const otherCnt = avail.filter(p => p.id !== offer.id).length;
        const rerollCost = Math.ceil(squadMaxHp * SITE_EVENT.altarCut);
        if (desc) desc.textContent = `献祭已生效 · 仅此一张：收下、放弃，或再献 ${cutPct}% 换一张`;
        items.innerHTML = `<div class="pact-offer">`
          + `<div class="card pact-card" data-pact="${offer.id}">`
          + `<span class="card-copy"><span class="name">${offer.name}<span class="pact-tag">${offer.tag || '血契'}</span></span>`
          + `<span class="desc">${offer.desc}</span>`
          + `<span class="pact-side">副作用：${offer.side}</span></span></div>`
          + `<div class="pact-actions">`
          + `<button type="button" class="pact-btn accept" data-mact="pickpact">收下</button>`
          + `<button type="button" class="pact-btn reroll" data-mact="rerollpact" ${otherCnt ? '' : 'disabled'}>重抽（再献 ${rerollCost} 生命）</button>`
          + `<button type="button" class="pact-btn giveup" data-mact="giveupact">放弃</button>`
          + `</div></div>`;
        if (leave) leave.textContent = '离开（已献生命不返还）';
      }
    } else {
      const blocked = done || !avail.length || maxed;
      const title = done ? '祭坛已平息' : (maxed ? `血契已达上限（${pactCount}/${ALTAR_PACT_MAX}）` : (!avail.length ? '血契已全部掌握' : `献祭 ${cutPct}% 最大生命 · 开启挑选`));
      const subTxt = done ? (site.result || '已订立血契') : (maxed ? `本局最多订立 ${ALTAR_PACT_MAX} 张血契，已无法再交易` : (!avail.length ? '没有可挑选的血契了' : '可选：' + avail.map(p => p.name).join(' / ')));
      const priceTxt = done ? '已完成' : (maxed ? '已达上限' : '献祭');
      const swapPaid = !!(site.bought && site.bought.swap);
      const craftPaid = !!(site.bought && site.bought.craft);
      const altarWeaponKinds = Object.entries(WEAPON_DEFS).filter(([, def]) => def.altarOnly);
      const tagChips = ALTAR_PACTS.map(p => `<span class="pact-chip${altarPactOwned(p.id) ? ' owned' : ''}">${p.tag || '血契'}·${p.name}</span>`).join('');
      items.innerHTML = `<div class="merchant-altar-note">献出 <b>${cutPct}% 当前最大生命上限</b>，开启血契（每次只亮 1 张，可收下 / 放弃 / 重抽；重抽同样再扣 ${cutPct}% 当前上限，例：100 → 80 → 64）。本局最多订立 ${ALTAR_PACT_MAX} 张血契，同一张只能拿一次。<br>当前代价：约 <b>${Math.ceil(squadMaxHp * SITE_EVENT.altarCut)}</b> 点生命。`
        + `<div class="pact-chips">${tagChips}</div></div>`
        + `<div class="merchant-section"><div class="ms-title">血契交易</div>`
        + `<button type="button" class="merchant-item" data-mact="altar" ${blocked ? 'disabled' : ''}>`
        + `<span class="mi-ico">契</span><span class="mi-main"><span class="mi-name">${title}</span>`
        + `<span class="mi-desc">${subTxt}</span></span>`
        + `<span class="mi-price">${priceTxt}</span></button>`
        + `<button type="button" class="merchant-item" data-mact="swapmenu" ${swapPaid ? 'disabled' : ''}>`
        + `<span class="mi-ico">换</span><span class="mi-main"><span class="mi-name">更换武器（献 ${cutPct}% 上限）</span>`
        + `<span class="mi-desc">${swapPaid ? '本次祭坛已更换过武器' : '保留子弹伤害加成 / 减成，失去原武器其他一切加成'}</span></span>`
        + `<span class="mi-price">${swapPaid ? '已完成' : '献祭'}</span></button>`
        + `<button type="button" class="merchant-item" data-mact="craftmenu" ${craftPaid ? 'disabled' : ''}>`
        + `<span class="mi-ico">铸</span><span class="mi-main"><span class="mi-name">换取祭坛武器（献 ${cutPct}% 上限）</span>`
        + `<span class="mi-desc">${craftPaid ? '本次祭坛已换取过祭坛武器' : '祭坛专属：' + altarWeaponKinds.map(([, def]) => def.name).join(' / ') + '（仅此处可获得）'}</span></span>`
        + `<span class="mi-price">${craftPaid ? '已完成' : '献祭'}</span></button></div>`;
      if (leave) leave.textContent = (done || maxed) ? '带着血契离开' : '离开';
    }
  }
}
function buyMerchantItem(key) {
  const site = siteEvent;
  if (!site || site.type !== 'merchant' || site.pickMode || state !== 'merchant') return false;
  site.bought = site.bought || {};
  if (site.bought[key]) return false;
  let cost = 0;
  if (key === 'card') cost = merchantCardCost();
  else if (key === 'heal') cost = merchantPrice(SITE_EVENT.healCost);
  else if (key === 'shield') cost = merchantPrice(SITE_EVENT.shieldCost);
  else if (key === 'reroll') cost = merchantRerollCost();
  else if (key === 'hire') cost = merchantHireCost();
  else if (key === 'summon') cost = merchantSummonCost();
  else if (key === 'pet') cost = merchantPetCost();
  else if (key === 'vitality') cost = merchantVitalityCost();
  else return false;
  if (key === 'hire' && merchantHire) return false;
  if (key === 'shield' && shieldBlocked()) return false;
  if (key === 'pet' && !pet) return false;
  if (runCoins < cost) return false;
  runCoins -= cost;
  site.bought[key] = true;
  if (key === 'card') {
    site.cards = pickUpgrades(3);
    site.pickMode = true;
    site.result = '选择一张卡牌';
  } else if (key === 'heal') {
    healAll(SITE_EVENT.healPct);
    site.result = '生命已回复';
  } else if (key === 'shield') {
    const gain = SITE_EVENT.shieldAdd * shieldGainMul();   // V1.70：护盾获取吃 shieldMaxMul；V1.73 愈战愈勇为 0
    squad.shieldMax += gain;
    squad.shield = squad.shieldMax;
    site.result = `护盾上限 +${Math.round(gain)} 并充满`;
  } else if (key === 'reroll') {
    rerollLeft += SITE_EVENT.rerollAdd;
    site.result = '下次升级重掷次数 +1';
  } else if (key === 'hire') {
    merchantHire = { t: WAVE_TIME * SITE_EVENT.hireWaves, next: SITE_EVENT.hireFirst, pulse: 0, x: squad.x - 42, y: squad.y + 12 };
    site.result = '行脚商人开始随行（2 波 / 40 秒）';
  } else if (key === 'summon') {
    // V1.86：召唤契约 —— 随机补一个尚未拥有的召唤物；全拥有则改为召唤物伤害 +15%
    const missing = ['scythe', 'sword', 'lightning'].filter(id => !getSummon(id));
    if (missing.length) {
      const pick = missing[Math.floor(rngWorld() * missing.length) % missing.length];
      addSummon(pick);
      site.result = `获得召唤物：${POWER_DEFS[pick].name}`;
    } else {
      addDamageBonus('summon', 0.15);
      site.result = '召唤共鸣：所有召唤物伤害 +15%';
    }
  } else if (key === 'pet') {
    addDamageBonus('pet', 0.2);
    if (pet) pet.energy = PET_DEV_CFG.chargeMax;
    site.result = '宠物伤害 +20%，技能能量已充满';
  } else if (key === 'vitality') {
    const before = squadMaxHp;
    stats.maxHp *= 1 + SITE_EVENT.vitalityPct;
    refreshSquadPool();
    squadHp = Math.min(squadMaxHp, squadHp + Math.max(0, squadMaxHp - before));
    site.result = `生命上限 +${Math.round(SITE_EVENT.vitalityPct * 100)}%`;
  }
  renderSiteEventPanel();
  sfxPickup();
  return true;
}
function pickMerchantCard(idx) {
  const site = siteEvent;
  if (!site || site.type !== 'merchant' || !site.pickMode || !site.cards || state !== 'merchant') return false;
  const card = site.cards[idx];
  if (!card) return false;
  applyUpgradeCard(card);
  site.pickMode = false;
  site.cards = null;
  site.result = '已获得：' + card.name;
  renderSiteEventPanel();
  sfxLevelup();
  return true;
}
// V1.72 鲜血祭坛：从「尚未订立且不是当前展示」的血契里抽 1 张（用本局种子派生的独立序列，不消耗 world / combat 流）
function altarDrawPact() {
  const site = siteEvent;
  const open = ALTAR_PACTS.filter(p => !altarPactOwned(p.id));
  const others = open.filter(p => !site || p.id !== site.offerId);
  const list = others.length ? others : open;   // 只剩最后一张时允许重复亮出
  if (!list.length) return null;
  const rnd = mulberry32((((runSeed >>> 0) ^ 0x9e3779b9) + Math.imul(wave + 1, 2246822519) + Math.imul((site && site.offerN) || 0, 3266489917)) >>> 0);
  return list[Math.floor(rnd() * list.length)].id;
}
// 献祭：扣 20% 当前最大生命上限（复利：100 → 80 → 64；当前生命同步扣等量，至少留 1 与 1 名小兵）
function altarPayCut() {
  const cut = squadMaxHp * SITE_EVENT.altarCut;
  stats.maxHp *= (1 - SITE_EVENT.altarCut);
  // 先按「扣等量」算好当前生命，再刷新上限并夹到新上限内 ——
  //   若先 refreshSquadPool 会把满血先压到新上限、再扣一次（100 → 80 → 60）
  squadHp = Math.max(1, squadHp - cut);
  refreshSquadPool();
  squadHp = Math.max(1, Math.min(squadMaxHp, squadHp));
  dropSoldiersToFitPool();
  return cut;
}
// V1.73：祭坛更换武器 / 换取祭坛武器（同样是 20% 当前最大生命上限；每次祭坛各限一次）
function altarOpenWeaponMenu(kind) {
  const site = siteEvent;
  if (!site || site.type !== 'altar' || site.pickMode || state !== 'merchant') return false;
  if (kind !== 'swap' && kind !== 'craft') return false;
  site.bought = site.bought || {};
  if (kind === 'swap' && site.bought.swap) return false;
  if (kind === 'craft' && site.bought.craft) return false;
  site.altarMode = kind;
  renderSiteEventPanel();
  return true;
}
function altarClearWeaponBuild(oldType) {
  if (!oldType) return;
  const pre = oldType + '-';
  const evo = 'evo-' + oldType;
  [...appliedIds].forEach(id => {
    if (id.indexOf(pre) === 0 || id === evo || id.indexOf(evo + '-') === 0) appliedIds.delete(id);
  });
  Object.keys(pickCount || {}).forEach(id => { if (id.indexOf(pre) === 0) delete pickCount[id]; });
  if (routePicks) delete routePicks[oldType];
  if (affinity) delete affinity[oldType];
}
function altarSetWeapon(type) {
  const site = siteEvent;
  if (!site || site.type !== 'altar' || site.pickMode || !site.altarMode || state !== 'merchant') return false;
  const def = WEAPON_DEFS[type];
  if (!def) return false;
  const mode = site.altarMode;
  if (mode === 'swap' && def.altarOnly) return false;
  if (mode === 'craft' && !def.altarOnly) return false;
  const key = mode === 'swap' ? 'swap' : 'craft';
  site.bought = site.bought || {};
  if (site.bought[key]) return false;
  const oldType = weapons[0] && weapons[0].type;
  if (oldType === type) return false;
  altarPayCut();
  altarClearWeaponBuild(oldType);
  weapons.length = 0;
  addWeapon(type);
  site.bought[key] = true;
  site.altarMode = '';
  site.result = (key === 'swap' ? '已更换武器：' : '已献祭换取：') + def.name + '（仅保留子弹伤害加成 / 减成）';
  // V1.80：获得祭坛武器演出（横幅 + 光爆 + 粒子 + 震动）
  showBanner(`祭坛武器 · ${def.name}`, 2.2);
  spawnBlast(squad.x, squad.y, 46);
  spawnParticles(squad.x, squad.y, def.color, 28);
  spawnParticles(squad.x, squad.y, '#ffffff', 10);
  shake = Math.min(12, shake + 5);
  renderSiteEventPanel();
  sfxLevelup();
  return true;
}
function altarOpenPacts() {
  const site = siteEvent;
  if (!site || site.type !== 'altar' || site.pickMode || state !== 'merchant') return false;
  site.altarMode = '';
  site.bought = site.bought || {};
  if (site.bought.altar) return false;
  if (altarPactCount() >= ALTAR_PACT_MAX) return false;   // V1.71：每局最多订立 ALTAR_PACT_MAX 张血契
  if (!ALTAR_PACTS.some(p => !altarPactOwned(p.id))) return false;
  site.offerN = site.offerN || 0;
  const id = altarDrawPact();
  if (!id) return false;
  altarPayCut();
  site.bought.altar = true;
  site.offerId = id;
  site.offerN++;
  site.pickMode = true;
  site.result = '血契已开启：收下 / 放弃 / 重抽';
  renderSiteEventPanel();
  sfxExplode();
  return true;
}
// 重抽：再扣 20% 当前最大生命上限，换一张（尽量不与当前重复）
function altarRerollPact() {
  const site = siteEvent;
  if (!site || site.type !== 'altar' || !site.pickMode || state !== 'merchant') return false;
  const open = ALTAR_PACTS.filter(p => !altarPactOwned(p.id));
  if (open.length <= 1) return false;   // 没有别的血契可换了
  altarPayCut();
  site.offerN = (site.offerN || 0) + 1;
  site.offerId = altarDrawPact();
  site.result = `重抽：再献 ${Math.round(SITE_EVENT.altarCut * 100)}% 最大生命上限`;
  renderSiteEventPanel();
  sfxExplode();
  return true;
}
// 放弃：已献出的生命不返还，离开挑选（祭坛随之平息）
function altarGiveUp() {
  const site = siteEvent;
  if (!site || site.type !== 'altar' || !site.pickMode || state !== 'merchant') return false;
  const def = ALTAR_PACTS.find(p => p.id === site.offerId);
  site.pickMode = false;
  site.offerId = null;
  site.result = `已放弃血契${def ? '「' + def.name + '」' : ''}（已献出的生命不返还）`;
  renderSiteEventPanel();
  return true;
}
function chooseAltarPact(id) {
  const site = siteEvent;
  if (!site || site.type !== 'altar' || !site.pickMode || state !== 'merchant') return false;
  const targetId = site.offerId || id;
  if (site.offerId && id && id !== site.offerId) return false;   // V1.72：只能收下当前亮出的那一张
  const def = ALTAR_PACTS.find(p => p.id === targetId);
  if (!def || altarPactOwned(def.id)) return false;
  const pid = def.id;
  squad.altarPacts = squad.altarPacts || {};
  squad.altarPacts[pid] = true;
  if (pid === 'lastStand') {
    stats.moveSpeed *= 0.8;             // 副作用：移速 -20%（V1.91：-30% → -20%；另两项在触发时生效：清盾 / 3 秒不回盾、1.5 秒禁疗）
  } else if (pid === 'bloodrage') {
    stats.damageTaken *= 1.2;           // 副作用：受到的所有伤害 +20%（V1.91：+25% → +20%）
    stats.healMul *= 0.75;              // 副作用：治疗效果 -25%（V1.91：-35% → -25%）
    stats.pickupRange *= 0.7;           // 副作用：拾取范围 -30%（V1.91：-40% → -30%）
  } else if (pid === 'glasscannon') {
    stats.gunDamageMul *= 1.6;          // 效果：枪械（武器子弹）伤害 +60%（V1.91：+80% → +60%）
    stats.maxHp *= 0.85;                // 副作用：最大生命上限 -15%（V1.91：-20% → -15%）
    refreshSquadPool();
    squadHp = Math.max(1, Math.min(squadHp, squadMaxHp));
    dropSoldiersToFitPool();
    stats.damageTaken *= 1.08;          // 副作用：受到的所有伤害 +8%（V1.91：+10% → +8%）
    stats.moveSpeed *= 0.95;            // 副作用：移速 -5%（V1.91：-10% → -5%）
    stats.shieldRegenMul *= 0.75;       // 副作用：护盾恢复速度 -25%（V1.91：-35% → -25%）
  } else if (pid === 'grit') {
    // V1.73 愈战愈勇：血越少伤害越高见 altarDamageMul()；代价改为易伤体质 + 无法获得护盾 / 无敌时间
    stats.damageTaken *= 1 + GRIT_PACT.vuln;   // 易伤体质：受到伤害 +15%（V1.91：+20% → +15%）
    stats.shieldMaxMul = 0;                    // 全局护盾 -100%：无法再获得护盾
    stats.invulnDuration = 0;                  // 无法获得无敌时间
    squad.shieldMax = 0;
    squad.shield = 0;
    squad.shieldRegenTimer = 0;
    squad.invulnT = 0;
    squad.invulnCdT = 0;
  } else if (pid === 'bloodbond') {
    // V1.73 饮血体质：最大生命 -25%（V1.91：-33% → -25%），额外吸血 +10%；渴血 / 虚弱计时在 updatePlayerCombat 推进
    stats.maxHp *= BLOODBOND_PACT.hpMul;
    refreshSquadPool();
    squadHp = Math.max(1, Math.min(squadHp, squadMaxHp));
    dropSoldiersToFitPool();
    stats.lifesteal = (stats.lifesteal || 0) + BLOODBOND_PACT.leech;
    squad.thirstT = 0; squad.thirstCd = 0; squad.weakT = 0;
  } else if (pid === 'beastmaster') {
    // V1.86 兽王誓约：召唤物伤害 +30%（V1.91：+40% → +30%），武器伤害 -20%（同类加算区，带地板保护）
    addDamageBonus('summon', 0.3);
    addDamageBonus('bullet', -0.2);
  } else if (pid === 'pack') {
    // V1.86 兽群血契：宠物伤害 +30%（V1.91：+40% → +30%）、宠物技能冷却 -10%（V1.91：-15% → -10%）；最大生命 -15%
    addDamageBonus('pet', 0.3);
    if (pet && pet.skills) Object.values(pet.skills).forEach(s => { s.cdMul = Math.max(0.25, (s.cdMul || 1) * 0.9); });
    stats.maxHp *= 0.85;
    refreshSquadPool();
    squadHp = Math.max(1, Math.min(squadHp, squadMaxHp));
    dropSoldiersToFitPool();
  } else if (pid === 'bramble') {
    // V1.86 荆棘血契：反伤 45%（V1.91：60% → 45%）；治疗 -25%、最大生命 -10%
    stats.thorns = (stats.thorns || 0) + 0.45;
    stats.healMul *= 0.75;
    stats.maxHp *= 0.9;
    refreshSquadPool();
    squadHp = Math.max(1, Math.min(squadHp, squadMaxHp));
    dropSoldiersToFitPool();
  }
  site.pickMode = false;
  site.offerId = null;
  site.result = `已订立血契：${def.name}（${def.side}）`;
  site.rewardName = def.name;
  showBanner(`鲜血祭坛 · 订立血契「${def.name}」`, 2.4);
  renderSiteEventPanel();
  sfxLevelup();
  return true;
}
// V1.69 血契「背水一战」：致命伤害触发 0.8s 锁血 + 击退周围敌人 + 全局伤害 +40%（V1.71：本局仅一次；V1.91：+60% → +40%）
function lastStandBurst(s) {
  spawnBlast(s.x, s.y, LAST_STAND.radius * 0.75);
  spawnParticles(s.x, s.y, '#ff6b6b', 32);
  shake = Math.min(15, shake + 10);
  for (const e of enemies) {
    if (e.dead) continue;
    const dx = e.x - s.x, dy = e.y - s.y, d = Math.hypot(dx, dy) || 1;
    if (d > LAST_STAND.radius + e.r) continue;
    const boss = e.type === 'boss';
    const kb = boss ? LAST_STAND.bossKnock : LAST_STAND.knock;
    e.kbx = (dx / d) * kb;
    e.kby = (dy / d) * kb;
    e.kbT = boss ? 0.7 : 1;
  }
}
function triggerLastStand(s) {
  squadHp = 1;
  squad.lastStandUsed = true;          // V1.71：本局仅可触发一次（一次性保命）
  squad.lastStandT = LAST_STAND.dur;
  // V1.70 副作用：触发瞬间清空护盾，4 秒内不回复护盾；触发后 2 秒内无法回复生命
  squad.shield = 0;
  squad.shieldRegenTimer = shieldRegenDelay();
  squad.noShieldT = LAST_STAND.shieldLock;
  squad.noHealT = LAST_STAND.healLock;
  dropSoldiersToFitPool();     // 1 血 → 只留 1 名小兵（与血池口径一致）
  squadHp = 1;
  lastStandBurst(s);
  spawnFloatText(s.x, s.y - bodyR() - 22, '背水一战！', '#ff6b6b');
  showBanner(`背水一战 · 锁血 ${LAST_STAND.dur} 秒 · 全局伤害 +${Math.round((LAST_STAND.dmgMul - 1) * 100)}%（本局仅一次）`, 1.6);
  sfxExplode();
  return true;
}
// 全局伤害乘区：血契「狂血 / 愈战愈勇 / 赏金猎人」与背水一战期间的增伤（玻璃大炮只作用于枪械，见 fireWeapon）
// V1.91 血契全局伤害整体下调：狂血 1.5→1.3、愈战愈勇 perMissing 1.2→0.8（空血 ×2.2→×1.8）、背水一战 1.6→1.4、赏金猎人每 500→每 1000 金币 +1%
function altarDamageMul() {
  const p = (squad && squad.altarPacts) || {};
  let m = 1;
  if (p.bloodrage) m *= 1.3;
  if (p.grit) {
    // V1.73 愈战愈勇：移除满血 -20%；满血 ×1.0，生命每损失 1% 额外 +0.8%（V1.91：空血 ×1.8）
    const ratio = squadMaxHp > 0 ? Math.max(0, Math.min(1, squadHp / squadMaxHp)) : 1;
    m *= GRIT_PACT.base + GRIT_PACT.perMissing * (1 - ratio);
  }
  if (p.bounty) m *= 1 + bountyDmgBonus();   // 赏金猎人：本局每累计 1000 金币 +1% 全局伤害（V1.91：500 → 1000）
  if ((squad.lastStandT || 0) > 0) m *= LAST_STAND.dmgMul;
  return m;
}
function onMerchantAction(act, idx, pact, weapon) {
  if (state !== 'merchant') return false;
  if (act === 'pickcard') return pickMerchantCard(idx);
  if (act === 'pickpact') return chooseAltarPact(pact);
  if (act === 'rerollpact') return altarRerollPact();
  if (act === 'giveupact') return altarGiveUp();
  if (act === 'altar') return altarOpenPacts();
  if (act === 'swapmenu') return altarOpenWeaponMenu('swap');
  if (act === 'craftmenu') return altarOpenWeaponMenu('craft');
  if (act === 'pickweapon') return altarSetWeapon(weapon);
  if (act === 'altarbak') { if (siteEvent) { siteEvent.altarMode = ''; renderSiteEventPanel(); } return true; }
  return buyMerchantItem(act);
}
function applyMerchantSupply(kind) {
  const h = merchantHire;
  if (!h) return;
  if (kind === 0) {
    healAll(SITE_EVENT.supplyHeal);
    spawnFloatText(h.x, h.y - 26, '生命 +' + Math.round(SITE_EVENT.supplyHeal * 100) + '%', HEAL_COLOR);
  } else if (kind === 1) {
    if (squad.shieldMax > 0) {
      squad.shield = Math.min(squad.shieldMax, squad.shield + SITE_EVENT.supplyShield * ringHealMul());
      spawnFloatText(h.x, h.y - 26, '护盾 +' + SITE_EVENT.supplyShield, '#8fe0ff');
    } else {
      healAll(SITE_EVENT.supplyHeal * 0.7);
      spawnFloatText(h.x, h.y - 26, '生命 +' + Math.round(SITE_EVENT.supplyHeal * 70) + '%', HEAL_COLOR);
    }
  } else if (kind === 2) {
    const gain = SITE_EVENT.supplyXpBase + level * 2;
    collectXp(gain);
    spawnFloatText(h.x, h.y - 26, '经验 +' + gain, '#b5d4ff');
  } else {
    gainCoins(SITE_EVENT.supplyCoin);
    spawnFloatText(h.x, h.y - 26, '+' + SITE_EVENT.supplyCoin + ' 金币', '#ffd54f');
  }
  spawnParticles(h.x, h.y - 10, '#ffd54f', 6);
  sfxPickup();
}
function updateMerchantHire(dt) {
  if (!merchantHire) return;
  const h = merchantHire;
  h.t -= dt;
  const tx = squad.x - 40 + Math.sin(gameTime * 2.2) * 4;
  const ty = squad.y + 12 + Math.cos(gameTime * 2.8) * 4;
  const k = Math.min(1, dt * 6);
  h.x += (tx - h.x) * k;
  h.y += (ty - h.y) * k;
  h.next -= dt;
  if (h.next <= 0) {
    h.next = SITE_EVENT.hirePulse;
    applyMerchantSupply(h.pulse % 4);
    h.pulse++;
  }
  if (h.t <= 0) {
    spawnFloatText(h.x, h.y - 26, '行脚商人离开了', '#ffd54f');
    merchantHire = null;
  }
}
// 地面事件点（行脚商人 / 鲜血祭坛）
function drawSiteEvent() {
  if (!siteEvent) return;
  const s = siteEvent, t = gameTime;
  const isM = s.type === 'merchant';
  const main = isM ? '#ffd166' : '#ff6b6b';
  const glow = isM ? 'rgba(255,209,102,' : 'rgba(255,96,96,';
  const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
  ctx.save();
  // 范围圈：底色光晕 + 旋转虚线圆 + 剩余存在时间弧（ttl 归零 / 打开面板时不画）
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.r * 1.9);
  g.addColorStop(0, glow + (0.20 + 0.08 * pulse).toFixed(3) + ')');
  g.addColorStop(1, glow + '0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 1.9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = glow + (0.55 + 0.30 * pulse).toFixed(3) + ')';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -t * 16;
  ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  const ttlK = Math.max(0, Math.min(1, (s.ttl || 0) / SITE_EVENT.ttl));
  if (ttlK > 0) {
    ctx.strokeStyle = glow + '0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ttlK); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  // 地面阴影
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(s.x, s.y + 13, isM ? 25 : 31, isM ? 8 : 11, 0, 0, Math.PI * 2); ctx.fill();
  if (isM) {
    // 小摊位：布篷 + 柜台 + 兜帽商人 + 金币牌
    ctx.fillStyle = '#d9a441'; ctx.strokeStyle = '#4a3214'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(s.x - 28, s.y - 10); ctx.lineTo(s.x, s.y - 34); ctx.lineTo(s.x + 28, s.y - 10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#b23a3a';
    ctx.beginPath(); ctx.moveTo(s.x - 10, s.y - 23); ctx.lineTo(s.x, s.y - 34); ctx.lineTo(s.x + 10, s.y - 23); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6b4a26'; ctx.strokeStyle = '#2c1d0d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(s.x - 22, s.y - 10, 44, 14, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a3768';
    ctx.beginPath(); ctx.arc(s.x, s.y - 12, 7, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe8b0'; ctx.beginPath(); ctx.arc(s.x, s.y - 9, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(s.x + 15, s.y - 4, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7a5412'; ctx.lineWidth = 1.2; ctx.stroke();
  } else {
    // ===== V1.70 美术：鲜血祭坛 =====
    // 地面血阵（两层椭圆环 + 旋转符文点 + 放射血丝）
    const cx = s.x, cy = s.y;
    ctx.save();
    ctx.translate(cx, cy + 9);
    ctx.strokeStyle = `rgba(255,92,92,${(0.34 + 0.16 * pulse).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 36, 16, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(255,150,140,${(0.42 + 0.20 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]);
    ctx.lineDashOffset = t * 14;
    ctx.beginPath(); ctx.ellipse(0, 0, 28, 12, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + t * 0.35;
      const rx = Math.cos(a) * 36, ry = Math.sin(a) * 16;
      ctx.strokeStyle = `rgba(255,90,90,${(0.20 + 0.10 * pulse).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 6); ctx.lineTo(rx, ry); ctx.stroke();
      ctx.fillStyle = `rgba(255,176,150,${(0.45 + 0.35 * pulse).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(rx, ry, 1.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 阶梯石台（底层 / 中层 / 顶层 + 台面血槽）
    ctx.strokeStyle = '#170d10'; ctx.lineWidth = 2;
    ctx.fillStyle = '#2e2226';
    ctx.beginPath(); ctx.roundRect(cx - 27, cy - 2, 54, 16, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#402b31';
    ctx.beginPath(); ctx.roundRect(cx - 22, cy - 9, 44, 15, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5a3a42';
    ctx.beginPath(); ctx.roundRect(cx - 18, cy - 15, 36, 11, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6a1420';
    ctx.beginPath(); ctx.roundRect(cx - 3, cy - 8, 6, 22, 3); ctx.fill();
    ctx.fillStyle = `rgba(255,86,96,${(0.50 + 0.30 * pulse).toFixed(3)})`;
    ctx.beginPath(); ctx.roundRect(cx - 1.5, cy - 7, 3, 19, 1.5); ctx.fill();
    // 顶部血池（暗红液面 + 脉冲高光 + 气泡）
    ctx.fillStyle = '#3c2026'; ctx.strokeStyle = '#170d10'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(cx, cy - 14, 15, 6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7c1826';
    ctx.beginPath(); ctx.ellipse(cx, cy - 14, 12, 4.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(255,120,120,${(0.55 + 0.30 * pulse).toFixed(3)})`;
    ctx.beginPath(); ctx.ellipse(cx, cy - 15, 8 + pulse, 2.4, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.9 + i / 3) % 1;
      ctx.fillStyle = `rgba(255,170,160,${(0.70 * (1 - ph)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(cx - 6 + i * 6, cy - 14 - ph * 3, 1 + ph * 1.2, 0, Math.PI * 2); ctx.fill();
    }
    // 悬浮血晶：外晕 + 菱形切面（左暗 / 中亮 / 右中）+ 高光
    const oy = Math.sin(t * 2.4) * 3;
    const ky = cy - 33 + oy;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cg = ctx.createRadialGradient(cx, ky, 1, cx, ky, 26);
    cg.addColorStop(0, `rgba(255,90,96,${(0.34 + 0.16 * pulse).toFixed(3)})`);
    cg.addColorStop(1, 'rgba(255,90,96,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(cx, ky, 26, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, ky - 15); ctx.lineTo(cx + 9, ky - 1); ctx.lineTo(cx, ky + 15); ctx.lineTo(cx - 9, ky - 1);
    ctx.closePath();
    ctx.fillStyle = '#c22a3a'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, ky - 15); ctx.lineTo(cx, ky + 15); ctx.lineTo(cx - 9, ky - 1); ctx.closePath();
    ctx.fillStyle = '#8a1a2a'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, ky - 15); ctx.lineTo(cx + 3.5, ky - 1); ctx.lineTo(cx, ky + 15); ctx.lineTo(cx - 1.5, ky - 1); ctx.closePath();
    ctx.fillStyle = '#ff7a7a'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - 3, ky - 10); ctx.lineTo(cx, ky - 15); ctx.lineTo(cx + 1, ky - 8); ctx.closePath();
    ctx.fillStyle = `rgba(255,235,235,${(0.70 + 0.25 * pulse).toFixed(3)})`; ctx.fill();
    ctx.strokeStyle = '#ffe0e0'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, ky - 15); ctx.lineTo(cx + 9, ky - 1); ctx.lineTo(cx, ky + 15); ctx.lineTo(cx - 9, ky - 1);
    ctx.closePath(); ctx.stroke();
    // 倾斜轨道环 + 3 颗环绕血珠
    const orb = t * 1.8;
    ctx.strokeStyle = `rgba(255,140,140,${(0.35 + 0.20 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(cx, ky + 2, 19, 6, -0.35, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = orb + i * Math.PI * 2 / 3;
      const px = Math.cos(a) * 19, py = Math.sin(a) * 6;
      const rx = cx + px * Math.cos(-0.35) - py * Math.sin(-0.35);
      const ry = ky + 2 + px * Math.sin(-0.35) + py * Math.cos(-0.35);
      ctx.fillStyle = `rgba(255,${90 + Math.round(60 * (0.5 + 0.5 * Math.sin(a)))},96,0.9)`;
      ctx.beginPath(); ctx.arc(rx, ry, Math.sin(a) > 0 ? 2.4 : 1.8, 0, Math.PI * 2); ctx.fill();
    }
    // 升腾血雾 / 余烬（确定性相位，越往上越淡）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const k = (t * 0.42 + i / 6) % 1;
      const ex = cx + Math.sin(t * 2.1 + i * 1.9) * (4 + k * 9);
      const ey = cy - 16 - k * 46;
      ctx.fillStyle = `rgba(255,110,90,${(0.55 * (1 - k)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(ex, ey, 1.8 - k * 0.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 台前滴血（循环下落）
    const dk = (t * 0.7) % 1;
    ctx.fillStyle = `rgba(255,70,80,${(0.85 * (1 - dk)).toFixed(3)})`;
    ctx.beginPath(); ctx.ellipse(cx, cy + 5 + dk * 15, 2, 2.8, 0, 0, Math.PI * 2); ctx.fill();
  }
  // 标签
  ctx.textAlign = 'center'; ctx.font = 'bold 11px "Microsoft YaHei", sans-serif';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  const label = isM ? '行脚商人' : '鲜血祭坛';
  const sub = isM ? '靠近交易' : '靠近查看';
  const labelY = isM ? s.y - 46 : s.y - 60;
  ctx.strokeText(label, s.x, labelY); ctx.fillStyle = main; ctx.fillText(label, s.x, labelY);
  ctx.font = '9px "Microsoft YaHei", sans-serif'; ctx.lineWidth = 2.5;
  ctx.strokeText(sub, s.x, s.y + 40); ctx.fillStyle = '#e6ead9'; ctx.fillText(sub, s.x, s.y + 40);
  // V1.72：最后 10 秒在名牌下方闪烁剩余秒数
  if (s.ttl > 0 && s.ttl <= 10) {
    const rt = `剩余 ${Math.ceil(s.ttl)} 秒`;
    ctx.font = 'bold 9px "Microsoft YaHei", sans-serif'; ctx.lineWidth = 2.5;
    ctx.strokeText(rt, s.x, s.y + 54);
    ctx.fillStyle = pulse > 0.5 ? '#ff8f8f' : '#ffd0c8';
    ctx.fillText(rt, s.x, s.y + 54);
  }
  ctx.restore();
}
// V1.72：事件点在视野外时，屏幕边缘给方向箭头 + 名称 + 距离 + 剩余时间（纯表现、只读世界）
function drawSiteEventHint() {
  if (!siteEvent || state !== 'playing') return;
  const s = siteEvent;
  const px0 = (s.x - camera.x) * ZOOM, py0 = (s.y - camera.y) * ZOOM;
  if (px0 > 22 && px0 < W - 22 && py0 > 22 && py0 < H - 22) return;   // 已在视野内：地面名牌 + 倒计时弧足够
  const mx = 34, my = 78;
  const ox = W / 2, oy = H / 2;
  let dx = px0 - ox, dy = py0 - oy;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const tx = ux !== 0 ? (ux > 0 ? (W - mx - ox) / ux : (mx - ox) / ux) : Infinity;
  const ty = uy !== 0 ? (uy > 0 ? (H - my - oy) / uy : (my - oy) / uy) : Infinity;
  const k = Math.min(Math.abs(tx), Math.abs(ty));
  const px = ox + ux * k, py = oy + uy * k;
  const isM = s.type === 'merchant';
  const main = isM ? '#ffd166' : '#ff6b6b';
  const pulse = 0.5 + 0.5 * Math.sin(gameTime * 5);
  const r = 17 + pulse * 2;
  ctx.save();
  // 箭头与圆形徽章（朝向事件点）
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(Math.atan2(uy, ux));
  ctx.fillStyle = 'rgba(14,19,17,0.84)';
  ctx.strokeStyle = main;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = main;
  ctx.beginPath(); ctx.moveTo(r + 12, 0); ctx.lineTo(r + 2, -6.5); ctx.lineTo(r + 2, 6.5); ctx.closePath(); ctx.fill();
  if (isM) {   // 小摊篷
    ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(0, -7); ctx.lineTo(8, 5); ctx.closePath(); ctx.fill();
  } else {     // 血滴
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.bezierCurveTo(6, -1, 6, 5, 0, 6); ctx.bezierCurveTo(-6, 5, -6, -1, 0, -8); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // 文字：名称 + 距离 + 剩余秒数
  if (!squad) { ctx.restore(); return; }
  const dist = Math.round(Math.hypot(s.x - squad.x, s.y - squad.y));
  const label = `${isM ? '行脚商人' : '鲜血祭坛'} ${dist}px${s.ttl > 0 ? ' · ' + Math.ceil(s.ttl) + 's' : ''}`;
  ctx.font = 'bold 11px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  const labW = ctx.measureText(label).width + 16;
  const lx = Math.max(labW / 2 + 6, Math.min(W - labW / 2 - 6, px));
  const ly = Math.max(16, Math.min(H - 14, py + (uy >= 0 ? 34 : -34)));
  ctx.fillStyle = 'rgba(12,16,14,0.80)';
  ctx.beginPath(); ctx.roundRect(lx - labW / 2, ly - 11, labW, 21, 10); ctx.fill();
  ctx.fillStyle = main;
  ctx.fillText(label, lx, ly + 4);
  ctx.restore();
}
// 雇佣商人随行（小兜帽 + 金币 + 剩余时间弧）
function drawMerchantHire() {
  if (!merchantHire) return;
  const h = merchantHire;
  const bob = Math.sin(gameTime * 3) * 2;
  const x = h.x, y = h.y + bob;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(h.x, h.y + 12, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a3768'; ctx.strokeStyle = '#1d1628'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(x, y + 2, 10, 12, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#6d55a3';
  ctx.beginPath(); ctx.arc(x, y - 8, 7, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffe8b0'; ctx.beginPath(); ctx.arc(x, y - 5, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(x + 11, y + 1, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#7a5412'; ctx.lineWidth = 1.2; ctx.stroke();
  const total = WAVE_TIME * SITE_EVENT.hireWaves;
  const k = Math.max(0, Math.min(1, h.t / total));
  ctx.strokeStyle = 'rgba(255,209,102,0.75)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(h.x, h.y, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
  ctx.restore();
}
