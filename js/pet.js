// ==================== 局外养成 · 宠物（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：宠物养成数据与结算（petDev / 选技能 / 天赋 / 加成汇总 petBonus / 升星 / 合成 / 孵蛋 hatchEgg）、
//      宠物页三级视图（宠物台 → 候选 → 铁砧养成：renderPetDev 等）与宠物蛋孵化界面（startHatch / drawEggStage 等）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：宠物数值 / 技能表 / 蛋配置在 js/data.js；宠物模型绘制（drawPetModel 等）仍在 js/game.js；
//      新养成规则放 petBonus / 对应动作函数，新孵化交互放 renderEggChips / startHatch。

// 升到下一级所需熟练度
function petExpNeed(lv) { return 30 + (lv - 1) * 15; }

// 该宠物当前的能量碎片（未拥有时用于合成；已拥有时用于升星）
function petEnergyOf(id) { return petDev(id).energy || 0; }

function petAffixPool(id) {
  const elem = (PET_DEFS[id] || {}).elem;
  return Object.keys(PET_AFFIXES).filter(a => !PET_AFFIXES[a].elem || PET_AFFIXES[a].elem === elem);
}

// ==================== 宠物养成：数据与结算 ====================
function petDev(id) {
  if (!meta.petDev) meta.petDev = {};
  if (!meta.petDev[id]) meta.petDev[id] = { lv: 1, exp: 0, energy: 0, star: 1, affixes: [], talents: {}, skillPick: null };
  if (meta.petDev[id].energy === undefined) meta.petDev[id].energy = 0;
  if (meta.petDev[id].skillPick === undefined) meta.petDev[id].skillPick = null;
  return meta.petDev[id];
}

// V1.54：宠物技能改为局外选择 —— 选定的技能进入对局后以一张「解锁卡」出现，抽中才解锁。
// 未选择时默认第一个技能（保证任何老存档也能正常开局）。
function petChosenSkill(id) {
  const skills = PET_SKILLS[id] || [];
  const cur = petDev(id).skillPick;
  return skills.some(sk => sk.id === cur) ? cur : (skills[0] ? skills[0].id : null);
}

function choosePetSkill(id, skillId) {
  if (!PET_SKILLS[id]) return;
  if (!(PET_SKILLS[id] || []).some(sk => sk.id === skillId)) return;
  const d = petDev(id);
  if (d.skillPick === skillId) return;
  d.skillPick = skillId;
  saveMeta();
  renderMenu(true);      // 就地刷新：选完技能留在宠物养成页
}

// 熟练度 → 升级（返回升了几级）
function gainPetExp(id, amount) {
  const d = petDev(id);
  if (!(amount > 0)) return 0;
  let up = 0;
  d.exp += amount;
  while (d.lv < PET_DEV_CFG.lvMax && d.exp >= petExpNeed(d.lv)) {
    d.exp -= petExpNeed(d.lv);
    d.lv++;
    up++;
  }
  if (d.lv >= PET_DEV_CFG.lvMax) d.exp = 0;
  return up;
}

// 天赋点：每 2 级 1 点
function petTalentTotal(d) { return Math.floor((d.lv - 1) / 2); }
function petTalentUsed(d) { return Object.values(d.talents || {}).reduce((s, v) => s + v, 0); }
function petTalentFree(d) { return petTalentTotal(d) - petTalentUsed(d); }

function addPetTalent(id, branchId) {
  const d = petDev(id);
  const br = (PET_TREES[id] || []).find(x => x.id === branchId);
  if (!br) return;
  if (d.lv < (br.reqLv || 1)) return;                    // 等级没到，不能投（技能节点有等级前置）
  if ((d.talents[br.id] || 0) >= br.max) return;
  if (petTalentFree(d) <= 0) return;
  d.talents[br.id] = (d.talents[br.id] || 0) + 1;
  saveMeta();
  renderMenu(true);      // 就地刷新：加点后留在宠物养成页
}

// 局外加成汇总：等级 + 升星 + 天赋树（普攻强化 + 技能节点）+ 词条
function petBonus(id) {
  const d = petDev(id);
  // V1.91：后续升级数值大幅上调 —— 等级伤害 +2%→+3%/级、攻速 每 3 级 +3%→+5%；星级伤害 +6%→+10%/星；基础强化节点 +6%/+5% → +10%/+8%
  const b = {
    dmgMul: (1 + 0.03 * (d.lv - 1)) * (1 + 0.10 * (d.star - 1)),
    rateMul: 1 + 0.05 * Math.floor((d.lv - 1) / 3),
    extraShots: 0, rangeMul: 1, hitHeal: 0, killShield: 0, burnMul: 1, burnTimeMul: 1, igniteSpread: false,
    skillCdMul: 1, stunMul: 1, slowTimeMul: 1, freezeTimeMul: 1,
    skills: {},                                          // 已解锁技能：id → { lv, cdMul, power }
  };
  const atk = d.talents.atk || 0;
  if (atk > 0) { b.dmgMul *= 1 + 0.10 * atk; b.rateMul *= 1 + 0.08 * atk; }
  (PET_SKILLS[id] || []).forEach(sk => {
    const p = d.talents[sk.id] || 0;                     // 0 点 = 该技能没有专精加成（技能本体在局内三选一）
    b.skills[sk.id] = {
      lv: p,
      cdMul: Math.max(0.35, 1 - PET_DEV_CFG.cdPerPoint * p),
      power: 1 + PET_DEV_CFG.powerPerPoint * p,
      rangeMul: 1 + PET_DEV_CFG.rangePerPoint * p,
    };
  });
  (d.affixes || []).forEach(a => { if (PET_AFFIXES[a]) PET_AFFIXES[a].apply(b); });
  Object.values(b.skills).forEach(s => { s.cdMul = Math.max(0.35, s.cdMul * b.skillCdMul); });
  return b;
}

// 升星：消耗该宠物的能量碎片（10/星），3★ / 5★ 各解锁一个随机词条
function starUpPet(id) {
  const d = petDev(id);
  if (d.star >= PET_DEV_CFG.starMax || d.energy < PET_DEV_CFG.shardPerStar) return;
  d.energy -= PET_DEV_CFG.shardPerStar;
  d.star++;
  if (d.star === 3 || d.star === 5) {
    const pool = petAffixPool(id).filter(a => !d.affixes.includes(a));
    if (pool.length) d.affixes.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  saveMeta();
  renderMenu(true);      // 就地刷新：升星后留在宠物养成页
}

// 合成（V1.28）：能量碎片攒满 PET_ENERGY_NEED 就能把该宠物直接合成出来
function synthesizePet(id) {
  if (!PET_DEFS[id]) return false;
  if (meta.unlocked.pets.includes(id)) return false;
  const d = petDev(id);
  if (d.energy < PET_ENERGY_NEED) return false;
  d.energy -= PET_ENERGY_NEED;
  meta.unlocked.pets.push(id);
  if (!meta.equipped.pet || meta.equipped.pet === 'none') meta.equipped.pet = id;   // 第一只自动出战
  saveMeta();
  renderMenu(true);      // 就地刷新：合成后留在宠物页
  return true;
}

// 孵蛋（V1.28）：扣金币 → 决定「直接孵出」还是「给能量碎片」→ 存档。返回结果给开蛋动画用，本身不改 UI。
//   fixed  ：指定蛋，目标就是它；已拥有时一定只给能量（拿去升星）
//   random ：普通蛋，目标 = 还没合成的宠物里能量最高的那只（并列随机），保证进度会收敛到「攒满一只」
function eggTarget(egg) {
  if (egg.pet) return egg.pet;
  const all = Object.keys(PET_DEFS);
  const missing = all.filter(id => !meta.unlocked.pets.includes(id));
  const from = missing.length ? missing : all;
  let best = -Infinity, pool = [];
  from.forEach(id => {
    const e = petDev(id).energy;
    if (e > best) { best = e; pool = [id]; } else if (e === best) pool.push(id);
  });
  return pool[Math.floor(Math.random() * pool.length)];
}

function hatchEgg(eggId) {
  const egg = EGGS[eggId];
  if (!egg) return null;
  if (meta.coins < egg.cost) return { ok: false, reason: 'coins', egg: eggId };
  const pet = eggTarget(egg);
  const owned = meta.unlocked.pets.includes(pet);
  const key = egg.pet ? 'fixed' : 'random';
  meta.coins -= egg.cost;
  meta.eggs.opened = (meta.eggs.opened || 0) + 1;
  let energy = 0, newPet = false;
  if (!owned && Math.random() < EGG_DIRECT[key]) {
    meta.unlocked.pets.push(pet);
    newPet = true;
  } else {
    const [lo, hi] = EGG_ENERGY[key];
    energy = lo + Math.floor(Math.random() * (hi - lo + 1));
    petDev(pet).energy += energy;
  }
  if (!meta.equipped.pet || meta.equipped.pet === 'none') meta.equipped.pet = pet;   // 第一只自动出战
  saveMeta();
  return {
    ok: true, egg: eggId, pet, newPet, energy,
    name: PET_DEFS[pet].name, elem: PET_DEFS[pet].elem, energyName: PET_ENERGY[pet],
    total: petDev(pet).energy, need: PET_ENERGY_NEED,
    star: petDev(pet).star, lv: petDev(pet).lv, coins: meta.coins,
  };
}

// ==================== 宠物页（V1.35：宠物台 → 挑选宠物 → 铁砧养成 三级视图） ====================
let petLv = 'stage';        // stage | list | anvil | egg
const PET_BACK_TO = { list: 'stage', anvil: 'list', egg: 'stage' };

const PET_SLOT_ICON = '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="13.6" rx="5.6" ry="7.4"/><circle cx="5.6" cy="8" r="2.6"/><circle cx="18.4" cy="8" r="2.6"/></svg>';
const EGG_SLOT_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3c3.6 0 6.4 4.6 6.4 8.9 0 4-2.9 7.1-6.4 7.1s-6.4-3.1-6.4-7.1C5.6 7.6 8.4 3 12 3z"/><path d="M9.4 12.4l2.6 2.4 2.6-2.4"/></svg>';

// 宠物台上的两个栏位：出战宠物 / 孵化龙蛋
function petSlotCard() {
  const id = meta.equipped.pet;
  const def = PET_DEFS[id];
  return `<button class="gear-slot${def ? '' : ' empty'}" data-nav="list" type="button">`
    + `<span class="gear-slot-ico">${PET_SLOT_ICON}</span>`
    + `<span class="gear-slot-kind">出战宠物</span>`
    + `<span class="gear-slot-item">${def ? def.name : '未出战'}</span>`
    + (def ? `<span class="gear-slot-affix">Lv.${petDev(id).lv} · ${'★'.repeat(petDev(id).star) || '☆'}</span>` : '')
    + `</button>`;
}

function petEggCard() {
  return `<button class="gear-slot" data-nav="egg" type="button">`
    + `<span class="gear-slot-ico">${EGG_SLOT_ICON}</span>`
    + `<span class="gear-slot-kind">龙蛋</span>`
    + `<span class="gear-slot-item">孵化</span>`
    + `</button>`;
}

// 宠物选择卡（V1.75 重做）：头像 + 名字 + 元素标签 + 等级星级 / 合成进度 + 技能一览 + 直接出战
function petSelectCards(allIds) {
  return allIds.map(id => {
    const def = PET_DEFS[id];
    const own = isUnlocked('pets', id);
    const dd = petDev(id);
    const st = petStage(dd);
    const eq = meta.equipped.pet === id;
    const cls = ['pet-card'];
    if (id === petPreviewSel) cls.push('cur');
    if (eq) cls.push('on');
    if (!own) cls.push('locked');
    const elemName = PET_ELEM_TAG[def.elem] || '';
    const skills = (PET_SKILLS[id] || []).map(sk => sk.name).join(' · ');
    const sub = own ? `Lv.${dd.lv} · ${'★'.repeat(dd.star)}` : `${PET_ENERGY[id]} ${dd.energy}/${PET_ENERGY_NEED}`;
    const deploy = own
      ? `<button class="item-btn pet-card-btn${eq ? ' equipped' : ''}" data-act="equip" data-cat="pets" data-key="pet" data-id="${eq ? 'none' : id}"${eq ? ' disabled' : ''}>${eq ? '已出战' : '设为出战'}</button>`
      : `<button class="item-btn pet-card-btn locked" disabled>未合成</button>`;
    return `<div class="${cls.join(' ')}">
      <button class="pet-card-main" data-nav="pet" data-id="${id}" type="button">
        <canvas class="pet-slot-face" data-pet="${id}"></canvas>
        <span class="pet-card-title"><span class="pet-slot-name">${def.name}</span><span class="pet-elem pet-elem-${def.elem}">${elemName}</span></span>
        <span class="pet-slot-sub">${sub}</span>
        <span class="pet-slot-stage">${own ? PET_STAGE_NAME[st] : '尚未合成'}</span>
      </button>
      <span class="pet-card-skills">${skills}</span>
      ${deploy}
    </div>`;
  }).join('');
}

// 小头像：一次性静态绘制（不参与每帧刷新，故这里手动画一次）
function paintPetFaces(root) {
  root.querySelectorAll('canvas.pet-slot-face').forEach(cv => {
    const id = cv.dataset.pet;
    const dpr = canvasDpr();
    cv.width = Math.round(60 * dpr);
    cv.height = Math.round(60 * dpr);
    const cc = cv.getContext('2d');
    cc.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!isUnlocked('pets', id)) cc.globalAlpha = 0.32;
    drawPetModel(cc, 30, 33, 11, 0.9, id, { stage: petStage(petDev(id)) });
  });
}

// 宠物台中间下方的主按钮：未合成 → 合成；已拥有 → 出战 / 不出战 + 养成入口
function petMainBtns(showId) {
  if (!PET_DEFS[showId]) return '';
  if (!isUnlocked('pets', showId)) {
    const d = petDev(showId);
    const canCombine = d.energy >= PET_ENERGY_NEED;
    return `<button class="item-btn${canCombine ? '' : ' locked'}" data-act="combine" data-id="${showId}"${canCombine ? '' : ' disabled'}>合成（${PET_ENERGY_NEED} ${PET_ENERGY[showId]}）</button>`;
  }
  const isEquipped = meta.equipped.pet === showId;
  return `<button class="item-btn" data-act="equip" data-cat="pets" data-key="pet" data-id="${isEquipped ? 'none' : showId}">${isEquipped ? '不出战' : '出战'}</button>`
    + `<button class="item-btn gear-anvil-btn" data-nav="anvil" data-id="${showId}">${ANVIL_ICON}养成</button>`;
}

function renderPetDev() {
  const body = document.getElementById('pet-body');
  if (!body) return;
  const title = document.getElementById('pet-title');
  const allIds = Object.keys(PET_DEFS);
  const unlockedIds = allIds.filter(id => isUnlocked('pets', id));
  if (!petPreviewSel || !PET_DEFS[petPreviewSel]) {
    petPreviewSel = unlockedIds.includes(meta.equipped.pet) ? meta.equipped.pet : (unlockedIds[0] || allIds[0]);
  }
  if (!PET_BACK_TO[petLv]) petLv = 'stage';
  const showId = petPreviewSel;
  const def = PET_DEFS[showId];

  if (petLv === 'list') {
    if (title) title.textContent = '宠物 · 选择';
    const eqName = (meta.equipped.pet && PET_DEFS[meta.equipped.pet]) ? PET_DEFS[meta.equipped.pet].name : '未出战';
    body.innerHTML = `<div class="gear-list-head"><strong>选择宠物</strong>`
      + `<span class="dim">已合成 ${unlockedIds.length}/${allIds.length} · 当前出战：${eqName} · 点卡片查看养成，或直接设为出战</span></div>`
      + `<div class="pet-slots">${petSelectCards(allIds)}</div>`;
    paintPetFaces(body);
    return;
  }
  if (petLv === 'egg') {
    if (title) title.textContent = '宠物 · 孵化';
    body.innerHTML = `<div class="gear-list-head"><strong>孵化龙蛋</strong><span class="dim">买蛋当场孵化；已有宠物则只给能量碎片</span></div><div id="pet-eggs"></div>`;
    renderEggRows('pet-eggs');
    return;
  }
  if (petLv === 'anvil' && showId) {
    if (title) title.textContent = `宠物 · ${def.name}`;
    body.innerHTML = `<div class="gear-anvil-wrap"><canvas id="pet-anvil-stage"></canvas></div>`
      + `<div class="gear-anvil">${petAnvilInner(showId)}</div>`;
    renderPetPreviews(performance.now());
    return;
  }

  petLv = 'stage';
  if (title) title.textContent = '宠物';
  const d = petDev(showId);
  const cap = isUnlocked('pets', showId)
    ? `${def.name} · Lv.${d.lv} · ${PET_STAGE_NAME[petStage(d)]}`
    : `${def.name} · 未合成`;
  body.innerHTML = `<div class="gear-stage-wrap">
      <div class="gear-side">${petSlotCard()}</div>
      <div class="gear-stage-mid"><canvas id="pet-stage"></canvas><span class="gear-stage-cap">${cap}</span></div>
      <div class="gear-side">${petEggCard()}</div>
    </div>
    <div class="pet-stage-actions">${petMainBtns(showId)}</div>
    <p class="dim gear-tip">点击两侧栏位挑宠物 / 开蛋 · 「养成」里加点天赋、升星</p>`;
  renderPetPreviews(performance.now());
}

// 铁砧页（宠物养成）：能量碎片 / 熟练度 / 词条 / 天赋树 / 升星
function petAnvilInner(showId) {
  const def = PET_DEFS[showId];
  const d = petDev(showId);
  const owned = isUnlocked('pets', showId);
  const en = PET_ENERGY[showId];
  const free = petTalentFree(d);
  const maxed = d.lv >= PET_DEV_CFG.lvMax;
  const need = maxed ? 0 : petExpNeed(d.lv);
  const pct = need ? Math.min(100, (d.exp / need) * 100) : 100;
  const affixText = d.affixes.length
    ? d.affixes.map(a => `${PET_AFFIXES[a].name}（${PET_AFFIXES[a].desc}）`).join('、')
    : '无（3★ / 5★ 各解锁 1 个）';
  // 能量碎片：未合成时是「合成进度」，已拥有时是「升星材料」
  const ePct = owned ? 100 : Math.min(100, (d.energy / PET_ENERGY_NEED) * 100);
  const eText = owned
    ? `${en} ${d.energy}（升星每星 ${PET_DEV_CFG.shardPerStar}）`
    : `${en} ${d.energy}/${PET_ENERGY_NEED}${d.energy >= PET_ENERGY_NEED ? '（可合成！）' : ''}`;
  let html = `<div class="item-name">${def.name} <span class="dim">${owned ? `Lv.${d.lv}${maxed ? '（满级）' : ''} · ${'★'.repeat(d.star)} · ${PET_STAGE_NAME[petStage(d)]}` : '未合成'}</span></div>
    <div class="item-desc">普攻：${PET_ELEM_LABEL[def.elem] || ''}（每 ${def.shootInterval}s 一次）</div>
    <div class="item-desc">${eText}</div>
    <div style="margin-top:4px;height:6px;background:#222;border-radius:3px;overflow:hidden"><div style="height:100%;width:${ePct}%;background:#7fd8ff"></div></div>`;
  if (owned) {
    html += `<div class="item-desc" style="margin-top:6px">熟练度 ${Math.floor(d.exp)}/${maxed ? '—' : need}</div>
    <div style="margin-top:4px;height:6px;background:#222;border-radius:3px;overflow:hidden"><div style="height:100%;width:${pct}%;background:#ffd54f"></div></div>
    <div class="item-desc" style="margin-top:6px">词条：${affixText}</div>
    <div class="item-desc">天赋点：剩余 ${free} / 共 ${petTalentTotal(d)}（每 2 级 1 点）</div>`;
    // V1.54：出战技能改为局外选择（局内抽到解锁卡后生效）
    const skills = PET_SKILLS[showId] || [];
    const chosen = petChosenSkill(showId);
    const chosenDef = skills.find(sk => sk.id === chosen) || skills[0];
    html += `<div class="pet-skill-pick">
      <div class="item-desc">出战技能（局外选定 · 局内抽卡解锁 · 点击切换）</div>
      <div class="pet-skill-opts">${skills.map(sk => `<button class="item-btn${sk.id === chosen ? ' on' : ''}" data-act="petskill" data-id="${showId}" data-skill="${sk.id}" type="button">${sk.name}</button>`).join('')}</div>
      ${chosenDef ? `<div class="item-desc">当前：${chosenDef.name} —— ${chosenDef.desc}（${petSkillLine(chosenDef)}）</div>` : ''}
    </div>`;
  } else {
    html += `<div class="item-desc" style="margin-top:6px">攒满 ${PET_ENERGY_NEED} ${en} 就能合成它；也可以开蛋直接孵出。</div>`;
  }
  // 养成路线：基础强化 + 3 个技能节点（技能节点有等级前置，投第 1 点解锁技能）
  (PET_TREES[showId] || []).forEach(n => {
    const p = d.talents[n.id] || 0;
    const can = owned && d.lv >= (n.reqLv || 1) && p < n.max && free > 0;
    const state = !owned
      ? '<span class="dim">未合成</span>'
      : (!(d.lv >= (n.reqLv || 1))
        ? `<span class="dim">需 Lv.${n.reqLv}</span>`
        : (p <= 0 ? '<span class="dim">未专精</span>'
          : `<span style="color:#7ef07e">已专精 ${p}/3${n.skill ? ` · ${petSkillLine(n.skill)}` : ''}</span>`));
    html += `<div style="display:flex;align-items:center;gap:8px;margin-top:6px">
      <div style="flex:1;min-width:0">
        <div class="item-name">${n.name} ${p}/${n.max}</div>
        <div class="item-desc">${n.desc}</div>
        <div class="item-desc">${n.skill ? n.skill.desc + ' · ' : ''}${state}</div>
      </div>
      <button class="item-btn${can ? '' : ' locked'}" data-act="talent" data-id="${showId}" data-branch="${n.id}"${can ? '' : ' disabled'}>+</button>
    </div>`;
  });
  if (!owned) {
    const canCombine = d.energy >= PET_ENERGY_NEED;
    html += `<div style="margin-top:8px"><button class="item-btn${canCombine ? '' : ' locked'}" data-act="combine" data-id="${showId}"${canCombine ? '' : ' disabled'}>合成（${PET_ENERGY_NEED} ${en}）</button></div>`;
  } else {
    const isEquipped = meta.equipped.pet === showId;
    const canStar = d.star < PET_DEV_CFG.starMax && d.energy >= PET_DEV_CFG.shardPerStar;
    const starTip = d.star >= PET_DEV_CFG.starMax ? '已满星' : `升星（${PET_DEV_CFG.shardPerStar} ${en}）`;
    html += `<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="item-btn" data-act="equip" data-cat="pets" data-key="pet" data-id="${isEquipped ? 'none' : showId}">${isEquipped ? '不出战' : '出战'}</button>
      <button class="item-btn${canStar ? '' : ' locked'}" data-act="star" data-id="${showId}"${canStar ? '' : ' disabled'}>${starTip}</button>
    </div>`;
  }
  return html;
}

// ==================== 宠物蛋孵化界面（V1.27） ====================
// 买蛋当场孵化：晃动 → 裂纹 → 爆开 → 揭晓。动画全部画在 #egg-canvas 上（与局内美术同源）。
let eggSel = 'normal';
let eggAnim = null;          // null | { phase, t, result, cracks, done }
let eggRaf = 0;

function petTypeOfEgg(id) { return (EGGS[id] || {}).pet || null; }

function eggEl(id) { return document.getElementById(id); }

function renderEggChips() {
  const box = eggEl('egg-chips');
  if (!box) return;
  box.innerHTML = Object.entries(EGGS).map(([id, egg]) => {
    const afford = meta.coins >= egg.cost;
    const own = egg.pet && isUnlocked('pets', egg.pet);
    const cls = ['egg-chip'];
    if (id === eggSel) cls.push('active');
    if (!afford) cls.push('locked');
    if (own) cls.push('owned');
    return `<button class="${cls.join(' ')}" data-egg="${id}"${afford || id === eggSel ? '' : ' disabled'}>
      <span class="egg-chip-name">${egg.name}</span><span class="egg-chip-cost">${egg.cost}🪙</span></button>`;
  }).join('');
  const coins = eggEl('egg-coins');
  if (coins) coins.textContent = Math.floor(meta.coins);
  const hatch = eggEl('egg-hatch');
  const egg = EGGS[eggSel];
  if (hatch && egg) {
    const afford = meta.coins >= egg.cost;
    hatch.textContent = eggAnim && eggAnim.done ? `再来一颗 ${egg.cost}🪙` : `孵化 ${egg.cost}🪙`;
    // V1.34：金币不够时不再 disable（那样点了没反应），保留 locked 外观，点一下给「金币不足」提示
    hatch.classList.toggle('locked', !afford);
  }
  const nm = eggEl('egg-name');
  const ds = eggEl('egg-desc');
  if (nm && egg && !(eggAnim && eggAnim.done)) {
    nm.className = 'egg-readout-name';
    nm.textContent = egg.name;
    ds.textContent = egg.desc;
  }
}

function openEggHud(eggId) {
  if (EGGS[eggId]) eggSel = eggId;
  eggAnim = null;
  const ov = eggEl('egg-overlay');
  if (!ov) return;
  ov.classList.remove('hidden');
  renderEggChips();
  const nm = eggEl('egg-name');
  const ds = eggEl('egg-desc');
  if (nm) { nm.className = 'egg-readout-name'; nm.textContent = EGGS[eggSel].name; }
  if (ds) ds.textContent = EGGS[eggSel].desc;
  if (!eggRaf) eggRaf = requestAnimationFrame(eggFrame);
}

function closeEggHud() {
  const ov = eggEl('egg-overlay');
  if (ov) ov.classList.add('hidden');
  if (eggRaf) { cancelAnimationFrame(eggRaf); eggRaf = 0; }
  eggAnim = null;
  renderMenu(true);      // 就地在宠物页刷新（从孵化列表进来的，关掉还留在孵化列表）
}

// 开蛋：扣金币 + 结算 + 起动画
function startHatch() {
  const egg = EGGS[eggSel];
  if (!egg) return;
  if (eggAnim && !eggAnim.done) return;                 // 动画中不重复触发
  const res = hatchEgg(eggSel);
  if (!res) return;
  if (!res.ok) { toastNeedCoins(egg.cost); renderEggChips(); return; }            // 金币不够
  eggAnim = { phase: 'shake', t: 0, start: performance.now() / 1000, result: res, cracks: 0, boomed: false, done: false };
  sfxHit();
  renderEggChips();
}

// 动画阶段按时长推进（用绝对时间，不累计帧间隔：切后台再回来不会卡在半路）
const EGG_SHAKE = 1.0, EGG_BURST = 0.45;

function finishEggAnim() {
  eggAnim.phase = 'reveal';
  eggAnim.done = true;
  sfxLevelup();
  const r = eggAnim.result;
  const nm = eggEl('egg-name');
  const ds = eggEl('egg-desc');
  if (nm) {
    nm.className = 'egg-readout-name ' + (r.newPet ? 'new' : 'dup');
    nm.textContent = r.newPet ? `新宠物 · ${r.name}` : `${r.energyName} +${r.energy}`;
  }
  if (ds) {
    ds.textContent = r.newPet
      ? '已加入宠物列表，可在上方选择出战。'
      : (isUnlocked('pets', r.pet)
        ? `${r.energyName} ${r.total}，可用于升星。`
        : `${r.energyName} ${r.total}/${r.need}，攒满可合成${r.name}。`);
  }
  renderEggChips();
}

function eggFrame(ts) {
  eggRaf = requestAnimationFrame(eggFrame);
  const cv = eggEl('egg-canvas');
  if (!cv || !cv.getContext) return;
  const ov = eggEl('egg-overlay');
  if (!ov || ov.classList.contains('hidden')) return;
  drawEggStage(cv, ts / 1000);
}

// 蛋与宠物都画在这块 canvas 上：晃动/裂纹/爆开 → 揭晓宠物（复用 drawPetModel）
function drawEggStage(cv, now) {
  const c = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2 + 6;

  const anim = eggAnim;
  if (anim) {
    anim.t = now - anim.start;
    if (!anim.done) {
      if (anim.t < EGG_SHAKE) {
        anim.phase = 'shake';
        anim.cracks = Math.min(3, Math.floor(anim.t / (EGG_SHAKE / 3.2)));
      } else if (anim.t < EGG_SHAKE + EGG_BURST) {
        anim.phase = 'burst';
        if (!anim.boomed) { anim.boomed = true; sfxExplode(); }
      } else {
        finishEggAnim();
      }
    }
  }
  const shaking = anim && anim.phase === 'shake';
  const burst = anim && anim.phase === 'burst';
  const reveal = anim && anim.phase === 'reveal';
  const bt = burst ? (anim.t - EGG_SHAKE) / EGG_BURST : 0;      // 爆开进度 0→1
  const rt = reveal ? Math.min(1, (anim.t - EGG_SHAKE - EGG_BURST) / 0.5) : 0;

  // 蛋
  if (!reveal) {
    const wob = shaking ? Math.sin(anim.t * 34) * (0.06 + anim.t * 0.16) : Math.sin(now * 2.2) * 0.03;
    const hop = shaking ? Math.abs(Math.sin(anim.t * 17)) * 6 * (0.3 + anim.t) : Math.sin(now * 2.6) * 2;
    c.save();
    c.translate(cx, cy - hop);
    c.rotate(wob);
    drawEggShape(c, 46, anim ? anim.cracks : 0);
    c.restore();
  }

  // 爆开：碎片 + 冲击环 + 白光
  if (burst || (reveal && rt < 0.5)) {
    const k = burst ? bt : rt;                                  // 0→1 的过渡量
    c.save();
    c.globalAlpha = Math.max(0, 1 - k);
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 / n) * i + 0.3;
      const d = 30 + k * 150;
      c.fillStyle = i % 2 ? '#ffe6a8' : '#fff3d0';
      c.beginPath();
      c.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d - k * 30, 5 * (1 - k * 0.6), 8 * (1 - k * 0.6), a, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = `rgba(255,236,170,${0.8 * (1 - k)})`;
    c.lineWidth = 3;
    c.beginPath(); c.arc(cx, cy, 30 + k * 130, 0, Math.PI * 2); c.stroke();
    if (burst) {
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, 130);
      g.addColorStop(0, `rgba(255,255,235,${0.85 * (1 - bt)})`);
      g.addColorStop(1, 'rgba(255,220,140,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(cx, cy, 130, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  // 揭晓：宠物 + 光晕
  if (reveal) {
    const pop = 0.7 + 0.3 * Math.min(1, rt * 1.6) + Math.sin(rt * Math.PI) * 0.08;
    c.save();
    c.globalAlpha = Math.min(1, rt * 1.5);
    c.translate(cx, cy - 4 - (1 - rt) * 14);
    c.scale(pop, pop);
    const elem = (anim.result || {}).elem || 'fire';
    const tint = elem === 'lightning' ? '150,225,255' : elem === 'ice' ? '150,230,255' : '255,205,120';
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, 90);
    glow.addColorStop(0, `rgba(${tint},0.5)`);
    glow.addColorStop(1, `rgba(${tint},0)`);
    c.fillStyle = glow;
    c.beginPath(); c.arc(0, 0, 90, 0, Math.PI * 2); c.fill();
    drawPetModel(c, 0, 0, 34, now, anim.result.pet, {});
    c.restore();
  }
}

// 蛋壳本体：底纹 + 斑点 + 按阶段出现的裂纹
function drawEggShape(c, r, cracks) {
  const g = c.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, '#fdf6e6');
  g.addColorStop(0.55, '#e8dcc4');
  g.addColorStop(1, '#c9b795');
  c.fillStyle = g;
  c.strokeStyle = '#9c8a6a';
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(0, 0, r * 0.78, r, 0, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  // 斑点
  c.fillStyle = 'rgba(160,140,105,0.35)';
  [[-0.3, -0.35], [0.32, -0.1], [-0.12, 0.34], [0.24, 0.42], [-0.4, 0.1]].forEach(([sx, sy]) => {
    c.beginPath();
    c.arc(sx * r, sy * r, r * 0.11, 0, Math.PI * 2);
    c.fill();
  });
  // 高光
  c.fillStyle = 'rgba(255,255,255,0.55)';
  c.beginPath();
  c.ellipse(-r * 0.26, -r * 0.42, r * 0.16, r * 0.26, -0.5, 0, Math.PI * 2);
  c.fill();
  // 裂纹（按阶段逐条出现）
  const lines = [
    [[-0.1, -0.9], [0.06, -0.66], [-0.05, -0.5]],
    [[0.5, 0.2], [0.28, 0.06], [0.34, -0.12]],
    [[-0.52, 0.28], [-0.3, 0.18], [-0.34, 0.02]],
  ];
  c.strokeStyle = '#6d5c42';
  c.lineWidth = 2.4;
  for (let i = 0; i < Math.min(cracks, lines.length); i++) {
    c.beginPath();
    lines[i].forEach(([px, py], k) => k ? c.lineTo(px * r, py * r) : c.moveTo(px * r, py * r));
    c.stroke();
  }
}

document.addEventListener('click', e => {
  const chip = e.target.closest('.egg-chip');
  if (chip) {
    eggSel = chip.dataset.egg;
    eggAnim = null;
    const nm = eggEl('egg-name');
    const ds = eggEl('egg-desc');
    if (nm) { nm.className = 'egg-readout-name'; nm.textContent = EGGS[eggSel].name; }
    if (ds) ds.textContent = EGGS[eggSel].desc;
    renderEggChips();
    return;
  }
  if (e.target.closest('#egg-hatch')) { startHatch(); return; }
  if (e.target.closest('#egg-close')) { closeEggHud(); return; }
});
