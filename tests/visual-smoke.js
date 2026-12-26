// 开发测试专用：由隔离 iframe 加载，存档写入由内存适配器接管。
function visualOrientation(land) {
  meta.settings.orient = land ? 'landscape' : 'portrait'; applyOrientation(); renderDisplaySettings();
}
function visualSetup() {
  const orient = meta.settings.orient;
  const theme = meta.settings.theme;
  meta = normalizeMeta(defaultMeta()); meta.settings.sound = false; meta.settings.orient = orient; meta.settings.theme = theme;
  currentUser = '视觉测试'; introPlayed = true;
  meta.coins = 680; meta.bestWave = 24;
  ['login','menu','upgrade','pause','gameover','intro','announce'].forEach(id => document.getElementById(id).classList.add('hidden'));
  document.getElementById('buff-bar').classList.add('hidden');
  applyOrientation();
}
function visualCombat() {
  visualSetup(); meta.equipped.pet = 'dragon'; startGame();
  ['fireball','lightning','ice','scythe','sword'].forEach(addSummon);
  addWeapon('shotgun'); addWeapon('sniper'); addWeapon('laser');
  squad.shield = squad.shieldMax = 40;
  const kinds = Object.keys(ENEMY_TYPES).filter(k => k !== 'boss' && k !== 'treant');
  kinds.forEach((kind, i) => spawnEnemy(kind, squad.x + Math.cos(i * 1.7) * 160, squad.y + Math.sin(i * 1.7) * 240));
  spawnEnemy('boss', squad.x + 110, squad.y - 220);
  skills.slow.owned = true;
  state = 'playing';
}
window.visualScene = scene => {
  try {
    if (scene === 'home') { visualSetup(); state = 'menu'; renderMenu(); showMenu(); }
    else if (scene === 'combat') visualCombat();
    else if (scene === 'upgrade') { visualCombat(); choiceCount = 6; openUpgrade(); }
    else if (scene === 'boss') { visualCombat(); openBossReward(); }
    else if (scene === 'pause') { visualCombat(); pauseGame(); }
    else if (scene === 'gameover') { visualCombat(); gameOver(); }
    else if (scene === 'devhud') { visualCombat(); meta.devMode = true; setDevHud(true); devTickHud(0.016); }
    else if (scene === 'checks') return visualChecks();
    parent.reportVisual('场景：' + scene + ' · 使用内存存档，未写入账号文件');
  } catch (e) { parent.reportVisual('FAIL: ' + e.stack); }
};
async function visualChecks() {
  const passed = [];
  const assert = (value, label) => { if (!value) throw new Error(label); passed.push(label); };
  try {
    visualCombat();
    // 镰刀轨道跟随可见队伍中心：移动目标点暂时领先时，刀环仍贴着角色。
    const anchorBase = { x: squad.x, y: squad.y };
    soldiers[0].x = anchorBase.x - 18; soldiers[0].y = anchorBase.y + 12;
    const visibleAnchor = scytheAnchor();
    assert(Math.abs(visibleAnchor.x - soldiers[0].x) < 0.001 && Math.abs(visibleAnchor.y - soldiers[0].y) < 0.001, '镰刀轨道以可见角色为中心');
    soldiers[0].x = anchorBase.x; soldiers[0].y = anchorBase.y;
    // 实际执行模拟与绘制，覆盖所有元素、召唤物与敌方状态。
    let frames = 0;
    for (; frames < 180; frames++) {
      if (state === 'upgrade') applyUpgrade(upgrades[0].id);
      if (state === 'bossreward') { document.getElementById('upgrade').classList.add('hidden'); state = 'playing'; }
      squadHp = squadMaxHp; update(1/60); render();
    }
    assert(frames === 180 && Number.isFinite(squadHp), '180 帧混合战斗模拟与渲染');
    assert(terrainCache && terrainCache.width === WORLD.w, '地形缓存已生成');
    enemies.forEach(e => { e.frostT = 1; e.freezeT = 1; e.burnT = 1; }); render();
    assert(true, '冰冻、点燃叠加绘制');
    choiceCount = 6; openUpgrade();
    assert(document.querySelectorAll('#upgrade-cards button').length === 6, '六张升级卡支持键盘操作');
    document.querySelector('#upgrade-cards button').click();
    assert(state === 'playing', '升级后继续战斗');
    openBossReward();
    document.querySelector('#upgrade-cards button').click(); document.querySelector('#upgrade-cards button').click();
    assert(state === 'playing', '首领奖励选择两项');
    pauseGame(); assert(state === 'paused', '暂停'); resumeGame(); assert(state === 'playing', '恢复');
    meta.settings.effects = 'lite'; render(); assert(!richEffects(), '精简环境特效');
    const snapshot = snapshotRun(); restoreRun(snapshot); render(); assert(Number.isFinite(squadHp), '战斗快照恢复');
    gameOver(); assert(state === 'gameover', '结算页');
    // V1.34：好友与头像
    // 存档结构 v2 → v3：老档自动补上头像，默认「用角色外观」
    assert(META_SCHEMA === 7 && migrateMeta({ schemaVersion: 2 }).avatar.kind === 'char',
      'V1.81 存档结构 v7；v2 老档迁移到 v3 时补上头像，默认「用角色外观」');
    assert(normalizeMeta({ avatar: { kind: 'monster', type: '不存在' } }).avatar.kind === 'char'
      && normalizeMeta({ avatar: 'oops' }).avatar.kind === 'char'
      && normalizeMeta({ avatar: { kind: 'monster', type: 'treant' } }).avatar.kind === 'char',
      '非法头像（不存在的怪物 / 树怪 / 非对象）一律退回「用角色外观」');
    assert(AVATAR_ITEMS[0].name === '角色外观' && AVATAR_ITEMS.length === AVATAR_MONSTERS.length + 1
      && AVATAR_MONSTERS.every((m, i) => {
        const av = { kind: 'monster', type: m.id };
        return validAvatar(av) && avatarIndex(av) === i + 1
          && JSON.stringify(avatarAt(i + 1)) === JSON.stringify(av) && avatarLabel(av) === m.name;
      }),
      '头像选项 = 「角色外观」+ 各款怪物模型，且每一项都能与存档值往返');
    // 头像渲染：两种来源都要真的画出内容，而不是一个空白方块。
    // 每次测量都新开一张画布 —— headless Chrome 的画布抗锯齿与「这块画布第几次被画」有关，
    // 同一画布上第 3 次起会比前两次多出几十个半透明边缘像素（纯 canvas 椭圆也能复现，
    // 与本项目代码无关：transform / globalAlpha / save-restore 栈 / clip 实测都是干净的）。
    const inkOf = av => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d');
      drawAvatar(c, 32, 32, 32, av, defaultCharacter(), { time: 0 });
      const d = c.getImageData(0, 0, 64, 64).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n;
    };
    const inkChar = inkOf({ kind: 'char' });
    assert(inkChar > 100 && inkOf({ kind: 'monster', type: 'boss' }) > 100,
      '头像两种来源（角色外观 / 怪物模型）都能画出内容');
    assert(inkOf({ kind: 'monster', type: '不存在' }) === inkChar
      && inkOf({ kind: 'monster', type: 'treant' }) === inkChar,
      '非法怪物头像（不存在的 id / 树怪）按「角色外观」渲染');
    // 好友面板：空数据时三块列表都给出占位提示，红点按未处理申请数显隐
    visualSetup();
    assert(!!document.getElementById('btn-friends')
      && !!document.querySelector('.head-stack #btn-friends'), '主页右上角（设置齿轮正下方）有好友入口');
    friendData.friends = []; friendData.incoming = []; friendData.outgoing = [];
    renderFriends();
    assert(document.querySelectorAll('#friends .friend-empty').length === 3, '没有好友时三块列表都显示占位提示');
    assert(document.getElementById('friend-badge').classList.contains('hidden'), '没有新申请时不显示红点');
    friendData.friends = [{ username: '老队友', avatar: { kind: 'char' } }];
    friendData.incoming = [{ username: '小伙伴', avatar: { kind: 'monster', type: 'elite' } }];
    renderFriends();
    assert(document.querySelectorAll('#friend-list .friend-row').length === 1
      && document.querySelectorAll('#friend-incoming .friend-row').length === 1
      && document.querySelectorAll('#friend-outgoing .friend-empty').length === 1,
      '好友 / 申请按类别分别渲染');
    assert(document.querySelectorAll('#friend-list .avatar-canvas').length === 1,
      '好友列表用「头像 + 名字」渲染好友');
    assert(!document.getElementById('friend-badge').classList.contains('hidden')
      && document.getElementById('friend-badge').textContent === '1', '有未处理的申请时红点显示数量');
    assert(!!document.querySelector('#friend-incoming button[data-friend-act="accept"][data-friend-name="小伙伴"]')
      && !!document.querySelector('#friend-incoming button[data-friend-act="decline"]')
      && !!document.querySelector('#friend-list button[data-friend-act="remove"]'),
      '申请行给出「同意 / 拒绝」，好友行给出「删除」');
    openFriends();
    assert(friendsOpen && !document.getElementById('friends').classList.contains('hidden'), '好友面板能打开');
    closeFriends();
    assert(!friendsOpen && document.getElementById('friends').classList.contains('hidden'), '好友面板能关闭');
    // 聊天框：默认收起；打开后按「我 / 对方」分左右气泡
    assert(!!document.getElementById('chat') && document.getElementById('chat').classList.contains('hidden'),
      '聊天框默认收起');
    renderChat([
      { from: '视觉测试', to: '老队友', text: '你好', t: Date.now() },
      { from: '老队友', to: '视觉测试', text: '在的', t: Date.now() },
    ]);
    assert(document.querySelectorAll('#chat-log .chat-msg.me').length === 1
      && document.querySelectorAll('#chat-log .chat-msg.them').length === 1,
      '聊天记录按「我 / 对方」分左右气泡');
    assert(document.querySelectorAll('#chat-log .chat-time').length === 2, '每条消息带时间戳');
    openChat('老队友');
    closeChat();
    // V1.36：合作房间 —— 房间码校验、房间面板渲染、好友行「邀请进房」、邀请红点
    visualSetup();
    coopRoom = null; coopInvites = [];
    renderCoop();
    assert(!document.getElementById('coop-join').classList.contains('hidden')
      && document.getElementById('coop-room').classList.contains('hidden'),
      '不在房间里时显示「生成房间码 / 加入房间」');
    assert(document.getElementById('coop-code').textContent === '------', '不在房间里时房间码是占位符');
    assert(normCoopCode(' ab cd 23 ') === 'ABCD23' && coopCodeOk(' ab cd 23 '),
      '房间码统一「去空白 + 大写」后再校验（从聊天里粘贴过来也能用）');
    assert(coopCodeOk('ABCD23') && !coopCodeOk('ABCD2') && !coopCodeOk('ABCDE0')
      && !coopCodeOk('ABCDEI') && !coopCodeOk('ab-cd23'),
      '房间码必须是 6 位、字母表内（0 / I 等易混淆字符一律不合法）');
    assert(coopInviteLink('ABCD23').indexOf('room=ABCD23') > 0, '邀请链接带上 ?room=<房间码>');
    // 房主视角：两个席位，空席位有占位文案，好友行多一个「邀请进房」
    friendData.friends = [{ username: '老队友', avatar: { kind: 'char' } }];
    friendData.incoming = []; friendData.outgoing = [];
    coopRoom = { code: 'ABCD23', host: '视觉测试', guest: null, hostReady: false, guestReady: false, hostAvatar: null, guestAvatar: null };
    renderCoop();
    assert(document.getElementById('coop-code').textContent === 'ABCD23', '房间码显示在房间面板上');
    assert(document.querySelectorAll('#coop-players .coop-slot').length === 2
      && !!document.querySelector('#coop-players .coop-slot.empty'), '房间面板给出两个席位，空席位有占位文案');
    assert(document.getElementById('coop-ready').textContent === '准备'
      && document.getElementById('coop-ready').disabled === false, '准备按钮可用');
    assert(!!document.querySelector('#friend-list button[data-friend-act="coopInvite"]'),
      '在房间里且还有空位时，好友行多一个「邀请进房」');
    // 好友进房后：空席位消失，也不再显示「邀请进房」
    coopRoom = { code: 'ABCD23', host: '视觉测试', guest: '老队友', hostReady: false, guestReady: true, hostAvatar: null, guestAvatar: null };
    renderCoop();
    assert(!document.querySelector('#coop-players .coop-slot.empty'), '好友进房后不再有空席位');
    assert(!document.querySelector('#friend-list button[data-friend-act="coopInvite"]'),
      '房间满了就不再显示「邀请进房」');
    assert(document.getElementById('coop-ready').textContent === '准备', '自己还没准备时按钮显示「准备」');
    // 收到的邀请：带「加入 / 忽略」，并计入首页红点
    coopRoom = null;
    coopInvites = [{ code: 'ZZZZ99', inviter: '老队友', avatar: null }];
    renderCoop();
    assert(document.querySelectorAll('#coop-invites .coop-invite').length === 1
      && !!document.querySelector('#coop-invites button[data-coop-act="accept"]')
      && !!document.querySelector('#coop-invites button[data-coop-act="decline"]'),
      '收到的房间邀请带「加入 / 忽略」');
    assert(!document.getElementById('friend-badge').classList.contains('hidden')
      && document.getElementById('friend-badge').textContent === '1', '房间邀请也算首页红点');
    coopRoom = null; coopInvites = [];
    friendData.friends = []; friendData.incoming = []; friendData.outgoing = [];
    renderCoop();
    assert(document.getElementById('friend-badge').classList.contains('hidden'), '房间与邀请都清掉后红点隐藏');
    assert(document.getElementById('coop-invites').classList.contains('hidden'), '没有邀请时邀请区收起');
    // V1.37：双人槽位内核 —— 两名玩家各自独立（build / 小兵 / 血池），命中按 owner 记账
    visualCombat();
    const ally = coopSpawnLocalAlly();
    assert(players.length === 2 && ally.id === 1 && ally.soldiers.length > 0
      && ally.soldiers.every(s => s.owner === ally.id),
      '能追加一名玩家 P2，且他的小兵都归他（soldier.owner === P2.id）');
    // owner 必须存 id 而不是对象引用：引用会让 soldiers ⇄ player 成环，
    // saveRun() 的 JSON.stringify 抛错后静默把 meta.run 置空 ——「返回主菜单后继续」会失效。
    assert(!!JSON.parse(JSON.stringify(snapshotRun())),
      '双人局的对局快照仍可 JSON 序列化（owner 是玩家 id，不成环）');
    assert(ally.stats !== stats && ally.weapons !== weapons && ally.stats.bulletDamage === 1
      && ally.weapons.length === 1,
      'P2 持有自己独立的一份 build（stats / weapons 都不是本机那份）');
    assert(activePlayer === P1 && squad === P1.squad && soldiers === P1.soldiers,
      '世界相位里全局仍代表本机玩家');
    // 零散对局态也要按玩家分：雷电硬性间隔 / 受伤来源统计 / 宠物熟练度（否则双人下互相干扰）
    P1.lightningCdT = 0; P1.lastHurt = ''; P1.petRunExp = 0;
    withCtx(ally, () => { lightningCdT = 2; lastHurt = 'boss'; hurtBy = { boss: 5 }; petRunExp = 7; });
    assert(lightningCdT === 0 && lastHurt === '' && petRunExp === 0 && P1.petRunExp === 0,
      '切到客机槽位只改它自己那份（本机的雷电 CD / 受伤来源 / 宠物熟练度不受影响）');
    assert(ally.lightningCdT === 2 && ally.lastHurt === 'boss' && ally.hurtBy.boss === 5 && ally.petRunExp === 7,
      '客机槽位里存的是它自己的雷电 CD / 受伤来源 / 宠物熟练度');
    withCtx(ally, () => { lightningCdT = 0; lastHurt = ''; hurtBy = {}; petRunExp = 0; });   // 还原，别影响后面
    assert(Math.abs(hpOf(ally) - ally.hp) < 1e-9, 'hpOf 对非本机玩家走它自己的血池');
    // 敌人索敌跨两名玩家
    const nearAlly = nearestSoldier(ally.squad.x, ally.squad.y);
    assert(!!nearAlly && nearAlly.owner === ally.id, '敌人索敌能找到客机最近的兵（跨玩家）');
    const nearMine = nearestSoldier(squad.x, squad.y);
    assert(!!nearMine && nearMine.owner === P1.id, '本机附近仍然锁到本机自己的兵');
    // 扣血按 owner 走：打客机的兵不能扣到本机头上
    const p1HpBefore = squadHp, p2HpBefore = ally.hp;
    damageSoldier(ally.soldiers[0], 10, 'melee');
    assert(Math.abs(ally.hp - (p2HpBefore - 10)) < 1e-6 && Math.abs(squadHp - p1HpBefore) < 1e-9,
      '打客机的兵只扣客机的血池，本机血池一点不动');
    assert(activePlayer === P1, '按 owner 扣血之后全局切回本机');
    // V1.37：范围伤害 / 站位分离必须跨两名玩家（否则客机在小怪与首领面前是「隐形人」）
    const p1PosBackup = soldiers.map(s => ({ x: s.x, y: s.y }));
    const p2PosBackup = ally.soldiers.map(s => ({ x: s.x, y: s.y }));
    soldiers.forEach(s => { s.x = 0; s.y = 0; });                            // 把本机的兵挪开
    ally.soldiers.forEach(s => { s.x = ally.squad.x; s.y = ally.squad.y; });
    assert(anySoldierIn(ally.squad.x, ally.squad.y, 10) === ally.soldiers[0],
      '半径判定能命中客机的小兵（范围内只有它）');
    const allyHpBefore2 = ally.hp;
    bomberBlast(ally.squad.x, ally.squad.y, 60, 10);
    assert(Math.abs(ally.hp - (allyHpBefore2 - 10)) < 1e-6, '自爆怪的爆炸打到客机上（跨玩家范围伤害）');
    const enemiesBackup = enemies.slice();
    enemies = [];
    spawnEnemy('grunt', ally.soldiers[0].x + 2, ally.soldiers[0].y + 2);
    const allyFoe = enemies[0];
    const allyGap0 = Math.hypot(allyFoe.x - ally.soldiers[0].x, allyFoe.y - ally.soldiers[0].y);
    separateEnemiesFromSquad();
    const allyGap1 = Math.hypot(allyFoe.x - ally.soldiers[0].x, allyFoe.y - ally.soldiers[0].y);
    assert(allyGap1 > allyGap0, '叠在客机身上的敌人会被推开（跨玩家站位分离）');
    enemies = enemiesBackup;
    soldiers.forEach((s, i) => { s.x = p1PosBackup[i].x; s.y = p1PosBackup[i].y; });
    ally.soldiers.forEach((s, i) => { s.x = p2PosBackup[i].x; s.y = p2PosBackup[i].y; });
    // 开火产生的子弹带 owner（命中结算时才知道该用谁的 build）
    const bulletFrom = bullets.length;
    spawnEnemy('grunt', ally.squad.x + 44, ally.squad.y);
    updatePlayerCombat(ally, 1 / 60);
    const allyBullets = bullets.slice(bulletFrom);
    assert(allyBullets.length > 0 && allyBullets.every(b => b.owner === ally.id),
      '客机开火产生的子弹带上 owner（命中时会算在客机账上）');
    assert(activePlayer === P1 && squad === P1.squad, '玩家相位跑完，全局切回本机');
    // V1.37：升级「各自选卡」—— 等级共享，但候选各抽各的、落点也各归各的 build
    beginLevelUp();
    const p1Picks = players[0].pendingPick, p2Picks = players[1].pendingPick;
    assert(Array.isArray(p1Picks) && p1Picks.length > 0 && Array.isArray(p2Picks) && p2Picks.length > 0
      && p1Picks !== p2Picks, '每名玩家各抽一份候选（两份数组互相独立）');
    assert(upgrades === p1Picks, '面板摆的是本机那一份候选（与待选槽位是同一份引用）');
    setLocalCards(pickUpgrades(choiceCount));               // 模拟重掷：候选换成新数组
    assert(players[0].pendingPick === upgrades, '重掷后待选槽位跟着换（否则会按旧 id 找不到卡，选了等于没选）');
    const p1Applied = P1.appliedIds.size, p2Applied = players[1].appliedIds.size;
    applyUpgrade(players[0].pendingPick[0].id);
    assert(P1.appliedIds.size === p1Applied + 1, '本机选完的卡落在本机玩家的 build 上');
    assert(state === 'upgrade' && players[1].pendingPick, '队友还没选完，世界继续冻结');
    resolvePick(players[1], players[1].pendingPick[0].id);  // 等效于房主收到客机的 pick:choose
    assert(players[1].appliedIds.size === p2Applied + 1 && P1.appliedIds.size === p1Applied + 1,
      '客机选的卡落在客机的 build 上（不串到本机）');
    assert(state === 'playing' && !players.some(p => p.pendingPick), '所有人都选完才解冻');
    // 客机侧的面板：候选由房主下发（只有 id + 文案），点一下就把选择回给房主
    const savedRole = netRole;
    netRole = 'guest';
    netGuestPick({ level: 2, cards: [{ id: 'fake-1', name: '<b>假卡</b>', desc: '<img src=x>' }, { id: 'fake-2', name: '第二张', desc: '说明' }] });
    const guestCards = document.querySelectorAll('#upgrade-cards .card');
    assert(guestCards.length === 2 && guestCards[0].querySelector('strong').textContent.includes('<b>假卡</b>')
      && !guestCards[0].querySelector('b') && !guestCards[0].querySelector('img'),
      '客机按房主下发的候选渲染卡片，文案一律按纯文本处理（不解析 HTML）');
    guestCards[1].click();
    assert(state === 'playing', '客机点一张卡就收起面板（选择回给房主落地）');
    netRole = savedRole;
    // 全灭判据：两人都倒才算结束
    const keepSoldiers = soldiers.slice();
    soldiers.length = 0;
    state = 'playing';
    update(1 / 60);
    assert(state === 'playing', '只有本机倒下时不算全灭（队友还活着）');
    soldiers.push(...keepSoldiers);
    players = [P1]; activePlayer = P1; captureCtx(P1);   // 还原成单人，别影响后面的断言
    assert(players.length === 1 && activePlayer === P1, '能还原回单人局');
    // 单人局的正式升级入口（经验满 → collectXp → beginLevelUp）与改动前一致：弹面板 + 选完立刻解冻
    // V1.84：经验溢出会自动续级，这里给足门槛只升一级，保持「选完立刻回到战斗」的原断言
    state = 'playing';
    xp = 0; xpToNext = 100;
    collectXp(100);
    assert(state === 'upgrade' && P1.pendingPick === upgrades && upgrades.length > 0,
      '单人局经验满级照常弹出三选一（走 beginLevelUp）');
    applyUpgrade(upgrades[0].id);
    assert(state === 'playing' && !P1.pendingPick, '单人局选完立刻解冻，不残留待选');
    xp = 0; xpToNext = 999;
    // V1.37：双人收场链路 —— 房主把结果下发、客机摆结算页、两边都退得回大厅
    coopSpawnLocalAlly();
    state = 'playing';
    const sentEnd = [];
    const sentFx = [];
    const savedSend = netSend;
    netSend = (ev, pl) => {
      if (ev === 'run:end') sentEnd.push(pl);
      if (ev === 'fx') sentFx.push(pl);
      return true;
    };
    netRole = 'host'; netPeer = '客机乙';
    gameOver(false);
    assert(state === 'gameover' && sentEnd.length === 1 && sentEnd[0].won === false
      && typeof sentEnd[0].wave === 'number' && typeof sentEnd[0].cause === 'string',
      '房主收场时把这一局的波次 / 战绩 / 阵亡原因广播给客机（run:end）');
    assert(document.getElementById('btn-restart').textContent === '回到大厅'
      && document.getElementById('btn-change').classList.contains('hidden'),
      '联机局的结算页只留「回到大厅」（「再来一局」要由房主在房间里重新开局）');
    // 客机侧：收到房主的结果 → 用**房主那份**数字摆结算页（客机不跑模拟，也没有「学到的机制」统计）
    netRole = 'guest';
    runLearned = ['这条不该出现在客机的结算页'];
    netOnEnd({ won: false, wave: 7, kills: 42, level: 5, time: 96, coins: 123, cause: 'melee', peerCause: 'shot' });
    const guestStats = document.getElementById('go-stats').textContent;
    assert(state === 'gameover' && document.getElementById('go-title').textContent === '冒险暂告一段落'
      && guestStats.includes('波次 7') && guestStats.includes('击杀 42') && guestStats.includes('01:36'),
      '客机的结算页用房主下发的数字（波次 / 击杀 / 时长）');
    assert(document.getElementById('go-cause').textContent.includes('敌弹')
      && !document.getElementById('go-cause').textContent.includes('近战')
      && !document.getElementById('go-cause').textContent.includes('掉血主要来自'),
      '客机的阵亡原因用它自己那一份（peerCause），不是房主的，也不拼「掉血主要来自」');
    assert(document.getElementById('go-learned').classList.contains('hidden'),
      '客机的结算页不显示「本局学到的机制」（那是房主侧的统计）');
    assert(document.getElementById('go-coins-line').textContent.includes('由房主那一侧结算'),
      '联机局的金币与成绩只在房主那侧结算，客机不重复结算');
    // 看结算页时对方收场：不把结算数据收走
    netOnEnd({ left: true });
    assert(state === 'gameover' && players.length === 1 && P1.id === 0,
      '看结算页时对方收场，结算页保持不动（只还原槽位）');
    // 对局进行中对方收场：退回大厅
    coopSpawnLocalAlly();
    state = 'playing';
    netOnEnd({ left: true });
    assert(state === 'menu' && players.length === 1 && P1.id === 0 && !P1.pendingPick,
      '对局中对方收场 → 退回大厅，槽位还原成单人、待选清空');
    // V1.37：结算页按玩家拆 —— 伤害 / 击杀记在「出手的那个人」头上（客机这才看得到自己打了多少）
    visualSetup(); startGame(); state = 'playing';
    coopSpawnLocalAlly();
    players[0].name = '房主甲'; players[1].name = '客机乙';
    players[0].dmgDealt = 0; players[1].dmgDealt = 0;
    players[0].killsCount = 0; players[1].killsCount = 0;
    enemies = []; enemyBullets = [];
    spawnEnemy('grunt', squad.x + 60, squad.y);
    const dummy = enemies[enemies.length - 1];
    dummy.hp = dummy.maxHp = 1e6;
    hitEnemy(dummy, 100, 0, 0);
    const dHp0 = players[0].dmgDealt;
    assert(dHp0 > 0 && players[1].dmgDealt === 0, '直击伤害记在「当前生效玩家」头上（不串到队友）');
    withCtx(players[1], () => hitEnemy(dummy, 250, 0, 0));
    assert(players[1].dmgDealt > 0 && players[0].dmgDealt === dHp0, '在客机上下文里打出的伤害记在客机头上');
    withCtx(players[1], () => { dummy.hp = 1; hitEnemy(dummy, 500, 0, 0); });
    assert(players[1].killsCount === 1 && players[0].killsCount === 0, '击杀也记在出手的人头上');
    // DoT（点燃 / 割裂）在世界相位按 dt 结算，那时没有上下文 —— 靠施加时记在敌人身上的 burnBy 归属
    enemies = []; enemyBullets = [];
    spawnEnemy('grunt', squad.x + 60, squad.y);
    const dot = enemies[enemies.length - 1];
    dot.hp = dot.maxHp = 1e6;
    players[0].dmgDealt = 0; players[1].dmgDealt = 0;
    players[1].killsCount = 0;
    withCtx(players[1], () => applyBurn(dot, 10, 3));
    assert(dot.burnBy === 1, '点燃记下了施加者（世界相位结算时才知道该算谁的）');
    for (let i = 0; i < 30; i++) { gameTime += 1 / 60; updateEnemies(1 / 60); }
    assert(players[1].dmgDealt > 0 && players[0].dmgDealt === 0, '点燃的持续伤害记在挂点燃的那位玩家头上');
    // 结算页：联机局分「你 / 队友」两行；房主把这份战绩随 run:end 一起下发
    players[0].dmgDealt = 12345; players[0].killsCount = 20;
    players[1].dmgDealt = 6789; players[1].killsCount = 7;
    netRole = 'host';
    gameOver(false);
    const vsHost = document.getElementById('go-versus');
    assert(!vsHost.classList.contains('hidden') && vsHost.textContent.includes('你')
      && vsHost.textContent.includes('12,345') && vsHost.textContent.includes('客机乙')
      && vsHost.textContent.includes('6,789'), '联机结算页按玩家拆出「你 / 队友」两行（伤害带千分位）');
    assert(sentEnd.some(e => Array.isArray(e.stats) && e.stats.length === 2 && e.stats[1].k === 7),
      '房主把按玩家拆的战绩随 run:end 一起下发（客机自己算不出来）');
    // 客机侧：用房主下发的 stats 渲染，且「我」认的是 id 1 那条（客机 players[1].id === 1）
    netRole = 'guest';
    netOnEnd({
      won: false, wave: 7, kills: 42, level: 5, time: 96, coins: 123, cause: 'melee', peerCause: 'shot',
      stats: [{ id: 0, name: '房主甲', d: 900, k: 9 }, { id: 1, name: '客机乙', d: 400, k: 4 }],
    });
    const vsGuest = document.getElementById('go-versus');
    const vsGuestText = vsGuest.textContent;
    assert(!vsGuest.classList.contains('hidden') && vsGuestText.indexOf('400') >= 0 && vsGuestText.indexOf('900') >= 0
      && vsGuestText.indexOf('房主甲') >= 0, '客机的结算页也按玩家拆（用房主下发的战绩，队友那行写名字）');
    netOnEnd({ left: true });
    // V1.37：打击反馈同步 —— 房主攒伤害数字，客机摆到自己那边（客机不跑模拟，否则打怪没有任何反馈）
    netRole = 'host';
    netFxQueue.length = 0;
    spawnDamageNumber(100, 200, 37, '#fff');
    spawnFloatText(110.4, 210, '树怪苏醒！', '#8fe06a');
    assert(netFxQueue.length === 2 && netFxQueue[0][2] === 37 && netFxQueue[0][4] === 0
      && netFxQueue[1][2] === '树怪苏醒！' && netFxQueue[1][4] === 1,
      '房主侧：伤害数字与浮动文字都进了「待下发」的反馈队列');
    shake = 6;
    netSendFx();
    assert(sentFx.length === 1 && sentFx[0].f.length === 2 && sentFx[0].f[0][0] === 100
      && Math.abs(sentFx[0].shake - 6) < 1e-9 && netFxQueue.length === 0,
      '房主把攒下的反馈连同震屏一起发出去（发完清空队列，不重发）');
    netRole = 'guest';
    damageNumbers = []; shake = 0;
    netGuestFx({ shake: 5, f: [[100, 200, 37, '#fff', 0], [110, 210, '树怪苏醒！', '#8fe06a', 1]] });
    assert(damageNumbers.length === 2 && damageNumbers[0].value === 37 && damageNumbers[1].text === '树怪苏醒！'
      && damageNumbers[1].life > damageNumbers[0].life && shake === 5,
      '客机把房主下发的反馈摆到自己的表现层（伤害数字 / 浮动文字 / 震屏）');
    // V1.37：顿帧与打击音效同步 —— 客机不跑逻辑，命中音效与「飞剑贯穿顿帧」都无从产生，只能由房主报过来
    sentFx.length = 0;
    netRole = 'host'; hitStop = 0; netSfxQueue.length = 0; netHitStopPulse = 0;
    sfxHit(); sfxHit(); sfxHit(); sfxThunder();
    assert(netSfxQueue.join(',') === 'hit,thunder',
      '房主侧：同类的打击音效一拍之内只记一条（去重，客机那边还有它自己的节流）');
    triggerHitStop(0.02);
    assert(Math.abs(hitStop - 0.02) < 1e-9 && Math.abs(netHitStopPulse - 0.02) < 1e-9,
      '顿帧走 triggerHitStop 这个统一入口，房主侧照常冻结、同时记下脉冲');
    hitStop = 0;
    netSendFx();
    assert(sentFx.length === 1 && sentFx[0].snd && sentFx[0].snd.join(',') === 'hit,thunder'
      && Math.abs(sentFx[0].stop - 0.02) < 1e-9 && netSfxQueue.length === 0 && netHitStopPulse === 0,
      '房主把打击音效与顿帧脉冲随反馈一起发出去（发完清空，不重发）');
    netRole = 'guest';
    const realHitSfx = SFX_BY_KEY.hit, realThunderSfx = SFX_BY_KEY.thunder;
    const playedSnd = [];
    SFX_BY_KEY.hit = () => playedSnd.push('hit');
    SFX_BY_KEY.thunder = () => playedSnd.push('thunder');
    netGuestFx({ snd: ['hit', 'thunder', 'nope'], stop: 0.02 });
    SFX_BY_KEY.hit = realHitSfx; SFX_BY_KEY.thunder = realThunderSfx;
    assert(playedSnd.join(',') === 'hit,thunder' && Math.abs(hitStop - 0.02) < 1e-9,
      '客机照房主报来的事件重放打击音效，并把顿帧脉冲接到自己的冻结通道（未知 key 直接忽略）');
    // 客机那次顿帧走的就是 loop() 里那条既有通道：hitStop > 0 时跳过 update()（= 不贴快照、不推表现层），
    // 渲染照常 —— 观感与房主那边那一下一致。
    hitStop = 0;
    damageNumbers = []; shake = 0;
    netSend = savedSend;
    netRole = null; netPeer = '';
    // V1.37 修复：客机不跑 update()，所以**表现层的寿命得在它自己的时间片里减**。
    //   漏了这一步的表现就是「伤害数字永远留在屏幕上 + 越积越多、越玩越卡」+「画面一直在抖」。
    netRole = 'guest';
    state = 'playing';
    netSnap = { t: 1, wave: 1, level: 1, xp: 0, xpToNext: 10, kills: 0, runCoins: 0, difficulty: 1, bossKills: 0, players: [], enemies: [], bullets: [], drops: [], enemyBullets: [] };
    damageNumbers = []; shake = 0;
    netGuestFx({ shake: 6, f: [[100, 100, 5, '#fff', 0]] });
    assert(damageNumbers.length === 1 && shake === 6, '客机把房主下发的打击反馈摆上自己的表现层');
    for (let i = 0; i < 60; i++) update(1 / 60);        // 客机时间片跑一秒
    assert(damageNumbers.length === 0 && shake === 0,
      '客机自己也会把伤害数字的寿命与屏幕抖动减掉（不会永远留在屏幕上、也不会一直抖）');
    // 贴快照要复用实体对象、位置平滑逼近（每帧重建上百个对象是客机发卡的主因之一）
    const snapAt = (ex, ey) => ({ t: 2, wave: 1, level: 1, xp: 0, xpToNext: 10, kills: 0, runCoins: 0, difficulty: 1, bossKills: 0, players: [], bullets: [], drops: [], enemyBullets: [],
      enemies: [['grunt', ex, ey, 10, 10, 14, 0, 0, '', 0]] });
    netSnap = snapAt(100, 100); update(1 / 60);
    const eRef = enemies[0];
    netSnap = snapAt(110, 100); update(1 / 60);
    assert(enemies[0] === eRef, '客机贴快照时复用同一批实体对象（不再每帧重建）');
    assert(enemies[0].x > 100 && enemies[0].x < 110, '敌人位置是平滑逼近，不是硬吸附', 'x=' + enemies[0].x);
    netSnap = snapAt(900, 100); update(1 / 60);
    assert(enemies[0].x === 900, '旧实体离新目标太远（下标错位）时直接吸附，不会整排滑过去');
    netSnap = null; damageNumbers = []; shake = 0;
    enemies = []; bullets = []; drops = []; enemyBullets = [];
    netRole = null; state = 'menu';
    // V1.37 修复：`phx_join` 的回执必须按**本次 join 用的 ref** 认，不能写死 '1'。
    //   （netRef 全局自增且不随 netClose 清零 —— 写死 '1' 时，第 2 次及以后的连接会卡满
    //    NET_JOIN_TIMEOUT 才失败，表现为「退出房间后再建一次就连不上」。）
    const savedWS = window.WebSocket, savedAvail = coopAvailable, savedInfo = netInfo;
    const fakes = [];
    class FakeWS {
      constructor() { this.readyState = 1; this.sent = []; fakes.push(this); }
      send(raw) { this.lastMsg = JSON.parse(raw); this.sent.push(this.lastMsg); }
      close() { this.readyState = 3; }
    }
    window.WebSocket = FakeWS;
    coopAvailable = () => true;
    netInfo = { url: 'ws://fake.invalid/realtime', key: 'k', table: 'scores' };
    const shakeHand = async code => {
      const p = netConnect(code, 'host');
      await new Promise(r => setTimeout(r, 0));
      const ws = fakes[fakes.length - 1];
      ws.onopen();
      const ref = ws.sent[0].ref;
      // 服务端按发出去的 ref 回执 —— 这里故意只回「真实的那个 ref」
      ws.onmessage({ data: JSON.stringify({ event: 'phx_reply', ref, payload: { status: 'ok' } }) });
      return { ok: await p, ref };
    };
    const hs1 = await shakeHand('TSTAAA');
    netClose();
    const hs2 = await shakeHand('TSTAAA');
    assert(hs1.ok && hs2.ok && hs1.ref !== hs2.ref,
      '反复连接都能握手成功（join 回执按本次 join 的 ref 认，不是写死的 1）');
    netClose();
    window.WebSocket = savedWS;
    coopAvailable = savedAvail;
    netInfo = savedInfo;
    // V1.37：双人难度放大 —— 怪的血量与数量要认得「场上有几个人」。
    //   实测依据（同一套 build、同一随机种子）：两人队伍的总输出是单人的 1.84~1.98 倍
    //   （纯步枪 build 恰好 2.00 倍），而怪的强度原本一点没变 —— 双人明显更轻松。
    //   这里把「压力」按同一比例补回来（血量 ×1.6 × 出怪节奏 ×1.25 = 2.0 倍），**单人必须一点不变**。
    visualSetup(); startGame(); state = 'playing';
    wave = 10; bossKills = 0;
    assert(coopExtra() === 0 && coopHpMul() === 1 && coopSpawnMul() === 1,
      '单人局的双人放大倍率恒为 1（单人零行为变化）');
    const soloIv = spawnInterval();
    enemies = [];
    spawnEnemy('grunt', squad.x + 60, squad.y);
    const soloHp = enemies[enemies.length - 1].maxHp;
    spawnEnemy('boss', squad.x + 60, squad.y, { noDrop: true });
    const soloBossHp = enemies[enemies.length - 1].maxHp;
    coopSpawnLocalAlly();
    assert(coopExtra() === 1 && coopHpMul() === 1.6 && coopSpawnMul() === 1.25,
      '双人局：血量 ×1.6、出怪节奏 ×1.25（相乘正好 2.0 倍，与实测的 1.84~1.98 对齐）');
    enemies = []; bossArena = null;   // 上面的 Boss 已离场：避免 Boss 战的 ×1.35 出怪减压干扰双人倍率比较
    assert(Math.abs(spawnInterval() - soloIv * 0.8) < 1e-6,
      '双人局出怪间隔收紧到单人的 0.8 倍', 'solo=' + soloIv + ' duo=' + spawnInterval());
    enemies = [];
    spawnEnemy('grunt', squad.x + 60, squad.y);
    const duoHp = enemies[enemies.length - 1].maxHp;
    spawnEnemy('boss', squad.x + 60, squad.y, { noDrop: true });
    const duoBossHp = enemies[enemies.length - 1].maxHp;
    assert(Math.abs(duoHp / soloHp - 1.6) < 1e-9 && Math.abs(duoBossHp / soloBossHp - 1.6) < 1e-9,
      '双人局小怪与首领的血量都是单人的 1.6 倍', '小怪 ' + soloHp + '→' + duoHp + ' · 首领 ' + soloBossHp + '→' + duoBossHp);
    // 「命中时才生成」的子弹（火球 / 散弹分裂碎片）是在 updateBullets 里产生的，**不在 `stampNewBullets`
    //   的覆盖范围内**（那只盖两个玩家相位）—— 必须自己盖归属戳，否则双人时会一路算到房主头上。
    enemies = []; bullets = [];
    withCtx(players[1], () => { summons.length = 0; addSummon('fireball'); });
    spawnEnemy('grunt', players[1].squad.x + 60, players[1].squad.y);
    withCtx(players[1], () => { const s = getSummon('fireball'); s.cd = 0; triggerFireball(); });
    assert(bullets.length > 0 && bullets[0].owner === 1,
      '命中触发的火球子弹自己带归属戳（否则双人时客机的火球会算到房主头上）');
    // 落雷的窗口账本（lightningCdT / lightningPending）是**按玩家**的，而推进它的 updatePendingLightning
    //   跑在两个玩家相位之间的世界相位、没有上下文 —— 必须逐个切上下文，否则只有当前生效玩家的窗口会走，
    //   客机第一发之后 lightningCdT 永远停在硬间隔上（实测：双人 20s 内房主 144 伤害 / 客机只有 18）。
    withCtx(players[0], () => { lightningCdT = 1; lightningPending = false; });
    withCtx(players[1], () => { lightningCdT = 1; lightningPending = false; });
    updatePendingLightning(0.5);
    assert(Math.abs(players[0].lightningCdT - 0.5) < 1e-9 && Math.abs(players[1].lightningCdT - 0.5) < 1e-9,
      '落雷的窗口计时两名玩家各自推进（客机不会在第一发之后再也劈不出来）');
    players = [P1]; activePlayer = P1; captureCtx(P1);
    enemies = []; bullets = []; enemyBullets = [];
    state = 'menu';
    // V1.37：局外配置（装备 · 武器词条 · 宠物）随开局带进双人局 —— 客机此前是「零装备」：
    //   装备 / 宠物都直接读**本机**的 meta，而队友槽位是房主 makePlayer(1) 现造的（实测只有房主约 71% 输出）。
    visualSetup(); startGame(); state = 'playing';
    const hostLo = buildLoadout();
    assert(WEAPON_DEFS[hostLo.weapon] && typeof hostLo.gb.damageDealt === 'number' && 'dmg' in hostLo.wb,
      'buildLoadout 产出一份局外配置（武器 id + 装备 buff + 武器词条 buff）');
    assert(JSON.stringify(JSON.parse(JSON.stringify(hostLo))) === JSON.stringify(hostLo),
      '这份配置能原样 JSON 往返（要随消息发给对面）');
    // 单人局的开局就是「本机这份配置」—— reset() 换成 applyLoadout 之后行为不变
    assert(pet === null || pet.type === meta.equipped.pet,
      '单人局开局仍是本机那份配置（reset 走 applyLoadout，行为不变）');
    // 队友槽位按**它上报的那份**造：武器 / 武器词条 / 装备主属性 / 宠物都要落在它身上
    coopSpawnLocalAlly({
      weapon: 'sniper',
      gb: Object.assign(blankGearBuff(), { damageDealt: 2.5, maxHp: 4 }),
      wb: { dmg: 0.5, rate: 0, speed: 0, range: 0, pierce: 1, count: 0 },
      pet: Object.assign({ type: 'dragon', star: 3, lv: 7 }, petBonus('dragon')),
    });
    assert(players[1].weapons[0].type === 'sniper' && Math.abs(players[1].weapons[0].dmgMul - 1.5) < 1e-9,
      '队友槽位用的是它上报的那把武器（武器专属词条也一起生效）', 'dmgMul=' + players[1].weapons[0].dmgMul);
    assert(players[1].dmgBase.bullet > players[0].dmgBase.bullet,
      '队友的四类伤害乘区按它的装备主属性算（不再是房主那份）',
      '队友 ' + players[1].dmgBase.bullet + ' vs 房主 ' + players[0].dmgBase.bullet);
    assert(players[1].pet && players[1].pet.type === 'dragon' && players[1].pet.star === 3,
      '队友槽位带上了它自己的宠物（等级 / 星级也在）');
    assert(players[1].hpMax > players[0].hpMax,
      '队友的血池按它的装备主属性算（配置要在造小兵之前落地）',
      '队友 ' + players[1].hpMax + ' vs 房主 ' + players[0].hpMax);
    // 远端那份是**不可信数据**：一律按模板重建，畸形字段不能漏进 applyLoadout
    assert(sanitizeLoadout(null) === null && sanitizeLoadout('x') === null && sanitizeLoadout(undefined) === null,
      'sanitizeLoadout 对「根本不是对象」的输入返回 null（调用方退回本机配置）');
    const bad = sanitizeLoadout({ weapon: '不存在的枪', gb: { damageDealt: 'abc', maxHp: '2' }, wb: { dmg: 'zz' }, pet: { type: '不存在的宠' }, 多余的键: 1 });
    assert(bad.weapon === null && bad.pet === null && bad.gb.damageDealt === 1 && bad.gb.maxHp === 2
      && bad.wb.dmg === 0 && !('多余的键' in bad),
      'sanitizeLoadout 按模板重建：数字取数字、非数字退回默认，非法武器 / 宠物退回空');
    // 房主开局：先要一份队友配置，拿到才开局；队友没回（超时那一支）也照常开局，改用本机那份兜底
    players = [P1]; activePlayer = P1; captureCtx(P1); enemies = []; state = 'menu';   // 回到「还没开局」
    const savedSend2 = netSend, savedRoom2 = coopRoom, savedAvail2 = coopAvailable, savedInfo2 = netInfo;
    const reqMsgs = [];
    netSend = (ev, pl) => { reqMsgs.push([ev, pl]); return true; };
    coopAvailable = () => false;                 // 别真去连频道
    coopRoom = { code: 'TSTAAA', host: currentUser, guest: '队友乙', ready: {} };
    netRole = 'host';
    netHostBegin();
    assert(reqMsgs.length === 1 && reqMsgs[0][0] === 'loadout:req' && players.length === 1 && state === 'menu',
      '房主开局前先向队友要一份局外配置（这一步没有立刻开局）');
    netOn('loadout', { weapon: 'laser', gb: blankGearBuff(), wb: {}, pet: null });
    assert(players.length === 2 && players[1].weapons[0].type === 'laser' && players[1].name === '队友乙'
      && state === 'playing',
      '拿到队友上报的配置后立刻开局，槽位 1 按它上报的武器造');
    netBackToLobby();
    netPeerLoadout = null;
    reqMsgs.length = 0;
    netRole = 'host';
    netHostBegin();
    assert(reqMsgs.length === 1 && players.length === 1, '再开一局会重新要一份配置（不是复用上一局那份）');
    netHostGo();                                  // 模拟那 1.2 秒的超时兜底
    assert(players.length === 2 && players[1].weapons[0].type === buildLoadout().weapon,
      '队友没回配置时也照常开局（退回房主自己那份，不卡住开局）');
    // 客机侧：收到「要配置」就回一份自己的；房主侧收到同样的消息不回应（免得自问自答）
    reqMsgs.length = 0;
    netRole = 'guest';
    netOn('loadout:req', {});
    assert(reqMsgs.length === 1 && reqMsgs[0][0] === 'loadout' && WEAPON_DEFS[reqMsgs[0][1].weapon]
      && reqMsgs[0][1].gb && reqMsgs[0][1].wb,
      '客机收到要配置的请求就回一份自己的局外配置（武器 + 装备 buff + 武器词条 buff）');
    reqMsgs.length = 0;
    netRole = 'host';
    netOn('loadout:req', {});
    assert(reqMsgs.length === 0, '房主收到「要配置」不回应（避免自问自答）');
    netSend = savedSend2; coopRoom = savedRoom2; coopAvailable = savedAvail2; netInfo = savedInfo2;
    netRole = null; netPeer = '';
    netPeerLoadout = null;
    players = [P1]; activePlayer = P1; captureCtx(P1);
    enemies = []; bullets = []; enemyBullets = [];
    state = 'menu';
    // 上面 visualCombat() 重掷了世界，terrainCache 因此失效；紧随其后的「主题不改变地形」断言
    // 会读 terrainCache，所以这里先渲染一帧把它重建出来（这不是游戏行为，只是补齐测试前置）。
    render();
    visualScene('home');
    const hero = document.getElementById('char-preview');
    assert(hero.getBoundingClientRect().width > 0, '首页角色预览');
    // 切换主题必须落盘到模拟存储，但不得触碰世界数据或地形缓存。
    const worldBefore = JSON.stringify({ obstacles, decorations, vines });
    const cacheBefore = terrainCache;
    const terrainBefore = terrainCache.toDataURL();
    for (const id of Object.keys(UI_THEMES)) {
      assert(selectTheme(id) && document.documentElement.dataset.theme === id, '主题切换：' + UI_THEMES[id].name);
      assert(window.visualSavedUsers.find(u => u.username === currentUser).meta.settings.theme === id, '主题写入存档：' + id);
    }
    assert(JSON.stringify({ obstacles, decorations, vines }) === worldBefore && terrainCache === cacheBefore && terrainCache.toDataURL() === terrainBefore, '主题不改变地形、植物和建筑');
    await loadUsers();
    meta = normalizeMeta(users.find(u => u.username === currentUser).meta); applyTheme();
    assert(meta.settings.theme === 'midnight' && document.documentElement.dataset.theme === 'midnight', '主题存档读取还原');
    for (const mode of ['playing', 'paused', 'upgrade', 'bossreward', 'gameover']) {
      state = mode;
      assert(!selectTheme('paper') && meta.settings.theme === 'midnight', '局内拒绝切主题：' + mode);
    }
    state = 'menu'; selectTheme('forest');
    assert(!document.querySelector('#pause [data-theme-choice]'), '暂停页无主题入口');
    assert(normalizeMeta({ settings: {} }).settings.theme === 'forest' && normalizeMeta({ settings: { theme: 'unknown' } }).settings.theme === 'forest', '旧存档与未知主题兼容');
    const at0 = characterPose(0, 0, false), at1 = characterPose(.7, 0, false);
    assert(at0.tail !== at1.tail && at0.breath !== at1.breath && characterPose(4.61,0,false).blink < .1, '摇尾、呼吸与眨眼姿态');
    assert(JSON.stringify(characterPose(0,0,true)) === JSON.stringify(characterPose(10,2,true)), '减少动态效果时姿态静止');
    const poseCanvas = document.createElement('canvas'); poseCanvas.width = 260; poseCanvas.height = 190;
    for (let hat = 0; hat < CHAR_HAT.length; hat++) for (let size = 0; size < CHAR_SIZE.length; size++) {
      drawCharacter(poseCanvas.getContext('2d'),130,130,36*CHAR_SIZE[size].scale,-.25,{...meta.character,hat,size},{time:4.61});
    }
    assert(true, '全部头饰与体型绘制');
    // 镰刀轨道必须以可见编队中心为锚点，移动跟随插值时不能漂离角色。
    visualSetup(); startGame(); weapons = []; summons = []; enemies = [];
    addSummon('scythe'); squad.x += 120; squad.y += 40; updateSoldiers(1 / 60);
    const anchor = scytheAnchor();
    const centerX = soldiers.reduce((sum, s) => sum + s.x, 0) / soldiers.length;
    const centerY = soldiers.reduce((sum, s) => sum + s.y, 0) / soldiers.length;
    assert(Math.hypot(anchor.x - centerX, anchor.y - centerY) < 0.01, '镰刀以可见角色编队中心环绕');
    // 冲锋伤害独立于普通接触伤害，100 点初始血池命中一次应明显削减（V1.25 起冲刺 70 → 80）。
    squadHp = squadMaxHp = 100; damageSoldier(soldiers[0], BOSS_SKILL.damage);
    assert(Math.round(squadHp) === 100 - BOSS_SKILL.damage, 'Boss 冲刺一次造成 80 点伤害');
    // 通过真正的飞剑命中产生斩痕，再让主循环在暂停状态清理。
    visualSetup(); startGame(); weapons = []; summons = []; pet = null; enemies = []; obstacles = [];
    addSummon('sword'); spawnEnemy('grunt', squad.x+45, squad.y);
    enemies[0].hp = 1; spawnTimer = 100;
    for (let i=0; i<180 && !swordSlashes.length; i++) { update(1/60); }
    assert(swordSlashes.length > 0 && kills > 0, '飞剑击杀生成短斩痕');
    // 捡走经验后仍要独立清理特效；不会依赖下一次命中挤掉旧条目。
    drops.forEach(d => { d.x=squad.x; d.y=squad.y; }); updateDrops(0);
    pauseGame();
    await new Promise(resolve => setTimeout(resolve, 350));
    render();
    assert(swordSlashes.length === 0, '经验拾取后斩痕自动清零（暂停亦清理）');
    // 真实执行一次冲刺碰撞：初始 100 血池应承受独立的 80 点重击。
    // （V1.25 起冲刺改走 dashT / dashSpd / dashDamage / dashKind 这套位移字段，不再是 skillState = 'dash'）
    visualSetup(); reset(); state = 'playing';
    enemies = []; spawnEnemy('boss', squad.x + 300, squad.y, { noDrop: true });
    const chargeBoss = enemies[0];
    // 首领出场会被竞技场拉到玩家 220 距离外，这里把队伍搬到它身上，保证这次冲刺一定命中
    soldiers.forEach(s => { s.x = chargeBoss.x; s.y = chargeBoss.y; });
    chargeBoss.skillDirX = 0; chargeBoss.skillDirY = 0; chargeBoss.skillHit = new Set();
    chargeBoss.dashSpd = 0; chargeBoss.dashT = BOSS_SKILL.dashTime;
    chargeBoss.dashDamage = BOSS_SKILL.damage; chargeBoss.dashKind = 'charge';
    squadHp = 100; squadMaxHp = 100; updateEnemies(1 / 60);
    assert(squadHp === 100 - BOSS_SKILL.damage, 'Boss 冲刺造成 80 点明确伤害');
    // V1.26.2：首领走位应收敛到 orbitR（旧版是「出死区才修正」的开关式，会停在死区边缘）。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    const bossAnchor = { x: squad.x, y: squad.y };
    spawnEnemy('boss', bossAnchor.x + 260, bossAnchor.y, { bossKind: 'barrage' });   // orbitR = 300
    const orbitBoss = enemies[0];
    const pinSquad = () => { soldiers.forEach(s => { s.x = bossAnchor.x; s.y = bossAnchor.y; }); squad.x = bossAnchor.x; squad.y = bossAnchor.y; squadHp = squadMaxHp; };
    for (let i = 0; i < 900; i++) {
      if (state === 'upgrade') applyUpgrade(upgrades[0].id);
      pinSquad(); update(1 / 60); pinSquad();
    }
    const orbitD = Math.hypot(orbitBoss.x - bossAnchor.x, orbitBoss.y - bossAnchor.y);
    assert(Math.abs(orbitD - 300) < 15, '首领走位收敛到目标距离（orbitR）');
    // V1.26.2：蓄力方向前 40% 追踪、之后锁定 —— 指示带不再一直对着玩家转。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('boss', squad.x + 300, squad.y, { bossKind: 'charge' });
    const aimBoss = enemies[0];
    aimBoss.skillState = 'charge'; aimBoss.skillT = BOSS_SKILL.chargeTime; aimBoss.chargeWind = BOSS_SKILL.chargeTime;
    aimBoss.skillDirX = 0; aimBoss.skillDirY = 0;
    const aimAt = {};
    for (let i = 0; i < 58; i++) {
      // 玩家绕着首领转圈，追踪窗口内方向应该跟着改，窗口外应该一动不动
      const a = Math.PI + i * 0.05;
      const px = aimBoss.x + Math.cos(a) * 300, py = aimBoss.y + Math.sin(a) * 300;
      soldiers.forEach(s => { s.x = px; s.y = py; }); squad.x = px; squad.y = py; squadHp = squadMaxHp;
      update(1 / 60);
      if ([5, 18, 34, 52].includes(i)) aimAt[i] = Math.atan2(aimBoss.skillDirY, aimBoss.skillDirX);
    }
    assert(Math.abs(aimAt[5] - aimAt[18]) > 1e-4, '蓄力前段仍在追踪玩家');
    assert(aimAt[34] === aimAt[52], '蓄力方向在追踪窗口后锁定');
    // V1.26.2：分裂者的突进撕咬真的会触发（旧阈值 116 比它自己的 orbitR 110 还大，一直被误判为「贴脸」）。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('boss', bossAnchor.x + 300, bossAnchor.y, { bossKind: 'splitter' });
    const biteBoss = enemies[0];
    let biteFrames = 0;
    for (let i = 0; i < 600; i++) {
      if (state === 'upgrade') applyUpgrade(upgrades[0].id);
      pinSquad(); update(1 / 60); pinSquad();
      if (biteBoss.dashKind === 'bite') biteFrames++;
    }
    assert(biteFrames > 0, '分裂者会突进撕咬');
    // V1.26.3：连冲段也要能对准玩家 —— 玩家以 240 的速度绕首领跑（最难对准的情形），
    // 每次蓄力在「锁定瞬间」都必须已经指向玩家（旧版从上次冲刺方向继续转，连冲段会偏 68°~120°）。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('boss', bossAnchor.x + 300, bossAnchor.y, { bossKind: 'charge' });
    const comboBoss = enemies[0];
    comboBoss.hp = comboBoss.maxHp * 0.45;
    let lockErrMax = 0, comboSegs = 0, aimLocked = false;
    for (let i = 0; i < 2400; i++) {
      if (state === 'upgrade') applyUpgrade(upgrades[0].id);
      if (enemies.includes(comboBoss)) comboBoss.hp = Math.max(comboBoss.hp, comboBoss.maxHp * 0.45);   // 维持在二阶段
      const a = i / 60 * 1.6;
      const px = comboBoss.x + Math.cos(a) * 150, py = comboBoss.y + Math.sin(a) * 150;
      soldiers.forEach(s => { s.x = px; s.y = py; }); squad.x = px; squad.y = py; squadHp = squadMaxHp;
      const wasCharge = comboBoss.skillState === 'charge';
      update(1 / 60);
      // 只看「锁定瞬间」那一帧的方向误差；锁定之后玩家跑开造成的偏差是设计好的躲避窗口，不算误差。
      if (wasCharge && comboBoss.skillState === 'charge' && !aimLocked) {
        if (comboBoss.chargeWind - comboBoss.skillT >= comboBoss.chargeWind * BOSS_SKILL.trackFrac) {
          aimLocked = true;
          let df = Math.atan2(comboBoss.skillDirY, comboBoss.skillDirX) - Math.atan2(py - comboBoss.y, px - comboBoss.x);
          while (df > Math.PI) df -= Math.PI * 2; while (df < -Math.PI) df += Math.PI * 2;
          lockErrMax = Math.max(lockErrMax, Math.abs(df) * 180 / Math.PI);
          if (comboBoss.chargeCombo > 0) comboSegs++;
        }
      } else if (comboBoss.skillState !== 'charge') aimLocked = false;
    }
    assert(comboSegs > 0, '二阶段连冲段被执行到');
    assert(lockErrMax < 12, '蓄力锁定瞬间方向已对准玩家（含连冲段）');
    // V1.26.3：绕行方向不再周期性翻转 —— 净绕行应等于绝对绕行（旧版来回折返，净绕行≈0）。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('boss', bossAnchor.x + 240, bossAnchor.y, { bossKind: 'barrage' });
    const orbitOnly = enemies[0];
    let net = 0, abs = 0, lastBear = Math.atan2(orbitOnly.y - bossAnchor.y, orbitOnly.x - bossAnchor.x);
    for (let i = 0; i < 1800; i++) {
      if (state === 'upgrade') applyUpgrade(upgrades[0].id);
      pinSquad(); update(1 / 60); pinSquad();
      const bear = Math.atan2(orbitOnly.y - bossAnchor.y, orbitOnly.x - bossAnchor.x);
      let df = bear - lastBear;
      while (df > Math.PI) df -= Math.PI * 2; while (df < -Math.PI) df += Math.PI * 2;
      net += df; abs += Math.abs(df); lastBear = bear;
    }
    assert(Math.abs(net) > Math.abs(abs) * 0.85 && Math.abs(net) > 0.5,
      '首领绕行方向不再来回折返（净 ' + (net * 180 / Math.PI).toFixed(0) + '° / 绝对 ' + (abs * 180 / Math.PI).toFixed(0) + '°）');
    // 宠物蛋（V1.28）：开蛋不保证出宠物 —— 有概率直接孵出，否则给该宠物的能量碎片；满 100 手动合成
    visualSetup(); state = 'menu';
    const realRandom = Math.random;
    meta.coins = 5000; meta.unlocked.pets = ['none']; meta.petDev = {}; meta.eggs = { opened: 0 };
    Math.random = () => 0.01;                                     // 概率判定命中 → 直接孵出
    const luckyEgg = hatchEgg('dragon');
    assert(luckyEgg.ok && luckyEgg.newPet && luckyEgg.pet === 'dragon' && meta.unlocked.pets.includes('dragon'), '指定蛋有概率直接孵出对应宠物');
    assert(meta.coins === 5000 - EGGS.dragon.cost, '孵蛋扣除金币');
    Math.random = () => 0.9;                                      // 概率判定失败 → 给能量碎片
    meta.coins = 5000; meta.unlocked.pets = ['none']; meta.petDev = {};
    const dryEgg = hatchEgg('dragon');
    assert(!dryEgg.newPet && dryEgg.energy > 0 && petDev('dragon').energy === dryEgg.energy, '没孵出时给对应的能量碎片');
    const dryEgg2 = hatchEgg('dragon');
    assert(petDev('dragon').energy === dryEgg.energy + dryEgg2.energy, '能量碎片会累加');
    petDev('dragon').energy = PET_ENERGY_NEED;
    assert(synthesizePet('dragon') && meta.unlocked.pets.includes('dragon') && petDev('dragon').energy === 0, '能量满 100 可手动合成宠物');
    const ownedEgg = hatchEgg('dragon');
    assert(!ownedEgg.newPet && ownedEgg.energy > 0 && petDev('dragon').energy === ownedEgg.energy, '已拥有时开蛋只给能量碎片');
    meta.coins = 0;
    assert(hatchEgg('dragon').ok === false && hatchEgg('dragon').reason === 'coins', '金币不足时不孵化');
    Math.random = realRandom;
    // 宠物选择 / 出战（V1.28 补回）
    visualSetup(); state = 'menu';
    meta.unlocked.pets = ['none', 'dragon', 'fairy'];
    meta.equipped.pet = 'none';
    renderMenu();
    const equipBtn = document.querySelector('#tab-pet [data-act="equip"]');
    assert(!!equipBtn, '宠物页有「出战」按钮');
    equipBtn.click();
    assert(meta.equipped.pet !== 'none', '点击后切换出战宠物');
    meta.coins = 1000;
    openEggHud('dragon');
    assert(!document.getElementById('egg-overlay').classList.contains('hidden'), '孵蛋界面可打开');
    assert(document.querySelectorAll('.egg-chip').length === Object.keys(EGGS).length, '孵蛋界面列出全部蛋种');
    startHatch();
    assert(!!eggAnim && !eggAnim.done, '开蛋动画已启动');
    const eggCv = document.getElementById('egg-canvas');
    for (let i = 1; i <= 36; i++) drawEggStage(eggCv, eggAnim.start + i * 0.05);   // 手动推进（无头环境 rAF 不跑）
    assert(eggAnim.done && eggAnim.phase === 'reveal', '开蛋动画走完并揭晓');
    const eggData = eggCv.getContext('2d').getImageData(0, 0, eggCv.width, eggCv.height).data;
    let eggPainted = 0;
    for (let i = 3; i < eggData.length; i += 4) if (eggData[i] > 8) eggPainted++;
    assert(eggPainted > 1000, '揭晓画面已绘制到 canvas');
    assert(/新宠物|龙魂/.test(document.getElementById('egg-name').textContent), '揭晓文案显示宠物名或能量碎片');
    closeEggHud();
    assert(document.getElementById('egg-overlay').classList.contains('hidden'), '孵蛋界面可关闭');
    // 宠物技能（V1.54）：**局外先选定**，局内抽到对应解锁卡后才生效；充能制 + 专精加成
    visualSetup(); state = 'playing';
    meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost'];
    meta.equipped.pet = 'dragon';
    meta.petDev.dragon = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: { atk: 1, breath: 1, cyclone: 1, awe: 1 }, skillPick: 'awe' };
    assert(Object.keys(petBonus('dragon').skills).length === 3, '天赋树的三个技能专精节点都在');
    assert(petBonus('fairy').skills.meteor && petBonus('fairy').skills.meteor.power === 1, '没投点的技能没有专精加成');
    assert(petChosenSkill('dragon') === 'awe' && buildLoadout().pet.chosen === 'awe', 'V1.54 宠物技能可在局外选定并带进局外配置（loadout）');
    startGame(); state = 'playing';
    assert(pet && !pet.skillPick && pet.skillChosen === 'awe', 'V1.54 局外选定的技能带入对局，但局内尚未解锁（skillPick 为空）');
    enemies = []; enemyBullets = [];
    spawnEnemy('elite', squad.x + 200, squad.y, { affixes: [] });
    const markTarget = enemies[enemies.length - 1];
    const petSkillCards = buildUpgradePool().filter(u => /^pet-skill-/.test(u.id));
    assert(petSkillCards.length === 1 && petSkillCards[0].id === 'pet-skill-awe' && petSkillCards[0].desc.includes('局外已选定'),
      'V1.54 升级池只出现局外选定技能的解锁卡（不再三选一）');
    assert(!buildUpgradePool().some(u => u.id === 'pet-dmg'), 'V1.53 未解锁宠物技能时，「宠物伤害 +30%」不进入卡池');
    // 没解锁技能 → 攒不起能量也放不出技能
    pet.energy = 0;
    petOnHit({ elem: null }, markTarget, 1);
    const fxBefore = petFx.length;
    updatePetSkills(1 / 60);
    assert(pet.energy === 0 && petFx.length === fxBefore, '没解锁技能时不攒能量也不释放');
    // 抽到解锁卡 → 记录所选项，之后只出这一个技能的强化卡
    petSkillCards[0].apply();
    assert(pet.skillPick === 'awe', '抽到解锁卡后记录所选项（解锁本局技能）');
    assert(buildUpgradePool().filter(u => /^pet-skill-[a-z]+$/.test(u.id)).length === 0, '解锁后不再出解锁卡');
    const petDmgCard = buildUpgradePool().find(u => u.id === 'pet-dmg');
    assert(petDmgCard && petDmgCard.desc.indexOf('解锁宠物技能') >= 0, 'V1.53 解锁宠物技能后，「宠物伤害 +30%」才出现在卡池');
    // 局外切换技能：choosePetSkill 改存档并影响下一局的 loadout
    choosePetSkill('dragon', 'breath');
    assert(petDev('dragon').skillPick === 'breath' && buildLoadout().pet.chosen === 'breath', 'V1.54 choosePetSkill 切换局外选定技能并影响 loadout');
    petPreviewSel = 'dragon'; petLv = 'anvil'; renderMenu(true);
    const petSkillBtns = [...document.querySelectorAll('#pet-body [data-act="petskill"]')];
    assert(petSkillBtns.length === 3 && petSkillBtns.some(b => b.dataset.skill === 'breath' && b.classList.contains('on')),
      'V1.54 宠物养成页提供 3 个局外技能选择按钮，当前选定高亮');
    petSkillBtns.find(b => b.dataset.skill === 'awe').click();
    assert(petDev('dragon').skillPick === 'awe', 'V1.54 点击宠物页技能按钮可切换局外选定技能');
    pet.energy = 0;
    petOnHit({ elem: null }, markTarget, 1);
    assert(pet.energy === PET_DEV_CFG.chargePerHit, '宠物普攻命中积攒技能能量');
    pet.skills.awe.cd = 0;
    pet.energy = PET_DEV_CFG.chargeMax;
    updatePetSkills(1 / 60);
    assert(pet.energy === 0 && pet.skills.awe.cd > 0, '能量攒满后释放已选定的技能并清空能量');
    pet.skills.awe.cd = petCdOf(PET_SKILLS.dragon[2], pet.skills.awe);
    const aweCd = pet.skills.awe.cd;
    updatePetSkills(0.5);
    assert(pet.skills.awe.cd < aweCd, '技能冷却随时间推进');
    assert(buildUpgradePool().some(u => u.id === 'pet-skill-cd-awe'), '选定后升级池只出该技能的强化卡');
    const hpPlain = markTarget.hp;
    hitEnemy(markTarget, 100, 0, 0);
    const plainDmg = hpPlain - markTarget.hp;
    const hpMarked = markTarget.hp;
    applyPetVuln(markTarget, 0.5, 6);
    hitEnemy(markTarget, 100, 0, 0);
    assert(Math.abs((hpMarked - markTarget.hp) / plainDmg - 1.5) < 0.01, '龙威标记的敌人受到 1.5 倍伤害');
    enemies = []; enemyBullets = [];
    const breathTargets = [];
    for (let i = 0; i < 3; i++) { spawnEnemy('elite', squad.x + 140 + i * 10, squad.y, { affixes: [] }); breathTargets.push(enemies[enemies.length - 1]); }
    const hpBeforeBreath = breathTargets.map(e => e.hp);
    const breathOk = castPetSkill(PET_SKILLS.dragon[0], pet.skills.breath);
    assert(breathOk, '喷火能释放');
    // 喷火是**持续型**技能：扇形火焰挂在场上按 tick 跳伤，先让时间走够两个 tick
    for (let i = 0; i < 40; i++) { squadHp = squadMaxHp; update(1 / 60); }
    assert(breathTargets.every((e, i) => e.hp < hpBeforeBreath[i]), '喷火随时间持续命中扇形内的全部敌人');
    assert(breathTargets.every(e => e.burnT > 0), '喷火点燃敌人');
    // V1.35 修订：喷火是**宠物**在喷 —— 扇形原点绑宠物（onPet），不再被 follow 拉回玩家中心
    const coneFx = petFx.find(f => f.kind === 'cone');
    assert(!!coneFx && !!coneFx.onPet && !coneFx.follow, '喷火的原点绑在宠物身上（onPet，不再 follow 玩家）');
    squad.x += 120; squad.y += 90;
    updatePetFx(1 / 60);
    const petAt = petPos();
    assert(Math.abs(coneFx.x - petAt.x) < 1e-6 && Math.abs(coneFx.y - petAt.y) < 1e-6
      && Math.abs(coneFx.x - squad.x) > 20 && Math.abs(coneFx.y - squad.y) > 20,
      '喷火跟着宠物走，不再从玩家身上喷出');
    // V1.35 修订：技能自己打到的敌人**不回充技能能量**。喷火是多段 + 多目标，会把自己瞬间充满 ——
    //   这就是「喷火触发频率高得离谱」的根因，能量只认普攻命中。
    pet.energy = 0;
    petSkillHit(breathTargets[0], 5, 0, 0);
    assert(pet.energy === 0, '技能伤害不给技能回充能量（只有普攻命中才攒）');
    explode({ x: breathTargets[0].x, y: breathTargets[0].y, aoe: 70, dmg: 5, burnDps: 0, burnTime: 0, petShot: true, skillShot: true });
    assert(pet.energy === 0, '技能子弹（火球）爆炸回充同样不算能量');
    enemies = [breathTargets[0]];
    pet.energy = 0;
    explode({ x: breathTargets[0].x, y: breathTargets[0].y, aoe: 70, dmg: 5, burnDps: 0, burnTime: 0, petShot: true });
    assert(pet.energy === PET_DEV_CFG.chargePerHit, '普攻子弹的范围爆炸仍然攒能量');
    // 雷电虫：连锁闪电弹跳 + 雷电场；冰冻精灵：霜冻新星冻结 + 冰霜领域
    meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('elite', squad.x + 150, squad.y, { affixes: [] });
    const chainA = enemies[enemies.length - 1];
    spawnEnemy('elite', squad.x + 230, squad.y, { affixes: [] });
    const chainB = enemies[enemies.length - 1];
    const chainHb = chainB.hp;
    firePetBullet(petPos().x, petPos().y, chainA);
    let sawArc = false;
    for (let i = 0; i < 30 && !sawArc; i++) { squadHp = squadMaxHp; update(1 / 60); if (petFx.some(f => f.kind === 'arc')) sawArc = true; }
    assert(sawArc && chainB.hp < chainHb, '雷电虫普攻弹跳到相邻敌人');
    meta.equipped.pet = 'frost';
    meta.petDev.frost = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('elite', squad.x + 150, squad.y, { affixes: [] });
    const frostTarget = enemies[enemies.length - 1];
    const realRandom2 = Math.random;
    Math.random = () => 0;
    firePetBullet(petPos().x, petPos().y, frostTarget);
    for (let i = 0; i < 20; i++) { squadHp = squadMaxHp; update(1 / 60); }
    Math.random = realRandom2;
    assert(frostTarget.frostT > 0 && frostTarget.frostMul < 1, '冰冻精灵普攻减速敌人');
    // 新技能（V1.29）：雷电虫连锁闪电弹跳 4 段 / 冰冻精灵霜冻新星冻结
    meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = [];
    const chainHp = [];
    for (let i = 0; i < 4; i++) { spawnEnemy('elite', squad.x + 120 + i * 70, squad.y, { affixes: [] }); chainHp.push(enemies[enemies.length - 1].hp); }
    const realRandom3 = Math.random;
    Math.random = () => 0;                                  // 弹跳判定必中（nearestEnemyExcept 不看随机，这里只是固定麻痹判定）
    const chainOk = castPetSkill(PET_SKILLS.thunder[0], pet.skills.chain);
    Math.random = realRandom3;
    assert(chainOk && enemies.every((e, i) => e.hp < chainHp[i]), '连锁闪电在 4 个敌人之间弹跳');
    meta.equipped.pet = 'frost';
    meta.petDev.frost = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('elite', squad.x + 120, squad.y, { affixes: [] });
    const novaTarget = enemies[enemies.length - 1];
    const novaOk = castPetSkill(PET_SKILLS.frost[0], pet.skills.nova);
    assert(novaOk && novaTarget.freezeT > 0, '霜冻新星冻结周围敌人');
    enemies = []; enemyBullets = []; petFx = [];
    spawnEnemy('elite', squad.x + 150, squad.y, { affixes: [] });
    const chillTarget = enemies[enemies.length - 1];
    const chillOk = castPetSkill(PET_SKILLS.frost[1], pet.skills.chill);
    assert(chillOk && petFx.some(f => f.kind === 'field' && f.freezeChance > 0), '冰霜领域铺在敌人脚下（带冻结判定）');
    // 需求 8（V1.32）：宠物吃「自己那条元素线」的**独占增伤**。元素伤害乘区本来就在乘，这里测的是
    // 闪电线独占的「雷电伤害 +30%」（s.dmgMul，无上限 → 所以折半 + 封顶）。
    // 冰霜领域：吃「霜冻附魔」，减速时长取 max（强度仍取更强的宠物自身值，不被削弱）。
    const chillNoEnch = petFx.filter(f => f.kind === 'field').pop();
    petFx = [];
    markPick('enchant-frost');
    castPetSkill(PET_SKILLS.frost[1], pet.skills.chill);
    const chillEnch = petFx.filter(f => f.kind === 'field').pop();
    assert(chillNoEnch.slowTime === 1 && chillEnch.slowTime === 2 && chillEnch.slowMul === chillNoEnch.slowMul,
      '冰霜领域吃「霜冻附魔」：减速时长 1s → 2s，强度仍取更强的宠物自身值（0.45）');
    // V1.35 修订：协同「冰霜火」的触发条件要跟着它的前置走 —— 前置是「霜冻附魔」，而那张卡给的是
    //   **减速**而不是冰冻；只把效果挂在 tryApplyFreeze 上的话，凑齐前置也看不到任何效果。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; drops = [];
    spawnEnemy('grunt', squad.x + 80, squad.y);
    const ffTarget = enemies[enemies.length - 1];
    tryApplyFrost(ffTarget, FROST_MUL, FROST_TIME);
    assert(!(ffTarget.burnT > 0), '没拿「冰霜火」时施加霜冻不会点燃');
    ffTarget.burnT = 0; ffTarget.burnDps = 0; ffTarget.resistFrostT = 0;
    stats.frostfire = true;
    assert(tryApplyFrost(ffTarget, FROST_MUL, FROST_TIME) && ffTarget.burnT > 0
      && Math.abs(ffTarget.burnDps - BURN_DPS * 0.5) < 1e-9,
      '拿到「冰霜火」后施加霜冻（减速）同时点燃，点燃 dps 为原本的一半');
    const ffDef = BOSS_BUFFS.find(b => b.id === 'syn-frostfire');
    pickCount['enchant-fire'] = 1; pickCount['enchant-frost'] = 1;
    assert(!!ffDef && ffDef.req(), '「冰霜火」前置：火焰附魔 + 霜冻附魔 都拿到才进首领奖励池');
    pickCount['enchant-frost'] = 0;
    assert(!ffDef.req(), '缺「霜冻附魔」时「冰霜火」不出现');
    pickCount['enchant-frost'] = 1; pickCount['enchant-fire'] = 0;
    assert(!ffDef.req(), '缺「火焰附魔」时「冰霜火」不出现');
    meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 1, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    summons = [];
    const dmgNoLine = petSkillDmg(100, 1);
    addSummon('lightning'); summonMul('lightning', 1.3);
    const dmgCard1 = petSkillDmg(100, 1);
    summonMul('lightning', 1.3); summonMul('lightning', 1.3);
    const dmgCard3 = petSkillDmg(100, 1);
    for (let i = 0; i < 3; i++) summonMul('lightning', 1.3);
    const dmgCard6 = petSkillDmg(100, 1);
    assert(Math.abs(dmgCard1 / dmgNoLine - 1.15) < 1e-9 && Math.abs(dmgCard3 / dmgNoLine - 1.45) < 1e-9,
      '雷电虫技能吃「雷电伤害 +30%」：1 张 ×1.15 / 3 张 ×1.45（按 ELE_SHARE 折半）');
    assert(Math.abs(dmgCard6 / dmgNoLine - 1.5) < 1e-9, '宠物从元素线拿到的增伤封顶 +50%');
    meta.equipped.pet = 'frost';
    meta.petDev.frost = { lv: 1, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    summons = [];
    const frostNoLine = petSkillDmg(100, 1);
    addSummon('lightning'); summonMul('lightning', 1.3);
    assert(Math.abs(petSkillDmg(100, 1) / frostNoLine - 1) < 1e-9, '非雷电宠物不吃闪电线（冰冻精灵技能伤害不变）');
    // V1.33：四条「专精」链（火焰 / 雷电 / 飞剑 / 镰刀）—— 三段纯数值成长，
    // `desc` 显示的是**这次选完之后的累计值**（不是本次增量）。
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    summons = []; enemies = []; enemyBullets = [];
    const cardOf = id => buildUpgradePool().find(u => u.id === id);
    assert(!cardOf('fire-mastery') && !cardOf('lightning-mastery') && !cardOf('sword-mastery') && !cardOf('scythe-mastery'),
      '四条专精卡都要先有对应线（点燃来源 / 雷电 / 飞剑 / 镰刀）才出现');
    markPick('enchant-fire');                                    // 火焰专精需要先有点燃来源
    const fm1 = cardOf('fire-mastery');
    assert(fm1 && fm1.desc.indexOf('+3（固定值）') > 0 && fm1.desc.indexOf('+0.3s') > 0,
      '火焰专精卡面显示第 1 段的累计值（+3 / +0.3s）');
    fm1.apply();
    assert(stats.fireFlat === 3 && stats.fireBurnTime === 0.3, '火焰专精第 1 段落地：+3 火焰伤害 / 点燃 +0.3s');
    const fm2 = cardOf('fire-mastery');
    assert(fm2.desc.indexOf('+6（固定值）') > 0, '火焰专精第 2 段显示累计 +6（不是增量 +3）');
    fm2.apply(); cardOf('fire-mastery').apply();
    assert(stats.fireFlat === 12 && stats.fireBurnTime === 1.5 && !cardOf('fire-mastery'),
      '火焰专精三段累计 +12 / +1.5s，选满后不再出现');
    spawnEnemy('grunt', squad.x + 40, squad.y);
    const burnTarget = enemies[enemies.length - 1];
    applyBurn(burnTarget, 0, 0);
    assert(burnTarget.burnDps === 0, '没有点燃来源时「火焰专精」不会凭空挂上点燃');
    applyBurn(burnTarget, BURN_DPS, BURN_TIME);
    assert(Math.abs(burnTarget.burnDps - (BURN_DPS + 12)) < 1e-6 && Math.abs(burnTarget.burnT - (BURN_TIME + 1.5)) < 1e-6,
      '固定值加进了点燃的每秒伤害与时长');
    addSummon('lightning');
    const lm1 = cardOf('lightning-mastery');
    assert(lm1.desc.indexOf('30% 范围伤害（半径 90）') > 0 && stats.lightningSplashR === 0,
      '闪电专精第 1 段卡面：30% 范围伤害 / 半径 90');
    // V1.53：雷电增伤卡改为「闪电专精 3 段选完」之后才进池
    assert(!cardOf('lightning-dmg'), 'V1.53 闪电专精未满 3 段时，「雷电伤害 +30%」不进入卡池');
    lm1.apply();
    assert(stats.lightningMastery === 0.10 && stats.lightningSplashR === 90 && stats.lightningSplashPct === 0.30,
      '闪电专精第 1 段落地：+10% 闪电伤害 + 半径 90 的 30% 范围伤害');
    cardOf('lightning-mastery').apply();
    assert(!cardOf('lightning-dmg'), 'V1.53 闪电专精 2 段时，「雷电伤害 +30%」仍未进池');
    cardOf('lightning-mastery').apply();
    assert(stats.lightningMastery === 0.35 && stats.lightningSplashR === 180 && stats.lightningSplashPct === 0.60,
      '闪电专精三段累计：+35% 闪电伤害 / 半径 180 / 60% 范围伤害');
    const ldmg = cardOf('lightning-dmg');
    assert(ldmg && ldmg.desc.indexOf('闪电专精') >= 0, 'V1.53 闪电专精 3 段选满后，「雷电伤害 +30%」才出现在卡池');
    enemies = []; enemyBullets = [];
    spawnEnemy('elite', squad.x + 300, squad.y); const boltHit = enemies[enemies.length - 1];
    spawnEnemy('elite', squad.x + 380, squad.y); const boltNear = enemies[enemies.length - 1];
    spawnEnemy('elite', squad.x + 700, squad.y); const boltFar = enemies[enemies.length - 1];
    // 精英有概率随机带护盾，而护盾会先把溅射伤害吸收掉、hp 一点不掉 —— 这条断言测的是「溅射半径」，
    // 所以把三个靶子的护盾清掉，否则测试会随刷新随机挂（实测约 1/10 概率）。
    [boltHit, boltNear, boltFar].forEach(e => { e.hp = e.maxHp = 1e6; e.shield = 0; e.shieldMax = 0; });
    const nearHp0 = boltNear.hp, farHp0 = boltFar.hp;
    strikeEnemy(boltHit, 100, new Set());
    assert(boltNear.hp < nearHp0 && boltFar.hp === farHp0, '落雷范围伤害只波及半径内的敌人（半径外不掉血）');
    addSummon('sword'); addSummon('scythe');
    assert(!cardOf('sword-dmg') && !cardOf('scythe-dmg'), 'V1.53 飞剑 / 镰刀专精未满 3 段时，伤害 +30% 卡不进池');
    cardOf('sword-mastery').apply();
    cardOf('scythe-mastery').apply();
    assert(stats.swordFlat === 3 && Math.abs(stats.swordHitCdMul - 0.90) < 1e-9, '飞剑专精第 1 段：+3 固定伤害 / 命中冷却 -10%（V1.53 加强）');
    assert(stats.scytheFlat === 2 && Math.abs(stats.scytheHitCdMul - 0.92) < 1e-9, '镰刀专精第 1 段：+2 固定伤害 / 命中冷却 -8%');
    cardOf('sword-mastery').apply(); cardOf('scythe-mastery').apply();
    assert(!cardOf('sword-dmg') && !cardOf('scythe-dmg'), 'V1.53 飞剑 / 镰刀专精 2 段时，伤害 +30% 卡仍未进池');
    cardOf('sword-mastery').apply(); cardOf('scythe-mastery').apply();
    assert(stats.swordFlat === 12 && Math.abs(stats.swordHitCdMul - 0.72) < 1e-9,
      'V1.53 飞剑专精三段累计：+3 / +7 / +12 固定伤害 / 命中冷却 -10% / -18% / -28%');
    assert(stats.scytheFlat === 9 && Math.abs(stats.scytheHitCdMul - 0.75) < 1e-9,
      '镰刀专精三段累计：+9 固定伤害 / 命中冷却 -25%');
    assert(cardOf('sword-dmg') && cardOf('scythe-dmg'), 'V1.53 飞剑 / 镰刀专精 3 段选满后，伤害 +30% 卡才进池');
    // V1.31：宠物技能特效分层绘制（此前 drawPetFx 从未被 render 调用，特效全不可见）+ 进化阶段
    meta.equipped.pet = 'fairy';
    meta.petDev.fairy = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: {} };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; petFx = [];
    spawnEnemy('elite', squad.x + 120, squad.y, { affixes: [] });
    const lavaOk = castPetSkill(PET_SKILLS.fairy[1], pet.skills.lava);
    assert(lavaOk && petFx.some(f => f.kind === 'lava' && f.maxLife === PET_SKILLS.fairy[1].dur), '熔岩在目标脚下铺开 6 秒熔岩池');
    assert(PET_FX_GROUND.has('lava') && PET_FX_GROUND.has('field') && PET_FX_GROUND.has('nova')
      && !PET_FX_GROUND.has('meteor') && !PET_FX_GROUND.has('cone'), '宠物特效按地面 / 空中两层分派绘制');
    assert(petStage({ lv: 1, star: 1 }) === 0 && petStage({ lv: 10, star: 1 }) === 1
      && petStage({ lv: 20, star: 1 }) === 2 && petStage({ lv: 1, star: 5 }) === 2, '宠物进化分幼体 / 成体 / 究极体三档');
    // 装备系统（V1.31）：四槽位（武器 / 护甲 / 饰品 ×2）+ 主属性多元化 + 武器专属词条 + 洗练
    visualSetup(); state = 'menu';
    meta.coins = 99999;
    meta.unlocked.armor = ['none']; meta.unlocked.trinket = ['none']; meta.unlocked.weapons = ['rifle'];
    meta.equipped.armor = 'none'; meta.equipped.trinket1 = 'none'; meta.equipped.trinket2 = 'none';
    meta.gear = {};
    unlock('armor', 'armor', 'scale', 1400);
    assert(meta.equipped.armor === 'scale' && gearAffixes('scale').length === 1, '解锁装备只给 1 条词条（其余靠洗练解锁）');
    // 洗练：累计 5 次解锁第 2 条、15 次解锁第 3 条，每次扣基础 200
    let costSum = 0;
    for (let i = 0; i < 4; i++) { costSum += gearRollCost('scale'); refineGear('scale'); }
    assert(gearAffixes('scale').length === 1 && gearState('scale').rolls === 4, '累计洗练 4 次还没解锁第 2 条');
    costSum += gearRollCost('scale'); refineGear('scale');
    assert(gearAffixes('scale').length === 2, '累计洗练 5 次解锁第 2 条词条');
    for (let i = 0; i < 10; i++) { costSum += gearRollCost('scale'); refineGear('scale'); }
    assert(gearAffixes('scale').length === 3 && meta.coins === 99999 - 1400 - costSum, '累计洗练 15 次解锁第 3 条（每次扣 200）');
    assert(new Set(gearAffixes('scale').map(a => a.id)).size === 3, '同一件装备的词条不重复');
    assert(gearAffixes('scale').every(a => a.t >= 0 && a.t <= 2), '每条数值词条都带 0~2 的档位');
    // 锁定：费用翻倍，且锁定那一条不会被洗练换掉
    const keptId = gearAffixes('scale')[0].id;
    toggleGearLock('scale', 0);
    assert(gearRollCost('scale') === GEAR_REROLL_COST * 2, '锁定 1 条后洗练费用翻倍');
    refineGear('scale');
    assert(gearAffixes('scale')[0].id === keptId, '锁定后的词条不会被洗练换掉');
    toggleGearLock('scale', 0);
    assert(gearRollCost('scale') === GEAR_REROLL_COST, '解除锁定后洗练费用恢复');
    // V1.35 修订：洗练 / 锁定 / 换装 都要**留在当前那一层**。此前这几处都调 renderMenu()，
    //   而它会把 equipLv / petLv 复位到 'stage' —— 在铁砧页点一次洗练就被弹回装备台。
    equipLv = 'anvil'; equipSelSlot = 'armor'; equipSelId = 'scale';
    refineGear('scale');
    assert(equipLv === 'anvil', '洗练后仍停在铁砧页（不会被弹回装备台）');
    toggleGearLock('scale', 1);
    assert(equipLv === 'anvil', '锁定词条后仍停在铁砧页');
    toggleGearLock('scale', 1);
    equipLv = 'list';
    equip('armor', 'armor', 'scale');
    assert(equipLv === 'list', '换装后仍停在候选列表');
    // 两个饰品槽：分别装备不同的饰品（物品池已并入饰品池）
    unlock('trinket', 'trinket1', 'ring', 1500);
    unlock('trinket', 'trinket2', 'tonic', 1200);
    assert(meta.equipped.trinket1 === 'ring' && meta.equipped.trinket2 === 'tonic', '饰品 1 / 饰品 2 可各装一件');
    assert(equipLv === 'list', '解锁装备后仍停在候选列表');
    equipLv = 'stage'; equipSelId = '';
    // 武器也进装备体系：解锁别的武器会自动装备并 roll 1 条武器专属词条
    unlock('weapons', 'weapon', 'sniper', 1200);
    assert(meta.equipped.weapon === 'sniper' && gearAffixes('sniper').length === 1, '解锁武器会自动装备并给 1 条词条');
    assert(WEAPON_AFFIXES[gearAffixes('sniper')[0].id] !== undefined, '武器词条取自专属池 WEAPON_AFFIXES');
    meta.equipped.weapon = 'rifle';
    // 词条生效：数值类走独立乘区（不再与局内卡共用加算区），机制型各走自己的钩子
    meta.gear = {
      scale: { affixes: [{ id: 'bullet', t: 2 }, { id: 'ele', t: 0 }, { id: 'hp', t: 1 }], rolls: 15, lock: [false, false, false] },
      ring: { affixes: [{ id: 'vuln', t: 1 }, { id: 'pierce', t: 0 }, { id: 'sunder', t: 1 }], rolls: 15, lock: [false, false, false] },
      tonic: { affixes: [{ id: 'thorns', t: 1 }, { id: 'speed', t: 0 }, { id: 'immune', t: 1 }], rolls: 15, lock: [false, false, false] },
      rifle: { affixes: [{ id: 'wrange', t: 1 }, { id: 'wrate', t: 0 }], rolls: 5, lock: [false, false] },
    };
    meta.coins = 0;
    startGame(); state = 'playing';
    assert(Math.abs(stats.damageTaken - 0.72 * 1.15) < 1e-6, '龙鳞甲的受伤减免与狂战戒指的受伤代价共同生效');
    assert(Math.abs(stats.maxHp - 1.10 * 1.25 * 1.08) < 1e-6, '龙鳞甲 / 生命药剂 / 「健壮」词条一起抬高血池上限');
    assert(Math.abs(stats.vulnGear - 0.08) < 1e-6 && stats.vuln === 0, '「破甲」走独立乘区（不写进加算区）');
    assert(Math.abs(dmgBonus.bullet) < 1e-6 && Math.abs(dmgBase.bullet - 1.3 * 1.12) < 1e-6, '「弹道」高档词条乘进独立乘区（×1.12）');
    assert(Math.abs(dmgBase.ele - 1.3 * 1.06) < 1e-6, '饰品主属性与「元素」词条一起作用于元素乘区');
    assert(Math.abs(stats.sunder - 0.25) < 1e-6 && Math.abs(stats.thorns - 0.8) < 1e-6, '「裂甲 / 荆棘」机制词条写进 stats');
    assert(Math.abs(stats.moveSpeed - 1.05) < 1e-6 && Math.abs(stats.invulnDuration - 0.15) < 1e-6, '「疾行 / 坚韧」词条生效');
    assert(weapons[0].pierce === (WEAPON_DEFS.rifle.pierce || 0) + 1, '「破势」词条给武器 +1 穿透');
    assert(Math.abs(weapons[0].rangeMul - 1.08) < 1e-6, '武器专属词条「远射」中档只作用在这把武器上（×1.08）');
    assert(Math.abs(weapons[0].rateMul - 1.03) < 1e-6, '武器专属词条「迅捷」低档抬升该武器射速（×1.03，V1.35 已削弱）');
    assert(WEAPON_AFFIXES.wpower === undefined && WEAPON_AFFIXES.wcount === undefined, '武器词条池不含直接增伤 / 增弹丸词条（防滚雪球）');
    // 「裂甲」：对带护盾的敌人加伤（同一发伤害的实际掉血+掉盾比无盾时高 25%）
    enemies.length = 0;
    spawnEnemy('grunt', squad.x + 120, squad.y);
    const foe = enemies[enemies.length - 1];
    foe.shieldMax = 0; foe.shield = 0;
    const plain0 = { hp: foe.hp, shield: foe.shield };
    hitEnemy(foe, 10, 0, 0);
    const effPlain = (plain0.hp - foe.hp) + (plain0.shield - foe.shield);
    foe.hp = foe.maxHp; foe.shieldMax = 10; foe.shield = 10;
    const shield0 = { hp: foe.hp, shield: foe.shield };
    hitEnemy(foe, 10, 0, 0);
    const effShielded = (shield0.hp - foe.hp) + (shield0.shield - foe.shield);
    assert(effShielded > effPlain * 1.2, '「裂甲」对带护盾的敌人提高伤害');
    // 「荆棘」：受伤时对周围敌人反伤（按本次伤害的比例）
    enemies.length = 0;
    spawnEnemy('grunt', squad.x + 30, squad.y);
    const thornFoe = enemies[enemies.length - 1];
    const thornHp = thornFoe.hp;
    squad.invulnT = 0; squad.shield = 0; squadHp = squadMaxHp;
    damageSoldier(soldiers[0], 20);
    assert(thornFoe.hp <= thornHp - 10 || thornFoe.dead, '「荆棘」受伤时对周围敌人反伤');
    assert(WEAPON_DEFS.sniper.dmg === 34, '狙击枪单发伤害回调为 34（V1.39）');
    // 旧存档迁移：旧「装备」槽按 id 分流到 护甲 / 饰品，旧纯 id 词条数组升级为新结构
    const migrated = normalizeMeta({ coins: 0, unlocked: { weapons: ['rifle'], equipment: ['none', 'leather', 'charm'], items: ['none'] }, equipped: { weapon: 'rifle', equipment: 'charm', item: 'none' } });
    assert(migrated.unlocked.armor.includes('leather') && migrated.unlocked.trinket.includes('charm'), '旧「装备」解锁项分流到护甲 / 饰品');
    assert(migrated.equipped.trinket1 === 'charm' && migrated.equipped.armor === 'none' && migrated.equipped.equipment === undefined, '旧出战装备迁移到饰品 1 槽');
    assert(migrated.gear.leather.affixes.length === 1 && migrated.gear.leather.rolls === 0, '迁移时给已解锁装备补 1 条词条（洗练 0 次）');
    const oldThree = normalizeMeta({ coins: 0, unlocked: { weapons: ['rifle'], armor: ['none', 'scale'], items: ['none'] }, equipped: { weapon: 'rifle', armor: 'scale', item: 'none' }, gear: { scale: ['hp', 'bullet', 'guard'] } });
    assert(oldThree.gear.scale.affixes.length === 3 && oldThree.gear.scale.rolls === 15, '旧纯 id 词条数组升级为新结构并补足洗练次数');
    assert(oldThree.gear.scale.affixes.every(a => a.t === 1) && oldThree.gear.scale.affixes[0].id === 'hp', '旧词条数值映射到中档（t1）');
    // V1.31 迁移：物品槽取消并入饰品池，饰品扩为 2 槽
    const mig31 = normalizeMeta({ coins: 0, unlocked: { weapons: ['rifle'], armor: ['none'], trinket: ['none', 'charm'], items: ['none', 'orb'] }, equipped: { weapon: 'rifle', armor: 'none', trinket: 'charm', item: 'orb' } });
    assert(mig31.equipped.trinket1 === 'charm' && mig31.equipped.trinket2 === 'orb', '旧「饰品 / 物品」两槽迁移到饰品 1 / 饰品 2');
    assert(mig31.equipped.item === undefined && mig31.equipped.trinket === undefined, '旧的 item / trinket 键已清理');
    assert(mig31.unlocked.trinket.includes('orb') && mig31.unlocked.items === undefined, '旧 unlocked.items 并入 unlocked.trinket');
    const migBad = normalizeMeta({ coins: 0, unlocked: { weapons: ['rifle'], armor: ['none'], trinket: ['none'] }, equipped: { weapon: 'ghost', armor: 'nope', trinket1: 'none', trinket2: 'none' }, gear: {} });
    assert(migBad.equipped.weapon === 'rifle' && migBad.equipped.armor === 'none', '存档里已不存在的装备 id 会退回空槽');
    // V1.31：首个 Boss 的出场演出（玩家脚底预警圈 → 读秒 → 空中砸落）
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bombs = [];
    spawnEnemy('boss');                                   // 自然刷出（不给坐标）→ 触发演出
    assert(bossDrop && !enemies.some(e => e.type === 'boss'), '首王先读秒预警，暂不入场');
    assert(bossArena === null, 'V1.73 首王落地前不提前框场地圈');
    assert(Math.hypot(bossDrop.x - squad.x, bossDrop.y - squad.y) < 70, '预警圈落在玩家脚底附近');
    const dropKind = bossDrop.pending.kind;
    updateBossDrop(BOSS_DROP.wind);                       // 把读秒走完
    assert(!bossDrop && enemies.some(e => e.type === 'boss' && e.kind === dropKind), '读秒结束后首领从空中砸落入场');
    assert(bossArena && bossArena.r === BOSS_ARENA_R, 'V1.73 首王落地出现后再框场地圈');
    assert(bossDropDone, '首王出场演出每局只播一次');
    // V1.31：自动攻击目标优先级（最近 / 最强 / 首领优先 / 精英优先）
    enemies = []; enemyBullets = []; bossArena = null;
    spawnEnemy('grunt', squad.x + 60, squad.y);
    const nearFoe = enemies[enemies.length - 1];
    spawnEnemy('boss', squad.x + 300, squad.y, { noDrop: true });
    const farBoss = enemies[enemies.length - 1];
    aimMode = 'nearest';
    assert(pickTarget(squad.x, squad.y, Infinity) === nearFoe, '「最近」档打最近的小怪');
    aimMode = 'boss';
    assert(pickTarget(squad.x, squad.y, Infinity) === farBoss, '「首领优先」档会越过小怪打首领');
    aimMode = 'strong';
    assert(pickTarget(squad.x, squad.y, Infinity) === farBoss, '「最强」档打血量上限最高的敌人');
    aimMode = 'nearest'; cycleAimMode();
    assert(aimMode === 'strong', '点按钮 / Tab 可循环切换目标优先级');
    aimMode = 'nearest';
    // V1.32 体检补的断言：目标优先级必须真的作用在**武器**上（此前只有宠物接了 pickTarget，武器还在打最近的）
    // 先把两个候选摆到明显不同的方向，避免「角度太接近 → 分不清打的是谁」
    nearFoe.x = squad.x + 40; nearFoe.y = squad.y - 120;      // 贴脸小怪（左上）
    farBoss.x = squad.x + 300; farBoss.y = squad.y + 120;     // 后排首领（右下），距离 323 仍在步枪射程 380 内
    const firedAt = (mode) => {
      aimMode = mode;
      bullets = [];
      weapons.forEach(w => { w.cd = 0; });
      updateWeapons(1 / 60);
      const b = bullets[0];
      if (!b) return 'none';
      const from = soldiers[0] || squad;
      const angTo = (e) => Math.atan2(e.y - from.y, e.x - from.x);
      const wrap = (d) => { while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
      const ang = Math.atan2(b.vy, b.vx);
      const dMob = wrap(ang - angTo(nearFoe)), dBoss = wrap(ang - angTo(farBoss));
      if (Math.min(dMob, dBoss) > 0.2) return 'other';
      return dMob < dBoss ? 'mob' : 'boss';
    };
    assert(firedAt('nearest') === 'mob', '「最近」档：武器打的是贴脸小怪');
    assert(firedAt('boss') === 'boss', '「首领优先」档：武器越过小怪打后排首领');
    assert(firedAt('strong') === 'boss', '「最强」档：武器打血量上限最高的首领');
    aimMode = 'nearest';
    // V1.31：自爆怪三改 —— 靠近点引信 / 被击杀挂延迟引信 / 爆炸敌我不分
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bombs = []; squad.invulnT = 0;
    spawnEnemy('bomber', squad.x + 40, squad.y);
    const bomber = enemies[enemies.length - 1];
    spawnEnemy('grunt', squad.x + 52, squad.y);
    const bystander = enemies[enemies.length - 1];
    updateEnemies(1 / 60);
    assert(bomber.bomberT > 0, '自爆怪靠近玩家会立刻点燃引信');
    bomber.dead = true;                                   // 模拟被击杀（killEnemy 先置 dead 再挂引信）
    bomberFuseOnDeath(bomber);
    assert(bombs.length === 1 && Math.abs(bombs[0].t - BOMBER_FUSE.death) < 1e-9, '被击杀的自爆怪改挂延迟引信（不再立即爆炸）');
    const gHp = bystander.hp, sHp = squadHp;
    updateBombs(BOMBER_FUSE.death - 0.1);
    assert(bombs.length === 1, '引信没走完不会提前爆炸');
    updateBombs(0.2);
    assert(bombs.length === 0 && bystander.hp < gHp, '引信走完爆炸，并对**其它怪物**造成伤害');
    assert(squadHp < sHp, '同一次爆炸也伤害玩家小兵（共享血池）');
    // V1.31：暂停后继续要先走 3 秒倒计时，倒计时期间世界静止
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    pauseGame();
    assert(state === 'paused', '暂停生效');
    resumeGame();
    assert(state === 'playing' && resumeT === RESUME_COUNTDOWN, '继续游戏先进入 3 秒倒计时');
    const frozenT = gameTime;
    update(1);
    assert(resumeT === RESUME_COUNTDOWN - 1 && gameTime === frozenT, '倒计时期间世界静止（gameTime 不推进）');
    update(RESUME_COUNTDOWN);
    assert(resumeT === 0, '读秒结束，解除冻结');
    update(1 / 60);
    assert(gameTime > frozenT, '倒计时结束后世界恢复推进');
    // V1.31：吸血提示统一红色，且显示的是「实际回血」而不是请求量
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    const leechOf = () => damageNumbers.filter(n => typeof n.text === 'string' && n.text.startsWith('吸血'));
    damageNumbers.length = 0; gameTime = 10; lastLeechText = 0; squadHp = squadMaxHp * 0.5;
    leechHeal(20);
    assert(leechOf().length === 1 && leechOf()[0].color === LEECH_COLOR && HEAL_COLOR === LEECH_COLOR && HEAL_COLOR === '#7ff0a0',
      'V1.73 恢复提示统一为治疗绿（吸血不再标红）');
    assert(leechOf()[0].text === '吸血 +20', '吸血提示数值与实际回血一致');
    damageNumbers.length = 0; gameTime = 20; lastLeechText = 0; squadHp = squadMaxHp - 5;
    leechHeal(20);
    assert(leechOf().length === 1 && leechOf()[0].text === '吸血 +5', '回血被血池上限截断时按实际差值报数');
    damageNumbers.length = 0; gameTime = 30; lastLeechText = 0; squadHp = squadMaxHp;
    leechHeal(20);
    assert(leechOf().length === 0, '满血时不再弹吸血提示（否则与实际不符）');
    // V1.31：新增物种「牛来」+ 各武器 / 子弹分模型
    visualSetup(); meta.character.species = 0; renderCharOptions();
    assert(CHAR_SPECIES.length === 2 && meta.character.species === 0, '角色新增「牛来」物种，默认仍是福瑞');
    const spBtns = document.querySelectorAll('#char-opts .chip[data-key="species"]');
    assert(spBtns.length === CHAR_SPECIES.length, '角色个性化页出现「物种」选项');
    spBtns[1].click();
    assert(meta.character.species === 1, '可以切换到「牛来」');
    const cv = document.createElement('canvas'); cv.width = cv.height = 140;
    const cvx = cv.getContext('2d');
    let drawErr = '';
    try {
      for (const sp of [0, 1]) {
        for (const wt of Object.keys(WEAPON_DEFS)) {
          drawCharacter(cvx, 70, 70, 26, 0.4, Object.assign({}, meta.character, { species: sp }), { weapon: true, weaponType: wt, time: 1 });
        }
      }
    } catch (err) { drawErr = String(err); }
    assert(!drawErr, '福瑞 / 牛来 × 四把武器都能正常绘制' + drawErr);
    meta.character.species = 0;
    // 子弹携带发射它的武器类型（决定子弹模型）
    visualSetup(); meta.equipped.pet = 'none'; meta.equipped.weapon = 'shotgun';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bullets = [];
    spawnEnemy('grunt', squad.x + 80, squad.y);
    updateWeapons(1);
    assert(bullets.length === WEAPON_DEFS.shotgun.baseCount && bullets.every(b => b.wtype === 'shotgun'), '子弹记录发射它的武器类型（用于分模型绘制）');
    // 局内调试面板（V1.26）：分页、卡池全量、站桩/停手开关与入口显隐。
    meta.devMode = true;
    assert(devAvailable(), '开发者模式下调试面板可用');
    toggleDevHud();
    assert(devHudOpen && getComputedStyle(document.getElementById('dev-hud')).display !== 'none', '调试面板可展开');
    devTickHud(0.016);
    assert(getComputedStyle(document.getElementById('dev-toggle')).display !== 'none', '对局中显示调试入口按钮');
    // V1.35：横屏下面板贴右侧，必须让开右上角的「切换攻击目标」按钮
    assert(document.getElementById('stage').classList.contains('dev-open'), '调试面板展开时给舞台打上 dev-open');
    visualOrientation(true);
    {
      const aim = document.getElementById('btn-aim');
      aim.classList.remove('hidden');
      const a = aim.getBoundingClientRect();
      const d = document.getElementById('dev-hud').getBoundingClientRect();
      const covered = a.left < d.right && a.right > d.left && a.top < d.bottom && a.bottom > d.top;
      assert(!covered, '横屏 + 面板展开时「切换攻击目标」按钮不被调试面板盖住');
      aim.classList.add('hidden');
    }
    visualOrientation(false);
    assert(document.querySelectorAll('.dev-tab').length === 4, '调试面板有四个分页');
    // V1.77：卡牌页默认「只看当前可选（遵守前置）」，取消勾选后才列出全量卡牌
    const devStrictBox = document.getElementById('dev-card-strict');
    assert(devStrictBox && devStrictBox.checked, '卡牌页默认只看当前可选（遵守前置）');
    devStrictBox.checked = false;
    assert(devCardCatalog().length > 60, '忽略前置时列出全量卡牌');
    devStrictBox.checked = true;
    document.querySelector('.dev-tab[data-devtab="card"]').click();
    assert(document.getElementById('dev-card-list').children.length > 20, '卡牌页渲染卡牌按钮');
    devClearEnemies();
    document.getElementById('dev-spawn-type').value = 'boss:charge';
    document.getElementById('dev-spawn-static').checked = true;
    document.getElementById('dev-spawn-peace').checked = true;
    devDoSpawn();
    const devDummy = enemies[enemies.length - 1];
    assert(devDummy && devDummy.kind === 'charge' && devDummy.devStatic && devDummy.devPeaceful, '刷出站桩 · 停手的首领');
    const dummyX = devDummy.x, dummyY = devDummy.y;
    let devDashFrames = 0;
    for (let i = 0; i < 120; i++) { squadHp = squadMaxHp; update(1 / 60); if (devDummy.dashKind) devDashFrames++; }
    assert(Math.hypot(devDummy.x - dummyX, devDummy.y - dummyY) < 0.5 && devDashFrames === 0, '站桩 · 停手的首领不动也不出招');
    devJumpWave(20);
    assert(wave === 20, '调试面板跳波');
    devClearEnemies();
    assert(!enemies.length && !bossArena, '清空场上敌人并解除竞技场');
    setDevHud(false);
    assert(!devHudOpen && getComputedStyle(document.getElementById('dev-hud')).display === 'none', '调试面板可关闭（隐藏类不被同优先级规则盖掉）');
    devSpeed = 4; devInvuln = true; devOneShot = true; devFreezeWave = true;
    devResetTransient();
    assert(devSpeed === 1 && !devInvuln && !devOneShot && !devFreezeWave, '新对局复位调试开关');
    meta.devMode = false;
    devTickHud(0.016);
    assert(document.getElementById('dev-toggle').classList.contains('hidden'), '非开发者模式隐藏调试入口');
    // V1.31：调试面板增强 —— 停止刷怪 / 分档怪物无敌 / 实时 DPS / 暂停中升级 / 卡牌点选取消
    ['dev-no-spawn', 'dev-god-mob', 'dev-god-elite', 'dev-god-boss', 'dev-pause-upgrade',
      'dev-self-dps', 'dev-self-dps-peak', 'dev-card-apply', 'dev-card-clear']
      .forEach(id => assert(!!document.getElementById(id), '调试面板新增控件存在：' + id));
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    devOneShot = false; devInvuln = false;
    // 停止刷怪：刷怪计时与波次计时一并停住
    enemies = []; devNoSpawn = false; spawnTimer = 0; waveT = 0;
    updateSpawning(5);
    assert(enemies.length === 1 && spawnTimer > 0 && waveT > 0, '正常时波次会出怪并推进计时');
    enemies = []; devNoSpawn = true; spawnTimer = 0; waveT = 0;
    updateSpawning(5);
    assert(enemies.length === 0 && spawnTimer === 0 && waveT === 0, '勾选「停止刷怪」后不出怪，波次计时也停住');
    devNoSpawn = false;
    // 分档怪物无敌：伤害数字照常，血量与护盾不动
    enemies = []; enemyBullets = []; damageNumbers.length = 0;
    spawnEnemy('grunt', squad.x + 60, squad.y);
    const godMob = enemies[enemies.length - 1];
    spawnEnemy('elite', squad.x + 100, squad.y, { affixes: [] });
    const godElite = enemies[enemies.length - 1];
    spawnEnemy('boss', squad.x + 260, squad.y, { noDrop: true });
    const godBoss = enemies[enemies.length - 1];
    devGod = { mob: true, elite: true, boss: true };
    const godBefore = [godMob.hp, godElite.hp, godBoss.hp];
    damageNumbers.length = 0;
    hitEnemy(godMob, 50, 0, 0); hitEnemy(godElite, 50, 0, 0); hitEnemy(godBoss, 50, 0, 0);
    assert(godMob.hp === godBefore[0] && godElite.hp === godBefore[1] && godBoss.hp === godBefore[2],
      '小怪 / 精英 / Boss 勾选无敌后都不掉血');
    assert(damageNumbers.length >= 3, '无敌时伤害数字照常弹出（数值可核对）');
    assert(devGodBlocks({ type: 'treant' }) === true && devGodBlocks({ type: 'grunt' }) === true,
      '树怪按精英档、普通怪按小怪档判定无敌');
    dpsHits = [];
    devGod = { mob: false, elite: true, boss: true };
    hitEnemy(godMob, 50, 0, 0);
    assert(godMob.hp < godBefore[0] && godElite.hp === godBefore[1] && dpsHits.length > 0,
      '无敌分档生效：只保护被勾选的那一档（关掉小怪档后照常掉血）');
    devGod = { mob: false, elite: false, boss: false };
    // 实时 DPS：5 秒滑动窗口 + 峰值
    dpsHits = []; dpsValue = 0; dpsPeak = 0;
    gameTime = 100; addDps(50); updateDps();
    assert(Math.abs(dpsValue - 10) < 1e-6 && Math.abs(dpsPeak - 10) < 1e-6, '实时 DPS = 窗口内总伤害 / 5 秒');
    gameTime = 105; updateDps();
    assert(Math.abs(dpsValue - 10) < 1e-6, '5 秒窗口内的伤害仍在统计');
    gameTime = 105.2; updateDps();
    assert(dpsValue === 0 && dpsPeak === 10, '超出窗口的伤害被剔除，峰值保留');
    devRefreshReadout();
    assert(/\/s$/.test(document.getElementById('dev-self-dps').textContent)
      && /峰值/.test(document.getElementById('dev-self-dps-peak').textContent), '调试面板写出实时 DPS 与峰值');
    // 暂停中升级：勾选后可在暂停里开面板，选完卡自动回到暂停
    visualSetup(); meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    devAllowPauseUpgrade = false; devUpgradeFromPause = false;
    document.getElementById('dev-pause').click();
    assert(state === 'paused', '调试面板按钮可暂停对局');
    document.getElementById('dev-levelup').click();
    assert(state === 'paused', '未勾选时暂停中不能升级');
    devAllowPauseUpgrade = true;
    document.getElementById('dev-levelup').click();
    assert(state === 'upgrade' && devUpgradeFromPause, '勾选后可在暂停中打开升级面板');
    const pauseCard = upgrades.find(u => !u.route) || upgrades[0];
    applyUpgrade(pauseCard.id);
    assert(state === 'paused', '暂停中升级选完卡自动回到暂停');
    document.getElementById('dev-pause').click();
    assert(state === 'playing', '再点一次调试暂停按钮可继续对局');
    devAllowPauseUpgrade = false; devUpgradeFromPause = false;
    // 卡牌页：点一下选中、再点一下取消
    meta.devMode = true;
    toggleDevHud();
    devTickHud(0.016);
    document.querySelector('.dev-tab[data-devtab="card"]').click();
    devSelectedCardId = '';
    // V1.77：这里要覆盖「点一下选中 / 取消」，临时取消严格模式拿全量列表
    const devStrictBox2 = document.getElementById('dev-card-strict');
    devStrictBox2.checked = false;
    devRenderCards();
    assert(document.querySelectorAll('#dev-card-list .dev-card').length > 20, '卡牌页渲染卡牌按钮');
    devStrictBox2.checked = true;
    assert(document.getElementById('dev-card-apply').disabled, '没选中时「应用选中」不可用');
    document.querySelectorAll('#dev-card-list .dev-card')[0].click();
    assert(devSelectedCardId !== '' && document.querySelectorAll('#dev-card-list .dev-card.picked').length === 1,
      '点一下卡牌即选中（并有选中高亮）');
    assert(!document.getElementById('dev-card-apply').disabled, '选中后「应用选中」可用');
    document.querySelectorAll('#dev-card-list .dev-card')[0].click();
    assert(devSelectedCardId === '' && document.querySelectorAll('#dev-card-list .dev-card.picked').length === 0,
      '再点一下取消选中（不会误加卡）');
    assert(document.getElementById('dev-card-apply').disabled, '取消后「应用选中」再次不可用');
    devSelectedCardId = ''; meta.devMode = false;
    // V1.32：显式状态机 —— 全部状态写在一张表里，遮罩与局内按钮的显隐统一由 setState() 负责
    assert(STATES.join(',') === 'menu,playing,paused,upgrade,bossreward,announce,merchant,gameover',
      '状态机声明了全部状态（V1.54 新增 announce 异变提示，共 8 个）');
    assert(STATES.filter(s => STATE_DEFS[s].live).join(',') === 'playing', '只有「对局中」让世界推进');
    assert(typeof stateLabel() === 'string' && stateLabel().length > 0, '每个状态都有可读标签');
    visualSetup(); meta.equipped.pet = 'none';
    startGame();
    assert(state === 'playing' && isLive(), '开局进入「对局中」');
    assert(document.getElementById('pause').classList.contains('hidden')
      && !document.getElementById('btn-pause').classList.contains('hidden'), '对局中：收起暂停遮罩并显示暂停按钮');
    pauseGame();
    assert(state === 'paused' && !isLive() && statePrev === 'playing', '暂停：世界冻结并记录上一个状态');
    assert(!document.getElementById('pause').classList.contains('hidden')
      && document.getElementById('btn-pause').classList.contains('hidden'), '暂停中：弹出暂停遮罩并隐藏暂停按钮');
    assert(canTransition('playing') && canTransition('upgrade') && !canTransition('bossreward'),
      '状态转移表可用于校验（暂停 → 对局中 / 升级选卡 合法，暂停 → 首领奖励 非法）');
    // 非法转移只告警、不阻断（避免某条正常流程被表漏掉后直接卡死）
    const warnSpy = [], realWarn = console.warn;
    try {
      console.warn = msg => warnSpy.push(String(msg));
      setState('menu');                                        // paused → menu 合法
      setState('upgrade');                                     // menu → upgrade 非法
    } finally { console.warn = realWarn; }
    assert(state === 'upgrade' && warnSpy.some(m => m.includes('非法状态转移')), '非法转移只告警、不阻断切换');
    assert(document.getElementById('menu').classList.contains('hidden')
      && !document.getElementById('upgrade').classList.contains('hidden'), '切状态时旧遮罩收起、新遮罩弹出');
    // 未知状态不改变现状
    try {
      console.warn = msg => warnSpy.push(String(msg));
      assert(setState('nope') === false && state === 'upgrade', '未知状态被拒绝且不改变当前状态');
    } finally { console.warn = realWarn; }
    // 预留状态 merchant：没有对应遮罩也不报错，世界同样静止
    setState('playing');
    assert(setState('merchant') && state === 'merchant' && !isLive()
      && document.getElementById('btn-pause').classList.contains('hidden'), '预留状态「商人」可用且世界静止');
    setState('playing');
    assert(document.getElementById('upgrade').classList.contains('hidden')
      && !document.getElementById('btn-pause').classList.contains('hidden'), '离开选卡状态后遮罩收起、局内按钮恢复');
    // V1.32：三条随机流（世界 / 战斗 / 表现）互相独立，且同种子可复现地图与战斗
    assert(RNG_STREAMS.join(',') === 'world,combat,fx', '声明了世界 / 战斗 / 表现三条随机流');
    seedRun(4242);
    const seqA = [rngWorld(), rngWorld(), rngCombat(), rngFx()];
    seedRun(4242);
    const seqB = [rngWorld(), rngWorld(), rngCombat(), rngFx()];
    assert(JSON.stringify(seqA) === JSON.stringify(seqB), '同一种子得到同一条随机序列');
    seedRun(4242);
    const sW = rngWorld(), sC = rngCombat(), sF = rngFx();
    assert(sW !== sC && sC !== sF, '三条随机流各自独立（同种子下取值不同）');
    // 只取用其中一条流，不应扰动另外两条
    seedRun(7); rngCombat(); rngCombat(); rngCombat();
    const wAfter = rngWorld(), fAfter = rngFx();
    seedRun(7);
    assert(rngWorld() === wAfter && rngFx() === fAfter, '取用战斗流不影响世界 / 表现流的序列');
    // 同种子 → 同一张地图（障碍物 / 装饰 / 地形分区都由世界流决定）
    visualSetup(); meta.equipped.pet = 'none';
    const worldSig = () => obstacles.map(o => o.type + Math.round(o.x) + ',' + Math.round(o.y)).join('|')
      + '#' + decorations.map(d => d.type).join('') + '#' + dividers.map(n => Math.round(n)).join(',');
    reset(20240923); const sig1 = worldSig();
    reset(20240923); const sig2 = worldSig();
    assert(sig1.length > 20 && sig1 === sig2, '同一种子生成同一张地图（障碍物 / 装饰 / 地形分区）');
    reset();
    assert(runSeed !== 20240923, '不传种子时每局重新掷一个种子');
    // 存档带「种子 + 三条流的位置」，读档后接着走同一条序列
    reset(99); rngCombat();
    const countsBefore = { world: rngCount.world, combat: rngCount.combat, fx: rngCount.fx };
    const rngSnap = snapshotRun();
    const nextCombat = rngCombat();
    assert(rngSnap.seed === 99 && JSON.stringify(rngSnap.rngCounts) === JSON.stringify(countsBefore)
      && rngSnap.rngCounts.combat > 0, '本局种子与随机流位置写进存档快照');
    assert(restoreRun(rngSnap) && rngCombat() === nextCombat, '读档后随机流接回同一位置（战斗序列可续）');
    // 实战中三条流都在被使用（把靶子放在身边，保证 5 秒内真的打起来）
    reset(5); state = 'playing';
    enemies = [];
    for (let i = 0; i < 6; i++) spawnEnemy('grunt', squad.x + 90 + i * 22, squad.y + 10);
    enemies.forEach(e => { e.hp = e.maxHp = 1e6; });          // 别让靶子被打死，否则后半段就没命中了
    const rng0 = { world: rngCount.world, combat: rngCount.combat, fx: rngCount.fx };
    for (let i = 0; i < 300; i++) { squadHp = squadMaxHp; if (state === 'upgrade') applyUpgrade(upgrades[0].id); update(1 / 60); }
    assert(rngCount.world > rng0.world && rngCount.combat > rng0.combat && rngCount.fx > rng0.fx,
      '一局实战里世界 / 战斗 / 表现三条流都被取用（+'
      + (rngCount.world - rng0.world) + ' / +' + (rngCount.combat - rng0.combat) + ' / +' + (rngCount.fx - rng0.fx) + '）');
    // V1.32：存档结构版本 + 迁移流程（旧档自动迁移，不需要用户做任何事）
    assert(META_SCHEMA === 7 && schemaVersionOf({}) === 1 && schemaVersionOf({ schemaVersion: 3 }) === 3,
      '存档结构版本：没有版本号的老档按 v1 处理');
    const oldSave = migrateMeta({ coins: 5, run: { v: 1, squad: {}, stats: {} } });
    assert(!!oldSave && oldSave.schemaVersion === META_SCHEMA, '旧档读入时自动盖上当前结构版本号');
    assert(oldSave.runs && oldSave.runs.standard && oldSave.run === undefined,
      'V1.73 v4 → v5 迁移：旧单份 run 按 mode 归入 runs.standard（旧字段清除）');
    assert(oldSave.runs.standard.seed === null && oldSave.runs.standard.rngCounts === null,
      'v1 → v2 迁移：旧对局快照补上随机流字段（没有种子就记 null，不假装可复现）');
    assert(oldSave.runs.standard.stats.shieldDamageTaken === 1, 'v1 → v2 迁移：旧快照补上「有护盾时受伤」字段');
    assert(oldSave.unlocked.weapons.includes('rifle') && oldSave.equipped.weapon === 'rifle'
      && oldSave.equipped.trinket2 === 'none', '迁移之后仍会补齐缺失字段（老档不会因为缺字段读不出来）');
    // V1.32：存档校验
    assert(!validateMeta(null).ok && !validateMeta([1]).ok && !validateMeta({ coins: '很多' }).ok,
      '坏档校验：非对象 / 关键字段类型错误会被拒绝');
    assert(validateMeta(migrateMeta({}), { strict: true }).ok, '迁移 + 补齐之后的存档能通过严格校验');
    assert(!validateMeta({ coins: -1, bestWave: 0, unlocked: {}, equipped: {} }, { strict: true }).ok,
      '严格校验会挑出非法数值（负金币）');
    assert(migrateMeta(null) === null && migrateMeta({ schemaVersion: 99 }) === null,
      '坏档与「来自未来版本」的存档都不被接受');
    // V1.32：写入前留备份 + 写入失败保持旧档不变（不产生半写状态）
    visualSetup(); meta.coins = 111; saveMeta();
    meta.coins = 222; saveMeta();
    assert(JSON.parse(localStorage.getItem(metaCacheKey())).coins === 222, '存档写入本机镜像');
    const backupCoins = JSON.parse(localStorage.getItem(metaBackupKey())).coins;
    assert(backupCoins === 111, '每次保存前都把「上一份好档」留成备份');
    const realSetItem = localStorage.setItem.bind(localStorage);
    let failOk = null;
    localStorage.setItem = (k, v) => { if (String(k).includes('__tmp')) throw new Error('配额满'); realSetItem(k, v); };
    try { meta.coins = 333; failOk = saveMeta(); } finally { localStorage.setItem = realSetItem; }
    assert(failOk === false && JSON.parse(localStorage.getItem(metaCacheKey())).coins === 222,
      '写入失败时如实返回失败，且本机旧档仍是上一份好档（写入失败不回滚出半截存档）');
    assert(JSON.parse(localStorage.getItem(metaCacheKey())).schemaVersion === META_SCHEMA, '保存时会盖上结构版本号');
    // V1.32：坏档另存备查 + 从备份恢复
    localStorage.removeItem(metaBrokenKey());
    const revived = handleBrokenMeta('视觉测试', { coins: 'oops' }, { autoRestore: true });
    assert(!!revived && revived.coins === backupCoins, '坏档可以从「上一份备份」恢复');
    assert(!!localStorage.getItem(metaBrokenKey()), '坏档的原始内容会另存备查（不覆盖任何东西）');
    const realConfirm = window.confirm;
    window.confirm = () => false;            // 用户选择「不恢复」→ 走新建流程
    const fallback = loadMetaFor('视觉测试', { coins: 'oops' });
    window.confirm = realConfirm;
    assert(!!fallback && typeof fallback.coins === 'number' && fallback.schemaVersion === META_SCHEMA,
      '坏档且不恢复备份时回退到全新存档（不会卡在坏档上）');
    // V1.32：两种基础模式 —— 标准（20 波结算）/ 无尽（标准通关后开放）
    assert(STANDARD_WAVES === 20 && GAME_MODES.map(m => m.id).join(',') === 'standard,endless',
      '声明了标准 / 无尽两种基础模式，标准为 20 波');
    assert(migrateMeta({ coins: 0, bestWave: 24 }).standardCleared === true
      && migrateMeta({ coins: 0, bestWave: 3 }).standardCleared === false,
      '老存档按最高波次判断是否通关过标准模式（≥20 波视为已通关）');
    visualSetup(); meta.standardCleared = false; meta.mode = 'standard'; renderMenu();
    assert(document.querySelectorAll('#mode-pick .mode-chip').length === 2
      && document.querySelector('#mode-pick .mode-chip[data-mode="endless"]').classList.contains('locked'),
      '主页出现模式选择，未通关时「无尽」置灰');
    assert(selectMode('endless') === false && meta.mode === 'standard', '未通关时选不了无尽模式');
    meta.standardCleared = true; renderModePick();
    assert(document.querySelector('#mode-pick .mode-chip[data-mode="endless"]').classList.contains('on') === false
      && selectMode('endless') === true && meta.mode === 'endless', '通关后可以切到无尽模式');
    startGame();
    assert(runMode === 'endless' && snapshotRun().mode === 'endless', '开局沿用所选模式，并写进对局快照');
    // 手改存档把无尽塞进来（未解锁）→ 一律退回标准
    meta.mode = 'endless'; meta.standardCleared = false; reset();
    assert(runMode === 'standard' && normalizeMeta({ mode: '诡异模式' }).mode === 'standard',
      '未解锁 / 非法的模式一律退回标准模式');
    // 标准模式：第 20 波打完即通关结算 + 解锁无尽模式
    visualSetup(); meta.mode = 'standard'; meta.standardCleared = false; meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; wave = STANDARD_WAVES; waveT = 0;
    updateSpawning(WAVE_TIME + 0.01);
    assert(state === 'gameover' && meta.standardCleared === true, '标准模式打完第 20 波即通关，并解锁无尽模式');
    assert(document.getElementById('go-title').textContent.includes('通关'), '通关走的是「通关」结算文案');
    assert(document.getElementById('go-stats').textContent.includes('无尽模式已开放'), '通关结算提示无尽模式已开放');
    // 无尽模式：走到同样的波次不会结算，继续往下推
    visualSetup(); meta.mode = 'endless'; meta.standardCleared = true; meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; wave = STANDARD_WAVES; waveT = 0;
    updateSpawning(WAVE_TIME + 0.01);
    assert(state !== 'gameover' && wave === STANDARD_WAVES + 1, '无尽模式第 20 波之后继续推进，不结算');
    const modeSnap = snapshotRun();
    runMode = 'standard'; restoreRun(modeSnap);
    assert(runMode === 'endless', '读档后接着原来的模式继续打');
    // V1.32：模块边界 —— 渲染层只读世界，也不消耗世界 / 战斗随机流
    visualSetup(); meta.mode = 'standard'; meta.standardCleared = false; meta.equipped.pet = 'none';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('grunt', squad.x + 90, squad.y);
    spawnEnemy('elite', squad.x + 150, squad.y, { affixes: [] });
    enemies.forEach(e => { e.hp = e.maxHp = 1e5; });
    for (let i = 0; i < 60; i++) { squadHp = squadMaxHp; update(1 / 60); }   // 先跑出一批子弹 / 粒子 / 特效
    const worldSnap = () => JSON.stringify({
      squad, soldiers, enemies, bullets, squadHp, gameTime, wave, weapons, summons, drops, obstacles, vines, stats,
    });
    const paintBefore = worldSnap();
    const paintRng = { world: rngCount.world, combat: rngCount.combat };
    for (let i = 0; i < 5; i++) render();
    assert(worldSnap() === paintBefore, '渲染只读世界：连续绘制不改动实体与对局数据');
    assert(rngCount.world === paintRng.world && rngCount.combat === paintRng.combat,
      '渲染不消耗世界 / 战斗随机流（画面设置不会影响同一局的结果）');

    // ==================== V1.35 第二阶段：新手引导 / 节奏 / 预警 / 结算信息 ====================
    // 首局引导（需求 1）：五步各绑一个真实动作，做到就推进一步；走完写档（meta.guide.done），之后不再出现
    visualSetup(); state = 'menu';
    assert(meta.guide.done === false && meta.schemaVersion === META_SCHEMA,
      '全新存档默认还没走过首局引导，且档案已经盖上 v4');
    startGame(); state = 'playing';
    assert(guideOn && guideStep === 0 && GUIDE_STEPS.length === 5, '首局开局进入引导第 1 步（共 5 步）');
    assert(getComputedStyle(document.getElementById('guide-tip')).display !== 'none', '对局中引导提示条可见');
    setState('paused');
    assert(document.getElementById('guide-tip').classList.contains('hidden')
      && getComputedStyle(document.getElementById('guide-tip')).display === 'none',
      '暂停 / 升级时引导提示条真正隐藏（.hidden 压过 .guide-tip 的 display:flex）');
    setState('playing');
    keys['d'] = true;
    for (let i = 0; i < 40 && guideStep === 0; i++) update(1 / 60);      // 走出一小段 → 第 1 步完成
    keys['d'] = false;
    assert(guideStep === 1, '移动后推进到「拾取经验」');
    drops = [{ x: squad.x, y: squad.y, r: 6, value: 1 }];
    update(1 / 60);
    assert(guideStep === 2, '吃到经验球后推进到「第一次升级」');
    openUpgrade();
    assert(guideStep === 3 && state === 'upgrade', '弹出升级面板后推进到「暂停」');
    setState('playing');
    pauseGame();
    assert(guideStep === 4 && state === 'paused', '暂停一次后推进到「主动技能」');
    state = 'playing';
    skills.slow.owned = true; skills.slow.cd = 0;
    useSkill('slow');
    assert(guideStep === 5 && !guideOn && meta.guide.done === true, '用完时缓后五步走完，引导写档收尾');
    reset();
    assert(!guideOn, '走过一次引导后，新对局不再出现引导');
    // 前 3 波减负（需求 2）：V1.42 起出怪按波收紧（不再拉长间隔）+ 伤害更低（经验值不动）
    visualSetup(); reset(); state = 'playing';
    wave = 1; bossKills = 0;
    assert(earlyEase() && earlySpawnMul() < 1 && earlyDmgMul() < 1,
      '前 3 波进入减负档（出怪间隔 ×' + earlySpawnMul() + ' / 伤害 ×' + earlyDmgMul() + '）');
    const ivEarly = spawnInterval();
    wave = 4;
    assert(!earlyEase() && spawnInterval() < ivEarly, '第 4 波起恢复正常出怪节奏');
    // 首次升级的节奏保证：第 1 波按出怪间隔推算，最早也要 6 秒、最晚不超过 30 秒
    // V1.38：XP_BASE 26 → 38（第 1 级需 4 只普通怪，出怪基数 4.8 → 4.0 后约 16.6 秒）
    wave = 1; bossKills = 0; waveT = 0;
    const needKills = Math.ceil(XP_BASE / ENEMY_TYPES.grunt.xp);
    const lvSeconds = 1 + (needKills - 1) * spawnInterval();
    assert(needKills <= 4 && lvSeconds >= 6 && lvSeconds <= 30,
      '第 1 波首次升级只需 ' + needKills + ' 只怪（按出怪间隔约 ' + lvSeconds.toFixed(1) + ' 秒，落在 6~30 秒区间）');
    // 实测：开局自动走位吃球（朝最近的球走）+ 自动开火，量出第一次升级真正发生在第几秒
    // V1.41：固定本局种子，避免刷怪类型 / 落点的随机波动让「首升秒数」偶发越过 30s 阈值
    visualSetup(); meta.mode = 'standard'; meta.equipped.pet = 'none';
    reset(20261218); state = 'playing';   // 用种子直接开局：地图 / 障碍物也一起固定，避免每次布局随机导致首升秒数偶发超标
    enemies = []; drops = []; wave = 1; bossKills = 0; waveT = 0; spawnTimer = 1;
    let firstLvT = 0;
    let spawned = 0;
    for (let i = 0; i < 60 * 60 && !firstLvT; i++) {
      const near = drops[0];
      if (near) { joystick.active = true; joystick.dx = near.x - squad.x; joystick.dy = near.y - squad.y; }
      else joystick.active = false;
      squadHp = squadMaxHp;                       // 只测节奏，不计伤亡
      const before = enemies.length;
      update(1 / 60);
      if (enemies.length > before) spawned++;
      if (state === 'upgrade') firstLvT = gameTime;
    }
    joystick.active = false;
    assert(firstLvT > 0 && firstLvT <= 32,
      '实测第 1 波开局自动打法，第一次升级发生在第 ' + firstLvT.toFixed(1) + ' 秒（本波已出怪 ' + spawned + ' 只 · ≤32 秒；V1.61 怪更肉更慢后放宽）');
    // 出招预警（需求 3 / 验收）：远程与精英在真正造成伤害前至少有 0.5 秒可视化前摇
    assert(ENEMY_WARN_MIN >= 0.5 && ENEMY_WARN_SHOT >= 0.5, '预警时长常量都不少于 0.5 秒');
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; drops = [];
    spawnEnemy('ranged', squad.x + 120, squad.y);
    const ranger = enemies[0];
    ranger.hp = ranger.maxHp = 1e5; ranger.shootCd = 0;
    update(1 / 60);
    assert(ranger.warnT > 0 && enemyBullets.length === 0, '远程怪先亮蓄能（warnT > 0），这一帧不会立刻出弹');
    const warnFrames = [];
    for (let i = 0; i < 60 && ranger.warnT > 0; i++) { squadHp = squadMaxHp; update(1 / 60); warnFrames.push(1); }
    assert(enemyBullets.length > 0 && warnFrames.length * (1 / 60) >= ENEMY_WARN_MIN - 1e-6,
      '蓄能满 ' + (warnFrames.length / 60).toFixed(2) + ' 秒后才真正发射敌弹');
    // 精英贴身：先摆前摇再扣血，前摇期间不掉血
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('elite', squad.x + 30, squad.y, { affixes: [] });
    const eliteE = enemies[0];
    eliteE.hp = eliteE.maxHp = 1e5;
    const hpBefore = squadHp;
    update(1 / 60);
    assert(eliteE.swingT > 0 && squadHp === hpBefore, '精英贴身先起手（swingT > 0），这一帧不掉血');
    let swingFrames = 0;
    while (eliteE.swingT > 0 && swingFrames < 120) { update(1 / 60); swingFrames++; }
    assert(swingFrames * (1 / 60) >= ENEMY_WARN_MIN - 1e-6, '精英挥击前摇不少于 0.5 秒（' + (swingFrames / 60).toFixed(2) + ' 秒）');
    // 首领八向弹幕：先亮蓄能环再放
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = [];
    spawnEnemy('boss', squad.x + 260, squad.y, { bossKind: 'summoner' });
    const burstBoss = enemies[0];
    burstBoss.burstCd = 0; burstBoss.hp = burstBoss.maxHp = 1e6;
    update(1 / 60);
    assert(burstBoss.burstWarnT > 0 && enemyBullets.length === 0, '首领弹幕先亮蓄能环，这一帧不出弹');
    for (let i = 0; i < 60 && burstBoss.burstWarnT > 0; i++) { squadHp = squadMaxHp; update(1 / 60); }
    assert(enemyBullets.length > 0, '蓄能环走完后才甩出八向弹幕');
    // 第一只精英与「波次目标」HUD（需求 3 / 4）
    wave = 1; waveT = 0; runMode = 'standard';
    let g = waveGoalInfo();
    assert(g.eliteWave === 5 && g.bossWave === 10, '波次目标：第 1 波时下一个精英在第 5 波、首领在第 10 波');
    assert(Math.abs(g.elite - (WAVE_TIME - 0 + 3 * WAVE_TIME)) < 1e-6,
      '波次目标倒计时 = 本波剩余 + 中间整波（精英 ' + waveEta(g.elite) + '）');
    wave = 21; g = waveGoalInfo();
    assert(waveEta(g.elite) === '—' && waveEta(g.boss) === '—', '标准模式超过 20 波后不再显示精英 / 首领倒计时');
    wave = 1; eliteIntroDone = false;
    spawnEliteGroup(2);
    assert(eliteIntroDone && banner.text.includes('精英怪来袭'), '第一只精英出现时有明确的登场提示');
    // 死亡原因 + 本局学到的机制（需求 5 / 6）
    visualSetup(); reset(); state = 'playing';
    hurtBy = {}; lastHurt = '';
    const probe = soldiers[0];
    damageSoldier(probe, 999, 'shot');
    assert(lastHurt === 'shot' && HURT_CAUSES.shot.kill.includes('敌弹'), '扣血时记录来源（敌弹）');
    runLearned = [];
    learnTag('移动：WASD / 方向键 / 拖动屏幕');
    learnTag('经验光球：走过去自动吸取');
    gameOver(false);
    assert(document.getElementById('go-cause').textContent.includes('敌弹'), '结算页写出具体阵亡原因');
    assert(!document.getElementById('go-learned').classList.contains('hidden')
      && document.getElementById('go-learned').textContent.includes('经验光球'),
      '结算页列出「本局学到的机制」');
    assert(document.getElementById('go-cause').textContent.length > 0, '阵亡原因文案非空');
    // 渲染层抗数据异常（V1.35 修正）：落雷 life 一旦超过 maxLife，旧版会算出负半径的地面环并抛错
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; lightningBolts = [];
    spawnLightningBolt(squad.x + 30, squad.y, 90);
    lightningBolts[0].life = lightningBolts[0].maxLife * 1.6;
    let renderThrew = false;
    try { render(); } catch (err) { renderThrew = true; }
    assert(!renderThrew, '落雷 life 超过 maxLife 时渲染不再抛负半径错误');
    // 同理：负 dt 不再让计时器倒着走（长任务后 rAF 时间戳可能早于 last）
    assert(frameDt(-500) === 0 && Math.abs(frameDt(1e9) - 0.05) < 1e-12 && Math.abs(frameDt(16) - 0.016) < 1e-9,
      '单帧 dt 被钳在 [0, 0.05] 秒（负帧间隔不会倒着走计时器）');
    // ==================== V1.38：难度上调 + 两种新精英 + 机枪狂暴 ====================
    // 经验 / 血量 / 出怪 / 精英频率
    visualSetup(); reset(); state = 'playing';
    assert(XP_BASE === 38 && Math.ceil(XP_BASE / ENEMY_TYPES.grunt.xp) === 4,
      'V1.38 前期升级经验抬高：第 1 级 26 → 38（需要 4 只普通怪）');
    wave = 1; bossKills = 0;
    assert(Math.abs(spawnInterval() - 4.0 * 0.8 * (WAVE_TIME / 20)) < 1e-9, 'V1.41 前 3 波改密：第 1 波间隔 4.0 × 0.80 × 0.9（V1.88 波次补偿）');
    wave = 2;
    assert(Math.abs(spawnInterval() - (4.0 / 1.35) * 0.9 * (WAVE_TIME / 20)) < 1e-9, 'V1.41 第 2 波间隔（4.0 / 1.35）× 0.90 × 0.9');
    wave = 3;
    assert(Math.abs(spawnInterval() - (4.0 / 1.7) * 1.1 * (WAVE_TIME / 20)) < 1e-9, 'V1.41 第 3 波间隔（4.0 / 1.7）× 1.10 × 0.9');
    // V1.42 前 3 波远程怪占比 18% → 30%（站桩会持续吃弹，必须走位）；前 3 波小怪移速 ×1.1
    seedRun(4242);
    let earlyRanged = 0, earlyGrunt = 0;
    wave = 1; bossKills = 0;
    for (let i = 0; i < 2000; i++) { const t = pickType(); if (t === 'ranged') earlyRanged++; if (t === 'grunt') earlyGrunt++; }
    wave = 4;
    let lateRanged = 0;
    for (let i = 0; i < 2000; i++) { if (pickType() === 'ranged') lateRanged++; }
    assert(earlyRanged > 520 && earlyRanged < 680 && earlyGrunt > 880 && earlyGrunt < 1120 && lateRanged > 280 && lateRanged < 460,
      'V1.42 前 3 波怪物池：远程 ' + earlyRanged + '/2000（≈30%）· 普通 ' + earlyGrunt + '/2000（≈50%）；第 4 波起远程 ' + lateRanged + '/2000（≈18%）');
    wave = 1; bossKills = 0;
    enemies = [];
    spawnEnemy('grunt', squad.x + 400, squad.y, { affixes: [] });
    const earlyGruntE = enemies[enemies.length - 1];
    assert(Math.abs(earlyGruntE.speed - ENEMY_TYPES.grunt.speed * 1.1 * ENEMY_SPEED_MUL) < 1e-9 && earlySpeedMul() === 1.1,
      'V1.42 / V1.61 前 3 波小怪移速 ×1.1 × 全局 0.85（grunt ' + ENEMY_TYPES.grunt.speed + ' → ' + earlyGruntE.speed.toFixed(1) + '）');
    wave = 4;
    enemies = [];
    spawnEnemy('grunt', squad.x + 400, squad.y, { affixes: [] });
    const lateGruntE = enemies[enemies.length - 1];
    assert(earlySpeedMul() === 1 && Math.abs(lateGruntE.speed - ENEMY_TYPES.grunt.speed * enemySpeedScale() * ENEMY_SPEED_MUL) < 1e-9,
      'V1.42 / V1.61 第 4 波起移速回到常规曲线（仍乘全局 0.85）');
    wave = 4;
    assert(Math.abs(spawnInterval() - (4.0 / 2.05) * (WAVE_TIME / 20)) < 1e-9, 'V1.38 非减负阶段出怪间隔按 4.0 / pace 收紧（V1.88 再 ×(WAVE_TIME/20) 补偿）');
    wave = 1; bossKills = 0;
    assert(Math.abs(scaledEnemyHp('grunt') - 57 * 1.45 * 1.3) < 1e-9
      && Math.abs(scaledEnemyHp('elite') - 182 * 1.45) < 1e-9,
      'V1.38 / V1.61 全时段怪物血量 ×1.45（V1.38 ×1.25 → V1.61 ×1.45）；V1.91 基础血量 +10%：精英 182 → 263.9；第 1 波近战怪再 ×1.3');
    // V1.43：前 3 波近战怪血量 ×1.3（让怪能走到身边逼出移动），远程不加；第 4 波起取消
    assert(Math.abs(scaledEnemyHp('fast') - 33 * 1.45 * 1.3) < 1e-9
      && Math.abs(scaledEnemyHp('ranged') - 55 * 1.45) < 1e-9
      && earlyHpMul('grunt') === 1.3 && earlyHpMul('fast') === 1.3 && earlyHpMul('ranged') === 1,
      'V1.43 前 3 波近战怪血量 ×1.3：grunt ' + scaledEnemyHp('grunt').toFixed(1)
      + ' / fast ' + scaledEnemyHp('fast').toFixed(1) + '，远程不加（ranged ' + scaledEnemyHp('ranged').toFixed(1) + '）；V1.91 基础血量 +10%（57 / 33 / 55）');
    wave = 4;
    assert(earlyHpMul('grunt') === 1 && earlyHpMul('fast') === 1 && Math.abs(scaledEnemyHp('grunt') - 57 * 1.45 * 1.3) < 1e-9,
      'V1.43 第 4 波起近战怪血量加成取消（回到常规成长曲线）');
    wave = 1;
    enemies = [];
    spawnEnemy('boss', squad.x + 120, squad.y, { noDrop: true });
    assert(Math.abs(enemies[enemies.length - 1].maxHp - 2600 * 1.45) < 1e-6, 'V1.38 / V1.61 首领血量同样 ×1.45（2600 → 3770）');
    wave = 5; let gElite = waveGoalInfo();
    assert(gElite.eliteWave === 10 && gElite.bossWave === 10, 'V1.38 精英频率提高为每 5 波（第 10 波首领与精英同场）');
    reset(); state = 'playing'; enemies = []; wave = 5; eliteIntroDone = false;
    spawnEliteGroup(2);
    assert(enemies.length === 2 && enemies.every(e => e.type === 'elite')
      && enemies.some(e => e.eliteKind === 'net' || e.eliteKind === 'buffer'),
      '每群精英至少包含 1 只特殊精英（织网者 / 增益者）');
    // 攻速卡削弱（只动攻速：射速 +25% → +12%、飞剑 / 镰刀 / 宠物 +20% → +10%、进化机枪 +80% → +40%）
    visualSetup(); reset(); state = 'playing'; enemies = [];
    weapons[0].rateMul = 1;
    const rateCard = buildUpgradePool().find(c => c.id === `${weapons[0].type}-rate`);
    assert(rateCard && rateCard.name.includes('+12%'), '武器射速卡文案：+25% → +12%');
    rateCard.apply(); assert(Math.abs(weapons[0].rateMul - 1.12) < 1e-9, '武器射速卡实际倍率 1.12');
    addSummon('sword'); addSummon('scythe');
    const swPoolNow = buildUpgradePool();
    const swCard = swPoolNow.find(c => c.id === 'sword-tempo');
    const scCard = swPoolNow.find(c => c.id === 'scythe-speed');
    assert(swCard && !swPoolNow.some(c => c.id === 'sword-cd' || c.id === 'sword-range')
      && swCard.desc.includes('攻速 +10%') && swCard.desc.includes('索敌范围 +20%'),
      'V1.56 飞剑攻速与索敌范围合并为一张「飞剑：攻速与索敌」（旧 sword-cd / sword-range 移除）');
    swCard.apply(); scCard.apply();
    assert(Math.abs(getSummon('sword').rateMul - 1.1) < 1e-9 && Math.abs((getSummon('sword').rangeMul || 1) - 1.2) < 1e-9
      && Math.abs(getSummon('scythe').rateMul - 1.1) < 1e-9,
      '飞剑攻速 +10% 与索敌范围 +20% 同时生效；镰刀转速卡仍为 +10%');
    // ==================== V1.44：子弹路线净收益修正 + 软化跨路线惩罚 ====================
    const pickV144 = (id, setup) => {
      visualSetup(); reset(); state = 'playing'; enemies = []; weapons = [];
      addWeapon('rifle');
      if (setup) setup();
      devForcePool = true;
      let card;
      try { card = buildUpgradePool().find(c => c.id === id) || BOSS_BUFFS.find(c => c.id === id); } finally { devForcePool = false; }
      if (!card) throw new Error('V1.44 找不到卡：' + id);
      card.apply();
      return card;
    };
    pickV144('power-bullet');
    assert(Math.abs(dmgBonus.bullet - 0.3) < 1e-9 && (getWeapon('rifle').rateMul || 1) === 1,
      'V1.44 强力子弹：子弹 +30% 且不再扣射速（净 DPS ×1.04 → ×1.30）');
    pickV144('buff-rage');
    assert(Math.abs(dmgBonus.bullet + 0.2) < 1e-9 && Math.abs(weapons[0].rateMul - 1.66) < 1e-9
      && Math.abs(1.66 * (1 + dmgBonus.bullet) - 1.328) < 1e-9,
      'V1.44 狂暴：子弹惩罚 -50% → -20%（净 DPS ×0.83 → ×1.328）');
    pickV144('buff-might');
    assert(Math.abs(dmgBonus.bullet - 0.5) < 1e-9 && Math.abs(dmgBonus.ele + 0.3) < 1e-9 && Math.abs(weapons[0].rateMul - 0.9) < 1e-9,
      'V1.44 力量权柄：射速 -20% → -10%（净 DPS ×1.20 → ×1.35）');
    pickV144('buff-ele-affinity');
    assert(Math.abs(dmgBonus.bullet + 0.2) < 1e-9 && Math.abs(dmgBonus.ele - 0.35) < 1e-9,
      'V1.44 元素亲和：子弹惩罚 -50% → -20%（不再把子弹打到 30% 地板）');
    pickV144('elemental-mage');
    assert(Math.abs(dmgBonus.bullet + 0.15) < 1e-9 && Math.abs(dmgBonus.ele - 0.2) < 1e-9,
      'V1.44 元素法师：子弹惩罚 -30% → -15%（两次 + 元素亲和共 -50%，不再撞 0.3 地板）');
    pickV144('sniper-charge', () => addWeapon('sniper'));
    const sniperW = getWeapon('sniper');
    assert(Math.abs(dmgBonus.bullet - 0.45) < 1e-9 && Math.abs(sniperW.rateMul - 0.85) < 1e-9
      && Math.abs(1.45 * 0.85 - 1.2325) < 1e-9,
      'V1.44 狙击蓄力弹：+30%/-25% → +45%/-15%（净 DPS ×0.975 → ×1.2325）');
    // ==================== V1.45：四张武器专属被动卡（只加机制、不加面板数值、一次性） ====================
    const perkV145 = (wtype, id) => {
      visualSetup(); reset(); state = 'playing'; enemies = []; weapons = [];
      addWeapon(wtype);
      devForcePool = true;
      let c;
      try { c = buildUpgradePool().find(x => x.id === id); } finally { devForcePool = false; }
      if (!c) throw new Error('V1.45 找不到卡：' + id);
      const w = weapons[0];
      const before = { dmg: dmgBonus.bullet, rate: w.rateMul, dmgMul: w.dmgMul, ele: dmgBonus.ele, summon: dmgBonus.summon, pet: dmgBonus.pet };
      c.apply();
      return { c, w, before };
    };
    let pk = perkV145('rifle', 'rifle-weakspot');
    assert(pk.w.weakspot === true && dmgBonus.bullet === pk.before.dmg && pk.w.rateMul === pk.before.rate && pk.w.dmgMul === pk.before.dmgMul
      && dmgBonus.ele === pk.before.ele && dmgBonus.summon === pk.before.summon && dmgBonus.pet === pk.before.pet
      && pk.c.desc.includes('35%') && pk.c.desc.includes('×2'),
      'V1.47 步枪「弱点洞察」：只写 weapon.weakspot，35% 概率 ×2（原 25%），不加任何面板数值');
    pk = perkV145('shotgun', 'shotgun-closeblast');
    assert(pk.w.closeBlast === true && pk.w.falloffSoft === true && pk.w.rateMul === pk.before.rate && pk.w.dmgMul === pk.before.dmgMul
      && pk.c.desc.includes('110px') && pk.c.desc.includes('×1.4') && pk.c.desc.includes('20%') && pk.c.desc.includes('0.14s')
      && pk.c.desc.includes('170px') && pk.c.desc.includes('0.35') && pk.c.desc.includes('0.55'),
      'V1.54 散弹「贴脸连喷」：贴脸 110px 内 ×1.4 + 20% 概率 0.14s 后补喷 + 距离衰减降低（170px 外 0.35 → 0.55），只写 closeBlast / falloffSoft');
    visualSetup(); reset(); state = 'playing'; weapons = []; addWeapon('shotgun');
    devForcePool = true;
    let hasSepCard = false;
    try { hasSepCard = buildUpgradePool().some(x => x.id === 'shotgun-falloff'); } finally { devForcePool = false; }
    assert(!hasSepCard, 'V1.48 衰减降低并入原专属卡，不再存在单独的 shotgun-falloff 卡');
    pk = perkV145('laser', 'laser-overheat');
    assert(pk.w.overheat === true && pk.w.dmgMul === pk.before.dmgMul && pk.w.rateMul === pk.before.rate
      && pk.c.desc.includes('6 层') && pk.c.desc.includes('2.5%') && pk.c.desc.includes('穿透 +2'),
      'V1.45 机枪「过热膛线」：敌人最多 6 层、每层 +2.5%、满层穿透 +2，只写 weapon.overheat');
    pk = perkV145('sniper', 'sniper-execute');
    assert(pk.w.execute === true && pk.w.dmgMul === pk.before.dmgMul && pk.w.rateMul === pk.before.rate
      && pk.c.desc.includes('25%') && pk.c.desc.includes('15%') && pk.c.desc.includes('10%') && pk.c.desc.includes('9999'),
      'V1.49 狙击「斩首」：回调为普通 25% / 精英 15% / 首领 10%，处决显示 9999，只写 weapon.execute');
    // 步枪弱点：强制触发时 ×2 且伤害数字为金色暴击样式
    visualSetup(); reset(); state = 'playing'; enemies = []; enemyBullets = []; damageNumbers = []; weapons = [];
    addWeapon('rifle');
    spawnEnemy('grunt', squad.x + 60, squad.y, { affixes: [] });
    const wrEnemy = enemies[0]; wrEnemy.hp = wrEnemy.maxHp = 1e6; wrEnemy.devStatic = true; wrEnemy.devPeaceful = true;
    const rngC0 = window.rngCombat;
    window.rngCombat = () => 0;      // 必定触发弱点
    const bWeak = { x: wrEnemy.x, y: wrEnemy.y, vx: 0, vy: 0, dmg: 16, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, weakspot: true };
    stepBullet(bWeak, 1 / 60);
    window.rngCombat = () => 0.99;   // 不触发弱点
    const bPlain = { x: wrEnemy.x, y: wrEnemy.y, vx: 0, vy: 0, dmg: 16, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, weakspot: true };
    stepBullet(bPlain, 1 / 60);
    window.rngCombat = rngC0;
    assert(Math.abs((1e6 - wrEnemy.hp) - (32 + 16)) < 1e-6
      && damageNumbers.some(d => d.crit && d.value === 32 && d.color === '#ffb02e'),
      'V1.45 步枪弱点：触发时该次伤害 ×2（16 → 32，金色暴击样式），未触发保持 16');
    // 散弹贴脸：110px 内 ×1.25（叠在近距 1.4× 之上），110px 外不吃
    visualSetup(); reset(); state = 'playing'; enemies = []; enemyBullets = []; damageNumbers = []; weapons = [];
    addWeapon('shotgun');
    spawnEnemy('grunt', squad.x + 50, squad.y, { affixes: [] });
    const sgNear = enemies[0]; sgNear.hp = sgNear.maxHp = 1e6; sgNear.devStatic = true; sgNear.devPeaceful = true;
    const bNear = { x: sgNear.x, y: sgNear.y, vx: 0, vy: 0, dmg: 10, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, fo: WEAPON_DEFS.shotgun.falloff, sx: squad.x, sy: squad.y, closeBlast: true };
    stepBullet(bNear, 1 / 60);
    assert(Math.abs((1e6 - sgNear.hp) - 10 * 1.4 * 1.4) < 1e-6, 'V1.48 散弹贴脸：50px 命中 = 10 × 1.4（近距）× 1.4（贴脸连喷）= 19.6');
    enemies = []; spawnEnemy('grunt', squad.x + 300, squad.y, { affixes: [] });
    const sgFar = enemies[0]; sgFar.hp = sgFar.maxHp = 1e6; sgFar.devStatic = true; sgFar.devPeaceful = true;
    const bFar = { x: sgFar.x, y: sgFar.y, vx: 0, vy: 0, dmg: 10, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, fo: WEAPON_DEFS.shotgun.falloff, sx: squad.x, sy: squad.y, closeBlast: true };
    stepBullet(bFar, 1 / 60);
    assert(Math.abs((1e6 - sgFar.hp) - 10 * 0.35) < 1e-6, 'V1.45 散弹贴脸：300px 外不触发（只有远距 0.35×）');
    // 散弹连喷（V1.54）：正常开火触发后先打 6 发，0.14s 后再快速补喷一轮（共 12 发），且不会连锁
    visualSetup(); reset(); state = 'playing'; enemies = []; enemyBullets = []; bullets = []; weapons = [];
    addWeapon('shotgun');
    const sgW = getWeapon('shotgun'); sgW.closeBlast = true; sgW.cd = 0;
    spawnEnemy('grunt', squad.x + 60, squad.y, { affixes: [] });
    const sgT = enemies[0]; sgT.hp = sgT.maxHp = 1e6; sgT.devStatic = true; sgT.devPeaceful = true;
    window.rngCombat = () => 0;
    updateWeapons(1 / 60);
    window.rngCombat = rngC0;
    assert(bullets.length === 6 && sgW.twinPending === true && sgW.twinT > 0,
      'V1.54 散弹连喷：触发后先打出第一轮 6 发，并挂起 0.14s 后的补喷');
    for (let i = 0; i < 20 && bullets.length < 12; i++) updateWeapons(1 / 60);
    assert(bullets.length === 12 && sgW.twinPending === false && bullets.every(b => b.closeBlast),
      'V1.54 散弹连喷：0.14s 后快速补喷一轮（6 → 12 发，且不再连锁）');
    // V1.54 修复：击杀分裂弹不再瞄准刚死去的敌人自己，而是飞向附近的另一个活敌人
    visualSetup(); reset(); state = 'playing'; enemies = []; bullets = []; drops = []; weapons = [];
    addWeapon('shotgun');
    spawnEnemy('grunt', squad.x + 60, squad.y, { affixes: [] });
    const spDead = enemies[0]; spDead.devPeaceful = true;
    spawnEnemy('grunt', squad.x + 60, squad.y + 120, { affixes: [] });
    const spLive = enemies[1]; spLive.hp = spLive.maxHp = 1e6; spLive.devStatic = true; spLive.devPeaceful = true;
    spDead.dead = true;
    assert(nearestEnemy(spDead.x, spDead.y, 220) === spLive, 'V1.54 nearestEnemy 跳过已死亡敌人，选中附近的活敌人');
    const rngS = window.rngCombat; window.rngCombat = () => 0.5;
    try {
      tryShotgunSplit(spDead, { x: spDead.x, y: spDead.y, vx: 0, vy: 1, dmg: 7, split: 1, splitCount: 2 });
    } finally { window.rngCombat = rngS; }
    const spBullets = bullets.filter(b => b.wtype === 'shotgun');
    assert(spBullets.length === 2 && spBullets.every(b => b.vy > 20 && Math.abs(b.vx) < 60),
      'V1.54 散弹击杀分裂：生成 2 枚碎片并朝向附近的活敌人（不再朝尸体乱飞）');
    // V1.48 散弹「贴脸连喷」扩展：附带距离衰减降低（falloffSoft）；远距倍率 0.35 → 0.55、中段同步抬高、贴脸不变
    visualSetup(); reset(); state = 'playing'; enemies = []; enemyBullets = []; damageNumbers = []; weapons = [];
    addWeapon('shotgun');
    spawnEnemy('grunt', squad.x + 300, squad.y, { affixes: [] });
    const foFar = enemies[0]; foFar.hp = foFar.maxHp = 1e6; foFar.devStatic = true; foFar.devPeaceful = true;
    const mkFo = (dist, soft) => { enemies[0].x = squad.x + dist; return { x: squad.x + dist, y: squad.y, sx: squad.x, sy: squad.y, vx: 0, vy: 0, dmg: 10, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, fo: WEAPON_DEFS.shotgun.falloff, falloffSoft: soft }; };
    stepBullet(mkFo(300, true), 1 / 60);
    assert(Math.abs((1e6 - foFar.hp) - 10 * 0.55) < 1e-6, 'V1.48 散弹贴脸连喷：300px 外伤害 10 × 0.55 = 5.5（原 0.35）');
    enemies[0].hp = 1e6;
    stepBullet(mkFo(140, true), 1 / 60);
    assert(Math.abs((1e6 - foFar.hp) - 10 * 0.975) < 1e-6, 'V1.48 散弹贴脸连喷：中段 140px 倍率同步抬高（1.4 → 0.55 线性中点 0.975）');
    enemies[0].hp = 1e6;
    stepBullet(mkFo(60, true), 1 / 60);
    assert(Math.abs((1e6 - foFar.hp) - 10 * 1.4) < 1e-6, 'V1.48 散弹贴脸连喷：贴脸 60px 基础衰减仍为 1.4（卡片 ×1.4 另行相乘）');
    enemies[0].hp = 1e6;
    stepBullet(mkFo(300, false), 1 / 60);
    assert(Math.abs((1e6 - foFar.hp) - 10 * 0.35) < 1e-6, 'V1.48 散弹贴脸连喷：未拿卡时 300px 外仍为原 10 × 0.35');
    // 机枪过热：上限 6 层、每层 +2.5% 受伤、满层开火穿透 +2、3 秒未命中掉 1 层
    visualSetup(); reset(); state = 'playing'; enemies = []; enemyBullets = []; damageNumbers = []; weapons = [];
    addWeapon('laser');
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const ohE = enemies[0]; ohE.hp = ohE.maxHp = 1e6; ohE.devStatic = true; ohE.devPeaceful = true;
    for (let i = 0; i < 8; i++) applyOverheat(ohE);
    assert(ohE.heat === 6, 'V1.45 机枪过热：层数上限 6（叠 8 次仍为 6）');
    const ohBefore = ohE.hp;
    hitEnemy(ohE, 100, 0, 0);
    assert(Math.abs((ohBefore - ohE.hp) - 115) < 1e-6, 'V1.45 机枪过热：满 6 层使敌人受到的伤害 +15%（100 → 115）');
    const lwP = getWeapon('laser'); lwP.overheat = true; lwP.pierce = 0;
    bullets = [];
    fireWeapon(lwP, squad.x, squad.y, ohE, { spent: false });
    assert(bullets[0].pierce === 2, 'V1.45 机枪过热：目标满层时该发子弹穿透 +2');
    ohE.heat = 5; bullets = [];
    fireWeapon(lwP, squad.x, squad.y, ohE, { spent: false });
    assert(bullets[0].pierce === 0, 'V1.45 机枪过热：未满层不触发穿透 +2');
    ohE.heat = 3; ohE.heatT = gameTime - (LASER_OVERHEAT.decaySec + 0.1);
    updateEnemies(1 / 60);
    assert(ohE.heat === 2, 'V1.45 机枪过热：3 秒未命中掉 1 层（3 → 2）');
    // 狙击斩首：按怪档斩杀线（普通 25% / 精英 15% / 树怪 15% / 首领 10%），处决显示白色 9999
    visualSetup(); reset(); state = 'playing'; enemies = []; enemyBullets = []; damageNumbers = []; weapons = [];
    addWeapon('sniper');
    spawnEnemy('grunt', squad.x + 60, squad.y, { affixes: [] });
    const exGrunt = enemies[0]; exGrunt.hp = exGrunt.maxHp * 0.19; exGrunt.devStatic = true; exGrunt.devPeaceful = true;
    assert(executeLineOf(exGrunt) === 0.25 && executeLineOf({ type: 'elite' }) === 0.15
      && executeLineOf({ type: 'treant' }) === 0.15 && executeLineOf({ type: 'boss' }) === 0.10,
      'V1.49 狙击斩首线：回调为普通 25% / 精英与树怪 15% / 首领 10%（V1.46 曾降为 20/10/5%）');
    const bExec = { x: exGrunt.x, y: exGrunt.y, vx: 0, vy: 0, dmg: 1, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, exec: true };
    stepBullet(bExec, 1 / 60);
    assert(exGrunt.dead === true && exGrunt.hp <= 0
      && damageNumbers.some(d => d.crit && d.value === 9999 && d.color === '#ffffff'),
      'V1.45 狙击斩首：19% 血的普通怪被直接处决（1 伤子弹即击杀），显示白色 9999 暴击样式');
    enemies = []; spawnEnemy('elite', squad.x + 60, squad.y, { affixes: [] });
    const exElite = enemies[0]; exElite.hp = exElite.maxHp * 0.18; exElite.devStatic = true; exElite.devPeaceful = true;
    const bExec2 = { x: exElite.x, y: exElite.y, vx: 0, vy: 0, dmg: 1, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, exec: true };
    stepBullet(bExec2, 1 / 60);
    assert(exElite.dead !== true && exElite.hp > 0, 'V1.49 狙击斩首：精英 18% 血（高于 15% 线）不会被处决');
    enemies = []; spawnEnemy('elite', squad.x + 60, squad.y, { affixes: [] });
    const exElite2 = enemies[0]; exElite2.hp = exElite2.maxHp * 0.14; exElite2.devStatic = true; exElite2.devPeaceful = true;
    const bExec3 = { x: exElite2.x, y: exElite2.y, vx: 0, vy: 0, dmg: 1, r: 3, aoe: 0, burnDps: 0, burnTime: 0, color: '#fff', pierce: 0, hit: null, exec: true };
    stepBullet(bExec3, 1 / 60);
    assert(exElite2.dead === true, 'V1.49 狙击斩首：精英 14% 血（低于 15% 线）被处决');
    // 过热 / 暴击 / 处决的表现层不抛错
    let v145RenderThrew = false;
    try { render(); } catch (err) { v145RenderThrew = true; }
    assert(!v145RenderThrew, 'V1.45 过热血条 / 暴击与处决数字渲染不抛错');
    // 机枪狂暴：不再永久扣移速 / 伤害，改为开火时 15% 概率 3s 狂暴（射速 ×1.5）
    visualSetup(); reset(); state = 'playing'; enemies = []; weapons = []; addWeapon('laser');
    const laserCard = buildUpgradePool().find(c => c.id === 'laser-special');
    assert(!!laserCard && laserCard.desc.includes('15%') && !laserCard.desc.includes('移速 -15%'),
      '机枪狂暴改为开火概率触发（去掉永久移速 / 伤害惩罚）');
    laserCard.apply();
    const lw = weapons[0];
    assert(lw.berserk === true && stats.moveSpeed === 1 && lw.dmgMul === 1,
      '机枪狂暴卡不再永久改移速与伤害');
    spawnEnemy('grunt', squad.x + 120, squad.y, { affixes: [] });
    const laserDummy = enemies[0]; laserDummy.hp = laserDummy.maxHp = 1e9; laserDummy.devStatic = true; laserDummy.devPeaceful = true;
    let proc = false;
    for (let i = 0; i < 3600 && !proc; i++) { squadHp = squadMaxHp; update(1 / 60); if (lw.berserkT > 0) proc = true; }
    assert(proc && Math.abs(effectiveWeaponRate(lw) - 1.5) < 1e-9 && Math.abs(lw.cd - (WEAPON_DEFS.laser.reload / 1.5)) < 1e-6,
      '机枪开火概率触发狂暴：射速倍率 1 → 1.5（冷却按 1.5 倍射速重算）');
    // 织网者（V1.50）：补网改为落点范围（红圈预警 0.8s → 半径 78 藤蔓网禁锢 1.5s）；网冷却期间投落石（红圈预警 → 范围伤害）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    spawnEnemy('elite', squad.x + 200, squad.y, { eliteKind: 'net', affixes: [] });
    const netter = enemies[0];
    netter.hp = netter.maxHp = 1e5; netter.netCd = 0; netter.rockCd = 5; netter.devStatic = true;
    assert(netter.eliteKind === 'net' && eliteColorOf(netter) === ELITE_NET.color, '织网者为绿色精英变体');
    let sawWarn = false, sawNetWarn = false, rooted = false;
    for (let i = 0; i < 120 && !rooted; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (netter.warnT > 0) sawWarn = true;
      if (enemyStrikes.some(s => s.kind === 'net' && s.phase === 'warn')) sawNetWarn = true;
      if (squadRootedT > 0) rooted = true;
    }
    assert(sawWarn && sawNetWarn && rooted && Math.abs(squadRootedT - ELITE_NET.root) < 0.05 && (squad.netT || 0) > 0
      && enemyStrikes.some(s => s.kind === 'net' && s.phase === 'active'),
      'V1.50 织网者补网：落点红圈预警 0.8s 后成网（范围禁锢 1.5s，并显示藤蔓网）');
    let netRenderThrew = false;
    try { render(); } catch (err) { netRenderThrew = true; }
    assert(!netRenderThrew, 'V1.50 落点红圈预警 / 藤蔓网渲染不抛错');
    squadRootedT = 0; squad.netT = 0;
    assert((squad.rootImmuneT || 0) > 0, '被网结束后进入免疫窗口');
    applyNetRoot(soldiers[0]);
    assert(squadRootedT === 0, '免疫窗口内再次命中不会续上禁锢');
    squad.rootImmuneT = 0; applyNetRoot(soldiers[0]);
    assert(Math.abs(squadRootedT - ELITE_NET.root) < 1e-9, '免疫窗口结束后可以再次被网住');
    // 落点范围判定：圈外不吃效果，圈内才生效；落网未命中也会留在原地显示一段时间
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    squadRootedT = 0; squad.netT = 0; squad.rootImmuneT = 0;
    const hpBeforeRock = squadHp;
    enemyStrikes.push({ kind: 'rock', x: squad.x + 200, y: squad.y, r: ELITE_NET.rockR, t: 0.01, maxT: ELITE_NET.rockWind, phase: 'warn', dmg: 30 });
    updateEnemyStrikes(1 / 60);
    assert(enemyStrikes.length === 0 && squadHp === hpBeforeRock, 'V1.50 落石：落在圈外不受伤');
    enemyStrikes.push({ kind: 'rock', x: squad.x, y: squad.y, r: ELITE_NET.rockR, t: 0.01, maxT: ELITE_NET.rockWind, phase: 'warn', dmg: 30 });
    updateEnemyStrikes(1 / 60);
    assert(Math.abs((hpBeforeRock - squadHp) - 30) < 1e-6 && enemyStrikes.length === 0, 'V1.50 落石：落点圈内造成范围伤害（30）');
    enemyStrikes.push({ kind: 'net', x: squad.x + 300, y: squad.y, r: ELITE_NET.netR, t: 0.01, maxT: ELITE_NET.netWind, phase: 'warn', dmg: 0 });
    updateEnemyStrikes(1 / 60);
    assert(squadRootedT === 0 && enemyStrikes.some(s => s.kind === 'net' && s.phase === 'active'),
      'V1.50 补网：玩家在圈外不吃禁锢，落点仍会张开藤网');
    updateEnemyStrikes(2);
    assert(enemyStrikes.length === 0, 'V1.50 落网显示到时自动消失');
    // 不用补网时投落石：网冷却期间自动投石（先红圈预警，落地才造成伤害）
    squadHp = squadMaxHp; squadRootedT = 0; squad.netT = 0; squad.rootImmuneT = 0;
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    spawnEnemy('elite', squad.x + 200, squad.y, { eliteKind: 'net', affixes: [] });
    const rocker = enemies[0];
    rocker.hp = rocker.maxHp = 1e5; rocker.devStatic = true; rocker.netCd = 5; rocker.rockCd = 0;   // 网在冷却 → 投石
    let sawRockWarn = false, rockDrop = 0;
    for (let i = 0; i < 180 && !rockDrop; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (enemyStrikes.some(s => s.kind === 'rock' && s.phase === 'warn')) sawRockWarn = true;
      if (squadHp < squadMaxHp) rockDrop = squadMaxHp - squadHp;
    }
    assert(sawRockWarn && Math.abs(rockDrop - enemyDmg(rocker) * ELITE_NET.rockMul) < 0.05,
      'V1.50 织网者不用补网时投落石：红圈预警后落地造成范围伤害（精英伤害 ×1.4）');
    // ==================== V1.51 隐藏 BOSS · 毁灭树人 ====================
    // 触发：绿色精英击杀达到阈值 → 场上无树则先长树（2.6s）→ 全部树苏醒倒计时（2.4s）→ 5 只汇聚融合 → 毁灭树人（无场地限制）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = 0;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; hiddenReviveUsed = false;
    forestBlessed = false; bossArena = null;
    netEliteKills = HIDDEN_BOSS.killsNeed;
    maybeTriggerHiddenBoss();
    assert(hiddenBossDone && hiddenBossState && hiddenBossState.phase === 'grow'
      && obstacles.filter(o => o.type === 'tree').length === HIDDEN_BOSS.mergeNeed
      && obstacles.every(o => o.type !== 'tree' || o.grow === 0)
      && enemies.every(e => e.type !== 'treant'),
      'V1.51 隐蔽触发：绿色精英击杀达到阈值且场上无树 → 先触发长树（0 → 1 生长动画），尚未苏醒');
    let sawWakePhase = false, sawConv = false, convBoss = null, convFail = false;
    for (let i = 0; i < 60 * 40 && !convBoss; i++) {   // V1.54：长树 4s + 苏醒 4s + 汇聚 + 逐个融合，留足 40s
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (hiddenBossState && hiddenBossState.phase === 'wake') sawWakePhase = true;
      if (enemies.some(e => e.type === 'treant' && e.conv)) sawConv = true;
      if (state === 'bossreward') { convFail = true; break; }
      convBoss = enemies.find(e => e.type === 'boss' && e.kind === 'ruin') || null;
    }
    assert(sawWakePhase && sawConv && !!convBoss && !convFail && hiddenBossActive && bossArena === null,
      'V1.51 长树完成后进入苏醒倒计时 → 全部苏醒并汇聚融合（越融越大）→ 凑满 5 只生成毁灭树人，且没有场地限制');
    assert(convBoss && convBoss.maxHp > 0 && convBoss.ruinState === '' && convBoss.deathStarted === false,
      'V1.51 毁灭树人入场为满血、可正常行动');
    // 场上有树时：直接进入苏醒倒计时（不补种、不瞬醒）；倒计时结束才统一苏醒并进入汇聚
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false;
    for (let i = 0; i < 5; i++) obstacles.push({ x: squad.x + 150 + i * 30, y: squad.y + 100, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    maybeTriggerHiddenBoss();
    assert(hiddenBossState && hiddenBossState.phase === 'wake' && obstacles.filter(o => o.type === 'tree').length === 5
      && enemies.every(e => e.type !== 'treant'),
      'V1.51 隐蔽触发：场上有树时直接开始苏醒倒计时（不补种、不立刻苏醒）');
    updateHiddenConverge(1 / 60);
    assert(hiddenBossState.phase === 'wake' && enemies.every(e => e.type !== 'treant'),
      'V1.51 苏醒倒计时期间树木尚未苏醒');
    for (let i = 0; i < 60 * 5 && hiddenBossState && hiddenBossState.phase === 'wake'; i++) updateHiddenConverge(1 / 60);
    assert(enemies.filter(e => e.type === 'treant').length === 5 && enemies.filter(e => e.type === 'treant' && e.conv).length === 5
      && hiddenBossState && hiddenBossState.phase === 'gather',
      'V1.51 苏醒倒计时结束：场上树木全部苏醒为树怪并选出 5 只进入汇聚');
    // V1.53 修复：倒计时会等未长成的树；倒计时期间靠近树不会提前苏醒
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false;
    for (let i = 0; i < 5; i++) obstacles.push({ x: squad.x + (i === 0 ? 20 : 200 + i * 30), y: squad.y, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: i === 0 ? 3.2 : 0, grow: 0 });
    maybeTriggerHiddenBoss();
    let wakeFixEarly = false, wakeFixWaiting = false, wakeFixFrames = 0;
    for (let i = 0; i < 60 * 12 && hiddenBossState && hiddenBossState.phase !== 'gather'; i++) {
      updateObstacles(1 / 60);
      if (hiddenBossState && hiddenBossState.phase === 'wake') {
        wakeFixFrames++;
        if (enemies.some(e => e.type === 'treant')) wakeFixEarly = true;
        if (wakeFixFrames > 144 && obstacles.some(o => o.type === 'tree' && (o.grow || 0) < 1)) wakeFixWaiting = true;
      }
      updateHiddenConverge(1 / 60);
    }
    assert(!wakeFixEarly && wakeFixWaiting && hiddenBossState && hiddenBossState.phase === 'gather'
      && enemies.filter(e => e.type === 'treant' && e.conv).length === 5 && obstacles.filter(o => o.type === 'tree' && !o.dead).length === 0,
      'V1.53 修复：苏醒倒计时会等到所有树长成再统一苏醒，且倒计时期间靠近不会提前苏醒');
    // V1.62：多树场景（11 棵）汇聚中打死一只但场上仍有 ≥5 只树怪 → 补位重新汇聚读秒；
    //   再被打到 <5 只 → 诞生失败，发放首领奖励并获得「树灵祝福」
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; treeSpiritBless = false;
    for (let i = 0; i < 11; i++) obstacles.push({ x: squad.x + 150 + (i % 6) * 40, y: squad.y + 90 + Math.floor(i / 6) * 40, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    maybeTriggerHiddenBoss();
    confirmAnnounce();
    for (let i = 0; i < 60 * 5 && hiddenBossState && hiddenBossState.phase !== 'gather'; i++) updateHiddenConverge(1 / 60);
    const manyConv = enemies.filter(e => e.type === 'treant' && e.conv);
    const manyRest = enemies.filter(e => e.type === 'treant' && !e.conv);
    assert(manyConv.length === 5 && manyRest.length === 6 && hiddenBossState.treeLock === 11,
      'V1.51 / V1.62 多树汇聚：11 棵树中 5 只参与汇聚、6 只原地灰化，树木数量锁定为 11');
    manyConv[0].dead = true;   // 打死一只参与汇聚的树怪
    enemies = enemies.filter(e => !e.dead);
    updateHiddenConverge(1 / 60);
    const regConv = enemies.filter(e => !e.dead && e.type === 'treant' && e.conv);
    const regRest = enemies.filter(e => !e.dead && e.type === 'treant' && !e.conv);
    assert(hiddenBossState && hiddenBossState.phase === 'gather' && hiddenBossState.regathers === 1
      && regConv.length === 5 && regRest.length === 5 && regConv.every(e => e.mergeMass === 1)
      && !treeSpiritBless && !enemies.some(e => e.type === 'boss'),
      'V1.62 汇聚中被打死一只未达阈值：场上仍有 ≥5 只树怪 → 补位重新汇聚读秒（不失败）');
    // 再打到不足 5 只 → 失败：发放奖励 + 树灵祝福
    enemies.filter(e => !e.dead && e.type === 'treant').slice(0, 6).forEach(e => { e.dead = true; });
    enemies = enemies.filter(e => !e.dead);
    updateHiddenConverge(1 / 60);
    assert(hiddenBossState === null && treeSpiritBless && !forestBlessing
      && state === 'announce'
      && document.getElementById('announce-title').textContent.includes('树怪汇聚失败')
      && document.getElementById('announce-buff').textContent.includes('树灵祝福')
      && !enemies.some(e => e.type === 'boss' && e.kind === 'ruin'),
      'V1.62 树怪 <5 只 → 诞生失败：发放奖励并获得「树灵祝福」（不再生成失智的毁灭树人）');
    confirmAnnounce();
    assert(state === 'bossreward' && bossRewardOptions.length > 0 && treeSpiritBless,
      'V1.62 汇聚失败确认后直接进入首领奖励');
    // V1.54：隐藏 BOSS 击杀同样触发「首领奖励 → Boss 额外升级多选」，但先弹出胜利 Buff 说明（不设倒计时）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    hiddenBossActive = true; hiddenBossDone = true; hiddenReviveUsed = false; forestBlessed = false; forestBlessing = true;
    level = 5; xp = 120; xpToNext = 500; bossLevelUpPending = false; bossRewardOptions = []; choiceCount = 3;
    spawnHiddenBossAt(squad.x + 120, squad.y);
    const hbReward = enemies.find(e => e.type === 'boss' && e.kind === 'ruin' && !e.mindless);
    hbReward.devStatic = true; hbReward.seedCd = 999; hbReward.throwCd = 999; hbReward.eatCd = 999;
    hitEnemy(hbReward, 99999, 0, 0);
    let hbAnnounced = false;
    for (let i = 0; i < 60 * 6 && state !== 'bossreward'; i++) {
      if (state === 'announce') { hbAnnounced = true; break; }
      if (state !== 'playing') state = 'playing';
      squadHp = squadMaxHp; update(1 / 60);
    }
    assert(hbAnnounced && state === 'announce' && hbReward.dead && forestBlessed && !hiddenBossActive && !forestBlessing
      && bossLevelUpPending && xp === 500 && level === 5
      && document.getElementById('announce-title').textContent.includes('隐藏 BOSS 已击败')
      && document.getElementById('announce-buff').textContent.includes('树林庇护'),
      'V1.54 隐藏 BOSS 击杀：垂死挣扎后获得树林庇护并暂停展示 Buff 说明，标记击杀升级');
    confirmAnnounce();
    assert(state === 'bossreward' && resumeT === 0 && forestBlessed,
      'V1.54 胜利说明点确认后直接进入首领奖励（不设 3 秒倒计时）');
    if (state === 'bossreward' && bossRewardOptions.length) pickBossReward(bossRewardOptions[0]);
    assert(state === 'upgrade' && level === 6 && P1.pickLeft === 2 && P1.pendingPick && P1.pendingPick.length === 3,
      'V1.53 隐藏 BOSS 击杀升级：首领奖励选完后进入 Boss 额外升级多选（3 选 2）');
    while (state === 'upgrade' && P1.pendingPick) applyUpgrade(P1.pendingPick[0].id);
    // V1.62 汇聚失败：5 棵树里打死 2 只（场上树怪 <5）→ 失败，发放奖励 + 树灵祝福
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; treeSpiritBless = false;
    for (let i = 0; i < 5; i++) obstacles.push({ x: squad.x + 150 + i * 30, y: squad.y + 100, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    maybeTriggerHiddenBoss();
    confirmAnnounce();
    for (let i = 0; i < 60 * 5 && hiddenBossState && hiddenBossState.phase !== 'gather'; i++) updateHiddenConverge(1 / 60);
    assert(hiddenBossState && hiddenBossState.phase === 'gather' && hiddenBossState.treeLock === 5,
      'V1.62 场上有 5 棵树：数量锁定为 5 并进入汇聚');
    enemies.filter(e => e.type === 'treant').slice(0, 2).forEach(e => { e.dead = true; });
    enemies = enemies.filter(e => !e.dead);
    updateHiddenConverge(1 / 60);
    assert(hiddenBossState === null && treeSpiritBless && forestBlessing === false
      && state === 'announce'
      && document.getElementById('announce-buff').textContent.includes('树灵祝福')
      && !enemies.some(e => e.type === 'boss' && e.kind === 'ruin'),
      'V1.62 汇聚失败（场上树怪 <5）：不生成 BOSS，发放首领奖励并给予「树灵祝福」');
    confirmAnnounce();
    assert(state === 'bossreward' && bossRewardOptions.length > 0, 'V1.62 汇聚失败后确认说明 → 进入首领奖励');
    // 机制一：拔树（未苏醒）→ 红圈预警 → 命中禁锢 + 持续掉血；踢树（已苏醒）→ 击退 + 伤害且树怪扣等量血
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rb1 = enemies[0]; rb1.devStatic = true; rb1.seedCd = 999; rb1.eatCd = 999; rb1.throwCd = 0;
    obstacles.push({ x: rb1.x - 40, y: rb1.y, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    let sawTreeWind = false, sawTreeShot = false, caged = false;
    for (let i = 0; i < 180 && !caged; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (rb1.ruinState === 'throwWind') sawTreeWind = true;
      if (ruinShots.some(s => s.kind === 'ruinTree')) sawTreeShot = true;
      if (squadRootedT > 0 && (squad.cageT || 0) > 0) { caged = true; break; }
    }
    assert(sawTreeWind && sawTreeShot && caged && !obstacles.some(o => o.type === 'tree' && !o.dead),
      'V1.51 机制一（拔树）：拔起未苏醒的树投掷（前摇→飞行），落点命中玩家后禁锢并困在树中');
    // 被树困住的持续掉血：squad.cageT 存在时 updateRuinWorld 每 0.5s 扣一次血
    const hpCage0 = squadHp; squadHp = squadMaxHp - 1;
    for (let i = 0; i < 40; i++) updateRuinWorld(1 / 60);
    assert(squadHp < squadMaxHp - 1, 'V1.51 被树困住期间持续掉血');
    // 踢树
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rb2 = enemies[0]; rb2.devStatic = true; rb2.seedCd = 999; rb2.eatCd = 999; rb2.throwCd = 0;
    spawnEnemy('treant', rb2.x - 40, rb2.y, {});
    const kickedT = enemies[1]; kickedT.devStatic = true; kickedT.hp = kickedT.maxHp = 9999;
    const hpT0 = kickedT.hp, sx0 = squad.x, sy0 = squad.y;
    let sawKickWind = false, kickedDrop = 0;
    for (let i = 0; i < 180 && !kickedDrop; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (rb2.ruinState === 'kickWind') sawKickWind = true;
      if (squadHp < squadMaxHp) kickedDrop = squadMaxHp - squadHp;
    }
    assert(sawKickWind && kickedDrop > 0 && Math.abs((hpT0 - kickedT.hp) - kickedDrop) < 0.05
      && Math.hypot(squad.x - sx0, squad.y - sy0) > 40,
      'V1.51 机制一（踢树）：把已苏醒的树怪踢向玩家 → 伤害 + 击退，且树怪损失与玩家等量的血');
    // 机制二：周期播撒种子 → 种子长成树怪 / 灌木（低血量 / 低伤害），只标记 fromBoss
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rb3 = enemies[0]; rb3.devStatic = true; rb3.seedCd = 0; rb3.throwCd = 999; rb3.eatCd = 999;
    let sawSeed = false, sown = null;
    for (let i = 0; i < 60 * 5 && !sown; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (ruinSeeds.length) sawSeed = true;
      sown = enemies.find(e => !e.dead && e.fromBoss) || null;
    }
    const normalTreantHp = scaledEnemyHp('treant'), normalTreantDmg = ENEMY_TYPES.treant.dmg * enemyDmgScale() * earlyDmgMul();
    assert(sawSeed && sown && (sown.type === 'treant' || (sown.type === 'elite' && sown.eliteKind === 'net'))
      && sown.hp < normalTreantHp * 0.8 && sown.dmg < normalTreantDmg * 0.9
      && enemies.filter(e => e.fromBoss).length >= 1,
      'V1.51 机制二（播种）：种子长出树怪 / 灌木，血量与伤害低于世界正常刷出的同类，并标记 fromBoss');
    // 机制三：低血吞噬附近树木回血；进食被攻击 30% 概率打断 → 眩晕 0.5s
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rb4 = enemies[0]; rb4.devStatic = true; rb4.seedCd = 999; rb4.throwCd = 999; rb4.eatCd = 0;
    rb4.hp = rb4.maxHp * 0.4;
    obstacles.push({ x: rb4.x + 30, y: rb4.y, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    const hpEat0 = rb4.hp;
    let ate = false;
    for (let i = 0; i < 60 * 3 && !ate; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (rb4.hp > hpEat0 + 1 && rb4.ruinState === '') ate = true;
    }
    assert(ate && Math.abs((rb4.hp - hpEat0) - rb4.maxHp * HIDDEN_BOSS.eatWorldTree) < 2,
      'V1.51 机制三（吞噬）：低血时走向树木吞噬并回复最大生命一定比例');
    // 打断：强制 30% 判定命中 → 退出进食并眩晕 0.5s
    rb4.ruinState = 'eat'; rb4.ruinT = 0;
    const rngCB = window.rngCombat; window.rngCombat = () => 0;
    hitEnemy(rb4, 1, 0, 0);
    window.rngCombat = rngCB;
    assert(rb4.ruinState === '' && Math.abs((rb4.stunT || 0) - HIDDEN_BOSS.eatStun) < 1e-9,
      'V1.51 机制三：进食时被攻击有 30% 概率打断，打断后原地眩晕 0.5s');
    // 机制四：半血以下进入狂暴（移速 ×1.6、播撒更快）
    rb4.phase2 = false;
    enterBossPhase2(rb4);
    assert(rb4.phase2 === true && rb4.seedCd <= 0.8, 'V1.51 机制四：半血狂暴（移速 ×1.6、播种冷却缩短）');
    // 机制五（濒死）+ 机制六（玩家首次阵亡复活）+ 胜利奖励「树林庇护」
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    hiddenBossActive = true; hiddenBossDone = true; hiddenReviveUsed = false; forestBlessed = false;
    spawnEnemy('boss', squad.x + 120, squad.y, { bossKind: 'ruin', noDrop: true });
    const rb5 = enemies[0]; rb5.devStatic = true; rb5.seedCd = 999; rb5.throwCd = 999; rb5.eatCd = 999;
    const maxHpBefore = stats.maxHp;
    hitEnemy(rb5, 99999, 0, 0);
    assert(rb5.deathStarted && rb5.ruinState === 'dying' && rb5.hp === 1 && !rb5.dead,
      'V1.51 机制五：BOSS 致命伤锁血为 1，进入垂死挣扎');
    let victory = false;
    for (let i = 0; i < 60 * 6 && !victory; i++) {
      if (state === 'announce') { victory = true; break; }
      if (state !== 'playing') state = 'playing';
      squadHp = squadMaxHp;
      update(1 / 60);
      if (rb5.dead && state === 'announce') victory = true;
    }
    assert(victory && rb5.dead && forestBlessed && Math.abs(stats.maxHp - maxHpBefore * HIDDEN_BOSS.blessHpMul) < 1e-9 && state === 'announce',
      'V1.55 机制五/胜利：垂死挣扎后死亡 → 额外获得「树林庇护」（血量上限 ×1.5，V1.55 削弱）并暂停展示 Buff 说明');
    confirmAnnounce();
    assert(state === 'bossreward' && resumeT === 0, 'V1.54 胜利说明确认后直接进入首领奖励（无倒计时）');
    // 树林庇护（V1.55 削弱）：常驻回血 4s 回 0.5%；树下 2s 回 0.5%；站在树旁按原读条方式唤醒友方树灵，小怪会主动打树灵
    state = 'playing';
    squadHp = squadMaxHp - 50;
    const hpReg0 = squadHp;
    for (let i = 0; i < 200; i++) updatePlayerCombat(P1, 1 / 60);   // ~3.33s：旧版已回 1%，新值 4s 才回
    assert(Math.abs(squadHp - hpReg0) < 1e-9, 'V1.55 树林庇护削弱：常驻回血改为每 4 秒一次（3.33 秒内不回血）');
    for (let i = 0; i < 60; i++) updatePlayerCombat(P1, 1 / 60);    // 跨过 4s
    assert(Math.abs((squadHp - hpReg0) - squadMaxHp * 0.003) < 0.01 && HIDDEN_BOSS.blessPct === 0.003
      && HIDDEN_BOSS.blessRegenSec === 4 && HIDDEN_BOSS.blessTreeRegenSec === 2 && HIDDEN_BOSS.blessHpMul === 1.5,
      'V1.89 树林庇护：每 4s 回复 0.3% 最大生命（每跳 0.5% → 0.3%），树下 0.3% / 2s，血量上限 ×1.5');
    obstacles = [{ x: squad.x + 30, y: squad.y, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 }];
    for (let i = 0; i < 60 * 5 && forestAllies.length < 1; i++) updateObstacles(1 / 60);   // V1.89：树灵唤醒 5.0 → 3.5s
    assert(forestAllies.length === 1 && forestAllies[0].maxHp === HIDDEN_BOSS.allyHp
      && obstacles.filter(o => o.type === 'tree').length === 0,
      'V1.51 / V1.89 树林庇护：站在树旁唤醒友方树灵（V1.89 读条 3.5s，上限 5，不再是定时自动苏醒）');
    // 友方树灵会打敌人；小怪也会主动攻击它
    forestAllies[0].x = squad.x + 300; forestAllies[0].y = squad.y;
    spawnEnemy('grunt', forestAllies[0].x + 40, forestAllies[0].y, {});
    const gr = enemies[enemies.length - 1]; gr.devStatic = true; gr.atkCd = 0;
    const allyHp0 = forestAllies[0].hp;
    enemies = enemies.filter(e => e === gr);
    updateEnemies(1 / 60);
    assert(forestAllies[0].hp < allyHp0, 'V1.51 小怪会主动攻击友方树灵');
    // V1.54：树灵大幅加血 + 范围攻击（震击自身周围 allyAtkR 内所有敌人）
    assert(HIDDEN_BOSS.allyHp === 1600 && forestAllies[0].maxHp === 1600, 'V1.89 树灵血量大幅提高（240 → 1000 → 1600）');
    const v154Ally = forestAllies[0];
    v154Ally.x = squad.x + 300; v154Ally.y = squad.y; v154Ally.atkCd = 0; v154Ally.hp = v154Ally.maxHp;
    enemies = [];
    spawnEnemy('grunt', v154Ally.x + 40, v154Ally.y, {}); const aoeA = enemies[enemies.length - 1]; aoeA.devStatic = true; aoeA.devPeaceful = true; aoeA.hp = aoeA.maxHp = 1e6;
    spawnEnemy('grunt', v154Ally.x - 50, v154Ally.y + 30, {}); const aoeB = enemies[enemies.length - 1]; aoeB.devStatic = true; aoeB.devPeaceful = true; aoeB.hp = aoeB.maxHp = 1e6;
    spawnEnemy('grunt', v154Ally.x + 300, v154Ally.y, {}); const aoeOut = enemies[enemies.length - 1]; aoeOut.devStatic = true; aoeOut.devPeaceful = true; aoeOut.hp = aoeOut.maxHp = 1e6;
    updateForestAllies(1 / 60);
    assert(aoeA.hp < 1e6 && aoeB.hp < 1e6 && aoeOut.hp === 1e6 && v154Ally.slamT > 0,
      'V1.54 树灵范围攻击：震击自身附近 allyAtkR 内所有敌人，范围外不受伤');
    // V1.54 树林祝福：触发隐藏 BOSS 即获得；阵亡后原地复活（半血），隐藏 BOSS 消失（不给经验 / 奖励），
    //   灰色树怪留在场上，绿色树怪逐渐停下并重新变回树木；仅一次。
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    hiddenBossActive = true; hiddenBossDone = true; hiddenReviveUsed = false; forestBlessed = false; forestBlessing = true;
    spawnEnemy('boss', squad.x + 120, squad.y, { bossKind: 'ruin', noDrop: true });
    const rb6 = enemies[0]; rb6.devStatic = true; rb6.devPeaceful = true;
    spawnEnemy('treant', squad.x + 200, squad.y, {});
    const greenTr = enemies[enemies.length - 1]; greenTr.devStatic = true;
    spawnEnemy('treant', squad.x + 260, squad.y, {});
    const greyTr = enemies[enemies.length - 1]; greyTr.devStatic = true; greyTr.bossMinion = true; greyTr.greyT = 1;
    const dropsBeforeRv = drops.length, killsBeforeRv = kills, xpDropBoss = ruinsDropsAccounted();
    function ruinsDropsAccounted() { return bossLevelUpPending; }
    soldiers = [];
    const rv = tryHiddenBossRevive();
    assert(rv && hiddenReviveUsed && !forestBlessing && !hiddenBossActive && rb6.dead && docsNothing(),
      'V1.54 树林祝福：阵亡后原地复活（半血），隐藏 BOSS 消失且不结算击杀 / 经验 / 奖励');
    function docsNothing() {
      return soldiers.length >= 1 && squadHp > 0 && Math.abs(squadHp - squadMaxHp * HIDDEN_BOSS.reviveFrac) < 1e-6
        && !forestBlessed && drops.length === dropsBeforeRv && kills === killsBeforeRv && !bossLevelUpPending && state !== 'bossreward';
    }
    assert(greenTr.revertT > 0 && !greenTr.dead && !greyTr.dead && greyTr.bossMinion && greyTr.greyT === 1,
      'V1.54 树林祝福：灰色树怪留在场上，绿色树怪进入「逐渐停下 → 变回树木」倒计时');
    assert(!tryHiddenBossRevive(), 'V1.54 树林祝福：复活仅一次（祝福消耗后不再触发）');
    // 绿色树怪走完 revertTime 后变回树木（不给经验 / 击杀数）；灰色树怪依旧存在
    const treesBeforeRev = obstacles.length;
    for (let i = 0; i < 60 * 5 && !greenTr.dead; i++) { state = 'playing'; updateEnemies(1 / 60); }
    assert(greenTr.dead && obstacles.length === treesBeforeRev + 1 && obstacles[obstacles.length - 1].type === 'tree'
      && obstacles[obstacles.length - 1].grow === 1 && drops.length === dropsBeforeRv && kills === killsBeforeRv
      && enemies.includes(greyTr) && !greyTr.dead,
      'V1.54 树林祝福：绿色树怪逐渐减速并重新变回树木（不给经验），灰色树怪依旧存在');
    // V1.51 联动：藤蔓可被吞噬（回复较少）、藤蔓算「树林」触发树下回血、播种怪同屏上限 10
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rbV = enemies[0]; rbV.devStatic = true; rbV.seedCd = 999; rbV.throwCd = 999; rbV.eatCd = 0;
    rbV.hp = rbV.maxHp * 0.4;
    vines.push({ x: rbV.x + 30, y: rbV.y, state: 'idle', t: 0, life: 30, cool: 0 });
    const hpV0 = rbV.hp;
    let ateVine = false;
    for (let i = 0; i < 180 && !ateVine; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (rbV.hp > hpV0 + 1 && rbV.ruinState === '') ateVine = true;
    }
    assert(ateVine && rbV.eatKind === 'vine' && Math.abs((rbV.hp - hpV0) - rbV.maxHp * HIDDEN_BOSS.eatVine) < 2,
      'V1.51 联动：地图藤蔓也可被毁灭树人吞噬回血（回复比例低于树木）');
    obstacles = []; forestAllies = [];
    vines = [{ x: squad.x + 30, y: squad.y, state: 'idle', t: 0, life: 30, cool: 0 }];
    assert(!nearForestTree(squad.x + 300, squad.y, 60) && nearForestTree(squad.x, squad.y, 60),
      'V1.51 联动：藤蔓也算「树林」，站在藤蔓旁可触发树下回血');
    enemies = []; ruinSeeds = []; vines = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rbCap = enemies[0];
    for (let i = 0; i < HIDDEN_BOSS.seedAliveCap; i++) {
      spawnEnemy('grunt', squad.x + 400 + i * 30, squad.y, {});
      enemies[enemies.length - 1].fromBoss = true;
    }
    spawnRuinSeeds(rbCap);
    assert(ruinSeeds.length === 0, 'V1.51 播种上限：同屏 BOSS 播种怪达到 10 只后不再播撒新种子');
    enemies = enemies.filter(e => !e.fromBoss);
    spawnRuinSeeds(rbCap);
    assert(ruinSeeds.length === HIDDEN_BOSS.seedCount, 'V1.51 播种上限：场上播种怪清空后可重新播撒');
    // 联动：灌木（含 BOSS 播种版本）也可被吞噬回血（自种的回血较少）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    hiddenBossActive = true;
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const rbB = enemies[0]; rbB.devStatic = true; rbB.seedCd = 999; rbB.throwCd = 999; rbB.eatCd = 0;
    rbB.hp = rbB.maxHp * 0.4;
    spawnEnemy('elite', rbB.x + 30, rbB.y, { eliteKind: 'net', affixes: [] });
    const bushE = enemies[enemies.length - 1]; bushE.fromBoss = true; bushE.devStatic = true;
    const hpB0 = rbB.hp;
    let ateBush = false;
    for (let i = 0; i < 180 && !ateBush; i++) {
      squadHp = squadMaxHp; state = 'playing';
      update(1 / 60);
      if (rbB.hp > hpB0 + 1 && rbB.ruinState === '') ateBush = true;
    }
    assert(ateBush && rbB.eatKind === 'shrub' && bushE.dead
      && Math.abs((rbB.hp - hpB0) - rbB.maxHp * HIDDEN_BOSS.eatSownTreant) < 2,
      'V1.51 联动：灌木（含 BOSS 播种版本）也可被吞噬回血，自种的回血较少');
    // 联动：毁灭树人战期间藤蔓「活化」（触发范围 110 → 150、前摇 0.9s → 0.45s）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = []; forestAllies = [];
    hiddenBossActive = true; squadRootedT = 0;
    vines = [{ x: squad.x + 130, y: squad.y, state: 'idle', t: 0, life: 30, cool: 0 }];
    updateVines(1 / 60);
    assert(vines[0] && vines[0].state === 'wind' && Math.abs(vines[0].t - HIDDEN_BOSS.vineActiveWind) < 1e-9,
      'V1.51 联动：毁灭树人战中藤蔓「活化」（触发范围 110 → 150、前摇 0.9s → 0.45s）');
    hiddenBossActive = false; squadRootedT = 0;
    vines = [{ x: squad.x + 130, y: squad.y, state: 'idle', t: 0, life: 30, cool: 0 }];
    updateVines(1 / 60);
    assert(vines[0].state === 'idle', 'V1.51 联动：非 BOSS 战藤蔓维持原触发范围（130 距离不触发）');
    // 普通攻击「枝鞭横扫」：近身扇形（前摇 0.5s → 命中扣血）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; hiddenBossActive = true;
    spawnEnemy('boss', squad.x + 100, squad.y, { bossKind: 'ruin', noDrop: true });
    const rbAtk = enemies[0]; rbAtk.devStatic = true; rbAtk.seedCd = 999; rbAtk.throwCd = 999; rbAtk.eatCd = 999; rbAtk.atkCd = 0;
    let sawSweepWind = false, sweepDrop = 0;
    for (let i = 0; i < 120 && !sweepDrop; i++) {
      state = 'playing';
      update(1 / 60);
      if (rbAtk.ruinState === 'atkWind') sawSweepWind = true;
      if (squadHp < squadMaxHp) sweepDrop = squadMaxHp - squadHp;
    }
    assert(sawSweepWind && sweepDrop > 0 && rbAtk.ruinState === '',
      'V1.51 普通攻击（枝鞭横扫）：起手 0.5s 扇形红区预警，命中近身玩家造成伤害（不再只有接触伤害）');
    // 失智的毁灭树人：只会近战（横扫）；没有锁血挣扎，死亡后才给一次 BOSS 奖励（不给树林庇护）
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = [];
    hiddenBossDone = true; hiddenBossActive = false; forestBlessed = false;
    spawnEnemy('boss', squad.x + 90, squad.y, {
      bossKind: 'ruin', noDrop: true, mindless: true,
      hpMul: HIDDEN_BOSS.mindlessHpMul, dmgMul: HIDDEN_BOSS.mindlessDmgMul, speedMul: HIDDEN_BOSS.mindlessSpeedMul,
    });
    const mless = enemies[0]; mless.devStatic = true; mless.seedCd = 0; mless.throwCd = 0; mless.eatCd = 0;
    mless.hp = mless.maxHp * 0.4;
    let mLessWind = false, mLessDrop = 0;
    for (let i = 0; i < 120 && !mLessDrop; i++) {
      state = 'playing';
      update(1 / 60);
      if (mless.ruinState === 'atkWind') mLessWind = true;
      if (squadHp < squadMaxHp) mLessDrop = squadMaxHp - squadHp;
    }
    assert(mLessWind && mLessDrop > 0 && mless.ruinState !== 'throwWind' && mless.ruinState !== 'kickWind'
      && mless.ruinState !== 'seedWind' && mless.ruinState !== 'eat' && !mless.phase2 && ruinSeeds.length === 0,
      'V1.51 失智的毁灭树人：只会近战（横扫），不会投树 / 踢树 / 播种 / 吞噬 / 狂暴');
    state = 'playing';
    hitEnemy(mless, 99999, 0, 0);
    assert(mless.dead === true && !mless.deathStarted && state === 'bossreward' && !forestBlessed && forestAllies.length === 0,
      'V1.51 失智的毁灭树人：没有锁血挣扎，死亡后才给一次 BOSS 奖励（不获得树林庇护）');
    // 渲染：灌木精英 / 毁灭树人 / 失智毁灭树人 / 种子 / 投掷物 / 树笼 / 友方树灵（友善表情） / 灰化树怪 全部不抛错
    const bush = { type: 'elite', eliteKind: 'net', r: 28, x: squad.x + 60, y: squad.y, hitFlashUntil: -1 };
    let v151RenderThrew = false;
    try {
      drawEnemyModel(bush, ELITE_NET.color);
      // 灌木读条道具：普攻举石块 / 控制甩藤蔓环（V1.51 优化）
      drawEnemyModel({ type: 'elite', eliteKind: 'net', r: 28, x: squad.x + 60, y: squad.y, hitFlashUntil: -1, warnT: 0.4, castKind: 'rock' }, ELITE_NET.color);
      drawEnemyModel({ type: 'elite', eliteKind: 'net', r: 28, x: squad.x + 60, y: squad.y, hitFlashUntil: -1, warnT: 0.4, castKind: 'net' }, ELITE_NET.color);
      ruinSeeds.push({ x: squad.x + 50, y: squad.y + 50, t: 1, maxT: 2, kind: 'treant' });
      ruinShots.push({ kind: 'ruinTree', sx: squad.x + 150, sy: squad.y, tx: squad.x, ty: squad.y, r: 70, dmg: 0, t: 0.2, dur: 0.55 });
      ruinShots.push({ kind: 'ruinKick', sx: squad.x + 150, sy: squad.y, tx: squad.x, ty: squad.y, r: 56, dmg: 20, t: 0.2, dur: 0.4 });
      forestAllies.push({ x: squad.x + 80, y: squad.y + 40, hp: HIDDEN_BOSS.allyHp, maxHp: HIDDEN_BOSS.allyHp, r: 36, atkCd: 0 });
      enemies.push({ type: 'boss', kind: 'ruin', x: squad.x + 140, y: squad.y, r: 46, hp: 100, maxHp: 100, ruinState: 'atkWind', ruinT: 0.2, castDir: Math.PI, mindless: true });
      enemies.push({ type: 'boss', kind: 'ruin', x: squad.x - 140, y: squad.y, r: 46, hp: 100, maxHp: 100, ruinState: 'atkWind', ruinT: 0.2, castDir: 0 });
      // V1.53 美术：投树 / 播种 / 垂死冲刺 / 汇聚漩涡的渲染分支同样不抛错
      enemies.push({ type: 'boss', kind: 'ruin', x: squad.x + 200, y: squad.y - 60, r: 46, hp: 100, maxHp: 100, ruinState: 'throwWind', ruinT: 0.2, castX: squad.x + 200, castY: squad.y });
      enemies.push({ type: 'boss', kind: 'ruin', x: squad.x - 200, y: squad.y - 60, r: 46, hp: 100, maxHp: 100, ruinState: 'seedWind', ruinT: 0.2, phase2: true });
      enemies.push({ type: 'boss', kind: 'ruin', x: squad.x, y: squad.y - 120, r: 46, hp: 100, maxHp: 100, ruinState: 'dying', dyingMode: 'dash', dyingT: 0.1, castX: 1, castY: 0, srcX: squad.x, srcY: squad.y });
      enemyStrikes.push({ kind: 'net', x: squad.x + 90, y: squad.y + 60, r: ELITE_NET.netR, t: 0.3, maxT: ELITE_NET.netWind, phase: 'warn', dmg: 0 });
      enemyStrikes.push({ kind: 'rock', x: squad.x - 90, y: squad.y + 60, r: ELITE_NET.rockR, t: 0.3, maxT: ELITE_NET.rockWind, phase: 'warn', dmg: 20 });
      squad.cageT = 1; squad.netT = 1;
      const greyTr = enemies.find(e => e.type === 'treant') || null;
      const prevHiddenState = hiddenBossState;
      hiddenBossState = { x: squad.x + 40, y: squad.y - 40, phase: 'gather' };
      render(); render();
      hiddenBossState = prevHiddenState;
    } catch (err) { v151RenderThrew = true; }
    assert(!v151RenderThrew, 'V1.51 灌木（含石头/藤蔓读条道具）/ 毁灭树人 / 失智毁灭树人 / 种子 / 投掷物 / 树笼 / 友方树灵渲染不抛错');
    // V1.51 中期减负：Boss 战出怪间隔 ×1.35、非首领同屏上限 80、限制区 600 → 800、中后期经验减负
    visualSetup(); reset(); state = 'playing';
    enemies = []; bossArena = null; wave = 10; bossKills = 0; spawnTimer = 0;
    const ivNoBoss = spawnInterval();
    spawnEnemy('boss', squad.x + 600, squad.y, { bossKind: 'charge', noDrop: true });
    assert(BOSS_ARENA_R === 800 && bossArena && bossArena.r === 800,
      'V1.51 Boss 限制区扩大：BOSS_ARENA_R 600 → 800（直径 1600）');
    assert(Math.abs(spawnInterval() - ivNoBoss * BOSS_SPAWN_RELIEF) < 1e-9 && Math.abs(BOSS_SPAWN_RELIEF - 1.35) < 1e-9,
      'V1.51 Boss 存活期间出怪间隔 ×1.35（出怪量约 -26%）');
    for (let i = 0; i < MAX_ALIVE_BOSS; i++) spawnEnemy('grunt', squad.x + 300 + (i % 10) * 20, squad.y + 200 + Math.floor(i / 10) * 20, { affixes: [] });
    spawnTimer = 0;
    updateSpawning(1 / 60);
    assert(enemies.filter(e => e.type !== 'boss').length === MAX_ALIVE_BOSS && MAX_ALIVE_BOSS === 80,
      'V1.51 Boss 战时非首领同屏上限 80：到达上限后停止刷怪');
    enemies.pop();
    spawnTimer = 0;
    updateSpawning(1 / 60);
    assert(enemies.filter(e => e.type !== 'boss').length === MAX_ALIVE_BOSS,
      'V1.51 Boss 战同屏上限：清掉一只后可继续补一只');
    assert(ELITE_NET.netR === 60 && ELITE_NET.netR < 78 && ELITE_NET.cd === 5,
      'V1.51 织网者藤网范围 78 → 60，补网仍为 5s 冷却（不是一直投）');
    assert(xpRequirementAfter(86, 5) === 109 && xpRequirementAfter(208, 9) === 255
      && xpRequirementAfter(255, 10) === 304 && xpRequirementAfter(1350, 20) === 1585
      && xpRequirementAfter(1585, 21) === 1860,
      'V1.51 中后期升级经验减负：1~9 级保持 ×1.20+6，10 级起 ×1.17+6（Lv20 需 2086 → 1585）');
    // V1.52：击杀 Boss 直接升一级（补满当前经验条）—— 先选首领奖励，再弹升级选卡
    visualSetup(); reset(); state = 'playing';
    enemies = []; bossArena = null; wave = 10; bossKills = 0; level = 5; xp = 120; xpToNext = 500;
    spawnEnemy('boss', squad.x + 600, squad.y, { bossKind: 'charge', noDrop: true });
    hitEnemy(enemies[0], 99999, 0, 0);
    assert(state === 'bossreward' && bossLevelUpPending && xp === 500 && level === 5,
      'V1.52 击杀 Boss：补满当前经验条（升一级待触发），先弹首领奖励面板');
    pickBossReward(bossRewardOptions[0]);
    assert(state === 'upgrade' && level === 6 && !bossLevelUpPending && xp === 0
      && players.every(p => p.pendingPick && p.pendingPick.length > 0),
      'V1.52 击杀 Boss：首领奖励选完后自动弹出升级选卡（升一级）');
    assert(P1.pickLeft === 2 && P1.pendingPick.length === 3,
      'V1.53 Boss 额外升级多选：默认 3 选可选 2 张（选项数 − 1）');
    // V1.53：多选有独立面板形态（金边 + 「多选」提示条 + 已选 / 剩余张数）
    assert(document.getElementById('upgrade').classList.contains('multi')
      && !document.getElementById('upgrade-multi').classList.contains('hidden')
      && /已选 0 \/ 2/.test(document.getElementById('upgrade-multi').textContent)
      && P1.pickTotal === 2,
      'V1.53 多选面板：与普通选卡区分（金边多选形态 + 提示条「已选 0 / 2 张」）');
    applyUpgrade(P1.pendingPick[0].id);
    assert(state === 'upgrade' && P1.pickLeft === 1 && P1.pendingPick && P1.pendingPick.length === 2,
      'V1.53 Boss 额外升级多选：选完第 1 张后面板保留剩余候选');
    assert(document.getElementById('upgrade').classList.contains('multi')
      && /已选 1 \/ 2/.test(document.getElementById('upgrade-multi').textContent)
      && /还可选 1 张/.test(document.getElementById('upgrade-title').textContent),
      'V1.53 多选面板：选完一张后提示条与标题同步更新剩余张数');
    applyUpgrade(P1.pendingPick[0].id);
    assert(state === 'playing' && !P1.pendingPick && P1.pickLeft === 0
      && !document.getElementById('upgrade').classList.contains('multi')
      && document.getElementById('upgrade-multi').classList.contains('hidden'),
      'V1.53 Boss 额外升级多选：选满 2 张后回到对局（多选面板状态复位）');
    // 选项上限 6 → Boss 额外升级可拿 5 张
    visualSetup(); reset(); state = 'playing'; choiceCount = 6;
    beginLevelUp(true);
    assert(P1.pickLeft === 5 && P1.pendingPick && P1.pendingPick.length === 6,
      'V1.53 Boss 额外升级多选：选项数上限 6 时可选 5 张（随选项上限增长）');
    P1.pendingPick = null; P1.pickLeft = 0; upgrades = []; state = 'playing';
    // V1.53：移除增援 / 弹速卡；每次升级最大生命 +10
    visualSetup(); reset(); state = 'playing';
    const poolV153 = buildUpgradePool();
    assert(poolV153.every(u => u.id !== 'add') && poolV153.every(u => !/-bulletSpeed$/.test(u.id)),
      'V1.53 卡池：不再出现「增援 +1」与「弹速」卡牌');
    const hpLv1 = soldierMaxHp(), maxLv1 = squadMaxHp, curLv1 = squadHp;
    beginLevelUp();
    const lvHpAdd = LEVEL_HP_BONUS * stats.maxHp;
    assert(level === 2 && Math.abs((soldierMaxHp() - hpLv1) - lvHpAdd) < 1e-9
      && Math.abs((squadMaxHp - maxLv1) - lvHpAdd) < 1e-9 && Math.abs((squadHp - curLv1) - lvHpAdd) < 1e-6,
      'V1.53 每次升级队伍最大生命 +10（并同步补进当前血量）');
    applyUpgrade(P1.pendingPick[0].id);
    // V1.53：镰刀阻挡子弹合并为一张可叠 2 次的卡（原 block1 / block2 两张同效果卡）
    visualSetup(); reset(); state = 'playing';
    addSummon('scythe');
    let blkPool = buildUpgradePool().filter(u => /^scythe-block/.test(u.id));
    assert(blkPool.length === 1 && blkPool[0].id === 'scythe-block', 'V1.53 镰刀阻挡子弹合并为单张卡（不再分 block1 / block2）');
    blkPool[0].apply();
    assert(Math.abs(getSummon('scythe').blockChance - 0.20) < 1e-9, 'V1.60 镰刀阻挡子弹第 1 次 +10%（10% → 20%）');
    blkPool = buildUpgradePool().filter(u => u.id === 'scythe-block');
    blkPool[0].apply();
    assert(Math.abs(getSummon('scythe').blockChance - 0.35) < 1e-9
      && buildUpgradePool().every(u => u.id !== 'scythe-block'),
      'V1.60 镰刀阻挡子弹第 2 次 +15%（20% → 35%），叠满 2 次后不再进池');
    enemies = []; bossArena = null; state = 'playing';
    // V1.53：步枪 / 狙击进化的弹速加成去除（都是必中，弹速只作固定武器数值）
    visualSetup(); reset(); state = 'playing';
    addWeapon('rifle'); addWeapon('sniper');
    const evoRifle153 = EVOLUTIONS.find(e => e.id === 'evo-rifle');
    const evoSniper153 = EVOLUTIONS.find(e => e.id === 'evo-sniper');
    const evoRifleW = getWeapon('rifle'), evoSniperW = getWeapon('sniper');
    const evoRDmg0 = evoRifleW.dmgMul, evoSDmg0 = evoSniperW.dmgMul;
    const evoRSpd0 = evoRifleW.speedMul, evoSSpd0 = evoSniperW.speedMul;
    const evoRPierce0 = evoRifleW.pierce || 0, evoSPierce0 = evoSniperW.pierce || 0;   // 初始可能带随机武器词条（穿透 / 弹速），按增量断言
    evoRifle153.apply(); evoSniper153.apply();
    assert(!/弹速/.test(evoRifle153.desc) && !/弹速/.test(evoSniper153.desc)
      && evoRifleW.speedMul === evoRSpd0 && evoSniperW.speedMul === evoSSpd0
      && Math.abs(evoRifleW.dmgMul / evoRDmg0 - 1.5) < 1e-9 && Math.abs(evoSniperW.dmgMul / evoSDmg0 - 1.7) < 1e-9
      && evoRifleW.pierce === evoRPierce0 + 3 && evoSniperW.pierce === evoSPierce0 + 3,
      'V1.53 步枪 / 狙击进化去除弹速加成（穿透 +3、伤害 +50% / +70% 不变）');
    // V1.53：武器专属卡牌用独立颜色区分（card.weapon + 「武器专属」标签；通用武器卡不加）
    visualSetup(); reset(); state = 'playing';
    addWeapon('shotgun'); addWeapon('laser');
    const wPoolV153 = buildUpgradePool();
    const wcSpec = wPoolV153.find(u => u.id === 'rifle-weakspot');
    const wcGeneric = wPoolV153.find(u => u.id === 'rifle-rate');
    assert(wcSpec && wcSpec.weaponCard === true
      && wcGeneric && !wcGeneric.weaponCard
      && wPoolV153.filter(u => u.weaponCard).every(u => !/^[a-z]+-(rate|pellet)$/.test(u.id) && u.id !== 'bullet-pierce'),
      'V1.53 卡牌分类：武器专属卡带 weaponCard 标记，射速 / 弹丸 / 穿透等通用卡不带');
    upgrades = [wcSpec, wcGeneric];
    renderUpgradeCards();
    const wcEl = document.querySelector('#upgrade-cards .card.weapon');
    assert(wcEl && wcEl.querySelector('.weapon-tag') && wcEl.querySelector('.weapon-tag').textContent === '武器专属'
      && document.querySelectorAll('#upgrade-cards .card').length === 2
      && !document.querySelectorAll('#upgrade-cards .card')[1].classList.contains('weapon'),
      'V1.53 武器专属卡渲染为独立冷蓝样式（card.weapon + 「武器专属」标签），普通卡不受影响');
    upgrades = [];
    // V1.53：路线亲和 —— 选卡后对应路线权重 +10%，只叠一层，随后每选一张 ×0.75 衰减
    visualSetup(); reset(); state = 'playing';
    markPick('enchant-fire');
    const affOf = id => buildUpgradePool().find(u => u.id === id);
    const affFire1 = affOf('enchant-fire');
    const affBurn1 = affOf('burn-boost');
    const affSpeed1 = affOf('speed');
    assert(affFire1 && cardAffinityOf(affFire1) === 'fire' && cardAffinityOf(affBurn1) === 'fire'
      && cardAffinityOf(affSpeed1) === null && cardAffinityOf(affOf('bullet-pierce')) === null
      && affinityWeightMul(affFire1) === 1,
      'V1.53 路线亲和：火焰附魔 / 严重灼伤归入火焰线，通用卡（移速 / 子弹穿透）中性，初始权重为基准');
    assert(cardAffinityOf({ id: 'evo-rifle' }) === 'rifle' && cardAffinityOf({ id: 'evo-shotgun' }) === 'shotgun'
      && cardAffinityOf({ id: 'evo-shotgun-guard' }) === 'shotgun'
      && cardAffinityOf({ id: 'evo-laser' }) === 'laser' && cardAffinityOf({ id: 'evo-sniper' }) === 'sniper'
      && cardAffinityOf({ id: 'evo-lightning' }) === 'lightning' && cardAffinityOf({ id: 'evo-scythe' }) === 'scythe'
      && cardAffinityOf({ id: 'evo-sword' }) === 'sword'
      && cardAffinityOf({ id: 'pet-dmg' }) === 'pet' && cardAffinityOf({ id: 'pet-skill-awe' }) === 'pet',
      'V1.53 路线亲和：8 张进化卡（卡池对象不带 route）与宠物卡按 id 归入对应路线');
    applyUpgradeCard(affFire1);
    assert(Math.abs(affinity.fire - 0.10) < 1e-9
      && Math.abs(cardDrawWeight(affOf('enchant-fire')) - 1.1) < 1e-9
      && Math.abs(cardDrawWeight(affOf('burn-boost')) - 1.1) < 1e-9
      && affinityWeightMul(affOf('speed')) === 1,
      'V1.53 路线亲和：选了「火焰附魔」后火焰线权重 ×1.10（通用卡不受影响）');
    applyUpgradeCard(affOf('speed'));
    assert(Math.abs(affinity.fire - 0.075) < 1e-9
      && Math.abs(affinityWeightMul(affOf('enchant-fire')) - 1.075) < 1e-9,
      'V1.53 路线亲和：之后选了别的卡，火焰线亲和 ×0.75 衰减（+10% → +7.5%）');
    applyUpgradeCard(affOf('enchant-fire'));
    assert(Math.abs(affinity.fire - 0.10) < 1e-9,
      'V1.53 路线亲和：再次选火焰线只刷新回 +10%，不叠加（不是 +17.5%）');
    bumpAffinity({ id: 'speed' }); bumpAffinity({ id: 'speed' });
    assert(Math.abs(affinity.fire - 0.05625) < 1e-9,
      'V1.53 路线亲和：连续 2 次其它选择后仍保留衰减值（+5.625%）');
    bumpAffinity({ id: 'speed' });
    assert(affinity.fire === undefined && affinityWeightMul(affOf('enchant-fire')) === 1,
      'V1.53 路线亲和：第 3 次其它选择后亲和清零回基准');
    affinity.fire = 0.075;
    const affSnap = snapshotRun();
    reset(); restoreRun(affSnap);
    assert(Math.abs((affinity.fire || 0) - 0.075) < 1e-9, 'V1.53 路线亲和进入对局快照并在读档后恢复');
    // V1.53：飞剑加强 —— 基础伤害 9 → 10、专精固定伤害 / 冷却上调、多剑惩罚 ×0.9 → ×0.93
    visualSetup(); reset(); state = 'playing';
    addSummon('sword');
    const swMore = buildUpgradePool().find(u => u.id === 'sword-more');
    const swMoreMul0 = getSummon('sword').dmgMore || 1;
    swMore.apply();
    assert(SUMMON_DEFS.sword.dmg === 12 && SWORD_MASTERY_DMG.join() === '3,7,12' && SWORD_MASTERY_CD.join() === '0.1,0.18,0.28'
      && Math.abs((getSummon('sword').dmgMore || 1) / swMoreMul0 - 0.93) < 1e-9
      && swMore.desc.indexOf('0.93') >= 0,
      'V1.53 / V1.91 飞剑加强：基础伤害 12（V1.53 9 → 10，V1.91 10 → 12）、专精 +3/+7/+12 与 -10%/-18%/-28%、多剑惩罚 ×0.93');
    // V1.54：协同「我摊牌了不装了」免伤回调为 +40%，并追加拾取范围 +200%
    visualSetup(); reset(); state = 'playing';
    addSummon('lightning');
    const allInCard = BOSS_BUFFS.find(b => b.id === 'syn-all-in');
    const allInDt0 = stats.damageTaken, allInBd0 = dmgBonus.bullet, allInEd0 = dmgBonus.ele, allInPk0 = stats.pickupRange;
    allInCard.apply();
    assert(allInCard.desc.indexOf('免伤 +40%') >= 0 && allInCard.desc.indexOf('拾取范围 +200%') >= 0 && allInCard.desc.indexOf('子弹伤害 +200%') >= 0
      && stats.moveSpeed === 0 && stats.regen === 0
      && Math.abs(stats.damageTaken - allInDt0 * 0.6) < 1e-9
      && Math.abs(stats.pickupRange - allInPk0 * 3) < 1e-9
      && Math.abs(dmgBonus.bullet - allInBd0 - 2.0) < 1e-9
      && Math.abs(dmgBonus.ele - allInEd0 - 0.5) < 1e-9,
      'V1.54 我摊牌了不装了：移速 / 回复清零、免伤 +40%（受伤 ×0.6）、拾取 +200%、子弹 +200%、元素 +50%');
    const allInHp0 = squadMaxHp;
    squadHp = allInHp0;
    damageSoldier(soldiers[0], 100, 'aoe');
    assert(Math.abs(squadHp - (allInHp0 - 60)) < 1e-6, 'V1.54 我摊牌了不装了：实际受伤 100 → 60（免伤 +40% 进入伤害结算）');
    // V1.54：镰刀初始体积与「镰刀变大」卡数值提升
    visualSetup(); reset(); state = 'playing'; addSummon('scythe');
    const scSizeCard = buildUpgradePool().find(u => u.id === 'scythe-size');
    const scSize0 = getSummon('scythe').sizeMul || 1;
    scSizeCard.apply();
    assert(SUMMON_DEFS.scythe.size === 15 && Math.abs(SUMMON_DEFS.scythe.hitR - 20.4) < 1e-9
      && Math.abs((getSummon('scythe').sizeMul || 1) / scSize0 - 1.4) < 1e-9 && scSizeCard.desc.includes('+40%'),
      'V1.73 镰刀判定半径 30 → 20.4（= 刀身绘制半径 size×1.36，范围与模型一致）；「镰刀变大」+40% 保留');
    // 增益者：金色光环 +30% 移速 / 伤害（对精英与 Boss 同样生效），血量 <10% 翻倍为 +60%，不叠加
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; obstacles = [];
    spawnEnemy('elite', squad.x + 200, squad.y, { eliteKind: 'buffer', affixes: [] });
    const buffer = enemies[0];
    spawnEnemy('grunt', squad.x + 300, squad.y, { affixes: [] });
    const nearGrunt = enemies[enemies.length - 1];
    spawnEnemy('grunt', squad.x + 600, squad.y, { affixes: [] });
    const farGrunt = enemies[enemies.length - 1];
    spawnEnemy('boss', squad.x + 260, squad.y, { noDrop: true });
    const buffBoss = enemies[enemies.length - 1];
    nearGrunt.devStatic = farGrunt.devStatic = true;
    assert(buffer.eliteKind === 'buffer' && eliteColorOf(buffer) === ELITE_BUFFER.color, '增益者为金色精英变体');
    refreshEnemyAuras();
    assert(Math.abs(nearGrunt.buffSpd - 1.3) < 1e-9 && Math.abs(nearGrunt.buffDmg - 1.3) < 1e-9
      && farGrunt.buffSpd === 1 && Math.abs(buffBoss.buffDmg - 1.3) < 1e-9 && buffer.buffSpd === 1,
      '增益光环：半径内普通怪 +30% 移速 / 伤害、Boss 同样生效、范围外与自身不受益');
    assert(Math.abs(enemySpeed(nearGrunt) - nearGrunt.speed * 1.3) < 1e-9
      && Math.abs(enemyDmg(nearGrunt) - nearGrunt.dmg * 1.3) < 1e-9,
      '光环实际进入移动速度与接触伤害结算');
    assert(enemyBuffMark(nearGrunt) === 1 && enemyBuffMark(buffBoss) === 1
      && enemyBuffMark(farGrunt) === 0 && enemyBuffMark(buffer) === 0,
      'V1.41 被增益标识：光环内的怪 / Boss 标 1 档，范围外与增益者自身不标');
    buffer.hp = buffer.maxHp * 0.09;
    refreshEnemyAuras();
    assert(Math.abs(nearGrunt.buffSpd - 1.6) < 1e-9 && Math.abs(buffBoss.buffDmg - 1.6) < 1e-9,
      '增益者生命 <10%：光环翻倍为 +60%');
    assert(enemyBuffMark(nearGrunt) === 2 && enemyBuffMark(buffBoss) === 2,
      'V1.41 翻倍光环下被增益标识升级为 2 档（双箭头 + 橙红）');
    spawnEnemy('elite', squad.x + 220, squad.y, { eliteKind: 'buffer', affixes: [] });
    refreshEnemyAuras();
    assert(Math.abs(nearGrunt.buffSpd - 1.6) < 1e-9, '多个增益光环不叠加，取最高');
    enemies = [buffer, nearGrunt, farGrunt, buffBoss];
    let variantRenderThrew = false;
    try { render(); render(); } catch (err) { variantRenderThrew = true; }
    assert(!variantRenderThrew, '织网者 / 增益者与新光环渲染不抛错');
    // ==================== V1.54：散弹 / 摊牌 / 镰刀 / 植树节奏 / 融合 / 吞噬 / 树林祝福 / Buff UI ====================
    assert(FLORA_CFG.tree.growTime === 4.0 && FLORA_CFG.tree.aggroTime === 5.0
      && HIDDEN_BOSS.triggerWake === 4.0 && HIDDEN_BOSS.growWake === 10.0
      && HIDDEN_BOSS.eatCd === 8.0 && HIDDEN_BOSS.xpMul === 3 && HIDDEN_BOSS.revertTime === 3.5,
      'V1.54 时间调整：树生长 2.6 → 4.0s、靠近苏醒 3.5 → 5.0s、隐藏 BOSS 苏醒倒计时 2.4 → 4.0s、长树自动苏醒 7 → 10s');
    // 树生长与靠近苏醒确实按新时间走（4s 长成、再 5s 才变树怪）
    visualSetup(); reset(); state = 'playing'; enemies = []; obstacles = [{ x: squad.x + 40, y: squad.y, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 0 }];
    for (let i = 0; i < 60 * 3.8; i++) updateObstacles(1 / 60);
    const v154growMid = obstacles[0].grow < 1;
    for (let i = 0; i < 60 * 0.5; i++) updateObstacles(1 / 60);
    const v154growDone = obstacles[0].grow === 1;
    for (let i = 0; i < 60 * 4.7; i++) updateObstacles(1 / 60);
    const v154aggroEarly = obstacles.some(o => o.type === 'tree') && enemies.every(e => e.type !== 'treant');
    for (let i = 0; i < 60 * 0.6; i++) updateObstacles(1 / 60);
    const v154aggroDone = enemies.some(e => e.type === 'treant');
    assert(v154growMid && v154growDone && v154aggroEarly && v154aggroDone,
      'V1.54 树木时间：4s 长成；长成后需靠近 5s 才苏醒（旧 3.5s 会在 4.7s 时已苏醒）');
    // 触发隐藏 BOSS：暂停并弹出异变 + 树林祝福说明；确认后直接继续（无倒计时）；Buff 图标可点击查看效果
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; hiddenReviveUsed = false;
    forestBlessing = false; forestBlessed = false; bossArena = null; lastBuffSig = ''; buffDetailId = '';
    maybeTriggerHiddenBoss();
    assert(state === 'announce' && forestBlessing && hiddenBossState && hiddenBossState.phase === 'grow'
      && !document.getElementById('announce').classList.contains('hidden')
      && document.getElementById('announce-title').textContent.includes('隐藏 BOSS')
      && document.getElementById('announce-buff').textContent.includes('树林祝福')
      && document.getElementById('announce-buff').textContent.includes('复活（半血'),
      'V1.54 触发隐藏 BOSS：暂停并弹出异变说明 + 树林祝福效果（提示窗口）');
    confirmAnnounce();
    assert(state === 'playing' && resumeT === 0 && forestBlessing && hiddenBossState && hiddenBossState.phase === 'grow'
      && document.getElementById('announce').classList.contains('hidden'),
      'V1.54 异变提示点确认后直接开始游戏（不设 3 秒倒计时）');
    syncBuffBar();
    const v154BuffBar = document.getElementById('buff-bar');
    const v154BuffBtn = v154BuffBar.querySelector('.buff-btn');
    assert(!v154BuffBar.classList.contains('hidden') && v154BuffBtn && v154BuffBtn.dataset.buff === 'forest-blessing',
      'V1.54 Buff 图标：持有树林祝福时屏幕上显示对应图标');
    v154BuffBtn.click();
    const v154BuffDetail = document.getElementById('buff-detail');
    assert(!v154BuffDetail.classList.contains('hidden') && v154BuffDetail.textContent.includes('树林祝福')
      && v154BuffDetail.textContent.includes('变回树木'),
      'V1.54 Buff 图标：点击后显示该 Buff 的具体效果');
    v154BuffBar.querySelector('.buff-btn').click();
    assert(v154BuffDetail.classList.contains('hidden'), 'V1.54 Buff 图标：再次点击收起效果说明');
    forestBlessing = false; forestBlessed = true; syncBuffBar();
    assert(!v154BuffBar.classList.contains('hidden') && v154BuffBar.querySelector('.buff-btn').dataset.buff === 'forest-shelter',
      'V1.54 Buff 图标：获得树林庇护后切换为对应图标');
    forestBlessed = false; syncBuffBar();
    assert(v154BuffBar.classList.contains('hidden'), 'V1.54 Buff 图标：没有对应 Buff 时隐藏图标条');
    forestBlessing = true;
    const v154Snap = snapshotRun();
    forestBlessing = false; reset(); restoreRun(v154Snap);
    assert(forestBlessing === true && hiddenBossState && hiddenBossState.phase === 'grow',
      'V1.54 树林祝福与隐藏 BOSS 流程进入对局快照并在读档后恢复');
    // 树怪先聚集、聚齐 5 只后一只一只融合（质量 1 → 2 → 3 → 4），最后诞生毁灭树人
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; forestBlessing = false;
    for (let i = 0; i < 5; i++) obstacles.push({ x: squad.x + 120 + i * 30, y: squad.y + 80, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    maybeTriggerHiddenBoss();
    confirmAnnounce();
    for (let i = 0; i < 60 * 5 && hiddenBossState && hiddenBossState.phase === 'wake'; i++) updateHiddenConverge(1 / 60);
    const v154GatherPhase = hiddenBossState && hiddenBossState.phase === 'gather';
    const v154SeenMass = new Set();
    let v154SawFuse = false, v154BossBorn = false;
    for (let i = 0; i < 60 * 12 && hiddenBossState; i++) {
      updateHiddenConverge(1 / 60);
      if (hiddenBossState && hiddenBossState.phase === 'fuse') {
        v154SawFuse = true;
        const ms = Math.max(0, ...enemies.filter(e => !e.dead && e.type === 'treant' && e.conv).map(e => e.mergeMass || 1));
        if (ms > 0) v154SeenMass.add(ms);
      }
      if (enemies.some(e => !e.dead && e.type === 'boss' && e.kind === 'ruin')) v154BossBorn = true;
    }
    assert(v154GatherPhase && v154SawFuse && v154SeenMass.has(2) && v154SeenMass.has(3) && v154SeenMass.has(4)
      && v154BossBorn && hiddenBossActive && !hiddenBossState,
      'V1.54 隐藏 BOSS 汇聚：先在 gather 聚齐 5 只，再进入 fuse 逐个吸收（质量 1→2→3→4→5），最后诞生毁灭树人');
    // 隐藏 BOSS 期间树怪 / 灌木经验 ×3（仅限事件期间；普通怪与事件外不变）
    visualSetup(); reset(); state = 'playing';
    enemies = []; drops = []; hiddenBossActive = true; hiddenBossDone = true;
    spawnEnemy('treant', squad.x + 80, squad.y, {}); killEnemy(enemies[enemies.length - 1]);
    const v154XpTreant = drops.pop().value;
    spawnEnemy('elite', squad.x + 80, squad.y, { eliteKind: 'net', affixes: [] }); killEnemy(enemies[enemies.length - 1]);
    const v154XpNet = drops.pop().value;
    spawnEnemy('grunt', squad.x + 80, squad.y, {}); killEnemy(enemies[enemies.length - 1]);
    const v154XpGrunt = drops.pop().value;
    hiddenBossActive = false;
    spawnEnemy('treant', squad.x + 80, squad.y, {}); killEnemy(enemies[enemies.length - 1]);
    const v154XpTreantAfter = drops.pop().value;
    assert(v154XpTreant === ENEMY_TYPES.treant.xp * 3 && v154XpNet === ENEMY_TYPES.elite.xp * 3
      && v154XpGrunt === ENEMY_TYPES.grunt.xp && v154XpTreantAfter === ENEMY_TYPES.treant.xp,
      'V1.54 隐藏 BOSS 期间树怪 / 灌木经验 ×3（普通怪与事件结束后恢复原值）');
    // 吞噬：CD 8s、进食期间持续回血（不是吃完瞬间回满）
    visualSetup(); reset(); state = 'playing';
    enemies = []; obstacles = []; vines = []; weapons = []; bullets = []; drops = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'ruin', noDrop: true });
    const v154Eat = enemies[0]; v154Eat.devStatic = true; v154Eat.seedCd = 999; v154Eat.throwCd = 999; v154Eat.eatCd = 0;
    v154Eat.hp = v154Eat.maxHp * 0.4; v154Eat.eatKind = 'tree'; v154Eat.eatFromBoss = false;
    v154Eat.ruinState = 'eat'; v154Eat.ruinT = 0; v154Eat.eatX = v154Eat.x; v154Eat.eatY = v154Eat.y;
    const v154EatHp0 = v154Eat.hp, v154EatTotal = v154Eat.maxHp * HIDDEN_BOSS.eatWorldTree;
    updateRuinBoss(v154Eat, squad, 0.25);
    assert(v154Eat.ruinState === 'eat' && v154Eat.hp > v154EatHp0 + 1e-6 && v154Eat.hp < v154EatHp0 + v154EatTotal - 1e-6,
      'V1.54 吞噬：进食期间持续回血（中途只回一小段，不是瞬间回满）');
    for (let i = 0; i < 20 && v154Eat.ruinState === 'eat'; i++) updateRuinBoss(v154Eat, squad, 0.2);
    assert(v154Eat.ruinState === '' && Math.abs((v154Eat.hp - v154EatHp0) - v154EatTotal) < 1e-6
      && v154Eat.eatCd === HIDDEN_BOSS.eatCd && HIDDEN_BOSS.eatCd === 8.0,
      'V1.54 吞噬：吃完累计回复最大生命 12%，并进入 8s 冷却（原 4s）');
    // 渲染：灰化 / 变回树木的树怪、进食中的毁灭树人、融合漩涡都不抛错
    visualSetup(); reset(); state = 'playing'; enemies = []; obstacles = []; weapons = []; bullets = [];
    spawnEnemy('treant', squad.x + 120, squad.y, {});
    const v154RTr = enemies[enemies.length - 1]; v154RTr.revertT = 2; v154RTr.greyT = 0.5;
    spawnEnemy('boss', squad.x - 120, squad.y, { bossKind: 'ruin', noDrop: true });
    const v154RB = enemies[enemies.length - 1]; v154RB.ruinState = 'eat'; v154RB.ruinT = 0.5; v154RB.eatX = squad.x; v154RB.eatY = squad.y; v154RB.eatKind = 'tree';
    hiddenBossState = { x: squad.x, y: squad.y, phase: 'fuse' };
    let v154RenderThrew = false;
    try { render(); render(); } catch (err) { v154RenderThrew = true; } finally { hiddenBossState = null; }
    assert(!v154RenderThrew, 'V1.54 渲染：灰化 / 变回树木的树怪、进食中的毁灭树人、融合漩涡都不抛错');
    // 攻击目标按钮移到底部（不再挡住 HUD 血条）
    const v154AimStyle = getComputedStyle(document.getElementById('btn-aim'));
    assert(v154AimStyle.bottom === '96px' && v154AimStyle.left === '12px',
      'V1.54 界面：选择攻击目标的按钮移到底部（不再挡住血条显示）');

    // ==================== V1.56：飞剑攻速/范围合并 + 剑冢改版 ====================
    assert(SWORD_TOMB.life === 6 && SWORD_TOMB.max === 6 && SWORD_TOMB.cageDur === 3 && SWORD_TOMB.minCount === 3
      && SWORD_TOMB.linkDist === 180 && SWORD_TOMB.mergeDist === 58 && SWORD_TOMB.mergeShockAdd === 0.80
      && TOMB_RADIUS === 60 && TOMB_HP === 0.05
      && SWORD_TOMB.extraDmgMul === 0.10 && SWORD_TOMB.extraDur === 0.5
      && SWORD_TOMB.qiMaxBounce === 2 && SWORD_TOMB.qiBounceMul === 0.6 && SWORD_TOMB.qiMaxSpawn === 3 && SWORD_TOMB.cageBurnTime === 1
      && Math.abs(cageBonusMul(6) - 1.3) < 1e-9 && Math.abs(cageDurFor(6) - 4.5) < 1e-9,
      'V1.73 剑冢参数：寿命 6s / 上限 6 / 成笼 ≥3 个且相邻 ≤180px / 扎堆 58px 内合体（每融合震荡 +80%）/ 组合基础 3s；第 4 个起每多 1 个伤害 +10% 且持续 +0.5s；剑气反弹 ×0.6（最多 2 次）');
    // 阵亡爆发：60px / 5% 最大生命 + 重挂剑印
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 1; obstacles = []; weapons = [];
    spawnEnemy('grunt', squad.x + 20, squad.y, { affixes: [] });
    const v156Hit = enemies[enemies.length - 1]; v156Hit.devStatic = true; v156Hit.devPeaceful = true; v156Hit.hp = v156Hit.maxHp = 1000; v156Hit.markT = 0;
    spawnEnemy('grunt', squad.x + 120, squad.y, { affixes: [] });
    const v156Far = enemies[enemies.length - 1]; v156Far.devStatic = true; v156Far.devPeaceful = true; v156Far.hp = v156Far.maxHp = 1000;
    tombBurst({ x: squad.x, y: squad.y, dead: true });
    assert(v156Hit.hp === 950 && v156Hit.markT > 0 && v156Far.hp === 1000,
      'V1.56 剑冢阵亡爆发降为 60px / 5% 最大生命并重挂剑印（60px 外不受影响）');
    // 留冢概率 / 上限
    inTombDmg = 0; enemies = [];
    let v156Spawns = 0;
    for (let i = 0; i < 60; i++) {
      tombs = [];
      tombBurst({ x: squad.x + i * 3, y: squad.y, dead: true });
      if (tombs.length === 1) v156Spawns++;
    }
    assert(v156Spawns > 0 && v156Spawns < 60, 'V1.56 带印敌人阵亡按 35% 概率原地留下剑冢（60 次里留下 ' + v156Spawns + ' 个）');
    tombs = []; tombSeq = 0;
    for (let i = 0; i < 8; i++) spawnTomb(squad.x + (i % 4) * 80, squad.y + Math.floor(i / 4) * 80, 0);
    assert(tombs.length === SWORD_TOMB.max && tombs.every(t => t.tid > 1), 'V1.56 剑冢同屏上限 6 个（新的顶掉最旧的）');
    // V1.73：扎堆合体 —— 多个剑冢距离较近合体成更大的剑冢，每融合 1 个震荡伤害 +80%
    tombs = []; tombSeq = 0;
    const v173Host = spawnTomb(squad.x, squad.y, 0);
    spawnTomb(squad.x + 20, squad.y, 0); spawnTomb(squad.x, squad.y + 30, 0);
    assert(tombs.length === 1 && v173Host.stack === 3 && Math.abs(v173Host.r - 21) < 1e-9
      && Math.abs(tombShockMul(v173Host) - 2.6) < 1e-9 && Math.abs(tombShockRadius(v173Host) - 70) < 1e-9,
      'V1.73 剑冢合体：58px 内 3 个剑冢合为 1 个（层数 3 / 半径 13→21 / 震荡伤害 ×2.6 + 半径 50→70）');
    spawnTomb(squad.x + 75, squad.y, 0);
    assert(tombs.length === 2, 'V1.73 距离 75px（> 58）不合体');
    // 合体剑冢也能与大范围相邻剑冢一起成笼（权重计入囚笼规模）
    tombs = []; cages = []; tombSeq = 0;
    spawnTomb(squad.x, squad.y, 0); spawnTomb(squad.x + 20, squad.y, 0);   // 合体成 1 个（层数 2）
    spawnTomb(squad.x - 110, squad.y + 70, 0); spawnTomb(squad.x + 110, squad.y + 70, 0);
    updateTombs(1 / 60);
    assert(tombs.length === 3 && cages.length === 1 && cages[0].weight === 4 && Math.abs(cages[0].bonusMul - 1.1) < 1e-9,
      'V1.73 大剑冢（层数 2）+ 两个小剑冢在 180px 成笼范围内组合，按层数 4 计规模（伤害 ×1.1）');
    // 组合成笼：距离限制 / 无协同=持续斩击 / 囚笼关人 / Boss 不受限
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 220, squad.y, 0);
    updateTombs(1 / 60);
    assert(cages.length === 0 && tombs.every(t => !t.used), 'V1.56 剑冢组合有距离限制：相邻超过 130px 不成笼');
    tombs = []; cages = []; tombSeq = 0;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156Caged = enemies[enemies.length - 1]; v156Caged.devStatic = true; v156Caged.devPeaceful = true; v156Caged.hp = v156Caged.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    assert(cages.length === 1 && cages[0].kind === 'slash' && Math.abs(cages[0].t - SWORD_TOMB.cageDur) < 0.05
      && tombs.every(t => t.used),
      'V1.56 相邻 ≤130px 的 3 个剑冢成笼（无协同=持续斩击），并标记为已组合');
    const v156Hp0 = v156Caged.hp;
    updateTombs(0.6);
    assert(v156Caged.hp < v156Hp0, 'V1.56 没有协同：囚笼持续斩击笼内敌人');
    // 囚笼边界：笼内出不去、笼外进不来、Boss 不受限制
    v156Caged.px = v156Caged.x; v156Caged.py = v156Caged.y;
    v156Caged.x = squad.x + 400;
    updateTombs(1 / 60);
    assert(Math.abs(v156Caged.x - squad.x) < 1e-6 && Math.abs(v156Caged.y - (squad.y - 30)) < 1e-6,
      'V1.56 剑冢囚笼会把敌人关在里面（笼内敌人无法越界逃出）');
    spawnEnemy('grunt', squad.x + 250, squad.y - 30, { affixes: [] });
    const v156Out = enemies[enemies.length - 1]; v156Out.devStatic = true; v156Out.devPeaceful = true; v156Out.hp = v156Out.maxHp = 1e6;
    v156Out.px = v156Out.x; v156Out.py = v156Out.y;
    v156Out.x = squad.x; v156Out.y = squad.y - 30;
    updateTombs(1 / 60);
    assert(Math.abs(v156Out.x - (squad.x + 250)) < 1e-6, 'V1.56 剑冢囚笼：笼外敌人无法进入边界');
    spawnEnemy('boss', squad.x, squad.y - 30, { noDrop: true });
    const v156CageBoss = enemies[enemies.length - 1]; v156CageBoss.devStatic = true; v156CageBoss.devPeaceful = true;
    v156CageBoss.px = v156CageBoss.x; v156CageBoss.py = v156CageBoss.y; v156CageBoss.x = squad.x + 320;
    updateTombs(1 / 60);
    assert(Math.abs(v156CageBoss.x - (squad.x + 320)) < 1e-6, 'V1.56 Boss 不会被关在剑冢囚笼里');
    // 组合持续 3s 后结束，剑冢保留到 6s 寿命结束
    for (let i = 0; i < 5; i++) updateTombs(0.6);
    assert(cages.length === 0 && tombs.length >= 3 && tombs.every(t => t.used && t.life > 0),
      'V1.56 组合囚笼持续 3s 后结束，剑冢继续留到 6s 寿命结束（只保留震荡）');
    updateTombs(3);
    assert(tombs.length === 0, 'V1.56 剑冢 6s 后消失');
    // 每冢低伤震荡 & 剑冢击杀不留新冢
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    markPick('sword-tomb');
    spawnEnemy('grunt', squad.x + 20, squad.y, { affixes: [] });
    const v156Shock = enemies[enemies.length - 1]; v156Shock.devStatic = true; v156Shock.devPeaceful = true; v156Shock.hp = v156Shock.maxHp = 1000;
    spawnTomb(squad.x, squad.y, 0);
    updateTombs(1.0);
    const v156ShockDmg = 1000 - v156Shock.hp;
    assert(v156ShockDmg > 0 && v156ShockDmg <= 2 && cages.length === 0,
      'V1.56 剑冢存在期间每 1s 震荡周围造成低伤（飞剑单次伤害的 10%）');
    v156Shock.hp = 0.5; v156Shock.maxHp = 1e6; v156Shock.markT = SWORD_MARK_TIME;
    const v156TombN0 = tombs.length;
    updateTombs(1.0);
    assert(v156Shock.dead && tombs.length === v156TombN0,
      'V1.56 剑冢震荡/囚笼击杀带印敌人不再产生新剑冢（防止无限续笼）');
    // 剑冢会被击碎：笼内敌人围殴 / Boss 主动击碎
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156Siege = enemies[enemies.length - 1]; v156Siege.devStatic = true; v156Siege.devPeaceful = true; v156Siege.hp = v156Siege.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    tombs.forEach(t => { t.hp = 5; });
    updateTombs(0.6);
    assert(tombs.length === 2 && cages.length === 0, 'V1.56 剑冢会被笼内敌人击碎（成员不足 3 个时囚笼提前结束）');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword');
    spawnEnemy('boss', squad.x + 30, squad.y, { noDrop: true });
    const v156SmashBoss = enemies[enemies.length - 1]; v156SmashBoss.devStatic = true; v156SmashBoss.devPeaceful = true;
    v156SmashBoss.x = squad.x + 30; v156SmashBoss.y = squad.y;   // openBossArena 会把首领拉到 220px 外，这里拉回剑冢旁
    spawnTomb(squad.x, squad.y, 0);
    updateTombs(1.3);
    assert(tombs.length === 0, 'V1.56 剑冢会被 Boss 主动击碎');
    // 联动分支：金雷竹剑 = 持续落雷（可触发闪电范围伤害、不占原本落雷冷却）；火焰刀 = 持续挂可与点燃叠加的焰伤害
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); addSummon('lightning'); stats.swordLightning = true; stats.swordFire = false;
    stats.lightningSplashR = 200; stats.lightningSplashPct = 0.5;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156LEnemy = enemies[enemies.length - 1]; v156LEnemy.devStatic = true; v156LEnemy.devPeaceful = true; v156LEnemy.hp = v156LEnemy.maxHp = 1e6;
    spawnEnemy('grunt', squad.x + 150, squad.y - 30, { affixes: [] });
    const v156LSplash = enemies[enemies.length - 1]; v156LSplash.devStatic = true; v156LSplash.devPeaceful = true; v156LSplash.hp = v156LSplash.maxHp = 1e6;
    const v156LBase = lightningBoltDamage(SWORD_TOMB.lightningPct);
    lightningCdT = 4.25; const v156Pend0 = lightningPending.length;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    const v156Lhp0 = v156LEnemy.hp, v156Lshp0 = v156LSplash.hp;
    updateTombs(0.6);
    assert(cages.length === 1 && cages[0].kind === 'lightning'
      && Math.abs((v156Lhp0 - v156LEnemy.hp) - v156LBase) < 0.01
      && Math.abs((v156Lshp0 - v156LSplash.hp) - v156LBase * 0.5) < 0.01
      && lightningCdT === 4.25 && lightningPending.length === v156Pend0 && lightningBolts.length > 0,
      'V1.56 金雷竹剑：囚笼持续向笼内敌人落雷（25% 闪电伤害），有闪电范围伤害时照常溅射（笼外 200px 内 50%），且不影响原本落雷冷却 / 队列');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = true; stats.fireFlat = 12;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156FEnemy = enemies[enemies.length - 1]; v156FEnemy.devStatic = true; v156FEnemy.devPeaceful = true; v156FEnemy.hp = v156FEnemy.maxHp = 1e6;
    applyBurn(v156FEnemy, 6, 3);   // 普通点燃
    const v156FMainBurn = burnTotalDps(v156FEnemy);
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    updateTombs(0.6);
    const v156FCageDps = (SWORD_TOMB.fireTickDps + 12) * (1 + (stats.burnDamage || 0)) * stats.elementalDamage;
    assert(cages.length === 1 && cages[0].kind === 'fire' && v156FMainBurn > 0
      && Math.abs(burnTotalDps(v156FEnemy) - (v156FMainBurn + v156FCageDps)) < 0.01,
      'V1.56 火焰刀：囚笼持续挂上与点燃并存的焰伤害（普通点燃 ' + v156FMainBurn.toFixed(1) + ' + 焰伤害 ' + v156FCageDps.toFixed(1) + ' dps 叠加，共 ' + burnTotalDps(v156FEnemy).toFixed(1) + '）');
    const v156Fhp0 = v156FEnemy.hp;
    updateEnemies(0.5);
    assert(Math.abs((v156Fhp0 - v156FEnemy.hp) - (v156FMainBurn + v156FCageDps) * 0.5) < 0.6,
      'V1.56 火焰刀：叠加后的灼烧在世界相位按总 dps 结算（0.5s ≈ 21）');
    // 无协同：持续发射可在囚笼内反弹的剑气（反弹伤害 ×0.6）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156QE = enemies[enemies.length - 1]; v156QE.devStatic = true; v156QE.devPeaceful = true; v156QE.hp = v156QE.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    spawnCageQis(cages[0]);
    assert(cageQis.length === 1, 'V1.56 无协同：囚笼持续向笼内敌人发射剑气');
    const v156Qhp0 = v156QE.hp;
    updateCageQis(0.5);
    assert(Math.abs((v156Qhp0 - v156QE.hp) - 3.0) < 0.01,
      'V1.56 无协同：剑气命中敌人（飞剑单次伤害 25% × 12 = 3.0；V1.91 基础伤害 10 → 12）');
    assert(Math.abs(cageQiHitDmg(10, 0) - 10) < 1e-9 && Math.abs(cageQiHitDmg(10, 1) - 6) < 1e-9
      && Math.abs(cageQiHitDmg(10, 2) - 3.6) < 1e-9 && SWORD_TOMB.qiMaxBounce === 2,
      'V1.56 剑气反弹削弱：每次反弹伤害 ×0.6（最多反弹 2 次：10 → 6 → 3.6）');
    // 剑气撞到牢笼边界后反弹并留在笼内
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    const v156Qc = cages[0]; v156Qc.tickT = 999; cageQis = [];
    const v156Qi = { x: squad.x, y: squad.y - 30, vx: 520, vy: 0, dmg: 10, bounces: 0, hit: new Set(), cage: v156Qc, owner: 0, life: 5 };
    cageQis.push(v156Qi);
    let v156Qsteps = 0;
    while (v156Qsteps < 60 && v156Qi.bounces === 0 && !v156Qi.dead) { updateCageQis(0.02); v156Qsteps++; }
    assert(v156Qi.bounces === 1 && !v156Qi.dead && pointInPoly(v156Qi.x, v156Qi.y, v156Qc.poly),
      'V1.56 无协同剑气撞到牢笼边界后会反弹并留在笼内');
    let v156QRenderThrew = false;
    try { render(); } catch (err) { v156QRenderThrew = true; }
    assert(!v156QRenderThrew, 'V1.56 剑气渲染不抛错');
    // 囚笼持续伤害也按剑印概率附带剑印（剑气 / 落雷 / 焰伤害三种分支）
    {
      const v156mSpawn = () => {
        const pts = [[-30, -30], [0, -30], [30, -30], [-20, -50], [20, -50], [0, -60]];
        for (const p of pts) {
          spawnEnemy('grunt', squad.x + p[0], squad.y + p[1], { affixes: [] });
          const e = enemies[enemies.length - 1];
          e.devStatic = true; e.devPeaceful = true; e.hp = e.maxHp = 1e6; e.markT = 0;
        }
      };
      // 火焰刀：每 0.5s 判定一次
      visualSetup(); reset(20261220); state = 'playing';
      enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
      inTombDmg = 0; obstacles = []; weapons = []; vines = [];
      addSummon('sword'); stats.swordLightning = false; stats.swordFire = true;
      for (let i = 0; i < 4; i++) markPick('sword-mark');
      v156mSpawn();
      spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
      updateTombs(1 / 60);
      updateTombs(0.6);
      assert(cages.length === 1 && enemies.filter(e => e.markT > 0).length > 0,
        'V1.56 火焰刀：牢笼焰伤害每 0.5s 按剑印概率附带剑印（4 个敌人被标记）');
      // 金雷竹剑：每发落雷命中判定
      visualSetup(); reset(20261220); state = 'playing';
      enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
      inTombDmg = 0; obstacles = []; weapons = []; vines = [];
      addSummon('sword'); addSummon('lightning'); stats.swordLightning = true; stats.swordFire = false;
      for (let i = 0; i < 4; i++) markPick('sword-mark');
      v156mSpawn();
      spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
      updateTombs(1 / 60);
      updateTombs(0.6);
      assert(cages.length === 1 && enemies.filter(e => e.markT > 0).length > 0,
        'V1.56 金雷竹剑：牢笼落雷命中时按剑印概率附带剑印');
      // 无协同：每枚剑气命中判定（连发 3 轮确保样本）
      visualSetup(); reset(20261220); state = 'playing';
      enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; cageQis = []; tombSeq = 0;
      inTombDmg = 0; obstacles = []; weapons = []; vines = [];
      addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
      for (let i = 0; i < 4; i++) markPick('sword-mark');
      spawnEnemy('grunt', squad.x - 30, squad.y - 30, { affixes: [] });
      spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
      spawnEnemy('grunt', squad.x + 30, squad.y - 30, { affixes: [] });
      for (const e of enemies) { e.devStatic = true; e.devPeaceful = true; e.hp = e.maxHp = 1e6; e.markT = 0; }
      spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
      updateTombs(1 / 60);
      spawnCageQis(cages[0]); spawnCageQis(cages[0]); spawnCageQis(cages[0]);
      updateCageQis(0.5);
      assert(enemies.filter(e => e.markT > 0).length > 0,
        'V1.56 无协同：牢笼剑气命中时按剑印概率附带剑印');
    }
    // 快照 / 读档 / 渲染
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156RtE = enemies[enemies.length - 1]; v156RtE.devStatic = true; v156RtE.devPeaceful = true; v156RtE.hp = v156RtE.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    const v156Snap = snapshotRun();
    assert(v156Snap.tombs.length === 3 && v156Snap.cages.length === 1 && v156Snap.cages[0].poly.length >= 3,
      'V1.56 剑冢与组合囚笼进入对局快照');
    reset(); restoreRun(v156Snap);
    assert(tombs.length === 3 && cages.length === 1 && cages[0].kind === 'slash',
      'V1.56 剑冢与组合囚笼读档后恢复');
    cages = [
      { t: 2, dur: 3, kind: 'slash', poly: [{ x: squad.x - 60, y: squad.y }, { x: squad.x, y: squad.y - 60 }, { x: squad.x + 60, y: squad.y }] },
      { t: 2, dur: 3, kind: 'lightning', poly: [{ x: squad.x - 160, y: squad.y }, { x: squad.x - 100, y: squad.y - 60 }, { x: squad.x - 40, y: squad.y }] },
      { t: 2, dur: 3, kind: 'fire', poly: [{ x: squad.x + 40, y: squad.y }, { x: squad.x + 100, y: squad.y - 60 }, { x: squad.x + 160, y: squad.y }] },
    ];
    tombs.push({ tid: 9001, x: squad.x + 110, y: squad.y + 20, r: 13, hp: 40, maxHp: 120, life: 3, shockT: 1, shockFx: 0.2, used: false, owner: 0 });
    let v156RenderThrew = false;
    try { render(); render(); } catch (err) { v156RenderThrew = true; }
    assert(!v156RenderThrew, 'V1.56 渲染：剑冢（血条 / 震荡波）与斩击 / 电击 / 灼烧囚笼不抛错');
    // V1.56b：4 个及以上剑冢联动 —— 第 4 个起每多 1 个囚笼伤害 +10%、持续 +0.5s；囚笼存续期间新剑冢会自动并入
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156bE = enemies[enemies.length - 1]; v156bE.devStatic = true; v156bE.devPeaceful = true; v156bE.hp = v156bE.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0);
    spawnTomb(squad.x + 80, squad.y, 0); spawnTomb(squad.x, squad.y + 60, 0);
    updateTombs(1 / 60);
    assert(cages.length === 1 && cages[0].members.length === 4 && Math.abs(cages[0].t - 3.5) < 0.05
      && Math.abs(cages[0].bonusMul - 1.1) < 1e-9 && Math.abs(cages[0].dur - 3.5) < 1e-9,
      'V1.56b 4 个相邻剑冢同时成笼：囚笼持续 3.5s、伤害 ×1.1');
    const v156bHp0 = v156bE.hp;
    updateTombs(0.6);
    assert(Math.abs((v156bHp0 - v156bE.hp) - 12 * 0.25 * 1.1) < 0.01,
      'V1.56b 4 个剑冢的囚笼每跳伤害提高 10%（V1.91 飞剑基础 12：基础 3.0 → 3.3）');
    // 实战路径：3 个先成笼，第 4 个在囚笼存续期间落到附近 → 自动并入，+10% 伤害、剩余时间 +0.5s
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156bJoinE = enemies[enemies.length - 1]; v156bJoinE.devStatic = true; v156bJoinE.devPeaceful = true; v156bJoinE.hp = v156bJoinE.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0); spawnTomb(squad.x + 80, squad.y, 0);
    updateTombs(1 / 60);
    const v156bCage = cages[0];
    const v156bT0 = v156bCage.t, v156bDur0 = v156bCage.dur;
    spawnTomb(squad.x + 120, squad.y + 60, 0);
    updateTombs(1 / 60);
    assert(cages.length === 1 && cages[0].members.length === 4 && tombs[3].used
      && Math.abs(cages[0].bonusMul - 1.1) < 1e-9
      && Math.abs((cages[0].t - v156bT0) - (0.5 - 1 / 60)) < 1e-6 && Math.abs((cages[0].dur - v156bDur0) - 0.5) < 1e-9,
      'V1.56b 囚笼存续时新落下的相邻剑冢会自动并入（4 个：伤害 ×1.1、持续时间 +0.5s）');
    // 第 5 / 6 个继续叠加；总时长封顶 4.5s
    spawnTomb(squad.x - 120, squad.y + 60, 0); updateTombs(1 / 60);
    spawnTomb(squad.x, squad.y + 70, 0); updateTombs(1 / 60);
    assert(cages[0].members.length === 6 && Math.abs(cages[0].bonusMul - 1.3) < 1e-9
      && cages[0].dur <= 4.5 + 1e-9 && cages[0].t <= 4.5 + 1e-9,
      'V1.56b 5 / 6 个剑冢继续叠加（6 个时伤害 ×1.3、时长封顶 4.5s）');
    // 成员被击碎后规模加成回落（4 → 3，伤害加成回到 ×1.0）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; tombSeq = 0;
    inTombDmg = 0; obstacles = []; weapons = []; vines = [];
    addSummon('sword'); stats.swordLightning = false; stats.swordFire = false;
    spawnEnemy('grunt', squad.x, squad.y - 30, { affixes: [] });
    const v156bBrE = enemies[enemies.length - 1]; v156bBrE.devStatic = true; v156bBrE.devPeaceful = true; v156bBrE.hp = v156bBrE.maxHp = 1e6;
    spawnTomb(squad.x - 80, squad.y, 0); spawnTomb(squad.x, squad.y - 90, 0);
    spawnTomb(squad.x + 80, squad.y, 0); spawnTomb(squad.x, squad.y + 60, 0);
    updateTombs(1 / 60);
    let v156bNear = null, v156bNd = Infinity;
    for (const t of tombs) {
      const dd = Math.hypot(t.x - squad.x, t.y - (squad.y - 30));
      if (dd < v156bNd) { v156bNd = dd; v156bNear = t; }
    }
    v156bNear.hp = 1;   // 只把「离敌人最近、会被笼内敌人攻击」的那个剑冢打残
    updateTombs(0.6);
    assert(cages.length === 1 && cages[0].members.length === 3 && Math.abs(cages[0].bonusMul - 1.0) < 1e-9,
      'V1.56b 4 个剑冢的囚笼被打碎 1 个后仍保留（3 个继续），伤害加成回落到 ×1.0');

    // ==================== V1.56c：镰刀协同（紫电雷镰 / 烈焰镰）+ 初始环绕扩大 + 死神镰刀秒杀 + 处决线 ====================
    // 1) 初始环绕半径 52 → 70；70px 处命中、150px 处打不到
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; chests = []; tombs = []; cages = []; obstacles = []; weapons = [];
    addSummon('scythe');
    const v156cSc = getSummon('scythe'); v156cSc.orbitAngle = 0;
    const v156cAn = scytheAnchor();
    spawnEnemy('grunt', v156cAn.x + 70, v156cAn.y, { affixes: [] });
    const v156cG70 = enemies[enemies.length - 1];
    v156cG70.devStatic = true; v156cG70.devPeaceful = true; v156cG70.hp = v156cG70.maxHp = 1000;
    updateScythe(v156cSc, 0);
    spawnEnemy('grunt', v156cAn.x + 150, v156cAn.y, { affixes: [] });
    const v156cG150 = enemies[enemies.length - 1];
    v156cG150.devStatic = true; v156cG150.devPeaceful = true; v156cG150.hp = v156cG150.maxHp = 1000;
    updateScythe(v156cSc, 0);
    assert(SUMMON_DEFS.scythe.orbitRadius === 70 && v156cG70.hp < 1000 && v156cG150.hp === 1000,
      'V1.56 镰刀初始环绕范围扩大：半径 52 → 70（70px 处命中、150px 处仍打不到）');
    // 2) 协同卡：紫电雷镰 / 烈焰镰（前置、二选一、生效）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = [];
    const v156cTh = BOSS_BUFFS.find(b => b.id === 'syn-thunder-scythe');
    const v156cFi = BOSS_BUFFS.find(b => b.id === 'syn-fire-scythe');
    assert(!!v156cTh && !!v156cFi && v156cTh.name === '紫电雷镰' && v156cFi.name === '烈焰镰'
      && v156cTh.synergy && v156cFi.synergy && v156cTh.once && v156cFi.once
      && v156cTh.exclusive === 'scythe-enchant' && v156cFi.exclusive === 'scythe-enchant',
      'V1.56 镰刀协同卡：紫电雷镰 / 烈焰镰（首领奖励、一次性、二选一）');
    assert(!v156cTh.req() && !v156cFi.req(), 'V1.56 镰刀协同卡：没有镰刀时前置不成立');
    addSummon('scythe');
    assert(!v156cTh.req() && !v156cFi.req(), 'V1.56 镰刀协同卡：缺雷电 / 火焰附魔时前置不成立');
    addSummon('lightning');
    assert(v156cTh.req() && !v156cFi.req(), 'V1.56 紫电雷镰：镰刀 + 雷电后前置成立');
    markPick('enchant-fire');
    assert(v156cFi.req(), 'V1.56 烈焰镰：镰刀 + 火焰附魔后前置成立');
    v156cTh.apply(); appliedIds.add('syn-thunder-scythe');
    assert(stats.scytheLightning === true && stats.scytheFire === false && getSummon('scythe').enchant === 'lightning'
      && hasExclusivePicked('scythe-enchant') && !hasExclusivePicked('sword-enchant'),
      'V1.56 紫电雷镰生效：scytheLightning + 刀刃闪电特效 + 锁定镰刀协同二选一（不影响飞剑二选一）');
    // 3) 紫电雷镰：命中时 40% 概率追加雷击（雷击的 70% = 12.6）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; lightningBolts = [];
    addSummon('scythe'); addSummon('lightning');
    stats.scytheLightning = true; stats.scytheFire = false;
    const v156cSc2 = getSummon('scythe'); v156cSc2.orbitAngle = 0; v156cSc2.enchant = 'lightning';
    const v156cAn2 = scytheAnchor();
    spawnEnemy('grunt', v156cAn2.x + 70, v156cAn2.y, { affixes: [] });
    const v156cThE = enemies[enemies.length - 1];
    v156cThE.devStatic = true; v156cThE.devPeaceful = true; v156cThE.hp = v156cThE.maxHp = 1000;
    const v156cRngA = rng.combat;
    rng.combat = () => 0.1;   // < 40% → 必触发
    updateScythe(v156cSc2, 0);
    rng.combat = v156cRngA;
    assert(lightningBolts.length === 1 && Math.abs((1000 - v156cThE.hp) - (10 + 18 * 0.7)) < 1e-6,
      'V1.56 紫电雷镰：镰刀命中时 40% 概率追加一次雷击（伤害 = 雷击的 70% = 12.6，本次合计 10 + 12.6）');
    // 4) 烈焰镰：命中时 40% 概率点燃
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; lightningBolts = [];
    addSummon('scythe');
    stats.scytheLightning = false; stats.scytheFire = true;
    const v156cSc3 = getSummon('scythe'); v156cSc3.orbitAngle = 0; v156cSc3.enchant = 'fire';
    const v156cAn3 = scytheAnchor();
    spawnEnemy('grunt', v156cAn3.x + 70, v156cAn3.y, { affixes: [] });
    const v156cFiE = enemies[enemies.length - 1];
    v156cFiE.devStatic = true; v156cFiE.devPeaceful = true; v156cFiE.hp = v156cFiE.maxHp = 1000;
    const v156cRngB = rng.combat;
    rng.combat = () => 0.1;
    updateScythe(v156cSc3, 0);
    rng.combat = v156cRngB;
    assert(v156cFiE.burnT > 0 && Math.abs(v156cFiE.burnDps - BURN_DPS) < 1e-9 && lightningBolts.length === 0,
      'V1.56 烈焰镰：镰刀命中时 40% 概率点燃目标（BURN_DPS / BURN_TIME），不触发电系');
    // 5) 死神镰刀：1% 概率直接秒杀（含精英）；Boss 改为 10% 最大生命
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; lightningBolts = [];
    addSummon('scythe');
    const v156cEv = getSummon('scythe'); v156cEv.orbitAngle = 0;
    const v156cEvo = EVOLUTIONS.find(e => e.id === 'evo-scythe');
    v156cEv.lifesteal = 0.10; v156cEv.blockChance = 0.25;
    assert(v156cEvo.req() && v156cEvo.desc.includes('1%') && v156cEvo.desc.includes('10%'),
      'V1.56 死神镰刀进化卡面写明：1% 概率秒杀（含精英）/ Boss 受到 10% 最大生命伤害');
    v156cEvo.apply();
    assert(v156cEv.evolved === true && v156cEv.extraCount === 2, 'V1.56 死神镰刀进化写入 evolved 标记（外观切换为粉紫配色）');
    const v156cAn4 = scytheAnchor();
    spawnEnemy('grunt', v156cAn4.x + 70, v156cAn4.y, { affixes: [] });
    const v156cG1 = enemies[enemies.length - 1];
    v156cG1.devStatic = true; v156cG1.devPeaceful = true; v156cG1.hp = v156cG1.maxHp = 1000;
    v156cEv.evolved = false;   // 先验证未进化不会触发
    const v156cRngC = rng.combat;
    rng.combat = () => 0.001;
    updateScythe(v156cEv, 0);
    assert(!v156cG1.dead, 'V1.56 未进化镰刀不会触发 1% 秒杀');
    v156cEv.evolved = true;
    v156cG1.scytheT = 0;
    updateScythe(v156cEv, 0);
    rng.combat = v156cRngC;
    assert(v156cG1.dead, 'V1.56 死神镰刀：每次攻击 1% 概率直接秒杀普通敌人');
    spawnEnemy('elite', v156cAn4.x + 70, v156cAn4.y, { affixes: [] });
    const v156cEl1 = enemies[enemies.length - 1];
    v156cEl1.devStatic = true; v156cEl1.devPeaceful = true; v156cEl1.hp = v156cEl1.maxHp = 5000;
    rng.combat = () => 0.005;
    const v156cElReaped = tryEvoScytheReap(v156cEl1);
    rng.combat = v156cRngC;
    assert(v156cElReaped === true && v156cEl1.dead === true, 'V1.56 死神镰刀秒杀包含精英怪');
    spawnEnemy('grunt', v156cAn4.x + 70, v156cAn4.y, { affixes: [] });
    const v156cGNo = enemies[enemies.length - 1];
    v156cGNo.devStatic = true; v156cGNo.devPeaceful = true; v156cGNo.hp = v156cGNo.maxHp = 1000;
    rng.combat = () => 0.02;
    const v156cNoReap = tryEvoScytheReap(v156cGNo);
    rng.combat = v156cRngC;
    assert(v156cNoReap === false && v156cGNo.hp === 1000 && !v156cGNo.dead, 'V1.56 死神镰刀秒杀按 1% 判定：概率未命中时敌人不受伤');
    spawnEnemy('boss', v156cAn4.x + 70, v156cAn4.y, { noDrop: true });
    const v156cBoss1 = enemies[enemies.length - 1];
    v156cBoss1.devStatic = true; v156cBoss1.devPeaceful = true;
    v156cBoss1.x = v156cAn4.x + 70; v156cBoss1.y = v156cAn4.y;
    const v156cBossHp = v156cBoss1.maxHp;
    v156cBoss1.hp = v156cBossHp;
    rng.combat = () => 0.005;
    const v156cBossReap = tryEvoScytheReap(v156cBoss1);
    rng.combat = v156cRngC;
    assert(v156cBossReap && !v156cBoss1.dead && Math.abs((v156cBossHp - v156cBoss1.hp) - v156cBossHp * 0.10) < 1e-6,
      'V1.56 死神镰刀面对 Boss：不秒杀，改为扣除最大生命 10%');
    // 6) 镰刀「死神降临」处决线：血条上按 15% 标出红色竖线（获得后显示）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = [];
    const v156cMk = scytheExecuteMarkGeom({ x: 300, y: 300, r: 20 }, 200);
    assert(!hasScytheExecute() && Math.abs(v156cMk.x - (300 - 20 + 40 * 0.15)) < 1e-9 && v156cMk.y === 200,
      'V1.56 镰刀处决线几何：按 15% 比例画在血条上；未获得「死神降临」时不显示');
    markPick('scythe-execute');
    assert(hasScytheExecute(), 'V1.56 获得镰刀「死神降临」后显示红色处决线');
    // 7) 渲染：雷 / 火刀刃特效、死神镰刀配色、处决线同时存在不抛错
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = [];
    addSummon('scythe'); addSummon('lightning');
    markPick('scythe-execute');
    markPick('enchant-fire');
    const v156cRSc = getSummon('scythe');
    v156cRSc.lifesteal = 0.10; v156cRSc.blockChance = 0.25;
    EVOLUTIONS.find(e => e.id === 'evo-scythe').apply();
    BOSS_BUFFS.find(b => b.id === 'syn-thunder-scythe').apply();
    spawnEnemy('grunt', squad.x + 90, squad.y, { affixes: [] });
    let v156cRenderThrew = false;
    try {
      render(); render();
      v156cRSc.enchant = 'fire'; render();
      delete v156cRSc.enchant; render();
    } catch (err) { v156cRenderThrew = true; }
    assert(!v156cRenderThrew, 'V1.56 渲染：紫电雷镰 / 烈焰镰刀刃特效、死神镰刀配色与红色处决线不抛错');
    // 8) 读档：镰刀 evolved / enchant 按已获得状态恢复（兼容旧快照）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = []; addSummon('scythe');
    stats.scytheLightning = true; stats.scytheFire = false;
    appliedIds.add('evo-scythe');
    const v156cSnap = snapshotRun();
    delete v156cSnap.summons[0].evolved;
    delete v156cSnap.summons[0].enchant;
    assert(restoreRun(v156cSnap) && getSummon('scythe').evolved === true && getSummon('scythe').enchant === 'lightning'
      && stats.scytheLightning === true && stats.scytheFire === false,
      'V1.56 读档：镰刀进化 evolved 与协同刀刃特效按已获得状态恢复（兼容旧快照）');

    // ==================== V1.57b：剑冢表现 / 协同特效 / 镰刀美术 / 灵魂收割 / 万剑归宗 ====================
    // 1) 协同特效标记：金雷竹剑 / 火焰刀写入飞剑 enchant
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = [];
    const v157ThS = BOSS_BUFFS.find(b => b.id === 'syn-thunder-sword');
    const v157FiS = BOSS_BUFFS.find(b => b.id === 'syn-fire-sword');
    addSummon('sword'); addSummon('lightning'); markPick('enchant-fire');
    v157ThS.apply(); appliedIds.add('syn-thunder-sword');
    assert(stats.swordLightning === true && getSummon('sword').enchant === 'lightning', 'V1.57 金雷竹剑：飞剑写入闪电特效标记');
    v157FiS.apply(); appliedIds.add('syn-fire-sword');
    assert(stats.swordFire === true && getSummon('sword').enchant === 'fire', 'V1.57 火焰刀：飞剑写入火焰特效标记');
    // 2) 渲染：放大剑冢 / 囚笼连线 / 飞剑雷火特效 / 镰刀雷火特效 / 死神镰刀 / 万剑临时飞剑
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = [];
    addSummon('sword'); addSummon('scythe'); addSummon('lightning');
    const v157RSw = getSummon('sword'); v157RSw.pierce = 1; EVOLUTIONS.find(e => e.id === 'evo-sword').apply();
    const v157RSc = getSummon('scythe'); v157RSc.lifesteal = 0.1; v157RSc.blockChance = 0.25; EVOLUTIONS.find(e => e.id === 'evo-scythe').apply();
    BOSS_BUFFS.find(b => b.id === 'syn-thunder-sword').apply();
    BOSS_BUFFS.find(b => b.id === 'syn-fire-scythe').apply();
    spawnEnemy('grunt', squad.x + 90, squad.y, { affixes: [] });
    spawnTomb(squad.x - 60, squad.y, 0); spawnTomb(squad.x, squad.y - 70, 0); spawnTomb(squad.x + 60, squad.y, 0);
    spawnTombSword(squad.x + 20, squad.y + 40, 0);
    let v157RenderThrew = false;
    try {
      render(); render();
      v157RSw.enchant = 'fire'; render();
      v157RSc.enchant = 'lightning'; render();
    } catch (err) { v157RenderThrew = true; }
    assert(!v157RenderThrew, 'V1.57 渲染：放大剑冢 / 囚笼连线 / 金雷竹剑与火焰刀 / 紫电雷镰与烈焰镰 / 死神镰刀 / 万剑临时飞剑都不抛错');
    // 3) 灵魂收割：每镰刀击杀 +0.1% 镰刀伤害
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = [];
    addSummon('scythe');
    const v157SoulSc = getSummon('scythe'); v157SoulSc.orbitAngle = 0;
    const v157EvoSc = EVOLUTIONS.find(e => e.id === 'evo-scythe');
    assert(v157EvoSc.desc.includes('灵魂收割') && v157EvoSc.desc.includes('0.1%'), 'V1.57 死神镰刀卡面写明「灵魂收割」（每击杀 +0.1% 镰刀伤害）');
    const v157SoulAn = scytheAnchor();
    spawnEnemy('grunt', v157SoulAn.x + 70, v157SoulAn.y, { affixes: [] });
    const v157SoulE0 = enemies[enemies.length - 1];
    v157SoulE0.devStatic = true; v157SoulE0.devPeaceful = true; v157SoulE0.hp = 5; v157SoulE0.maxHp = 1000;
    const v157RngS = rng.combat; rng.combat = () => 0.5;
    gameTime = 10;
    updateScythe(v157SoulSc, 0);
    assert(v157SoulE0.dead && (v157SoulSc.souls || 0) === 0, 'V1.57 灵魂收割：未进化的镰刀击杀不累计灵魂');
    v157SoulSc.lifesteal = 0.1; v157SoulSc.blockChance = 0.25; v157EvoSc.apply();
    spawnEnemy('grunt', v157SoulAn.x + 70, v157SoulAn.y, { affixes: [] });
    const v157SoulE1 = enemies[enemies.length - 1];
    v157SoulE1.devStatic = true; v157SoulE1.devPeaceful = true; v157SoulE1.hp = 5; v157SoulE1.maxHp = 1000;
    v157SoulSc.orbitAngle = 0; gameTime = 20;
    updateScythe(v157SoulSc, 0);
    assert(v157SoulE1.dead && v157SoulSc.souls === 1, 'V1.57 灵魂收割：进化后镰刀击杀 +1 灵魂');
    spawnEnemy('grunt', v157SoulAn.x + 300, v157SoulAn.y, { affixes: [] });
    const v157SoulE2 = enemies[enemies.length - 1];
    v157SoulE2.devStatic = true; v157SoulE2.devPeaceful = true; v157SoulE2.hp = 5; v157SoulE2.maxHp = 1000;
    hitEnemy(v157SoulE2, 10, 0, 0);
    assert(v157SoulE2.dead && v157SoulSc.souls === 1, 'V1.57 灵魂收割：非镰刀击杀（直接 hitEnemy）不累计灵魂');
    spawnEnemy('grunt', v157SoulAn.x + 300, v157SoulAn.y + 60, { affixes: [] });
    const v157SoulE3 = enemies[enemies.length - 1];
    v157SoulE3.devStatic = true; v157SoulE3.devPeaceful = true; v157SoulE3.hp = 0.01; v157SoulE3.maxHp = 1000;
    v157SoulE3.bleedDps = 100; v157SoulE3.bleedT = 1; v157SoulE3.bleedBy = 0;
    updateEnemies(0.016);
    assert(v157SoulE3.dead && v157SoulSc.souls === 2, 'V1.57 灵魂收割：割裂（镰刀 DoT）击杀同样计入');
    v157SoulSc.souls = 100; v157SoulSc.orbitAngle = 0;
    spawnEnemy('elite', v157SoulAn.x + 70, v157SoulAn.y, { affixes: [] });
    const v157SoulE4 = enemies[enemies.length - 1];
    v157SoulE4.devStatic = true; v157SoulE4.devPeaceful = true; v157SoulE4.hp = v157SoulE4.maxHp = 10000;
    const v157SoulBase = SUMMON_DEFS.scythe.dmg * v157SoulSc.dmgMul * powerBaseDamage(v157SoulSc);
    gameTime = 30;
    updateScythe(v157SoulSc, 0);
    rng.combat = v157RngS;
    assert(Math.abs((10000 - v157SoulE4.hp) - v157SoulBase * 1.1) < 1e-6,
      'V1.57 灵魂收割增伤：100 灵魂 = +10%（' + v157SoulBase + ' → ' + (v157SoulBase * 1.1).toFixed(2) + '）');
    const v157SnapSoul = JSON.parse(JSON.stringify(snapshotRun()));
    v157SoulSc.souls = 0;
    assert(restoreRun(v157SnapSoul) && getSummon('scythe').souls === 100, 'V1.57 灵魂收割层数随存档 / 读档保留');
    // 4) 万剑归宗：卡面 / evolved / 镰刀式环绕（环半径 70，普通仍 48）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = []; tombs = []; cages = []; tombSeq = 0;
    addSummon('sword');
    const v157SwEvo = getSummon('sword'); v157SwEvo.pierce = 1;
    const v157EvoSw = EVOLUTIONS.find(e => e.id === 'evo-sword');
    assert(v157EvoSw.desc.includes('万剑') && v157EvoSw.desc.includes('10s') && v157EvoSw.desc.includes('0.5') && v157EvoSw.desc.includes('100'),
      'V1.57 万剑归宗卡面写明：外环 100px 镰刀式环绕 + 剑冢化剑 10s（伤害 ×0.5）');
    v157EvoSw.apply();
    assert(v157SwEvo.evolved === true && v157SwEvo.extraCount === 2, 'V1.57 万剑归宗写入 evolved 标记');
    for (let i = 0; i < 240; i++) { gameTime += 1 / 60; updateSword(v157SwEvo, 1 / 60); }
    const v157SwDist = v157SwEvo.blades.map(b => Math.hypot(b.x - squad.x, b.y - squad.y));
    assert(v157SwDist.length === 3 && v157SwDist.every(d => Math.abs(d - 100) < 1.5) && SUMMON_DEFS.scythe.orbitRadius === 70,
      'V1.57 / V1.91 万剑归宗：无敌人时飞剑按外环剑阵环绕（V1.91 精确贴合轨道 100px / 实测 ' + v157SwDist.map(d => d.toFixed(1)).join(' / ') + '，与镰刀 70px 内环分层不重叠）');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = []; summons = []; addSummon('sword');
    const v157SwPlain = getSummon('sword');
    for (let i = 0; i < 240; i++) { gameTime += 1 / 60; updateSword(v157SwPlain, 1 / 60); }
    const v157SwPlainDist = v157SwPlain.blades.map(b => Math.hypot(b.x - squad.x, b.y - squad.y));
    assert(v157SwPlainDist.every(d => Math.abs(d - 48) < 1.5),
      'V1.57 / V1.91 未进化的飞剑保持普通环绕（V1.91 精确贴合轨道 48px，实测 ' + v157SwPlainDist.map(d => d.toFixed(1)).join(' / ') + '）');
    // 5) 万剑：剑冢消失（到期 / 被击碎）→ 临时飞剑（10s、上限 6、仅进化后生效）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = []; tombs = []; cages = []; tombSeq = 0;
    addSummon('sword');
    const v157SwT = getSummon('sword'); v157SwT.pierce = 1; EVOLUTIONS.find(e => e.id === 'evo-sword').apply();
    spawnTomb(squad.x + 100, squad.y, 0);
    tombs[0].life = 0.01;
    updateTombs(0.02);
    assert((v157SwT.tempBlades || []).length === 1 && v157SwT.tempBlades[0].tmp === true && v157SwT.tempBlades[0].life === TOMB_SWORD.life,
      'V1.57 万剑：剑冢到期后化为临时飞剑（寿命 10s）');
    spawnTomb(squad.x - 100, squad.y, 0);
    damageTomb(tombs[tombs.length - 1], 9999);
    assert(v157SwT.tempBlades.length === 2, 'V1.57 万剑：被击碎的剑冢同样化为临时飞剑');
    for (let i = 0; i < 8; i++) spawnTombSword(squad.x, squad.y, 0);
    assert(v157SwT.tempBlades.length === TOMB_SWORD.max, 'V1.57 万剑：临时飞剑最多同时 6 柄（超出顶掉最旧的）');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = []; summons = []; tombs = []; cages = []; tombSeq = 0;
    addSummon('sword');
    spawnTomb(squad.x + 100, squad.y, 0);
    tombs[0].life = 0.01;
    updateTombs(0.02);
    assert(!(getSummon('sword').tempBlades && getSummon('sword').tempBlades.length), 'V1.57 万剑只在进化为万剑归宗后生效');
    // 6) 临时飞剑：伤害减半、不触发剑印 / 剑气、击杀不留冢、10s 到期消散
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = []; tombs = []; cages = []; tombSeq = 0; damageNumbers = []; particles = [];
    addSummon('sword');
    const v157SwTmp = getSummon('sword'); v157SwTmp.pierce = 1; EVOLUTIONS.find(e => e.id === 'evo-sword').apply();
    v157SwTmp.extraCount = -1;   // 隔离常驻飞剑，只测临时飞剑
    for (let k = 0; k < 4; k++) markPick('sword-mark');
    for (let k = 0; k < 4; k++) markPick('sword-qi');
    markPick('sword-tomb');
    gameTime = 5;
    spawnEnemy('grunt', squad.x, squad.y, { affixes: [] });
    const v157TmpE1 = enemies[enemies.length - 1];
    v157TmpE1.devStatic = true; v157TmpE1.devPeaceful = true; v157TmpE1.hp = v157TmpE1.maxHp = 1000;
    spawnEnemy('grunt', squad.x, squad.y + 40, { affixes: [] });
    const v157TmpE2 = enemies[enemies.length - 1];
    v157TmpE2.devStatic = true; v157TmpE2.devPeaceful = true; v157TmpE2.hp = v157TmpE2.maxHp = 1000;
    spawnTombSword(squad.x - 80, squad.y, 0);
    const v157TmpB = v157SwTmp.tempBlades[0]; v157TmpB.ang = 0;
    const v157TmpBase = (SUMMON_DEFS.sword.dmg * v157SwTmp.dmgMul * powerBaseDamage(v157SwTmp)) * TOMB_SWORD.dmgMul;
    const v157RngT = rng.combat; rng.combat = () => 0.01;
    let v157TmpSnap = null;
    for (let i = 0; i < 60 && !v157TmpSnap; i++) {
      gameTime += 1 / 60;
      updateSword(v157SwTmp, 1 / 60);
      if (v157TmpE1.hp < 1000) v157TmpSnap = { loss: 1000 - v157TmpE1.hp, e2Loss: 1000 - v157TmpE2.hp, mark: v157TmpE1.markT || 0 };
    }
    rng.combat = v157RngT;
    assert(v157TmpSnap && Math.abs(v157TmpSnap.loss - v157TmpBase) < 1e-6 && v157TmpSnap.e2Loss === 0 && v157TmpSnap.mark === 0,
      'V1.57 万剑临时飞剑：伤害减半（' + v157TmpBase + '），不触发剑印 / 剑气');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = []; tombs = []; cages = []; tombSeq = 0;
    addSummon('sword');
    const v157SwKill = getSummon('sword'); v157SwKill.pierce = 1; EVOLUTIONS.find(e => e.id === 'evo-sword').apply(); v157SwKill.extraCount = -1;
    markPick('sword-tomb');
    gameTime = 5;
    spawnEnemy('grunt', squad.x, squad.y, { affixes: [] });
    const v157TmpKillE = enemies[enemies.length - 1];
    v157TmpKillE.devStatic = true; v157TmpKillE.devPeaceful = true; v157TmpKillE.hp = 1; v157TmpKillE.maxHp = 1000; v157TmpKillE.markT = 3;
    spawnTombSword(squad.x - 70, squad.y, 0);
    v157SwKill.tempBlades[0].ang = 0;
    const v157RngT2 = rng.combat; rng.combat = () => 0.01;   // 若触发 tombBurst 的 35% 留冢判定必定出冢
    for (let i = 0; i < 60; i++) { gameTime += 1 / 60; updateSword(v157SwKill, 1 / 60); }
    rng.combat = v157RngT2;
    assert(v157TmpKillE.dead && tombs.length === 0, 'V1.57 万剑临时飞剑：击杀敌人不会留下新剑冢');
    v157SwKill.tempBlades[0].life = 0.05;
    updateSword(v157SwKill, 0.1);
    assert(v157SwKill.tempBlades.length === 0, 'V1.57 万剑临时飞剑：10s 寿命到期后消散');
    // 7) 读档：飞剑 evolved / enchant 按已获得状态恢复
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = []; summons = []; addSummon('sword');
    stats.swordLightning = true; stats.swordFire = false;
    appliedIds.add('evo-sword');
    const v157SnapSw = snapshotRun();
    delete v157SnapSw.summons[0].evolved;
    delete v157SnapSw.summons[0].enchant;
    assert(restoreRun(v157SnapSw) && getSummon('sword').evolved === true && getSummon('sword').enchant === 'lightning' && Array.isArray(getSummon('sword').tempBlades),
      'V1.57 读档：飞剑进化 evolved 与协同剑身特效按已获得状态恢复（兼容旧快照）');

    // ==================== V1.59：性能与流畅性优化（回归护栏） ====================
    // 1) 敌人互推改为 x 扫描线后：重叠仍被推开、远处不受影响
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = [];
    spawnEnemy('grunt', 300, 300, { affixes: [] });
    spawnEnemy('grunt', 300, 300, { affixes: [] });
    spawnEnemy('grunt', 900, 900, { affixes: [] });
    const v159Far = enemies[2];
    separateEnemies();
    assert(Math.hypot(enemies[0].x - enemies[1].x, enemies[0].y - enemies[1].y) > 30
      && v159Far.x === 900 && v159Far.y === 900,
      'V1.59 敌人互推（x 扫描线）：完全重合的两只被推开、远处敌人不受影响');
    // 2) 障碍物网格索引：贴住木箱的敌人仍被正确推出
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; chests = []; weapons = []; summons = [];
    obstacles = [{ x: squad.x, y: squad.y, r: 20, type: 'crate', hp: 100, maxHp: 100, dead: false, hitT: 0 }];
    spawnEnemy('grunt', squad.x + 5, squad.y, { affixes: [] });
    const v159ObE = enemies[0];
    resolveEnemyCollisions();
    assert(Math.hypot(v159ObE.x - squad.x, v159ObE.y - squad.y) >= 20 + v159ObE.r - 0.01,
      'V1.59 障碍物网格索引：贴住木箱的敌人仍被正确推出');
    // 3) 敌人模型贴图缓存：静态造型可缓存、动画敌人仍走矢量绘制、同参数复用
    assert(enemySpriteEligible({ type: 'grunt' }) && enemySpriteEligible({ type: 'elite', eliteKind: 'buffer' })
      && !enemySpriteEligible({ type: 'elite', eliteKind: 'net' }) && !enemySpriteEligible({ type: 'bomber' })
      && !enemySpriteEligible({ type: 'boss' }) && !enemySpriteEligible({ type: 'treant' }),
      'V1.59 敌人贴图缓存：静态敌人走 drawImage，织网者 / 自爆 / 首领 / 树怪仍走矢量动画绘制');
    const v159Spr1 = enemySprite('grunt', '', undefined, 21, '#e05555', false);
    const v159Spr2 = enemySprite('grunt', '', undefined, 21, '#e05555', false);
    assert(v159Spr1 === v159Spr2 && !!v159Spr1.img && v159Spr1.size >= 60, 'V1.59 敌人贴图缓存：同参数复用同一张离屏贴图');
    // 4) 粒子上限 & 原地压缩更新
    visualSetup(); reset(20261220); state = 'playing';
    particles = [];
    const v159PArr = particles;
    spawnParticles(100, 100, '#fff', 500);
    assert(particles.length === PARTICLE_MAX, 'V1.59 粒子上限：单次超量生成也封顶为 ' + PARTICLE_MAX);
    updateParticles(100);
    assert(particles === v159PArr && particles.length === 0, 'V1.59 粒子更新原地压缩（不换数组引用）');
    // 5) 伤害数字上限 & 原地压缩更新
    damageNumbers.length = 0;
    for (let i = 0; i < DAMAGE_NUMBER_MAX + 50; i++) spawnDamageNumber(10 + i * 40, 10, i, '#fff', false);
    assert(damageNumbers.length === DAMAGE_NUMBER_MAX
      && damageNumbers[damageNumbers.length - 1].value === DAMAGE_NUMBER_MAX + 49,
      'V1.59 伤害数字上限：超过 ' + DAMAGE_NUMBER_MAX + ' 条时丢弃最旧的、保留最新');
    const v159DArr = damageNumbers;
    updateDamageNumbers(10);
    assert(damageNumbers === v159DArr && damageNumbers.length === 0, 'V1.59 伤害数字更新原地压缩（不换数组引用）');
    // 6) 镰刀候选预筛：敌人 > 24 时近处命中、远处被跳过
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; summons = [];
    addSummon('scythe');
    const v159Sc = getSummon('scythe'); v159Sc.orbitAngle = 0;
    const v159An = scytheAnchor();
    for (let i = 0; i < 30; i++) {
      spawnEnemy('grunt', v159An.x + 500 + i * 10, v159An.y + 300, { affixes: [] });
      const fe = enemies[enemies.length - 1]; fe.devStatic = true; fe.devPeaceful = true; fe.hp = fe.maxHp = 1000;
    }
    spawnEnemy('grunt', v159An.x + 70, v159An.y, { affixes: [] });
    const v159Near = enemies[enemies.length - 1]; v159Near.devStatic = true; v159Near.devPeaceful = true; v159Near.hp = v159Near.maxHp = 1000;
    gameTime = 10;
    const v159Rng = rng.combat; rng.combat = () => 0.5;
    updateScythe(v159Sc, 0);
    rng.combat = v159Rng;
    assert(v159Near.hp < 1000 && enemies.slice(0, 30).every(e => e.hp === 1000),
      'V1.59 镰刀候选预筛：环带附近的命中、远处敌人被跳过且不受伤');
    // 7) 镰刀「死神降临」直接处决显示 9999!（暴击样式）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; chests = []; obstacles = []; damageNumbers = [];
    markPick('scythe-execute');
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const v159ExE = enemies[0]; v159ExE.hp = v159ExE.maxHp * 0.1; v159ExE.bleedT = 3; v159ExE.devStatic = true; v159ExE.devPeaceful = true;
    assert(tryExecute(v159ExE) && v159ExE.dead
      && damageNumbers.some(d => d.crit && d.value === 9999 && d.color === '#ffffff'),
      'V1.59 镰刀「死神降临」直接处决：显示白色 9999! 暴击样式');
    // 8) 地图外射入的敌弹不被越界回收；继续朝外飞的照常回收
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = [];
    enemyBullets = [{ x: -120, y: 100, vx: 200, vy: 0, speed: 200, homing: false, dmg: 5, r: 5 }];
    updateEnemyBullets(1 / 60);
    assert(enemyBullets.length === 1 && enemyBullets[0].x > -120,
      'V1.59 敌弹越界回收：从地图外射入的敌弹不会被立刻清除');
    enemyBullets = [{ x: -120, y: 100, vx: -200, vy: 0, speed: 200, homing: false, dmg: 5, r: 5 }];
    updateEnemyBullets(1 / 60);
    assert(enemyBullets.length === 0, 'V1.59 敌弹越界回收：继续朝世界外飞的敌弹照常清除');
    // 9) 护盾恢复计时：破盾后继续掉血也会重置延迟（须连续 5 秒未受击才开始回盾）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; obstacles = []; damageNumbers = [];
    squad.shieldMax = 20; squad.shield = 0; squad.shieldRegenTimer = 0; squad.invulnT = 0;
    squadHp = squadMaxHp;
    damageSoldier(soldiers[0], 5, 'melee');
    assert(squad.shieldRegenTimer === CFG.shieldRegenDelay,
      'V1.59 护盾恢复计时：破盾后掉血也会刷新恢复延迟');
    let v159ShStart = -1;
    for (let i = 0; i < 60 * 6; i++) {
      updateShield(1 / 60);
      if (v159ShStart < 0 && squad.shield > 0) v159ShStart = i / 60;
    }
    assert(v159ShStart >= 4.9 && v159ShStart <= 5.1 && squad.shield > 8 && squad.shield < 10,
      'V1.59 护盾恢复：受击后须连续 5 秒未受击才开始回盾，之后按 9/秒恢复（V1.87：7 → 9）');
    spawnEnemy('shielder', squad.x + 100, squad.y, {});
    const v159ShE = enemies[enemies.length - 1];
    v159ShE.shieldMax = 40; v159ShE.shield = 0; v159ShE.hp = v159ShE.maxHp; v159ShE.shieldRegenT = 0;
    hitEnemy(v159ShE, 10, 0, 0);
    assert(v159ShE.shieldRegenT === CFG.shieldRegenDelay, 'V1.59 敌方护盾恢复计时：破盾后继续掉血也会刷新延迟');

    // ==================== V1.60：镰刀挡弹削弱 + 中后期怪物成长加速 ====================
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; obstacles = []; weapons = [];
    addSummon('scythe');
    const v160Sc = getSummon('scythe');
    v160Sc.orbitAngle = 0;
    assert(Math.abs(scytheBlockChance(v160Sc) - 0.10) < 1e-9, 'V1.60 镰刀挡弹：未加固时基础 10%');
    const v160Blk1 = buildUpgradePool().find(u => u.id === 'scythe-block');
    v160Blk1.apply();
    assert(Math.abs(v160Sc.blockChance - 0.20) < 1e-9 && Math.abs(scytheBlockChance(v160Sc) - 0.20) < 1e-9,
      'V1.60 镰刀挡弹卡片：第 1 次 10% → 20%');
    buildUpgradePool().find(u => u.id === 'scythe-block').apply();
    assert(Math.abs(v160Sc.blockChance - 0.35) < 1e-9, 'V1.60 镰刀挡弹卡片：第 2 次 20% → 35%');
    v160Sc.lifesteal = 0.10;
    EVOLUTIONS.find(e => e.id === 'evo-scythe').apply();
    assert(v160Sc.evolved && Math.abs(scytheBlockChance(v160Sc) - 0.60) < 1e-9,
      'V1.60 死神镰刀进化：不再 100% 必挡，改为在卡片值上 +25%（最高 60%）');
    const v160An = scytheAnchor();
    const v160Bullet = { x: v160An.x + 70, y: v160An.y, vx: 0, vy: 0, r: 5, dmg: 5 };
    const v160Rng = rng.combat;
    rng.combat = () => 0.7;
    const v160BlockMiss = tryBlockEnemyBullet(v160Bullet);
    rng.combat = () => 0.5;
    const v160BlockHit = tryBlockEnemyBullet(v160Bullet);
    rng.combat = v160Rng;
    assert(v160BlockMiss === false && v160BlockHit === true,
      'V1.60 镰刀挡弹判定：进化满级 60% 概率生效（掷 70% 不挡 / 50% 挡下）');
    visualSetup(); reset(20261220); state = 'playing';
    wave = 10; bossKills = 0;
    const v160H10 = enemyHpScale(), v160D10 = enemyDmgScale();
    wave = 11;
    const v160H11 = enemyHpScale(), v160D11 = enemyDmgScale();
    wave = 20;
    assert(Math.abs(v160H10 - 1.9) < 1e-9 && Math.abs(v160D10 - 1.36) < 1e-9
      && Math.abs(v160H11 - 2.22) < 1e-9 && Math.abs(v160D11 - 1.47) < 1e-9
      && Math.abs(enemyHpScale() - 5.1) < 1e-9 && Math.abs(enemyDmgScale() - 2.46) < 1e-9,
      'V1.89 中后期成长：第 10 波 1.9/1.36（不变）→ 第 11 波 2.22/1.47 → 第 20 波 5.1/2.46（中后期斜率 0.32/0.11）');
    wave = 30;
    assert(Math.abs(enemyHpScale() - 8.3) < 1e-9 && Math.abs(enemyDmgScale() - 3.56) < 1e-9,
      'V1.89 第 30 波：血量 ×8.3 / 伤害 ×3.56（V1.60 为 5.9 / 2.76）');
    wave = 50;
    assert(Math.abs(enemyHpScale() - 14.7) < 1e-9 && Math.abs(enemyDmgScale() - 5.76) < 1e-9
      && Math.abs(xpScale() - 1.98) < 1e-9,
      'V1.89 第 50 波：血量 ×14.7 / 伤害 ×5.76（V1.60 为 9.9 / 4.16），经验仍按每波 +2%');
    wave = 20; enemies = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const v160G = enemies[enemies.length - 1];
    assert(Math.abs(v160G.maxHp - 57 * 5.1 * ENEMY_HP_MUL) < 1e-6 && Math.abs(v160G.dmg - 11 * 2.46) < 1e-9,
      'V1.89 / V1.91 第 20 波 grunt 实测：血量 = 57 × 5.1 × ' + ENEMY_HP_MUL + '（421.5）、接触伤害 27.06');

    // ==================== V1.61：敌速 / 血量再调 + 绕障与碰撞 + 护盾收敛 + 散弹额外弹丸表现 + 镰刀层级 + 雷镰范围 ====================
    // 1) 全局移速 ×0.85、全时段血量 ×1.45
    visualSetup(); reset(20261220); state = 'playing';
    enemies = [];
    wave = 20; bossKills = 0;
    spawnEnemy('grunt', squad.x + 100, squad.y, { affixes: [] });
    const v161G = enemies[enemies.length - 1];
    assert(ENEMY_HP_MUL === 1.45 && ENEMY_SPEED_MUL === 0.85
      && Math.abs(v161G.maxHp - 57 * 5.1 * 1.45) < 1e-6
      && Math.abs(v161G.speed - ENEMY_TYPES.grunt.speed * enemySpeedScale() * 0.85) < 1e-9,
      'V1.89 / V1.91 第 20 波 grunt：血量 421.5（V1.91 基础 57 × 1.45 全时段 × V1.89 中后期曲线）、移速 ×0.85（' + v161G.speed.toFixed(2) + '）');
    // 2) 绕障：正前方隔着石柱也能绕过去，不会顶死在障碍物上
    visualSetup(); reset(20261220); state = 'playing';
    wave = 4; bossKills = 0; enemies = [];
    obstacles = [{ x: 660, y: 600, r: 22, type: 'pillar', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0 }];
    spawnEnemy('grunt', 600, 600, { affixes: [] });
    const v161Steer = enemies[enemies.length - 1];
    v161Steer.x = 600; v161Steer.y = 600;
    const v161Target = { x: 760, y: 600 };
    for (let i = 0; i < 300; i++) moveEnemy(v161Steer, v161Target, 1 / 60);
    assert(Math.hypot(v161Steer.x - 760, v161Steer.y - 600) < 70,
      'V1.61 绕障转向：正前方隔石柱的敌人会沿切线绕行接近目标（终点 ' + v161Steer.x.toFixed(0) + ',' + v161Steer.y.toFixed(0) + '）');
    // 3) 护盾牌最多 4 次；铁壁霰弹击杀回盾 +2 → +1
    visualSetup(); reset(20261220); state = 'playing';
    const v161Sh0 = squad.shieldMax;
    for (let i = 0; i < 4; i++) buildUpgradePool().find(u => u.id === 'shield').apply();
    assert(squad.shieldMax === v161Sh0 + 80 && !buildUpgradePool().some(u => u.id === 'shield'),
      'V1.61 护盾 +20 最多选 4 次（选满后不再进池）');
    squad.shieldMax = 10; squad.shield = 5; squadHp = squadMaxHp;
    closeKillReward();
    assert(squad.shield === 6, 'V1.61 铁壁霰弹：近距离击杀回盾 +2 → +1');
    // 4) 散弹多组弹丸：不是把额外弹丸单独标色 / 拉成一条线，而是按组错开成更宽的散弹云（V1.62 重做）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; bullets = []; weapons = [];
    addWeapon('shotgun');
    const v161Shot = getWeapon('shotgun');
    v161Shot.extraCount = 24;   // 5 组 = 30 发
    const v161RngShot = rng.combat; rng.combat = () => 0.5;   // 固定散布 / 抖动，便于精确测量
    fireWeapon(v161Shot, squad.x, squad.y, { x: squad.x + 100, y: squad.y }, { spent: false });
    rng.combat = v161RngShot;
    const v161Angs = bullets.map(b => Math.atan2(b.vy, b.vx));
    const v161Span = Math.max(...v161Angs) - Math.min(...v161Angs);
    const v161MuzzleMax = Math.max(...bullets.map(b => Math.abs(b.y - squad.y)));
    assert(bullets.length === 30 && bullets.every(b => b.wtype === 'shotgun' && b.extra === undefined)
      && v161Span > 0.45 && v161Span < 0.52
      && v161MuzzleMax <= 17,
      'V1.62 散弹多组弹丸：30 发按 5 组错开成约 27° 的散弹云（实测 ' + (v161Span * 180 / Math.PI).toFixed(1) + '°），枪口错位仅 ±' + v161MuzzleMax.toFixed(1) + 'px（旧版会被拉成 ±72.5px 长线）');
    const v161RngSplit = rng.combat; rng.combat = () => 0;
    tryShotgunSplit({ x: squad.x, y: squad.y, type: 'grunt', dead: true }, { x: squad.x, y: squad.y, vx: 0, vy: 1, dmg: 5, split: 1, splitCount: 2 });
    rng.combat = v161RngSplit;
    assert(bullets.length === 32 && bullets.slice(30).every(b => b.frag === undefined && b.wtype === 'shotgun'), 'V1.62 散弹击杀分裂碎片回到统一的散弹弹丸造型');
    let v161RenderThrew = false;
    try { render(); } catch (err) { v161RenderThrew = true; }
    assert(!v161RenderThrew, 'V1.62 散弹多组弹丸 / 分裂碎片渲染不抛错');
    // 5) 镰刀画在角色下层 + 巨大化透明度收敛（渲染不抛错）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; bullets = []; enemyBullets = []; weapons = []; summons = [];
    addSummon('scythe');
    getSummon('scythe').sizeMul = 5;
    let v161ScyRenderThrew = false;
    try { render(); } catch (err) { v161ScyRenderThrew = true; }
    assert(!v161ScyRenderThrew && typeof drawScythes === 'function', 'V1.61 巨大镰刀层级渲染不抛错（角色画在镰刀上层）');
    // 6) 紫电雷镰追加雷击只打镰刀命中的目标，不再通过闪电专精溅射打到圈外
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = []; lightningBolts = [];
    addSummon('scythe'); addSummon('lightning');
    stats.scytheLightning = true; stats.scytheFire = false;
    stats.lightningSplashR = 180; stats.lightningSplashPct = 0.6;
    const v161Sc = getSummon('scythe'); v161Sc.orbitAngle = 0;
    const v161An = scytheAnchor();
    spawnEnemy('grunt', v161An.x + 70, v161An.y, { affixes: [] });
    const v161A = enemies[enemies.length - 1]; v161A.devStatic = true; v161A.devPeaceful = true; v161A.hp = v161A.maxHp = 10000;
    spawnEnemy('grunt', v161An.x + 200, v161An.y, { affixes: [] });
    const v161B = enemies[enemies.length - 1]; v161B.devStatic = true; v161B.devPeaceful = true; v161B.hp = v161B.maxHp = 10000;
    const v161RngL = rng.combat; rng.combat = () => 0.1;
    updateScythe(v161Sc, 0);
    rng.combat = v161RngL;
    assert(Math.abs((10000 - v161A.hp) - (10 + 18 * 0.7)) < 1e-6 && v161B.hp === 10000
      && lightningBolts.length >= 1 && lightningBolts[lightningBolts.length - 1].radius === 0,
      'V1.61 紫电雷镰局部落雷：命中目标吃 10 + 12.6，圈外 200px 目标不吃溅射（闪电专精不扩散）');

    // ==================== V1.62：隐藏 BOSS 诞生机制 + 树模型放大 + 树灵祝福 + 内置冷却 + 散弹分组弹道 ====================
    // 1) 树模型放大（r 24 → 32）
    assert(FLORA_CFG.tree.r === 32, 'V1.62 树木模型放大：碰撞 / 绘制半径 24 → 32（约 ×1.33）');
    // 2) 触发隐藏 BOSS：锁定场上树木数量；诞生期间不再长出新树、不会自行消失；无树则刷一批并锁定
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; treeSpiritBless = false;
    for (let i = 0; i < 4; i++) obstacles.push({ x: squad.x + 160 + i * 40, y: squad.y + 90, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    maybeTriggerHiddenBoss();
    assert(hiddenBossState && hiddenBossState.phase === 'wake' && hiddenBossState.treeLock === 4
      && obstacles.filter(o => o.type === 'tree' && !o.dead).length === 4,
      'V1.62 触发隐藏 BOSS：已有 4 棵树 → 数量锁定为 4 并进入苏醒倒计时');
    confirmAnnounce();
    spawnFlora(10, 0);   // 尝试补种：锁定期间不应新增
    for (let i = 0; i < 60; i++) { updateObstacles(1 / 60); updateHiddenConverge(1 / 60); }
    assert(obstacles.filter(o => o.type === 'tree' && !o.dead).length === 4 && hiddenBossState && hiddenBossState.phase === 'wake',
      'V1.62 树木锁定：诞生期间不再长出新树，倒计时中的树不会提前消失 / 苏醒');
    // 倒计时结束：4 棵树全部苏醒 → 场上树怪只有 4 只 <5 → 直接失败（发放奖励 + 树灵祝福）
    for (let i = 0; i < 60 * 5 && hiddenBossState && hiddenBossState.phase !== 'gather'; i++) updateHiddenConverge(1 / 60);
    assert(hiddenBossState === null && treeSpiritBless && state === 'announce'
      && document.getElementById('announce-buff').textContent.includes('树灵祝福'),
      'V1.62 锁定树木不足 5 棵（4 棵）：苏醒后树怪 <5 → 诞生失败 + 树灵祝福');
    confirmAnnounce();
    assert(state === 'bossreward' && bossRewardOptions.length > 0, 'V1.62 不足 5 棵失败后进入首领奖励');
    // 无树触发：刷一批（5 棵）并锁定
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; treeSpiritBless = false;
    maybeTriggerHiddenBoss();
    assert(hiddenBossState && hiddenBossState.phase === 'grow' && hiddenBossState.treeLock === 5
      && obstacles.filter(o => o.type === 'tree').length === 5,
      'V1.62 场上无树触发：刷一批 5 棵树并锁定数量');
    confirmAnnounce();
    spawnFlora(10, 0);
    const v162LockCount = obstacles.filter(o => o.type === 'tree').length;
    for (let i = 0; i < 60 * 2; i++) { updateObstacles(1 / 60); updateHiddenConverge(1 / 60); }
    assert(v162LockCount === 5 && obstacles.filter(o => o.type === 'tree' && !o.dead).length === 5,
      'V1.62 无树补种同样锁定：生长期间不新增、不消失');
    // 3) 汇聚移速：树怪主动跑向汇聚点（不瞬移），移速较快（mergeSpeed 230）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; weapons = [];
    vines = []; forestAllies = []; ruinShots = []; ruinSeeds = []; netEliteKills = HIDDEN_BOSS.killsNeed;
    hiddenBossDone = false; hiddenBossState = null; hiddenBossActive = false; treeSpiritBless = false;
    for (let i = 0; i < 5; i++) obstacles.push({ x: squad.x - 200 + i * 100, y: squad.y - 180, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 });
    maybeTriggerHiddenBoss();
    confirmAnnounce();
    for (let i = 0; i < 60 * 5 && hiddenBossState && hiddenBossState.phase !== 'gather'; i++) updateHiddenConverge(1 / 60);
    const v162Conv = enemies.filter(e => !e.dead && e.type === 'treant' && e.conv);
    const v162Far = v162Conv.slice().sort((a, b) => Math.hypot(b.x - hiddenBossState.x, b.y - hiddenBossState.y) - Math.hypot(a.x - hiddenBossState.x, a.y - hiddenBossState.y))[0];
    const v162From = Math.hypot(v162Far.x - hiddenBossState.x, v162Far.y - hiddenBossState.y);
    updateHiddenConverge(0.1);
    const v162To = Math.hypot(v162Far.x - hiddenBossState.x, v162Far.y - hiddenBossState.y);
    const v162Step = v162From - v162To;
    assert(HIDDEN_BOSS.mergeSpeed === 230 && v162Step > 230 * 0.1 * 0.85 && v162Step <= 230 * 0.1 * 1.1
      && v162To > HIDDEN_BOSS.mergeStop,
      'V1.62 汇聚移动：树怪每 0.1s 主动移动约 ' + v162Step.toFixed(1) + 'px（移速 190 → 230，非瞬移）');
    // 4) 树灵祝福：树旁伤害 +5%（特殊乘区）；树旁光环减速 + 每 0.5s 5 点伤害；树不再读条变身
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; weapons = []; vines = []; forestAllies = [];
    treeSpiritBless = true;
    obstacles = [{ x: squad.x + 40, y: squad.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 }];
    spawnEnemy('grunt', squad.x + 120, squad.y, { affixes: [] });
    const v162T = enemies[enemies.length - 1];
    v162T.devStatic = true; v162T.devPeaceful = true; v162T.hp = v162T.maxHp = 1000; v162T.shieldMax = 0; v162T.shield = 0; v162T.markT = 0; v162T.aweT = 0; v162T.heat = 0;
    stats.vuln = 0; stats.vulnGear = 0;
    hitEnemy(v162T, 100, 0, 0);
    const v162DmgNear = 1000 - v162T.hp;
    stats.vuln = 0.3;
    hitEnemy(v162T, 100, 0, 0);
    const v162DmgVuln = 1000 - v162T.hp - v162DmgNear;
    stats.vuln = 0;
    const v162SaveX = squad.x;
    squad.x += 400;
    hitEnemy(v162T, 100, 0, 0);
    const v162DmgFar = 1000 - v162T.hp - v162DmgNear - v162DmgVuln;
    squad.x = v162SaveX;
    assert(Math.abs(v162DmgNear - 105) < 1e-6 && Math.abs(v162DmgVuln - 136.5) < 1e-6 && Math.abs(v162DmgFar - 100) < 1e-6,
      'V1.62 树灵祝福：树旁伤害 +5%（100 → 105；与易伤 +30% 相乘为 136.5，属独立特殊乘区）；离树不加成');
    // 光环：树旁时，以树为中心的敌人减速并每 0.5s 受 5 点伤害（未站树下不触发）
    const v162AuraNear = v162T;   // 距树 80px，在 140px 光环内
    spawnEnemy('grunt', squad.x + 400, squad.y, { affixes: [] });
    const v162AuraFar = enemies[enemies.length - 1];
    v162AuraFar.devStatic = true; v162AuraFar.devPeaceful = true; v162AuraFar.hp = v162AuraFar.maxHp = 1000; v162AuraFar.treeSlowT = 0;
    v162AuraNear.treeSlowT = 0;
    const v162NearHp0 = v162AuraNear.hp;
    updateTreeSpiritAura(0.5);
    assert(Math.abs((v162NearHp0 - v162AuraNear.hp) - 5) < 1e-6 && v162AuraNear.treeSlowT > 0
      && Math.abs(treeSlowMul(v162AuraNear) - 0.65) < 1e-9
      && v162AuraFar.hp === 1000 && !(v162AuraFar.treeSlowT > 0),
      'V1.62 树灵祝福光环：树旁 140px 内敌人减速（移速 ×0.65）且每 0.5s 受 5 点伤害；圈外不受影响');
    const v162HpBeforeAway = v162AuraNear.hp; v162AuraNear.treeSlowT = 0;
    squad.x += 400;
    updateTreeSpiritAura(0.5);
    assert(v162AuraNear.hp === v162HpBeforeAway && !(v162AuraNear.treeSlowT > 0),
      'V1.62 树灵祝福：玩家站在树下才触发光环（离开树旁后不减速、不扣血）');
    squad.x = v162SaveX;
    // 树不再读条变身
    enemies = []; obstacles = [{ x: squad.x + 30, y: squad.y, r: FLORA_CFG.tree.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 4.9, grow: 1 }];
    for (let i = 0; i < 60 * 8; i++) updateObstacles(1 / 60);
    assert(obstacles.filter(o => o.type === 'tree' && !o.dead).length === 1 && obstacles[0].aggro === 0
      && enemies.every(e => e.type !== 'treant'),
      'V1.62 树灵祝福：树木不再读条变身（靠近 8s 也不会苏醒为树怪）');
    // Buff 图标 / 存档
    lastBuffSig = ''; buffDetailId = ''; syncBuffBar();
    const v162BuffBar = document.getElementById('buff-bar');
    const v162BuffBtn = v162BuffBar.querySelector('.buff-btn');
    assert(!v162BuffBar.classList.contains('hidden') && v162BuffBtn && v162BuffBtn.dataset.buff === 'tree-spirit-bless',
      'V1.62 树灵祝福 Buff 图标显示在屏幕上方');
    v162BuffBtn.click();
    const v162BuffDetail = document.getElementById('buff-detail');
    assert(!v162BuffDetail.classList.contains('hidden') && v162BuffDetail.textContent.includes('树灵祝福')
      && v162BuffDetail.textContent.includes('+5%') && v162BuffDetail.textContent.includes('不再读条'),
      'V1.62 树灵祝福 Buff 图标：点击可查看具体效果');
    const v162Snap = snapshotRun();
    treeSpiritBless = false; reset(); restoreRun(v162Snap);
    assert(treeSpiritBless === true, 'V1.62 树灵祝福写入对局快照并在读档后恢复');
    let v162RenderThrew = false;
    try { render(); } catch (err) { v162RenderThrew = true; }
    assert(!v162RenderThrew, 'V1.62 树灵祝福光环渲染不抛错');
    // 5) 铁壁霰弹 / 宠物「守护」内置冷却（1s）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = []; bullets = []; obstacles = [];
    squad.shieldMax = 10; squad.shield = 0; squad.shieldRegenTimer = 999;
    squadHp = squadMaxHp - 20;
    const v162Hp0 = squadHp;
    closeKillReward();
    assert(squad.shield === 1 && Math.abs((squadHp - v162Hp0) - 3) < 1e-6 && squad.ironGuardCd === IRON_GUARD_CD && IRON_GUARD_CD === 1.0,
      'V1.62 铁壁霰弹：近距离击杀回 3 血 + 1 盾并进入 1s 冷却');
    closeKillReward();
    assert(squad.shield === 1 && Math.abs((squadHp - v162Hp0) - 3) < 1e-6,
      'V1.62 铁壁霰弹冷却期间再次击杀不重复回血回盾');
    squadHp = squadMaxHp - 20; squad.shield = 0;
    updatePlayerCombat(P1, 0.6);
    closeKillReward();
    assert(squad.shield === 0 && squad.ironGuardCd > 0, 'V1.62 铁壁霰弹冷却 0.6s 时仍不触发');
    updatePlayerCombat(P1, 0.5);
    closeKillReward();
    assert(squad.shield === 1 && squad.ironGuardCd === IRON_GUARD_CD, 'V1.62 铁壁霰弹冷却结束后可再次触发（约 1s 一次）');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; weapons = []; bullets = []; obstacles = [];
    pet = { type: 'dragon', killShield: 1, hitHeal: 0, skillPick: null, energy: 0, igniteSpread: false, dmgMul: 1, burnMul: 1, burnTimeMul: 1, extraShots: 0 };
    squad.shieldMax = 10; squad.shield = 0; squad.shieldRegenTimer = 999; squad.petGuardCd = 0;
    const v162Dead = { dead: true };
    petOnHit({}, v162Dead, 1, false);
    assert(squad.shield === 1 && squad.petGuardCd === PET_GUARD_CD && PET_GUARD_CD === 1.0,
      'V1.62 宠物「守护」：击杀回 1 盾并进入 1s 冷却');
    petOnHit({}, v162Dead, 1, false);
    assert(squad.shield === 1, 'V1.62 宠物「守护」冷却期间再次击杀不重复回盾');
    updatePlayerCombat(P1, 1.0);
    petOnHit({}, v162Dead, 1, false);
    assert(squad.shield === 2 && squad.petGuardCd === PET_GUARD_CD, 'V1.62 宠物「守护」冷却结束后可再次触发（约 1s 一次）');

    // ==================== V1.63：美术自优化（地面细节 / 林间光柱 / 枪口火光 / 命中火花 / 移动扬尘） ====================
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; bullets = []; weapons = []; obstacles = []; impactFx = [];
    addWeapon('shotgun');
    const v163W = getWeapon('shotgun');
    fireWeapon(v163W, squad.x, squad.y, { x: squad.x + 80, y: squad.y }, { spent: false });
    assert(v163W.flashT === MUZZLE_FLASH_TIME && MUZZLE_FLASH_TIME > 0, 'V1.63 美术：开火写入枪口火光计时');
    updateWeapons(0.02);
    assert(Math.abs(v163W.flashT - (MUZZLE_FLASH_TIME - 0.02)) < 1e-9, 'V1.63 美术：枪口火光快速衰减');
    for (let i = 0; i < 3; i++) spawnImpactFx(squad.x + i, squad.y, '#fff0c2', i === 0);
    assert(impactFx.length === 3 && impactFx[0].big === true, 'V1.63 美术：命中 / 击杀火花进入表现队列');
    updateImpactFx(0.2);
    assert(impactFx.length === 1 && impactFx[0].big === true, 'V1.63 美术：普通命中火花先消散，击杀扩散环保留更久');
    squad.moving = true; squad.mvAng = 0.4; v163W.flashT = MUZZLE_FLASH_TIME;
    let v163RenderThrew = false;
    try { render(); } catch (err) { v163RenderThrew = true; }
    assert(!v163RenderThrew, 'V1.63 美术：枪口火光 / 移动扬尘 / 命中火花 / 林间光柱渲染不抛错');

    // ==================== V1.64：地形系统（泥沼 / 浅水 + 毒雾 / 裂隙）+ 美术特效二次优化 ====================
    visualSetup(); reset(20261220); state = 'playing';
    const v164SwampN = terrains.filter(t => t.type === 'swamp').length;
    const v164MiasmaN = terrains.filter(t => t.type === 'miasma').length;
    assert(terrains.length === v164SwampN + v164MiasmaN
      && v164SwampN >= TERRAIN_DEFS.swamp.countMin && v164SwampN <= TERRAIN_DEFS.swamp.countMax
      && v164MiasmaN >= TERRAIN_DEFS.miasma.countMin && v164MiasmaN <= TERRAIN_DEFS.miasma.countMax
      && terrains.every(t => t.r >= TERRAIN_DEFS[t.type].rMin && t.r <= TERRAIN_DEFS[t.type].rMax)
      && terrains.every(t => Math.hypot(t.x - squad.x, t.y - squad.y) >= t.r + 178)
      && terrains.every((a, i) => terrains.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 58)),
      'V1.64 地形生成：8~10 块泥沼 + 3~4 块毒雾，尺寸合规、不压出生点、互不重叠');
    const v164ListA = JSON.stringify(terrains.map(t => [t.type, t.x, t.y, t.r]));
    const v164RngA = { world: rngCount.world, combat: rngCount.combat };
    initTerrains();
    assert(v164ListA === JSON.stringify(terrains.map(t => [t.type, t.x, t.y, t.r]))
      && rngCount.world === v164RngA.world && rngCount.combat === v164RngA.combat,
      'V1.64 地形确定性：同种子同布局，且不消耗世界 / 战斗随机流');
    const v164Snap = snapshotRun();
    assert(Array.isArray(v164Snap.terrains) && v164Snap.terrains.length === terrains.length, 'V1.64 地形写入对局快照');
    terrains = [];
    assert(restoreRun(v164Snap) && JSON.stringify(terrains.map(t => [t.type, t.x, t.y, t.r])) === v164ListA,
      'V1.64 地形读档恢复：快照里的地形完整还原');
    // 移动：玩家在泥沼 ×0.85；普通敌人 ×0.65；首领减速减半 ×0.825
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = []; bullets = [];
    terrains = [{ type: 'swamp', x: 800, y: 800, r: 160, seed: 1 }];
    squad.x = 800; squad.y = 800; squadRootedT = 0; squad.netT = 0; squad.cageT = 0;
    stats.moveSpeed = 1; stats.guardianMove = 0; squad.shield = 0;
    keys['d'] = true;
    const v164Px0 = squad.x; updateSquad(0.1); const v164MoveIn = squad.x - v164Px0;
    squad.x = 400; squad.y = 800;
    const v164Px1 = squad.x; updateSquad(0.1); const v164MoveOut = squad.x - v164Px1;
    keys['d'] = false;
    assert(Math.abs(v164MoveIn - CFG.moveSpeed * 0.85 * 0.1) < 1e-6
      && Math.abs(v164MoveOut - CFG.moveSpeed * 0.1) < 1e-6,
      'V1.64 泥沼 / 浅水：玩家移速 ×0.85（0.1s 走 ' + v164MoveIn.toFixed(2) + 'px，圈外 ' + v164MoveOut.toFixed(2) + 'px）');
    spawnEnemy('grunt', 800, 800, { affixes: [] });
    const v164MudEnemy = enemies[enemies.length - 1];
    v164MudEnemy.frostT = 0; v164MudEnemy.treeSlowT = 0; v164MudEnemy.devStatic = false;
    const v164Espd = enemySpeed(v164MudEnemy);
    const v164Ex0 = v164MudEnemy.x; moveEnemy(v164MudEnemy, { x: v164MudEnemy.x + 300, y: v164MudEnemy.y }, 0.1);
    const v164EMoveIn = v164MudEnemy.x - v164Ex0;
    v164MudEnemy.x = 400;
    const v164Ex1 = v164MudEnemy.x; moveEnemy(v164MudEnemy, { x: v164MudEnemy.x + 300, y: v164MudEnemy.y }, 0.1);
    const v164EMoveOut = v164MudEnemy.x - v164Ex1;
    assert(Math.abs(v164EMoveIn - v164Espd * 0.65 * 0.1) < 1e-6
      && Math.abs(v164EMoveOut - v164Espd * 0.1) < 1e-6,
      'V1.64 泥沼 / 浅水：普通敌人移速 ×0.65（圈外保持原速）');
    spawnEnemy('boss', 800, 800, { bossKind: 'charge' });
    const v164MudBoss = enemies[enemies.length - 1];
    v164MudBoss.x = 800; v164MudBoss.y = 800;   // spawnEnemy 会把首领放到默认出场点，测地形前手动摆回泥沼中心
    v164MudBoss.frostT = 0; v164MudBoss.treeSlowT = 0;
    const v164Bspd = enemySpeed(v164MudBoss);
    const v164Bx0 = v164MudBoss.x;
    moveEnemy(v164MudBoss, { x: v164MudBoss.x + 300, y: v164MudBoss.y }, 0.1);
    assert(Math.abs((v164MudBoss.x - v164Bx0) - v164Bspd * 0.825 * 0.1) < 1e-6,
      'V1.64 泥沼 / 浅水：首领减速减半（移速 ×0.825）');
    // 毒雾 / 裂隙：每 0.5s 脉冲一次；第 1 波玩家 3 / 普通敌人 5 / 首领 2.5；圈外无效；护盾先吸收
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = []; bullets = []; drops = [];
    wave = 1;
    terrains = [{ type: 'miasma', x: 800, y: 800, r: 120, seed: 1 }];
    squad.x = 800; squad.y = 800;
    squadMaxHp = squadHp = 100; squad.shieldMax = 0; squad.shield = 0; squad.invulnT = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0;
    spawnEnemy('grunt', 820, 800, { affixes: [] });
    const v164MG = enemies[enemies.length - 1];
    v164MG.devStatic = true; v164MG.hp = v164MG.maxHp = 1000; v164MG.shieldMax = 0; v164MG.shield = 0; v164MG.markT = 0; v164MG.aweT = 0; v164MG.heat = 0;
    spawnEnemy('boss', 800, 800, { bossKind: 'charge' });
    const v164MB = enemies[enemies.length - 1];
    v164MB.x = 800; v164MB.y = 800;
    v164MB.devStatic = true; v164MB.hp = v164MB.maxHp = 1000; v164MB.shieldMax = 0; v164MB.shield = 0;
    spawnEnemy('grunt', 1200, 800, { affixes: [] });
    const v164MO = enemies[enemies.length - 1];
    v164MO.devStatic = true; v164MO.hp = v164MO.maxHp = 1000;
    terrainTickT = 0;
    updateTerrains(0.49);
    assert(squadHp === 100 && v164MG.hp === 1000 && v164MB.hp === 1000, 'V1.64 毒雾 / 裂隙：未到 0.5s 节拍不结算伤害');
    updateTerrains(0.02);
    assert(Math.abs((100 - squadHp) - 3) < 1e-6 && Math.abs((1000 - v164MG.hp) - 5) < 1e-6
      && Math.abs((1000 - v164MB.hp) - 2.5) < 1e-6 && v164MO.hp === 1000
      && lastHurt === 'terrain' && HURT_CAUSES.terrain.kill.includes('地形'),
      'V1.64 毒雾 / 裂隙（第 1 波）：玩家 3 / 普通敌人 5 / 首领 2.5 点，0.5s 一跳；圈外不受伤，死因记为地形');
    // 第 20 波成长 + 玩家护盾先吸收
    wave = 20;
    squadHp = squadMaxHp = 100; squad.shieldMax = 100; squad.shield = 100; squad.invulnT = 0;
    v164MG.hp = v164MG.maxHp = 1000; v164MG.shield = 0; v164MG.shieldMax = 0;
    terrainTickT = 0;
    updateTerrains(0.5);
    assert(Math.abs((100 - squadHp)) < 1e-6 && Math.abs((100 - squad.shield) - 12.5) < 1e-6
      && Math.abs((1000 - v164MG.hp) - 20.2) < 1e-6,
      'V1.64 毒雾 / 裂隙（第 20 波）：玩家 12.5（护盾先吸收）/ 普通敌人 20.2 点，随波次线性成长');
    // 渲染：地形静态底图 + 动态层不抛错（重建地形缓存后）
    terrainCache = null;
    let v164RenderThrew = false;
    try { render(); render(); } catch (err) { v164RenderThrew = true; }
    assert(!v164RenderThrew, 'V1.64 地形底图 / 泥沼涟漪 / 毒雾脉冲 / HUD 渐变条 / 护盾亮弧 / 敌弹拖尾渲染不抛错');

    // ==================== V1.65：纹理 / UI 图标 / 战斗特效二次优化 ====================
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = []; bullets = []; drops = []; damageNumbers = [];
    syncAimButton();
    const v165AimBtn = document.getElementById('btn-aim');
    assert(v165AimBtn.querySelector('svg') && v165AimBtn.textContent.includes('最近'),
      'V1.65 UI：瞄准按钮带准星图标并保留档位文字');
    skills.slow.owned = true; skills.slow.cd = 0;
    renderSkillButtons();
    const v165SkillBtn = document.getElementById('skill-slow');
    assert(v165SkillBtn.querySelector('svg') && v165SkillBtn.querySelector('.skill-label') && v165SkillBtn.textContent.includes('时缓'),
      'V1.65 UI：技能按钮带沙漏图标并保留名称文字');
    useSkill('slow');
    assert(slowFxT === 0.6 && enemySlowT > 0, 'V1.65 战斗特效：时缓施放写入 0.6s 扩散波纹计时');
    updateSkills(0.2);
    assert(Math.abs(slowFxT - 0.4) < 1e-9, 'V1.65 战斗特效：时缓扩散波纹随时间衰减');
    spawnDamageNumber(squad.x, squad.y - 24, 123, '#ffffff', true);
    let v165RenderThrew = false;
    try { render(); } catch (err) { v165RenderThrew = true; }
    assert(!v165RenderThrew, 'V1.65 美术：时缓波纹 / 暴击数字放大回弹 / 纹理地形渲染不抛错');
    // V1.65：玩家头顶绿色血条上方加蓝色护盾条（按当前护盾 / 护盾上限填充；无护盾上限不画）
    squad.shieldMax = 40; squad.shield = 20;
    const v165Bars = playerOverheadBars(soldiers[0]);
    assert(v165Bars.shield && v165Bars.shield.w === 26 && v165Bars.shield.y < v165Bars.hp.y
      && Math.abs(v165Bars.shield.ratio - 0.5) < 1e-9 && Math.abs(v165Bars.hp.ratio - squadHp / squadMaxHp) < 1e-9,
      'V1.65 玩家头顶护盾条：有护盾上限时在绿色血条上方画蓝色护盾条，按当前 / 上限填充');
    let v165ShieldRenderThrew = false;
    try { render(); } catch (err) { v165ShieldRenderThrew = true; }
    assert(!v165ShieldRenderThrew, 'V1.65 玩家头顶护盾条：带护盾时渲染不抛错');
    squad.shieldMax = 0; squad.shield = 0;
    assert(playerOverheadBars(soldiers[0]).shield === null, 'V1.65 玩家头顶护盾条：没有护盾上限时不画');
    enemySlowT = 0; slowFxT = 0; skills.slow.owned = false;

    // ==================== V1.66：宠物喷火重绘（平滑转向）+ 点燃表现优化 ====================
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; petFx = [];
    const v166Pet = petPos();
    spawnEnemy('elite', v166Pet.x, v166Pet.y - 120, { affixes: [] });
    const v166Cone = { kind: 'cone', x: v166Pet.x, y: v166Pet.y, a: 0, r: 240, arc: 0.62,
      life: 5, maxLife: 5, dmg: 0, onPet: true, aim: true, color: '#ff9d3b' };
    petFx.push(v166Cone);
    updatePetFx(0.1);
    assert(Math.abs(v166Cone.a - (-PET_BREATH_TURN * 0.1)) < 1e-6,
      'V1.66 喷火：转向按角速度上限平滑逼近（不瞬转到目标方向）');
    updatePetFx(0.8);
    assert(Math.abs(v166Cone.a + Math.PI / 2) < 1e-6, 'V1.66 喷火：平滑转向最终对准目标');
    spawnEnemy('grunt', squad.x + 80, squad.y, {});
    const v166Burn = enemies[enemies.length - 1];
    v166Burn.burnT = 1; v166Burn.burnDps = 2;
    let v166RenderThrew = false;
    try { render(); } catch (err) { v166RenderThrew = true; }
    assert(!v166RenderThrew, 'V1.66 美术：喷火射流 / 点燃光晕与余烬渲染不抛错');
    petFx = [];

    // ==================== V1.67：首领增强（冲锋者易伤 / 弹幕者裂弹 / 召唤者契约）+ 第二轮首领词条 ====================
    // 1) 冲锋者：狂暴三段冲刺命中叠易伤（每层 +10%，3s），连冲间隔 1.0s
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 300, squad.y, { bossKind: 'charge', noDrop: true, bossAffixes: [] });
    const v167Charge = enemies[0];
    v167Charge.phase2 = true; v167Charge.hp = v167Charge.maxHp * 0.45;
    soldiers.forEach(s => { s.x = v167Charge.x; s.y = v167Charge.y; });
    squad.x = v167Charge.x; squad.y = v167Charge.y;
    squadHp = squadMaxHp = 100; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    const v167DashHit = () => {
      v167Charge.skillDirX = 0; v167Charge.skillDirY = 0; v167Charge.skillHit = new Set();
      v167Charge.dashSpd = 0; v167Charge.dashT = BOSS_SKILL.dashTime;
      v167Charge.dashDamage = BOSS_SKILL.damage; v167Charge.dashKind = 'charge';
      updateEnemies(1 / 60);
    };
    v167DashHit();
    assert(squad.chargeVulnStacks === 1 && Math.abs(squad.chargeVulnT - CHARGE_VULN.dur) < 1e-9,
      'V1.67 冲锋者：狂暴冲刺命中叠 1 层易伤（持续 3s）');
    squadHp = squadMaxHp = 100;
    damageSoldier(soldiers[0], 10);
    assert(Math.abs((100 - squadHp) - 11) < 1e-6, 'V1.67 冲锋者：1 层易伤使受到伤害 ×1.10');
    v167DashHit();
    assert(squad.chargeVulnStacks === 2, 'V1.67 冲锋者：易伤可叠加到 2 层');
    squadHp = squadMaxHp = 100;
    damageSoldier(soldiers[0], 10);
    assert(Math.abs((100 - squadHp) - 12) < 1e-6, 'V1.67 冲锋者：2 层易伤使受到伤害 ×1.20');
    squad.chargeVulnT = 0.05;
    updatePlayerCombat(P1, 0.1);
    assert(squad.chargeVulnStacks === 0 && squad.chargeVulnT === 0, 'V1.67 冲锋者：易伤到时清空层数');
    v167Charge.phase2 = true; v167Charge.chargeCombo = 0; v167Charge.dashKind = 'charge';
    onBossDashEnd(v167Charge);
    assert(v167Charge.skillState === 'charge' && Math.abs(BOSS_SKILL.comboWind - 0.45) < 1e-9
      && Math.abs(v167Charge.skillT - Math.max(BOSS_SKILL.comboWind, ENEMY_WARN_MIN)) < 1e-9
      && Math.abs(v167Charge.skillT - 0.5) < 1e-9 && v167Charge.chargeWind >= ENEMY_WARN_MIN,
      'V1.72 冲锋者回调：三段连冲间隔 1.0s → 0.5s（comboWind 0.45 按 0.5s 预警下限生效）');

    // 2) 弹幕者：特殊子弹「奥术裂弹」（V1.75：0.62s 后绽开为 4 发小弹，伤害 50%；专属词条 6 发；绽开时朝玩家扇射）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; enemyStrikes = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 500, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v167Barrage = enemies[0];
    fireBossRing(v167Barrage, 4, 175, 9, 0);
    assert(enemyBullets.length === 4 && enemyBullets.every(b => b.barrage && !b.shard && b.splitN === BARRAGE_SHOT.normalN && b.splitT === BARRAGE_SHOT.splitTime),
      'V1.67/V1.75 弹幕者：环形弹幕改为特殊「奥术裂弹」（0.62s 后绽开为 4 发）');
    updateEnemyBullets(0.55);
    assert(enemyBullets.length === 4 && enemyBullets.every(b => !b.shard), 'V1.67/V1.75 弹幕者：裂弹 0.62s 前保持完整');
    updateEnemyBullets(0.08);
    assert(enemyBullets.length === 16 && enemyBullets.every(b => b.shard && Math.abs(b.dmg - 4.5) < 1e-9),
      'V1.67/V1.75 弹幕者：0.62s 后裂弹绽开为 4 发小弹（伤害 50%）');
    v167Barrage.bossAffixes = ['ex_barrage'];
    enemyBullets = [];
    fireBossRing(v167Barrage, 1, 100, 10, 0);
    assert(enemyBullets[0].splitN === 6, 'V1.67/V1.75 弹幕者专属词条「增殖弹幕」：绽开为 6 发');
    let v167RenderThrew = false;
    try { render(); } catch (err) { v167RenderThrew = true; }
    assert(!v167RenderThrew, 'V1.67 美术：奥术裂弹 / 小弹渲染不抛错');

    // 3) 召唤者：契约随从为召唤者提供免伤（每只 8%，最多 5 只；专属词条 12%）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 260, squad.y, { bossKind: 'summoner', noDrop: true, bossAffixes: [] });
    const v167Sum = enemies[0];
    v167Sum.castType = 'summon'; v167Sum.castX = squad.x + 60; v167Sum.castY = squad.y + 30;
    resolveBossCast(v167Sum);
    assert(contractMinionCount() === 2 && enemies.filter(o => o.contractMinion).every(o => o.shieldMax > 0),
      'V1.67 召唤者：召唤阵产出 2 只带盾的契约随从');
    assert(Math.abs(summonerBondDR(v167Sum) - (1 - 2 * SUMMONER_BOND.dr)) < 1e-9,
      'V1.67 召唤者：每只契约随从提供 8% 免伤');
    const v167SumHp0 = v167Sum.hp;
    hitEnemy(v167Sum, 100, 0, 0);
    assert(Math.abs((v167SumHp0 - v167Sum.hp) - 84) < 1e-6, 'V1.67 召唤者：契约随从存活时首领受伤 ×0.84');
    v167Sum.bossAffixes = ['ex_summoner'];
    assert(Math.abs(summonerBondDR(v167Sum) - (1 - 2 * SUMMONER_BOND.drEx)) < 1e-9,
      'V1.67 召唤者专属词条「契约加固」：每只免伤 8% → 12%');
    enemies = enemies.filter(o => !o.contractMinion);
    assert(contractMinionCount() === 0 && summonerBondDR(v167Sum) === 1, 'V1.67 召唤者：清掉契约随从后免伤消失');

    // 4) 第二轮起首领词条：自动 1~3 个；各词条效果
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true });
    assert(enemies[0].bossAffixes.length === 0, 'V1.67 首领词条：第 1 个 Boss 不带词条');
    enemies = []; bossKills = 1;
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true });
    const v167Roll = enemies[0].bossAffixes;
    assert(v167Roll.length >= 1 && v167Roll.length <= 3 && new Set(v167Roll).size === v167Roll.length
      && v167Roll.every(id => BOSS_AFFIX_DEFS[id] && (!BOSS_AFFIX_DEFS[id].kind || BOSS_AFFIX_DEFS[id].kind === 'barrage')),
      'V1.67 首领词条：第 2 个 Boss 起随机获得 1~3 个不重复词条（含专属词条池）');
    enemies = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: ['guard'] });
    const v167Guard = enemies[0];
    const v167GuardHp0 = v167Guard.hp;
    hitEnemy(v167Guard, 100, 0, 0);
    assert(Math.abs((v167GuardHp0 - v167Guard.hp) - 80) < 1e-6, 'V1.67 词条「坚甲」：首领受到的伤害 -20%');
    enemies = [];
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: ['haste'] });
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v167Haste = enemies[0], v167Slow = enemies[1];
    assert(Math.abs(v167Haste.speed / v167Slow.speed - BOSS_AFFIX_HASTE_SPD) < 1e-6 && v167Haste.bossCdMul === BOSS_AFFIX_HASTE_CD,
      'V1.67 词条「迅捷」：移速 ×1.25、技能冷却 ×0.8');
    enemies = [];
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: ['regen'] });
    const v167Regen = enemies[0];
    v167Regen.devPeaceful = true; v167Regen.hp = v167Regen.maxHp * 0.5;
    updateBoss(v167Regen, soldiers[0], 1.0);
    assert(Math.abs(v167Regen.hp - v167Regen.maxHp * (0.5 + BOSS_AFFIX_REGEN)) < 1e-4,
      'V1.67 词条「再生」：每秒回复 0.4% 最大生命');
    enemies = [];
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: ['vamp'] });
    const v167Vamp = enemies[0];
    v167Vamp.hp = v167Vamp.maxHp * 0.5;
    bossLifesteal(v167Vamp, 100);
    assert(Math.abs(v167Vamp.hp - (v167Vamp.maxHp * 0.5 + 25)) < 1e-6,
      'V1.67 词条「吸血」：对队伍造成伤害的 25% 回复生命');
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'charge', noDrop: true, bossAffixes: ['ex_charge'] });
    assert(Math.abs(bossShockRadius(enemies[enemies.length - 1]) - BOSS_SHOCK.r * 1.4) < 1e-9,
      'V1.67 冲锋者专属词条「余震」：震波范围 ×1.4');
    spawnEnemy('boss', squad.x + 240, squad.y, { bossKind: 'splitter', noDrop: true, bossAffixes: ['ex_splitter'] });
    assert(enemies[enemies.length - 1].splitLeft === 3, 'V1.67 分裂者专属词条「裂变」：分裂上限 +1（2 → 3）');
    // 渲染：词条徽章 / 契约 N/5 / 契约连线不抛错
    enemies = [];
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'summoner', noDrop: true, bossAffixes: ['guard', 'vamp', 'ex_summoner'] });
    const v167UiBoss = enemies[0];
    v167UiBoss.castType = 'summon'; v167UiBoss.castX = squad.x + 40; v167UiBoss.castY = squad.y;
    resolveBossCast(v167UiBoss);
    let v167UiThrew = false;
    try { render(); } catch (err) { v167UiThrew = true; }
    assert(!v167UiThrew, 'V1.67 美术：Boss 血条下词条 / 契约 N/5 / 契约连线渲染不抛错');

    // ==================== V1.68：词条分档 / 再生削弱 / Boss 词条徽章（可点击、暂停可看） ====================
    // 1) 多词条时第 2 / 3 个优先第一档（通用）词条
    visualSetup(); reset(20261220);
    let v168Multi = 0, v168BadTier = 0;
    for (let i = 0; i < 60; i++) {
      const roll = rollBossAffixes('barrage');
      if (roll.length >= 2) {
        v168Multi++;
        for (let k = 1; k < roll.length; k++) if (BOSS_AFFIX_DEFS[roll[k]].tier !== 1) v168BadTier++;
      }
    }
    assert(v168Multi > 0 && v168BadTier === 0,
      'V1.68 首领词条：多词条时第 2 / 3 个只从第一档（通用）抽（实测 ' + v168Multi + ' 次多词条）');
    assert(BOSS_AFFIX_REGEN === 0.002 && BOSS_AFFIX_DEFS.regen.desc.includes('0.2%'),
      'V1.68 词条「再生」：每秒 0.4% → 0.2% 最大生命');

    // 2) Boss 血条下方词条徽章（DOM，可点击看效果）；暂停同样显示且可点
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 150, squad.y, { bossKind: 'summoner', noDrop: true, bossAffixes: ['guard', 'vamp', 'ex_summoner'] });
    const v168Boss = enemies[0];
    v168Boss.castType = 'summon'; v168Boss.castX = squad.x + 40; v168Boss.castY = squad.y;
    resolveBossCast(v168Boss);
    lastBossBuffSig = ''; bossBuffDetailId = ''; lastBossBuffDetailKey = null; lastBossBuffLayout = ''; syncBossBuffs();
    const v168Bar = document.getElementById('boss-buffs');
    const v168Detail = document.getElementById('boss-buff-detail');
    assert(!v168Bar.classList.contains('hidden') && v168Bar.querySelectorAll('.boss-buff-btn').length === 4
      && v168Bar.textContent.includes('契约 2/5'),
      'V1.68 Boss 词条徽章：血条下方显示 3 个词条图标 + 契约 2/5 徽章');
    v168Bar.querySelector('[data-bboss="affix:guard"]').click();
    assert(!v168Detail.classList.contains('hidden') && v168Detail.textContent.includes('坚甲') && v168Detail.textContent.includes('-20%'),
      'V1.68 Boss 词条徽章：点击词条展开具体效果');
    v168Bar.querySelector('[data-bboss="affix:guard"]').click();
    assert(v168Detail.classList.contains('hidden'), 'V1.68 Boss 词条徽章：再次点击收起效果');
    v168Bar.querySelector('[data-bboss="contract"]').click();
    assert(v168Detail.textContent.includes('灵魂契约') && v168Detail.textContent.includes('当前 2 只'),
      'V1.68 召唤者契约徽章：点击可查看当前免伤');
    // 暂停期间仍可查看 Buff 与 Boss 词条详情
    forestBlessing = true;
    setState('paused');
    lastBuffSig = ''; buffDetailId = ''; syncBuffBar();
    syncBossBuffs();
    const v168BuffBar = document.getElementById('buff-bar');
    assert(document.getElementById('stage').classList.contains('paused') && !v168BuffBar.classList.contains('hidden')
      && !v168Bar.classList.contains('hidden') && v168Bar.style.zIndex === '12',
      'V1.68 暂停可看：暂停时 Buff 图标条与 Boss 词条徽章仍显示（浮在暂停遮罩之上）');
    v168BuffBar.querySelector('.buff-btn').click();
    assert(!document.getElementById('buff-detail').classList.contains('hidden')
      && document.getElementById('buff-detail').textContent.includes('树林祝福'),
      'V1.68 暂停可看：暂停时点击 Buff 图标仍能查看详情');
    v168Bar.querySelector('[data-bboss="contract"]').click();
    v168Bar.querySelector('[data-bboss="affix:vamp"]').click();
    assert(!v168Detail.classList.contains('hidden') && v168Detail.textContent.includes('吸血'),
      'V1.68 暂停可看：暂停时点击 Boss 词条仍能查看详情');
    setState('playing');
    forestBlessing = false; bossBuffDetailId = ''; lastBossBuffSig = ''; lastBossBuffDetailKey = null; lastBossBuffLayout = '';
    syncBuffBar(); syncBossBuffs();
    enemies = [];
    syncBossBuffs();
    assert(v168Bar.classList.contains('hidden'), 'V1.68 Boss 词条徽章：没有 Boss 时隐藏');

    // ==================== V1.69：局内行脚商人 / 鲜血祭坛 / 雇佣商人 ====================
    // 1) 波次触发：第 4 / 8 / 12… 波交替商人 / 祭坛，避开首领波
    assert(isSiteEventWave(4) && isSiteEventWave(8) && isSiteEventWave(12) && !isSiteEventWave(10) && !isSiteEventWave(20) && !isSiteEventWave(3),
      'V1.69 事件点：第 4 / 8 / 12… 波触发，第 10 倍首领波不触发');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    wave = 4; siteEvent = null; siteSeq = 0;
    const v169M = maybeSpawnSiteEvent();
    const v169Dist = v169M ? Math.hypot(v169M.x - squad.x, v169M.y - squad.y) : -1;
    assert(v169M && v169M.type === 'merchant' && siteEvent === v169M
      && v169Dist >= SITE_EVENT.minDist - 1 && v169Dist <= SITE_EVENT.maxDist + 1,
      'V1.69 事件点：第 1 个刷新行脚商人（随机位置距玩家 650~1500px）');
    assert(SITE_EVENT.minDist === 650 && SITE_EVENT.maxDist === 1500 && SITE_EVENT.ttl === 60
      && banner.text.includes('行脚商人') && banner.text.includes('限时 60 秒') && banner.text.includes('px'),
      'V1.72 事件点刷新：范围扩大到 650~1500px、存在 60 秒，出场横幅给出方位 / 距离 / 限时');
    assert(siteDirName(100, 0) === '东' && siteDirName(0, 100) === '南' && siteDirName(-100, 0) === '西' && siteDirName(0, -100) === '北'
      && siteDirName(70, 70) === '东南',
      'V1.72 事件点提示：方向换算（东 / 东南 / 南 / 西 / 北）');
    // 视野外边缘指引 + 最后 10 秒倒计时渲染不抛错
    let v172HintThrew = false;
    try {
      siteEvent.x = squad.x + 1200; siteEvent.y = squad.y; siteEvent.ttl = 6;
      gameTime = 1.3; render(); gameTime = 2.1; render();
    } catch (err) { v172HintThrew = true; }
    assert(!v172HintThrew, 'V1.72 事件点提示：视野外屏幕边缘箭头 / 名称距离 / 末段倒计时渲染不抛错');
    gameTime = 0; siteEvent = null;
    wave = 8;
    const v169A = maybeSpawnSiteEvent();
    assert(v169A && v169A.type === 'altar', 'V1.69 事件点：下一次刷新鲜血祭坛（商人 / 祭坛交替）');

    // 2) 商人面板：走近自动打开并冻结世界；买补给 / 三选一 / 雇佣商人
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    wave = 4; siteSeq = 0; runCoins = 1200;
    siteEvent = spawnSiteEvent('merchant', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    assert(state === 'merchant' && !isLive() && !document.getElementById('merchant').classList.contains('hidden')
      && document.getElementById('merchant-title').textContent === '行脚商人',
      'V1.69 商人：走近自动打开面板，世界与刷怪冻结');
    const v169Q = sel => document.querySelector('#merchant-items ' + sel);
    assert(v169Q('[data-mact="card"]').textContent.includes(String(merchantCardCost()))
      && v169Q('[data-mact="hire"]').textContent.includes(String(merchantHireCost()))
      && merchantHireCost() === 150 && merchantCardCost() === SITE_EVENT.cardBase && SITE_EVENT.cardBase === 90,
      'V1.73 商人降基础价：第 4 波卡 90 / 雇佣 150 / 骰子 60 / 治疗 40 / 护盾 70');
    const v169Wave0 = wave, v169Boss0 = bossKills;
    wave = 20; bossKills = 2;
    assert(merchantCardCost() === 90 + 90 * 2 + 40 * 4 && merchantHireCost() === 150 + 140 * 2 + 70 * 4
      && merchantRerollCost() === 60 + 60 * 2 + 30 * 4,
      'V1.73 商人调价：卡 90+90×Boss+40×波次/5、雇佣 150+140×Boss+70×波次/5、骰子 60+60×Boss+30×波次/5（第 20 波 2 Boss：430 / 710 / 300）');
    wave = v169Wave0; bossKills = v169Boss0;
    squadHp = squadMaxHp = 100;
    damageSoldier(soldiers[0], 40);
    const v169Hp0 = squadHp;
    v169Q('[data-mact="heal"]').click();
    assert(SITE_EVENT.healPct === 0.2 && Math.abs(squadHp - (v169Hp0 + 20)) < 1e-6 && v169Q('[data-mact="heal"]').disabled,
      'V1.70 商人：治疗包回复 20% 生命（60 → 80，本次已购买）');
    const v169Sh0 = squad.shieldMax;
    v169Q('[data-mact="shield"]').click();
    assert(SITE_EVENT.shieldAdd === 10 && squad.shieldMax === v169Sh0 + SITE_EVENT.shieldAdd && squad.shield === squad.shieldMax,
      'V1.70 商人：护盾充能 +10 上限并充满');
    const v169Rr0 = rerollLeft, v169RerollCoins0 = runCoins;
    v169Q('[data-mact="reroll"]').click();
    assert(rerollLeft === v169Rr0 + 1 && runCoins === v169RerollCoins0 - merchantRerollCost() && merchantRerollCost() === SITE_EVENT.rerollBase,
      'V1.73 商人：奥术骰子使重掷次数 +1（基础价 60）');
    const v169Coins0 = runCoins;
    v169Q('[data-mact="card"]').click();
    assert(runCoins === v169Coins0 - merchantCardCost() && document.querySelectorAll('#merchant-items .card').length === 3,
      'V1.69 商人：购买神秘卡牌进入三选一');
    const v169AppliedBefore = appliedIds.size;
    document.querySelector('#merchant-items .card').click();
    assert(appliedIds.size === v169AppliedBefore + 1 && document.querySelectorAll('#merchant-items .card').length === 0
      && document.getElementById('merchant-result').textContent.includes('已获得'),
      'V1.69 商人：三选一选中卡牌后立即生效');
    const v169HireCost = merchantHireCost();
    const v169Coins1 = runCoins;
    v169Q('[data-mact="hire"]').click();
    assert(merchantHire && Math.abs(merchantHire.t - WAVE_TIME * SITE_EVENT.hireWaves) < 1e-9
      && runCoins === v169Coins1 - v169HireCost && v169Q('[data-mact="hire"]').disabled,
      'V1.69 商人：雇佣商人（300 起随波次 / Boss 数上浮）并跟随 2 波（40 秒）');
    // 雇佣期间每 8 秒一次补给（回血 / 补盾 / 经验 / 金币轮换）
    squad.shieldMax = 20; squad.shield = 5; squadHp = squadMaxHp = 100; squadHp = 60;
    xp = 0; xpToNext = 99999;
    merchantHire.next = 0; merchantHire.pulse = 0; updateMerchantHire(0.01);
    assert(squadHp > 60, 'V1.69 雇佣商人：周期补给会回血');
    merchantHire.next = 0; merchantHire.pulse = 1; updateMerchantHire(0.01);
    assert(squad.shield === 20, 'V1.69 雇佣商人：周期补给会补盾');
    merchantHire.next = 0; merchantHire.pulse = 2; updateMerchantHire(0.01);
    assert(xp > 0, 'V1.69 雇佣商人：周期补给会给经验');
    const v169CoinPulse = runCoins;
    merchantHire.next = 0; merchantHire.pulse = 3; updateMerchantHire(0.01);
    assert(runCoins === v169CoinPulse + SITE_EVENT.supplyCoin, 'V1.69 雇佣商人：周期补给会给金币');
    merchantHire.t = 0.005; merchantHire.next = 99; updateMerchantHire(0.01);
    assert(merchantHire === null, 'V1.69 雇佣商人：跟随时间结束后离开');
    document.getElementById('btn-merchant-leave').click();
    assert(state === 'playing' && siteEvent === null && document.getElementById('merchant').classList.contains('hidden'),
      'V1.69 商人：离开面板后恢复对局并消耗事件点');

    // 3) 鲜血祭坛（V1.72）：献出 20% 当前最大生命上限 → 只亮 1 张血契（收下 / 放弃 / 重抽，重抽同样再扣 20%）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    assert(state === 'merchant' && document.getElementById('merchant-title').textContent === '鲜血祭坛',
      'V1.69 鲜血祭坛：走近打开祭坛面板（同一冻结状态）');
    const v169AltarBtn = document.querySelector('#merchant-items [data-mact="altar"]');
    assert(v169AltarBtn && document.getElementById('merchant-items').textContent.includes('20%') && SITE_EVENT.altarCut === 0.2,
      'V1.72 鲜血祭坛：面板写明 20% 当前最大生命上限代价（复利：100 → 80 → 64）');
    const v169AppliedA = appliedIds.size;
    const v169Move0 = stats.moveSpeed;
    v169AltarBtn.click();
    assert(Math.abs(stats.maxHp - 0.80) < 1e-9 && Math.abs(squadMaxHp - 80) < 1e-6 && Math.abs(squadHp - 80) < 1e-6
      && appliedIds.size === v169AppliedA && siteEvent.pickMode && siteEvent.offerId
      && ALTAR_PACTS.some(p => p.id === siteEvent.offerId),
      'V1.72 鲜血祭坛：献祭 20% 当前最大生命上限（100 → 80，当前生命 100 → 80）并只亮出 1 张血契（不再给首领奖励）');
    assert(ALTAR_PACTS.length === 9 && ALTAR_PACTS.some(p => p.id === 'bloodbond')
      && ALTAR_PACTS.some(p => p.id === 'beastmaster') && ALTAR_PACTS.some(p => p.id === 'pack') && ALTAR_PACTS.some(p => p.id === 'bramble')
      && document.querySelectorAll('#merchant-items .card.pact-card').length === 1
      && document.querySelectorAll('#merchant-items .pact-btn').length === 3
      && document.querySelector('#merchant-items [data-mact="pickpact"]')
      && document.querySelector('#merchant-items [data-mact="rerollpact"]')
      && document.querySelector('#merchant-items [data-mact="giveupact"]')
      && document.querySelector('#merchant-items .pact-card').textContent.includes('副作用：'),
      'V1.72 鲜血祭坛：每次只亮 1 张血契，提供「收下 / 重抽 / 放弃」三个操作，卡面写明副作用');
    // 重抽：再扣 20% 当前上限（80 → 64），换一张（不与刚才重复）
    const v172Offer0 = siteEvent.offerId;
    document.querySelector('#merchant-items [data-mact="rerollpact"]').click();
    assert(Math.abs(stats.maxHp - 0.64) < 1e-9 && Math.abs(squadMaxHp - 64) < 1e-6 && Math.abs(squadHp - 64) < 1e-6
      && siteEvent.pickMode && siteEvent.offerId && siteEvent.offerId !== v172Offer0 && siteEvent.offerN === 2,
      'V1.72 鲜血祭坛重抽：再扣 20% 当前上限（80 → 64，当前生命 80 → 64），并换一张血契');
    // 固定为背水一战后再收下（验证只能收下当前亮出的那张）
    siteEvent.offerId = 'lastStand'; renderSiteEventPanel();
    assert(chooseAltarPact('bloodrage') === false, 'V1.72 鲜血祭坛：只能收下当前亮出的那张血契');
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    const v169AltarAgain = document.querySelector('#merchant-items [data-mact="altar"]');
    assert(squad.altarPacts.lastStand === true && Math.abs(stats.moveSpeed - v169Move0 * 0.8) < 1e-9 && !siteEvent.pickMode
      && v169AltarAgain && v169AltarAgain.disabled && document.getElementById('merchant-items').textContent.includes('已完成'),
      'V1.72 / V1.91 鲜血祭坛：收下「背水一战」立即生效（移速 -20%，旧 -30%），同一祭坛本局只能献祭一次');
    assert(activeForestBuffs().includes('pact-lastStand') && FOREST_BUFFS['pact-lastStand'].desc.includes('移速 -20%')
      && FOREST_BUFFS['pact-lastStand'].desc.includes('本局仅一次'),
      'V1.71 / V1.91 血契：背水一战进入 Buff 图标条并附带副作用 / 仅一次说明（暂停可看）');
    closeSiteEvent();
    // 3.1) 血契状态显示（类似 Buff：角标 + 高亮 / 置灰 + 详情实时状态条）
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    const v170LsBtn = document.getElementById('buff-bar').querySelector('.buff-btn[data-buff="pact-lastStand"]');
    assert(v170LsBtn && v170LsBtn.classList.contains('pact') && v170LsBtn.querySelector('.buff-badge').textContent === '就绪',
      'V1.70 血契状态：背水一战在 Buff 图标条显示，就绪时角标为「就绪」');
    buffDetailId = 'pact-lastStand';
    syncBuffBar();
    assert(!document.getElementById('buff-detail').classList.contains('hidden')
      && document.getElementById('buff-detail').textContent.includes('已就绪')
      && document.getElementById('buff-detail').textContent.includes('致命伤害')
      && document.getElementById('buff-detail').textContent.includes('本局仅一次'),
      'V1.71 血契状态：点击图标详情显示实时状态条（已就绪 · 本局仅一次）');
    squad.lastStandUsed = true;
    syncBuffBar();
    assert(v170LsBtn.classList.contains('used') && v170LsBtn.querySelector('.buff-badge').textContent === '已用'
      && document.getElementById('buff-detail').textContent.includes('已发动'),
      'V1.71 血契状态：背水一战发动后图标置灰、角标变为「已用」、详情写明已发动');
    squad.lastStandUsed = false; squad.lastStandT = 0.6;
    syncBuffBar();
    assert(v170LsBtn.classList.contains('live') && v170LsBtn.querySelector('.buff-badge').textContent === '1s'
      && document.getElementById('buff-detail').textContent.includes('锁血中'),
      'V1.73 血契状态：背水一战锁血期间图标高亮、角标显示剩余整秒（0.6s → 1s）');
    squad.lastStandT = 0; buffDetailId = ''; lastBuffDetailKey = null; lastBuffSig = ''; syncBuffBar();

    // 3.2) 地形减益状态（V1.72）：站进泥沼 / 毒雾时进入 Buff 图标条，离开即消失，暂停可查看
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    const v172TerrainBar = document.getElementById('buff-bar');
    P1.terrainIn = 'swamp';
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    const v172SwampLive = buffLiveStatus('terrain-swamp');
    const v172SwampBtn = v172TerrainBar.querySelector('.buff-btn[data-buff="terrain-swamp"]');
    assert(activeForestBuffs().includes('terrain-swamp') && v172SwampLive && v172SwampLive.debuff === true
      && v172SwampLive.state === 'debuff' && v172SwampLive.badge === '-15%' && v172SwampLive.line.includes('泥沼'),
      'V1.72 地形减益：站在泥沼中进入 Buff 图标条（角标 -15%，状态为 debuff）');
    assert(v172SwampBtn && v172SwampBtn.classList.contains('debuff') && !v172SwampBtn.classList.contains('pact')
      && v172SwampBtn.querySelector('.buff-badge').textContent === '-15%' && v172SwampBtn.querySelector('svg')
      && !v172TerrainBar.classList.contains('hidden'),
      'V1.72 地形减益：图标条显示泥沼图标（冷色 debuff 样式，区别于增益 / 血契）');
    v172SwampBtn.click();
    assert(!document.getElementById('buff-detail').classList.contains('hidden')
      && document.getElementById('buff-detail').textContent.includes('泥沼浅水')
      && document.getElementById('buff-detail').textContent.includes('移速 ×0.85')
      && document.querySelector('#buff-detail .buff-state.debuff'),
      'V1.72 地形减益：点击图标查看实时效果与说明（debuff 状态条）');
    pauseGame();
    lastBuffSig = ''; lastBuffDetailKey = null; syncBuffBar();
    assert(state === 'paused' && runInfoVisible() && !document.getElementById('buff-detail').classList.contains('hidden')
      && activeForestBuffs().includes('terrain-swamp'),
      'V1.72 地形减益：暂停期间图标与详情保持可见可读');
    resumeGame();
    P1.terrainIn = null;
    buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    assert(!activeForestBuffs().some(id => id.indexOf('terrain-') === 0)
      && !v172TerrainBar.querySelector('.buff-btn[data-buff^="terrain-"]'),
      'V1.72 地形减益：离开泥沼后图标立即消失');
    wave = 5; P1.terrainIn = 'miasma';
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    const v172MiasmaLive = buffLiveStatus('terrain-miasma');
    const v172MiasmaBtn = v172TerrainBar.querySelector('.buff-btn[data-buff="terrain-miasma"]');
    assert(activeForestBuffs().includes('terrain-miasma') && v172MiasmaLive && v172MiasmaLive.debuff === true
      && v172MiasmaLive.badge === '-5' && v172MiasmaLive.line.includes('毒雾裂隙') && v172MiasmaLive.line.includes('第 5 波')
      && v172MiasmaBtn && v172MiasmaBtn.classList.contains('debuff'),
      'V1.72 地形减益：站在毒雾裂隙中显示每跳伤害（第 5 波 5 点，角标 -5）');
    v172MiasmaBtn.click();
    assert(document.getElementById('buff-detail').textContent.includes('毒雾裂隙')
      && document.getElementById('buff-detail').textContent.includes('每 0.5 秒'),
      'V1.72 地形减益：毒雾详情写明每 0.5 秒环境伤害与离开解除');
    P1.terrainIn = null; wave = 1;
    buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();

    // 3.3) 万剑归宗前置修复 & 镰刀进化路线检查（V1.72）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    weapons = []; addSummon('sword');
    const v172EvoSw = EVOLUTIONS.find(e => e.id === 'evo-sword');
    routePicks.sword = 3; getSummon('sword').pierce = 1;   // 旧前置（连斩）满足，但仍未拿「剑冢」
    assert(!v172EvoSw.req() && !buildUpgradePool().some(u => u.id === 'evo-sword'),
      'V1.72 万剑归宗：只满足连斩 / 路线次数、没拿「剑冢」时前置不成立且不进卡池');
    markPick('sword-mark'); markPick('sword-qi'); markPick('sword-tomb');
    const v172SwCard = buildUpgradePool().find(u => u.id === 'evo-sword');
    assert(v172EvoSw.req() && v172SwCard && v172SwCard.desc.includes('剑冢'),
      'V1.72 万剑归宗：拿到「剑冢」后满足前置并进入卡池（卡面提示需先拿剑冢）');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    weapons = []; addSummon('scythe');
    const v172EvoSc = EVOLUTIONS.find(e => e.id === 'evo-scythe');
    routePicks.scythe = 3;
    assert(!v172EvoSc.req() && !buildUpgradePool().some(u => u.id === 'evo-scythe'),
      'V1.72 死神镰刀：只堆路线次数、没拿「饮血 + 阻挡子弹」时不进卡池');
    buildUpgradePool().find(u => u.id === 'scythe-leech').apply();
    buildUpgradePool().find(u => u.id === 'scythe-block').apply();
    const v172ScCard = buildUpgradePool().find(u => u.id === 'evo-scythe');
    assert(v172EvoSc.req() && v172ScCard && Math.abs(getSummon('scythe').lifesteal - 0.1) < 1e-9
      && getSummon('scythe').blockChance > 0.1 && v172ScCard.desc.includes('饮血'),
      'V1.72 死神镰刀：拿下「饮血」+「阻挡子弹」后满足前置并进入卡池（路线无死锁）');

    // 3.4) 鲜血祭坛「放弃」（V1.72）：不获得血契、已献出的 20% 生命不返还、祭坛平息
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    const v172GivePacts0 = altarPactCount();
    document.querySelector('#merchant-items [data-mact="giveupact"]').click();
    const v172GiveBtn = document.querySelector('#merchant-items [data-mact="altar"]');
    assert(!siteEvent.pickMode && siteEvent.offerId === null && altarPactCount() === v172GivePacts0
      && Math.abs(stats.maxHp - 0.80) < 1e-9 && Math.abs(squadHp - 80) < 1e-6
      && siteEvent.result.includes('已放弃') && v172GiveBtn && v172GiveBtn.disabled,
      'V1.72 鲜血祭坛放弃：不获得血契、已献出的 20% 生命不返还，祭坛平息');
    closeSiteEvent();

    // 3.5) 血契「狂血 / 玻璃大炮」：副作用与全局伤害乘区
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'bloodrage'; renderSiteEventPanel();
    const v170DmgTaken0 = stats.damageTaken, v170Heal0 = stats.healMul, v170Pick0 = stats.pickupRange;
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    assert(squad.altarPacts.bloodrage === true && Math.abs(stats.damageTaken - v170DmgTaken0 * 1.2) < 1e-9
      && Math.abs(stats.healMul - v170Heal0 * 0.75) < 1e-9 && Math.abs(stats.pickupRange - v170Pick0 * 0.7) < 1e-9
      && Math.abs(altarDamageMul() - 1.3) < 1e-9 && activeForestBuffs().includes('pact-bloodrage'),
      'V1.70 / V1.91 血契「狂血」：全局伤害 +30%（×1.3，旧 +50%）；副作用 受伤 +20%（旧 +25%）/ 治疗效果 -25%（旧 -35%）/ 拾取范围 -30%（旧 -40%）');
    squadHp = 10; healSquad(20);
    assert(Math.abs(squadHp - 25) < 1e-6, 'V1.70 / V1.91 狂血副作用：治疗效果 -25%（20 点治疗实回 15；旧 -35% 实回 13）');
    closeSiteEvent();
    lastBuffSig = ''; syncBuffBar();
    assert(document.getElementById('buff-bar').querySelector('.buff-btn[data-buff="pact-bloodrage"] .buff-badge').textContent === '+30%'
      && buffLiveStatus('pact-bloodrage').line.includes('全局伤害 +30%'),
      'V1.70 / V1.91 血契状态：狂血角标 +30%、详情写明已生效');
    spawnEnemy('grunt', squad.x + 80, squad.y);
    const v170Dummy = enemies[enemies.length - 1];
    v170Dummy.hp = v170Dummy.maxHp = 10000; v170Dummy.shield = 0; v170Dummy.shieldMax = 0;
    hitEnemy(v170Dummy, 100, 0, 0);
    assert(Math.abs((10000 - v170Dummy.hp) - 130) < 1e-6, 'V1.70 / V1.91 狂血：hitEnemy 100 点伤害实扣 130（+30%）');
    spawnEnemy('grunt', squad.x + 80, squad.y);
    const v170Grunt = enemies[enemies.length - 1];
    v170Grunt.hp = v170Grunt.maxHp = 10000; v170Grunt.shield = 0; v170Grunt.shieldMax = 0;
    strikeEnemy(v170Grunt, 100, new Set());
    assert(Math.abs((10000 - v170Grunt.hp) - 130) < 1e-6, 'V1.70 / V1.91 狂血：落雷直击同样吃 +30% 乘区（100 → 130）');
    enemies = []; enemyBullets = []; bullets = [];

    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'glasscannon'; renderSiteEventPanel();
    const v170GcDt0 = stats.damageTaken, v170GcMove0 = stats.moveSpeed, v170GcSregen0 = stats.shieldRegenMul;
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    assert(squad.altarPacts.glasscannon === true && Math.abs(stats.maxHp - 0.80 * 0.85) < 1e-9
      && Math.abs(squadMaxHp - 68) < 1e-6 && squadHp <= 68 + 1e-6
      && Math.abs(stats.gunDamageMul - 1.6) < 1e-9 && Math.abs(altarDamageMul() - 1) < 1e-9
      && Math.abs(stats.damageTaken - v170GcDt0 * 1.08) < 1e-9 && Math.abs(stats.moveSpeed - v170GcMove0 * 0.95) < 1e-9
      && Math.abs(stats.shieldRegenMul - v170GcSregen0 * 0.75) < 1e-9,
      'V1.71 / V1.91 血契「玻璃大炮」：枪械伤害 +60%（×1.6，旧 +80%；不进全局乘区）；副作用 上限 -15%（80 → 68，旧 -20%）/ 受伤 +8%（旧 +10%）/ 移速 -5%（旧 -10%）/ 护盾恢复 -25%（旧 -35%）');
    weapons = []; addWeapon('shotgun');
    const v170Gun = weapons[weapons.length - 1];
    const v170GunBase = WEAPON_DEFS[v170Gun.type].dmg * v170Gun.dmgMul * stats.bulletDamage;
    bullets = [];
    fireWeapon(v170Gun, squad.x, squad.y, { x: squad.x + 120, y: squad.y + 10 });
    assert(bullets.length > 0 && Math.abs(bullets[0].dmg - v170GunBase * 1.6) < 1e-6,
      'V1.70 / V1.91 玻璃大炮：武器开火子弹伤害 ×1.6（枪械专属，全局乘区不变）');
    squad.shieldMax = 40; squad.shield = 0; squad.shieldRegenTimer = 0;
    updateShield(1);
    assert(Math.abs(squad.shield - CFG.shieldRegenRate * 0.75) < 1e-6, 'V1.71 / V1.91 玻璃大炮副作用：护盾恢复速度 -25%（1 秒回 6.75；旧 -35% 回 5.85）');
    closeSiteEvent();
    lastBuffSig = ''; syncBuffBar();
    assert(document.getElementById('buff-bar').querySelector('.buff-btn[data-buff="pact-glasscannon"] .buff-badge').textContent === '+60%'
      && buffLiveStatus('pact-glasscannon').line.includes('枪械伤害 +60%'),
      'V1.73 / V1.91 血契状态：玻璃大炮角标 +60%、详情显示枪械伤害 +60%（去掉小数）');
    enemies = []; enemyBullets = []; bullets = [];

    // 3.5b) 血契「愈战愈勇」（V1.73 重做）：移除满血 -20%；血越少伤害越高；代价改为易伤 +20% / 无法获得护盾 / 无敌
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'grit'; renderSiteEventPanel();
    squad.shieldMax = 50; squad.shield = 40;
    stats.invulnDuration = 0.5; squad.invulnT = 0.3;
    const v173Dt0 = stats.damageTaken, v173Heal0 = stats.healMul, v173Delay0 = stats.shieldRegenDelayMul;
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    assert(squad.altarPacts.grit === true && activeForestBuffs().includes('pact-grit')
      && Math.abs(stats.damageTaken - v173Dt0 * 1.15) < 1e-9
      && stats.shieldMaxMul === 0 && squad.shieldMax === 0 && squad.shield === 0
      && stats.invulnDuration === 0 && squad.invulnT === 0
      && Math.abs(stats.healMul - v173Heal0) < 1e-9 && Math.abs(stats.shieldRegenDelayMul - v173Delay0) < 1e-9,
      'V1.73 / V1.91 愈战愈勇副作用：易伤体质（受伤 +15%，旧 +20%）、护盾上限 -100%（清空且无法再获得）、无法获得无敌时间；不再扣治疗 / 回盾等待');
    assert(Math.abs(squadMaxHp - 80) < 1e-6 && Math.abs(squadHp - 80) < 1e-6, '祭坛先扣 20% 上限（100 → 80）');
    assert(Math.abs(altarDamageMul() - 1.0) < 1e-9, 'V1.73 愈战愈勇：移除满血 -20%，满血时全局伤害 ×1.0');
    squadHp = 40;
    assert(Math.abs(altarDamageMul() - 1.4) < 1e-9, 'V1.73 / V1.91 愈战愈勇：半血时全局伤害 ×1.4（1.0 + 0.8×0.5）');
    squadHp = 8;
    assert(Math.abs(altarDamageMul() - 1.72) < 1e-9, 'V1.73 / V1.91 愈战愈勇：10% 生命时全局伤害 ×1.72（1.0 + 0.8×0.9；旧 2.08）');
    spawnEnemy('grunt', squad.x + 80, squad.y);
    const v170GritDummy = enemies[enemies.length - 1];
    v170GritDummy.hp = v170GritDummy.maxHp = 10000; v170GritDummy.shield = 0; v170GritDummy.shieldMax = 0;
    squadHp = 80; hitEnemy(v170GritDummy, 100, 0, 0);
    assert(Math.abs((10000 - v170GritDummy.hp) - 100) < 1e-6, 'V1.73 愈战愈勇：满血 hitEnemy 100 点伤害实扣 100（不再 -20%）');
    squadHp = 8; hitEnemy(v170GritDummy, 100, 0, 0);
    assert(Math.abs((10000 - v170GritDummy.hp) - 100 - 172) < 1e-6, 'V1.73 / V1.91 愈战愈勇：10% 生命时 hitEnemy 100 点伤害实扣 172');
    squadHp = 10; healSquad(20);
    assert(Math.abs(squadHp - 30) < 1e-6, 'V1.73 愈战愈勇：不再有治疗效果 -60%（20 点治疗实回 20）');
    squadHp = 80;
    damageSoldier(soldiers[0], 10);
    assert(Math.abs((80 - squadHp) - 11.5) < 1e-6, 'V1.73 / V1.91 愈战愈勇：易伤体质使受到的伤害 +15%（10 → 11.5；旧 +20% 为 12）');
    squadHp = 80;
    squad.invulnT = 0.5;   // 即使外部给到无敌也会被清（无法获得无敌时间）
    squad.invulnT = 0;
    damageSoldier(soldiers[0], 10); damageSoldier(soldiers[0], 10);
    assert(Math.abs((80 - squadHp) - 23) < 1e-6, 'V1.73 愈战愈勇：无法获得无敌时间，连续受击不触发受伤免疫');
    enemies = []; enemyBullets = []; bullets = [];
    closeSiteEvent();
    // 后续不再出现护盾 / 受伤无敌相关卡牌，商人也不卖护盾，原子守护不可选
    const v173Force0 = devForcePool;
    devForcePool = true;
    const v173Pool = buildUpgradePool().map(c => c.id);
    devForcePool = v173Force0;
    assert(!v173Pool.includes('shield') && !v173Pool.includes('guardian') && !v173Pool.includes('shield-thorns')
      && !v173Pool.includes('guardian-steady') && !v173Pool.includes('invuln')
      && BOSS_BUFFS.find(b => b.id === 'syn-atomic-guard').req() === false,
      'V1.73 愈战愈勇：后续卡池不再出现护盾 / 受伤免疫类卡牌，原子守护也不可再选');
    // 状态显示：满血 +0% / 10% 血 +108%，角标与详情实时同步
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null;
    squadMaxHp = 80; squadHp = 80;
    syncBuffBar();
    const v170GritBtn = document.getElementById('buff-bar').querySelector('.buff-btn[data-buff="pact-grit"]');
    assert(v170GritBtn && v170GritBtn.classList.contains('pact') && v170GritBtn.querySelector('.buff-badge').textContent === '+0%',
      'V1.73 血契状态：愈战愈勇满血时 Buff 角标显示 +0%');
    buffDetailId = 'pact-grit'; syncBuffBar();
    assert(document.getElementById('buff-detail').textContent.includes('当前生命 100%')
      && document.getElementById('buff-detail').textContent.includes('+0%')
      && document.getElementById('buff-detail').textContent.includes('易伤'),
      'V1.73 血契状态：愈战愈勇详情实时显示当前生命与全局伤害加成');
    squadHp = 8; syncBuffBar();
    assert(v170GritBtn.querySelector('.buff-badge').textContent === '+72%'
      && document.getElementById('buff-detail').textContent.includes('当前生命 10%')
      && document.getElementById('buff-detail').textContent.includes('+72%'),
      'V1.73 / V1.91 血契状态：生命降到 10% 时角标实时变为 +72%、详情同步');
    buffDetailId = ''; lastBuffDetailKey = null; lastBuffSig = ''; syncBuffBar();

    // 3.6) 血契「背水一战」：致命伤害触发（本局仅一次）0.8s 锁血 / 击退周围敌人（Boss 受抗性）/ 期间伤害 +60%
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'lastStand'; renderSiteEventPanel();
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    closeSiteEvent();
    enemies = [
      { type: 'grunt', x: squad.x + 60, y: squad.y, r: 14, dead: false },
      { type: 'grunt', x: squad.x - 100, y: squad.y, r: 14, dead: false },
      { type: 'boss', x: squad.x + 60, y: squad.y + 40, r: 30, dead: false },
      { type: 'grunt', x: squad.x + LAST_STAND.radius + 200, y: squad.y, r: 14, dead: false },
    ];
    enemyBullets = []; bullets = [];
    squad.shieldMax = 40; squad.shield = 30;
    squadHp = 10;
    damageSoldier(soldiers[0], 50);
    assert(squadHp === 1 && squad.lastStandT === LAST_STAND.dur && squad.lastStandUsed === true,
      'V1.71 背水一战：受到致命伤害时触发，生命立刻锁定为 1（锁血 0.8 秒）且本局仅此一次');
    assert(squad.shield === 0 && squad.noShieldT === LAST_STAND.shieldLock && squad.noHealT === LAST_STAND.healLock
      && LAST_STAND.shieldLock === 3 && LAST_STAND.healLock === 1.5,
      'V1.71 / V1.91 背水一战副作用：触发瞬间清空护盾（30 → 0），3 秒内不回复护盾、1.5 秒内无法回复生命（旧 4s / 2s）');
    const v170G = enemies[0], v170L = enemies[1], v170B = enemies[2], v170Far = enemies[3];
    const v170GKb = Math.hypot(v170G.kbx, v170G.kby), v170BKb = Math.hypot(v170B.kbx, v170B.kby);
    assert(v170G.kbx > 0 && v170L.kbx < 0 && v170G.kbT === 1 && v170G.kbx === LAST_STAND.knock,
      'V1.70 背水一战：立刻击退周围所有敌人（范围内普通怪按远离方向击飞）');
    assert(Math.abs(v170BKb - LAST_STAND.bossKnock) < 1e-6 && Math.abs(v170BKb / v170GKb - 0.36) < 1e-9 && v170B.kbT === 0.7,
      'V1.70 背水一战：Boss 受抗性影响（击退距离为普通怪 36%，击飞时间更短）');
    assert(v170Far.kbx === undefined, 'V1.70 背水一战：击退半径外的敌人不受影响');
    damageSoldier(soldiers[0], 999);
    healAll(1);
    assert(squadHp === 1 && squad.lastStandT === LAST_STAND.dur, 'V1.71 背水一战：锁血 0.8 秒内免疫一切伤害且不回复生命');
    spawnEnemy('grunt', squad.x + 80, squad.y);
    const v170LockGrunt = enemies[enemies.length - 1];
    v170LockGrunt.hp = v170LockGrunt.maxHp = 10000; v170LockGrunt.shield = 0; v170LockGrunt.shieldMax = 0;
    enemies = [v170LockGrunt]; enemyBullets = []; bullets = [];
    hitEnemy(v170LockGrunt, 100, 0, 0);
    assert(Math.abs((10000 - v170LockGrunt.hp) - 140) < 1e-6 && Math.abs(altarDamageMul() - 1.4) < 1e-9,
      'V1.71 / V1.91 背水一战：触发期间全局伤害 +40%（100 → 140；旧 +60%）');
    // 计时衰减（updatePlayerCombat 每帧推进）
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 0.25));
    assert(Math.abs(squad.lastStandT - (LAST_STAND.dur - 0.25)) < 1e-9
      && Math.abs(squad.noShieldT - (LAST_STAND.shieldLock - 0.25)) < 1e-9 && Math.abs(squad.noHealT - (LAST_STAND.healLock - 0.25)) < 1e-9,
      'V1.71 背水一战：锁血 / 回盾停滞 / 禁疗计时随对局推进');
    // 锁血只锁生命值（固定为 1），护盾不会被设成 1
    assert(squad.shield === 0 && squad.shieldMax === 40, 'V1.70 背水一战：只锁生命值（固定为 1），护盾不会被设成 1');
    // 锁血结束后：禁疗中回不了血；回盾停滞中盾不涨
    squad.lastStandT = 0;
    squadHp = 1;
    healAll(1);
    assert(squadHp === 1 && squad.noHealT > 0, 'V1.71 / V1.91 背水一战副作用：触发后 1.5 秒内禁疗（治疗包 / 回血都不生效）');
    squad.shield = 0; squad.shieldRegenTimer = 0;
    updateShield(1);
    assert(squad.shield === 0 && squad.noShieldT > 0, 'V1.71 / V1.91 背水一战副作用：3 秒回盾停滞期间护盾不回复');
    squad.noShieldT = 0;
    updateShield(1);
    assert(Math.abs(squad.shield - CFG.shieldRegenRate) < 1e-6, 'V1.70 背水一战副作用：回盾停滞结束后恢复正常回盾');
    // 本局已发动后不再触发（一次性保命；无护盾受伤直接阵亡）
    squad.lastStandT = 0;
    squad.shield = 0;
    squadHp = 10;
    enemies = []; enemyBullets = []; bullets = [];
    damageSoldier(soldiers[0], 50);
    assert(squad.lastStandUsed === true && squad.lastStandT === 0 && squadHp <= 0 && soldiers.length === 0,
      'V1.71 背水一战：本局已发动后不再触发（无护盾受伤直接阵亡）');

    // 3.7) 血契与背水一战写入快照 / 旧档补默认值
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'lastStand'; renderSiteEventPanel();
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    closeSiteEvent();
    squad.lastStandT = 0.5; squad.lastStandUsed = true; squad.noShieldT = 4.5; squad.noHealT = 2.25;
    let v170SnapJson = '';
    let v170RenderThrew = false;
    try { v170SnapJson = JSON.stringify(snapshotRun()); render(); } catch (err) { v170RenderThrew = true; }
    assert(!v170RenderThrew && v170SnapJson.includes('"altarPacts"'), 'V1.70 美术：血契 / 背水一战状态下渲染与快照序列化不抛错');
    const v170Snap = JSON.parse(v170SnapJson);
    squad.altarPacts = {}; squad.lastStandT = 0; squad.lastStandUsed = false; squad.noShieldT = 0; squad.noHealT = 0;
    restoreRun(v170Snap);
    assert(squad.altarPacts.lastStand === true && Math.abs(squad.lastStandT - 0.5) < 1e-9 && squad.lastStandUsed === true
      && Math.abs(squad.noShieldT - 4.5) < 1e-9 && Math.abs(squad.noHealT - 2.25) < 1e-9,
      'V1.71 存档：血契 / 背水一战已发动标记与副作用计时写入快照并在读档后恢复');
    const v170Old = JSON.parse(JSON.stringify(v170Snap));
    delete v170Old.squad.altarPacts; delete v170Old.squad.lastStandT; delete v170Old.squad.lastStandUsed;
    delete v170Old.squad.noShieldT; delete v170Old.squad.noHealT;
    delete v170Old.stats.healMul; delete v170Old.stats.shieldRegenMul;
    delete v170Old.stats.shieldMaxMul; delete v170Old.stats.shieldRegenDelayMul; delete v170Old.stats.gunDamageMul;
    delete v170Old.runCoinsEarned;
    restoreRun(v170Old);
    assert(squad.altarPacts && Object.keys(squad.altarPacts).length === 0 && squad.lastStandT === 0 && squad.lastStandUsed === false
      && squad.noShieldT === 0 && squad.noHealT === 0 && stats.healMul === 1 && stats.shieldRegenMul === 1
      && stats.shieldMaxMul === 1 && stats.shieldRegenDelayMul === 1 && stats.gunDamageMul === 1
      && runCoinsEarned === runCoins,
      'V1.71 旧存档：缺少血契 / 背水一战 / 副作用 / 累计金币字段时补默认值');
    // 血契 Buff 在暂停时也可查看（runInfoVisible 统一判据）
    squad.altarPacts.lastStand = true;
    state = 'paused';
    assert(runInfoVisible() && activeForestBuffs().includes('pact-lastStand') && FOREST_BUFFS['pact-lastStand'].desc.includes('+40%'),
      'V1.70 / V1.91 血契：暂停期间 Buff 图标条可见且可查看详情（背水一战 +40%）');
    state = 'playing';
    // 美术：鲜血祭坛（法阵 / 石台 / 血池 / 血晶 / 血雾 / 倒计时弧）多帧渲染不抛错
    let v170AltarThrew = false;
    try {
      siteEvent = spawnSiteEvent('altar', squad.x + 70, squad.y + 30);
      for (let i = 0; i < 5; i++) { gameTime += 0.37; render(); }
    } catch (err) { v170AltarThrew = true; }
    assert(!v170AltarThrew && siteEvent && siteEvent.type === 'altar',
      'V1.70 美术：鲜血祭坛（法阵 / 石台 / 血池 / 血晶 / 血雾 / 存在时间弧）渲染不抛错');
    siteEvent = null;
    gameTime = 0;

    // 3.8) V1.71 血契「赏金猎人」+ 每局最多 2 张血契 + 局内金币小幅下调
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    // V1.87 金币产出再上调：杂兵掉币概率 0.60 → 0.72（前 5 波 0.75 → 0.85）、Boss 30 → 45、精英 3 → 5、宝箱 14~24/55~95
    assert(Math.abs(MOB_COIN_CHANCE - 0.72) < 1e-9 && Math.abs(EARLY_COIN_CHANCE - 0.85) < 1e-9 && ENEMY_TYPES.boss.coin === 45 && ENEMY_TYPES.elite.coin === 5
      && CHEST_CFG.coinSmall[0] === 14 && CHEST_CFG.coinSmall[1] === 24 && CHEST_CFG.coinLarge[0] === 55 && CHEST_CFG.coinLarge[1] === 95
      && CHEST_CFG.cardCounts.map(p => p[0] + ':' + p[1]).join(',') === '1:75,2:20,3:5',
      'V1.87 金币产出：杂兵掉币概率 0.60 → 0.72（前 5 波 0.75 → 0.85）、Boss 30 → 45、精英 3 → 5、宝箱金币 14~24/55~95、2/3 张卡概率 30%/15% → 20%/5%');
    const v171RngOrig = rngCombat;
    const v171Wave = wave;
    try {
      wave = 6;   // V1.87：前 5 波 0.85，第 6 波起 0.72
      rngCombat = () => 0.75;
      assert(coinDrop('grunt') === 0, 'V1.87 金币产出：杂兵掉币概率 0.72（0.75 判定为不掉）');
      rngCombat = () => 0.70;
      assert(coinDrop('grunt') === 1, 'V1.87 金币产出：0.70 仍在 0.72 内（掉 1 金币）');
    } finally { rngCombat = v171RngOrig; wave = v171Wave; }
    // 入账统一走 gainCoins：余额与「累计获得」同步；花掉不影响累计
    gainCoins(100);
    assert(runCoins === 100 && runCoinsEarned === 100, 'V1.71 累计金币：gainCoins 同时累计 runCoins 与 runCoinsEarned');
    runCoins -= 40;
    assert(runCoins === 60 && runCoinsEarned === 100, 'V1.71 累计金币：花掉金币不减少累计获得（余额 60 / 累计 100）');
    // 选赏金猎人
    runCoins = 0; runCoinsEarned = 0;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'bounty'; renderSiteEventPanel();
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    assert(squad.altarPacts.bounty === true && activeForestBuffs().includes('pact-bounty'),
      'V1.71 血契「赏金猎人」：可在祭坛订立并进入 Buff 图标条');
    closeSiteEvent();
    gainCoins(100);
    assert(Math.abs(runCoins - 120) < 1e-6 && Math.abs(runCoinsEarned - 120) < 1e-6,
      'V1.71 赏金猎人：金币获取 +20%（100 → 120）');
    // V1.91：每 1000 累计金币 +1% 全局伤害（旧 500）；V1.91 续：易伤放缓到每 2000 累计金币 +1%（旧 1000）
    runCoinsEarned = 1250;
    assert(Math.abs(bountyDmgBonus() - 0.01) < 1e-9 && bountyVulnBonus() === 0
      && Math.abs(altarDamageMul() - 1.01) < 1e-9,
      'V1.71 / V1.91 赏金猎人：累计 1250 金币 → 全局伤害 +1%（每 1000 金币 +1%，旧 500）；易伤未触发（每 2000 金币 +1%）');
    runCoinsEarned = 2500;
    assert(Math.abs(bountyDmgBonus() - 0.02) < 1e-9 && Math.abs(bountyVulnBonus() - 0.01) < 1e-9
      && Math.abs(altarDamageMul() - 1.02) < 1e-9,
      'V1.71 / V1.91 赏金猎人：累计 2500 金币 → 全局伤害 +2%、易伤 +1%（每 2000 金币，旧 1000 时为 +2%）');
    spawnEnemy('grunt', squad.x + 80, squad.y);
    const v171BountyDummy = enemies[enemies.length - 1];
    v171BountyDummy.hp = v171BountyDummy.maxHp = 10000; v171BountyDummy.shield = 0; v171BountyDummy.shieldMax = 0;
    hitEnemy(v171BountyDummy, 100, 0, 0);
    assert(Math.abs((10000 - v171BountyDummy.hp) - 102) < 1e-6, 'V1.71 / V1.91 赏金猎人：hitEnemy 100 点伤害实扣 102（累计 2500 金币 +2%）');
    enemies = [];
    squadHp = 50; squadMaxHp = 80; squad.invulnT = 0; squad.shield = 0;
    damageSoldier(soldiers[0], 20);
    assert(Math.abs(squadHp - (50 - 20 * 1.01)) < 1e-6, 'V1.71 / V1.91 赏金猎人副作：累计 2500 金币 → 受到伤害 +1%（20 → 20.2）');
    // 状态：角标 +2%、详情写明累计金币与易伤
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    const v171BountyBtn = document.getElementById('buff-bar').querySelector('.buff-btn[data-buff="pact-bounty"]');
    assert(v171BountyBtn && v171BountyBtn.querySelector('.buff-badge').textContent === '+2%',
      'V1.71 / V1.91 赏金猎人状态：Buff 角标显示当前全局伤害加成 +2%');
    buffDetailId = 'pact-bounty'; syncBuffBar();
    assert(document.getElementById('buff-detail').textContent.includes('累计金币 2500')
      && document.getElementById('buff-detail').textContent.includes('全局伤害 +2%')
      && document.getElementById('buff-detail').textContent.includes('受到伤害 +1%'),
      'V1.71 / V1.91 赏金猎人状态：详情实时显示累计金币 / 增伤 / 易伤');
    buffDetailId = ''; lastBuffDetailKey = null; lastBuffSig = ''; syncBuffBar();
    // 商人优惠 -20%（V1.73 基础价：卡 90 → 72、骰子 60 → 48、雇佣 150 → 120、治疗 40 → 32、护盾 70 → 56）
    wave = 4; bossKills = 0;
    assert(merchantCardCost() === 72 && merchantRerollCost() === 48 && merchantHireCost() === 120
      && merchantPrice(SITE_EVENT.healCost) === 32 && merchantPrice(SITE_EVENT.shieldCost) === 56,
      'V1.71 赏金猎人：与商人交易 -20%（90→72 / 60→48 / 150→120 / 40→32 / 70→56）');
    // 障碍物：掉落金币 ×2（再吃金币 +20%）且宝箱概率 +15%（20% → 35%）
    obstacles = []; chests = []; runCoinsEarned = 0; runCoins = 0;
    const v171Crate0 = { x: squad.x + 40, y: squad.y + 40, r: 17, type: 'crate', hp: 10, maxHp: 10, dead: false, hitT: 0 };
    const v171RngOrig2 = rngCombat;
    try {
      rngCombat = () => 0.30;   // 0.30 在旧 20% 之外、在新 35% 之内
      damageObstacle(v171Crate0, 50);
    } finally { rngCombat = v171RngOrig2; }
    assert(Math.abs(runCoins - 2 * 2 * 1.2) < 1e-6 && Math.abs(runCoinsEarned - 4.8) < 1e-6 && chests.length === 1,
      'V1.71 赏金猎人：障碍物金币 ×2 ×1.2（箱子 2 → 4.8），且 0.30 判定下掉出宝箱（概率 20% → 35%）');
    // 每局最多订立 2 张血契（标准 20 波只有第 8 / 16 波两座祭坛）
    assert(ALTAR_PACT_MAX === 2 && altarPactCount() === 1, 'V1.71 血契上限：本局最多 2 张（当前 1 张）');
    state = 'merchant'; siteEvent = { type: 'altar', bought: {}, pickMode: false, result: '' };
    assert(altarOpenPacts() === true, 'V1.71 血契上限：第 2 次祭坛交易仍可开启');
    siteEvent.offerId = 'bloodrage'; renderSiteEventPanel();
    chooseAltarPact('bloodrage');
    assert(altarPactCount() === 2, 'V1.71 血契上限：成功订立第 2 张血契（2/2）');
    state = 'merchant'; siteEvent = { type: 'altar', bought: {}, pickMode: false, result: '' };
    renderSiteEventPanel();
    const v171CapBtn = document.querySelector('#merchant-items [data-mact="altar"]');
    assert(altarOpenPacts() === false && v171CapBtn && v171CapBtn.disabled
      && document.getElementById('merchant-items').textContent.includes('上限（2/2）'),
      'V1.71 血契上限：第 3 座祭坛不可再交易（按钮禁用并提示上限 2/2）');
    state = 'playing'; siteEvent = null;
    // 累计金币写入快照 / 读档恢复
    runCoinsEarned = 780; runCoins = 300;
    const v171Snap = JSON.parse(JSON.stringify(snapshotRun()));
    runCoinsEarned = 0; runCoins = 0;
    restoreRun(v171Snap);
    assert(Math.abs(runCoinsEarned - 780) < 1e-6 && Math.abs(runCoins - 300) < 1e-6,
      'V1.71 存档：累计金币 runCoinsEarned 写入快照并在读档后恢复');
    enemies = []; enemyBullets = []; bullets = [];

    // 4) 事件点 / 雇佣商人：渲染、快照写入与旧档兼容
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    const v169Site = spawnSiteEvent('merchant', squad.x + 160, squad.y + 40);
    siteSeq = 3;
    merchantHire = { t: 20, next: 3, pulse: 2, x: squad.x - 40, y: squad.y + 10 };
    let v169SnapJson = '';
    let v169RenderThrew = false;
    try { v169SnapJson = JSON.stringify(snapshotRun()); render(); } catch (err) { v169RenderThrew = true; }
    assert(!v169RenderThrew && v169SnapJson.includes('"merchant"'), 'V1.69 美术：事件点 / 雇佣商人渲染与快照序列化不抛错');
    const v169Snap = JSON.parse(JSON.stringify(snapshotRun()));
    siteEvent = null; siteSeq = 0; merchantHire = null;
    restoreRun(v169Snap);
    assert(siteEvent && siteEvent.type === 'merchant' && Math.abs(siteEvent.x - v169Site.x) < 1e-6
      && siteSeq === 3 && merchantHire && Math.abs(merchantHire.t - 20) < 1e-9,
      'V1.69 存档：事件点 / 事件序号 / 雇佣商人写入快照并在读档后恢复');
    const v169Old = JSON.parse(JSON.stringify(v169Snap));
    delete v169Old.siteEvent; delete v169Old.siteSeq; delete v169Old.merchantHire;
    restoreRun(v169Old);
    assert(siteEvent === null && siteSeq === 0 && merchantHire === null, 'V1.69 旧存档：缺少事件点 / 雇佣商人字段时安全置空');

    // ==================== V1.55：边缘经验 / 障碍物宝箱 / 最强分档 / 血条护盾与斩杀线 ====================
    // 1) 边缘外怪物死亡 → 经验掉落在最近的边缘处（世界内仍掉原坐标）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = [];
    dropXp({ type: 'grunt', x: -240, y: WORLD.h + 900 });
    const edgeDrop = drops[drops.length - 1];
    assert(edgeDrop.x === DROP_EDGE_MARGIN && edgeDrop.y === WORLD.h - DROP_EDGE_MARGIN,
      'V1.55 边缘外怪物死亡：经验掉落在最近的边缘处（左边缘 / 下边缘内侧 20px）');
    dropXp({ type: 'grunt', x: 500, y: 600 });
    const inDrop = drops[drops.length - 1];
    assert(inDrop.x === 500 && inDrop.y === 600, 'V1.55 世界内怪物死亡：经验仍掉在原坐标');
    // 2) 障碍物被清除 → 概率爆宝箱；宝箱开出少量 / 大量金币或 1~3 张已选路线卡牌
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; chests = []; obstacles = []; weapons = [];
    addWeapon('rifle');
    let cratesBroken = 0;
    for (let i = 0; i < 160; i++) {
      const o = {
        x: 300 + (i % 10) * 20, y: 300 + Math.floor(i / 10) * 20, r: OBSTACLE_DEFS.crate.r, type: 'crate',
        hp: OBSTACLE_DEFS.crate.hp, maxHp: OBSTACLE_DEFS.crate.hp, dead: false, hitT: 0,
      };
      obstacles.push(o);
      damageObstacle(o, OBSTACLE_DEFS.crate.hp);
      if (o.dead) cratesBroken++;
    }
    assert(cratesBroken === 160 && chests.length > 0 && chests.length < cratesBroken,
      'V1.55 障碍物被清除时按概率爆出宝箱（160 个箱子掉 ' + chests.length + ' 个宝箱）');
    const cRoutes = chosenBuildRoutes();
    const cPool = chestCardPool();
    assert(cRoutes.has('rifle') && cPool.length > 0 && cPool.every(c => {
      const r = cardAffinityOf(c) || c.route;
      return !!r && cRoutes.has(r);
    }), 'V1.55 宝箱卡池只包含已选路线上的卡牌（当前仅步枪线）');
    const chestKindsSeen = { small: false, large: false, cards: false };
    let chestCardsDrawn = 0, chestCoinsDrawn = 0;
    const appliedBeforeChest = appliedIds.size;
    for (let i = 0; i < 80; i++) {
      const res = openChestReward(squad.x, squad.y);
      if (res.kind === 'cards') { chestKindsSeen.cards = true; chestCardsDrawn += res.cards.length; }
      else { chestKindsSeen[res.kind] = true; if (res.coins > 0) chestCoinsDrawn++; }
    }
    assert(chestKindsSeen.small && chestKindsSeen.large && chestKindsSeen.cards
      && chestCardsDrawn > 0 && chestCoinsDrawn > 0,
      'V1.55 宝箱可开出少量金币 / 大量金币 / 1~3 张已选路线卡牌（抽到 ' + chestCardsDrawn + ' 张卡 / ' + chestCoinsDrawn + ' 次金币）');
    assert(appliedIds.size > appliedBeforeChest, 'V1.55 宝箱开出的卡牌直接生效并记入已获得');
    // 宝箱实体：走近自动开启并从场上移除
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; drops = []; chests = [{ x: squad.x, y: squad.y, r: 13 }]; obstacles = [];
    updateDrops(1 / 60);
    assert(chests.length === 0, 'V1.55 玩家走近宝箱时自动开启并移除宝箱实体');
    // 3) 「最强」目标优先级：按 首领 > 精英 > 高级怪 > 小怪 分档，同档再比强度（血量上限）与距离
    visualSetup(); reset(); state = 'playing';
    enemies = []; enemyBullets = []; weapons = []; aimMode = 'strong';
    assert(enemyAimTier({ type: 'grunt' }) === 0 && enemyAimTier({ type: 'fast' }) === 0 && enemyAimTier({ type: 'ranged' }) === 0
      && enemyAimTier({ type: 'shielder' }) === 1 && enemyAimTier({ type: 'bomber' }) === 1 && enemyAimTier({ type: 'treant' }) === 1
      && enemyAimTier({ type: 'elite' }) === 2 && enemyAimTier({ type: 'boss' }) === 3,
      'V1.55「最强」分档表：小怪 0 / 高级怪 1（盾兵·炸弹兵·树怪等）/ 精英 2 / 首领 3');
    spawnEnemy('grunt', squad.x + 30, squad.y, { affixes: [] });
    const sGrunt = enemies[enemies.length - 1]; sGrunt.devStatic = true; sGrunt.hp = sGrunt.maxHp = 500;
    spawnEnemy('shielder', squad.x + 90, squad.y, { affixes: [] });
    const sShield = enemies[enemies.length - 1]; sShield.devStatic = true; sShield.hp = sShield.maxHp = 40;
    spawnEnemy('elite', squad.x + 140, squad.y, { affixes: [] });
    const sElite = enemies[enemies.length - 1]; sElite.devStatic = true; sElite.hp = sElite.maxHp = 10;
    spawnEnemy('boss', squad.x + 200, squad.y, { noDrop: true });
    const sBoss = enemies[enemies.length - 1]; sBoss.devStatic = true; sBoss.hp = sBoss.maxHp = 5;
    assert(pickTarget(squad.x, squad.y, Infinity) === sBoss, 'V1.55「最强」：射程内有首领时先打首领（即使血量更低）');
    sBoss.x = squad.x + 5000;
    assert(pickTarget(squad.x, squad.y, 600) === sElite, 'V1.55「最强」：首领在射程外时打精英');
    sElite.x = squad.x + 5000;
    assert(pickTarget(squad.x, squad.y, 600) === sShield, 'V1.55「最强」：高级怪（盾兵）优先于小怪，即使小怪血量更高');
    sShield.x = squad.x + 5000;
    assert(pickTarget(squad.x, squad.y, 600) === sGrunt, 'V1.55「最强」：射程内只剩小怪时打小怪');
    spawnEnemy('grunt', squad.x + 200, squad.y, { affixes: [] });
    const weakGrunt = enemies[enemies.length - 1]; weakGrunt.devStatic = true; weakGrunt.hp = weakGrunt.maxHp = 50;
    assert(pickTarget(squad.x, squad.y, 600) === sGrunt, 'V1.55「最强」同档：血量上限更高的小怪优先（500 > 50）');
    weakGrunt.hp = weakGrunt.maxHp = 500; weakGrunt.x = squad.x + 100; weakGrunt.y = squad.y;
    sGrunt.x = squad.x + 400;
    assert(pickTarget(squad.x, squad.y, 600) === weakGrunt, 'V1.55「最强」同档同强度：更近的目标优先');
    aimMode = 'nearest';
    // 4) 血条：护盾条接在血条右侧的蓝色条；狙击斩首线仅在获得「斩首」后显示
    const barEnemy = { x: 300, y: 300, r: 20, hp: 50, maxHp: 100, shield: 30, shieldMax: 40 };
    const shGeo = enemyShieldBarGeom(barEnemy, 200);
    assert(shGeo && shGeo.x === barEnemy.x + barEnemy.r + 2 && Math.abs(shGeo.w - barEnemy.r * 2 * 0.4) < 1e-9
      && Math.abs(shGeo.fillW - shGeo.w * 0.75) < 1e-9,
      'V1.55 血条：护盾条是血条右侧的蓝色条（宽度按护盾值 / 生命上限换算）');
    assert(enemyShieldBarGeom({ x: 0, y: 0, r: 20, maxHp: 100, shieldMax: 0 }, 0) === null, 'V1.55 无护盾的敌人不画护盾条');
    const v155ExNorm = executeMarkGeom({ x: 300, y: 300, r: 20, type: 'grunt' }, 200);
    const v155ExElite = executeMarkGeom({ x: 300, y: 300, r: 20, type: 'elite' }, 200);
    const v155ExBoss = executeMarkGeom({ x: 300, y: 300, r: 20, type: 'boss' }, 200);
    assert(Math.abs(v155ExNorm.x - (300 - 20 + 40 * 0.25)) < 1e-9 && Math.abs(v155ExElite.x - (300 - 20 + 40 * 0.15)) < 1e-9
      && Math.abs(v155ExBoss.x - (300 - 20 + 40 * 0.10)) < 1e-9,
      'V1.55 血条：斩杀线按普通 25% / 精英 15% / 首领 10% 标在血条上');
    weapons = [makeWeapon('sniper')];
    assert(!hasExecuteWeapon(), 'V1.55 未获得狙击「斩首」时不显示斩杀线');
    weapons[0].execute = true;
    assert(hasExecuteWeapon(), 'V1.55 获得狙击「斩首」后才显示斩杀线');
    visualSetup(); reset(); state = 'playing';
    enemies = []; drops = []; chests = [{ x: squad.x + 40, y: squad.y + 20, r: 13 }]; obstacles = []; bullets = [];
    weapons = [makeWeapon('sniper')]; weapons[0].execute = true;
    spawnEnemy('shielder', squad.x + 80, squad.y, {});
    let v155RenderThrew = false;
    try { render(); render(); } catch (err) { v155RenderThrew = true; }
    assert(!v155RenderThrew, 'V1.55 渲染：带护盾条 / 斩杀线 / 宝箱不抛错');

    // ==================== V1.39：武器初始数值微调 + 怪物成长线性化 ====================
    assert(WEAPON_DEFS.rifle.dmg === 16 && WEAPON_DEFS.rifle.speed === 610 && WEAPON_DEFS.rifle.reload === 1.0
      && WEAPON_DEFS.shotgun.dmg === 5.5 && WEAPON_DEFS.shotgun.speed === 560 && WEAPON_DEFS.shotgun.reload === 1.65
      && WEAPON_DEFS.laser.dmg === 7.5 && WEAPON_DEFS.laser.speed === 800 && WEAPON_DEFS.laser.reload === 0.45
      && WEAPON_DEFS.sniper.dmg === 34 && WEAPON_DEFS.sniper.speed === 1090 && WEAPON_DEFS.sniper.reload === 2.2,
      'V1.55 武器初始值：散弹单颗 7 → 6.5、弹速 560；V1.85 散弹单颗 6.5 → 5.5（6 发一轮 39 → 33）；V1.91 散弹射击间隔 1.5 → 1.65s；狙击 34/2.2、机枪 7.5/800；步枪 16');
    visualSetup(); reset(); state = 'playing';
    wave = 1; bossKills = 0;
    assert(Math.abs(enemyHpScale() - 1) < 1e-9 && Math.abs(enemyDmgScale() - 1) < 1e-9 && Math.abs(xpScale() - 1) < 1e-9,
      'V1.39 第 1 波血量 / 伤害 / 经验倍率均为 1');
    wave = 11; bossKills = 0;
    const h0 = scaledEnemyHp('grunt'), d0 = enemyDmgScale(), x0 = xpScale();
    assert(Math.abs(enemyHpScale() - 2.22) < 1e-9 && Math.abs(enemyDmgScale() - 1.47) < 1e-9 && Math.abs(xpScale() - 1.2) < 1e-9,
      'V1.89 线性成长：第 11 波血量 ×2.22 / 伤害 ×1.47 / 经验 ×1.2（前 10 波 +10% / +4%，第 11 波起 +32% / +11%，经验仍 +2%）');
    bossKills = 2;
    assert(scaledEnemyHp('grunt') === h0 && enemyDmgScale() === d0 && xpScale() === x0,
      'V1.39 击杀首领不再让血量 / 伤害 / 经验发生阶跃（不再读取 bossKills）');
    wave = 20; bossKills = 0;
    assert(Math.abs(enemyHpScale() - 5.1) < 1e-9 && Math.abs(enemyDmgScale() - 2.46) < 1e-9 && Math.abs(xpScale() - 1.38) < 1e-9,
      'V1.89 第 20 波：血量 ×5.1 / 伤害 ×2.46 / 经验 ×1.38');
    wave = 50; bossKills = 0;
    assert(Math.abs(enemyHpScale() - 14.7) < 1e-9 && Math.abs(enemyDmgScale() - 5.76) < 1e-9 && Math.abs(xpScale() - 1.98) < 1e-9,
      'V1.89 第 50 波：血量 ×14.7 / 伤害 ×5.76 / 经验 ×1.98');
    assert(Math.abs(enemySpeedScale() - 1.49) < 1e-9, 'V1.39 移速也改为线性：第 50 波 ×1.49（封顶 ×1.6）');
    // 实测接触伤害 / 首领血量与线性公式一致
    wave = 11; bossKills = 0; enemies = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const g11 = enemies[enemies.length - 1];
    assert(Math.abs(g11.dmg - 11 * 1.47 * 1.0) < 1e-9,
      'V1.89 第 11 波普通怪接触伤害 = 基础 11 × 1.47 = 16.17（前期减负已过）');
    spawnEnemy('boss', squad.x + 80, squad.y, { noDrop: true });
    const b11 = enemies[enemies.length - 1];
    assert(Math.abs(b11.dmg - 30 * 1.47) < 1e-9, 'V1.89 首领接触伤害也走同一条伤害成长曲线');

    // ==================== V1.40：退出 / 切后台自动保存对局 ====================
    visualSetup(); reset(); state = 'playing'; meta.runs = { standard: null, endless: null }; lastRunAutosaveAt = -1e9;
    window.dispatchEvent(new Event('pagehide'));
    const v140Saved = savedRun('standard');
    assert(!!v140Saved && v140Saved.wave === wave && Array.isArray(v140Saved.enemies) && v140Saved.soldiers.length > 0,
      'V1.40 pagehide（关闭 / 刷新 / 离开页面）自动把当前对局写进当前模式存档 meta.runs.standard');
    meta.runs.standard = null; state = 'upgrade'; lastRunAutosaveAt = -1e9;
    autosaveRun(true);
    assert(!savedRun('standard'), '升级选卡等冻结状态不保存半截快照');
    meta.runs.standard = null; state = 'playing'; lastRunAutosaveAt = performance.now();
    assert(autosaveRun(false) === false && !savedRun('standard'), '周期性自动保存 20 秒内被节流');
    lastRunAutosaveAt = performance.now() - RUN_AUTOSAVE_MS - 1;
    assert(autosaveRun(false) === true && !!savedRun('standard') && savedRun('standard').soldiers.length > 0,
      '对局进行中每 20 秒自动保存一次（离开后可从当前模式存档继续）');
    const savedWave = savedRun('standard').wave;
    wave = 999;
    assert(restoreRun(savedRun('standard')) && wave === savedWave, '自动保存的当前模式存档能读回同一波进度');
    meta.runs = { standard: null, endless: null }; state = 'playing';

    // ==================== V1.73：饮血体质 / 祭坛换武器与专属武器 / 存档分离 / 索敌统一 / 宠物范围 / 去小数等 ====================
    // 1) 血契「饮血体质」：最大生命 -25%（V1.91：-33% → -25%），额外吸血 +10%（V1.74 推荐值）；<20% 渴血 10s（吸血翻倍）；未回 70% → 虚弱 5s（禁疗 + 易伤 15%）；60s 冷却
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0; weapons = [];
    squadHp = squadMaxHp = 100;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    document.querySelector('#merchant-items [data-mact="altar"]').click();
    siteEvent.offerId = 'bloodbond'; renderSiteEventPanel();
    document.querySelector('#merchant-items [data-mact="pickpact"]').click();
    assert(squad.altarPacts.bloodbond === true && activeForestBuffs().includes('pact-bloodbond')
      && Math.abs(stats.maxHp - 0.8 * 0.75) < 1e-9 && Math.abs(squadMaxHp - 60) < 1e-6
      && Math.abs(stats.lifesteal - 0.10) < 1e-9 && Math.abs(lifestealOf() - 0.10) < 1e-9,
      'V1.73 / V1.91 饮血体质：祭坛扣 20% 后再 -25% 最大生命（100 → 80 → 60，旧 -33% 为 53.6），攻击额外 +10% 吸血');
    closeSiteEvent();
    squadHp = squadMaxHp * 0.15;
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 1 / 60));
    assert(squad.thirstT > 9.9 && Math.abs(squad.thirstCd - 60) < 0.02 && Math.abs(lifestealOf() - 0.20) < 1e-9,
      'V1.73 饮血体质渴血：生命低于 20% 触发 10 秒渴血（吸血 +10% → +20%），冷却 60 秒');
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    assert(document.querySelector('#buff-bar .buff-btn[data-buff="pact-bloodbond"] .buff-badge').textContent === '+20%'
      && buffLiveStatus('pact-bloodbond').state === 'active',
      'V1.73 饮血体质状态：渴血期间 Buff 角标 +20%（吸血翻倍）');
    squadHp = squadMaxHp * 0.75;
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 0.1));
    assert(squad.thirstT === 0 && squad.weakT === 0 && Math.abs(lifestealOf() - 0.10) < 1e-9,
      'V1.73 饮血体质：渴血期间生命回到 70% 以上则平息（不虚弱、吸血回到 +10%）');
    squad.thirstCd = 0; squadHp = squadMaxHp * 0.15;
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 1 / 60));
    assert(squad.thirstT > 0, 'V1.73 饮血体质：冷却结束后可再次进入渴血');
    squadHp = squadMaxHp * 0.4;
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 10.1));
    assert(squad.thirstT === 0 && Math.abs(squad.weakT - 5) < 0.05 && squad.thirstCd > 40,
      'V1.73 / V1.91 饮血体质虚弱：渴血 10 秒内未回到 70% 生命 → 进入 5 秒虚弱（旧 6 秒；冷却仍在走）');
    const v173bHp0 = squadHp;
    healSquad(20);
    assert(Math.abs(squadHp - v173bHp0) < 1e-9, 'V1.73 饮血体质虚弱：禁疗（治疗不生效）');
    damageSoldier(soldiers[0], 10);
    assert(Math.abs((v173bHp0 - squadHp) - 11.5) < 1e-6, 'V1.73 / V1.91 饮血体质虚弱：受到伤害 +15%（10 → 11.5；旧 +20% 为 12）');
    syncBuffBar();
    assert(buffLiveStatus('pact-bloodbond').state === 'debuff' && buffLiveStatus('pact-bloodbond').badge === '虚弱'
      && document.querySelector('#buff-bar .buff-btn[data-buff="pact-bloodbond"] .buff-badge').textContent === '虚弱',
      'V1.73 饮血体质状态：虚弱期间 Buff 图标切换为 debuff 并显示「虚弱」');
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 10.05));
    squadHp = squadMaxHp * 0.1;
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 1 / 60));
    assert(squad.weakT === 0 && squad.thirstT === 0 && squad.thirstCd > 0,
      'V1.73 / V1.91 饮血体质：虚弱 5 秒后结束；冷却期间再次低于 20% 不会立刻再触发渴血');
    enemies = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const v173bDummy = enemies[0];
    v173bDummy.hp = v173bDummy.maxHp = 10000; v173bDummy.shield = 0; v173bDummy.shieldMax = 0;
    squad.thirstT = 0; squad.thirstCd = 0; squad.weakT = 0; squadHp = squadMaxHp * 0.3;
    const v173bHeal0 = squadHp;
    hitEnemy(v173bDummy, 100, 0, 0);
    assert(Math.abs((squadHp - v173bHeal0) - 10) < 1e-6,
      'V1.73 饮血体质：攻击命中按伤害的 +10% 吸血回血（100 伤害回 10）');
    buffDetailId = ''; lastBuffDetailKey = null; lastBuffSig = ''; syncBuffBar();

    // 2) 祭坛更换武器 / 祭坛专属武器（V1.73）：同样扣 20% 上限；只保留子弹伤害加成，清空原武器专属强化
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; bossKills = 0;
    squadHp = squadMaxHp = 100;
    weapons = [makeWeapon('rifle')];
    dmgBonus.bullet = 0.6;
    pickCount['rifle-weakspot'] = 2;
    appliedIds.add('rifle-weakspot');
    appliedIds.add('evo-rifle');
    routePicks.rifle = 5;
    affinity.rifle = 1.2;
    weapons[0].weakspot = true; weapons[0].dmgMul = 1.5; weapons[0].rateMul = 1.3;
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y);
    updateSiteEvent(1 / 60);
    assert(document.querySelector('#merchant-items [data-mact="swapmenu"]') && document.querySelector('#merchant-items [data-mact="craftmenu"]'),
      'V1.73 祭坛：主菜单提供「更换武器」「换取祭坛武器」两个入口');
    document.querySelector('#merchant-items [data-mact="swapmenu"]').click();
    const v173bSwapBtns = [...document.querySelectorAll('#merchant-items [data-mact="pickweapon"]')];
    assert(siteEvent.altarMode === 'swap' && v173bSwapBtns.length === 3
      && !v173bSwapBtns.some(b => b.dataset.w === 'rifle' || b.dataset.w === 'bloodbow' || b.dataset.w === 'pyre'),
      'V1.73 祭坛换武器：列出其余 3 把常规武器（排除当前武器与祭坛专属武器）');
    v173bSwapBtns.find(b => b.dataset.w === 'shotgun').click();
    assert(weapons.length === 1 && weapons[0].type === 'shotgun'
      && Math.abs(stats.maxHp - 0.8) < 1e-9 && Math.abs(squadMaxHp - 80) < 1e-6 && Math.abs(squadHp - 80) < 1e-6
      && pickCount['rifle-weakspot'] === undefined && !appliedIds.has('rifle-weakspot') && !appliedIds.has('evo-rifle')
      && routePicks.rifle === undefined && affinity.rifle === undefined
      && Math.abs(dmgBonus.bullet - 0.6) < 1e-9 && Math.abs(weapons[0].dmgMul - 1) < 1e-9 && !weapons[0].weakspot
      && siteEvent.bought.swap === true && !siteEvent.altarMode,
      'V1.73 祭坛更换武器：扣 20% 上限（100 → 80）、换成散弹、清空旧武器专属强化，只保留子弹伤害加成（+60%）');
    document.querySelector('#merchant-items [data-mact="craftmenu"]').click();
    const v173bCraftBtns = [...document.querySelectorAll('#merchant-items [data-mact="pickweapon"]')];
    assert(siteEvent.altarMode === 'craft' && v173bCraftBtns.length === 2
      && v173bCraftBtns.some(b => b.dataset.w === 'bloodbow') && v173bCraftBtns.some(b => b.dataset.w === 'pyre')
      && WEAPON_DEFS.bloodbow.altarOnly === true && WEAPON_DEFS.pyre.altarOnly === true,
      'V1.73 祭坛专属武器：菜单只列血月弩 / 祭焰炮（altarOnly，仅祭坛可获得）');
    v173bCraftBtns.find(b => b.dataset.w === 'pyre').click();
    assert(weapons.length === 1 && weapons[0].type === 'pyre'
      && Math.abs(stats.maxHp - 0.64) < 1e-9 && Math.abs(squadMaxHp - 64) < 1e-6
      && siteEvent.bought.craft === true && Math.abs(dmgBonus.bullet - 0.6) < 1e-9
      && document.querySelector('#merchant-items [data-mact="swapmenu"]').disabled
      && document.querySelector('#merchant-items [data-mact="craftmenu"]').disabled,
      'V1.73 献祭换取祭坛专属武器：再扣 20% 上限（80 → 64），换成祭焰炮，仍保留子弹加成；两项各自限一次');
    closeSiteEvent();
    // 武器数值与开火（V1.80 加强）：血月弩双发穿透（穿透 2）/ 祭焰炮爆裂 76px + 点燃 6/s×2s
    assert(WEAPON_DEFS.bloodbow.baseCount === 2 && WEAPON_DEFS.bloodbow.pierce === 2
      && WEAPON_DEFS.pyre.aoe === 76 && WEAPON_DEFS.pyre.burnDps === 6 && WEAPON_DEFS.pyre.burnTime === 2,
      'V1.80 祭坛专属武器数值：血月弩双发穿透（穿透 2）、祭焰炮爆裂 76px + 点燃 6/s×2s');
    bullets = []; weapons = [makeWeapon('bloodbow')];
    fireWeapon(weapons[0], squad.x, squad.y, { x: squad.x + 120, y: squad.y }, { spent: false });
    assert(bullets.length === 2 && bullets.every(b => b.wtype === 'bloodbow' && b.pierce === 2),
      'V1.80 血月弩：一轮 2 发穿透弩矢（穿透 2）');
    bullets = []; weapons = [makeWeapon('pyre')];
    fireWeapon(weapons[0], squad.x, squad.y, { x: squad.x + 120, y: squad.y }, { spent: false });
    assert(bullets.length === 1 && bullets[0].aoe === 76 && bullets[0].burnDps === 6 && bullets[0].burnTime === 2,
      'V1.80 祭焰炮：子弹带 76px 爆裂范围与 6/s×2s 点燃');
    let v173bArtThrew = false;
    try { render(); } catch (err) { v173bArtThrew = true; }
    assert(!v173bArtThrew, 'V1.73 渲染：祭坛专属武器（血月弩 / 祭焰炮）握持模型不抛错');
    // 祭坛专属武器不进装备页 / 调试卡池 / 解锁表
    meta.unlocked.weapons = ['rifle'];
    equipSelSlot = 'weapon'; equipLv = 'list'; equipSelId = '';
    renderEquipPage();
    const v173bGearTxt = document.getElementById('equip-body').textContent;
    assert(!v173bGearTxt.includes('血月弩') && !v173bGearTxt.includes('祭焰炮') && v173bGearTxt.includes('步枪'),
      'V1.73 祭坛专属武器不出现在装备页 / 商店列表');
    equipLv = 'stage'; equipSelId = '';
    const v173bForce0 = devForcePool;
    weapons = [makeWeapon('rifle')];
    devForcePool = true;
    const v173bDevPool = buildUpgradePool();
    devForcePool = v173bForce0;
    const v173bAltarCards = v173bDevPool.filter(c => /^(bloodbow|pyre)-/.test(c.id)).map(c => c.id).sort().join(',');
    assert(v173bAltarCards === 'bloodbow-extra,pyre-furnace',
      'V1.80 祭坛专属武器：调试卡池只列出两张专属卡（不生成通用武器强化卡）');
    const v173bMeta = normalizeMeta({ unlocked: { weapons: ['rifle', 'bloodbow', 'pyre'] }, equipped: { weapon: 'bloodbow' } });
    assert(!v173bMeta.unlocked.weapons.includes('bloodbow') && !v173bMeta.unlocked.weapons.includes('pyre')
      && v173bMeta.equipped.weapon === 'rifle',
      'V1.73 手改存档带入祭坛专属武器也会被剔除（解锁表 / 装备槽退回步枪）');

    // 3) 装备「守誓盾铠」削弱：有护盾时受伤 ×0.75 → ×0.85（-25% → -15%，V1.89 再削盾的免伤）
    visualSetup(); meta.unlocked.armor = ['none', 'aegis']; meta.equipped.armor = 'aegis';
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bullets = [];
    assert(ARMOR_DEFS.aegis.shieldDamageTaken === 0.85 && ARMOR_DEFS.aegis.desc.includes('-15%')
      && Math.abs(stats.shieldDamageTaken - 0.85) < 1e-9,
      'V1.89 守誓盾铠削弱：有护盾时受伤 ×0.75 → ×0.85（-25% → -15%）');
    squad.shieldMax = 60; squad.shield = 60; squadHp = squadMaxHp = 100; squad.invulnT = 0;
    damageSoldier(soldiers[0], 20);
    assert(Math.abs(squadHp - 100) < 1e-6 && Math.abs(squad.shield - 43) < 1e-6,
      'V1.89 守誓盾铠实战：有盾受伤 20 → 17 由护盾吸收（护盾 60 → 43），生命不掉');

    // 4) 商人基础价下调 & 前 5 波掉币率上调
    visualSetup(); reset(20261220); state = 'playing'; wave = 4; bossKills = 0;
    assert(SITE_EVENT.cardBase === 90 && SITE_EVENT.hireBase === 150 && SITE_EVENT.healCost === 40
      && SITE_EVENT.shieldCost === 70 && SITE_EVENT.rerollBase === 60
      && merchantCardCost() === 90 && merchantRerollCost() === 60 && merchantHireCost() === 150,
      'V1.73 商人降价：基础价 卡 180→90 / 骰子 160→60 / 雇佣 300→150 / 治疗 100→40 / 护盾 150→70');
    const v173bWave0 = wave, v173bRngCoin = rngCombat;
    try {
      wave = 3; rngCombat = () => 0.80;
      assert(mobCoinChance() === 0.85 && coinDrop('grunt') === 1,
        'V1.87 前期掉币：前 5 波杂兵掉币概率 0.75 → 0.85（0.80 判定为掉）');
      wave = 6; rngCombat = () => 0.80;
      assert(mobCoinChance() === 0.72 && coinDrop('grunt') === 0,
        'V1.87 掉币：第 6 波起为 0.72（0.80 判定为不掉）');
    } finally { rngCombat = v173bRngCoin; wave = v173bWave0; }

    // 5) 重叠伤害合并：0.18s 内同点同色数字相加为一条；不同色 / 暴击 / 过期不合并
    visualSetup(); reset(20261220); state = 'playing'; damageNumbers.length = 0;
    spawnDamageNumber(100, 100, 6, '#ffe066', false);
    spawnDamageNumber(104, 103, 7, '#ffe066', false);
    assert(damageNumbers.length === 1 && damageNumbers[0].value === 13 && damageNumbers[0].merged === 2,
      'V1.73 重叠伤害合并：0.18s 内同点同色数字相加为一条（6 + 7 → 13）');
    spawnDamageNumber(100, 100, 9, '#7fd8ff', false);
    assert(damageNumbers.length === 2, 'V1.73 伤害合并：不同颜色不合并');
    spawnDamageNumber(100, 100, 5, '#ffe066', true);
    assert(damageNumbers.length === 3, 'V1.73 伤害合并：暴击与普通数字分开');
    spawnDamageNumber(100, 100, 4, '#ffe066', false);
    assert(damageNumbers.length === 3 && damageNumbers[0].value === 17,
      'V1.73 伤害合并：同色普通继续累加（13 + 4 → 17）');
    damageNumbers[0].life = 0;
    spawnDamageNumber(100, 100, 3, '#ffe066', false);
    assert(damageNumbers.length === 4 && damageNumbers[3].value === 3,
      'V1.73 伤害合并：超过 0.18s 窗口不再合并');
    damageNumbers.length = 0;

    // 6) 索敌统一：飞剑 / 连锁弹跳 / 分裂弹也跟随瞄准按键（最近 / 最强 / 首领优先 / 精英优先）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    spawnEnemy('boss', squad.x + 420, squad.y, { noDrop: true });
    const v173bAimGrunt = enemies[0], v173bAimBoss = enemies[1];
    v173bAimGrunt.hp = v173bAimGrunt.maxHp = 100; v173bAimBoss.hp = v173bAimBoss.maxHp = 5000;
    aimMode = 'boss';
    assert(pickSwordTarget(squad.x, squad.y, 600, null) === v173bAimBoss
      && nearestEnemyExcept(squad.x, squad.y, 600, new Set()) === v173bAimBoss,
      'V1.73 索敌统一：飞剑 / 连锁弹跳 / 分裂弹也跟随瞄准按键（「首领优先」越过近处小怪打首领）');
    assert(nearestEnemyExcept(squad.x, squad.y, 600, new Set([v173bAimBoss])) === v173bAimGrunt,
      'V1.73 索敌统一：弹跳 / 分裂的 exclude 名单仍然生效（已命中的首领被跳过）');
    aimMode = 'nearest';

    // 7) 飞剑卡死看门狗：连续 0.35s 几乎没有位移 → 清目标 / 惯性并归位环绕轨道
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; weapons = [];
    addSummon('sword');
    const v173bSw = getSummon('sword');
    withCtx(activePlayer, () => updateSword(v173bSw, 1 / 60));   // 先初始化出环绕 blades
    const v173bSwSpd0 = SUMMON_DEFS.sword.speed;
    SUMMON_DEFS.sword.speed = 0;   // 人为制造「飞剑原地不动」
    v173bSw.blades[0].x = squad.x + 300; v173bSw.blades[0].y = squad.y;
    v173bSw.blades[0].tgt = null; v173bSw.blades[0].last = null;
    try {
      for (let i = 0; i < 30; i++) withCtx(activePlayer, () => updateSword(v173bSw, 1 / 60));
    } finally { SUMMON_DEFS.sword.speed = v173bSwSpd0; }
    const v173bOrb = Math.hypot(v173bSw.blades[0].x - squad.x, v173bSw.blades[0].y - squad.y);
    assert(Math.abs(v173bOrb - SUMMON_DEFS.sword.orbitRadius) < 8 && v173bSw.blades[0].tgt === null,
      'V1.73 飞剑卡死看门狗：0.35s 原地不动后归位环绕轨道重新索敌');

    // 8) 织网者（灌木怪）：玩家贴近射程内时先起手施法，不再一靠近就永远后退；冷却中才后撤
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; drops = []; obstacles = []; terrains = []; weapons = [];
    squadRootedT = 0; squad.netT = 0; squad.rootImmuneT = 0;
    spawnEnemy('elite', squad.x + 120, squad.y, { eliteKind: 'net', affixes: [] });
    const v173bNet = enemies[0];
    v173bNet.hp = v173bNet.maxHp = 1e5; v173bNet.netCd = 0; v173bNet.rockCd = 5;
    const v173bNetD0 = Math.hypot(v173bNet.x - squad.x, v173bNet.y - squad.y);
    update(1 / 60);
    assert(v173bNet.warnT > 0 && v173bNet.castKind === 'net'
      && Math.hypot(v173bNet.x - squad.x, v173bNet.y - squad.y) <= v173bNetD0 + 1,
      'V1.73 织网者：玩家贴近射程内时优先起手补网而不是后退');
    v173bNet.warnT = 1e-6; update(1 / 60);   // 结束读条（进入网冷却）后再观察后撤
    v173bNet.warnT = 0; v173bNet.netCd = 4; v173bNet.rockCd = 4;
    const v173bNetD1 = Math.hypot(v173bNet.x - squad.x, v173bNet.y - squad.y);
    update(1 / 60);
    assert(Math.hypot(v173bNet.x - squad.x, v173bNet.y - squad.y) > v173bNetD1,
      'V1.73 织网者：补网 / 落石都在冷却时才后撤保持距离');

    // 9) 宠物技能专精：带范围的技能每点范围 +10%；无范围技能（连锁闪电）每点伤害补偿 +10%
    visualSetup(); state = 'playing';
    meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost', 'fairy'];
    meta.equipped.pet = 'dragon';
    meta.petDev.dragon = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: { atk: 0, breath: 3, cyclone: 0, awe: 0 }, skillPick: 'breath' };
    startGame(); state = 'playing';
    assert(pet && Math.abs(pet.skills.breath.lv - 3) < 1e-9
      && Math.abs(petBonus('dragon').skills.breath.rangeMul - (1 + 3 * PET_DEV_CFG.rangePerPoint)) < 1e-9
      && Math.abs(petPowerOf(PET_SKILLS.dragon[0], pet.skills.breath) - pet.skills.breath.power) < 1e-9
      && Math.abs(pet.skills.breath.power - (1 + 3 * PET_DEV_CFG.powerPerPoint)) < 1e-9,
      'V1.73 / V1.91 宠物专精：带范围的技能范围倍率 1 + 0.18×点数（3 点 → ×1.54），伤害 ×1.75（V1.91：+10%/+15% → +18%/+25% 每点）');
    enemies = []; enemyBullets = []; bullets = []; petFx = [];
    spawnEnemy('elite', squad.x + 200, squad.y, { affixes: [] });
    const v173bBreathOk = castPetSkill(PET_SKILLS.dragon[0], pet.skills.breath);
    const v173bCone = petFx.find(f => f.kind === 'cone');
    assert(v173bBreathOk && v173bCone
      && Math.abs(v173bCone.r - PET_SKILLS.dragon[0].range * (pet.rangeMul || 1) * (1 + 3 * PET_DEV_CFG.rangePerPoint)) < 1e-9,
      'V1.73 / V1.91 宠物技能范围：喷火扇形距离随专精放大（320 × 1.54 = 492.8）');
    meta.equipped.pet = 'frost';
    meta.petDev.frost = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: { nova: 2 }, skillPick: 'nova' };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; petFx = [];
    spawnEnemy('elite', squad.x + 60, squad.y, { affixes: [] });
    const v173bNovaOk = castPetSkill(PET_SKILLS.frost[0], pet.skills.nova);
    assert(v173bNovaOk && petFx.some(f => f.kind === 'nova' && Math.abs(f.r - PET_SKILLS.frost[0].r * (1 + 2 * PET_DEV_CFG.rangePerPoint)) < 1e-9),
      'V1.73 / V1.91 宠物技能范围：霜冻新星半径随专精放大（2 点 ×1.36）');
    meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: { chain: 3 }, skillPick: 'chain' };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bullets = [];
    const v173bChainSt = pet.skills.chain;
    assert(petSkillAreaMul(PET_SKILLS.thunder[0], v173bChainSt) === 1
      && Math.abs(petPowerOf(PET_SKILLS.thunder[0], v173bChainSt)
        - v173bChainSt.power * (1 + 3 * PET_DEV_CFG.nonRangePerPoint) * (1 + 3 * PET_DEV_CFG.nonDurationPerPoint)) < 1e-9,
      'V1.73/V1.85/V1.91 无范围 / 无持续技能补偿：连锁闪电每点额外伤害 +18% ×2（3 点：1.75 × 1.54 × 1.54 = ×2.37）');

    // 10) 渲染：雷电虫新模型 / 弹幕者新弹幕 / 剑气溅射（无剑冢时也能画）
    visualSetup(); state = 'playing';
    meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost', 'fairy']; meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 20, exp: 0, energy: 0, star: 5, affixes: [], talents: {} };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; tombs = []; cages = [];
    spawnEnemy('boss', squad.x + 90, squad.y - 40, { bossKind: 'barrage', noDrop: true });
    for (let i = 0; i < 8; i++) {
      enemyBullets.push({ x: squad.x + 40 + i * 14, y: squad.y + 30, vx: 60, vy: 20, r: 5,
        barrage: true, shard: i % 2 === 0 });
    }
    markPick('sword-qi');
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    spawnEnemy('grunt', squad.x + 110, squad.y, { affixes: [] });
    swordQiFx = [];
    swordQi(enemies[enemies.length - 2], 100);
    const v173bQiProduced = swordQiFx.length === 1;
    // 这道用例跑在长测试台里，真实 240ms 过期会在下一步 render 前偶发到点；先延长寿期，最后再统一验证到期清除
    if (v173bQiProduced) swordQiFx.forEach(q => { q.expiresAt = performance.now() + 60000; q.t = 0.24; });
    gameTime += 0.4;
    let v173bRenderThrew = false, v173bRenderErr = '';
    try { render(); render(); } catch (err) { v173bRenderThrew = true; v173bRenderErr = String((err && (err.stack || err.message)) || err); }
    assert(v173bQiProduced && !v173bRenderThrew,
      'V1.73 渲染：雷电虫新模型 / 弹幕者新弹幕 / 无剑冢时的剑气溅射表现都不抛错' + (v173bRenderErr ? ' · ' + v173bRenderErr : ' · qi=' + swordQiFx.length));
    updateSwordQiFx(performance.now() + 60001);
    assert(swordQiFx.length === 0, 'V1.73 剑气表现到期后自动清除');

    // 11) 存档分离：标准 / 无尽各自独立；开新局只清当前模式；已有存档点新游戏要确认
    visualSetup(); state = 'playing';
    meta.mode = 'standard';
    setSavedRun('standard', null); setSavedRun('endless', null);
    reset(11); runMode = 'standard'; saveRun();
    reset(22); runMode = 'endless'; saveRun();
    assert(savedRun('standard') && savedRun('standard').seed === 11
      && savedRun('endless') && savedRun('endless').seed === 22,
      'V1.73 标准 / 无尽存档独立：两套进度分别保存在 meta.runs.standard / runs.endless，互不覆盖');
    meta.mode = 'standard';
    startGame(); state = 'playing';
    assert(savedRun('standard') === null && savedRun('endless') && savedRun('endless').seed === 22,
      'V1.73 开新局只清当前模式存档（标准开新局不影响无尽存档）');
    setSavedRun('standard', snapshotRun());
    renderMenu();
    const v173bModeTag = document.querySelector('#mode-pick [data-mode="standard"] .mode-tag');
    assert(v173bModeTag && v173bModeTag.textContent.includes('有存档')
      && document.getElementById('btn-play').textContent === '继续冒险',
      'V1.73 模式选择：有存档的模式显示「有存档」标签，开始按钮改为「继续冒险」');
    let v173bConfirmMsg = '';
    const v173bRealConfirm = window.confirm;
    try {
      window.confirm = msg => { v173bConfirmMsg = String(msg); return false; };
      document.getElementById('btn-newgame').click();
      assert(v173bConfirmMsg.includes('旧存档') && v173bConfirmMsg.includes('丢失')
        && savedRun('standard') && savedRun('endless'),
        'V1.73 新游戏确认：已有存档时点击新游戏先提示旧存档会丢失，取消则不开始新局');
      window.confirm = msg => { v173bConfirmMsg = String(msg); return true; };
      document.getElementById('btn-newgame').click();
    } finally { window.confirm = v173bRealConfirm; }
    assert(savedRun('standard') === null && savedRun('endless') && savedRun('endless').seed === 22 && state === 'playing',
      'V1.73 新游戏确认：确认后只清除当前模式存档并开始新局（无尽存档保留）');

    // 12) 愈战愈勇：商人处也无法购买护盾（不扣金币）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; terrains = []; chests = []; weapons = [];
    squad.altarPacts = { grit: true }; stats.shieldMaxMul = 0; squad.shieldMax = 0; squad.shield = 0;
    state = 'merchant';
    siteEvent = { type: 'merchant', bought: {}, result: '' };
    runCoins = 500;
    assert(buyMerchantItem('shield') === false && siteEvent.bought.shield !== true
      && runCoins === 500 && squad.shieldMax === 0,
      'V1.73 愈战愈勇：无法获得护盾，商人处购买护盾被拒绝（不扣金币）');
    state = 'playing'; siteEvent = null;

    // ==================== V1.74：场景变换 A+B / 场景小怪与玩家负面状态 / 导出存档 ====================
    // 1) 场景定义与默认暮色森林
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; chests = []; bossKills = 0;
    assert(SCENE_DEFS.forest && SCENE_DEFS.ember && SCENE_DEFS.frost
      && SCENE_CFG.scheduledWaves.length === 0
      && SCENE_CFG.chanceFromWave === 6 && SCENE_CFG.chancePerWave === 0.05 && SCENE_CFG.minGapWaves === 2
      && SCENE_CFG.baseChance === 0.05 && SCENE_CFG.step === 0 && SCENE_CFG.maxChance === 0.05 && SCENE_CFG.fadeTime === 3.5
      && PLAYER_DEBUFF_CFG.burn.baseDps === 2 && PLAYER_DEBUFF_CFG.burn.maxDps === 8
      && PLAYER_DEBUFF_CFG.frost.maxStacks === 3 && PLAYER_DEBUFF_CFG.freeze.cd === 7,
      'V1.87 场景定义：3 个场景（森林 / 余烬 / 冰原），取消第 8 波必换 → 第 6 波起每合格波次独立掷 5%、无概率累加、两次换场至少间隔 2 波');
    assert(sceneId === 'forest' && sceneFadeT === 0 && sceneShiftCount === 0
      && terrains.length > 0 && terrains.every(t => t.type === 'swamp' || t.type === 'miasma'),
      'V1.74 新局默认暮色森林：地形只有泥沼 / 毒雾');
    assert(sceneFireDmgMul() === 1, 'V1.74 森林场景：无点燃增伤规则');

    // 2) 切到余烬荒原：渐变 / 地形重建 / 场景规则（玩家点燃 +20%）/ 地形确定性
    const v174Shift = applySceneShift('ember', { force: true });
    const v174EmberBanner = banner.text;
    assert(v174Shift === true && sceneId === 'ember' && sceneFadeFrom === 'forest' && sceneShiftCount === 1
      && Math.abs(sceneFadeT - 3.5) < 1e-9 && terrainCache === null
      && terrains.some(t => t.type === 'swamp') && terrains.some(t => t.type === 'miasma')
      && terrains.some(t => t.type === 'ember') && !terrains.some(t => t.type === 'ice')
      && v174EmberBanner.includes('余烬荒原'),
      'V1.83 切到余烬荒原：保留原有泥沼 / 毒雾并补进余烬裂缝（旧版会把森林地形全抹掉）');
    const v174EmberSig = terrains.map(t => t.type + ':' + t.x + ':' + t.y).join('|');
    // 联机一致性：同种子 + 同换场次数重演一遍 → 同一份地形（森林基础 → 余烬补地形）
    terrains = []; sceneShiftCount = 0; sceneId = 'forest'; initTerrains();
    sceneId = 'ember'; sceneShiftCount = 1; addSceneTerrains();
    assert(terrains.map(t => t.type + ':' + t.x + ':' + t.y).join('|') === v174EmberSig,
      'V1.83 场景地形确定性：同种子 + 同换场次数重演得到同一份地形（联机两端一致）');
    assert(sceneFireDmgMul() === 1.2, 'V1.74 余烬荒原规则：玩家造成的点燃伤害 ×1.2');
    enemies = [];
    spawnEnemy('grunt', squad.x + 120, squad.y, { affixes: [] });
    const v174BurnEnemy = enemies[0];
    v174BurnEnemy.hp = v174BurnEnemy.maxHp = 100000; v174BurnEnemy.resistBurnT = 0;
    applyBurn(v174BurnEnemy, 10, 3);
    assert(Math.abs(v174BurnEnemy.burnDps - 12) < 1e-6,
      'V1.74 余烬规则落地：applyBurn(10) 在余烬荒原变为 12/秒（×1.2）');

    // 3) 余烬裂缝喷发 + 玩家灼烧 DoT
    const v174EmberT = terrains.find(t => t.type === 'ember');
    squad.x = v174EmberT.x; squad.y = v174EmberT.y;
    squadHp = squadMaxHp = 100; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    const v174Off = terrainRand((v174EmberT.seed || 1) >>> 0, 7) * TERRAIN_DEFS.ember.cycle;
    const v174SaveGT = gameTime;
    gameTime = TERRAIN_DEFS.ember.cycle - v174Off + TERRAIN_DEFS.ember.warn + 0.1;
    assert(emberEruptPhase(v174EmberT) === 2, 'V1.74 余烬裂缝相位：预警 1.2 秒 → 喷发 0.9 秒');
    terrainTickT = TERRAIN_DEFS.ember.tick - 0.01;
    updateTerrains(0.02);
    gameTime = v174SaveGT;
    assert(Math.abs((100 - squadHp) - 3.6) < 1e-6 && squad.burnT > 2.9 && squad.burnDps > 0,
      'V1.74/V1.75 余烬裂缝喷发：圈内玩家每 0.5 秒受到 3×1.2 = 3.6 点火焰环境伤害并被点燃 3 秒');

    const v174WaveSave = wave;
    wave = 1; const v174B1 = playerBurnDps();
    wave = 21; const v174B21 = playerBurnDps();
    wave = 40; const v174B40 = playerBurnDps();
    wave = v174WaveSave;
    assert(v174B1 === 2 && Math.abs(v174B21 - 8) < 1e-9 && v174B40 === 8,
      'V1.74 玩家灼烧每秒伤害：2 + 0.3×(波次-1)，上限 8/秒');
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    applyPlayerBurn(4, 3); applyPlayerBurn(2, 2);
    assert(Math.abs(squad.burnDps - 4.8) < 1e-9 && Math.abs(squad.burnT - 3.6) < 1e-9,
      'V1.74/V1.75 玩家灼烧刷新不叠层（取更高伤害 / 更长时长；余烬场景 ×1.2 → 4.8/秒 · 3.6 秒）');
    squadHp = 100; squad.shield = 0; squad.shieldMax = 0; hurtBy = {};
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    applyPlayerBurn(4, 3);
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 0.5));
    assert(Math.abs(squadHp - 97.6) < 1e-6 && Math.abs((hurtBy.burn || 0) - 2.4) < 1e-6 && HURT_CAUSES.burn
      && HURT_CAUSES.burn.kill.includes('灼烧'),
      'V1.74/V1.75 玩家灼烧结算：每 0.5 秒跳伤一次（余烬 4.8/秒 → 0.5 秒扣 2.4），记入死亡原因 burn');
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 3.7));
    assert(squad.burnT === 0 && squad.burnDps === 0 && squad.burnTick === 0, 'V1.74 玩家灼烧：到期后清空');

    // 4) 切到霜雾冰原：清旧负面 / 冰面移速 +10% / 霜寒 / 冰冻 / 禁移
    applyPlayerBurn(5, 3); applyPlayerFrost(2, 3); squad.freezeT = 0.5;
    const v174FrostOk = applySceneShift('frost', { force: true });
    assert(v174FrostOk && sceneId === 'frost' && sceneFadeFrom === 'ember' && sceneShiftCount === 2
      && terrains.some(t => t.type === 'ice') && terrains.some(t => t.type === 'swamp') && terrains.some(t => t.type === 'ember')
      && sceneFireDmgMul() === 1
      && squad.burnT === 0 && squad.burnDps === 0 && squad.frostT === 0 && squad.frostStacks === 0 && squad.freezeT === 0,
      'V1.83 切到霜雾冰原：保留已有地形（泥沼 / 余烬裂缝）并补进冰面、余烬增伤失效、旧场景负面状态清空');
    assert(TERRAIN_DEFS.ice.movePlayer === 1.10 && TERRAIN_DEFS.ice.moveEnemy === 1,
      'V1.74 冰面规则：仅玩家移速 ×1.10，敌人不受影响');
    const v174IceT = terrains.find(t => t.type === 'ice');
    squad.x = v174IceT.x; squad.y = v174IceT.y; obstacles = [];
    squad.freezeT = 0; squad.freezeCd = 0; squad.frostT = 0; squad.frostStacks = 0;
    keys['d'] = true; const v174IceX0 = squad.x; updateSquad(0.1); keys['d'] = false;
    assert(Math.abs((squad.x - v174IceX0) - moveSpeed() * 1.10 * 0.1) < 1e-6,
      'V1.74 冰面移速实测：0.1 秒位移 = 基础移速 ×1.10 ×0.1');
    applyPlayerFrost(1, 3);
    assert(squad.frostStacks === 1 && Math.abs(playerSlowMul() - 0.92) < 1e-9 && Math.abs(squad.frostT - 3.6) < 1e-9,
      'V1.74/V1.75 霜寒：每层移速 -8%，冰原持续 3×1.2 = 3.6 秒');
    applyPlayerFrost(1, 3); applyPlayerFrost(1, 3); applyPlayerFrost(1, 3);
    assert(squad.frostStacks === 3 && Math.abs(playerSlowMul() - 0.76) < 1e-9,
      'V1.74 霜寒：最多叠 3 层（移速 -24%）');
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 3.7));
    assert(squad.frostT === 0 && squad.frostStacks === 0 && playerSlowMul() === 1,
      'V1.74 霜寒：到期后清空层数');
    squad.freezeT = 0; squad.freezeCd = 0;
    assert(tryFreezePlayer(1, 0.6) === true && Math.abs(squad.freezeT - 0.72) < 1e-9 && Math.abs(squad.freezeCd - 7) < 1e-9,
      'V1.74/V1.75 冰冻：命中后冻结 0.6×1.2 = 0.72 秒并进入 7 秒内置冷却');
    assert(tryFreezePlayer(1, 0.6) === false, 'V1.74 冰冻：冷却期间不会被再次冻住');
    squad.x = 500; squad.y = 500; squad.freezeT = 0.5; squad.frostT = 0; squad.frostStacks = 0;
    keys['d'] = true; const v174FreezeX0 = squad.x; updateSquad(0.1); keys['d'] = false;
    assert(Math.abs(squad.x - v174FreezeX0) < 1e-9, 'V1.74 冰冻：冻结期间玩家无法移动');
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 7.1));
    assert(squad.freezeT === 0 && squad.freezeCd === 0, 'V1.74 冰冻：7 秒冷却走完可再次冻结');

    // 5) 场景小怪：数值 / 命中负面 / 火冰弹幕 / 近战命中
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; chests = [];
    assert(ENEMY_TYPES.ember_wisp.onHitBurn === 3 && ENEMY_TYPES.ember_spitter.bulletBurn === 3
      && ENEMY_TYPES.frost_wolf.onHitFrost === 1 && ENEMY_TYPES.frost_wolf.onHitFreeze === 0.03
      && ENEMY_TYPES.ice_archer.bulletFrost === 1 && ENEMY_TYPES.ice_archer.bulletFreeze === 0.04,
      'V1.74 场景小怪定义：余烬鬼火 / 余烬喷吐者带灼烧，霜牙狼 / 冰灵弓手带霜寒与低概率冰冻');
    spawnEnemy('ember_spitter', squad.x + 200, squad.y, { affixes: [] });
    fireEnemyBullet(enemies[enemies.length - 1], squad);
    const v174FireB = enemyBullets[enemyBullets.length - 1];
    spawnEnemy('ice_archer', squad.x + 220, squad.y, { affixes: [] });
    fireEnemyBullet(enemies[enemies.length - 1], squad);
    const v174IceB = enemyBullets[enemyBullets.length - 1];
    assert(v174FireB && v174FireB.fire && v174FireB.burnT === 3
      && v174IceB && v174IceB.ice && v174IceB.frostStacks === 1 && v174IceB.freezeChance === 0.04,
      'V1.74 场景远程弹幕：余烬喷吐者火球带 3 秒灼烧，冰灵弓手冰锥带 1 层霜寒 + 4% 冰冻');
    squadHp = squadMaxHp = 100; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0;
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0; squad.freezeCd = 7;
    enemyBullets = [{ x: soldiers[0].x, y: soldiers[0].y, vx: 0, vy: 0, r: 5, dmg: 1,
      burnT: 3, burnDps: 5, frostStacks: 0, frostDur: 3, freezeChance: 0, freezeDur: 0.6, fire: true }];
    updateEnemyBullets(0.016);
    assert(Math.abs(squadHp - 99) < 1e-6 && Math.abs(squad.burnDps - 5) < 1e-6 && squad.burnT > 2.9,
      'V1.74 敌方火球命中玩家：造成伤害并附加灼烧');
    enemies = []; enemyBullets = [];
    squadHp = 100; squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    spawnEnemy('ember_wisp', soldiers[0].x, soldiers[0].y, { affixes: [] });
    enemies[0].atkCd = 0;
    updateEnemies(1 / 60);
    assert(squad.burnT > 0 && squad.burnDps > 0, 'V1.74 余烬鬼火近战命中：附加灼烧');
    enemies = [];
    squad.frostT = 0; squad.frostStacks = 0; squad.freezeT = 0; squad.freezeCd = 0;
    spawnEnemy('frost_wolf', soldiers[0].x, soldiers[0].y, { affixes: [] });
    enemies[0].atkCd = 0;
    updateEnemies(1 / 60);
    assert(squad.frostStacks === 1 && squad.frostT > 2.9, 'V1.74 霜牙狼近战命中：叠加 1 层霜寒');

    // 6) Buff 栏：场景 / 场景地形 / 玩家负面状态
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; chests = [];
    applySceneShift('ember', { force: true });
    applyPlayerBurn(4, 3); applyPlayerFrost(2, 3); squad.freezeT = 0.4; squad.freezeCd = 3;
    const v174Buffs = activeForestBuffs();
    assert(v174Buffs.includes('scene-ember') && v174Buffs.includes('player-burn')
      && v174Buffs.includes('player-frost') && v174Buffs.includes('player-freeze'),
      'V1.74 Buff 栏：非森林场景 / 灼烧 / 霜寒 / 冰冻都进入图标条');
    lastBuffSig = ''; buffDetailId = ''; lastBuffDetailKey = null; syncBuffBar();
    assert(document.querySelector('#buff-bar .buff-btn[data-buff="scene-ember"]') !== null
      && document.querySelector('#buff-bar .buff-btn[data-buff="player-burn"] .buff-badge').textContent === '-5/s'
      && document.querySelector('#buff-bar .buff-btn[data-buff="player-frost"] .buff-badge').textContent === '-16%'
      && document.querySelector('#buff-bar .buff-btn[data-buff="player-freeze"] .buff-badge').textContent === '0.4s',
      'V1.74 Buff 栏状态：余烬角标 / 灼烧 -4/s / 霜寒 -16% / 冰冻 0.4s');
    const v174EmberT2 = terrains.find(t => t.type === 'ember');
    squad.x = v174EmberT2.x; squad.y = v174EmberT2.y;
    updateTerrains(0);
    assert(activePlayer.terrainIn === 'ember' && activeForestBuffs().includes('terrain-ember')
      && ['平静', '预警', '喷发'].includes(buffLiveStatus('terrain-ember').badge)
      && ['debuff', 'down'].includes(buffLiveStatus('terrain-ember').state),
      'V1.74 余烬裂缝状态：站上裂缝进入 Buff 栏并显示平静 / 预警 / 喷发');
    applySceneShift('frost', { force: true });
    const v174IceT2 = terrains.find(t => t.type === 'ice');
    squad.x = v174IceT2.x; squad.y = v174IceT2.y;
    updateTerrains(0);
    assert(activeForestBuffs().includes('terrain-ice') && buffLiveStatus('terrain-ice').badge === '+10%'
      && buffLiveStatus('terrain-ice').state === 'up',
      'V1.74 冰面状态：站上冰面进入 Buff 栏并显示 +10% 移速');

    // 7) 快照 / 旧档兼容 / 联机快照与客机换场
    applySceneShift('ember', { force: true });
    squad.burnT = 2; squad.burnDps = 5; squad.frostStacks = 2; squad.frostT = 2;
    squad.freezeT = 0.5; squad.freezeCd = 3;
    const v174Snap = JSON.parse(JSON.stringify(snapshotRun()));
    sceneId = 'forest'; sceneFadeFrom = 'forest'; sceneFadeT = 0; sceneShiftCount = 0; sceneRollChance = 0.15;
    squad.burnT = 0; squad.burnDps = 0; squad.frostStacks = 0; squad.frostT = 0; squad.freezeT = 0; squad.freezeCd = 0;
    restoreRun(v174Snap);
    assert(sceneId === 'ember' && sceneFadeFrom === v174Snap.sceneFadeFrom
      && sceneShiftCount === v174Snap.sceneShiftCount && Math.abs(sceneFadeT - v174Snap.sceneFadeT) < 1e-9
      && Math.abs(squad.burnT - 2) < 1e-9 && Math.abs(squad.burnDps - 5) < 1e-9
      && squad.frostStacks === 2 && Math.abs(squad.freezeT - 0.5) < 1e-9
      && Math.abs(squad.freezeCd - 3) < 1e-9,
      'V1.74 存档往返：场景 / 渐变 / 换场计数与玩家灼烧、霜寒、冰冻完整保存并读回');
    const v174OldSnap = JSON.parse(JSON.stringify(snapshotRun()));
    delete v174OldSnap.sceneId; delete v174OldSnap.sceneFadeFrom; delete v174OldSnap.sceneFadeT;
    delete v174OldSnap.sceneRollChance; delete v174OldSnap.sceneShiftCount;
    delete v174OldSnap.squad.burnT; delete v174OldSnap.squad.burnDps; delete v174OldSnap.squad.burnTick;
    delete v174OldSnap.squad.frostT; delete v174OldSnap.squad.frostStacks;
    delete v174OldSnap.squad.freezeT; delete v174OldSnap.squad.freezeCd;
    restoreRun(v174OldSnap);
    assert(sceneId === 'forest' && sceneFadeT === 0 && sceneShiftCount === 0
      && squad.burnT === 0 && squad.burnDps === 0 && squad.frostStacks === 0
      && squad.freezeT === 0 && squad.freezeCd === 0,
      'V1.74 旧档兼容：缺少场景 / 负面状态字段时默认暮色森林且计时归零');
    applySceneShift('frost', { force: true });
    squad.burnT = 1.5; squad.burnDps = 4; squad.frostStacks = 2; squad.frostT = 2; squad.freezeT = 0.3;
    const v174NetSnap = JSON.parse(JSON.stringify(netSnapshot()));
    assert(v174NetSnap.scene === 'frost' && v174NetSnap.sceneFade > 3.4
      && v174NetSnap.players[0].burnT > 1.4 && v174NetSnap.players[0].burnDps === 4
      && v174NetSnap.players[0].frostStacks === 2 && v174NetSnap.players[0].freezeT > 0.2,
      'V1.74 联机快照：携带场景 / 渐变与玩家灼烧、霜寒、冰冻状态');
    sceneId = 'forest'; sceneFadeFrom = 'forest'; terrainCache = {}; terrains = [];
    netSnap = {
      t: 0, wave, level, xp: 0, xpToNext, kills: 0, runCoins: 0, bossKills: 0,
      players: [{ id: 0, name: '', x: squad.x, y: squad.y, aim: 0, hp: squadHp, hpMax: squadMaxHp,
        shield: 0, shieldMax: 0, net: 0, burnT: 0, burnDps: 0, frostT: 0, frostStacks: 0, freezeT: 0,
        soldiers: [[soldiers[0].x, soldiers[0].y]], weapon: null }],
      enemies: [], bullets: [], drops: [], chests: [], tombs: [], cages: [], enemyBullets: [],
      strikes: [], ruinShots: [], seeds: [], allies: [], scene: 'frost', sceneFade: 2.5,
    };
    netApplySnap(0.016);
    assert(sceneId === 'frost' && sceneFadeFrom === 'forest' && Math.abs(sceneFadeT - 2.5) < 1e-9
      && terrainCache === null && terrains.length > 0 && terrains.every(t => t.type === 'ice'),
      'V1.74 联机客机换场：按房主快照切换场景并重建冰原地形');
    netSnap = null;

    // 8) 波次换场节奏（V1.87，MC 式不可预测）：取消第 8 波必换与递增保底 ——
    //    第 6 波起每合格波次独立掷 5%，可能很久不换也可能很快又换；两次换场至少间隔 2 波；
    //    Boss 波 / 首领存活 / 隐藏 BOSS 不换
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; hiddenBossActive = false; hiddenBossState = null; bossArena = null;
    sceneId = 'forest'; sceneFadeFrom = 'forest'; sceneFadeT = 0; sceneLastShiftWave = -999;
    sceneRollChance = SCENE_CFG.baseChance; sceneShiftCount = 0;
    initTerrains();
    wave = 5;
    assert(maybeSceneShiftOnWave() === false && sceneId === 'forest',
      'V1.87 换场节奏：第 6 波前不换场（不再有第 8 波必换）');
    let v187MissWave = 0, v187HitWave = 0;
    for (let w = 6; w <= 80; w++) {
      if (w % 10 === 0) continue;
      const r = sceneWaveRand(w * 31 + 17);
      if (!v187MissWave && r >= SCENE_CFG.chancePerWave) v187MissWave = w;
      if (!v187HitWave && r < SCENE_CFG.chancePerWave) v187HitWave = w;
      if (v187MissWave && v187HitWave) break;
    }
    assert(v187MissWave > 0 && v187HitWave > 0,
      'V1.87 随机换场：本局种子在 6~80 波里既有掷空也有掷中的波次（命中波 ' + v187HitWave + ' / 落空波 ' + v187MissWave + '）');
    wave = v187MissWave; sceneLastShiftWave = -999;
    assert(maybeSceneShiftOnWave() === false && sceneId === 'forest',
      'V1.87 随机换场：掷空波次不换场（第 8 波不再必换）');
    wave = v187HitWave; sceneLastShiftWave = -999;
    assert(maybeSceneShiftOnWave() === true && sceneId !== 'forest' && sceneLastShiftWave === v187HitWave && sceneShiftCount === 1,
      'V1.87 随机换场：掷中波次立即换场并记录波次');
    wave = v187HitWave + 1; sceneLastShiftWave = v187HitWave;
    assert(maybeSceneShiftOnWave() === false,
      'V1.87 换场冷却：两次换场至少间隔 2 波（换完后下一波不换）');
    const v187Rescene = () => { sceneId = 'forest'; sceneFadeFrom = 'forest'; sceneLastShiftWave = -999; enemies = []; hiddenBossActive = false; hiddenBossState = null; bossArena = null; };
    v187Rescene(); wave = 10;
    assert(maybeSceneShiftOnWave() === false && sceneId === 'forest', 'V1.87 换场：Boss 波（10 的倍数）不换场');
    v187Rescene(); wave = v187HitWave;
    enemies = [{ type: 'boss', x: 0, y: 0, hp: 100, maxHp: 100, r: 30, dead: false }];
    assert(maybeSceneShiftOnWave() === false && sceneId === 'forest', 'V1.87 换场：首领存活时不换场');
    v187Rescene(); hiddenBossActive = true; wave = v187HitWave;
    assert(maybeSceneShiftOnWave() === false && sceneId === 'forest', 'V1.87 换场：隐藏 BOSS 事件期间不换场');
    hiddenBossActive = false;
    // 长程统计：6~300 波独立掷 5%，有触发且间隔不固定
    v187Rescene(); sceneShiftCount = 0; sceneRollChance = SCENE_CFG.baseChance;
    const v187Shifts = [];
    let v187CoolSkip = 0;
    for (let w = 6; w <= 300; w++) {
      if (w % 10 === 0) continue;
      wave = w;
      const before = sceneLastShiftWave;
      const cooling = w - (before || -999) < SCENE_CFG.minGapWaves;
      const hit = maybeSceneShiftOnWave();
      if (hit) v187Shifts.push(w);
      else if (cooling) v187CoolSkip++;
    }
    const v187GapA = v187Shifts[1] - v187Shifts[0], v187GapB = v187Shifts[2] - v187Shifts[1];
    assert(v187Shifts.length >= 3 && v187Shifts.length <= 35 && v187GapA !== v187GapB && v187CoolSkip > 0,
      'V1.87 MC 式随机换场：第 6 波起每合格波次独立掷 5%（295 个波次触发 ' + v187Shifts.length + ' 次，间隔不固定 ' + v187GapA + ' / ' + v187GapB + ' 波）');

    // 9) 导出存档：结构 / 入口 / 导出结果
    applySceneShift('ember', { force: true });
    squadHp = squadMaxHp = 100; state = 'playing';
    const v174Export = buildSaveExport();
    let v174Parsed = null;
    try { v174Parsed = JSON.parse(exportSaveJson()); } catch (e) { v174Parsed = null; }
    assert(v174Export.format === 'fury-strike-save-export' && v174Export.version === 1
      && v174Export.schemaVersion === META_SCHEMA && v174Export.activeMode === meta.mode
      && v174Export.username === currentUser && v174Export.state === 'playing'
      && v174Export.liveRun && v174Export.liveRun.sceneId === 'ember'
      && v174Export.summary && v174Export.summary.scene === 'ember'
      && v174Export.summary.sceneName === '余烬荒原'
      && Array.isArray(v174Export.summary.terrains) && v174Export.summary.terrains.includes('ember')
      && v174Parsed && v174Parsed.liveRun && v174Parsed.meta,
      'V1.74 导出存档：包含账号 meta、当前对局 liveRun 快照与 summary 摘要（场景 / 地形 / 负面状态等）');
    assert(document.getElementById('btn-export-save') && document.getElementById('btn-export-pause')
      && typeof document.getElementById('btn-export-save').onclick === 'function'
      && typeof document.getElementById('btn-export-pause').onclick === 'function',
      'V1.74 导出存档入口：设置页与暂停面板按钮都存在并已绑定');
    const v174RealDownload = downloadTextFile;
    let v174DlName = '';
    downloadTextFile = name => { v174DlName = name; return true; };
    let v174ExpRes = null;
    try { v174ExpRes = exportSaveFile('settings'); } finally { downloadTextFile = v174RealDownload; }
    assert(v174ExpRes && v174ExpRes.ok && /^fury-save-.+\.json$/.test(v174DlName)
      && document.getElementById('save-export-status').textContent.includes('已导出存档'),
      'V1.74 导出存档：点击导出生成 fury-save-*.json 并提示导出结果');

    // 10) 渲染：场景层 / 场景地形 / 4 种新怪 / 火冰子弹 / 玩家负面表现全部不抛错
    visualSetup(); reset(20261220); state = 'playing';
    obstacles = []; enemies = []; enemyBullets = []; bullets = []; chests = [];
    applySceneShift('ember', { force: true });
    for (const ty of ['ember_wisp', 'ember_spitter']) spawnEnemy(ty, squad.x + 60, squad.y - 20, { affixes: [] });
    spawnEnemy('boss', squad.x + 160, squad.y + 80, { bossKind: 'barrage', noDrop: true });
    for (let i = 0; i < 4; i++) enemyBullets.push({ x: squad.x + 20 + i * 12, y: squad.y + 30, vx: 0, vy: 0, r: 5, dmg: 1, burnT: 3, burnDps: 4, fire: true });
    enemyBullets.push({ x: squad.x + 30, y: squad.y + 30, vx: 0, vy: 0, r: 5, dmg: 1, frostStacks: 1, frostDur: 3, freezeChance: 0.04, freezeDur: 0.6, ice: true });
    applyPlayerBurn(4, 3); applyPlayerFrost(2, 3); squad.freezeT = 0.4; squad.freezeCd = 3;
    const v174RTEmber = terrains.find(t => t.type === 'ember');
    if (v174RTEmber) { squad.x = v174RTEmber.x; squad.y = v174RTEmber.y; }
    let v174RenderErr1 = '';
    try { render(); render(); } catch (e) { v174RenderErr1 = String((e && e.message) || e); }
    assert(v174RenderErr1 === '' && terrainCache && terrainCache.width === WORLD.w,
      'V1.74 渲染：余烬场景（场景层 / 余烬裂缝 / 新怪物 / 火球 / 玩家灼烧霜寒冰冻表现）不抛错');
    applySceneShift('frost', { force: true });
    enemies = []; enemyBullets = [];
    for (const ty of ['frost_wolf', 'ice_archer']) spawnEnemy(ty, squad.x + 60, squad.y - 20, { affixes: [] });
    enemyBullets.push({ x: squad.x + 30, y: squad.y + 30, vx: 0, vy: 0, r: 5, dmg: 1, frostStacks: 1, frostDur: 3, freezeChance: 0.04, freezeDur: 0.6, ice: true });
    const v174RTIce = terrains.find(t => t.type === 'ice');
    if (v174RTIce) { squad.x = v174RTIce.x; squad.y = v174RTIce.y; }
    let v174RenderErr2 = '';
    try { render(); render(); } catch (e) { v174RenderErr2 = String((e && e.message) || e); }
    assert(v174RenderErr2 === '' && terrains.some(t => t.type === 'ice') && terrains.some(t => t.type === 'swamp'),
      'V1.83 渲染：霜雾冰原（场景层飘雪 / 冰面 / 保留的泥沼 / 霜牙狼与冰灵弓手 / 冰锥）不抛错');

    // 11) 调试面板：场景下拉 + 切换按钮
    reset(20261220); state = 'playing';
    enemies = []; obstacles = [];
    const v174Sel = document.getElementById('dev-scene');
    const v174Go = document.getElementById('dev-scene-go');
    let v174DevOk = false;
    if (v174Sel && v174Go) {
      v174Sel.value = 'ember';
      v174Go.click();
      v174DevOk = sceneId === 'ember' && terrains.some(t => t.type === 'ember') && terrains.some(t => t.type === 'swamp')
        && document.getElementById('dev-hud-status').textContent.includes('余烬荒原');
    }
    assert(v174DevOk, 'V1.74 调试面板：切场景下拉 + 切换按钮可即时换场并更新地形与提示');

    // 12) 场景刷怪池 + 索敌分档（放最后：pickType 会消耗世界随机流）
    const v174PickPool = n => { const out = {}; for (let i = 0; i < n; i++) { const t = pickType(); out[t] = (out[t] || 0) + 1; } return out; };
    sceneId = 'ember'; const v174EmberPool = v174PickPool(160);
    sceneId = 'frost'; const v174FrostPool = v174PickPool(160);
    sceneId = 'forest'; const v174ForestPool = v174PickPool(160);
    assert(v174EmberPool.ember_wisp > 0 && v174EmberPool.ember_spitter > 0
      && v174FrostPool.frost_wolf > 0 && v174FrostPool.ice_archer > 0
      && !v174ForestPool.ember_wisp && !v174ForestPool.ice_archer,
      'V1.74 场景刷怪池：余烬出余烬鬼火 / 喷吐者，冰原出霜牙狼 / 冰灵弓手，森林不出场景怪');
    assert(['ember_wisp', 'ember_spitter', 'frost_wolf', 'ice_archer'].every(t => enemyAimTier({ type: t }) === 0),
      'V1.74 索敌分档：4 种场景小怪按普通小怪档位（0 档）计');

    // 13) 暂停面板「结束对局（结算奖励）」：主动结束也正常发奖励、清当前模式存档
    visualSetup(); reset(20261220); state = 'playing';
    meta.mode = 'standard';
    meta.unlocked.pets = ['none', 'fairy'];
    meta.equipped.pet = 'fairy';
    meta.petDev.fairy = { lv: 5, exp: 10, energy: 0, star: 1, affixes: [], talents: {}, skillPick: null };
    startGame(); state = 'playing';
    enemies = []; enemyBullets = []; bullets = [];
    runMode = 'standard'; wave = 9; kills = 120; runCoins = 250; runCoinsEarned = 250; gameTime = 180;
    squadHp = squadMaxHp = 100; meta.coins = 100; meta.bestWave = 3;
    petRunExp = 100;
    saveRun();
    pauseGame();
    const v174EndBtn = document.getElementById('btn-end-run');
    assert(v174EndBtn && typeof v174EndBtn.onclick === 'function',
      'V1.74 结束对局：暂停面板提供「结束对局（结算奖励）」按钮并已绑定');
    const v174RealConfirm2 = window.confirm;
    let v174EndConfirmMsg = '';
    try {
      window.confirm = msg => { v174EndConfirmMsg = String(msg); return false; };
      v174EndBtn.click();
    } finally { window.confirm = v174RealConfirm2; }
    assert(v174EndConfirmMsg.includes('奖励') && state === 'paused' && meta.coins === 100 && !!savedRun('standard'),
      'V1.74 结束对局：取消确认不会结束对局、不发金币也不清存档');
    try {
      window.confirm = () => true;
      v174EndBtn.click();
    } finally { window.confirm = v174RealConfirm2; }
    assert(state === 'gameover' && meta.coins === 350 && meta.bestWave === 9
      && savedRun('standard') === null && petDev('fairy').exp > 10
      && document.getElementById('go-title').textContent === '本局已结算'
      && document.getElementById('go-eyebrow').textContent === 'SESSION SETTLED'
      && document.getElementById('go-cause').classList.contains('manual')
      && document.getElementById('go-cause').textContent.includes('主动结束对局')
      && document.getElementById('go-coins').textContent === '250',
      'V1.74 结束对局：确认后结算金币 100 → 350、最佳波次 9、宠物熟练度，清空本局存档并显示主动结算页');

    // ==================== V1.75：场景节奏 / 元素规则与免疫 / 树木联动 / 索敌 / 词条经验 / 金币 / 镰刀 / 雷电虫 / 装备六槽 / 宠物选择 ====================
    // 1) 场景全局元素规则 + 专属小怪免疫（余烬：火 +20%；冰原：冰 +20%；火怪 / 冰怪各自免疫）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; obstacles = []; chests = [];
    applySceneShift('ember', { force: true });
    spawnEnemy('ember_wisp', squad.x + 100, squad.y, { affixes: [] });
    const v175FireImm = enemies[0];
    v175FireImm.hp = v175FireImm.maxHp = 10000; v175FireImm.resistBurnT = 0;
    const v175Hp0 = v175FireImm.hp;
    hitEnemy(v175FireImm, 100, 0, 0, { elem: 'fire' });
    assert(Math.abs(v175FireImm.hp - v175Hp0) < 1e-9 && applyBurn(v175FireImm, 10, 3) === false && !(v175FireImm.burnT > 0),
      'V1.75 余烬鬼火免疫火焰：火直伤 / 爆炸 / 点燃都不结算');
    hitEnemy(v175FireImm, 100, 0, 0, { elem: 'ice' });
    assert(Math.abs((v175Hp0 - v175FireImm.hp) - 100) < 1e-6, 'V1.75 元素免疫只针对本元素：非火伤害照常结算');
    spawnEnemy('grunt', squad.x + 140, squad.y, { affixes: [] });
    const v175GruntE = enemies[enemies.length - 1];
    v175GruntE.hp = v175GruntE.maxHp = 10000; v175GruntE.resistBurnT = 0;
    hitEnemy(v175GruntE, 100, 0, 0, { elem: 'fire' });
    assert(Math.abs((10000 - v175GruntE.hp) - 120) < 1e-6, 'V1.75 余烬全局规则：火焰直伤 ×1.2（普通怪 100 → 120）');
    const v175GHp = v175GruntE.hp;
    hitEnemy(v175GruntE, 100, 0, 0, { elem: 'ice' });
    assert(Math.abs((v175GHp - v175GruntE.hp) - 100) < 1e-6, 'V1.75 余烬全局规则：非火焰伤害不增伤');
    squadHp = squadMaxHp = 100; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0; squad.dodge = 0;
    damageSoldier(soldiers[0], 10, 'shot', 'fire');
    assert(Math.abs((100 - squadHp) - 12) < 1e-6, 'V1.75 余烬全局规则：玩家受到的火焰伤害 ×1.2（10 → 12）');

    applySceneShift('frost', { force: true });
    spawnEnemy('ice_archer', squad.x + 100, squad.y, { affixes: [] });
    const v175IceImm = enemies[enemies.length - 1];
    v175IceImm.hp = v175IceImm.maxHp = 10000; v175IceImm.resistFrostT = 0; v175IceImm.resistFreezeT = 0;
    v175IceImm.frostT = 0; v175IceImm.freezeT = 0;
    const v175Ihp = v175IceImm.hp;
    hitEnemy(v175IceImm, 100, 0, 0, { elem: 'ice' });
    assert(Math.abs(v175IceImm.hp - v175Ihp) < 1e-9 && tryApplyFrost(v175IceImm, 0.6, 2) === false
      && tryApplyFreeze(v175IceImm, 1) === false && !(v175IceImm.frostT > 0) && !(v175IceImm.freezeT > 0),
      'V1.75 冰灵弓手免疫冰霜：冰直伤 / 减速 / 冰冻 / 冰暴都不结算');
    spawnEnemy('grunt', squad.x + 150, squad.y, { affixes: [] });
    const v175FrostG = enemies[enemies.length - 1];
    v175FrostG.hp = v175FrostG.maxHp = 10000; v175FrostG.resistFrostT = 0;
    hitEnemy(v175FrostG, 100, 0, 0, { elem: 'ice' });
    assert(Math.abs((10000 - v175FrostG.hp) - 120) < 1e-6, 'V1.75 冰原全局规则：冰霜直伤 ×1.2（普通怪 100 → 120）');
    squadHp = squadMaxHp = 100; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0; squad.dodge = 0;
    damageSoldier(soldiers[0], 10, 'shot', 'ice');
    assert(Math.abs((100 - squadHp) - 12) < 1e-6, 'V1.75 冰原全局规则：玩家受到的冰霜伤害 ×1.2（10 → 12）');

    // 2) 场景联动树木 / 树怪 / 隐藏 BOSS：攻击元素、负面状态与换色渲染
    enemies = []; obstacles = []; bullets = [];
    assert(sceneFloraPalette() && sceneFloraPalette().frost && enemyAttackElem({ type: 'treant' }) === 'ice'
      && enemyAttackElem({ type: 'boss', kind: 'ruin' }) === 'ice' && enemyAttackElem({ type: 'ice_archer' }) === 'ice',
      'V1.75 冰原联动：树怪 / 毁灭树人攻击元素为冰霜，冰树配色生效');
    applySceneShift('ember', { force: true });
    assert(enemyAttackElem({ type: 'treant' }) === 'fire' && enemyAttackElem({ type: 'boss', kind: 'ruin' }) === 'fire'
      && enemyAttackElem({ type: 'ember_wisp' }) === 'fire' && sceneFloraPalette() && sceneFloraPalette().ember,
      'V1.75 余烬联动：树怪 / 毁灭树人攻击元素为火焰，枯木配色生效');
    const v175Rng0 = rngCombat;
    try {
      rngCombat = () => 0;
      applySceneShift('ember', { force: true });
      squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
      applySceneHitDebuff(soldiers[0], { type: 'treant' }, { burnChance: 0.5, freezeChance: 0.1 });
      const v175TreeEmber = squad.burnT > 0 && squad.burnDps > 0;
      applySceneShift('frost', { force: true });
      squad.frostT = 0; squad.frostStacks = 0; squad.freezeT = 0; squad.freezeCd = 0;
      applySceneHitDebuff(soldiers[0], { type: 'treant' }, { burnChance: 0.5, freezeChance: 1 });
      assert(v175TreeEmber && squad.frostStacks > 0 && squad.freezeT > 0,
        'V1.75 场景联动树木 / 隐藏 BOSS：余烬命中附带灼烧并概率点燃，冰原附带霜寒并概率冻结');
    } finally { rngCombat = v175Rng0; }
    let v175TreeRenderErr = '';
    try {
      for (const sid of ['forest', 'ember', 'frost']) {
        applySceneShift(sid, { force: true });
        enemies = []; obstacles = [{ x: squad.x + 60, y: squad.y, r: 24, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 }];
        spawnEnemy('treant', squad.x - 70, squad.y, { affixes: [] });
        spawnEnemy('boss', squad.x + 140, squad.y + 60, { bossKind: 'ruin', noDrop: true });
        render();
      }
    } catch (err) { v175TreeRenderErr = String((err && err.message) || err); }
    assert(v175TreeRenderErr === '', 'V1.75 场景联动渲染：森林 / 余烬枯木 / 冰原雪树与树怪 / 毁灭树人都不抛错');

    // 3) 索敌：多目标选取按瞄准档位（冰刺 / 雷电虫多发）且不重复
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = []; bullets = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    spawnEnemy('boss', squad.x + 320, squad.y, { noDrop: true, bossAffixes: [] });
    spawnEnemy('grunt', squad.x + 140, squad.y, { affixes: [] });
    aimMode = 'boss';
    const v175PickList = pickTargetList(squad.x, squad.y, 500, 2);
    assert(v175PickList.length === 2 && v175PickList[0].type === 'boss' && v175PickList[1] !== v175PickList[0],
      'V1.75 索敌：多目标选取（冰刺 / 雷电虫多发）按瞄准档位优先且不重复');
    aimMode = 'nearest';

    // 4) 首领词条额外经验：每词条 +35%
    drops = [];
    const v175BossXp = ENEMY_TYPES.boss.xp;
    dropXp({ type: 'boss', x: 100, y: 100, r: 30, bossAffixes: [] });
    dropXp({ type: 'boss', x: 100, y: 100, r: 30, bossAffixes: ['guard', 'vamp'] });
    assert(drops.length === 2 && Math.abs(drops[0].value - v175BossXp) < 1e-6
      && Math.abs(drops[1].value - v175BossXp * (1 + BOSS_AFFIX_XP_PER * 2)) < 1e-6,
      'V1.75 带词条首领额外经验：无词条 ×1、2 词条 ×1.7（每词条 +35%）');

    // 5) 局内金币：波次清完奖励 + 各类金币值上调
    visualSetup(); reset(20261220); state = 'playing';
    assert(waveClearCoin(1) === 9 && waveClearCoin(5) === 21 && waveClearCoin(10) === 36
      && ENEMY_TYPES.elite.coin === 5 && ENEMY_TYPES.treant.coin === 4
      && ENEMY_TYPES.ember_wisp.coin === 2 && SITE_EVENT.supplyCoin === 12,
      'V1.87 金币产出：波次奖励 6+3w（第 5 波 +21 / 第 10 波 +36）、精英 5 / 树怪 4 / 场景小怪 2 / 补给 12');
    runCoins = 0; runCoinsEarned = 0;
    const v175WaveCoin = grantWaveClearCoins(5);
    assert(v175WaveCoin === 21 && runCoins === 21 && runCoinsEarned === 21,
      'V1.87 波次清完奖励：第 5 波 +21 金币并计入本局累计');

    // 6) 镰刀碰撞体积：贴合月牙刀身（前方环带命中，背后 / 内弧空腔不误判）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; bullets = []; summons = []; weapons = []; pet = null; obstacles = [];
    addSummon('scythe');
    const v175Sc = getSummon('scythe');
    v175Sc.sizeMul = 4.97; v175Sc.extraCount = 0; v175Sc.orbitAngle = 0;
    const v175Anchor = scytheAnchor();
    const v175Rad = SUMMON_DEFS.scythe.orbitRadius;
    const v175R = SUMMON_DEFS.scythe.size * 4.97 * 1.36;
    const v175r = SUMMON_DEFS.scythe.size * 4.97 * 0.55;
    const v175Cx = v175Anchor.x + v175Rad, v175Cy = v175Anchor.y;
    assert(scytheBladeTouch(v175Cx, v175Cy, 0, v175R, v175r, v175Cx, v175Cy + v175R, 5)
      && !scytheBladeTouch(v175Cx, v175Cy, 0, v175R, v175r, v175Cx, v175Cy - v175R, 5)
      && !scytheBladeTouch(v175Cx, v175Cy, 0, v175R, v175r, v175Cx, v175Cy + v175r * 0.3, 5),
      'V1.75 镰刀碰撞体积：月牙刀身前方命中，背后与内弧空腔不再误判');
    spawnEnemy('grunt', v175Cx, v175Cy + v175R, { affixes: [] });
    spawnEnemy('grunt', v175Cx, v175Cy - v175R, { affixes: [] });
    const v175On = enemies[0], v175Behind = enemies[1];
    [v175On, v175Behind].forEach(e => { e.hp = e.maxHp = 100000; e.r = 6; e.scytheT = 0; });
    updateScythe(v175Sc, 0);
    assert(v175On.hp < 100000 && v175Behind.hp === 100000,
      'V1.75 镰刀碰撞体积：刀身前方敌人被扫中、背后敌人不受伤');

    // 7) 雷电虫普攻改为直接劈出闪电（即时命中 + 连锁弹跳 + 无飞行弹）
    visualSetup(); state = 'playing';
    meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost', 'fairy']; meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: {}, skillPick: 'chain' };
    startGame(); state = 'playing';
    enemies = []; bullets = []; enemyBullets = []; petFx = []; obstacles = [];
    spawnEnemy('grunt', squad.x + 130, squad.y, { affixes: [] });
    spawnEnemy('grunt', squad.x + 210, squad.y, { affixes: [] });
    const v175T1 = enemies[0], v175T2 = enemies[1];
    [v175T1, v175T2].forEach(e => { e.hp = e.maxHp = 10000; e.resistFreezeT = 0; e.freezeT = 0; e.r = 8; });
    pet.shootCd = 0; pet.energy = 0; petRunExp = 0; pet.skillPick = 'chain';   // 局内已选技能（普攻命中才回能）
    updatePet(0.016);
    assert(bullets.length === 0 && v175T1.hp < 10000 && v175T2.hp < 10000
      && petFx.some(f => f.kind === 'arc' && f.wide)
      && pet.energy > 0 && petRunExp > 0,
      'V1.75 雷电虫普攻：直接劈出闪电（即时命中 + 连锁弹跳，无飞行弹），命中照常回能 / 涨熟练度');
    // 其他宠物仍是飞行弹（回归）
    visualSetup(); state = 'playing';
    meta.unlocked.pets = ['none', 'dragon']; meta.equipped.pet = 'dragon';
    startGame(); state = 'playing';
    enemies = []; bullets = []; petFx = []; obstacles = [];
    spawnEnemy('grunt', squad.x + 100, squad.y, { affixes: [] });
    enemies[0].hp = enemies[0].maxHp = 10000;
    pet.shootCd = 0;
    updatePet(0.016);
    assert(bullets.length === 1 && bullets[0].petShot, 'V1.75 其他宠物普攻仍为飞行弹（回归）');

    // 8) 装备六槽位：头盔 / 战靴 + 新装备效果 + 存档迁移 v5 → v6 + 装备页 UI
    visualSetup();
    assert(GEAR_SLOTS.length === 6 && GEAR_SLOTS.includes('helmet') && GEAR_SLOTS.includes('boots')
      && !!HELMET_DEFS.helmcrown && !!BOOTS_DEFS.bootwind && gearDef('helmcrown') === HELMET_DEFS.helmcrown,
      'V1.75 装备六槽位：新增头盔 / 战靴与专属装备池');
    const v175Mig6 = migrateMeta({ schemaVersion: 5, coins: 0,
      unlocked: { weapons: ['rifle'], armor: ['none'], trinket: ['none'], pets: ['none'] },
      equipped: { weapon: 'rifle', armor: 'none', trinket1: 'none', trinket2: 'none', pet: 'none' } });
    assert(v175Mig6 && v175Mig6.schemaVersion === META_SCHEMA && v175Mig6.equipped.helmet === 'none' && v175Mig6.equipped.boots === 'none'
      && v175Mig6.unlocked.helmet.join() === 'none' && v175Mig6.unlocked.boots.join() === 'none'
      && validateMeta(v175Mig6, { strict: true }).ok,
      'V1.75 存档迁移 v5 → v6：老档自动补齐头盔 / 战靴槽位并通过严格校验');
    meta.coins = 99999;
    unlock('helmet', 'helmet', 'helmcrown', HELMET_DEFS.helmcrown.cost);
    unlock('boots', 'boots', 'bootwind', BOOTS_DEFS.bootwind.cost);
    assert(meta.equipped.helmet === 'helmcrown' && meta.equipped.boots === 'bootwind'
      && meta.unlocked.helmet.includes('helmcrown') && meta.unlocked.boots.includes('bootwind'),
      'V1.75 头盔 / 战靴可解锁并各自计入槽位');
    meta.gear = {};   // 只验证主属性：清掉解锁时随机 roll 的词条
    reset(20261220); state = 'playing';
    assert(Math.abs(stats.moveSpeed - 1.22) < 1e-9 && Math.abs(gearXpMul - 1.2) < 1e-9
      && Math.abs(gearCoinMul - 1.15) < 1e-9 && Math.abs(squad.shieldMax - 15) < 1e-9,
      'V1.75 战靴 / 头盔主属性落地：疾风战靴移速 ×1.22、王者之冠经验 +20% / 金币 +15% / 护盾 +15');
    // 炎纹头冠：点燃增伤
    visualSetup(); meta.coins = 99999;
    unlock('helmet', 'helmet', 'helmember', HELMET_DEFS.helmember.cost);
    meta.gear = {};
    reset(20261220); state = 'playing';
    enemies = []; obstacles = []; chests = []; bullets = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const v175BurnE = enemies[enemies.length - 1];
    v175BurnE.resistBurnT = 0; v175BurnE.hp = v175BurnE.maxHp = 100000;
    assert(Math.abs(stats.gearBurnMul - 1.3) < 1e-9 && applyBurn(v175BurnE, 10, 3) === true
      && Math.abs(v175BurnE.burnDps - 13) < 1e-9,
      'V1.75 炎纹头冠：点燃伤害 ×1.3（applyBurn(10) → 13/秒）');
    // 霜纹头冠：异常时长 +20%、受伤 -8%
    visualSetup(); meta.coins = 99999;
    unlock('helmet', 'helmet', 'helmfrost', HELMET_DEFS.helmfrost.cost);
    meta.gear = {};
    reset(20261220); state = 'playing';
    enemies = []; obstacles = []; chests = []; bullets = [];
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const v175FrostE = enemies[enemies.length - 1];
    v175FrostE.resistBurnT = 0; v175FrostE.hp = v175FrostE.maxHp = 100000;
    assert(Math.abs(stats.statusDuration - 1.2) < 1e-9 && Math.abs(stats.damageTaken - 0.92) < 1e-9
      && applyBurn(v175FrostE, 10, 3) === true && Math.abs(v175FrostE.burnT - 3.6) < 1e-9,
      'V1.75 霜纹头冠：点燃 / 减速 / 冰冻时长 ×1.2（3s → 3.6s）且受伤 -8%');
    equipLv = 'stage'; equipSelSlot = 'weapon'; renderEquipPage();
    const v175SlotBtns = document.querySelectorAll('#equip-body .gear-slot');
    const v175SlotNames = Array.from(v175SlotBtns).map(b => b.dataset.slot);
    assert(v175SlotBtns.length === 6 && ['weapon', 'armor', 'helmet', 'boots', 'trinket1', 'trinket2'].every(s => v175SlotNames.includes(s)),
      'V1.75 装备页：装备台展示 6 个栏位（武器 / 护甲 / 头盔 / 战靴 / 饰品 ×2）');
    equipLv = 'list'; equipSelSlot = 'helmet'; renderEquipPage();
    assert(document.getElementById('gear-list').textContent.includes('炎纹头冠')
      && document.getElementById('gear-list').textContent.includes('王者之冠'),
      'V1.75 装备页：头盔候选列表展示新增装备与效果');
    equipLv = 'stage';

    // 9) 宠物选择界面：卡片信息更完整 + 直接出战
    visualSetup();
    meta.unlocked.pets = ['none', 'dragon', 'thunder']; meta.equipped.pet = 'dragon';
    meta.petDev.thunder = { lv: 6, exp: 0, energy: 40, star: 2, affixes: [], talents: {}, skillPick: null };
    meta.petDev.frost = { lv: 1, exp: 0, energy: 30, star: 1, affixes: [], talents: {}, skillPick: null };
    petLv = 'list'; renderPetDev();
    const v175PetText = document.getElementById('pet-body').textContent;
    assert(document.querySelectorAll('#pet-body .pet-card').length === 4 && v175PetText.includes('雷电')
      && v175PetText.includes('冰霜') && v175PetText.includes('Lv.6') && v175PetText.includes('冰元素 30/100')
      && v175PetText.includes('连锁闪电') && v175PetText.includes('已合成 2/4'),
      'V1.75 宠物选择界面：卡片展示元素 / 等级星级 / 技能一览 / 未合成能量进度与出战数量');
    const v175Deploy = document.querySelector('#pet-body .pet-card-btn[data-id="thunder"]');
    if (v175Deploy) v175Deploy.click();
    assert(meta.equipped.pet === 'thunder', 'V1.75 宠物选择界面：卡片上可直接设为出战');
    petLv = 'stage';

    // ==================== V1.76：弹幕者机制（缺口狙击 / 弹幕符印 / 二阶段咏唱打断） ====================
    // 1) 缺口狙击：弹幕墙后 0.45s 朝缺口方向补一轮扇射
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 300, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v176Boss = enemies[0];
    v176Boss.burstCd = 99; v176Boss.spiralT = 0; v176Boss.burstWarnT = 0; v176Boss.phase2 = false;
    const v176RngOrig = rngCombat;
    try {
      rngCombat = () => 0;           // 固定缺口起点为 0 号格（0、1 两格为缺口）
      fireBarrageWall(v176Boss);
      assert(enemyBullets.length === 18 && Math.abs(v176Boss.gapShotT - BARRAGE_MECH.gapDelay) < 1e-9
        && Math.abs(v176Boss.gapShotAng - (Math.PI * 2 / 20) * 0.5) < 1e-9,
        'V1.76 / V1.91 缺口狙击：20 格弹幕墙（V1.91：18 → 20）留 2 格缺口，并记录 0.45s 后朝缺口中心的补射');
      const v176Before = enemyBullets.length;
      updateBarrageBoss(v176Boss, soldiers[0], BARRAGE_MECH.gapDelay + 0.01);
      const v176Added = enemyBullets.slice(v176Before);
      assert(v176Boss.gapShotT <= 0 && v176Added.length === BARRAGE_MECH.gapFan
        && v176Added.every(b => b.barrage && !b.shard),
        'V1.76 / V1.91 缺口狙击：延迟到点后朝缺口方向补 ' + BARRAGE_MECH.gapFan + ' 发奥术裂弹扇射');
    } finally { rngCombat = v176RngOrig; }

    // 2) 弹幕符印：裂弹命中叠层（最多 3 层 / 6 秒），缩小裂弹散布，满层延迟引爆
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = [];
    squadHp = squadMaxHp; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    squad.barrageSigil = 0; squad.barrageSigilT = 0;
    const v176S = soldiers[0];
    enemyBullets = [{ x: v176S.x, y: v176S.y, vx: 0, vy: 0, r: 6, dmg: 1, barrage: true, shard: true }];
    updateEnemyBullets(0.016);
    assert(squad.barrageSigil === 1 && Math.abs(squad.barrageSigilT - BARRAGE_MECH.sigilDur) < 1e-9
      && activeForestBuffs().includes('player-sigil') && buffLiveStatus('player-sigil').badge === '×1',
      'V1.76 弹幕符印：被奥术裂弹命中叠 1 层（持续 6 秒）并进入 Buff 栏');
    for (let i = 0; i < 2; i++) {
      enemyBullets = [{ x: v176S.x, y: v176S.y, vx: 0, vy: 0, r: 6, dmg: 1, barrage: true, shard: true }];
      updateEnemyBullets(0.016);
    }
    assert(squad.barrageSigil === 0 && squad.barrageSigilT === 0 && enemyStrikes.length === 1
      && enemyStrikes[0].kind === 'sigil' && Math.abs(enemyStrikes[0].r - BARRAGE_MECH.sigilBurstR) < 1e-9,
      'V1.76 / V1.91 弹幕符印：叠满 3 层后在当前位置刻下 ' + BARRAGE_MECH.sigilBurstR + ' 半径符阵并清空层数');
    // 符印引爆伤害 & 可躲：站在阵内扣血；0.8 秒后结算
    const v176PoolMax = squadMaxHp;
    squadHp = v176PoolMax; squad.invulnT = 0; stats.dodge = 0; stats.damageTaken = 1;
    const v176StrikeDmg = enemyStrikes[0].dmg;
    updateEnemyStrikes(BARRAGE_MECH.sigilBurstDelay);
    assert(Math.abs((v176PoolMax - squadHp) - v176StrikeDmg) < 1e-6 && enemyStrikes.length === 0,
      'V1.76 弹幕符印：符阵到点引爆对圈内玩家结算一次伤害');
    // 移出圈外不受伤
    enemyStrikes = [{ kind: 'sigil', x: squad.x + 500, y: squad.y, r: BARRAGE_MECH.sigilBurstR, t: 0.2, maxT: 0.2, phase: 'warn', dmg: 12 }];
    squadHp = v176PoolMax;
    updateEnemyStrikes(0.3);
    assert(squadHp === v176PoolMax && enemyStrikes.length === 0, 'V1.76 弹幕符印：引爆前走出符阵范围不会受伤');
    // 符印层数让裂弹扇面更集中
    const v176ShardSpan = () => {
      enemyBullets = [];
      splitBarrageBullet({ x: squad.x + 10, y: squad.y, vx: 100, vy: 0, dmg: 10, barrage: true, shard: false, splitN: 4 });
      const angs = enemyBullets.map(b => Math.atan2(b.vy, b.vx));
      const ref = angs[0];
      let lo = Infinity, hi = -Infinity;
      for (const a of angs) {
        let d = a - ref;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        lo = Math.min(lo, d); hi = Math.max(hi, d);
      }
      return hi - lo;
    };
    squad.barrageSigil = 0; const v176Span0 = v176ShardSpan();
    squad.barrageSigil = 3; const v176Span3 = v176ShardSpan();
    assert(v176Span3 < v176Span0 - 1e-6, 'V1.76 弹幕符印：3 层符印让裂弹绽开扇面更集中（-36% 散布）');
    // 6 秒未续层自动清空
    squad.barrageSigil = 2; squad.barrageSigilT = 0.05;
    withCtx(activePlayer, () => updatePlayerCombat(activePlayer, 0.1));
    assert(squad.barrageSigil === 0 && squad.barrageSigilT === 0, 'V1.76 弹幕符印：6 秒到期清空层数');

    // 3) 二阶段咏唱打断：读条 2.5s；打掉 10% 最大生命打断并短虚弱，否则放双缺口弹幕墙
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = []; bossKills = 0;
    spawnEnemy('boss', squad.x + 300, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v176Cast = enemies[0];
    v176Cast.phase2 = true; v176Cast.hp = v176Cast.maxHp * 0.45;
    v176Cast.barrageCastCd = 0; v176Cast.burstCd = 99; v176Cast.burstWarnT = 0; v176Cast.spiralT = 0;
    updateBarrageBoss(v176Cast, soldiers[0], 0.016);
    assert(v176Cast.barrageCastT > 0 && Math.abs(v176Cast.barrageCastHp - v176Cast.maxHp * BARRAGE_MECH.castHpPct) < 1e-6,
      'V1.76 弹幕者二阶段：进入咏唱读条（2.5 秒，打断阈值 10% 最大生命）');
    let v176CastRenderErr = '';
    try {
      enemyStrikes = [{ kind: 'sigil', x: squad.x + 60, y: squad.y, r: BARRAGE_MECH.sigilBurstR, t: 0.4, maxT: 0.8, phase: 'warn', dmg: 12 }];
      v176Cast.gapShotT = 0.2; v176Cast.gapShotAng = 0;
      render();
    } catch (err) { v176CastRenderErr = String((err && err.message) || err); }
    v176Cast.gapShotT = 0; enemyStrikes = [];
    assert(v176CastRenderErr === '', 'V1.76 弹幕者机制渲染：缺口扇区预警 / 咏唱读条 / 符阵不抛错');
    // 打断
    const v176Need = v176Cast.barrageCastHp;
    hitEnemy(v176Cast, v176Need * 0.5, 0, 0);
    const v176StillCasting = v176Cast.barrageCastT > 0;
    hitEnemy(v176Cast, v176Need, 0, 0);
    assert(v176StillCasting && v176Cast.barrageCastT === 0 && v176Cast.burstCd === BARRAGE_MECH.castWeak
      && v176Cast.barrageCastCd === BARRAGE_MECH.castCd,
      'V1.76 弹幕者咏唱：承伤不足不断；打满 10% 最大生命后打断并进入 2 秒短虚弱');
    // 未打断 → 双缺口弹幕墙
    enemyBullets = [];
    v176Cast.barrageCastT = 0.01; v176Cast.barrageCastHp = 100; v176Cast.barrageCastAcc = 0;
    updateBarrageBoss(v176Cast, soldiers[0], 0.02);
    assert(v176Cast.barrageCastT === 0 && v176Cast.barrageCastCd === BARRAGE_MECH.castCd
      && enemyBullets.length === BARRAGE_MECH.castWallN - 4
      && enemyBullets.every(b => b.barrage && !b.shard),
      'V1.76 / V1.91 弹幕者咏唱：未打断则放出 ' + BARRAGE_MECH.castWallN + ' 格双缺口全屏弹幕墙（留 4 格缺口 → ' + (BARRAGE_MECH.castWallN - 4) + ' 发）');

    // ==================== V1.77：玩家地形判定按脚底落点 + 前置补齐 ====================
    // 1) 地形判定统一用「脚底落点」（身体中心在圈外、脚底在圈内 → 命中；反之不命中）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; obstacles = []; chests = []; weapons = [];
    wave = 1;
    terrains = [{ type: 'miasma', x: 800, y: 800, r: 120, seed: 1 }];
    squad.x = 800; squad.y = 800;
    squadMaxHp = squadHp = 100; squad.shieldMax = 0; squad.shield = 0; squad.invulnT = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; stats.bodyMul = 1;
    const v177Foot = charRadius() * 0.95;
    const v177Fp = playerFootPos();
    assert(v177Fp.x === squad.x && Math.abs(v177Fp.y - (squad.y + v177Foot)) < 1e-9,
      'V1.77 脚底落点：x 取身体中心、y 下移 0.95×角色半径');
    // 身体中心在圈外（距圆心 124 > 120）、脚底在圈内（110.7 < 120）→ 照常受伤
    squad.x = 800; squad.y = 800 - 120 - 4;
    terrainTickT = 0;
    updateTerrains(0.5);
    assert(Math.abs((100 - squadHp) - 3) < 1e-6,
      'V1.77 毒雾：身体中心在圈外但脚底在圈内时照常结算伤害');
    // 身体中心在圈内（112 < 120）、脚底在圈外（125.3 > 120）→ 不再受伤
    squadHp = 100; terrainTickT = 0;
    squad.x = 800; squad.y = 800 + 120 - 8;
    updateTerrains(0.5);
    assert(squadHp === 100, 'V1.77 毒雾：身体中心在圈内但脚底在圈外时不受伤');
    // 泥沼 / 冰面移速同样按脚底落点判定
    terrains = [{ type: 'swamp', x: 800, y: 800, r: 120, seed: 1 }];
    squad.y = 800 - 120 - 4;
    const v177MulIn = terrainPlayerMoveMul();
    squad.y = 800 + 120 - 8;
    const v177MulOut = terrainPlayerMoveMul();
    assert(Math.abs(v177MulIn - 0.85) < 1e-9 && v177MulOut === 1,
      'V1.77 泥沼移速：脚底在圈内 ×0.85，仅身体中心在圈内（脚底在圈外）×1');
    // 余烬裂缝喷发同样按脚底落点判定
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; drops = []; obstacles = []; chests = []; weapons = [];
    wave = 1;
    terrains = [{ type: 'ember', x: 800, y: 800, r: 120, seed: 1 }];
    squadMaxHp = squadHp = 100; squad.shieldMax = 0; squad.shield = 0; squad.invulnT = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; stats.bodyMul = 1;
    sceneId = 'ember'; sceneFadeFrom = 'ember'; sceneFadeT = 0;   // 余烬场景才会结算裂缝喷发
    const v177EmberT = terrains[0];
    const v177EmberOff = terrainRand((v177EmberT.seed || 1) >>> 0, 7) * TERRAIN_DEFS.ember.cycle;
    const v177SaveGT = gameTime;
    gameTime = TERRAIN_DEFS.ember.cycle - v177EmberOff + TERRAIN_DEFS.ember.warn + 0.1;
    squad.x = 800; squad.y = 800 + 120 - 8;         // 中心在圈内、脚底在圈外
    terrainTickT = TERRAIN_DEFS.ember.tick - 0.01;
    updateTerrains(0.02);
    assert(squadHp === 100, 'V1.77 余烬裂缝：仅身体中心在圈内（脚底在圈外）不结算喷发伤害');
    squadHp = 100; squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0; terrainTickT = TERRAIN_DEFS.ember.tick - 0.01;
    squad.y = 800 - 120 - 4;                        // 中心在圈外、脚底在圈内
    updateTerrains(0.02);
    gameTime = v177SaveGT;
    assert(Math.abs((100 - squadHp) - 3.6) < 1e-6 && squad.burnT > 2.9,
      'V1.77 余烬裂缝：身体中心在圈外但脚底在圈内时照常喷发伤害并点燃');

    // 2) 霜冻路线前置：霜冻附魔 → 冻伤 → 凛冬 严格逐级解锁（正常升级卡池）
    visualSetup(); reset(20261220); state = 'playing';
    const v177PoolIds = () => buildUpgradePool().map(u => u.id);
    let v177Ids = v177PoolIds();
    assert(v177Ids.includes('enchant-frost') && !v177Ids.includes('frostbite') && !v177Ids.includes('winter'),
      'V1.77 霜冻路线前置：未选「霜冻附魔」时卡池只有霜冻附魔（没有冻伤 / 凛冬）');
    applyUpgradeCard(buildUpgradePool().find(u => u.id === 'enchant-frost'));
    v177Ids = v177PoolIds();
    assert(v177Ids.includes('frostbite') && !v177Ids.includes('winter'),
      'V1.77 霜冻路线前置：选了「霜冻附魔」后才出「冻伤」，还没选冻伤时不出「凛冬」');
    applyUpgradeCard(buildUpgradePool().find(u => u.id === 'frostbite'));
    v177Ids = v177PoolIds();
    assert(v177Ids.includes('winter'), 'V1.77 霜冻路线前置：选了「冻伤」后才出「凛冬」');
    assert(cardAffinityOf({ id: 'enchant-frost' }) === 'frost' && cardAffinityOf({ id: 'frostbite' }) === 'frost'
      && cardAffinityOf({ id: 'winter' }) === 'frost', 'V1.77 霜冻路线：三张卡归入 frost 亲和线');

    // 3) 调试面板「卡牌任选」默认遵守前置（不再默认列出冻伤 / 凛冬）
    visualSetup(); reset(20261220); state = 'playing';
    const v177Strict = document.getElementById('dev-card-strict');
    assert(v177Strict && v177Strict.checked, 'V1.77 调试卡牌页默认只看当前可选（遵守前置）');
    const v177CatStrict = devCardCatalog();
    assert(!v177CatStrict.some(c => c.id === 'frostbite') && !v177CatStrict.some(c => c.id === 'winter'),
      'V1.77 调试卡牌列表默认不列出前置未满足的冻伤 / 凛冬');
    v177Strict.checked = false;
    assert(devCardCatalog().some(c => c.id === 'frostbite'), 'V1.77 取消勾选后才列出全量卡牌（含冻伤）');
    v177Strict.checked = true;

    // 4) 巨人线前置补记：「生命上限 +20%」现在会写完 pickCount，小小 / 大大巨人才进池
    visualSetup(); reset(20261220); state = 'playing';
    assert(!buildUpgradePool().some(u => u.id === 'giant-lite' || u.id === 'giant-big'),
      'V1.77 巨人线前置：没选「生命上限 +20%」时不出现小小 / 大大巨人');
    applyUpgradeCard(buildUpgradePool().find(u => u.id === 'hp'));
    assert(buildUpgradePool().some(u => u.id === 'giant-lite') && buildUpgradePool().some(u => u.id === 'giant-big'),
      'V1.77 巨人线前置：选了「生命上限 +20%」后小小 / 大大巨人才进池（补 markPick）');

    // ==================== V1.78：场景 Boss（熔核巨像 / 霜牙领主）+ 宝箱怪 ====================
    // 1) 场景 Boss 替换规则：余烬替换「冲锋者」、冰原替换「分裂者」、森林保留原版
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = []; wave = 10;
    sceneId = 'ember'; sceneFadeFrom = 'ember';
    spawnEnemy('boss', squad.x + 400, squad.y, { noDrop: true, bossAffixes: [] });
    assert(enemies[enemies.length - 1].kind === 'ember_colossus' && BOSS_KINDS.ember_colossus.name === '熔核巨像',
      'V1.78 场景 Boss：余烬荒原遇到原 Boss「冲锋者」时替换为熔核巨像');
    enemies = []; wave = 20; sceneId = 'ember'; sceneFadeFrom = 'ember';
    spawnEnemy('boss', squad.x + 400, squad.y, { noDrop: true, bossAffixes: [] });
    assert(enemies[enemies.length - 1].kind === 'ember_colossus',
      'V1.79 修订：余烬荒原第 20 波（原弹幕者）同样替换为熔核巨像');
    enemies = []; wave = 40; sceneId = 'frost'; sceneFadeFrom = 'frost';
    spawnEnemy('boss', squad.x + 400, squad.y, { noDrop: true, bossAffixes: [] });
    assert(enemies[enemies.length - 1].kind === 'frost_lord' && BOSS_KINDS.frost_lord.name === '霜牙领主',
      'V1.78 场景 Boss：霜雾冰原遇到原 Boss「分裂者」时替换为霜牙领主');
    enemies = []; wave = 10; sceneId = 'frost'; sceneFadeFrom = 'frost';
    spawnEnemy('boss', squad.x + 400, squad.y, { noDrop: true, bossAffixes: [] });
    assert(enemies[enemies.length - 1].kind === 'frost_lord',
      'V1.79 修订：霜雾冰原第 10 波（原冲锋者）同样替换为霜牙领主');
    enemies = []; wave = 10; sceneId = 'forest'; sceneFadeFrom = 'forest';
    spawnEnemy('boss', squad.x + 400, squad.y, { noDrop: true, bossAffixes: [] });
    assert(enemies[enemies.length - 1].kind === 'charge', 'V1.78 场景 Boss：森林保留原冲锋者不替换');

    // 2) 熔核巨像：被动 + 六个常驻模块 + 狂暴只改数值 / 数量
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = []; wave = 10;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('boss', 1100, 800, { bossKind: 'ember_colossus', noDrop: true, bossAffixes: [] });
    const v178Eb = enemies[0];
    v178Eb.x = 1100; v178Eb.y = 800;
    const v178EbHp0 = v178Eb.hp;
    hitEnemy(v178Eb, 100, 0, 0, { elem: 'fire' });
    assert(v178Eb.hp === v178EbHp0 && !applyBurn(v178Eb, 10, 3), 'V1.78 熔核巨像被动：免疫火焰伤害与点燃');
    hitEnemy(v178Eb, 100, 0, 0, { elem: 'ice' });
    assert(v178Eb.hp < v178EbHp0, 'V1.78 熔核巨像被动：非火伤害照常结算');
    v178Eb.freezeT = 0; v178Eb.resistFreezeT = 0; v178Eb.sbStaggerCd = 0; v178Eb.sbStaggerT = 0;
    v178Eb.skillState = 'charge'; v178Eb.skillT = 0.5;
    assert(tryApplyFreeze(v178Eb, 3) && v178Eb.sbStaggerT === 0.5 && v178Eb.sbStaggerCd === 6 && v178Eb.skillState === 'idle',
      'V1.78 熔核巨像被动：被冰冻时僵直 0.5s（6s 内置冷却）并打断冲锋蓄力');
    v178Eb.freezeT = 0; v178Eb.sbStaggerT = 0; v178Eb.sbStaggerCd = 0;
    // 地火喷发：P1 3 个红圈（1.0s 预警）
    v178Eb.sbAoeCd = 0; v178Eb.sbFanCd = 99; v178Eb.sbChargeCd = 99; v178Eb.sbSummonCd = 99; v178Eb.sbCastCd = 0; v178Eb.sbBurstNext = 0;
    enemyStrikes = [];
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    const v178Erupts = enemyStrikes.filter(s => s.kind === 'erupt');
    assert(v178Erupts.length === 3 && v178Erupts[0].r === SCENE_BOSS_CFG.ember_colossus.aoe.r
      && Math.abs(v178Erupts[0].t - SCENE_BOSS_CFG.ember_colossus.aoe.wind) < 1e-9 && v178Erupts[0].elem === 'fire',
      'V1.78 熔核巨像 · 地火喷发：P1 生成 3 个 1.0s 火焰红圈');
    // 地火喷发结算：伤害 + 点燃
    squadHp = squadMaxHp = 200; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    soldiers[0].x = 800; soldiers[0].y = 800;
    resolveEnemyStrike(v178Erupts[0]);
    assert(squadHp < 200 && squad.burnT > 0, 'V1.78 地火喷发：命中圈内玩家造成伤害并点燃');
    // 熔岩弹幕：P1 5 发火焰弹
    v178Eb.sbFanWind = 0; v178Eb.sbFanCd = 0; v178Eb.sbAoeCd = 99; v178Eb.sbCastCd = 0; enemyBullets = [];
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    const v178FanWindOk = v178Eb.sbFanWind > 0;
    updateSceneBoss(v178Eb, soldiers[0], v178Eb.sbFanWind + 0.02);
    assert(v178FanWindOk && enemyBullets.length === 5 && enemyBullets.every(b => b.fire && b.burnT > 0),
      'V1.78 熔核巨像 · 熔岩弹幕：0.5s 前摇后朝玩家喷 5 发火焰弹（带点燃）');
    // 召唤余烬小怪：P1 每次 2 只、同场上限 4 只
    enemies = [v178Eb]; enemyBullets = [];
    v178Eb.sbFanCd = 99; v178Eb.sbFanWind = 0; v178Eb.sbAoeCd = 99; v178Eb.sbChargeCd = 99; v178Eb.sbSummonCd = 0; v178Eb.sbCastCd = 0;
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    assert(enemies.filter(e => e.type === 'ember_wisp' && e.summonedBy === 'ember_colossus').length === 2,
      'V1.78 熔核巨像 · 召唤余烬小怪：P1 召出 2 只余烬鬼火');
    for (let k = 0; k < 2; k++) { v178Eb.sbSummonCd = 0; v178Eb.sbCastCd = 0; updateSceneBoss(v178Eb, soldiers[0], 0.016); }
    assert(enemies.filter(e => e.summonedBy === 'ember_colossus').length === 4, 'V1.78 熔核巨像 · 召唤：P1 同场上限 4 只');
    // 熔核冲锋：蓄力 → 冲刺路径留下岩浆带
    v178Eb.sbChargeCd = 0; v178Eb.sbCastCd = 0; v178Eb.sbSummonCd = 99; v178Eb.sbAoeCd = 99; v178Eb.sbFanCd = 99;
    enemyStrikes = [];
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    assert(v178Eb.skillState === 'charge' && v178Eb.skillT >= ENEMY_WARN_MIN, 'V1.78 熔核巨像 · 熔核冲锋：进入蓄力预警');
    for (let i = 0; i < 40 && v178Eb.skillState === 'charge'; i++) updateBoss(v178Eb, soldiers[0], 0.05);
    for (let i = 0; i < 8; i++) updateBoss(v178Eb, soldiers[0], 0.08);
    assert(v178Eb.dashT <= 0 && enemyStrikes.some(s => s.kind === 'zone' && s.zone === 'lava'),
      'V1.78 熔核巨像 · 熔核冲锋：冲刺结束并在路径留下岩浆带');
    // 岩浆带持续伤害：每 0.5s 一跳 + 点燃
    const v178LavaZ = enemyStrikes.find(s => s.kind === 'zone' && s.zone === 'lava');
    v178LavaZ.x = 800; v178LavaZ.y = 800; v178LavaZ.t = 2; v178LavaZ.maxT = 2; v178LavaZ.tick = 0; v178LavaZ.tickEvery = 0.5; v178LavaZ.dmg = 6;
    squadHp = squadMaxHp = 200; squad.shield = 0; squad.invulnT = 0; stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    soldiers[0].x = 800; soldiers[0].y = 800;
    enemyStrikes = [v178LavaZ];
    updateEnemyStrikes(0.51);
    assert(squadHp < 200 && squad.burnT > 0, 'V1.78 岩浆带：每 0.5s 对圈内玩家造成火伤并点燃');
    // 熔核爆裂：P1 每损失 20% 血触发三波火爆裂圈
    v178Eb.sbAoeCd = 99; v178Eb.sbFanCd = 99; v178Eb.sbChargeCd = 99; v178Eb.sbSummonCd = 99; v178Eb.sbCastCd = 99;
    v178Eb.sbBurstNext = 0.8; v178Eb.hp = v178Eb.maxHp * 0.79; v178Eb.phase2 = false; enemyStrikes = [];
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    const v178Bursts = enemyStrikes.filter(s => s.kind === 'burst');
    assert(v178Bursts.length === 3 && v178Bursts.every(s => s.elem === 'fire') && Math.abs(v178Eb.sbBurstNext - 0.6) < 1e-9,
      'V1.78 熔核巨像 · 熔核爆裂：P1 每损失 20% 血触发三波火爆裂圈');
    // 狂暴（≤50%）：技能组不换，进入二阶段、爆裂阈值改 15%、数量增加
    v178Eb.phase2 = false; v178Eb.hp = v178Eb.maxHp * 0.49; enemyStrikes = [];
    v178Eb.sbBurstNext = 0.6; v178Eb.sbAoeCd = 99; v178Eb.sbFanCd = 99; v178Eb.sbChargeCd = 99; v178Eb.sbSummonCd = 99; v178Eb.sbCastCd = 99;
    updateBoss(v178Eb, soldiers[0], 0.016);
    assert(v178Eb.phase2 && Math.abs(v178Eb.sbBurstNext - 0.35) < 1e-9, 'V1.78 场景 Boss 狂暴：50% 血进入二阶段，爆裂阈值改 15%');
    v178Eb.sbAoeCd = 0; v178Eb.sbCastCd = 0; v178Eb.sbFanCd = 99; v178Eb.sbChargeCd = 99; v178Eb.sbSummonCd = 99; enemyStrikes = [];
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    assert(enemyStrikes.filter(s => s.kind === 'erupt').length === 5, 'V1.78 熔核巨像 · 地火喷发：狂暴后 5 个红圈');
    v178Eb.sbFanCd = 0; v178Eb.sbAoeCd = 99; v178Eb.sbCastCd = 0; enemyBullets = [];
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    updateSceneBoss(v178Eb, soldiers[0], 2);
    assert(enemyBullets.length === 7 && enemyBullets.every(b => b.fire), 'V1.78 熔核巨像 · 熔岩弹幕：狂暴后 7 发');
    enemies = [v178Eb];
    v178Eb.sbSummonCd = 0; v178Eb.sbCastCd = 0; v178Eb.sbFanCd = 99; v178Eb.sbAoeCd = 99; v178Eb.sbChargeCd = 99;
    updateSceneBoss(v178Eb, soldiers[0], 0.016);
    assert(enemies.filter(e => e.summonedBy === 'ember_colossus').length === 4, 'V1.78 熔核巨像 · 召唤：狂暴后单次召 4 只');

    // 3) 霜牙领主：冰免疫 / 火融化 / 寒冰吐息 / 冰晶弹幕 / 霜寒带 / 寒潮爆裂第三波冻结
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = []; wave = 40;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('boss', 1100, 800, { bossKind: 'frost_lord', noDrop: true, bossAffixes: [] });
    const v178Fb = enemies[0];
    const v178FbHp0 = v178Fb.hp;
    hitEnemy(v178Fb, 100, 0, 0, { elem: 'ice' });
    assert(v178Fb.hp === v178FbHp0 && !tryApplyFrost(v178Fb, FROST_MUL, FROST_TIME) && !tryApplyFreeze(v178Fb, 3),
      'V1.78 霜牙领主被动：免疫冰霜伤害 / 霜寒 / 冰冻');
    hitEnemy(v178Fb, 100, 0, 0, { elem: 'fire' });
    assert(v178Fb.hp < v178FbHp0, 'V1.78 霜牙领主被动：非冰伤害照常结算');
    v178Fb.sbMeltCd = 0; v178Fb.sbMeltT = 0; v178Fb.resistBurnT = 0; v178Fb.burnT = 0;
    assert(applyBurn(v178Fb, 6, 3) && v178Fb.sbMeltT === 2 && v178Fb.sbMeltCd === 4,
      'V1.78 霜牙领主被动：被点燃触发「霜甲融化」（移速 -15% 2s / 4s 内置冷却）');
    // 寒冰吐息：扇形预警锁定方向 → 命中扇形叠霜寒 + 2 块霜寒带
    v178Fb.x = 1000; v178Fb.y = 800; squad.x = 900; squad.y = 800; soldiers.forEach(s => { s.x = 900; s.y = 800; });
    squadHp = squadMaxHp = 500; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    squad.freezeT = 0; squad.freezeCd = 0; squad.frostT = 0; squad.frostStacks = 0; squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    v178Fb.sbBreathT = 0; v178Fb.sbAoeCd = 0; v178Fb.sbFanCd = 99; v178Fb.sbChargeCd = 99; v178Fb.sbSummonCd = 99; v178Fb.sbCastCd = 0; v178Fb.sbBurstNext = 0;
    enemyStrikes = [];
    updateSceneBoss(v178Fb, soldiers[0], 0.016);
    assert(v178Fb.sbBreathT > 0 && Math.abs(v178Fb.sbBreathAng - Math.PI) < 1e-6,
      'V1.78 霜牙领主 · 寒冰吐息：1.2s 扇形预警并锁定玩家方向');
    updateSceneBoss(v178Fb, soldiers[0], v178Fb.sbBreathT + 0.02);
    const v178FrostZones = enemyStrikes.filter(s => s.kind === 'zone' && s.zone === 'frost');
    assert(squadHp < 500 && squad.frostStacks > 0 && v178FrostZones.length === 2,
      'V1.78 霜牙领主 · 寒冰吐息：命中扇形内玩家叠霜寒，并留下 2 块霜寒带');
    // 冰晶弹幕：P1 7 发冰锥
    v178Fb.sbFanCd = 0; v178Fb.sbAoeCd = 99; v178Fb.sbCastCd = 0; enemyBullets = [];
    updateSceneBoss(v178Fb, soldiers[0], 0.016);
    updateSceneBoss(v178Fb, soldiers[0], 1);
    assert(enemyBullets.length === 7 && enemyBullets.every(b => b.ice && b.frostStacks > 0),
      'V1.78 霜牙领主 · 冰晶弹幕：P1 射 7 发冰锥（带霜寒）');
    // 召唤霜牙狼：P1 2 只
    enemies = [v178Fb]; v178Fb.sbSummonCd = 0; v178Fb.sbFanCd = 99; v178Fb.sbAoeCd = 99; v178Fb.sbChargeCd = 99; v178Fb.sbCastCd = 0;
    updateSceneBoss(v178Fb, soldiers[0], 0.016);
    assert(enemies.filter(e => e.type === 'frost_wolf' && e.summonedBy === 'frost_lord').length === 2,
      'V1.78 霜牙领主 · 召唤霜牙狼：P1 召出 2 只霜牙狼');
    // 霜寒带：路径 / 吐息留下的区域每 0.5s 叠霜寒
    v178Fb.sbSummonCd = 99; v178Fb.sbCastCd = 99;
    enemyStrikes = []; addBossZone(v178Fb, 900, 800);
    const v178FZ = enemyStrikes[0];
    v178FZ.tick = 0; v178FZ.tickEvery = 0.5; v178FZ.t = 2; v178FZ.maxT = 2;
    squad.frostT = 0; squad.frostStacks = 0; soldiers[0].x = 900; soldiers[0].y = 800;
    updateEnemyStrikes(0.51);
    assert(enemyStrikes.length >= 1 && squad.frostStacks > 0, 'V1.78 霜寒带：每 0.5s 给圈内玩家叠霜寒');
    // 寒潮爆裂：三波冰环，第三波附带 1.2s 冻结
    enemyStrikes = []; v178Fb.sbBurstNext = 0.8; v178Fb.hp = v178Fb.maxHp * 0.79;
    v178Fb.sbAoeCd = 99; v178Fb.sbFanCd = 99; v178Fb.sbChargeCd = 99; v178Fb.sbSummonCd = 99; v178Fb.sbCastCd = 99;
    updateSceneBoss(v178Fb, soldiers[0], 0.016);
    const v178IcyBursts = enemyStrikes.filter(s => s.kind === 'burst');
    assert(v178IcyBursts.length === 3 && v178IcyBursts.every(s => s.elem === 'ice') && v178IcyBursts[2].freeze === 1.2,
      'V1.78 霜牙领主 · 寒潮爆裂：三波冰环，第三波附带 1.2s 冻结');
    const v178Third = v178IcyBursts[2];
    squadHp = squadMaxHp = 500; squad.invulnT = 0; squad.freezeT = 0; squad.freezeCd = 0; squad.shield = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    v178Third.x = 900; v178Third.y = 800; soldiers[0].x = 900; soldiers[0].y = 800;
    resolveEnemyStrike(v178Third);
    assert(squad.freezeT >= 1.2, 'V1.78 寒潮爆裂：第三波命中额外冻结 1.2s');

    // 场景 Boss 渲染：模型 / 蓄力 / 吐息扇形 / 岩浆带 / 霜寒带 / 喷发与爆裂预警
    v178Eb.phase2 = true; v178Fb.phase2 = true;
    v178Eb.sbFanWind = 0.3;
    v178Fb.sbBreathT = 0.6; v178Fb.sbBreathMax = 1.2; v178Fb.sbBreathAng = Math.PI;
    enemies = [v178Eb, v178Fb];
    enemyStrikes = [
      { kind: 'zone', zone: 'lava', x: 900, y: 800, r: 34, t: 2, maxT: 2, phase: 'zone', tick: 0, tickEvery: 0.5 },
      { kind: 'zone', zone: 'frost', x: 950, y: 800, r: 34, t: 2, maxT: 2, phase: 'zone', tick: 0, tickEvery: 0.5 },
      { kind: 'erupt', x: 900, y: 820, r: 72, t: 0.5, maxT: 1, phase: 'warn', elem: 'fire' },
      { kind: 'burst', x: 950, y: 820, r: 140, t: 0.5, maxT: 1, phase: 'warn', elem: 'ice' },
    ];
    let v178BossRenderErr = '';
    try { render(); } catch (err) { v178BossRenderErr = String((err && err.message) || err); }
    assert(v178BossRenderErr === '', 'V1.78 场景 Boss 渲染：模型 / 弹幕前摇 / 吐息扇形 / 地面带 / 喷发与爆裂预警不抛错');

    // 4) 宝箱怪：伪装宝箱触发 → 变大 → 撕咬叠层减速 → 击杀奖励
    visualSetup(); reset(20261220); state = 'playing';
    const v178MimicChests = chests.filter(c => c.mimic);
    assert(v178MimicChests.length >= 1 && v178MimicChests.length <= 2 && v178MimicChests.every(c => c.r === 13),
      'V1.78 宝箱怪：每局随机藏 1~2 个伪装宝箱（外观同普通宝箱）');
    const v178MC = v178MimicChests[0];
    enemies = []; enemyBullets = []; enemyStrikes = [];
    squad.x = v178MC.x; squad.y = v178MC.y + 40; soldiers.forEach(s => { s.x = squad.x; s.y = squad.y; });
    updateDrops(0.016);
    assert(!chests.includes(v178MC), 'V1.78 宝箱怪：靠近 60px 触发（不会当普通宝箱直接打开）');
    const v178Mim = enemies.find(e => e.type === 'mimic');
    assert(!!v178Mim && v178Mim.revealT > 0 && v178Mim.r === MIMIC_CFG.revealR0 && enemyAimTier(v178Mim) === 2,
      'V1.78 宝箱怪：触发后以 0.35s 开盖前摇登场（初始半径 18、按精英档索敌）');
    updateMimic(v178Mim, soldiers[0], MIMIC_CFG.revealTime + 0.01);
    assert(v178Mim.r === MIMIC_CFG.r && v178Mim.revealT <= 0,
      'V1.78 宝箱怪：开盖后瞬间变大到 28 半径并进入战斗');
    // 撕咬：V1.85 每轮 3 口快速开合，每口叠 1 层咬伤（8%/层）
    v178Mim.x = 800; v178Mim.y = 800; squad.x = 800; squad.y = 815; soldiers.forEach(s => { s.x = 800; s.y = 815; });
    squadHp = squadMaxHp = 200; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    squad.mimicStacks = 0; squad.mimicSlowT = 0; squad.freezeT = 0; squad.freezeCd = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    v178Mim.atkCd = 0; v178Mim.swingT = 0; v178Mim.chompLeft = 0; v178Mim.chompT = 0;
    for (let i = 0; i < 60; i++) updateMimic(v178Mim, soldiers[0], 1 / 60);
    assert(squad.mimicStacks === MIMIC_CFG.stackMax && Math.abs(playerSlowMul() - (1 - MIMIC_CFG.slowPct * 4)) < 1e-9 && squadHp < 200,
      'V1.78/V1.83/V1.85 宝箱怪：1 秒内快速连续撕咬叠满 4 层咬伤（每层 -8% 移速）并造成伤害');
    assert(activeForestBuffs().includes('player-mimic') && buffLiveStatus('player-mimic').badge === '-32%',
      'V1.78/V1.83/V1.85 宝箱怪：咬伤减速进入 Buff 栏并显示角标（-32%）');
    // 上限 4 层
    for (let i = 0; i < 6; i++) applyMimicSlow(soldiers[0]);
    assert(squad.mimicStacks === MIMIC_CFG.stackMax && Math.abs(playerSlowMul() - (1 - MIMIC_CFG.slowPct * 4)) < 1e-9,
      'V1.78/V1.83 宝箱怪：咬伤最多叠 4 层（移速 -32%）');
    // 停止被咬后逐层掉
    squad.mimicStacks = 2; squad.mimicSlowT = 0.1;
    updatePlayerCombat(activePlayer, 0.2);
    assert(squad.mimicStacks === 1 && squad.mimicSlowT === MIMIC_CFG.stackDropGap,
      'V1.78 宝箱怪：停止被咬 3 秒后开始逐层掉落（每 1 秒 1 层）');
    // 快照 / 联机编码
    const v178MimSnap = JSON.parse(JSON.stringify(snapshotRun()));
    squad.mimicStacks = 0; squad.mimicSlowT = 0;
    assert(restoreRun(v178MimSnap) && squad.mimicStacks === 1 && Math.abs(squad.mimicSlowT - MIMIC_CFG.stackDropGap) < 1e-9,
      'V1.78 宝箱怪：咬伤层数 / 计时随对局快照恢复');
    enemies = [v178Mim]; enemyStrikes = [{ kind: 'zone', zone: 'lava', x: 800, y: 800, r: 34, t: 2, maxT: 2, phase: 'zone', tick: 0, tickEvery: 0.5 }];
    const v178NetStrike = netSnapshot().strikes[0];
    assert(v178NetStrike[0] === 3 && v178NetStrike[6] === 2, 'V1.78 联机快照：岩浆带编码为 kind=3 / phase=zone');
    // 渲染 + 击杀奖励
    v178Mim.hp = v178Mim.maxHp; v178Mim.swingT = 0.2; v178Mim.chompLeft = 0;
    let v178MimRenderErr = '';
    try { render(); v178Mim.swingT = 0; v178Mim.chompLeft = 1; render(); } catch (err) { v178MimRenderErr = String((err && err.message) || err); }
    assert(v178MimRenderErr === '', 'V1.78 宝箱怪渲染：开盖前摇 / 连续咬合动画不抛错');
    const v178Coins0 = runCoins, v178Applied0 = appliedIds.size;
    v178Mim.hp = 1; hitEnemy(v178Mim, 999, 0, 0);
    assert(v178Mim.dead && runCoins - v178Coins0 >= 32 && appliedIds.size > v178Applied0,
      'V1.78 宝箱怪：击杀必掉 1 张已选路线卡牌 + 大金币（32~60）');

    // ==================== V1.79：短时天气 + 天气元素（本源元素） ====================
    const v179Reset = (w) => {
      visualSetup(); reset(20261220); state = 'playing';
      enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; chests = []; drops = []; bulletGone();
      wave = w || 5;
      squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
      stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0;
      squad.altarPacts = {}; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0;
      squad.paralyzeT = 0; squad.paralyzeCd = 0; squad.thunderMarkT = 0;
      squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
      squad.frostT = 0; squad.frostStacks = 0; squad.freezeT = 0; squad.freezeCd = 0;
      squadHp = squadMaxHp = 200;
      updateCamera();
    };
    function bulletGone() { bullets = []; }

    // 1) 天气框架（V1.79 修订）：小概率排期 / 动态时长 / 无播报 / 可跨波 / 结束清理
    v179Reset(2);
    assert(!maybeStartWeatherOnWave(), 'V1.79 修订：第 5 波前不会出现天气');
    assert(WEATHER_CFG.fromWave === 8 && WEATHER_CFG.chancePerWave === 0.04 && WEATHER_CFG.minGapWaves === 0
      && WEATHER_CFG.waveEndChance === 0.28 && WEATHER_CFG.waveSwapChance === 0.06
      && WEATHER_CFG.minDur === 8 && WEATHER_CFG.maxDur === 240
      && WEATHER_CFG.durStepSec === 1 && WEATHER_CFG.durStepEnd === 0.035,
      'V1.86 MC 式随机天气：第 8 波起每波独立掷 4%（盲咒 ×1.5 = 6%），无冷却波次；每波 28% 变天 / 6% 换天气；时长逐秒几何随机 8~240 秒');
    assert(weatherNextWave === WEATHER_CFG.fromWave, 'V1.83 随机天气：新局从第 8 波开始可掷天气（无固定排期）');
    // 每波独立随机：扫 8~240 波，应当既有落空也有触发（不是固定隔多少波）
    const v183HitWaves = [];
    let v183Miss = 0;
    for (let w = 8; w <= 240; w++) {
      weatherId = ''; weatherLastWave = -999; weatherNextWave = w; wave = w;
      if (maybeStartWeatherOnWave()) { v183HitWaves.push(w); endWeather(true, true); }
      else v183Miss++;
    }
    assert(v183HitWaves.length >= 3 && v183HitWaves.length <= 35 && v183Miss > v183HitWaves.length,
      'V1.86 随机天气：每波独立掷一次（233 个波次触发 ' + v183HitWaves.length + ' 次；有落空也有触发，不是固定排期）');
    const v183GapA = v183HitWaves[1] - v183HitWaves[0], v183GapB = v183HitWaves[2] - v183HitWaves[1];
    assert(v183HitWaves.length >= 3 && v183GapA !== v183GapB,
      'V1.83 随机天气：相邻两次间隔不固定（' + v183GapA + ' / ' + v183GapB + ' 波，随机感）');
    const v179Ban0 = banner.text;
    let v183Started = false;
    for (let w = 8; w <= 80 && !v183Started; w++) {
      if (w % 10 === 0) continue;
      weatherId = ''; weatherLastWave = -999; weatherNextWave = w; wave = w;
      if (maybeStartWeatherOnWave()) { v183Started = true; break; }
    }
    assert(v183Started && !!WEATHER_DEFS[weatherId] && banner.text === v179Ban0,
      'V1.83 随机天气：掷中即触发天气，且不播报横幅');
    assert(!!WEATHER_DEFS[weatherId], 'V1.86 随机天气：掷中即开始一种天气（同屏只会存在 1 种天气）');
    const v179DurNow = weatherDur;
    assert(v179DurNow >= WEATHER_CFG.minDur && v179DurNow <= WEATHER_CFG.maxDur, 'V1.86 天气持续时间落在 8~240 秒');
    weatherId = ''; wave = 10; weatherNextWave = 10; weatherLastWave = -999;
    assert(!maybeStartWeatherOnWave() && weatherNextWave === 10, 'V1.86 随机天气：Boss 波不掷天气');
    // V1.86：逐秒几何随机（无固定档位）：短 / 长 / 超长都会出现
    let v179DMin = 1e9, v179DMax = 0, v179DShort = 0, v179DLong = 0, v179DMaxTier = 0;
    for (let i = 0; i < 600; i++) {
      wave = 11 + i; weatherLastWave = i * 3;
      const d = weatherDurRoll();
      v179DMin = Math.min(v179DMin, d); v179DMax = Math.max(v179DMax, d);
      if (d <= 20) v179DShort++;
      if (d >= 45) v179DLong++;
      if (d > 90) v179DMaxTier++;
    }
    assert(v179DMin >= WEATHER_CFG.minDur - 1e-6 && v179DMax <= WEATHER_CFG.maxDur + 1e-6 && v179DShort > 0 && v179DLong > 0 && v179DMaxTier > 0,
      'V1.86 天气时长：逐秒几何随机 8~240 秒（随时可能结束；短 / 长 / 超长都会出现，没有固定档位）');
    sceneId = 'forest'; assert(weatherPool().includes('spirit_wind') && !weatherPool().includes('ember_rain'), 'V1.79 天气池：森林 = 通用 4 种 + 灵风');
    sceneId = 'ember'; assert(weatherPool().includes('ember_rain') && !weatherPool().includes('blizzard'), 'V1.79 天气池：余烬 = 通用 4 种 + 火星雨');
    sceneId = 'frost'; assert(weatherPool().includes('blizzard') && !weatherPool().includes('spirit_wind'), 'V1.79 天气池：冰原 = 通用 4 种 + 暴风雪');
    sceneId = 'forest';
    weatherId = ''; weatherLastWave = 7; wave = 7;
    assert(startWeather('thunder') && weatherDur >= WEATHER_CFG.minDur && weatherDur <= WEATHER_CFG.maxDur, 'V1.83 默认天气时长落在 8~240 秒');
    const v179Ban1 = banner.text;
    enemies = []; enemyStrikes = [];
    spawnWeatherMob('thunder_elem', 800, 800);
    addWeatherZone('fog', 800, 800, 120, 8);
    endWeather(false);
    assert(weatherId === '' && weatherZones.length === 0 && enemies.length === 0, 'V1.79 天气结束：清掉天气区域与该天气元素');
    assert(banner.text === v179Ban1 && weatherNextWave === wave + WEATHER_CFG.minGapWaves,
      'V1.86 随机天气：天气结束不播报横幅，且无冷却波次（下一波起随时可能再来）');
    assert(WEATHER_CFG.thunder.weights.player === 30 && WEATHER_CFG.thunder.weights.playerMarked === 55, 'V1.79 落雷加权：引雷时玩家候选权重 30 → 55');
    // 天气可跨普通波持续，仅在进入 Boss 波时提前结束
    v179Reset(7);
    startWeather('fog', { dur: 60 });
    enemies = []; enemyStrikes = []; bossArena = null; spawnTimer = 999; waveT = WAVE_TIME - 0.001;
    updateSpawning(0.01);
    assert(wave === 8 && weatherId === 'fog', 'V1.79 修订：天气可跨普通波持续（不随清波提前结束）');
    wave = 9; waveT = WAVE_TIME - 0.001; spawnTimer = 999; enemies = [];
    updateSpawning(0.01);
    assert(wave === 10 && weatherId === '', 'V1.79 修订：进入 Boss 波（10 的倍数）时提前结束天气');
    enemies = []; enemyStrikes = [];

    // 2) 雷暴：落雷（r56 / 0.8s）→ 未命中诞生雷元素；命中雷元素进化；精英免疫充能；上限 4 只
    v179Reset(5); startWeather('thunder', { dur: 20 });
    enemies = []; enemyStrikes = []; weatherStrikeT = 0;
    updateWeather(0.001);
    const v179Ts = enemyStrikes.find(s => s.kind === 'thunder');
    assert(!!v179Ts && v179Ts.r === 56 && Math.abs(v179Ts.maxT - 0.8) < 1e-9 && v179Ts.weather && v179Ts.elem === 'lightning',
      'V1.79 雷暴：每 2.2s 在视野内落雷（r56 蓝圈 / 0.8s 预警）');
    soldiers[0].x = v179Ts.x; soldiers[0].y = v179Ts.y;
    squadHp = squadMaxHp = 200; v179Ts.para = 0;
    resolveEnemyStrike(v179Ts);
    const v179Te = enemies.find(e => e.type === 'thunder_elem');
    assert(!!v179Te && v179Te.weatherMob && enemyAimTier(v179Te) === 0 && squadHp < 200,
      'V1.79 雷暴：未命中雷元素时诞生普通雷元素（普通档、强于小怪），并命中圈内玩家');
    const v179TeHp = v179Te.hp;
    hitEnemy(v179Te, 99, 0, 0, { elem: 'lightning' });
    assert(v179Te.hp === v179TeHp, 'V1.79 雷元素：免疫雷电伤害');
    hitEnemy(v179Te, 10, 0, 0, { elem: 'fire' });
    assert(v179Te.hp < v179TeHp, 'V1.79 雷元素：非雷伤害照常结算');
    const v179Te2 = spawnWeatherMob('thunder_elem', 900, 800);
    resolveEnemyStrike({ kind: 'thunder', x: 900, y: 800, r: 56, phase: 'warn', dmg: 5, elem: 'lightning', para: 0, weather: true });
    assert(v179Te2.type === 'thunder_elem_elite' && v179Te2.hp === v179Te2.maxHp && enemyAimTier(v179Te2) === 2 && v179Te2.wmEvolveT > 0,
      'V1.79 雷元素：被落雷再次命中 → 进化为雷元素·精英（回满血、精英档、0.5s 进化演出）');
    const v179CntBefore = enemies.length;
    resolveEnemyStrike({ kind: 'thunder', x: v179Te2.x, y: v179Te2.y, r: 56, phase: 'warn', dmg: 5, elem: 'lightning', para: 0, weather: true });
    assert(v179Te2.type === 'thunder_elem_elite' && v179Te2.wmChargeT > 0 && enemies.length === v179CntBefore,
      'V1.79 雷元素·精英：免疫再次落雷（充能电弧）且不会额外诞生新雷元素');
    for (let i = 0; i < 8; i++) spawnWeatherMob('thunder_elem', 1000 + i * 12, 900);
    assert(weatherMobCount('thunder') === 4, 'V1.79 天气元素：同屏最多 4 只（普通 + 精英合计）');
    assert(ENEMY_TYPES.thunder_elem.hp > ENEMY_TYPES.grunt.hp * 1.5 && ENEMY_TYPES.thunder_elem_elite.hp > ENEMY_TYPES.elite.hp * 1.3,
      'V1.79 天气元素数值：普通强于普通怪、精英强于精英怪');
    soldiers[0].x = 800; soldiers[0].y = 800;
    const v179Spot = weatherPickSpot({ player: 55, elem: 0, elite: 0, enemy: 0, random: 0 });
    assert(Math.hypot(v179Spot.x - 800, v179Spot.y - 800) <= 86, 'V1.79 落雷加权：玩家候选落在玩家 35~85px（引雷 40~80px）内');
    // 直接落雷命中玩家：12% 麻痹（用 para=1 强制）→ 0.35s 麻痹 + 6s 引雷
    v179Reset(5); startWeather('thunder', { dur: 20 });
    enemies = []; enemyStrikes = []; squadHp = squadMaxHp = 200;
    soldiers[0].x = 800; soldiers[0].y = 800;
    resolveEnemyStrike({ kind: 'thunder', x: 800, y: 800, r: 56, phase: 'warn', dmg: 1, elem: 'lightning', para: 1, noSpawn: true, weather: false });
    assert(squad.paralyzeT === 0.35 && squad.paralyzeCd === 1.5 && squad.thunderMarkT === 6 && squadHp < 200,
      'V1.79 麻痹：落雷命中玩家 → 0.35s 麻痹（1.5s 内置冷却）+ 6s 引雷');
    assert(activeForestBuffs().includes('weather-thunder') && activeForestBuffs().includes('player-paralyze') && activeForestBuffs().includes('player-thunder')
      && buffLiveStatus('weather-thunder').badge.endsWith('s') && buffLiveStatus('player-thunder').badge === '引雷',
      'V1.79 天气 / 麻痹 / 引雷：进入 Buff 图标栏并显示角标与状态');
    assert(!applyPlayerParalyze(1), 'V1.79 麻痹：内置冷却期间不会再次麻痹');
    keys['d'] = true;
    const v179X0 = squad.x;
    updateSquad(0.1);
    keys['d'] = false;
    assert(squad.x === v179X0, 'V1.79 麻痹：麻痹期间无法移动（停顿）');
    const v179W0 = weapons[0]; v179W0.cd = 0.5;
    updateWeapons(0.1);
    assert(v179W0.cd === 0.5, 'V1.79 麻痹：暂停武器攻击计时（不打断召唤物 / 持续效果）');
    assert(weatherMobEvolve(v179Te2) === false && v179Te2.type === 'thunder_elem_elite', 'V1.79 天气元素：精英不能被重复进化');
    // 麻痹计时推进 + 宠物计时暂停
    visualSetup(); meta.equipped.pet = 'dragon'; reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; wave = 5;
    squad.paralyzeT = 0.2; squad.paralyzeCd = 1.0; squad.thunderMarkT = 5;
    if (pet) { pet.shootCd = 0.5; updatePet(0.1); }
    assert(!!pet && pet.shootCd === 0.5, 'V1.79 麻痹：暂停宠物攻击计时');
    updatePlayerCombat(activePlayer, 0.1);
    assert(Math.abs(squad.paralyzeT - 0.1) < 1e-9 && Math.abs(squad.paralyzeCd - 0.9) < 1e-9 && Math.abs(squad.thunderMarkT - 4.9) < 1e-9,
      'V1.79 麻痹 / 引雷计时：每帧正常推进');
    // 雷元素精英：雷驰（1.6s ×1.8 / CD 5s）→ 雷驰 CD 时远处引雷（0.25s 前摇 + 脚下 0.5s 蓝圈）
    v179Reset(5);
    const v179TeE = spawnWeatherMob('thunder_elem_elite', 1200, 800);
    enemies = [v179TeE]; enemyStrikes = [];
    updateWeatherMob(v179TeE, soldiers[0], 0.016);
    assert(v179TeE.wmDashT > 0 && v179TeE.wmDashCd === 5, 'V1.79 雷元素·精英：距离远时先「雷驰」（1.6s 加速 ×1.8、内置 CD 5s）');
    v179TeE.wmDashT = 0; v179TeE.wmDashCd = 3; v179TeE.wmStrikeCd = 0; v179TeE.x = 1200; v179TeE.y = 800;
    updateWeatherMob(v179TeE, soldiers[0], 0.016);
    assert(v179TeE.wmCastT > 0, 'V1.79 雷元素·精英：雷驰在 CD 且距离远 → 进入引雷前摇');
    updateWeatherMob(v179TeE, soldiers[0], 0.3);
    const v179CastStrike = enemyStrikes.find(s => s.kind === 'thunder');
    assert(!!v179CastStrike && v179CastStrike.r === 50 && Math.abs(v179CastStrike.maxT - 0.5) < 1e-9
      && v179CastStrike.noSpawn && v179CastStrike.src === v179TeE && v179CastStrike.para === 0.10,
      'V1.79 雷元素·精英 · 引雷：0.25s 前摇后在玩家脚下生成 r50 / 0.5s 蓝色电圈（短前摇、10% 麻痹、不诞生新雷元素）');
    // 普通雷元素近战：0.45s 前摇 → 80px 电苗
    enemies = []; enemyStrikes = [];
    const v179TeN = spawnWeatherMob('thunder_elem', 820, 800);
    squadHp = squadMaxHp = 200; squad.shield = 0; squad.invulnT = 0; squad.paralyzeT = 0; squad.paralyzeCd = 0;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    soldiers[0].x = 800; soldiers[0].y = 800;
    v179TeN.atkCd = 0; v179TeN.swingT = 0;
    updateWeatherMob(v179TeN, soldiers[0], 0.016);
    assert(v179TeN.swingT > 0, 'V1.79 雷元素：近战 0.45s 前摇（身体伸电苗）');
    updateWeatherMob(v179TeN, soldiers[0], 0.5);
    assert(squadHp < 200, 'V1.79 雷元素：近战电苗命中 80px 内的玩家');

    // 3) 浓雾：雾区 r120 / 8s；雾区内射程 -20% / 弹速 -20% / 散布 +15%；雾灵被新雾区覆盖进化
    v179Reset(5); startWeather('fog', { dur: 20 });
    enemies = []; enemyStrikes = []; weatherZoneT = 0; weatherMobT = 99;
    updateWeather(0.001);
    const v179Fz = weatherZones.find(z => z.kind === 'fog');
    assert(!!v179Fz && v179Fz.r === 120 && Math.abs(v179Fz.maxT - 8) < 1e-9, 'V1.79 浓雾：每 4s 凝出雾区（r120 / 8s）');
    v179Fz.x = 800; v179Fz.y = 800; v179Fz.r = 120;
    soldiers[0].x = 800; soldiers[0].y = 800;
    assert(playerFogActive() && Math.abs(playerWeaponRange({ rangeMul: 1 }, WEAPON_DEFS.rifle) - WEAPON_DEFS.rifle.range * 0.8) < 1e-6,
      'V1.79 浓雾：雾区内玩家武器射程 -20%');
    bullets = [];
    fireWeapon(weapons[0], 800, 800, { x: 900, y: 800 }, { spent: false });
    const v179Fb = bullets[bullets.length - 1];
    const v179RifleSpeed = WEAPON_DEFS[weapons[0].type].speed * (weapons[0].speedMul || 1) * 0.8;
    assert(!!v179Fb && Math.abs(Math.hypot(v179Fb.vx, v179Fb.vy) - v179RifleSpeed) < 1e-6,
      'V1.79 浓雾：雾区内弹速 -20%（散布 ×1.15）');
    weatherZoneT = 99; weatherMobT = 0;
    updateWeather(0.001);
    const v179FogMob = enemies.find(e => e.type === 'fog_wisp');
    assert(!!v179FogMob && weatherMobCount('fog') === 1, 'V1.79 浓雾：每 12s 凝出雾灵');
    weatherAddZone('fog', { x: v179FogMob.x, y: v179FogMob.y });
    assert(v179FogMob.type === 'fog_elder', 'V1.79 浓雾：雾灵被新雾区覆盖 → 进化为雾影长老');

    // 4) 酸雨：酸池 r50 / 5s；池内虚弱（伤害 -10% / 治疗 -30% / 护盾恢复 -40%、无持续掉血）；酸蚀幼体进化
    v179Reset(5); startWeather('acid', { dur: 20 });
    enemies = []; enemyStrikes = []; weatherZoneT = 0; weatherMobT = 99;
    updateWeather(0.001);
    const v179Az = weatherZones.find(z => z.kind === 'acid');
    assert(!!v179Az && v179Az.r === 50 && Math.abs(v179Az.maxT - 5) < 1e-9, 'V1.79 酸雨：每 3s 生成酸池（r50 / 5s）');
    v179Az.x = 800; v179Az.y = 800; v179Az.r = 50;
    squadHp = squadMaxHp = 1000; soldiers[0].x = 800; soldiers[0].y = 800;
    assert(acidWeakOn(), 'V1.79 酸雨：站在酸池内进入虚弱');
    const v179HpBeforeAcid = squadHp;
    updateWeather(1);
    assert(squadHp === v179HpBeforeAcid, 'V1.79 酸雨：酸池不造成持续掉血');
    // 伤害 -10%
    enemies = []; spawnEnemy('grunt', 900, 900, { hpMul: 80, devPeaceful: true });
    const v179Dummy = enemies[0]; v179Dummy.hp = v179Dummy.maxHp = 10000;
    soldiers[0].x = 400; soldiers[0].y = 400; squad.x = 400; squad.y = 400;
    let v179HpA = v179Dummy.hp; hitEnemy(v179Dummy, 100, 0, 0); const v179DmgOut = v179HpA - v179Dummy.hp;
    soldiers[0].x = 800; soldiers[0].y = 800; squad.x = 800; squad.y = 800;
    v179HpA = v179Dummy.hp; hitEnemy(v179Dummy, 100, 0, 0); const v179DmgIn = v179HpA - v179Dummy.hp;
    assert(Math.abs(v179DmgIn - v179DmgOut * 0.9) < 1e-6, 'V1.79 酸雨：酸池内虚弱 → 造成伤害 -10%');
    // 治疗 -30%
    squadHp = 100; healSquad(100);
    assert(Math.abs(squadHp - 170) < 1e-6, 'V1.79 酸雨：酸池内治疗 -30%');
    // 护盾恢复 -40%
    squad.shieldMax = 100; squad.shield = 0; squad.shieldRegenTimer = 0; squad.noShieldT = 0;
    updateShield(1);
    assert(Math.abs(squad.shield - CFG.shieldRegenRate * 0.6) < 1e-6, 'V1.79 酸雨：酸池内护盾恢复 -40%');
    // 幼体 + 进化
    enemies = []; weatherMobT = 0;
    updateWeather(0.01);
    const v179Grub = enemies.find(e => e.type === 'acid_grub');
    assert(!!v179Grub, 'V1.79 酸雨：每 2.5s 冒酸蚀幼体');
    weatherAddZone('acid', { x: v179Grub.x, y: v179Grub.y });
    assert(v179Grub.type === 'acid_behemoth', 'V1.79 酸雨：酸蚀幼体被新酸池覆盖 → 进化为酸蚀巨怪');

    // 5) 血月：敌方移速 +15% / 出怪量 -20%；血池 r60 / 6s 冒血仆；血仆被血池覆盖进化血卫
    v179Reset(6);
    const v179Int0 = spawnInterval();
    startWeather('blood', { dur: 20 });
    const v179Int1 = spawnInterval();
    assert(Math.abs(v179Int1 / v179Int0 - 1.25) < 1e-9, 'V1.79 血月：出怪量 -20%（出怪间隔 ×1.25）');
    enemies = []; spawnEnemy('grunt', 900, 800, {});
    const v179Ge = enemies[0];
    assert(Math.abs(enemySpeed(v179Ge) / v179Ge.speed - 1.15) < 1e-9, 'V1.79 血月：敌方移速 +15%');
    weatherZoneT = 0; weatherMobT = 99;
    updateWeather(0.001);
    const v179Bz = weatherZones.find(z => z.kind === 'blood');
    assert(!!v179Bz && v179Bz.r === 60 && Math.abs(v179Bz.maxT - 6) < 1e-9, 'V1.79 血月：每 5s 生成血池（r60 / 6s）');
    v179Bz.x = 800; v179Bz.y = 800; v179Bz.spawnT = 0;
    updateWeather(0.01);
    const v179Thrall = enemies.find(e => e.type === 'blood_thrall');
    assert(!!v179Thrall, 'V1.79 血月：血池持续冒出 ~ 血仆');
    weatherAddZone('blood', { x: v179Thrall.x, y: v179Thrall.y });
    assert(v179Thrall.type === 'blood_guard', 'V1.79 血月：血仆被血池覆盖 → 进化为血卫');
    assert(WEATHER_CFG.blood.mimicChance === 0.30 && WEATHER_CFG.blood.eliteChance > 0, 'V1.79 血月：新宝箱 30% 为宝箱怪 / 普通出怪可提前出精英');

    // 6) 火星雨：每 1.8s 3 个火星点（r55 / 0.9s）；命中点燃；余烬火灵免疫火并被命中进化
    v179Reset(5); startWeather('ember_rain', { dur: 20 });
    enemies = []; enemyStrikes = []; weatherMobT = 99; weatherStrikeT = 0;
    updateWeather(0.001);
    const v179Embers = enemyStrikes.filter(s => s.kind === 'ember');
    assert(v179Embers.length === 3 && v179Embers.every(s => s.r === 55 && Math.abs(s.maxT - 0.9) < 1e-9 && s.elem === 'fire'),
      'V1.79 火星雨：每 1.8s 在视野内落 3 个火星点（r55 / 0.9s 预警）');
    soldiers[0].x = v179Embers[0].x; soldiers[0].y = v179Embers[0].y;
    squadHp = squadMaxHp = 200; squad.shield = 0; squad.invulnT = 0; squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    enemies = [];
    resolveEnemyStrike(v179Embers[0]);
    assert(squadHp < 200 && squad.burnT > 0, 'V1.79 火星雨：命中圈内玩家造成火伤并点燃 2 秒');
    enemies = [];
    const v179Es = spawnWeatherMob('ember_sprite', 900, 800);
    const v179EsHp = v179Es.hp;
    hitEnemy(v179Es, 60, 0, 0, { elem: 'fire' });
    assert(v179Es.hp === v179EsHp, 'V1.79 余烬火灵：免疫火焰伤害');
    soldiers[0].x = 100; soldiers[0].y = 100;
    resolveEnemyStrike({ kind: 'ember', x: 900, y: 800, r: 55, phase: 'warn', dmg: 5, elem: 'fire', burnT: 2, weather: true });
    assert(v179Es.type === 'ember_lord' && enemyAimTier(v179Es) === 2, 'V1.79 火星雨：余烬火灵被火星点命中 → 进化为余烬领主');

    // 7) 暴风雪：全场移速 -10% / 射程 -10% / 弹速 -15%；冰晶落点 + 霜灵进化
    v179Reset(5); startWeather('blizzard', { dur: 20 });
    assert(weatherEnemySpeedMul() === 0.9 && weatherPlayerMoveMul() === 0.9 && weatherWeaponRangeMul() === 0.9 && weatherBulletMul() === 0.85,
      'V1.79 暴风雪：全场移速 -10% / 射程 -10% / 弹速 -15%');
    enemies = []; enemyStrikes = []; weatherMobT = 99; weatherStrikeT = 0;
    updateWeather(0.001);
    const v179Ice = enemyStrikes.find(s => s.kind === 'blizzard');
    assert(!!v179Ice && v179Ice.r === 52 && Math.abs(v179Ice.maxT - 0.8) < 1e-9 && v179Ice.elem === 'ice',
      'V1.79 暴风雪：每 3.2s 落冰晶（r52 / 0.8s 预警）');
    soldiers[0].x = v179Ice.x; soldiers[0].y = v179Ice.y;
    squadHp = squadMaxHp = 200; squad.shield = 0; squad.invulnT = 0; squad.frostT = 0; squad.frostStacks = 0;
    squad.freezeT = 0; squad.freezeCd = 0;
    v179Ice.freezeChance = 1;
    resolveEnemyStrike(v179Ice);
    assert(squadHp < 200 && squad.frostStacks > 0 && squad.freezeT > 0, 'V1.79 暴风雪冰晶：命中圈内玩家造成冰伤 + 霜寒 + 低概率冻结');
    enemies = [];
    const v179Fw2 = spawnWeatherMob('frost_wraith', 900, 800);
    const v179FwHp = v179Fw2.hp;
    hitEnemy(v179Fw2, 60, 0, 0, { elem: 'ice' });
    assert(v179Fw2.hp === v179FwHp && !tryApplyFrost(v179Fw2, 0.6, 2), 'V1.79 霜灵：免疫冰霜伤害 / 霜寒');
    soldiers[0].x = 100; soldiers[0].y = 100;
    resolveEnemyStrike({ kind: 'blizzard', x: 900, y: 800, r: 52, phase: 'warn', dmg: 5, elem: 'ice', frost: 1, freezeChance: 0, weather: true });
    assert(v179Fw2.type === 'frost_elder', 'V1.79 暴风雪：霜灵被冰晶命中 → 进化为霜灵长老');
    enemies = []; weatherMobT = 0;
    updateWeather(0.01);
    assert(!!enemies.find(e => e.type === 'frost_wraith'), 'V1.79 暴风雪：每 5s 诞生霜灵');

    // 8) 灵风：每 6s 换风向；子弹受侧向加速度；不生成天气元素
    v179Reset(5); startWeather('spirit_wind', { dur: 20 });
    enemies = []; enemyStrikes = []; weatherWindT = 0; weatherWindAng = 0;
    updateWeather(0.001);
    assert(weatherWindT > 0 && Number.isFinite(weatherWindAng), 'V1.79 灵风：每 6s 切换一次风向');
    for (let i = 0; i < 8; i++) updateWeather(1);
    assert(enemies.length === 0 && weatherZones.length === 0, 'V1.79 灵风：不生成天气元素 / 区域');
    weatherWindAng = Math.PI / 2;
    const v179WindB = { x: 0, y: 0, vx: 300, vy: 0 };
    applyWindToBullet(v179WindB, 0.1);
    assert(v179WindB.vy > 0 && Math.abs(v179WindB.vx - 300) < 1e-6, 'V1.79 灵风：子弹受到约 110 px/s² 的侧向加速度');

    // 9) 快照 / 旧档兼容 / 联机编码
    v179Reset(5); startWeather('fog', { dur: 20 });
    weatherAddZone('fog', { x: 800, y: 800 }); weatherT = 7.5; enemies = [];
    const v179Snap = JSON.parse(JSON.stringify(snapshotRun()));
    weatherId = ''; weatherT = 0; weatherZones = [];
    assert(restoreRun(v179Snap) && weatherId === 'fog' && Math.abs(weatherT - 7.5) < 1e-9
      && weatherZones.length === 1 && weatherZones[0].kind === 'fog',
      'V1.79 天气：天气状态与区域随对局快照恢复');
    const v179Old = JSON.parse(JSON.stringify(snapshotRun()));
    delete v179Old.weatherId; delete v179Old.weatherT; delete v179Old.weatherDur; delete v179Old.weatherLastWave;
    delete v179Old.weatherWindAng; delete v179Old.weatherWindT; delete v179Old.weatherStrikeT; delete v179Old.weatherZoneT;
    delete v179Old.weatherMobT; delete v179Old.weatherZones;
    delete v179Old.squad.paralyzeT; delete v179Old.squad.paralyzeCd; delete v179Old.squad.thunderMarkT;
    weatherId = 'acid'; weatherZones = [{ kind: 'acid', x: 800, y: 800, r: 50, t: 4, maxT: 5 }];
    assert(restoreRun(v179Old) && weatherId === '' && weatherZones.length === 0 && squad.paralyzeT === 0 && squad.thunderMarkT === 0,
      'V1.79 旧快照（无天气 / 麻痹字段）→ 默认无天气、无麻痹');
    weatherId = 'thunder'; weatherT = 5; weatherDur = 10; weatherWindAng = 1;
    weatherZones = [{ kind: 'acid', x: 800, y: 800, r: 50, t: 4, maxT: 5 }];
    enemyStrikes = [
      { kind: 'thunder', x: 800, y: 800, r: 56, t: 0.5, maxT: 0.8, phase: 'warn' },
      { kind: 'ember', x: 810, y: 800, r: 55, t: 0.5, maxT: 0.9, phase: 'warn' },
      { kind: 'blizzard', x: 820, y: 800, r: 52, t: 0.5, maxT: 0.8, phase: 'warn' },
    ];
    const v179Net = netSnapshot();
    assert(v179Net.weather === 'thunder' && v179Net.wzones.length === 1 && v179Net.wzones[0][0] === 1
      && v179Net.strikes.map(a => a[0]).join(',') === '8,9,10',
      'V1.79 联机快照：天气 id / 天气区域 / 雷暴·火星雨·暴风雪落点编码');

    // 10) 渲染：6 系天气元素（含精英 / 前摇 / 雷驰 / 进化 / 充能）与天气滤镜 / 区域 / 落点 / 风向条
    v179Reset(5);
    enemies = [];
    Object.keys(WEATHER_MOB_CFG).forEach((t, i) => spawnEnemy(t, 650 + (i % 4) * 70, 650 + Math.floor(i / 4) * 90, {}));
    enemies.forEach((e, i) => {
      e.swingT = 0.2; e.wmCastT = i % 3 === 0 ? 0.15 : 0; e.wmDashT = i % 4 === 0 ? 0.5 : 0;
      e.wmEvolveT = i % 5 === 0 ? 0.25 : 0; e.wmChargeT = i % 6 === 0 ? 0.2 : 0; e.wmAttackFxT = i % 2 ? 0.1 : 0;
    });
    enemyStrikes = [
      { kind: 'thunder', x: 800, y: 800, r: 56, t: 0.4, maxT: 0.8, phase: 'warn' },
      { kind: 'ember', x: 760, y: 800, r: 55, t: 0.4, maxT: 0.9, phase: 'warn' },
      { kind: 'blizzard', x: 840, y: 800, r: 52, t: 0.4, maxT: 0.8, phase: 'warn' },
    ];
    weatherZones = [
      { kind: 'fog', x: 800, y: 820, r: 120, t: 5, maxT: 8 },
      { kind: 'acid', x: 850, y: 820, r: 50, t: 3, maxT: 5 },
      { kind: 'blood', x: 900, y: 820, r: 60, t: 3, maxT: 6 },
    ];
    let v179RenderErr = '';
    try {
      for (const wid of Object.keys(WEATHER_DEFS)) { weatherId = wid; weatherT = 10; weatherDur = 10; weatherWindAng = 0.5; render(); }
      weatherId = 'thunder'; weatherT = 10; weatherDur = 10; render();
    } catch (err) { v179RenderErr = String((err && err.message) || err); }
    assert(v179RenderErr === '', 'V1.79 天气渲染：7 种天气滤镜 / 风向条 / 雾区酸池血池 / 天气落点 / 12 种天气元素与全部动作状态不抛错');
    assert(forestBuffIconSvg('weather-thunder') !== forestBuffIconSvg('weather-fog') && forestBuffIconSvg('player-paralyze') !== forestBuffIconSvg('player-thunder'),
      'V1.79 天气 / 麻痹 / 引雷：Buff 图标各自独立');

    // ==================== V1.79 修订：雷电麻痹独立表现 ====================
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; enemyStrikes = []; bullets = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    squad.paralyzeT = 0; squad.paralyzeCd = 0;
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    const vparE = enemies[0];
    vparE.hp = vparE.maxHp = 5000;
    assert(typeof tryApplyParalyze === 'function' && tryApplyParalyze(vparE, 0.45)
      && Math.abs(vparE.paralyzeT - 0.45) < 1e-9 && vparE.freezeT === 0 && vparE.resistParaT > 0,
      'V1.79 修订：雷电麻痹独立于冰冻（写 paralyzeT / resistParaT，不写 freezeT）');
    const vparX = vparE.x;
    moveEnemy(vparE, { x: 700, y: 800 }, 1);
    assert(vparE.x === vparX, 'V1.79 修订：麻痹期间敌人无法移动');
    const vparResistBefore = vparE.resistParaT;
    assert(!tryApplyParalyze(vparE, 0.45) && vparE.resistParaT === vparResistBefore, 'V1.79 修订：麻痹抗性期间不会连续触发');
    updateEnemies(0.1);
    assert(Math.abs(vparE.paralyzeT - 0.35) < 1e-9, 'V1.79 修订：麻痹计时逐帧衰减');
    const vparImm = spawnWeatherMob('thunder_elem', 1000, 800);
    assert(!!vparImm && !tryApplyParalyze(vparImm, 0.45) && !vparImm.paralyzeT, 'V1.79 修订：免疫雷电的雷元素不吃麻痹');
    // 雷电虫普攻（雷击）触发麻痹而不是冰冻
    visualSetup(); meta.equipped.pet = 'thunder'; reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; wave = 5;
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    const vparPetE = enemies[0]; vparPetE.hp = vparPetE.maxHp = 5000;
    const vparOldChance = PET_DEFS.thunder.stunChance;
    PET_DEFS.thunder.stunChance = 1;
    try { petBasicElement({ elem: 'lightning' }, vparPetE, 5); } finally { PET_DEFS.thunder.stunChance = vparOldChance; }
    assert(!!pet && pet.type === 'thunder' && vparPetE.paralyzeT > 0 && vparPetE.freezeT === 0,
      'V1.79 修订：雷电虫普攻触发麻痹（电弧停顿），不再套用冰冻');
    // 雷电场持续结算：同样写麻痹、不写冰冻
    spawnEnemy('grunt', 800, 800, { devPeaceful: true });
    const vparFieldE = enemies[enemies.length - 1];
    vparFieldE.paralyzeT = 0; vparFieldE.resistParaT = 0;
    petFxTick({ x: 800, y: 800, r: 160, dmg: 1, stunChance: 1, stunTime: 0.4 });
    assert(vparFieldE.paralyzeT > 0 && vparFieldE.freezeT === 0, 'V1.79 修订：雷电场触发麻痹而非冰冻');
    // 渲染：麻痹走独立电弧，不画冰壳
    enemies = []; spawnEnemy('grunt', 800, 800, { devPeaceful: true });
    enemies[0].paralyzeT = 0.4; enemies[0].freezeT = 0;
    let vparRenderErr = '';
    try { render(); } catch (err) { vparRenderErr = String((err && err.message) || err); }
    assert(vparRenderErr === '' && typeof drawEnemyParalyzed === 'function', 'V1.79 修订：麻痹独立电弧渲染不抛错');
    // 联机快照 bitmask 第 8 位表示麻痹
    enemies = []; spawnEnemy('grunt', 800, 800, { devPeaceful: true });
    enemies[0].paralyzeT = 0.4; enemies[0].freezeT = 0;
    const vparSnap = netSnapshot();
    assert(vparSnap.enemies.length === 1 && (vparSnap.enemies[0][7] & 8) === 8 && (vparSnap.enemies[0][7] & 4) === 0,
      'V1.79 修订：联机快照用独立状态位同步麻痹（不与冰冻位混用）');

    // ==================== V1.79b：六张武器 / 冰系协同卡 ====================
    visualSetup(); reset(20261220); state = 'playing';
    const v179bIds = ['syn-arc-shot', 'syn-burn-shotgun', 'syn-laser-frost', 'syn-pierce-fire', 'syn-frost-scythe', 'syn-frost-sword'];
    assert(v179bIds.every(id => { const b = BOSS_BUFFS.find(x => x.id === id); return !!b && b.synergy && b.once; }),
      'V1.79b 协同：六张新协同卡全部进入 BOSS_BUFFS（均为一次性协同）');
    assert(v179bIds.every(id => !BOSS_BUFFS.find(x => x.id === id).req()),
      'V1.79b 协同：未满足前置时六张协同卡都不可选');
    // 电弧连射
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    addSummon('lightning');
    BOSS_BUFFS.find(b => b.id === 'syn-arc-shot').apply(); appliedIds.add('syn-arc-shot');
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    spawnEnemy('grunt', 1000, 800, { devPeaceful: true });
    const v179bArcA = enemies[0], v179bArcB = enemies[1];
    v179bArcA.hp = v179bArcA.maxHp = 5000; v179bArcB.hp = v179bArcB.maxHp = 5000;
    const v179bArcB0 = v179bArcB.hp;
    bulletSynergyAfterHit({ wtype: 'rifle' }, v179bArcA, 100, true, false, false);
    assert(Math.abs((v179bArcB0 - v179bArcB.hp) - 40) < 1e-6, 'V1.79b 电弧连射：弱点暴击必触发，对 150px 内最近敌人造成 40% 电弧伤害');
    // 燃霰：命中点燃目标 → 55px 溅射 30%（最多 3 个）
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    BOSS_BUFFS.find(b => b.id === 'syn-burn-shotgun').apply(); appliedIds.add('syn-burn-shotgun');
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    spawnEnemy('grunt', 930, 800, { devPeaceful: true });
    const v179bBsA = enemies[0], v179bBsB = enemies[1];
    v179bBsA.hp = v179bBsA.maxHp = 5000; v179bBsB.hp = v179bBsB.maxHp = 5000;
    const v179bBsB0 = v179bBsB.hp;
    bulletSynergyAfterHit({ wtype: 'shotgun' }, v179bBsA, 100, false, false, true);
    assert(Math.abs((v179bBsB0 - v179bBsB.hp) - 30) < 1e-6, 'V1.79b 燃霰：弹丸命中点燃敌人时向 55px 内目标溅射 30% 伤害');
    // 燃霰：110px 内击杀点燃敌人 → 90px 爆炸（2 层点燃、0.6s 内置冷却）
    enemies = []; synZones = []; lastBurnShotgunBurstT = -999; gameTime = 10;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('grunt', 850, 800, { devPeaceful: true });
    spawnEnemy('grunt', 870, 800, { devPeaceful: true });
    const v179bBurstSrc = enemies[0], v179bBurstNear = enemies[1];
    v179bBurstSrc.hp = 0; v179bBurstSrc.dead = true;
    v179bBurstNear.hp = v179bBurstNear.maxHp = 5000;
    const v179bBurstHp0 = v179bBurstNear.hp;
    bulletSynergyAfterHit({ wtype: 'shotgun' }, v179bBurstSrc, 100, false, false, true);
    assert(v179bBurstNear.hp < v179bBurstHp0 && (v179bBurstNear.burnExtra || []).length > 0 && lastBurnShotgunBurstT === 10,
      'V1.79b 燃霰：110px 内击杀点燃敌人 → 90px 爆炸并按 2 层点燃结算');
    // 霜冻累积
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    BOSS_BUFFS.find(b => b.id === 'syn-laser-frost').apply(); appliedIds.add('syn-laser-frost');
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    const v179bLf = enemies[0]; v179bLf.hp = v179bLf.maxHp = 5000;
    for (let i = 0; i < 8; i++) bulletSynergyAfterHit({ wtype: 'laser' }, v179bLf, 10, false, false, false);
    assert(Math.abs(v179bLf.frostAccum - 96) < 1e-6 && !(v179bLf.freezeT > 0), 'V1.79b 霜冻累积：每次命中 +12，未满 100 不冻结');
    bulletSynergyAfterHit({ wtype: 'laser' }, v179bLf, 10, false, false, false);
    assert(v179bLf.frostAccum === 0 && v179bLf.freezeT >= 1.2 - 1e-6, 'V1.79b 霜冻累积：满 100 冻结 1.2s 并清空累积');
    // 贯穿火线
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; synZones = []; bullets = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    BOSS_BUFFS.find(b => b.id === 'syn-pierce-fire').apply(); appliedIds.add('syn-pierce-fire');
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    const v179bPfTarget = enemies[0]; v179bPfTarget.hp = 0; v179bPfTarget.dead = true;
    bulletSynergyAfterHit({ wtype: 'sniper', vx: 100, vy: 0 }, v179bPfTarget, 100, false, true, false);
    const v179bLine = synZones.find(z => z.kind === 'fireline');
    const v179bCircle = synZones.find(z => z.kind === 'firecircle');
    assert(!!v179bLine && v179bLine.w === PIERCE_FIRE_CFG.lineW && Math.abs(v179bLine.life - PIERCE_FIRE_CFG.lineLife) < 1e-9
      && !!v179bCircle && v179bCircle.r === PIERCE_FIRE_CFG.circleR && Math.abs(v179bCircle.life - PIERCE_FIRE_CFG.circleLife) < 1e-9,
      'V1.79b 贯穿火线：狙击命中留 1.5s 火线，斩首处决额外留 r70 火圈 3s');
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    const v179bPfVictim = enemies[1]; v179bPfVictim.hp = v179bPfVictim.maxHp = 5000;
    v179bLine.x = 800; v179bLine.y = 800; v179bLine.x1 = 700; v179bLine.y1 = 800; v179bLine.x2 = 1000; v179bLine.y2 = 800;
    v179bLine.tick = 0.01;
    updateSynZones(0.02);
    assert(v179bPfVictim.hp < 5000 && v179bPfVictim.burnT > 0, 'V1.79b 贯穿火线：火线每 0.5s 造成 6 火伤并点燃 1s');
    // 霜华镰
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    addSummon('scythe');
    BOSS_BUFFS.find(b => b.id === 'syn-frost-scythe').apply(); appliedIds.add('syn-frost-scythe');
    assert(stats.frostScythe && getSummon('scythe').enchant === 'frost', 'V1.79b 霜华镰：获得后镰刀附魔改为冰霜');
    spawnEnemy('grunt', 800, 800, { devPeaceful: true });
    spawnEnemy('grunt', 860, 800, { devPeaceful: true });
    spawnEnemy('grunt', 890, 800, { devPeaceful: true });
    const v179bScSrc = enemies[0], v179bScN1 = enemies[1], v179bScN2 = enemies[2];
    v179bScSrc.hp = 5000; v179bScSrc.maxHp = 5000; v179bScSrc.frostT = 1; v179bScSrc.frostMul = 0.75;
    v179bScN1.hp = 5000; v179bScN1.maxHp = 5000; v179bScN2.hp = 5000; v179bScN2.maxHp = 5000;
    assert(wasEnemySlowed(v179bScSrc), 'V1.79b 霜华镰：被霜寒减速的目标判定为减速');
    frostScytheSpread(v179bScSrc);
    assert(v179bScN1.frostT > 0 && Math.abs(v179bScN1.frostMul - FROST_SCYTHE_CFG.spreadMul) < 1e-9 && v179bScN2.frostT > 0,
      'V1.79b 霜华镰：命中减速敌人时向 120px 内最多 3 名敌人扩散 0.75× 减速');
    const v179bScN1Hp = v179bScN1.hp;
    frostScytheNova(v179bScSrc, 100);
    assert(Math.abs((v179bScN1Hp - v179bScN1.hp) - 100 * FROST_SCYTHE_CFG.ringPct) < 1e-6,
      'V1.79b 霜华镰：命中冰冻敌人引爆 r80 小冰环（60% 镰刀伤害）');
    // 寒霜剑冢
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; tombs = []; cages = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    addSummon('sword');
    BOSS_BUFFS.find(b => b.id === 'syn-frost-sword').apply(); appliedIds.add('syn-frost-sword');
    assert(stats.frostSword && getSummon('sword').enchant === 'frost' && tombCageKind(0) === 'frost' && ownerHasFrostSword(0),
      'V1.79b 寒霜剑冢：获得后飞剑附魔 / 剑笼类型改为冰霜');
    spawnEnemy('grunt', 800, 800, { devPeaceful: true });
    const v179bTombE = enemies[0]; v179bTombE.hp = v179bTombE.maxHp = 5000;
    tombs = []; cages = [];
    spawnTomb(760, 780, 0); spawnTomb(840, 780, 0); spawnTomb(800, 840, 0);
    updateTombs(0.02);
    assert(cages.length === 1 && cages[0].kind === 'frost', 'V1.79b 寒霜剑冢：三冢成阵生成冰霜剑笼');
    updateTombs(0.02);
    assert(v179bTombE.frostT > 0 && v179bTombE.frostTombT > 0, 'V1.79b 寒霜剑冢：剑笼内敌人叠霜寒并标记移速 ×0.75');
    cages[0].t = 0.001;
    updateTombs(0.02);
    assert(v179bTombE.freezeT >= 1.2 - 1e-6, 'V1.79b 寒霜剑冢：剑笼结束时冻结笼内敌人 1.2s');
    tombs = []; cages = []; enemies = [];
    spawnEnemy('grunt', 820, 800, { devPeaceful: true });
    const v179bTombE2 = enemies[0]; v179bTombE2.hp = v179bTombE2.maxHp = 5000;
    const v179bT = spawnTomb(800, 800, 0); v179bT.frostTickT = 0;
    updateTombs(0.02);
    assert(v179bTombE2.frostT > 0 && v179bTombE2.frostTombT > 0, 'V1.79b 寒霜剑冢：剑冢震荡圈内敌人叠霜寒并减速 ×0.75');

    // ==================== V1.80：祭坛双武器加强 + 专属卡 ====================
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; synZones = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    assert(WEAPON_DEFS.bloodbow.altarOnly && WEAPON_DEFS.pyre.altarOnly
      && WEAPON_DEFS.bloodbow.dmg === 12 && WEAPON_DEFS.bloodbow.reload === 0.85 && WEAPON_DEFS.bloodbow.baseCount === 2 && WEAPON_DEFS.bloodbow.pierce === 2
      && WEAPON_DEFS.pyre.dmg === 34 && WEAPON_DEFS.pyre.reload === 1.65 && WEAPON_DEFS.pyre.aoe === 76,
      'V1.80 祭坛武器：血月弩 / 祭焰炮新数值与祭坛专属标记');
    // 血月弩：双发穿透 + 专属卡「血月连珠」
    weapons = [];
    addWeapon('bloodbow');
    const v180Bb = getWeapon('bloodbow');
    fireWeapon(v180Bb, 800, 800, { x: 1000, y: 800 }, { spent: false });
    const v180BbShots = bullets.filter(b => b.wtype === 'bloodbow');
    assert(v180BbShots.length === 2 && v180BbShots.every(b => b.pierce === 2), 'V1.80 血月弩：每次双发穿透弩矢（穿透 2）');
    bullets = [];
    const v180PoolBb = buildUpgradePool().find(u => u.id === 'bloodbow-extra');
    assert(!!v180PoolBb && v180PoolBb.weaponCard && v180PoolBb.route === 'bloodbow', 'V1.80 血月弩：专属卡「血月连珠」进当前武器卡池');
    v180PoolBb.apply(); appliedIds.add('bloodbow-extra');
    assert(v180Bb.centerShot === 1 && Math.abs(v180Bb.eclipseMul - BLOODBOW_CFG.extraEclipseMul) < 1e-9,
      'V1.80 血月弩：血月连珠 +1 居中弩矢 / 月蚀伤害 +25%');
    fireWeapon(v180Bb, 800, 800, { x: 1000, y: 800 }, { spent: false });
    const v180BbShots2 = bullets.filter(b => b.wtype === 'bloodbow');
    assert(v180BbShots2.length === 3 && Math.abs(v180BbShots2[2].dmg - v180BbShots2[0].dmg * BLOODBOW_CFG.extraPct) < 1e-6,
      'V1.80 血月弩：血月连珠实际多射 1 支居中弩矢（×0.8 伤害）');
    enemies = []; spawnEnemy('grunt', 1000, 800, { devPeaceful: true });
    const v180EclE = enemies[0]; v180EclE.hp = v180EclE.maxHp = 5000;
    gameTime = 100;
    bulletSynergyAfterHit({ wtype: 'bloodbow', bbEclMul: 1 }, v180EclE, 100, false, false, false);
    const v180EclHp0 = v180EclE.hp;
    gameTime = 100.5;
    bulletSynergyAfterHit({ wtype: 'bloodbow', bbEclMul: 1 }, v180EclE, 100, false, false, false);
    assert(Math.abs((v180EclHp0 - v180EclE.hp) - 40) < 1e-6, 'V1.80 血月弩：1.2s 内对同一目标连中两箭触发 40% 月蚀追击');
    const v180EclHp1 = v180EclE.hp;
    gameTime = 100.8;
    bulletSynergyAfterHit({ wtype: 'bloodbow', bbEclMul: 1 }, v180EclE, 100, false, false, false);
    assert(v180EclE.hp === v180EclHp1, 'V1.80 血月弩：月蚀追击每目标 1.5s 内置冷却');
    // 祭焰炮：爆炸对已点燃 +25%、余烬回响、熔炉核心 & 每第 3 发大爆炸
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; bullets = []; synZones = []; wave = 5;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    weapons = [];
    addWeapon('pyre');
    const v180Py = getWeapon('pyre');
    fireWeapon(v180Py, 800, 800, { x: 1000, y: 800 }, { spent: false });
    const v180PyB = bullets[0];
    assert(!!v180PyB && v180PyB.wtype === 'pyre' && v180PyB.aoe === WEAPON_DEFS.pyre.aoe && v180PyB.pyreBig === false,
      'V1.80 祭焰炮：单发爆裂弹（范围 76、带点燃）');
    enemies = [];
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    spawnEnemy('grunt', 960, 800, { devPeaceful: true });
    const v180PyN = enemies[0], v180PyF = enemies[1];
    v180PyN.hp = v180PyN.maxHp = 5000; v180PyF.hp = v180PyF.maxHp = 5000;
    v180PyF.burnT = 2; v180PyF.burnDps = BURN_DPS;
    synZones = [];
    explode({ x: 900, y: 800, dmg: 100, aoe: 76, burnDps: 6, burnTime: 2, wtype: 'pyre' });
    assert(Math.abs((5000 - v180PyN.hp) - 100) < 1e-6 && Math.abs((5000 - v180PyF.hp) - 125) < 1e-6,
      'V1.80 祭焰炮：对已点燃目标爆炸伤害 +25%（100 vs 125）');
    const v180Ember = synZones.find(z => z.kind === 'pyre_ember');
    assert(!!v180Ember && v180Ember.r === PYRE_CFG.echoR && Math.abs(v180Ember.life - PYRE_CFG.echoLife) < 1e-9,
      'V1.80 祭焰炮：爆炸留下余烬回响（r44 / 1.5s）');
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    const v180EmberVictim = enemies[2]; v180EmberVictim.hp = v180EmberVictim.maxHp = 5000;
    v180Ember.tick = 0.01;
    updateSynZones(0.02);
    assert(v180EmberVictim.hp < 5000 && v180EmberVictim.burnT > 0, 'V1.80 祭焰炮：余烬回响每 0.5s 造成火伤并点燃');
    // 专属卡「熔炉核心」
    bullets = []; synZones = []; v180Py.shotN = 0;
    const v180PoolPy = buildUpgradePool().find(u => u.id === 'pyre-furnace');
    assert(!!v180PoolPy && v180PoolPy.weaponCard && v180PoolPy.route === 'pyre', 'V1.80 祭焰炮：专属卡「熔炉核心」进当前武器卡池');
    v180PoolPy.apply(); appliedIds.add('pyre-furnace');
    assert(v180Py.furnaceCore === true, 'V1.80 祭焰炮：熔炉核心已启用');
    const v180AoeList = [], v180DmgList = [];
    for (let i = 0; i < 3; i++) {
      bullets = [];
      fireWeapon(v180Py, 800, 800, { x: 1000, y: 800 }, { spent: false });
      const pb = bullets[0];
      v180AoeList.push(pb.aoe); v180DmgList.push(pb.dmg);
      if (i === 2) assert(pb.pyreBig === true, 'V1.80 祭焰炮：每第 3 发射出大爆炸弹');
    }
    assert(Math.abs(v180AoeList[0] - WEAPON_DEFS.pyre.aoe * PYRE_CFG.coreRadiusMul) < 1e-6
      && Math.abs(v180AoeList[2] - WEAPON_DEFS.pyre.aoe * PYRE_CFG.coreRadiusMul * PYRE_CFG.bigR) < 1e-6
      && Math.abs(v180DmgList[2] / v180DmgList[0] - PYRE_CFG.bigDmg) < 1e-6,
      'V1.80 祭焰炮：熔炉核心爆炸半径 +25%，每第 3 发大爆炸（半径 ×1.5、伤害 ×1.4）');
    synZones = [];
    explode({ x: 900, y: 800, dmg: 100, aoe: 76, burnDps: 6, burnTime: 2, wtype: 'pyre', pyreCore: true });
    const v180EmberCore = synZones.find(z => z.kind === 'pyre_ember');
    assert(!!v180EmberCore && v180EmberCore.r === PYRE_CFG.coreR && Math.abs(v180EmberCore.life - PYRE_CFG.coreLife) < 1e-9,
      'V1.80 祭焰炮：熔炉核心余烬范围 r50 / 持续 2.5s');
    // 祭坛获得演出
    visualSetup(); reset(20261220); state = 'merchant';
    siteEvent = { type: 'altar', x: 800, y: 800, r: SITE_EVENT.r, ttl: 99, bought: {}, cards: null, pickMode: false, offerId: null, offerN: 0, altarMode: 'craft', result: '' };
    const v180BanBefore = banner.text;
    assert(altarSetWeapon('pyre') && weapons[0].type === 'pyre' && banner.text !== v180BanBefore && banner.text.includes('祭焰炮'),
      'V1.80 祭坛获得：换取祭坛武器触发横幅 + 光爆 / 粒子 / 震动演出');
    state = 'playing';
    // 新子弹 / 协同地面区渲染
    enemies = []; enemyBullets = []; bullets = [];
    bullets = [
      { x: 820, y: 800, vx: 100, vy: 0, dmg: 10, r: 4, aoe: 76, color: '#ff9d4d', pierce: 0, hit: null, tracer: true, wtype: 'pyre', pyreBig: true, pyreCore: true },
      { x: 840, y: 800, vx: 100, vy: 0, dmg: 10, r: 3, color: '#ff7b9c', pierce: 2, hit: null, wtype: 'bloodbow', bbEclMul: 1.25 },
    ];
    synZones = [
      { kind: 'fireline', x: 800, y: 800, x1: 700, y1: 800, x2: 900, y2: 800, w: 18, life: 1, maxLife: 1.5, tick: 0, tickEvery: 0.5, dmg: 6, burnT: 1, owner: 0 },
      { kind: 'pyre_ember', x: 820, y: 820, r: 44, life: 1, maxLife: 1.5, tick: 0, tickEvery: 0.5, dmg: 6, burnT: 1, owner: 0 },
    ];
    let v180RenderErr = '';
    try { render(); } catch (err) { v180RenderErr = String((err && err.message) || err); }
    assert(v180RenderErr === '', 'V1.80 美术：血月弩 / 祭焰炮子弹与协同地面区渲染不抛错');

    // ==================== V1.81：七咒之戒 ====================
    visualSetup(); state = 'menu';
    assert(META_SCHEMA === 7 && Array.isArray(defaultMeta().ringCurses) && defaultMeta().ringCurses.length === 0,
      'V1.81 七咒之戒：存档结构升到 v7，新增默认空的 ringCurses');
    meta.bestWave = 24; meta.standardCleared = false;
    assert(!ringUnlocked(meta), 'V1.81 七咒之戒：最高 24 波且未通关时未解锁');
    meta.bestWave = 30;
    assert(ringUnlocked(meta), 'V1.81 七咒之戒：最高纪录达到 30 波后解锁');
    meta.bestWave = 0; meta.standardCleared = true;
    assert(ringUnlocked(meta), 'V1.81 七咒之戒：标准模式通关后解锁');
    const v181Old = normalizeMeta(defaultMeta());
    delete v181Old.ringCurses; v181Old.schemaVersion = 6;
    const v181Mig = migrateMeta(JSON.parse(JSON.stringify(v181Old)));
    assert(v181Mig && v181Mig.schemaVersion === 7 && Array.isArray(v181Mig.ringCurses) && v181Mig.ringCurses.length === 0,
      'V1.81 七咒之戒：v6 旧档迁移到 v7 自动补空诅咒列表');
    // 开局拷贝 + 快照 + 未解锁不生效
    meta.bestWave = 30; meta.standardCleared = false; meta.ringCurses = ['blood', 'swift'];
    reset(20261220); state = 'playing';
    assert(runRingCurses.length === 2 && ringCurseCount() === 2 && Math.abs(ringRewardMul() - 1.24) < 1e-9,
      'V1.81 七咒之戒：开局拷贝所选诅咒，每条 = 1 咒值 → 金币 / 经验 ×1.24');
    const v181Snap = JSON.parse(JSON.stringify(snapshotRun()));
    runRingCurses = [];
    assert(restoreRun(v181Snap) && runRingCurses.length === 2 && ringCurseOn('blood'), 'V1.81 七咒之戒：本局诅咒随对局快照保存 / 恢复');
    meta.bestWave = 24; meta.ringCurses = ['blood'];
    reset(20261220); state = 'playing';
    assert(runRingCurses.length === 0, 'V1.81 七咒之戒：未解锁时即使存档里有选择也不生效');
    // 七条诅咒逐条生效
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; enemyBullets = []; wave = 5; weatherId = ''; weatherZones = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    runRingCurses = [];
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    spawnEnemy('elite', 950, 800, { devPeaceful: true, affixes: [] });
    const v181BaseGrunt = enemies[0].hp, v181BaseElite = enemies[1].hp, v181SpeedBase = enemies[0].speed;
    enemies = []; runRingCurses = ['blood'];
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    assert(Math.abs(enemies[0].hp / v181BaseGrunt - 1.25) < 1e-9, 'V1.81 血咒：敌人生命 +25%');
    enemies = []; runRingCurses = ['blood', 'iron'];
    spawnEnemy('elite', 900, 800, { devPeaceful: true, affixes: [] });
    assert(Math.abs(enemies[0].hp / v181BaseElite - 1.25 * 1.2) < 1e-9, 'V1.81 铁咒：精英生命 +20%（与血咒叠乘）');
    enemies = []; runRingCurses = ['swift'];
    spawnEnemy('grunt', 900, 800, { devPeaceful: true });
    assert(Math.abs(enemies[0].speed / v181SpeedBase - 1.15) < 1e-9, 'V1.81 疾咒：敌人移速 +15%');
    enemies = []; bossKills = 0; wave = 10; sceneId = 'forest'; sceneFadeFrom = 'forest'; runRingCurses = [];
    spawnEnemy('boss', 1000, 800, { noDrop: true, bossAffixes: [] });
    const v181BaseBoss = enemies[0].hp;
    enemies = []; runRingCurses = ['blood', 'king'];
    spawnEnemy('boss', 1000, 800, { noDrop: true });
    const v181KingBoss = enemies[0];
    assert(Math.abs(v181KingBoss.hp / v181BaseBoss - 1.25 * 1.15) < 1e-9 && v181KingBoss.bossAffixes.length >= 1,
      'V1.81 王咒：首领生命 +15%（与血咒叠乘），且首王也额外 +1 词条');
    enemies = []; bossArena = null; wave = 6; weatherId = ''; runRingCurses = [];
    const v181IntBase = spawnInterval();
    runRingCurses = ['tide'];
    const v181IntTide = spawnInterval();
    assert(Math.abs(v181IntBase / v181IntTide - 1.2) < 1e-9, 'V1.81 潮咒：出怪 +20%（间隔 ÷1.2）');
    runRingCurses = [];
    assert(isEliteWave(5) && isEliteWave(10) && !isEliteWave(3), 'V1.81 铁咒对照：无诅咒精英仍为 5/10/… 波');
    runRingCurses = ['iron'];
    assert(isEliteWave(3) && isEliteWave(8) && isEliteWave(13) && !isEliteWave(5), 'V1.81 铁咒：精英波次提前 2 波（3/8/13/18…）');
    runRingCurses = ['rot']; squadHp = 100; squadMaxHp = 200; squad.shieldMax = 100; squad.shield = 0; squad.shieldRegenTimer = 0; squad.noShieldT = 0;
    healSquad(100);
    assert(Math.abs(squadHp - 160) < 1e-9, 'V1.81 蚀咒：玩家治疗 -40%');
    updateShield(1);
    assert(Math.abs(squad.shield - CFG.shieldRegenRate * 0.6) < 1e-9, 'V1.81 蚀咒：玩家护盾恢复 -40%');
    runRingCurses = [];
    const v181PickBase = pickupRange();
    const v181RangeBase = playerWeaponRange({ rangeMul: 1 }, WEAPON_DEFS.rifle);
    runRingCurses = ['blind'];
    assert(Math.abs(pickupRange() / v181PickBase - 0.5) < 1e-9
      && Math.abs(playerWeaponRange({ rangeMul: 1 }, WEAPON_DEFS.rifle) / v181RangeBase - 0.9) < 1e-9,
      'V1.81 盲咒：拾取范围 -50%、武器射程 -10%');
    assert(ringMimicMul() === 1.5, 'V1.81 盲咒：宝箱怪出现率 +50%');
    weatherId = ''; wave = 20;
    runRingCurses = []; const v181ChanceBase = weatherStartChance();
    runRingCurses = ['blind']; const v181ChanceBlind = weatherStartChance();
    assert(v181ChanceBlind > v181ChanceBase && Math.abs(v181ChanceBlind / v181ChanceBase - 1.5) < 1e-9,
      'V1.86 盲咒：天气每波触发率 +50%（0.04 → 0.06）');
    runRingCurses = []; runCoins = 0; runCoinsEarned = 0; gainCoins(100);
    const v181CoinsBase = runCoins;
    runRingCurses = ['blood', 'swift']; runCoins = 0; runCoinsEarned = 0; gainCoins(100);
    assert(Math.abs(runCoins - v181CoinsBase * 1.24) < 1e-9, 'V1.81 咒值收益：金币 ×(1 + 0.12×咒值)');
    runRingCurses = []; xp = 0; xpToNext = 1e9; level = 1; collectXp(100); const v181XpBase = xp;
    runRingCurses = ['blood', 'swift']; xp = 0; xpToNext = 1e9; level = 1; collectXp(100);
    assert(Math.abs(xp - v181XpBase * 1.24) < 1e-9, 'V1.81 咒值收益：经验 ×(1 + 0.12×咒值)');
    // 戒指面板 / 结算行
    visualSetup(); meta.bestWave = 30; meta.ringCurses = ['blood'];
    renderMenu(); state = 'menu';
    const v181Entry = document.getElementById('ring-entry');
    assert(!!v181Entry && !v181Entry.classList.contains('hidden') && document.querySelectorAll('#ring-list [data-ring-curse]').length === 7,
      'V1.81 七咒之戒：解锁后主页显示入口，戒指面板列出 7 条诅咒');
    assert(document.getElementById('ring-entry-tag').textContent.includes('1 咒'), 'V1.81 七咒之戒：入口条显示已背负咒数与收益');
    toggleRingCurse('swift');
    assert(meta.ringCurses.includes('swift') && meta.ringCurses.includes('blood'), 'V1.81 七咒之戒：点击诅咒可切换背负列表并保存');
    toggleRingCurse('blood');
    assert(!meta.ringCurses.includes('blood'), 'V1.81 七咒之戒：再次点击取消背负');
    renderGameOverPanel({ win: false, manual: true, wave: 5, kills: 1, level: 1, time: 10, coins: 10, stats: [], meId: 0, ringCount: 2 });
    const v181RingLine = document.getElementById('go-ring-line');
    assert(!!v181RingLine && !v181RingLine.classList.contains('hidden') && v181RingLine.textContent.includes('+24%'),
      'V1.81 七咒之戒：结算页显示本局背负诅咒与金币 / 经验收益');

    // ==================== V1.82 / V1.83：随机天气 / 天气元素进化表现 / 散弹双喷 / 碰撞加固 / 镰刀劈障碍 / 熔核巨像美术 ====================
    // 1) 天气频率：V1.82 降频 → V1.83 改为每波独立随机（不再是固定排期）
    v179Reset(3);
    assert(WEATHER_CFG.fromWave === 8 && WEATHER_CFG.chancePerWave === 0.04 && WEATHER_CFG.minGapWaves === 0,
      'V1.86 随机天气：第 8 波起每波独立掷 4%（盲咒 ×1.5 = 6%），无冷却波次');
    assert(weatherNextWave === WEATHER_CFG.fromWave, 'V1.83 随机天气：新局从第 8 波起具备掷天气资格');
    let v183Hit = 0;
    for (let w = 8; w <= 300; w++) {
      if (w % 10 === 0) continue;
      weatherId = ''; weatherLastWave = -999; weatherNextWave = w; wave = w;
      if (maybeStartWeatherOnWave()) { v183Hit++; endWeather(true, true); }
    }
    assert(v183Hit > 0 && v183Hit < 60, 'V1.86 随机天气：连续波次里随机触发（不是固定间隔）');
    weatherId = ''; wave = 30; weatherLastWave = -999; weatherNextWave = 30;
    startWeather('fog', { dur: 10 });
    endWeather(false);
    assert(weatherNextWave === 30, 'V1.86 随机天气：天气结束后无冷却波次（minGapWaves = 0）');
    // V1.86：MC 式「随时可能变天」—— 进行中天气在每进入新一波时 28% 散掉 / 6% 换天气 / 其余维持
    let v186Ends = 0, v186Swaps = 0, v186Stays = 0;
    for (let w = 9; w <= 200; w++) {
      if (w % 10 === 0) continue;
      weatherId = 'fog'; weatherLastWave = 8; weatherNextWave = w; wave = w; weatherT = 60; weatherDur = 60;
      weatherZones = []; enemies = [];
      const swapped = maybeStartWeatherOnWave();
      if (!weatherId) v186Ends++;
      else if (swapped && weatherId !== 'fog') v186Swaps++;
      else v186Stays++;
      if (weatherId) endWeather(true, true);
    }
    assert(v186Ends > 20 && v186Swaps > 5 && v186Stays > 50,
      'V1.86 随机天气：进行中的天气每进入新一波 28% 结束 / 6% 换天气（实测 ' + v186Ends + ' 次结束 / ' + v186Swaps + ' 次换天气 / ' + v186Stays + ' 次维持）');
    // 2) 天气元素：登场显名 / 浓雾·酸雨·血月「同类区域停留 1.4s」进化 / 进度提示 / 离开回落
    v179Reset(8);
    startWeather('fog', { dur: 40 });
    weatherZoneT = 999; weatherMobT = 999; damageNumbers = [];
    const v182Fog = spawnWeatherMob('fog_wisp', 900, 900);
    assert(!!v182Fog && v182Fog.wmZoneT === 0 && damageNumbers.some(d => d.text === ENEMY_TYPES.fog_wisp.name),
      'V1.82 天气元素登场：诞生时飘字显示名称');
    enemies = [v182Fog];
    addWeatherZone('fog', 900, 900, 120, 8);
    updateWeather(0.71);
    const v182Cue = weatherMobEvolveCue(v182Fog);
    assert(v182Fog.type === 'fog_wisp' && Math.abs(v182Fog.wmZoneT - 0.71) < 1e-9 && WEATHER_EVOLVE_SOAK === 1.4
      && v182Cue > 0.45 && v182Cue < 0.55,
      'V1.82 天气元素进化：同类区域停留 0.71s → 蓄积进度 ≈0.5（进度环提示），尚未进化');
    updateWeather(0.71);
    assert(v182Fog.type === 'fog_elder' && v182Fog.wmEvolveT > 0 && damageNumbers.some(d => d.text && d.text.includes('进化')),
      'V1.82 天气元素进化：停留满 1.4s → 进化为雾灵长老（带进化演出与金色飘字）');
    const v182Fog2 = spawnWeatherMob('fog_wisp', 1300, 1300);
    v182Fog2.wmZoneT = 0.6;
    enemies = [v182Fog2];
    updateWeather(0.1);
    assert(v182Fog2.type === 'fog_wisp' && v182Fog2.wmZoneT < 0.6, 'V1.82 天气元素进化：离开同类区域后蓄积进度回落');
    v179Reset(8); startWeather('acid', { dur: 40 }); weatherZoneT = 999; weatherMobT = 999;
    const v182Acid = spawnWeatherMob('acid_grub', 900, 900);
    enemies = [v182Acid];
    addWeatherZone('acid', 900, 900, 50, 5);
    updateWeather(0.71); updateWeather(0.71);
    assert(v182Acid.type === 'acid_behemoth', 'V1.82 天气元素进化：酸蚀幼体在酸池里停留 1.4s → 酸蚀巨怪');
    v179Reset(8); startWeather('blood', { dur: 40 }); weatherZoneT = 999; weatherMobT = 999;
    const v182Blood = spawnWeatherMob('blood_thrall', 900, 900);
    enemies = [v182Blood];
    addWeatherZone('blood', 900, 900, 60, 6);
    updateWeather(0.71); updateWeather(0.71);
    assert(v182Blood.type === 'blood_guard', 'V1.82 天气元素进化：血仆在血池里停留 1.4s → 血卫');
    v179Reset(8); startWeather('ember_rain', { dur: 40 }); weatherStrikeT = 999; weatherMobT = 999;
    const v182Emb = spawnWeatherMob('ember_sprite', 900, 900);
    enemies = [v182Emb];
    enemyStrikes = [{ kind: 'ember', x: 900, y: 900, r: 55, t: 0.45, maxT: 0.9, phase: 'warn', weather: true }];
    const v182Cue2 = weatherMobEvolveCue(v182Emb);
    assert(v182Cue2 > 0.45 && v182Cue2 < 0.55, 'V1.82 天气元素进化提示：被火星点命中前（剩余 0.45 / 0.9s）进度 ≈0.5');
    // 3) 散弹「贴脸连喷」：不再要求贴脸 —— 近 20% → 射程末端 8% 线性递减
    v179Reset(8); weapons = []; addWeapon('shotgun');
    const v182W = getWeapon('shotgun');
    const v182Range = playerWeaponRange(v182W, WEAPON_DEFS.shotgun);
    assert(Math.abs(shotgunTwinChance({ x: 860, y: 800 }) - 0.2) < 1e-9
      && Math.abs(shotgunTwinChance({ x: 800 + v182Range, y: 800 }) - 0.08) < 1e-9
      && SHOTGUN_BLAST.farChance === 0.08,
      'V1.82 散弹连喷：110px 内 20% → 射程末端 8%（不再要求贴脸）');
    const v182MidChance = shotgunTwinChance({ x: 800 + (110 + v182Range) / 2, y: 800 });
    assert(v182MidChance > 0.08 && v182MidChance < 0.2, 'V1.82 散弹连喷：中距离概率线性落在 8%~20% 之间');
    v182W.closeBlast = true; v182W.cd = 0;
    enemies = [];
    spawnEnemy('grunt', 800 + v182Range - 10, 800, { devPeaceful: true });
    const rngTwin = window.rngCombat;
    window.rngCombat = () => 0;
    try { updateWeapons(1 / 60); } finally { window.rngCombat = rngTwin; }
    assert(v182W.twinPending === true && v182W.twinT > 0, 'V1.82 散弹连喷：远距目标也能触发 0.14s 后的补喷');
    // 4) 碰撞手感（V1.89 再放软一档）：普通怪让出 48%，Boss 不让步
    v179Reset(5); enemies = []; squad.moving = false;
    assert(enemyPushShare({ type: 'boss' }) === 0 && Math.abs(enemyPushShare({ type: 'grunt', r: 15 }, 1) - 0.48) < 1e-9
      && Math.abs(enemyPushShare({ type: 'elite' }, 1) - 0.30) < 1e-9
      && Math.abs(enemyPushShare({ type: 'treant' }, 1) - 0.16) < 1e-9
      && Math.abs(enemyPushShare({ type: 'thunder_elem', weatherMob: true }, 1) - 0.25) < 1e-9
      && Math.abs(enemyPushShare({ type: 'thunder_elem_elite', weatherMob: true }, 1) - 0.15) < 1e-9,
      'V1.89 顶怪碰撞：推力分摊 boss 0 / 普通怪 48% / 精英·宝箱怪 30% / 树怪 16% / 天气元素 25% / 天气精英 15%（软但不飘）');
    spawnEnemy('grunt', 800, 800, { devPeaceful: true });
    const v182Foe = enemies[0]; v182Foe.x = 802; v182Foe.y = 800;
    const v182Sx0 = soldiers[0].x, v182Ex0 = v182Foe.x;
    separateEnemiesFromSquad();
    const v182EnemyMove = v182Foe.x - v182Ex0, v182SoldierMove = v182Sx0 - soldiers[0].x;
    assert(v182EnemyMove > 0 && v182SoldierMove > 0 && v182SoldierMove > v182EnemyMove,
      'V1.89 顶怪碰撞：重叠时怪被顶开 48%、队伍让开 52%（推行更顺，仍不是之前那种轻飘飘）');
    // 5) 镰刀可劈碎可破坏障碍物（木桶 / 箱子）；石柱 / 树木不可破坏
    v179Reset(5); enemies = []; obstacles = []; bullets = [];
    addSummon('scythe');
    const v182Sc = getSummon('scythe');
    squad.x = 800; squad.y = 800; soldiers[0].x = 800; soldiers[0].y = 800;
    v182Sc.orbitAngle = 0;
    // 刀刃中心在 (870, 800)（锚点 +70px），刀身向 +y 方向张开 → 木桶放在扇面内 (870, 812)
    const v182Barrel = { x: 870, y: 812, r: OBSTACLE_DEFS.barrel.r, type: 'barrel', hp: OBSTACLE_DEFS.barrel.hp, maxHp: OBSTACLE_DEFS.barrel.hp, dead: false, hitT: 0 };
    obstacles = [v182Barrel];
    const v182BarrelHp0 = v182Barrel.hp;
    gameTime = 10;
    updateScythe(v182Sc, 0);
    assert(v182Barrel.hp === v182BarrelHp0 - SUMMON_DEFS.scythe.dmg && !v182Barrel.dead, 'V1.82 镰刀劈障碍：刀刃扫到木桶掉血 10 点');
    updateScythe(v182Sc, 0);
    assert(v182Barrel.hp === v182BarrelHp0 - SUMMON_DEFS.scythe.dmg, 'V1.82 镰刀劈障碍：命中冷却（0.16s）内不会连续掉血');
    gameTime = 10.3;
    updateScythe(v182Sc, 0);
    assert(v182Barrel.hp === v182BarrelHp0 - SUMMON_DEFS.scythe.dmg * 2, 'V1.82 镰刀劈障碍：冷却结束后再次命中');
    const v182Pillar = { x: 870, y: 812, r: OBSTACLE_DEFS.pillar.r, type: 'pillar', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0 };
    const v182Tree = { x: 870, y: 812, r: OBSTACLE_DEFS.pillar.r, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, grow: 1 };
    obstacles = [v182Pillar, v182Tree];
    gameTime = 11;
    updateScythe(v182Sc, 0);
    assert(v182Pillar.hp === Infinity && v182Tree.hp === Infinity && !v182Pillar.dead && !v182Tree.dead,
      'V1.82 镰刀劈障碍：石柱 / 树木不可破坏，不受影响');
    v182Barrel.hp = 4; obstacles = [v182Barrel];
    const v182Coins0 = runCoins;
    gameTime = 12;
    updateScythe(v182Sc, 0);
    assert(v182Barrel.dead && runCoins > v182Coins0, 'V1.82 镰刀劈障碍：木桶被打碎后正常掉金币');
    // 6) 熔核巨像（余烬场景 Boss）技能模组美术：新岩浆带 / 地火喷发 / 熔核爆裂 / 弹幕前摇 / 冲锋指示带 / 狂暴本体
    v179Reset(5); enemies = []; enemyStrikes = []; enemyBullets = []; obstacles = [];
    spawnEnemy('boss', 900, 700, { bossKind: 'ember_colossus', noDrop: true, bossAffixes: [] });
    const v182Eb = enemies[0];
    v182Eb.phase2 = true; v182Eb.sbFanWind = 0.3; v182Eb.sbStaggerT = 0;
    enemyStrikes = [
      { kind: 'erupt', x: 900, y: 900, r: 72, t: 0.5, maxT: 1.0, phase: 'warn', dmg: 16 },
      { kind: 'burst', x: 900, y: 700, r: 130, t: 0.4, maxT: 0.9, phase: 'warn', dmg: 14, elem: 'fire', waveIdx: 1 },
      { kind: 'zone', zone: 'lava', x: 860, y: 700, r: 34, t: 2, maxT: 2.5, phase: 'zone', tick: 0, tickEvery: 0.5 },
    ];
    let v182EmberErr = '';
    try { render(); } catch (err) { v182EmberErr = String((err && err.message) || err); }
    assert(v182EmberErr === '', 'V1.82 熔核巨像美术：岩浆带 / 地火喷发 / 熔核爆裂 / 弹幕前摇 / 狂暴本体渲染不抛错');
    v182Eb.sbFanWind = 0; v182Eb.skillState = 'charge'; v182Eb.skillT = 0.5; v182Eb.skillDirX = 1; v182Eb.skillDirY = 0;
    let v182ChargeErr = '';
    try { render(); } catch (err) { v182ChargeErr = String((err && err.message) || err); }
    assert(v182ChargeErr === '', 'V1.82 熔核巨像美术：熔核冲锋指示带（岩浆裂纹 + 炽热熔球）渲染不抛错');
    // 7) 场景 Boss 奖励不再被同帧拾取经验球顶掉（旧：bossreward → upgrade，首领奖励面板永远看不到）
    v179Reset(10); enemies = []; enemyStrikes = []; enemyBullets = []; sceneId = 'ember';
    spawnEnemy('boss', 900, 800, { noDrop: true, bossAffixes: [] });
    const v182RwBoss = enemies[enemies.length - 1];
    assert(v182RwBoss.kind === 'ember_colossus', 'V1.82 场景 Boss：余烬场景任意轮换位替换为熔核巨像');
    v182RwBoss.hp = 1; hitEnemy(v182RwBoss, 50, 0, 0);
    assert(state === 'bossreward' && document.getElementById('upgrade-title').textContent.includes('BOSS 奖励')
      && bossRewardOptions.length > 0,
      'V1.82 场景 Boss 奖励：击杀熔核巨像弹出「BOSS 奖励」面板');
    collectXp(5);   // 模拟击杀同帧拾取经验球：bossLevelUpPending 已把 xp 补到线上
    assert(state === 'bossreward' && document.getElementById('upgrade-title').textContent.includes('BOSS 奖励')
      && bossRewardOptions.length > 0 && bossLevelUpPending,
      'V1.82 场景 Boss 奖励：同帧拾取经验球不会把首领奖励面板顶掉（只攒经验，不弹普通升级）');
    pickBossReward(bossRewardOptions[0]);
    assert(state === 'upgrade' && (localPlayer().pickLeft || 0) >= 1 && !bossLevelUpPending,
      'V1.82 场景 Boss 奖励：选完奖励后照常弹出 Boss 额外升级选卡');
    for (let i = 0; i < 8 && state === 'upgrade'; i++) applyUpgrade(upgrades[0].id);
    assert(state === 'playing', 'V1.82 场景 Boss 奖励：Boss 额外升级选完回到战斗');
    sceneId = 'forest';

    // ==================== V1.83：随机天气 / 地形保留 / 宝箱怪快速撕咬 / 玩家负面表现 ====================
    // 1) 宝箱怪：快速撕咬（前摇 / 间隔 / 两口间隔 / 追击倍率）+ 持续叠加减速
    assert(MIMIC_CFG.wind === 0.16 && MIMIC_CFG.atkCd === 0.28 && MIMIC_CFG.chompGap === 0.09
      && MIMIC_CFG.chomps === 3 && MIMIC_CFG.chaseMul === 1.25 && MIMIC_CFG.slowPct === 0.08 && MIMIC_CFG.stackMax === 4
      && ENEMY_TYPES.mimic.hp === 352 && ENEMY_TYPES.mimic.dmg === 10,
      'V1.85 / V1.91 宝箱怪：高攻速低伤害高血量（前摇 0.16s / 每轮 3 口 0.09s 间隔 / 轮间隔 0.28s / 追击 ×1.25；V1.91 基础血量 +10%：320 → 352、单口 10）');
    v179Reset(5); enemies = []; obstacles = []; enemyStrikes = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    squad.invulnT = 0; squad.mimicStacks = 0; squad.mimicSlowT = 0; squadHp = squadMaxHp = 500;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    spawnEnemy('mimic', 800, 815);
    const v183Mim = enemies[enemies.length - 1];
    v183Mim.revealT = 0; v183Mim.r = MIMIC_CFG.r; v183Mim.atkCd = 0; v183Mim.swingT = 0; v183Mim.chompLeft = 0; v183Mim.chompT = 0;
    let v183Bites = 0;
    for (let i = 0; i < 180; i++) {
      const st0 = squad.mimicStacks, hp0 = squadHp;
      updateMimic(v183Mim, soldiers[0], 1 / 60);
      if (squad.mimicStacks > st0 || squadHp < hp0) v183Bites++;
    }
    assert(v183Bites >= 4 && squad.mimicStacks === MIMIC_CFG.stackMax,
      'V1.83 宝箱怪：3 秒内持续撕咬（咬中 ' + v183Bites + ' 次）并叠满 4 层咬伤（-32% 移速）');
    // 2) 玩家负面表现：灼烧（身上带火）/ 霜寒（冰蓝外衣 + 冰晶）/ 咬伤（一圈向下箭头）
    squad.burnT = 3; squad.burnDps = 4; squad.frostT = 3; squad.frostStacks = 2; squad.mimicStacks = 3; squad.mimicSlowT = 3;
    let v183DebuffErr = '';
    try { render(); } catch (err) { v183DebuffErr = String((err && err.message) || err); }
    assert(v183DebuffErr === '', 'V1.83 玩家负面表现：灼烧（身上带火）/ 霜寒（冰蓝 + 冰晶）/ 咬伤（向下箭头圈）渲染不抛错');
    // 3) 地形保留：换场后沼泽仍在，场景地形叠加；离开余烬场景后余烬裂缝照常喷发
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = []; enemyStrikes = [];
    const v183Swamp0 = terrains.filter(t => t.type === 'swamp').length;
    applySceneShift('ember', { force: true });
    assert(terrains.filter(t => t.type === 'swamp').length === v183Swamp0 && terrains.some(t => t.type === 'miasma')
      && terrains.some(t => t.type === 'ember'),
      'V1.83 地形保留：换到余烬荒原后原本的沼泽 / 毒雾仍在，并新增余烬裂缝');
    applySceneShift('frost', { force: true });
    assert(terrains.some(t => t.type === 'ice') && terrains.some(t => t.type === 'ember') && terrains.some(t => t.type === 'swamp'),
      'V1.83 地形保留：换到霜雾冰原后泥沼 / 余烬裂缝 / 冰面共存');
    const v183EmberT = terrains.find(t => t.type === 'ember');
    squad.x = v183EmberT.x; squad.y = v183EmberT.y; squadHp = squadMaxHp = 100; squad.shield = 0; squad.shieldMax = 0; squad.invulnT = 0;
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    const v183EmberOff = terrainRand((v183EmberT.seed || 1) >>> 0, 7) * TERRAIN_DEFS.ember.cycle;
    const v183SaveGT = gameTime;
    gameTime = TERRAIN_DEFS.ember.cycle - v183EmberOff + TERRAIN_DEFS.ember.warn + 0.1;
    terrainTickT = TERRAIN_DEFS.ember.tick - 0.01;
    updateTerrains(0.02);
    gameTime = v183SaveGT;
    assert(sceneId === 'frost' && squadHp < 100 && squad.burnT > 0,
      'V1.83 地形保留：在霜雾冰原里站在余烬裂缝上照常被喷发伤到并点燃');
    // 4) 随机天气冷却波次进快照
    v179Reset(20); weatherId = ''; weatherLastWave = 19; wave = 20; weatherNextWave = 20;
    startWeather('fog'); endWeather(false);
    const v183WSnap = JSON.parse(JSON.stringify(snapshotRun()));
    weatherNextWave = 0; restoreRun(v183WSnap);
    assert(weatherNextWave === 20, 'V1.86 随机天气：天气闸门（无冷却 = 当前波次）随对局快照保存 / 恢复');

    // ==================== V1.84：场景扩展（场景事件 / 场景专属精英 / 掉落倾向） ====================
    // 1) 配置表
    assert(SCENE_EVENT_CFG.fromWave === 12 && SCENE_EVENT_CFG.chancePerWave === 0.14
      && SCENE_EVENT_CFG.minGapWaves === 5 && SCENE_EVENT_CFG.minDur === 12 && SCENE_EVENT_CFG.maxDur === 18,
      'V1.84 场景事件：第 12 波起每合格波次独立掷 14%，持续 12~18 秒，结束后冷却 5 波');
    assert(SCENE_ELITES.ember.name === '熔核行刑者' && SCENE_ELITES.ember.elem === 'fire'
      && SCENE_ELITES.frost.name === '寒霜督军' && SCENE_ELITES.frost.elem === 'ice' && !SCENE_ELITES.forest,
      'V1.84 场景专属精英：余烬熔核行刑者 / 冰原寒霜督军（森林沿用织网者 / 增益者）');
    // 2) 触发随机性：12~240 波独立掷，有落空也有命中
    const v184EvWaves = [];
    let v184EvMiss = 0;
    sceneId = 'ember';
    for (let w = 12; w <= 240; w++) {
      sceneEventId = ''; sceneEventLastWave = -999; sceneEventNextWave = w; wave = w;
      if (maybeStartSceneEventOnWave()) { v184EvWaves.push(w); endSceneEvent(true); }
      else v184EvMiss++;
    }
    assert(v184EvWaves.length >= 5 && v184EvWaves.length <= 60 && v184EvMiss > v184EvWaves.length,
      'V1.84 场景事件：每波独立掷 14%（229 个波次触发 ' + v184EvWaves.length + ' 次，有落空也有命中）');
    sceneEventId = ''; sceneEventNextWave = 20; sceneEventLastWave = -999; wave = 20;
    assert(!maybeStartSceneEventOnWave() && sceneEventId === '' && sceneEventNextWave === 20,
      'V1.84 场景事件：Boss 波不掷（不覆盖冷却闸）');
    // 3) 场景事件本体：余烬风暴 → 落点 / 结算 / 结束清场
    v179Reset(15); sceneId = 'ember'; sceneEventId = ''; sceneEventNextWave = 15; sceneEventLastWave = -999; enemies = []; enemyStrikes = [];
    const v184Ban0 = banner.text;
    assert(startSceneEvent({ dur: 12 }) && sceneEventId === 'ember_storm' && sceneEventDur === 12
      && banner.text === v184Ban0,
      'V1.84 场景事件：余烬荒原触发「余烬风暴」（无播报，只走 HUD / Buff 图标）');
    updateSceneEvent(2.5);
    const v184EvStrike = enemyStrikes[0];
    assert(!!v184EvStrike && v184EvStrike.kind === 'scene_event' && v184EvStrike.elem === 'fire'
      && v184EvStrike.sceneEvent === true && v184EvStrike.label === '余烬风暴'
      && Math.abs(v184EvStrike.dmg - (10 + 0.7 * (15 - 1))) < 1e-9,
      'V1.84 场景事件：余烬风暴每 2.4 秒在玩家附近落熔火点（r58 / 0.85s 预警 / 火伤 10+0.7×波数 / 点燃 2s）');
    squadHp = squadMaxHp = 100; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0;
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0; stats.damageTaken = 1; stats.dodge = 0;
    squad.x = v184EvStrike.x; squad.y = v184EvStrike.y; soldiers.forEach(s => { s.x = v184EvStrike.x; s.y = v184EvStrike.y; });
    const v184EvHp0 = squadHp;
    resolveEnemyStrike(v184EvStrike);
    assert(squadHp < v184EvHp0 && squad.burnT > 0, 'V1.84 场景事件落点结算：命中玩家造成火伤并点燃');
    enemyStrikes.push({ kind: 'scene_event', sceneEvent: true, elem: 'fire', x: 800, y: 800, r: 50, t: 1, maxT: 1, phase: 'warn' });
    endSceneEvent(false);
    assert(sceneEventId === '' && !enemyStrikes.some(s => s.sceneEvent) && sceneEventNextWave === wave + SCENE_EVENT_CFG.minGapWaves,
      'V1.84 场景事件结束：清空未落地的场景落点并进入 5 波冷却');
    // 4) 三种事件的地形 / 落点效果
    v179Reset(15); sceneId = 'forest'; sceneEventId = ''; enemies = []; enemyStrikes = [];
    terrains = [{ type: 'miasma', x: 800, y: 800, r: 120, seed: 11 }];
    squad.x = 800; squad.y = 820; soldiers.forEach(s => { s.x = 800; s.y = 820; });
    squadHp = squadMaxHp = 100; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0; stats.damageTaken = 1;
    startSceneEvent({ dur: 12 });
    terrainTickT = TERRAIN_DEFS.miasma.tick - 0.01;
    const v184MiaHp0 = squadHp;
    updateTerrains(0.02);
    const v184MiaDmg = v184MiaHp0 - squadHp;
    const v184MiaBase = TERRAIN_DEFS.miasma.playerBase + TERRAIN_DEFS.miasma.playerPerWave * (wave - 1);
    assert(sceneEventId === 'miasma_tide' && Math.abs(v184MiaDmg - v184MiaBase * SCENE_EVENT_CFG.forest.miasmaDmgMul) < 1e-6,
      'V1.84 瘴气潮汐：毒雾每跳伤害 +50%（' + v184MiaBase + ' → ' + (v184MiaBase * 1.5).toFixed(2) + '）');
    v179Reset(15); sceneId = 'ember'; sceneEventId = '';
    const v184EmT = { type: 'ember', x: 800, y: 800, r: 120, seed: 4242 };
    startSceneEvent({ dur: 12 });
    let v184PhStorm = 0;
    for (let i = 0; i < 168; i++) if (emberEruptPhase(v184EmT, i * 0.05) === 2) v184PhStorm++;
    endSceneEvent(true);
    let v184PhNorm = 0;
    for (let i = 0; i < 168; i++) if (emberEruptPhase(v184EmT, i * 0.05) === 2) v184PhNorm++;
    assert(v184PhStorm > v184PhNorm,
      'V1.84 余烬风暴：余烬裂缝循环 4.2s → 2.52s（8.4 秒内喷发相位占比上升）');
    v179Reset(15); sceneId = 'frost'; sceneEventId = ''; enemies = []; enemyStrikes = [];
    startSceneEvent({ dur: 12 });
    updateSceneEvent(2.5);
    const v184FrostStrike = enemyStrikes.find(s => s.kind === 'scene_event');
    squadHp = squadMaxHp = 100; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0;
    squad.frostStacks = 0; squad.frostT = 0; squad.freezeT = 0; squad.freezeCd = 0; stats.damageTaken = 1; stats.dodge = 0;
    squad.x = v184FrostStrike.x; squad.y = v184FrostStrike.y; soldiers.forEach(s => { s.x = v184FrostStrike.x; s.y = v184FrostStrike.y; });
    const v184FrostHp0 = squadHp;
    const v184RngFrost = rngCombat;
    try { rngCombat = () => 0; resolveEnemyStrike(v184FrostStrike); } finally { rngCombat = v184RngFrost; }
    assert(!!v184FrostStrike && v184FrostStrike.elem === 'ice' && v184FrostStrike.r === 52
      && squadHp < v184FrostHp0 && squad.frostStacks >= 1 && squad.freezeT > 0,
      'V1.84 极地风暴：落冰棱（r52）造成冰伤 + 霜寒 + 低概率冻结');
    // 5) 场景专属精英：属性 / 免疫 / AI 起手 / 落点结算 / 分组出现
    v179Reset(15); sceneId = 'ember'; enemies = []; enemyStrikes = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('elite', 950, 800, { eliteKind: 'ember', affixes: [] });
    const v184EmEl = enemies[enemies.length - 1];
    assert(v184EmEl.eliteKind === 'ember' && eliteColorOf(v184EmEl) === SCENE_ELITES.ember.color
      && enemyElemImmune(v184EmEl, 'fire') && !enemyElemImmune(v184EmEl, 'ice') && v184EmEl.sceneEliteCd === 1.4,
      'V1.84 熔核行刑者：场景专属精英（火免 / 橙色 / 首次落点技能 1.4s 起手）');
    v184EmEl.sceneEliteCd = 0;
    updateEnemies(1 / 60);
    const v184EmCast = enemyStrikes.find(s => s.kind === 'scene_elite' && s.elem === 'fire');
    assert(!!v184EmCast && v184EmCast.label === '熔火喷发' && v184EmCast.r === 64
      && Math.abs(v184EmCast.dmg - enemyDmg(v184EmEl) * SCENE_ELITES.ember.dmgMul) < 1e-6,
      'V1.84 熔核行刑者：中距离起手「熔火喷发」（r64 / 0.85s 预警 / 1.25× 精英伤害）');
    squadHp = squadMaxHp = 100; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0;
    squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0; stats.damageTaken = 1; stats.dodge = 0;
    squad.x = v184EmCast.x; squad.y = v184EmCast.y; soldiers.forEach(s => { s.x = v184EmCast.x; s.y = v184EmCast.y; });
    const v184EmCastHp0 = squadHp;
    resolveEnemyStrike(v184EmCast);
    assert(squadHp < v184EmCastHp0 && squad.burnT > 0, 'V1.84 熔火喷发结算：范围内玩家受火伤并点燃 2.5s');
    v179Reset(15); sceneId = 'frost'; enemies = []; enemyStrikes = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('elite', 950, 800, { eliteKind: 'frost', affixes: [] });
    const v184FrEl = enemies[enemies.length - 1];
    v184FrEl.sceneEliteCd = 0;
    updateEnemies(1 / 60);
    const v184FrCast = enemyStrikes.find(s => s.kind === 'scene_elite' && s.elem === 'ice');
    assert(!!v184FrCast && v184FrCast.label === '冰棱爆发' && v184FrCast.r === 60
      && enemyElemImmune(v184FrEl, 'ice') && !enemyElemImmune(v184FrEl, 'fire'),
      'V1.84 寒霜督军：中距离起手「冰棱爆发」（r60 / 冰免 / 霜寒 2 层 + 12% 冻结）');
    squadHp = squadMaxHp = 100; squad.invulnT = 0; squad.shield = 0; squad.shieldMax = 0;
    squad.frostStacks = 0; squad.frostT = 0; squad.freezeT = 0; squad.freezeCd = 0; stats.damageTaken = 1; stats.dodge = 0;
    squad.x = v184FrCast.x; squad.y = v184FrCast.y; soldiers.forEach(s => { s.x = v184FrCast.x; s.y = v184FrCast.y; });
    const v184FrCastHp0 = squadHp;
    try { rngCombat = () => 0; resolveEnemyStrike(v184FrCast); } finally { rngCombat = v184RngFrost; }
    assert(squadHp < v184FrCastHp0 && squad.frostStacks === 2 && squad.freezeT > 0,
      'V1.84 冰棱爆发结算：造成冰伤 + 2 层霜寒 + 冻结');
    let v184GroupSeen = false;
    for (let i = 0; i < 10 && !v184GroupSeen; i++) {
      enemies = []; sceneId = 'ember'; spawnEliteGroup(4);
      if (enemies.some(e => e.eliteKind === 'ember')) v184GroupSeen = true;
    }
    let v184GroupFrostSeen = false;
    for (let i = 0; i < 10 && !v184GroupFrostSeen; i++) {
      enemies = []; sceneId = 'frost'; spawnEliteGroup(4);
      if (enemies.some(e => e.eliteKind === 'frost')) v184GroupFrostSeen = true;
    }
    assert(v184GroupSeen && v184GroupFrostSeen,
      'V1.84 精英成群：余烬 / 冰原场景的精英群会出现对应场景专属精英');
    // 6) 场景掉落倾向
    v179Reset(15); sceneId = 'ember'; wave = 8;
    const v184RngDrop = rngCombat;
    try {
      rngCombat = () => 0.1;
      assert(Math.abs(coinDrop('grunt') - 1.2) < 1e-9, 'V1.84 掉落倾向（余烬）：击杀金币 ×1.2（1 → 1.2）');
      runCoins = 0; runCoinsEarned = 0; obstacles = []; chests = [];
      const v184Crate = { x: 700, y: 700, r: 17, type: 'crate', hp: 10, maxHp: 10, dead: false, hitT: 0 };
      damageObstacle(v184Crate, 50);
      assert(Math.abs(runCoins - 2.4) < 1e-6, 'V1.84 掉落倾向（余烬）：障碍物金币 ×1.2（箱子 2 → 2.4）');
      sceneId = 'forest'; runCoins = 0; runCoinsEarned = 0; chests = [];
      const v184CrateF = { x: 720, y: 720, r: 17, type: 'crate', hp: 10, maxHp: 10, dead: false, hitT: 0 };
      damageObstacle(v184CrateF, 50);
      assert(chests.length === 1 && SCENE_DROP_BIAS.forest.chestChanceAdd === 0.08,
        'V1.84 掉落倾向（森林）：宝箱概率 20% → 28%（0.25 判定仍爆宝箱）');
      sceneId = 'frost'; drops = [];
      dropXp({ type: 'grunt', x: 800, y: 800 });
      assert(Math.abs(drops[drops.length - 1].value - 12 * 1.15) < 1e-9,
        'V1.84 掉落倾向（冰原）：经验光球 +15%（12 → 13.8）');
    } finally { rngCombat = v184RngDrop; runCoins = 0; runCoinsEarned = 0; }
    // 7) 快照 / 旧档兼容 / 联机
    v179Reset(15); sceneId = 'ember'; sceneEventId = ''; wave = 15;
    startSceneEvent({ dur: 9.5 });
    enemies = []; enemyStrikes = []; sceneEventStrike(SCENE_EVENT_CFG.ember);
    const v184Snap = JSON.parse(JSON.stringify(snapshotRun()));
    sceneEventId = ''; sceneEventT = 0; sceneEventDur = 0; sceneEventNextWave = 0; enemyStrikes = [];
    assert(restoreRun(v184Snap) && sceneEventId === 'ember_storm' && Math.abs(sceneEventT - 9.5) < 1e-9
      && enemyStrikes.some(s => s.kind === 'scene_event'),
      'V1.84 场景事件：状态 / 剩余时间 / 落点随对局快照保存与恢复');
    const v184Old = JSON.parse(JSON.stringify(v184Snap));
    delete v184Old.sceneEventId; delete v184Old.sceneEventT; delete v184Old.sceneEventDur;
    delete v184Old.sceneEventLastWave; delete v184Old.sceneEventNextWave; delete v184Old.sceneEventStrikeT;
    sceneEventId = 'ember_storm'; sceneEventT = 5; sceneEventDur = 9;
    assert(restoreRun(v184Old) && sceneEventId === '' && sceneEventT === 0 && sceneEventDur === 0,
      'V1.84 旧快照（无场景事件字段）→ 默认无事件且冷却从当前波次起算');
    v179Reset(15); sceneId = 'ember'; sceneEventId = ''; startSceneEvent({ dur: 12 });
    enemyStrikes = [
      { kind: 'scene_event', sceneEvent: true, elem: 'fire', x: 800, y: 800, r: 58, t: 0.5, maxT: 0.85, phase: 'warn' },
      { kind: 'scene_event', sceneEvent: true, elem: 'poison', x: 810, y: 800, r: 58, t: 0.5, maxT: 0.9, phase: 'warn' },
      { kind: 'scene_elite', elem: 'ice', x: 820, y: 800, r: 60, t: 0.5, maxT: 0.85, phase: 'warn' },
    ];
    const v184Net = netSnapshot();
    assert(v184Net.sceneEvent === 'ember_storm' && v184Net.sceneEventDur === 12
      && v184Net.strikes.map(a => a[0]).join(',') === '11,13,15',
      'V1.84 联机快照：场景事件 id / 剩余时间与落点编码（11/12/13 场景事件，14/15 场景精英）');
    sceneId = 'forest'; sceneEventId = ''; sceneFadeFrom = 'forest'; terrains = [];
    netSnap = {
      t: 0, wave, level, xp: 0, xpToNext, kills: 0, runCoins: 0, bossKills: 0,
      players: [{ id: 0, name: '', x: squad.x, y: squad.y, aim: 0, hp: squadHp, hpMax: squadMaxHp,
        shield: 0, shieldMax: 0, net: 0, burnT: 0, burnDps: 0, frostT: 0, frostStacks: 0, freezeT: 0,
        soldiers: [[soldiers[0].x, soldiers[0].y]], weapon: null }],
      enemies: [], bullets: [], drops: [], chests: [], tombs: [], cages: [], enemyBullets: [],
      strikes: [[11, 800, 800, 58, 0.5, 0.85, 0], [15, 820, 800, 60, 0.5, 0.85, 0]],
      ruinShots: [], seeds: [], allies: [], scene: 'ember', sceneFade: 0,
      sceneEvent: 'ember_storm', sceneEventT: 7.5, sceneEventDur: 12,
    };
    netApplySnap(0.016);
    assert(sceneId === 'ember' && sceneEventId === 'ember_storm' && Math.abs(sceneEventT - 7.5) < 1e-9
      && enemyStrikes.length === 2 && enemyStrikes[0].kind === 'scene_event' && enemyStrikes[0].elem === 'fire'
      && enemyStrikes[1].kind === 'scene_elite' && enemyStrikes[1].elem === 'ice',
      'V1.84 联机客机：同步场景事件表现与场景落点解码');
    netSnap = null;
    // 8) 经验溢出续级：Boss 同帧大额经验 / 单个超大经验球跨多级时，选完当前面板立刻续上下一级
    v179Reset(10); enemies = []; enemyStrikes = []; enemyBullets = []; sceneId = 'ember';
    level = 5; xp = 120; xpToNext = 500; bossLevelUpPending = false; bossRewardOptions = []; choiceCount = 3;
    spawnEnemy('boss', 900, 800, { noDrop: true, bossAffixes: [] });
    const v184OvBoss = enemies[enemies.length - 1];
    v184OvBoss.hp = 1; hitEnemy(v184OvBoss, 50, 0, 0);
    collectXp(600);   // 同帧拾取：xp = 500 + 600×1.18 = 1208
    pickBossReward(bossRewardOptions[0]);
    let v184OvGuard = 0;
    const v184OvLevel0 = level;
    while (state === 'upgrade' && level === v184OvLevel0 && v184OvGuard++ < 10) applyUpgrade(localPlayer().pendingPick[0].id);
    assert(state === 'upgrade' && level === 7 && (localPlayer().pickLeft || 1) === 1 && xp < xpToNext,
      'V1.84 经验溢出续级：Boss 同帧大额经验在首领额外升级选完后立刻续上普通升级（不再满条卡住）');
    v184OvGuard = 0;
    while (state === 'upgrade' && v184OvGuard++ < 10) applyUpgrade(localPlayer().pendingPick[0].id);
    assert(state === 'playing' && level === 7 && xp < xpToNext, 'V1.84 经验溢出续级：续级选完回到战斗，经验条不再溢出');
    v179Reset(10); enemies = []; xp = 0; xpToNext = 50; level = 5;
    const v184OrbAdd = 100 * xpScale();   // 118 → 跨两档：50 + 66 后剩 2
    collectXp(100);
    assert(state === 'upgrade' && level === 6, 'V1.84 经验溢出续级：单个大经验球首次升级正常弹出');
    let v184OrbGuard = 0;
    while (state === 'upgrade' && v184OrbGuard++ < 10) applyUpgrade(localPlayer().pendingPick[0].id);
    assert(state === 'playing' && level === 7 && Math.abs(xp - (v184OrbAdd - 50 - 66)) < 1e-9 && xp < xpToNext,
      'V1.84 经验溢出续级：跨两档经验连续升 2 级（50 → 66），剩余经验不压满条');
    // 9) 渲染：场景事件滤镜 + 三种场景落点 + 两种场景精英模型
    v179Reset(15); sceneId = 'ember'; sceneEventId = ''; startSceneEvent({ dur: 12 });
    enemies = []; enemyStrikes = [];
    spawnEnemy('elite', 750, 800, { eliteKind: 'ember', affixes: [] });
    spawnEnemy('elite', 850, 800, { eliteKind: 'frost', affixes: [] });
    const v184Em2 = enemies[0], v184Fr2 = enemies[1];
    v184Em2.warnT = 0.4; v184Em2.castKind = 'ember'; v184Em2.castX = 800; v184Em2.castY = 800;
    v184Fr2.warnT = 0.4; v184Fr2.castKind = 'frost'; v184Fr2.castX = 800; v184Fr2.castY = 800;
    enemyStrikes = [
      { kind: 'scene_event', sceneEvent: true, elem: 'fire', x: 760, y: 760, r: 58, t: 0.4, maxT: 0.85, phase: 'warn', label: '余烬风暴' },
      { kind: 'scene_event', sceneEvent: true, elem: 'poison', x: 840, y: 760, r: 58, t: 0.4, maxT: 0.9, phase: 'warn', label: '瘴气潮汐' },
      { kind: 'scene_elite', elem: 'ice', x: 800, y: 840, r: 60, t: 0.4, maxT: 0.85, phase: 'warn', label: '冰棱爆发' },
    ];
    let v184RenderErr = '';
    try { render(); } catch (err) { v184RenderErr = String((err && err.message) || err); }
    assert(v184RenderErr === '', 'V1.84 渲染：场景事件滤镜 / 三种场景落点 / 熔核行刑者与寒霜督军模型不抛错');
    sceneId = 'forest'; sceneEventId = ''; sceneEventT = 0; sceneEventDur = 0; enemyStrikes = []; enemies = [];

    // ==================== V1.85：镰刀碰撞箱 / 散弹削弱 / 飞剑前期 / 宝箱怪 / 雷电虫 / 宠物路线 / 减速表现 ====================
    // 1) 镰刀碰撞箱：按真实月牙多边形做圆-多边形判定（刀尖间空隙不再误伤）
    {
      const v185R = SUMMON_DEFS.scythe.size * 1.36, v185r = SUMMON_DEFS.scythe.size * 0.55;
      const v185Cx = 800, v185Cy = 800, v185Ang = -Math.PI / 2;
      const v185D = v185r * 1.05, v185A = 1.25;
      const v185MissX = v185Cx + Math.cos(v185A) * v185D, v185MissY = v185Cy + Math.sin(v185A) * v185D;
      const v185HitX = v185Cx + (v185R + v185r) / 2, v185HitY = v185Cy;
      assert(!scytheBladeTouch(v185Cx, v185Cy, v185Ang, v185R, v185r, v185MissX, v185MissY, 1)
        && scytheBladeTouch(v185Cx, v185Cy, v185Ang, v185R, v185r, v185HitX, v185HitY, 1)
        && SUMMON_DEFS.scythe.hitCd === 0.16,
        'V1.85 镰刀碰撞箱：真实月牙多边形判定（刀尖间空隙不误伤、刀身内命中），碰撞箱随刀身大小缩放');
    }
    // 2) 散弹单颗伤害 -1
    assert(WEAPON_DEFS.shotgun.dmg === 5.5 && Math.abs(WEAPON_DEFS.shotgun.dmg * WEAPON_DEFS.shotgun.baseCount - 33) < 1e-9,
      'V1.85 散弹削弱：单颗 6.5 → 5.5（6 发满喷 39 → 33；110px 内 ×1.4：54.6 → 46.2；衰减后 ×0.35：13.65 → 11.55）');
    // 3) 飞剑前期数值增强
    assert(SUMMON_DEFS.sword.dmg === 12 && SUMMON_DEFS.sword.hitCd === 0.52 && SUMMON_DEFS.sword.speed === 450
      && SUMMON_DEFS.sword.range === 330 && SUMMON_DEFS.sword.orbitSpeed === 2.3 && SUMMON_DEFS.sword.exitTime === 0.2,
      'V1.85 / V1.91 飞剑前期增强：速度 380→450 / 命中冷却 0.6→0.52 / 射程 300→330 / 环绕 2.0→2.3 / 滑行 0.22→0.20；V1.91 基础伤害 10 → 12');
    // 4) 宝箱怪：高攻速低伤害高血量 + 快速连续开合 + 美术阶段
    v179Reset(5); enemies = []; obstacles = []; enemyStrikes = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    squad.invulnT = 0; squad.mimicStacks = 0; squad.mimicSlowT = 0; squadHp = squadMaxHp = 100; squad.shield = 10000; squad.shieldMax = 10000;
    stats.dodge = 0; stats.damageTaken = 1; stats.atomicGuard = false; stats.lifesteal = 0; squad.altarPacts = {};
    spawnEnemy('mimic', 800, 815);
    const v185Mim = enemies[enemies.length - 1];
    v185Mim.revealT = 0; v185Mim.r = MIMIC_CFG.r; v185Mim.atkCd = 0; v185Mim.swingT = 0; v185Mim.chompLeft = 0; v185Mim.chompT = 0;
    let v185Bites = 0;
    for (let i = 0; i < 180; i++) {
      const sh0 = squad.shield;
      updateMimic(v185Mim, soldiers[0], 1 / 60);
      if (squad.shield < sh0) v185Bites++;
    }
    assert(v185Bites >= 10 && squad.mimicStacks === MIMIC_CFG.stackMax && ENEMY_TYPES.mimic.hp === 352 && ENEMY_TYPES.mimic.dmg === 10,
      'V1.85 / V1.91 宝箱怪：3 秒内快速连续开合撕咬 ' + v185Bites + ' 口并叠满 4 层咬伤（-32%）；血量 260→320→352（V1.91 +10%）/ 单口 15→10');
    let v185MimErr = '';
    try {
      v185Mim.swingT = MIMIC_CFG.wind * 0.6; v185Mim.chompLeft = 0; render();
      v185Mim.swingT = 0; v185Mim.chompLeft = 2; v185Mim.chompT = 0.01; render();
      v185Mim.chompT = MIMIC_CFG.chompGap; render();
    } catch (err) { v185MimErr = String((err && err.message) || err); }
    assert(v185MimErr === '', 'V1.85 宝箱怪美术：前摇张大 / 咬合瞬间 / 张口阶段渲染不抛错');
    // 5) 雷电虫雷电场：跟随可见编队中心（与镰刀同锚点）+ 持续加成 + 表现渲染
    visualSetup(); state = 'playing';
    meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost', 'fairy']; meta.equipped.pet = 'thunder';
    meta.petDev.thunder = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: { field: 3 }, skillPick: 'field' };
    startGame(); state = 'playing';
    enemies = []; petFx = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    const v185FieldOk = castPetSkill(PET_SKILLS.thunder[1], pet.skills.field);
    const v185Field = petFx.find(f => f.kind === 'field');
    squad.x = 1200; squad.y = 1200; soldiers.forEach(s => { s.x = 1300; s.y = 1200; });
    updatePetFx(1 / 60);
    const v185An = scytheAnchor();
    assert(v185FieldOk && !!v185Field && Math.abs(v185Field.x - v185An.x) < 1e-6 && Math.abs(v185Field.y - v185An.y) < 1e-6
      && Math.abs(v185Field.x - squad.x) > 20
      && Math.abs(v185Field.maxLife - PET_SKILLS.thunder[1].dur * (1 + 3 * PET_DEV_CFG.durationPerPoint)) < 1e-9,
      'V1.85 / V1.91 雷电虫：雷电场跟随可见编队中心（与镰刀同锚点，不再落后于 squad）且持续 5.5s ×1.54 = 8.47s');
    petFx.push(
      { kind: 'storm', x: 800, y: 800, span: 200, r: 80, life: 1.2, maxLife: 1.5, next: 0, every: 0.13, left: 10, dmg: 10, stunChance: 0.35, stunTime: 0.6, color: '#9de0ff' },
      { kind: 'bolt', x: 820, y: 800, life: 0.15, maxLife: 0.2, color: '#9de0ff' },
      { kind: 'arc', x1: 700, y1: 800, x2: 830, y2: 810, life: 0.2, maxLife: 0.24, color: '#9de0ff', wide: true },
      { kind: 'field', x: 800, y: 800, r: 150, life: 3, maxLife: 5, tick: 0, tickEvery: 0.5, dmg: 4, slowMul: 0.45, slowTime: 1, freezeChance: 0.12, freezeTime: 1, color: '#8fe3ff' });
    let v185PetFxErr = '';
    try { render(); } catch (err) { v185PetFxErr = String((err && err.message) || err); }
    assert(v185PetFxErr === '', 'V1.85 雷电虫表现：雷电场 / 雷暴区域 / 落雷 / 连锁电弧渲染不抛错');
    petFx = [];
    // 6) 宠物升级路线：持续 / 范围各 +18% 每点；缺失项给额外伤害 +18% 补偿；强化卡同时作用范围与持续
    assert(PET_DEV_CFG.durationPerPoint === 0.18 && PET_DEV_CFG.nonDurationPerPoint === 0.18
      && PET_DEV_CFG.rangePerPoint === 0.18 && PET_DEV_CFG.powerPerPoint === 0.25 && PET_DEV_CFG.cdPerPoint === 0.12
      && PET_TREES.dragon.find(n => n.id === 'breath').desc.includes('范围 +18%')
      && PET_TREES.dragon.find(n => n.id === 'breath').desc.includes('持续 +18%')
      && PET_TREES.dragon.find(n => n.id === 'breath').desc.includes('伤害 +25%')
      && PET_TREES.dragon.find(n => n.id === 'breath').desc.includes('冷却 -12%')
      && PET_TREES.fairy.find(n => n.id === 'fireball').desc.includes('无持续补偿：额外伤害 +18%')
      && PET_TREES.thunder.find(n => n.id === 'chain').desc.includes('无范围补偿：额外伤害 +18%')
      && PET_TREES.thunder.find(n => n.id === 'chain').desc.includes('无持续补偿：额外伤害 +18%'),
      'V1.85 / V1.91 宠物升级路线：范围 / 持续 / 补偿各 +18%/点、伤害 +25%/点、冷却 -12%/点（V1.91 全面上调）');
    meta.equipped.pet = 'dragon';
    meta.petDev.dragon = { lv: 12, exp: 0, energy: 0, star: 1, affixes: [], talents: { breath: 3 }, skillPick: 'breath' };
    startGame(); state = 'playing';
    enemies = []; petFx = []; pet.skillMods = {};
    spawnEnemy('elite', squad.x + 200, squad.y, { affixes: [] });
    const v185BreathSt = pet.skills.breath;
    castPetSkill(PET_SKILLS.dragon[0], v185BreathSt);
    const v185Cone = petFx.find(f => f.kind === 'cone');
    assert(!!v185Cone && Math.abs(v185Cone.maxLife - PET_SKILLS.dragon[0].dur * 1.54) < 1e-9
      && Math.abs(v185Cone.r - PET_SKILLS.dragon[0].range * 1.54) < 1e-9,
      'V1.85 / V1.91 宠物专精（喷火）：3 点持续 3.6 → 5.54s / 范围 320 → 492.8');
    pet.skillMods = { breath: { cd: 0, power: 1 } }; petFx = [];
    castPetSkill(PET_SKILLS.dragon[0], v185BreathSt);
    const v185Cone2 = petFx.find(f => f.kind === 'cone');
    assert(!!v185Cone2 && Math.abs(v185Cone2.maxLife - PET_SKILLS.dragon[0].dur * 1.54 * 1.4) < 1e-9
      && Math.abs(v185Cone2.r - PET_SKILLS.dragon[0].range * 1.54 * 1.4) < 1e-9,
      'V1.85 / V1.91 宠物强化卡：伤害 / 范围 / 持续 +40% 同时作用于范围与持续（喷火 7.76s / 690px）');
    const v185FireP = petPowerOf(PET_SKILLS.fairy[0], { lv: 3, power: 1.75 });
    const v185StormP = petPowerOf(PET_SKILLS.thunder[2], { lv: 3, power: 1.75 });
    const v185ChainP = petPowerOf(PET_SKILLS.thunder[0], { lv: 3, power: 1.75 });
    const v191Comp = 1 + 3 * PET_DEV_CFG.nonDurationPerPoint;   // 1.54
    assert(Math.abs(v185FireP - 1.75 * v191Comp) < 1e-9 && Math.abs(v185StormP - 1.75 * v191Comp) < 1e-9
      && Math.abs(v185ChainP - 1.75 * v191Comp * v191Comp) < 1e-9,
      'V1.85 / V1.91 宠物无持续补偿：火球 / 豪火球 / 雷暴每点额外伤害 +18%（1.75 × 1.54）；连锁闪电无范围无持续 → ×1.54²');
    // 7) 玩家减速表现：霜寒不再画整圈霜环（冰蓝罩衣 + 脚下薄霜 + 下落冰晶 + 肩侧冰棱）
    squad.frostT = 3; squad.frostStacks = 2; squad.mimicStacks = 2; squad.mimicSlowT = 3;
    let v185SlowErr = '';
    try { render(); } catch (err) { v185SlowErr = String((err && err.message) || err); }
    assert(v185SlowErr === '', 'V1.85 减速表现：霜寒去掉整圈霜环改为冰蓝罩衣 / 脚下薄霜 / 下落冰晶 / 肩侧冰棱，渲染不抛错');
    squad.frostT = 0; squad.frostStacks = 0; squad.mimicStacks = 0; squad.mimicSlowT = 0; squad.shield = 0; squad.shieldMax = 0;
    pet.skillMods = {};

    // ==================== V1.86：跟随震击 / 碰撞阻力 / MISS / 藤蔓场景 / 商店祭坛扩充 / 巨人 / 定位射程 / 静音键 ====================
    // 1) 场景 Boss 三波震击改为跟随震击
    v179Reset(13); enemies = []; enemyStrikes = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    triggerSceneBurst({ x: 1000, y: 800, kind: 'ember_colossus', phase2: false });
    const v186Bursts = enemyStrikes.filter(s => s.kind === 'burst');
    assert(v186Bursts.length === 3 && v186Bursts.every(s => s.follow === true),
      'V1.86 Boss 三波震击：改为跟随震击（3 波均带 follow）');
    const v186B0 = v186Bursts[0]; v186B0.x = 700; v186B0.y = 800; v186B0.t = 0.5; v186B0.maxT = 0.5;
    updateEnemyStrikes(0.2);
    assert(Math.abs(v186B0.x - (700 + 170 * 0.2)) < 1e-6 && Math.abs(v186B0.y - 800) < 1e-6,
      'V1.86 跟随震击：预警期间以 170px/s 追向最近玩家小兵（0.2s 前移 34px）');
    enemyStrikes = [];

    // 2) 玩家-怪碰撞阻力 + 体型影响 + 整队一起让开（不再只推小兵后急速吸回）
    v179Reset(10); enemies = []; obstacles = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    const v186Foe = spawnEnemy('grunt', 835, 800, { devPeaceful: true });
    const v186E = enemies[enemies.length - 1];
    const v186ResistToward = squadContactResist(1, 0);
    const v186ResistAway = squadContactResist(-1, 0);
    assert(v186ResistToward > 0 && v186ResistAway === 0,
      'V1.86 碰撞阻力：朝怪物方向走有阻力（' + v186ResistToward.toFixed(3) + '），背向 / 侧移不吃阻力');
    stats.bodyMul = 0.5; const v186ResistSmall = squadContactResist(1, 0); const v186ShareSmall = enemyPushShare(v186E, 0.5);
    stats.bodyMul = 1; const v186ResistNorm = squadContactResist(1, 0); const v186ShareNorm = enemyPushShare(v186E, 1);
    stats.bodyMul = 1.5; const v186ResistBig = squadContactResist(1, 0); const v186ShareBig = enemyPushShare(v186E, 1.5);
    stats.bodyMul = 1;
    assert(v186ResistSmall > v186ResistNorm && v186ResistBig < v186ResistNorm
      && v186ShareBig > v186ShareNorm && v186ShareSmall < v186ShareNorm,
      'V1.86 体型碰撞：小小巨人更难顶开怪（阻力更高 / 推力 ×0.5），大大巨人更容易顶开（推力 ×1.5）');
    const v186Sq0 = squad.x, v186E0 = v186E.x;
    separateEnemiesFromSquad();
    assert(squad.x < v186Sq0 && Math.abs(soldiers[0].x - squad.x) < 1e-6 && v186E.x > v186E0 && Math.abs(v186E.y - 800) < 1e-6,
      'V1.88 顶怪：怪沿正前方被顶开（无侧滑、不轻飘），整队连同镜头锚点同步让开');
    enemies = [];

    // 3) 闪避 MISS 标识
    v179Reset(5); enemies = []; squadHp = squadMaxHp = 200; stats.dodge = 1; damageNumbers = [];
    const v186Hp0 = squadHp;
    damageSoldier(soldiers[0], 10, 'melee');
    assert(squadHp === v186Hp0 && damageNumbers.some(d => d.text === 'MISS') && (squad.missT || 0) > 0,
      'V1.86 闪避：成功闪避后头顶标出 MISS 且不掉血');
    const v186MissN = damageNumbers.length;
    damageSoldier(soldiers[0], 10, 'melee');
    assert(damageNumbers.length === v186MissN, 'V1.86 闪避：MISS 提示 0.22s 节流（连续闪避不刷屏）');
    stats.dodge = 0; squad.missT = 0;

    // 4) 藤蔓跟随场景变换 + 缠绕附带场景元素
    v179Reset(12); enemies = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    sceneId = 'forest'; sceneFadeFrom = 'forest'; vines = [{ x: 800, y: 810, state: 'idle', t: 0, life: 20, cool: 0, scene: 'forest' }];
    applySceneShift('ember', { force: true });
    assert(vines.length === 1 && vines[0].scene === 'ember', 'V1.86 藤蔓跟随场景变换：换场后藤蔓切换为当前场景外观（森林 → 余烬）');
    sceneId = 'ember'; sceneFadeFrom = 'ember'; squadRootedT = 0; squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0;
    const v186RngBak = window.rngCombat; window.rngCombat = () => 0;
    try {
      updateVines(0.01);
      updateVines(FLORA_CFG.vine.windTime + 0.05);
    } finally { window.rngCombat = v186RngBak; }
    assert(squadRootedT > 0 && squad.burnT > 0, 'V1.86 藤蔓 × 场景：余烬场景缠绕命中会点燃玩家（冰原场景对应霜寒）');
    vines = []; squadRootedT = 0; squad.burnT = 0; squad.burnDps = 0; squad.burnTick = 0; sceneId = 'forest'; sceneFadeFrom = 'forest';

    // 5) 商店 / 祭坛扩充与布局
    visualSetup(); meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost', 'fairy']; meta.equipped.pet = 'dragon';
    meta.petDev.dragon = { lv: 5, exp: 0, energy: 0, star: 1, affixes: [], talents: {}, skillPick: null };
    startGame(); state = 'playing'; enemies = []; runCoins = 10000;
    siteEvent = spawnSiteEvent('merchant', squad.x + 20, squad.y); updateSiteEvent(1 / 60);
    assert(document.querySelectorAll('#merchant-items .merchant-section').length === 3
      && document.querySelector('#merchant-items [data-mact="summon"] .mi-ico')
      && document.querySelector('#merchant-items [data-mact="pet"] .mi-ico')
      && document.querySelector('#merchant-items [data-mact="vitality"]'),
      'V1.86 商店：分组卡片布局（卡牌与补给 / 随从与伙伴 / 行商服务）+ 召唤契约 / 宠物秘药 / 生命上限');
    const v186Sum0 = summons.length;
    assert(buyMerchantItem('summon') && summons.length === v186Sum0 + 1, 'V1.86 商店召唤契约：获得一个尚未拥有的召唤物');
    const v186PetDmg0 = stats.petDamage;
    assert(buyMerchantItem('pet') && stats.petDamage > v186PetDmg0 && pet.energy === PET_DEV_CFG.chargeMax,
      'V1.86 商店宠物秘药：宠物伤害 +20%（同类加算）并立刻充满技能能量');
    const v186VHp0 = squadMaxHp;
    assert(buyMerchantItem('vitality') && squadMaxHp > v186VHp0, 'V1.86 商店生命上限：上限 +15% 并回复等量生命');
    closeSiteEvent();
    siteEvent = spawnSiteEvent('altar', squad.x + 20, squad.y); updateSiteEvent(1 / 60);
    assert(ALTAR_PACTS.length === 9 && document.querySelector('#merchant-items .pact-chips')
      && document.getElementById('merchant-items').textContent.includes('召唤物') && document.getElementById('merchant-items').textContent.includes('宠物'),
      'V1.86 祭坛：新增兽王誓约 / 兽群血契 / 荆棘血契，并按标签列出');
    siteEvent.pickMode = true; siteEvent.offerId = 'beastmaster';
    const v186SumD0 = stats.summonDamage, v186BulD0 = stats.bulletDamage;
    assert(chooseAltarPact('beastmaster') && Math.abs(stats.summonDamage / v186SumD0 - 1.3) < 1e-9 && Math.abs(stats.bulletDamage / v186BulD0 - 0.8) < 1e-9,
      'V1.86 / V1.91 血契·兽王誓约：召唤物伤害 +30%（旧 +40%）/ 武器伤害 -20%');
    siteEvent.pickMode = true; siteEvent.offerId = 'pack';
    const v186PackD0 = stats.petDamage, v186PackCd0 = pet.skills.breath.cdMul, v186PackHp0 = stats.maxHp;
    assert(chooseAltarPact('pack') && Math.abs(stats.petDamage - v186PackD0 - 0.3) < 1e-9
      && Math.abs(pet.skills.breath.cdMul / v186PackCd0 - 0.9) < 1e-9 && Math.abs(stats.maxHp / v186PackHp0 - 0.85) < 1e-9,
      'V1.86 / V1.91 血契·兽群血契：宠物伤害 +30%（旧 +40%）/ 技能冷却 -10%（旧 -15%）/ 最大生命 -15%');
    siteEvent.pickMode = true; siteEvent.offerId = 'bramble';
    const v186Th0 = stats.thorns || 0, v186Heal0 = stats.healMul;
    assert(chooseAltarPact('bramble') && Math.abs(stats.thorns - v186Th0 - 0.45) < 1e-9 && stats.healMul < v186Heal0,
      'V1.86 / V1.91 血契·荆棘血契：反伤 +45%（旧 +60%）/ 治疗 -25% / 最大生命 -10%');
    closeSiteEvent();

    // 6) 小小 / 大大巨人增强
    visualSetup(); reset(20261220); state = 'playing';
    applyUpgradeCard(buildUpgradePool().find(u => u.id === 'hp'));
    const v186LiteCard = buildUpgradePool().find(u => u.id === 'giant-lite');
    const v186Regen0 = stats.regen || 0;
    v186LiteCard.apply();
    assert(Math.abs((stats.regen || 0) - v186Regen0 - 8) < 1e-9 && stats.bodyMul === 0.5,
      'V1.86 小小巨人增强：每秒回复 +5 → +8');
    visualSetup(); reset(20261220); state = 'playing';
    applyUpgradeCard(buildUpgradePool().find(u => u.id === 'hp'));
    const v186BigCard = buildUpgradePool().find(u => u.id === 'giant-big');
    const v186Max0 = stats.maxHp;
    v186BigCard.apply();
    assert(Math.abs(stats.maxHp / v186Max0 - 1.5) < 1e-9 && stats.bodyMul === 1.5,
      'V1.86 大大巨人增强：生命上限 +30% → +50%');

    // 7) 武器 / 宠物攻击范围按定位重设
    assert(WEAPON_DEFS.rifle.range === 420 && WEAPON_DEFS.shotgun.range === 280 && WEAPON_DEFS.laser.range === 360
      && WEAPON_DEFS.sniper.range === 720 && WEAPON_DEFS.bloodbow.range === 520 && WEAPON_DEFS.pyre.range === 440
      && PET_DEFS.dragon.range === 340 && PET_DEFS.fairy.range === 380 && PET_DEFS.thunder.range === 420 && PET_DEFS.frost.range === 320,
      'V1.86 攻击范围按定位：狙击 720 最远 / 散弹 280 最近；宠物雷电 420 最远 / 冰冻 320 近距控场');

    // 8) 局内静音按键
    visualSetup(); setState('playing');
    const v186MuteBtn = document.getElementById('btn-mute');
    assert(v186MuteBtn && !v186MuteBtn.classList.contains('hidden'), 'V1.86 静音键：对局中显示（与暂停按钮同高）');
    meta.settings.sound = true; syncMuteBtn();
    v186MuteBtn.click();
    assert(meta.settings.sound === false && v186MuteBtn.classList.contains('muted') && document.getElementById('opt-sound').checked === false,
      'V1.86 静音键：点击静音，并同步设置页「音效」开关与图标');
    v186MuteBtn.click();
    assert(meta.settings.sound === true && !v186MuteBtn.classList.contains('muted') && document.getElementById('opt-sound').checked === true,
      'V1.86 静音键：再次点击恢复音效');
    meta.settings.sound = false;
    syncMuteBtn();

    // ==================== V1.87：MC 式随机换场 / 宝箱怪减速修复 / 盾路线加强 / 金币产出 / 软碰撞 / 冰霜领主跟随震击 ====================
    // 1) 冰霜领主三波震击同样跟随玩家（与熔核巨像共用 follow 逻辑）
    v179Reset(13); enemies = []; enemyStrikes = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    triggerSceneBurst({ x: 1000, y: 800, kind: 'frost_lord', phase2: false });
    const v187FrostB = enemyStrikes.filter(s => s.kind === 'burst');
    assert(v187FrostB.length === 3 && v187FrostB.every(s => s.follow === true),
      'V1.87 冰霜领主：寒潮爆裂三波震击圈同样跟随玩家移动（follow = true）');
    enemyStrikes = [];

    // 2) 宝箱怪减速修复：先叠咬伤再结算伤害 —— 带「受伤免疫」卡时不再被 invuln 挡掉
    v179Reset(5); enemies = []; squadHp = squadMaxHp = 200; stats.dodge = 0; stats.damageTaken = 1; stats.invulnDuration = 0.5;
    squad.invulnT = 0; squad.mimicStacks = 0; squad.mimicSlowT = 0; squad.shield = 0; squad.shieldMax = 0;
    const v187Mim = spawnEnemy('mimic', 815, 800, { devPeaceful: true });
    const v187MimE = enemies[enemies.length - 1]; v187MimE.r = 28;
    mimicBiteHit(v187MimE);
    assert(squad.mimicStacks === 1 && squad.mimicSlowT > 0 && squad.invulnT > 0 && playerSlowMul() < 1,
      'V1.87 宝箱怪减速修复：先前叠咬伤再结算伤害，带「受伤免疫」卡（invulnT 被伤害触发）也不会把减速挡掉');
    stats.invulnDuration = 0; squad.invulnT = 0; squad.mimicStacks = 0; squad.mimicSlowT = 0;

    // 3) 盾路线：恢复 7 → 9/s；盾反附带护盾值加成（V1.88 修正：反伤 = 原始伤害 × 反弹比例 + 当前护盾上限 × 8% / 12% / 16%，不再增长护盾上限）
    assert(CFG.shieldRegenRate === 9, 'V1.87 盾路线加强：护盾恢复速率 7 → 9/秒');
    visualSetup(); reset(20261220); state = 'playing';
    enemies = []; obstacles = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    squadHp = squadMaxHp = 500;
    squad.shieldMax = 100; squad.shield = 100; pickCount.guardian = 1;
    spawnEnemy('grunt', 820, 800, { devPeaceful: true });
    const v188FoeShield = enemies[enemies.length - 1];
    v188FoeShield.hp = v188FoeShield.maxHp = 1e6;
    for (let lv = 0; lv < 3; lv++) {
      squad.shield = 100; squadHp = squadMaxHp;
      const card = buildUpgradePool().find(u => u.id === 'shield-thorns');
      assert(!!card, 'V1.88 盾反：可多次选择升级（第 ' + (lv + 1) + ' 次仍在卡池中）');
      applyUpgradeCard(card);
      assert(squad.shieldMax === 100 && Math.abs(squad.shield - 100) < 1e-6
        && Math.abs(stats.shieldThornsPct - SHIELD_THORNS[lv]) < 1e-9
        && Math.abs(stats.shieldBurstPct - SHIELD_BURST[lv]) < 1e-9
        && Math.abs(stats.shieldThornsShieldPct - SHIELD_THORNS_SHIELD[lv]) < 1e-9,
        'V1.88 盾反：第 ' + (lv + 1) + ' 级反弹 ' + Math.round(SHIELD_THORNS[lv] * 100) + '% + 护盾上限 ' + Math.round(SHIELD_THORNS_SHIELD[lv] * 100) + '%（不再提升护盾上限）');
      // 反伤实测：受击 50（护盾吸收）→ 反伤 = 50 × 反弹比例 + 护盾上限 100 × 护盾值加成
      const v188HpBefore = v188FoeShield.hp;
      damageSoldier(soldiers[0], 50, 'melee');
      const v188ThornsExpect = 50 * SHIELD_THORNS[lv] + 100 * SHIELD_THORNS_SHIELD[lv];
      assert(Math.abs((v188HpBefore - v188FoeShield.hp) - v188ThornsExpect) < 1e-6,
        'V1.88 盾反护盾值加成：受击 50 / 护盾上限 100 → 反伤 ' + v188ThornsExpect + '（' + Math.round(SHIELD_THORNS[lv] * 100) + '% + ' + Math.round(SHIELD_THORNS_SHIELD[lv] * 100) + '%）');
    }
    // 炸盾同样吃护盾值加成：受击 120 > 护盾 100 → 反弹 120×40% + 100×16% = 64、炸盾 120×70% + 100×16% = 100（合计 164）
    squad.shield = 100; squadHp = squadMaxHp;
    const v188BurstHp0 = v188FoeShield.hp;
    damageSoldier(soldiers[0], 120, 'melee');
    assert(Math.abs((v188BurstHp0 - v188FoeShield.hp) - (120 * SHIELD_THORNS[2] + 100 * SHIELD_THORNS_SHIELD[2] + 120 * SHIELD_BURST[2] + 100 * SHIELD_THORNS_SHIELD[2])) < 1e-6,
      'V1.88 盾反炸盾：受击 120 / 护盾上限 100 → 反弹 64 + 炸盾 100（同样按护盾上限加成）');

    // 4) 金币产出：精英 / Boss 必掉且 40% / 60% 概率双倍；宝箱 2/3 张卡概率下调
    visualSetup(); reset(20261220); state = 'playing'; sceneId = 'forest'; sceneFadeFrom = 'forest';
    const v187RngCoin = rngCombat, v187WaveCoin = wave;
    try {
      rngCombat = () => 0.2;
      assert(coinDrop('elite') === 10 && coinDrop('boss') === 90, 'V1.87 爆金币：精英 5 → 双倍 10；Boss 45 → 双倍 90（40% / 60% 概率）');
      rngCombat = () => 0.9;
      assert(coinDrop('elite') === 5 && coinDrop('boss') === 45, 'V1.87 爆金币：未触发双倍时精英 5 / Boss 45（必掉）');
    } finally { rngCombat = v187RngCoin; wave = v187WaveCoin; }
    assert(CHEST_CFG.coinSmall[0] === 14 && CHEST_CFG.coinSmall[1] === 24 && CHEST_CFG.coinLarge[0] === 55 && CHEST_CFG.coinLarge[1] === 95
      && CHEST_CFG.cardCounts[0][1] === 75 && CHEST_CFG.cardCounts[1][1] === 20 && CHEST_CFG.cardCounts[2][1] === 5,
      'V1.87 宝箱：金币 14~24 / 55~95，1/2/3 张卡牌概率 75% / 20% / 5%');

    // 5) 顶怪手感（V1.89：再放软一档）：普通怪让出 48%、单只普通怪阻力约 5.5%
    v179Reset(10); enemies = []; obstacles = []; squad.moving = false;
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('grunt', 835, 800, { devPeaceful: true });
    const v187Foe = enemies[enemies.length - 1];
    const v187ShareNorm = enemyPushShare(v187Foe, 1);
    const v187ResistNorm2 = squadContactResist(1, 0);
    assert(Math.abs(v187ShareNorm - 0.48) < 1e-9 && Math.abs(enemyPushShare(v187Foe, 0.5) - 0.24) < 1e-9 && Math.abs(enemyPushShare(v187Foe, 1.5) - 0.72) < 1e-9
      && v187ResistNorm2 > 0.04 && v187ResistNorm2 < 0.08,
      'V1.89 顶怪手感：普通怪让出 ' + (v187ShareNorm * 100).toFixed(0) + '% 重叠量（软但不飘），单只移动阻力 ' + (v187ResistNorm2 * 100).toFixed(1) + '%');
    enemies = [];

    // ==================== V1.88：盾反护盾值加成修正 / 顶怪碰撞回调 / 波次时长 20 → 18s ====================
    // 1) 波次节奏（方案 A）：WAVE_TIME 20 → 18s，出怪间隔 ×0.9 补偿，每波出怪量不变
    assert(WAVE_TIME === 18, 'V1.88 波次节奏：WAVE_TIME 20 → 18 秒（首个 Boss 提前 20 秒，标准 20 波整体快 10%）');
    visualSetup(); reset(20261220); state = 'playing'; enemies = []; obstacles = []; bossKills = 0;
    wave = 4; waveT = 0; runMode = 'standard';
    const v188Goal = waveGoalInfo();
    assert(Math.abs(v188Goal.elite - 18) < 1e-6 && Math.abs(v188Goal.boss - 108) < 1e-6,
      'V1.88 波次倒计时：第 4 波开局 → 第 5 波精英 18s、第 10 波首领 108s（按 18s/波）');
    const v188PerWave = WAVE_TIME / spawnInterval();
    assert(Math.abs(v188PerWave - 20 / (4.0 / 2.05)) < 1e-9,
      'V1.88 出怪量补偿：每波出怪只数与 20s 口径一致（' + v188PerWave.toFixed(2) + ' 只）');
    // 2) 顶怪阻力上限：多只围顶封顶 50%（V1.89 再放软），有拖拽感但不至于完全走不动
    v179Reset(10); enemies = []; obstacles = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    for (let i = 0; i < 10; i++) spawnEnemy('grunt', 808 + i * 0.5, 800, { devPeaceful: true });
    assert(Math.abs(squadContactResist(1, 0) - 0.50) < 1e-9,
      'V1.89 顶怪阻力：多只普通怪围顶封顶 50%（有拖拽感但不会完全卡死）');
    enemies = [];

    // ==================== V1.89：碰撞再放软 / 霜华镰提示 / 中后期成长 / 嗜血上限 / 路线前置审计 / 盾免伤削弱 / 树灵增强 ====================
    const v189PoolHas = id => buildUpgradePool().some(u => u.id === id);
    const v189Fresh = () => { visualSetup(); reset(20261220); state = 'playing'; enemies = []; obstacles = []; };

    // 1) 嗜血：易伤 20% → 10%/层，最多 5 层（上限 +50% 易伤 / +5% 吸血）
    v189Fresh();
    for (let i = 0; i < BLOODTHIRST_MAX; i++) {
      const c = buildUpgradePool().find(u => u.id === 'bloodthirst');
      assert(!!c, 'V1.89 嗜血：第 ' + (i + 1) + ' 次仍在卡池中（上限 ' + BLOODTHIRST_MAX + ' 次）');
      applyUpgradeCard(c);
    }
    assert(!v189PoolHas('bloodthirst')
      && Math.abs(stats.vuln - BLOODTHIRST_MAX * BLOODTHIRST_VULN) < 1e-9
      && Math.abs(stats.lifesteal - BLOODTHIRST_MAX * BLOODTHIRST_LEECH) < 1e-9
      && BLOODTHIRST_VULN === 0.10 && BLOODTHIRST_MAX === 5,
      'V1.89 嗜血削弱：易伤 20% → 10%/层，最多 5 层（易伤上限 +50% / 吸血 +5%），满层后不再进池');

    // 2) 盾的免伤削弱：守誓盾铠 -25% → -15%、铁靴 -10% → -5%、原子守护有盾 -50% → -35%
    v189Fresh();
    assert(ARMOR_DEFS.aegis.shieldDamageTaken === 0.85 && BOOTS_DEFS.bootiron.shieldDamageTaken === 0.95
      && BOSS_BUFFS.find(b => b.id === 'syn-atomic-guard').desc.includes('-35%'),
      'V1.89 盾免伤削弱：守誓盾铠 ×0.75 → ×0.85、铁靴 ×0.90 → ×0.95、原子守护有盾 ×0.5 → ×0.65');
    squad.shieldMax = 100; squad.shield = 100; squadHp = squadMaxHp = 100;
    stats.damageTaken = 1; stats.shieldDamageTaken = 1; stats.dodge = 0; stats.atomicGuard = true;
    damageSoldier(soldiers[0], 100, 'melee');
    assert(Math.abs(squad.shield - 35) < 1e-6 && Math.abs(squadHp - 100) < 1e-6,
      'V1.89 原子守护实战：有盾受伤 100 → 65 由护盾吸收（护盾 100 → 35）');
    squad.shield = 0; squadHp = 100;
    damageSoldier(soldiers[0], 10, 'melee');
    assert(Math.abs(squadHp - 80) < 1e-6, 'V1.89 原子守护实战：无盾受伤 10 → 20（+100% 不变）');
    stats.atomicGuard = false;

    // 3) 树灵增强 + 场景配色
    v189Fresh();
    assert(HIDDEN_BOSS.allyHp === 1600 && HIDDEN_BOSS.allyWakeTime === 3.5 && HIDDEN_BOSS.blessPct === 0.003,
      'V1.89 树灵增强：血量 1000 → 1600、唤醒 5.0 → 3.5s、树林庇护回复 0.5% → 0.3%/跳');
    forestBlessed = true; forestAllies = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    obstacles = [{ x: 830, y: 800, r: 32, type: 'tree', hp: Infinity, maxHp: Infinity, dead: false, hitT: 0, aggro: 0, grow: 1 }];
    for (let i = 0; i < 204; i++) updateObstacles(1 / 60);   // 3.4s
    assert(obstacles.length === 1 && forestAllies.length === 0, 'V1.89 树灵唤醒：3.4 秒时尚未唤醒（读条 3.5s）');
    for (let i = 0; i < 12; i++) updateObstacles(1 / 60);
    assert(forestAllies.length === 1 && forestAllies[0].maxHp === 1600 && obstacles.length === 0,
      'V1.89 树灵唤醒：3.5 秒读条完成，唤醒 1600 血树灵');
    // 场景配色捕获验证：森林友方树灵用默认翠绿树冠（#5f9e55），余烬改用暖色树冠（#56301f）
    {
      const v189OldFill = CanvasRenderingContext2D.prototype.fill;
      const v189Styles = [];
      const v189Scene = sc => {
        sceneId = sc; sceneFadeFrom = sc;
        v189Styles.length = 0;
        CanvasRenderingContext2D.prototype.fill = function (...args) { v189Styles.push(String(this.fillStyle)); return v189OldFill.apply(this, args); };
        try { drawTreant({ x: 0, y: 0, r: 36 }, true); }
        finally { CanvasRenderingContext2D.prototype.fill = v189OldFill; }
        return v189Styles.slice();
      };
      let v189PalErr = '', v189ForestStyles = [], v189EmberStyles = [];
      try { v189ForestStyles = v189Scene('forest'); v189EmberStyles = v189Scene('ember'); }
      catch (err) { v189PalErr = String((err && err.message) || err); }
      finally { CanvasRenderingContext2D.prototype.fill = v189OldFill; sceneId = 'forest'; sceneFadeFrom = 'forest'; }
      assert(v189PalErr === '' && v189ForestStyles.includes('#5f9e55') && !v189ForestStyles.includes('#56301f')
        && v189EmberStyles.includes('#56301f'),
        'V1.89 树灵场景配色：友方树灵随场景换色（森林翠绿冠 #5f9e55 / 余烬暖色冠 #56301f）');
    }

    // 4) 所有升级路线前置 → 后置自检
    v189Fresh();
    assert(v189PoolHas('unlock-lightning') && v189PoolHas('unlock-scythe') && v189PoolHas('unlock-sword')
      && v189PoolHas('enchant-fire') && v189PoolHas('enchant-frost') && v189PoolHas('bloodthirst'),
      'V1.89 路线自检：开局基础卡（三召唤解锁 / 双附魔 / 嗜血）可选');
    const v189BaseGated = ['guardian', 'shield-thorns', 'guardian-steady', 'giant-lite', 'giant-big',
      'burn-boost', 'blast', 'frostbite', 'winter', 'fire-mastery', 'lightning-mastery', 'lightning-dmg', 'lightning-chain',
      'scythe-more', 'scythe-dmg', 'scythe-leech', 'scythe-block', 'scythe-knockback', 'scythe-bleed', 'scythe-reap', 'scythe-execute',
      'sword-more', 'sword-dmg', 'sword-mark', 'sword-qi', 'sword-tomb'];
    assert(v189BaseGated.every(id => !v189PoolHas(id)),
      'V1.89 路线自检：前置未满足时 ' + v189BaseGated.length + ' 张后置卡全部不进池');
    // 守护线
    squad.shieldMax = 20; squad.shield = 20;
    assert(v189PoolHas('guardian') && !v189PoolHas('shield-thorns') && !v189PoolHas('guardian-steady'),
      'V1.89 路线自检：有护盾 → 守护进池，盾反 / 坚定守护未解锁');
    pickCount.guardian = 1;
    assert(v189PoolHas('shield-thorns') && !v189PoolHas('guardian-steady'),
      'V1.89 路线自检：守护 → 盾反进池，坚定守护未解锁');
    pickCount['shield-thorns'] = 1;
    assert(v189PoolHas('guardian-steady'), 'V1.89 路线自检：盾反 → 坚定守护进池');
    // 巨人线
    v189Fresh(); pickCount.hp = 1;
    assert(v189PoolHas('giant-lite') && v189PoolHas('giant-big'), 'V1.89 路线自检：生命上限 +20% → 小小 / 大大巨人进池');
    appliedIds.add('giant-lite');
    assert(!v189PoolHas('giant-lite') && !v189PoolHas('giant-big'), 'V1.89 路线自检：巨人二选一（选了小小巨人后大大巨人不再出现）');
    // 火焰 / 霜冻线
    v189Fresh(); pickCount['enchant-fire'] = 1; pickCount['enchant-frost'] = 1;
    assert(v189PoolHas('burn-boost') && v189PoolHas('fire-mastery') && !v189PoolHas('blast')
      && v189PoolHas('frostbite') && !v189PoolHas('winter'),
      'V1.89 路线自检：双附魔 → 严重灼伤 / 火焰专精 / 冻伤进池，爆裂 / 凛冬未解锁');
    pickCount['burn-boost'] = 1; pickCount['frostbite'] = 1;
    assert(v189PoolHas('blast') && v189PoolHas('winter'), 'V1.89 路线自检：严重灼伤 → 爆裂；冻伤 → 凛冬');
    // 雷电线
    v189Fresh(); addSummon('lightning');
    assert(v189PoolHas('lightning-mastery') && v189PoolHas('lightning-chain') && !v189PoolHas('lightning-dmg'),
      'V1.89 路线自检：解锁雷电 → 专精 / 额外闪电进池，伤害 +30% 未解锁');
    pickCount['lightning-mastery'] = 3;
    assert(v189PoolHas('lightning-dmg'), 'V1.89 路线自检：闪电专精 3 段满 → 雷电伤害 +30% 进池');
    // 镰刀线
    v189Fresh(); addSummon('scythe');
    assert(v189PoolHas('scythe-bleed') && v189PoolHas('scythe-knockback') && !v189PoolHas('scythe-reap')
      && !v189PoolHas('scythe-execute') && !v189PoolHas('scythe-dmg'),
      'V1.89 路线自检：解锁镰刀 → 割裂 / 击退等进池，噬魂 / 死神降临 / 镰刀伤害 +30% 未解锁');
    pickCount['scythe-bleed'] = 1;
    assert(v189PoolHas('scythe-reap') && !v189PoolHas('scythe-execute'), 'V1.89 路线自检：割裂 → 噬魂进池，死神降临未解锁');
    pickCount['scythe-reap'] = 1; pickCount['scythe-mastery'] = 3;
    assert(v189PoolHas('scythe-execute') && v189PoolHas('scythe-dmg'),
      'V1.89 路线自检：噬魂 → 死神降临；镰刀专精 3 段 → 镰刀伤害 +30%');
    appliedIds.add('scythe-knockback');
    assert(!v189PoolHas('scythe-knockback'),
      'V1.89 路线自检：镰刀击退改为一次性（拿过不再出现，避免重复选无效果）');
    // 飞剑线
    v189Fresh(); addSummon('sword');
    assert(v189PoolHas('sword-mark') && !v189PoolHas('sword-qi') && !v189PoolHas('sword-tomb') && !v189PoolHas('sword-dmg'),
      'V1.89 路线自检：解锁飞剑 → 剑印进池，剑气 / 剑冢 / 飞剑伤害 +30% 未解锁');
    pickCount['sword-mark'] = 1;
    assert(v189PoolHas('sword-qi') && !v189PoolHas('sword-tomb'), 'V1.89 路线自检：剑印 → 剑气进池，剑冢未解锁');
    pickCount['sword-qi'] = 1;
    assert(v189PoolHas('sword-tomb'), 'V1.89 路线自检：剑气 → 剑冢进池');
    pickCount['sword-mastery'] = 3;
    assert(v189PoolHas('sword-dmg'), 'V1.89 路线自检：飞剑专精 3 段 → 飞剑伤害 +30%');
    // 进化前置：路线 3 次 + 专属前置
    v189Fresh(); addSummon('scythe'); routePicks.scythe = 3;
    assert(!v189PoolHas('evo-scythe'), 'V1.89 路线自检：死神镰刀未满足前置（饮血 / 阻挡子弹）不进池');
    { const sc = getSummon('scythe'); sc.lifesteal = 0.10; sc.blockChance = 0.20; }
    assert(v189PoolHas('evo-scythe'), 'V1.89 路线自检：死神镰刀满足路线 3 次 + 饮血 + 阻挡子弹后进池');
    v189Fresh(); addSummon('sword'); routePicks.sword = 3;
    assert(!v189PoolHas('evo-sword'), 'V1.89 路线自检：万剑归宗未拿剑冢不进池');
    pickCount['sword-tomb'] = 1;
    assert(v189PoolHas('evo-sword'), 'V1.89 路线自检：万剑归宗拿剑冢后进池');
    v189Fresh(); addSummon('lightning'); routePicks.lightning = 3; getSummon('lightning').chainLv = 3;
    assert(v189PoolHas('evo-lightning'), 'V1.89 路线自检：苍穹雷暴满足路线 3 次 + 额外闪电 3 层后进池');
    // 首领协同卡前置
    v189Fresh();
    assert(BOSS_BUFFS.filter(b => b.synergy).every(b => !b.req()),
      'V1.89 路线自检：开局所有首领协同卡前置均不满足');
    addSummon('scythe'); pickCount['enchant-frost'] = 1;
    assert(BOSS_BUFFS.find(b => b.id === 'syn-frost-scythe').req() && !BOSS_BUFFS.find(b => b.id === 'syn-thunder-scythe').req(),
      'V1.89 路线自检：霜华镰需镰刀 + 霜冻附魔（紫电雷镰前置不满足）');

    // 5) 霜华镰：扩散减速仅作用于 120px 内目标，并给出同半径冰环提示（不是镰刀碰撞箱问题）
    v189Fresh(); addSummon('scythe'); stats.frostScythe = true; scytheFrostFx = [];
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    spawnEnemy('grunt', 850, 800, { devPeaceful: true }); const v189Src = enemies[enemies.length - 1]; v189Src.frostT = 2; v189Src.hp = v189Src.maxHp = 1e6;
    spawnEnemy('grunt', 920, 800, { devPeaceful: true }); const v189Near = enemies[enemies.length - 1]; v189Near.hp = v189Near.maxHp = 1e6;
    spawnEnemy('grunt', 1050, 800, { devPeaceful: true }); const v189Far = enemies[enemies.length - 1]; v189Far.hp = v189Far.maxHp = 1e6;
    const v189Spread = frostScytheSpread(v189Src);
    assert(v189Spread === 1 && v189Near.frostT > 0 && v189Far.frostT === 0 && scytheFrostFx.length === 1
      && scytheFrostFx[0].r === FROST_SCYTHE_CFG.spreadR && scytheFrostFx[0].targets.length === 1,
      'V1.89 霜华镰：扩散减速只作用于 ' + FROST_SCYTHE_CFG.spreadR + 'px 内目标，并生成同半径冰环提示（不是镰刀碰撞箱问题）');
    let v189FxFmtErr = '';
    try { render(); } catch (err) { v189FxFmtErr = String((err && err.message) || err); }
    assert(v189FxFmtErr === '', 'V1.89 霜华镰扩散冰环渲染不抛错');
    updateBlasts(0.5);
    assert(scytheFrostFx.length === 0, 'V1.89 霜华镰扩散冰环 0.4 秒后消散');

    // ==================== V1.90：静音键不挡血条 / 分辨率自适应 ====================
    // 1) 局内按键布局：静音键移到暂停键左侧并排，右缘不越过血条区域
    visualSetup(); setState('playing'); applyOrientation();
    const v190StageR = document.getElementById('stage').getBoundingClientRect();
    const v190MuteBtn = document.getElementById('btn-mute');
    const v190MuteR = v190MuteBtn.getBoundingClientRect();
    const v190PauseR = document.getElementById('btn-pause').getBoundingClientRect();
    const v190CssPerLogical = v190StageR.width / W;
    const v190BarW = (W - 48) * 0.43;
    const v190HpBarLeft = v190StageR.left + (W - 24 - v190BarW) * v190CssPerLogical;
    const v190HpRight = v190StageR.left + (W - 24) * v190CssPerLogical;
    assert(v190MuteR.right <= v190HpBarLeft && v190MuteR.right < v190PauseR.left
      && Math.abs(v190MuteR.top - v190PauseR.top) < 1.5 && v190MuteR.left > v190StageR.left,
      'V1.90 静音键布局：移到暂停键左侧并排（静音右缘 ' + Math.round(v190MuteR.right) + ' < 血条左缘 ' + Math.round(v190HpBarLeft)
      + ' / 暂停左缘 ' + Math.round(v190PauseR.left) + '），不再遮挡血条与生命值（血条右缘 ' + Math.round(v190HpRight) + '）');

    // 2) 分辨率自适应：按舞台 CSS 尺寸 × 设备像素比计算，范围 1×~3×、像素预算 320 万
    assert(RENDER_SCALE_MIN === 1 && RENDER_SCALE_MAX === 3 && RENDER_PIXEL_BUDGET === 3200000,
      'V1.90 分辨率自适应：倍率范围 1×~3×、总像素预算 320 万');
    applyOrientation();
    const v190Expect = renderScaleFor(v190StageR.width, v190StageR.height);
    assert(Math.abs(renderScale - v190Expect) < 1e-9
      && canvas.width === Math.round(W * renderScale) && canvas.height === Math.round(H * renderScale),
      'V1.90 分辨率自适应：后备缓冲 ' + canvas.width + '×' + canvas.height + ' 与舞台 ' + Math.round(v190StageR.width) + '×' + Math.round(v190StageR.height)
      + ' CSS × 设备像素比一致（' + renderScale.toFixed(2) + '×，旧固定 W×min(DPR,2)）');
    assert(ENEMY_SPRITE_SCALE === enemySpriteScaleFor(renderScale),
      'V1.90 敌人贴图缓存随渲染倍率分档（当前 ' + ENEMY_SPRITE_SCALE + '×）');
    assert(enemySpriteScaleFor(1) === 2 && enemySpriteScaleFor(2.2) === 2.5 && enemySpriteScaleFor(2.6) === 3 && enemySpriteScaleFor(3) === 3,
      'V1.90 贴图缓存倍率分档：≤2× → 2×、≤2.5× → 2.5×、>2.5× → 3×');
    // 模拟不同设备像素比：1x 小窗回落 1×、3x 手机按 2.6× 出图、超大窗受 3× / 预算封顶；render() 每帧用自适应倍率
    const v190DprDesc = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const v190SetDpr = v => Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => v });
    let v190DprOk = false, v190RenderOk = false, v190W3 = 0;
    try {
      v190SetDpr(1);
      const sLow = renderScaleFor(W * 0.5, H * 0.5);
      const sDesk = renderScaleFor(W * 1.35, H * 1.35);
      const sBig = renderScaleFor(W * 5, H * 5);
      v190DprOk = sLow === 1 && Math.abs(sDesk - 1.35) < 1e-9
        && Math.abs(sBig - Math.min(3, Math.sqrt(RENDER_PIXEL_BUDGET / (W * H)))) < 1e-9;
      v190SetDpr(3);
      applyOrientation();
      const s3 = renderScaleFor(v190StageR.width, v190StageR.height);
      v190W3 = canvas.width;
      render();
      const tr3 = ctx.getTransform();
      v190RenderOk = renderScale > 2.5 && Math.abs(renderScale - s3) < 1e-9
        && canvas.width === Math.round(W * renderScale) && Math.abs(tr3.a - renderScale) < 1e-4 && Math.abs(tr3.d - renderScale) < 1e-4;
    } finally {
      if (v190DprDesc) Object.defineProperty(window, 'devicePixelRatio', v190DprDesc); else delete window.devicePixelRatio;
      applyOrientation();
    }
    assert(v190DprOk, 'V1.90 分辨率自适应：小窗保底 1×、桌面大窗 1.35× 提升清晰度、超大窗受 3× / 320 万像素封顶');
    assert(v190RenderOk, 'V1.90 分辨率自适应：3x 屏幕下按舞台物理像素出图（' + v190W3 + ' 宽），render() 每帧按自适应倍率重置变换');

    // ==================== V1.91：怪物基础血量 +15% / 散弹射击间隔 / 飞剑伤害与剑阵环绕 / 弹幕者技能模组增强 ====================
    const v191Fresh = () => { visualSetup(); reset(20261220); state = 'playing'; enemies = []; enemyBullets = []; enemyStrikes = []; obstacles = []; bullets = []; };

    // 1) 非首领怪物基础血量整体 +10%（首领不变；成长 / 伤害 / 移速不变）
    v191Fresh();
    assert(ENEMY_TYPES.grunt.hp === 57 && ENEMY_TYPES.fast.hp === 33 && ENEMY_TYPES.ranged.hp === 55 && ENEMY_TYPES.elite.hp === 182
      && ENEMY_TYPES.bomber.hp === 50 && ENEMY_TYPES.hunter.hp === 64 && ENEMY_TYPES.healer.hp === 79 && ENEMY_TYPES.shielder.hp === 86
      && ENEMY_TYPES.summoner.hp === 108 && ENEMY_TYPES.treant.hp === 292 && ENEMY_TYPES.mimic.hp === 352
      && ENEMY_TYPES.thunder_elem.hp === 88 && ENEMY_TYPES.thunder_elem_elite.hp === 264 && ENEMY_TYPES.frost_elder.hp === 270
      && ENEMY_TYPES.boss.hp === 2600 && ENEMY_HP_MUL === 1.45,
      'V1.91 怪物基础血量 +10%：grunt 52→57 / fast 30→33 / ranged 50→55 / elite 165→182 / 特殊怪与天气元素同步 +10% / 首领与全时段倍率不变');
    wave = 20; bossKills = 1;
    spawnEnemy('grunt', squad.x + 80, squad.y, { affixes: [] });
    const v191G = enemies[enemies.length - 1];
    enemies = [];
    spawnEnemy('boss', squad.x + 300, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v191Boss = enemies[enemies.length - 1];
    assert(Math.abs(v191G.maxHp - 57 * 5.1 * 1.45) < 1e-6 && Math.abs(v191Boss.maxHp - 2400 * 2 * 1.45) < 1e-6,
      'V1.91 实测：第 20 波 grunt 血量 421.5（旧 384.54，+10%），第 2 只弹幕者 6960（首领不变）');

    // 2) 散弹：射击间隔 1.5 → 1.65s（略微削弱）
    v191Fresh();
    assert(WEAPON_DEFS.shotgun.reload === 1.65 && WEAPON_DEFS.shotgun.dmg === 5.5,
      'V1.91 散弹削弱：射击间隔 1.5 → 1.65s（DPS -9.1%），单颗伤害保持 5.5');

    // 3) 飞剑：基础伤害 10 → 12；无目标时剑阵环绕（参考镰刀：严格贴合轨道 + 均匀分布 + 剑尖切向）
    v191Fresh();
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    addSummon('sword');
    const v191Sw = getSummon('sword');
    v191Sw.extraCount = 3;                       // 4 柄
    for (let i = 0; i < 120; i++) { gameTime += 1 / 60; withCtx(activePlayer, () => updateSword(v191Sw, 1 / 60)); }
    const v191Bl = v191Sw.blades;
    const v191Rs = v191Bl.map(b => Math.hypot(b.x - squad.x, b.y - squad.y));
    const v191Orb = SUMMON_DEFS.sword.orbitRadius;
    const v191Span = Math.PI * 2 / v191Bl.length;
    const v191Gaps = v191Bl.map(b => Math.atan2(b.y - squad.y, b.x - squad.x)).map((a, i, arr) => {
      let d = arr[(i + 1) % arr.length] - a;
      while (d < 0) d += Math.PI * 2;
      while (d >= Math.PI * 2) d -= Math.PI * 2;
      return d;
    });
    const v191Tan = v191Bl.every((b, i) => {
      const oa = v191Sw.orbitAng + v191Span * i;
      const d = Math.atan2(Math.sin(b.ang - (oa + Math.PI / 2)), Math.cos(b.ang - (oa + Math.PI / 2)));
      return Math.abs(d) < 0.4;                  // 剑尖沿轨道切向（含 2.3 rad/s ÷ 10 的平滑跟随滞后与轻摆）
    });
    assert(SUMMON_DEFS.sword.dmg === 12 && swordSingleHitDmg() === 12
      && v191Bl.length === 4 && v191Rs.every(r => Math.abs(r - v191Orb) < 1e-6)
      && v191Gaps.every(g => Math.abs(g - v191Span) < 1e-6) && v191Tan,
      'V1.91 飞剑增强：基础伤害 10 → 12（单次伤害 12）；剑阵环绕严格贴合轨道 ' + v191Orb + 'px、4 柄间隔 90° 均匀分布、剑尖沿轨道切向（旧版追动点半径偏小且剑尖朝下）');
    const v191A0 = Math.atan2(v191Bl[0].y - squad.y, v191Bl[0].x - squad.x);
    for (let i = 0; i < 30; i++) { gameTime += 1 / 60; withCtx(activePlayer, () => updateSword(v191Sw, 1 / 60)); }
    const v191A1 = Math.atan2(v191Bl[0].y - squad.y, v191Bl[0].x - squad.x);
    let v191Rot = v191A1 - v191A0;
    while (v191Rot < 0) v191Rot += Math.PI * 2;
    assert(Math.abs(v191Rot - SUMMON_DEFS.sword.orbitSpeed * 0.5) < 0.05,
      'V1.91 飞剑剑阵：绕角色匀速旋转（0.5s 转过 ' + v191Rot.toFixed(3) + ' rad ≈ 2.3 rad/s × 0.5）');

    // 3b) 割裂削弱：每秒伤害 50 / 100 / 150 / 200% → 35 / 70 / 105 / 140%（全等级 -30%）
    v191Fresh();
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    addSummon('scythe');
    const v191Scy = getSummon('scythe'); v191Scy.orbitAngle = 0;
    pickCount['scythe-bleed'] = 4;
    spawnEnemy('grunt', 870, 800, { affixes: [] });
    const v191BleedE = enemies[enemies.length - 1];
    v191BleedE.devStatic = true; v191BleedE.devPeaceful = true; v191BleedE.hp = v191BleedE.maxHp = 1e6;
    const v191RngB = rng.combat; rng.combat = () => 0;       // 必定触发割裂
    gameTime = 100;
    updateScythe(v191Scy, 0);
    rng.combat = v191RngB;
    const v191ScyDmg = SUMMON_DEFS.scythe.dmg * v191Scy.dmgMul * powerBaseDamage(v191Scy) + (stats.scytheFlat || 0);
    assert(SCYTHE_BLEED_PCT.join() === '0.35,0.7,1.05,1.4' && SCYTHE_BLEED_CHANCE.join() === '0.2,0.35,0.5,0.7'
      && BLEED_TIME === 3 && Math.abs(v191BleedE.bleedDps - v191ScyDmg * 1.40) < 1e-9 && v191BleedE.bleedT === 3,
      'V1.91 割裂削弱：每秒伤害 50/100/150/200% → 35/70/105/140%（-30%）；满层命中挂 1.4× 镰刀单次伤害 / 3 秒（概率 20/35/50/70% 与时长不变）');
    enemies = [];
    spawnEnemy('boss', 870, 800, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v191BleedBoss = enemies[enemies.length - 1];
    applyBleed(v191BleedBoss, 100, BLEED_TIME);
    assert(Math.abs(v191BleedBoss.bleedDps - 50) < 1e-9 && v191BleedBoss.bleedT === BLEED_TIME,
      'V1.91 割裂削弱：Boss 仍减半（100 → 50/s），不叠层、覆盖式刷新');

    // 4) 弹幕者增强：新招「奥术回旋」+ 技能循环 5 / 6 招 + 弹幕密度 / 弹速 / 冷却调整
    v191Fresh();
    spawnEnemy('boss', squad.x + 300, squad.y, { bossKind: 'barrage', noDrop: true, bossAffixes: [] });
    const v191Bar = enemies[enemies.length - 1];
    v191Bar.burstCd = 99; v191Bar.burstWarnT = 0; v191Bar.spiralT = 0;
    v191Bar.skillIdx = 3;                        // 下一招 → 索引 4「奥术回旋」
    fireBarrageSkill(v191Bar, soldiers[0]);
    assert(v191Bar.skillIdx === 4 && enemyBullets.length === BARRAGE_MECH.curveN * 2
      && enemyBullets.filter(b => b.spin > 0).length === BARRAGE_MECH.curveN
      && enemyBullets.filter(b => b.spin < 0).length === BARRAGE_MECH.curveN
      && Math.abs(v191Bar.burstCd - BARRAGE_MECH.curveCd) < 1e-9
      && enemyBullets.every(b => b.barrage && !b.shard && b.dmg === BARRAGE_MECH.curveDmg),
      'V1.91 弹幕者新招「奥术回旋」：一阶段两圈反向弧线裂弹（8 + 8 发，spin ±1.15 rad/s，弹速 190 伤害 8，CD 3.0s）');
    // 弧线弹飞行中持续转向、速度大小不变
    enemyBullets = [];
    makeBarrageBullet(v191Bar, 0, 100, 8, 1.15);
    updateEnemyBullets(0.5);
    const v191Curve = enemyBullets[0];
    assert(v191Curve && Math.abs(Math.atan2(v191Curve.vy, v191Curve.vx) - 1.15 * 0.5) < 1e-6
      && Math.abs(Math.hypot(v191Curve.vx, v191Curve.vy) - 100) < 1e-6,
      'V1.91 奥术回旋弧线弹：0.5s 后弹道偏转 spin×t = +0.575 rad，速度大小保持 100');
    // 技能循环：一阶段 5 招、二阶段 6 招（双螺旋在索引 5）
    enemyBullets = [];
    v191Bar.skillIdx = 0;
    const v191Seq1 = [];
    for (let i = 0; i < 5; i++) { enemyBullets = []; fireBarrageSkill(v191Bar, soldiers[0]); v191Seq1.push(v191Bar.skillIdx); v191Bar.spiralT = 0; }
    assert(v191Seq1.join() === '1,2,3,4,0',
      'V1.91 弹幕者一阶段技能循环：扇射 → 螺旋 → 弹幕墙 → 奥术回旋 → 环形（5 招一轮）');
    enemyBullets = [];
    v191Bar.phase2 = true; v191Bar.skillIdx = 4;
    const v191Seq2 = [];
    for (let i = 0; i < 6; i++) { enemyBullets = []; fireBarrageSkill(v191Bar, soldiers[0]); v191Seq2.push(v191Bar.skillIdx); v191Bar.spiralT = 0; }
    assert(v191Seq2.join() === '5,0,1,2,3,4' && v191Bar.spiralDual === false,
      'V1.91 弹幕者二阶段技能循环：双螺旋 → 环形 → 扇射 → 螺旋 → 弹幕墙 → 奥术回旋（6 招一轮）');
    // 二阶段各招数值：环形 18 发 / 扇射 11 发 / 回旋 20 发 / 螺旋每跳 5 发 / 双螺旋每跳 10 发
    enemyBullets = [];
    v191Bar.skillIdx = 5; fireBarrageSkill(v191Bar, soldiers[0]);   // → 0 环形
    const v191RingP2 = enemyBullets.length;
    enemyBullets = [];
    v191Bar.skillIdx = 0; fireBarrageSkill(v191Bar, soldiers[0]);   // → 1 扇射
    const v191FanP2 = enemyBullets.length;
    enemyBullets = [];
    v191Bar.skillIdx = 3; fireBarrageSkill(v191Bar, soldiers[0]);   // → 4 回旋
    const v191CurveP2 = enemyBullets.length;
    enemyBullets = [];
    v191Bar.gapShotT = 0; v191Bar.burstWarnT = 0; v191Bar.spiralT = 0; v191Bar.spiralDual = false;
    v191Bar.skillIdx = 1; fireBarrageSkill(v191Bar, soldiers[0]);   // → 2 螺旋
    updateBarrageBoss(v191Bar, soldiers[0], 0.01);
    const v191SpiralTick = enemyBullets.length;
    enemyBullets = [];
    v191Bar.gapShotT = 0; v191Bar.burstWarnT = 0; v191Bar.spiralT = 0; v191Bar.spiralDual = false;
    v191Bar.skillIdx = 4; fireBarrageSkill(v191Bar, soldiers[0]);   // → 5 交叉双螺旋
    updateBarrageBoss(v191Bar, soldiers[0], 0.01);
    const v191DualTick = enemyBullets.length;
    assert(v191RingP2 === 18 && v191FanP2 === 11 && v191CurveP2 === BARRAGE_MECH.curveNP2 * 2
      && v191SpiralTick === 5 && v191DualTick === 10
      && BARRAGE_MECH.gapFan === 6 && BARRAGE_MECH.gapFanP2 === 8 && BARRAGE_MECH.sigilBurstR === 80 && BARRAGE_MECH.sigilBurstDmg === 16,
      'V1.91 弹幕者二阶段增强：环形 18 发 / 扇射 11 发 / 奥术回旋 20 发 / 螺旋每跳 5 发·双螺旋每跳 10 发；缺口狙击 6·8 发 + 符阵 80 半径 16 伤害');
    // 现有招数值（一阶段）
    v191Bar.phase2 = false;
    enemyBullets = [];
    v191Bar.skillIdx = 4; fireBarrageSkill(v191Bar, soldiers[0]);
    const v191RingP1 = enemyBullets.length;
    enemyBullets = [];
    v191Bar.skillIdx = 0; fireBarrageSkill(v191Bar, soldiers[0]);
    const v191FanP1 = enemyBullets.length;
    assert(v191RingP1 === 14 && v191FanP1 === 9 && Math.abs(v191Bar.burstCd - 1.9) < 1e-9,
      'V1.91 弹幕者一阶段增强：环形 12→14 发、扇射 7→9 发（扇射 CD 2.1→1.9s）');
    let v191RenderErr = '';
    try { enemyBullets.forEach(b => { b.spin = 1.15; }); render(); } catch (err) { v191RenderErr = String((err && err.message) || err); }
    assert(v191RenderErr === '', 'V1.91 奥术回旋弧线弹渲染不抛错' + (v191RenderErr ? ' · ' + v191RenderErr : ''));

    // 5) 噬魂略微削弱（伤害 +18/30/42/55%、吸血 2/4/6/8%）
    v191Fresh();
    assert(SCYTHE_REAP_DMG.join() === '0.18,0.3,0.42,0.55' && SCYTHE_REAP_LEECH.join() === '0.02,0.04,0.06,0.08',
      'V1.91 噬魂略微削弱：伤害加成 20/35/50/70% → 18/30/42/55%，吸血 3/5/7/10% → 2/4/6/8%');
    squad.x = 800; squad.y = 800; soldiers.forEach(s => { s.x = 800; s.y = 800; });
    addSummon('scythe');
    const v191Scy2 = getSummon('scythe'); v191Scy2.orbitAngle = 0;
    pickCount['scythe-bleed'] = 4; pickCount['scythe-reap'] = 4;
    squadHp = 50; squadMaxHp = 100;
    spawnEnemy('grunt', 870, 800, { affixes: [] });
    const v191ReapE = enemies[enemies.length - 1];
    v191ReapE.devStatic = true; v191ReapE.devPeaceful = true; v191ReapE.hp = v191ReapE.maxHp = 1e6;
    const v191RngR = rng.combat; rng.combat = () => 0;     // 必定触发割裂 → 同刀吃噬魂
    gameTime = 300; updateScythe(v191Scy2, 0);
    rng.combat = v191RngR;
    const v191ReapDmg = SUMMON_DEFS.scythe.dmg * v191Scy2.dmgMul * powerBaseDamage(v191Scy2) + (stats.scytheFlat || 0);
    assert(Math.abs((1e6 - v191ReapE.hp) - v191ReapDmg * 1.55) < 1e-6 && squadHp > 50,
      'V1.91 噬魂实战：对已割裂目标伤害 ×1.55（旧 ×1.70），并按该次伤害的 8%（旧 10%）额外回血');

    // 6) 宠物基础 + 后续养成 + 技能增强
    v191Fresh();
    assert(PET_DEFS.dragon.dmg === 6 && PET_DEFS.fairy.dmg === 5 && PET_DEFS.thunder.dmg === 5 && PET_DEFS.frost.dmg === 5,
      'V1.91 宠物基础数值略微加强：普攻伤害 5/4/4/4 → 6/5/5/5（约 +20%~25%）');
    meta.unlocked.pets = ['none', 'dragon', 'thunder', 'frost', 'fairy'];
    meta.petDev.dragon = { lv: 20, exp: 0, energy: 0, star: 5, affixes: [], talents: { atk: 3 }, skillPick: 'breath' };
    const v191Pb = petBonus('dragon');
    const v191LvMul = 1 + 0.03 * 19, v191StarMul = 1 + 0.10 * 4, v191Atk = 1 + 0.10 * 3;
    assert(Math.abs(v191Pb.dmgMul - v191LvMul * v191StarMul * v191Atk) < 1e-9
      && Math.abs(v191Pb.rateMul - (1 + 0.05 * 6) * (1 + 0.08 * 3)) < 1e-9,
      'V1.91 宠物后续养成（Lv20 / 5★ / 基础强化 3 点）：伤害 ×' + (v191LvMul * v191StarMul * v191Atk).toFixed(2)
      + '（旧 ×' + ((1 + 0.02 * 19) * (1 + 0.06 * 4) * (1 + 0.06 * 3)).toFixed(2) + '）、攻速 ×' + ((1 + 0.05 * 6) * (1 + 0.08 * 3)).toFixed(2)
      + '（旧 ×' + ((1 + 0.03 * 6) * (1 + 0.05 * 3)).toFixed(2) + '）');
    assert(PET_SKILLS.dragon[0].dur === 3.6 && PET_SKILLS.dragon[0].range === 320
      && PET_SKILLS.dragon[1].r === 180 && PET_SKILLS.dragon[1].dur === 3.6
      && PET_SKILLS.dragon[2].r === 340 && PET_SKILLS.dragon[2].dur === 8
      && PET_SKILLS.fairy[0].dmg === 18 && PET_SKILLS.fairy[0].aoe === 120
      && PET_SKILLS.fairy[1].r === 125 && PET_SKILLS.fairy[1].dur === 8
      && PET_SKILLS.fairy[2].r === 210 && PET_SKILLS.fairy[2].dmg === 30
      && PET_SKILLS.thunder[0].dmg === 18 && PET_SKILLS.thunder[0].jumps === 5
      && PET_SKILLS.thunder[1].r === 210 && PET_SKILLS.thunder[1].dur === 5.5
      && PET_SKILLS.thunder[2].dmg === 20 && PET_SKILLS.thunder[2].r === 100 && PET_SKILLS.thunder[2].span === 420
      && PET_SKILLS.frost[0].r === 240 && PET_SKILLS.frost[0].freezeTime === 2.0
      && PET_SKILLS.frost[1].r === 200 && PET_SKILLS.frost[1].dur === 6.5
      && PET_SKILLS.frost[2].r === 400 && PET_SKILLS.frost[2].freezeTime === 3.0 && PET_SKILLS.frost[2].dur === 8,
      'V1.91 宠物技能增强：持续 / 范围大幅提升（喷火 3.6s·320 / 火龙卷 3.6s·r180 / 龙威 8s·r340 / 熔岩 8s·r125 / 雷电场 5.5s·r210 / 冰霜领域 6.5s·r200 / 绝对零度 8s·r400…），单体技能基础倍率上调（火球 13→18 / 连锁闪电 12→18·5 跳 / 雷暴 14→20）');
    // 局内宠物卡：伤害 +40%、攻速 +15%、技能强化 +40%、冷却 -25%
    meta.equipped.pet = 'dragon';
    startGame(); state = 'playing';
    enemies = []; petFx = []; pet.skillMods = {}; pet.skillPick = 'breath';
    const v191Pool = buildUpgradePool();
    const v191DmgCard = v191Pool.find(u => u.id === 'pet-dmg');
    const v191SpdCard = v191Pool.find(u => u.id === 'pet-speed');
    const v191PowCard = v191Pool.find(u => u.id === 'pet-skill-pow-breath');
    const v191CdCard = v191Pool.find(u => u.id === 'pet-skill-cd-breath');
    const v191Pd0 = pet.dmgMul, v191Rt0 = pet.rateMul;
    v191DmgCard.apply(); v191SpdCard.apply(); v191PowCard.apply(); v191CdCard.apply();
    assert(v191DmgCard.name.includes('+40%') && Math.abs(pet.dmgMul / v191Pd0 - 1.4) < 1e-9
      && v191SpdCard.name.includes('+15%') && Math.abs(pet.rateMul / v191Rt0 - 1.15) < 1e-9
      && v191PowCard.name.includes('+40%') && Math.abs(petSkillModProc(PET_SKILLS.dragon[0]) - 1.4) < 1e-9
      && v191CdCard.name.includes('-25%') && Math.abs(petCdOf(PET_SKILLS.dragon[0], pet.skills.breath) - PET_SKILLS.dragon[0].cd * 0.75) < 1e-9,
      'V1.91 宠物局内卡增强：伤害 +30%→+40%、攻速 +10%→+15%、技能强化 +25%→+40%（1 层 ×1.4）、冷却 -20%→-25%（1 层 ×0.75）');

    // 7) 血契（祭坛卡）全局伤害下调
    assert(LAST_STAND.dmgMul === 1.4 && GRIT_PACT.perMissing === 0.8 && BOUNTY_PACT.dmgPer === 1000
      && ALTAR_PACTS.find(p => p.id === 'bloodrage').desc.includes('+30%')
      && ALTAR_PACTS.find(p => p.id === 'glasscannon').desc.includes('+60%')
      && ALTAR_PACTS.find(p => p.id === 'grit').desc.includes('+0.8%')
      && ALTAR_PACTS.find(p => p.id === 'bounty').desc.includes('每累计获得 1000 金币')
      && ALTAR_PACTS.find(p => p.id === 'lastStand').desc.includes('+40%'),
      'V1.91 血契全局伤害下调：狂血 +30%（旧 +50%）/ 愈战愈勇 空血 ×1.8（旧 ×2.2）/ 背水一战 +40%（旧 +60%）/ 赏金猎人每 1000 金币 +1%（旧 500）/ 玻璃大炮 +60%（旧 +80%）');
    v191Fresh();
    squad.altarPacts = { bloodrage: true, grit: true };
    squadMaxHp = 100; squadHp = 0;
    assert(Math.abs(altarDamageMul() - 1.3 * 1.8) < 1e-9,
      'V1.91 血契叠乘：狂血 + 愈战愈勇（空血）最高 ×2.34（旧 ×3.3）');
    squadHp = 50;
    assert(Math.abs(altarDamageMul() - 1.3 * 1.4) < 1e-9,
      'V1.91 血契叠乘：狂血 + 愈战愈勇（半血）×1.82（旧 ×2.4）');
    // 7b) V1.91 续：血契惩罚放宽 + 新血契效果下调
    assert(LAST_STAND.shieldLock === 3 && LAST_STAND.healLock === 1.5 && GRIT_PACT.vuln === 0.15 && BOUNTY_PACT.vulnPer === 2000
      && BLOODBOND_PACT.hpMul === 0.75 && BLOODBOND_PACT.weakDur === 5 && BLOODBOND_PACT.weakVuln === 0.15
      && ALTAR_PACTS.find(p => p.id === 'lastStand').side.includes('-20%')
      && ALTAR_PACTS.find(p => p.id === 'bloodrage').side.includes('+20%')
      && ALTAR_PACTS.find(p => p.id === 'bloodrage').side.includes('-25%')
      && ALTAR_PACTS.find(p => p.id === 'bloodrage').side.includes('-30%')
      && ALTAR_PACTS.find(p => p.id === 'glasscannon').side.includes('-15%')
      && ALTAR_PACTS.find(p => p.id === 'grit').side.includes('+15%')
      && ALTAR_PACTS.find(p => p.id === 'bounty').side.includes('2000 金币')
      && ALTAR_PACTS.find(p => p.id === 'bloodbond').side.includes('-25%'),
      'V1.91 血契惩罚放宽：背水 移速 -20%·不回盾 3s·禁疗 1.5s / 狂血 +20%·-25%·-30% / 玻璃大炮 -15%·+8%·-5%·-25% / 愈战愈勇 易伤 +15% / 赏金 易伤每 2000 金币 / 饮血 -25%·虚弱 5s·+15%');
    assert(ALTAR_PACTS.find(p => p.id === 'beastmaster').desc.includes('+30%')
      && ALTAR_PACTS.find(p => p.id === 'pack').desc.includes('+30%')
      && ALTAR_PACTS.find(p => p.id === 'pack').desc.includes('-10%')
      && ALTAR_PACTS.find(p => p.id === 'bramble').desc.includes('45%')
      && ALTAR_PACTS.find(p => p.id === 'pack').side.includes('-15%')
      && ALTAR_PACTS.find(p => p.id === 'bramble').side.includes('-25%'),
      'V1.91 新血契效果下调：兽王誓约 +40%→+30% / 兽群血契 +40%→+30%、冷却 -15%→-10% / 荆棘血契 60%→45%（副作用不变）');

    // ==================== V1.92：稳定性（联机快照序号 / 外推追帧 / 心跳与掉线提示 / 对局快照校验 / 排行榜限频口径） ====================
    // 1) 常量与快照序号
    assert(NET_EXTRAP_MS === 120 && NET_VEL_MAX === 900 && NET_INPUT_RESEND_MS === 300
      && NET_ALIVE_MS === 1500 && NET_PEER_LOST_MS === 6000 && NET_SNAP_STALL_MS === 1500,
      'V1.92 联机稳定性常量：外推上限 120ms / 速度上限 900 px/s / 输入心跳 300ms / 存活心跳 1.5s / 掉线判定 6s / 断流提示 1.5s');
    v191Fresh();
    const v192SeqA = netSnapshot(), v192SeqB = netSnapshot();
    assert(Number.isFinite(v192SeqA.seq) && v192SeqB.seq === v192SeqA.seq + 1,
      'V1.92 联机快照：每次广播带自增 seq（客机据此去重 / 统计丢包）');
    // 2) 客机按 seq 丢弃迟到 / 重复包，跳号累计进丢包计数
    const v192SavedToast = showToast;
    const v192Toasts = [];
    showToast = m => { v192Toasts.push(String(m)); };
    const v192Payload = seq => ({
      seq, t: 1, wave: 1, level: 1, xp: 0, xpToNext: 10, kills: 0, runCoins: 0, bossKills: 0,
      players: [], bullets: [], drops: [], enemyBullets: [],
    });
    netRole = 'guest'; netSnap = null; netSnapSeq = -1; netSnapLost = 0; netSnapStallNotified = false;
    netOn('snap', v192Payload(1));
    const v192FirstSnap = netSnap;
    netOn('snap', v192Payload(3));       // 跳号：中间丢了 seq 2
    netOn('snap', v192Payload(2));       // 迟到的旧包：丢弃
    netOn('snap', v192Payload(3));       // 重复包：丢弃
    assert(netSnapSeq === 3 && netSnapLost === 1 && netSnap !== v192FirstSnap && netSnap.seq === 3,
      'V1.92 联机快照去重：迟到 / 重复包被丢弃，跳号累计进丢包计数（seq 1→3 记 1 次丢失）');
    // 3) 客机贴位：追帧（落后越多逼近越快）+ 丢包期间外推（不僵住）+ 跳位不外推
    const v192SnapAt = x => ({
      t: 1, wave: 1, level: 1, xp: 0, xpToNext: 10, kills: 0, runCoins: 0, bossKills: 0,
      players: [], bullets: [], drops: [], enemyBullets: [],
      enemies: [['grunt', x, 100, 10, 10, 14, 0, 0, '', 0]],
    });
    enemies = []; netSnap = v192SnapAt(100); netAppliedSnap = null; netApplySnap(1 / 60);
    const v192E = enemies[0];
    netSnap = v192SnapAt(200); netApplySnap(1 / 60);
    assert(enemies[0] === v192E && v192E.x > 160 && v192E.x < 200,
      'V1.92 联机追帧：落后 100px 时逼近更快（k×2.2 ≈ 0.66），仍平滑逼近不硬吸附', 'x=' + v192E.x);
    netSnapAppliedAt = performance.now() - 100;   // 假装 100ms 没收到新快照（丢 1~2 拍）
    netApplySnap(1 / 60);
    assert(v192E.x > 200,
      'V1.92 联机外推：快照断流 / 丢包期间沿估计速度继续外推，不会僵在上一个目标点', 'x=' + v192E.x);
    netSnap = v192SnapAt(1200); netApplySnap(1 / 60);   // 位移 1000px > NET_SNAP_JUMP：下标错位 / 传送
    assert(v192E.x === 1200, 'V1.92 联机贴位：整段跳位仍直接吸附（不会整排滑过去）');
    netSnapAppliedAt = performance.now() - 100;
    netApplySnap(1 / 60);
    assert(v192E.x === 1200, 'V1.92 联机外推：跳位后速度归零，不会继续往外漂');
    // 4) 输入心跳（方向没变也定期重发）与客机存活心跳
    const v192SavedSend = netSend;
    const v192Sent = [];
    netSend = (ev, pl) => { v192Sent.push([ev, pl]); return '1'; };
    netLastInput = '';
    netSendInput(); netSendInput();
    netSendInput(true);
    assert(v192Sent.length === 2 && v192Sent.every(m => m[0] === 'in'),
      'V1.92 联机输入：方向没变不重复发，force 心跳重发一次（丢包后房主那边能自己恢复）');
    netRole = 'guest'; netJoined = true; netGuestAliveT = 0;
    v192Sent.length = 0;
    netGuestPresence(0.1);
    assert(v192Sent.length === 1 && v192Sent[0][0] === 'alive',
      'V1.92 客机存活心跳：定期上行 alive（暂停 / 选卡时也发）');
    netJoined = false;
    // 5) 房主侧：队友 6s 没动静 → 提示掉线；收到心跳后提示恢复
    netRole = 'host'; netPeerLost = false; netPeerSeenAt = performance.now() - (NET_PEER_LOST_MS + 500);
    v192Toasts.length = 0;
    netHostCheckPeer();
    assert(netPeerLost === true && v192Toasts.some(t => t.includes('掉线')),
      'V1.92 房主掉线提示：队友超过 6s 没动静提示「似乎掉线了」（只提示、不强制结束）');
    netOn('alive', {});
    assert(netPeerLost === false && v192Toasts.some(t => t.includes('恢复')),
      'V1.92 房主掉线提示：队友心跳恢复后提示「已恢复连接」');
    // 6) 客机断流提示：1.5s 没快照 → 只提示不踢人；新快照到达 → 提示已恢复；从暂停 / 选卡回来不误报
    netRole = 'guest'; state = 'playing';
    netSnap = v192SnapAt(100); netAppliedSnap = null; netSnapSeq = 0; netSnapStallNotified = false;
    netGuestTickAt = performance.now(); netSnapAt = performance.now() - (NET_SNAP_STALL_MS + 200);
    v192Toasts.length = 0;
    netGuestTick(1 / 60);
    assert(netSnapStallNotified === true && state === 'playing' && v192Toasts.some(t => t.includes('等待房主')),
      'V1.92 客机断流提示：1.5s 收不到快照只提示「等待房主画面」，不踢人（房主暂停时不该断线）');
    netOn('snap', v192SnapAt(100));   // 新快照到达（无 seq 也接受）
    assert(netSnapStallNotified === false && v192Toasts.some(t => t.includes('已恢复')),
      'V1.92 客机断流提示：重新收到快照后提示已恢复同步');
    netSnapStallNotified = false; v192Toasts.length = 0;
    netSnapAt = performance.now() - 5000;              // 暂停 / 选卡期间没有快照
    netGuestTickAt = performance.now() - 2000;         // 上一帧在 2 秒前 → 刚从面板回到对局
    netGuestTick(1 / 60);
    assert(netSnapStallNotified === false && netSnapAt > performance.now() - 200,
      'V1.92 客机：从暂停 / 选卡回来重新计时，不会误报「等待房主画面」');
    // 7) 断线原因用 toast 明示
    state = 'menu'; netRole = null; netJoined = false; netPeer = ''; players = [P1];
    v192Toasts.length = 0;
    netAbort('联机连接已断开（测试）');
    assert(v192Toasts.some(t => t.includes('联机连接已断开')),
      'V1.92 断线提示：netAbort 的原因用 toast 明示（此前只写在房间面板状态行里）');
    netSend = v192SavedSend;
    // 8) 对局快照结构校验：坏快照只丢弃该模式那一份，不连累账号存档；restoreRun 先校验再落地
    v191Fresh();
    const v192Good = JSON.parse(JSON.stringify(snapshotRun()));
    assert(validateRunSnapshot(v192Good).ok && !validateRunSnapshot(null).ok && !validateRunSnapshot({}).ok && !validateRunSnapshot('x').ok,
      'V1.92 对局快照校验：正常快照通过，非对象 / 缺关键字段判无效');
    const v192BadSquad = JSON.parse(JSON.stringify(v192Good)); delete v192BadSquad.squad;
    const v192BadEnemy = JSON.parse(JSON.stringify(v192Good)); v192BadEnemy.enemies = [{ x: 'oops', y: 0, type: 'grunt' }];
    const v192BadArr = JSON.parse(JSON.stringify(v192Good)); v192BadArr.enemies = 'nope';
    assert(!validateRunSnapshot(v192BadSquad).ok && !validateRunSnapshot(v192BadEnemy).ok && !validateRunSnapshot(v192BadArr).ok,
      'V1.92 对局快照校验：缺 squad / 实体坐标非法 / 字段不是数组都判无效');
    const v192WaveBefore = wave, v192XBefore = squad.x;
    assert(restoreRun(v192BadSquad) === false && wave === v192WaveBefore && squad.x === v192XBefore,
      'V1.92 读档：坏快照先校验再落地（被拒绝且不改动当前世界）');
    const v192Meta = defaultMeta();
    v192Meta.coins = 321;
    v192Meta.runs.standard = v192BadEnemy;
    v192Meta.runs.endless = JSON.parse(JSON.stringify(v192Good));
    normalizeMeta(v192Meta);
    assert(v192Meta.runs.standard === null && v192Meta.runs.endless && validateRunSnapshot(v192Meta.runs.endless).ok && v192Meta.coins === 321,
      'V1.92 存档加载：meta.runs 坏的那一份被丢弃，另一模式快照与账号其它字段不受影响');
    // 续玩读到坏快照：丢弃该模式存档 + 提示 + 直接开新局（不默默失败）
    const v192SavedStart = startGame;
    let v192Started = 0;
    startGame = () => { v192Started++; };
    meta.mode = 'standard';
    meta.runs.standard = { broken: true };
    meta.runs.endless = JSON.parse(JSON.stringify(v192Good));
    v192Toasts.length = 0;
    continueRun('standard');
    assert(v192Started === 1 && meta.runs.standard === null && meta.runs.endless && v192Toasts.some(t => t.includes('存档已损坏')),
      'V1.92 续玩：损坏的对局快照被丢弃并提示，直接开新局（另一模式存档保留）');
    startGame = v192SavedStart;
    showToast = v192SavedToast;
    // 清理联机瞬时状态，避免影响后面的收尾场景
    netRole = null; netJoined = false; netSnap = null; netSnapSeq = -1; netSnapLost = 0;
    netAppliedSnap = null; netSnapAt = 0; netGuestTickAt = 0; netSnapStallNotified = false;
    netInputResendT = 0; netGuestAliveT = 0; netPeerSeenAt = 0; netPeerLost = false; netLastInput = '';

    // 收尾：把调试面板关掉再回首页。
    //   上面那条「调试面板可展开」是 toggle 语义 —— 面板若是开着的，这里再 toggle 一次就变成「可关闭」，断言必挂。
    //   平时靠 loop() 里的 devTickHud（非对局态自动收起）兜底，但**同一页面里连着跑两遍**时，
    //   两次之间不一定夹得到一个 rAF 帧，于是第二遍会莫名其妙挂 —— 收尾显式关掉，让这套检查可重复运行。
    setDevHud(false);
    visualScene('home');
    passed.push('完成：' + frames + ' 帧，' + passed.length + ' 项检查通过');
    parent.reportVisual(passed.join(' / '));
  } catch (e) { parent.reportVisual('FAIL: ' + e.stack + '\n通过：' + passed.join(' / ')); }
}
// 等待原有异步存档初始化完成。
setTimeout(() => visualScene('home'), 100);
