// ==================== 联机对战 · 网络内核（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：Supabase Realtime public broadcast（手写 Phoenix WebSocket）/ 房主权威快照 / 客机回放 /
//      输入上行 / 快照应用 / 联机收场链路 / 打击反馈与音效同步队列（netFxQueue / netSfxQueue）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：房间大厅（建房 / 邀请 / 就位）在 js/social.js；新消息事件加在 netOn 分发与对应 host/guest 函数里。

// ==================== 双人对战 · 联机内核（V1.37） ====================
// 传输：Supabase Realtime 的 **public broadcast 频道** `room:<房间码>`，协议按 Phoenix 裸 WebSocket 手写
//   （与排行榜那个订阅同一套写法）。实测两个客户端 join 同一频道能互相收到 broadcast，
//   且 **public 频道不走 realtime.messages 的授权策略，因此不需要任何 DB 迁移**。
//
// 权威模型：**房主权威**
//   · 房主：跑完整模拟 —— 槽位 0 = 自己，槽位 1 = 客机；按固定频率广播世界快照，并接收客机的输入意图。
//   · 客机：**不跑 update()**，只上行输入、按快照回放渲染（渲染层只读世界，所以能直接复用 render()）。
//
// 消息（都是 broadcast，除 phx_join / heartbeat 外）：
//   run:start { seed, mode, host, guest }  房主开局。**只带种子与模式**，世界各自 reset(seed) 生成 ——
//              把 obstacles / vines / decorations 塞进来体积能到上百 KB，broadcast 会静默丢弃
//   run:go    {}                           客机就位，房主可以开始喂快照了
//   in        { x, y }                     客机 -> 房主：移动意图（单位向量，值变了才发；V1.92 每 300ms 心跳重发一次防丢包）
//   alive     {}                           客机 -> 房主：存活心跳（V1.92，暂停 / 选卡时也发；房主据此判断队友是否掉线）
//   snap      { seq, ... }                 房主 -> 客机：世界快照（约 18Hz；V1.92 带自增 seq，客机据此去重 / 统计丢包 / 外推）
//   fx        { shake, f }                 房主 -> 客机：打击反馈（伤害数字 / 浮动文字 / 震屏，纯表现、可丢）
//   pick      { level, cards }             房主 -> 客机：这一轮给客机抽到的候选（id + 文案）
//   pick:choose { id }                     客机 -> 房主：我选了哪张（由房主落地）
//   run:end   { won, wave, kills, level, time, coins, cause, peerCause }  房主 -> 客机：这一局的结果
//             （客机据此摆结算页；cause = 房主自己的阵亡原因，peerCause = 客机自己的）
//   run:end   { left: true }               任一方 -> 对方：我中途收场了（对方退回大厅）
// **通道的存活周期是「在房间里」，不是「这一局」**：一局结束后两边都还在房间，房主重新开局即可再打一局。
let netSocket = null;
let netTopic = '';
let netJoined = false;
let netRef = 1;
let netJoinRef = '';            // 本次 phx_join 用的 ref（服务端按它回执；**不能写死 '1'**，见 netConnect）
let netHbTimer = null;
let netJoinTimer = null;
let netRole = null;             // 'host' | 'guest'
let netPeer = '';
let netInfo = null;             // 后端下发的 Realtime 连接信息
let netStatusText = '';
let netSnap = null;             // 客机：最近一次快照（渲染目标）
let netSnapAt = 0;
let netSnapTimer = null;
let remoteInput = { x: 0, y: 0 };   // 房主：客机的移动意图
let netFxQueue = [];                // 房主：待下发的打击反馈（伤害数字 / 浮动文字）
let netSfxQueue = [];               // 房主：待下发的打击音效 key（去重后最多 NET_SFX_MAX 条）
let netHitStopPulse = 0;            // 房主：这一拍触发过的顿帧时长（**脉冲**，不是剩余时长 —— 见 triggerHitStop）
let netPeerLoadout = null;         // 房主：队友上报的局外配置（装备 / 武器词条 / 宠物，已 sanitize）
let netLoadoutPending = false;     // 房主：正在等队友那份配置（等到了 / 超时了都会转成 false）
let netLoadoutTimer = null;
const NET_LOADOUT_WAIT = 1200;      // 等队友上报配置的上限；超时就用「房主自己的那份」开局，不卡开局
const NET_HB_MS = 25000;
const NET_JOIN_TIMEOUT = 9000;
const NET_SNAP_MS = 55;             // 约 18Hz：世界快照 + 打击反馈都挂在这个节拍上
const NET_FX_MAX = 12;              // 一次最多带多少条反馈（纯表现，超出的直接丢，不值得为它排队）
const NET_SFX_MAX = 8;              // 一次最多带多少条打击音效（同上，去重后基本用不满）
const NET_SNAP_JUMP = 200;          // 客机贴位时，旧实体离新目标超过这个距离就认定「下标错位」→ 吸附而不平滑
const NET_EXTRAP_MS = 120;          // V1.92 客机外推上限：两次快照之间最多沿估计速度往前推这么久（丢 1~2 拍不显得停顿）
const NET_VEL_MAX = 900;            // V1.92 估计速度上限（px/s）；更快就当成传送 / 错位，不外推
const NET_SNAP_STALL_MS = 1500;     // V1.92 客机多久没收到快照算「画面同步变慢」（只提示、不踢人：房主暂停 / 选卡本来就不发快照）
const NET_INPUT_RESEND_MS = 300;    // V1.92 客机输入心跳：方向没变也定期重发，丢包后房主那边能自己恢复
const NET_ALIVE_MS = 1500;          // V1.92 客机存活心跳（暂停 / 选卡时也发），房主据此判断队友是否掉线
const NET_PEER_LOST_MS = 6000;      // V1.92 房主多久没收到队友任何消息算「队友掉线」（只提示，不强制结束）
let netSeq = 0;                     // 房主：快照序号（客机据此丢弃乱序 / 重复包并统计丢包）
let netSnapSeq = -1;                // 客机：已采用的最新快照序号
let netSnapLost = 0;                // 客机：本局累计丢掉几拍快照（序号跳跃数）
let netAppliedSnap = null;          // 客机：上一份贴过的快照对象（同一份快照跨帧复用 → 用来算外推时长）
let netSnapAppliedAt = 0;
let netGuestTickAt = 0;             // 客机：上一帧 netGuestTick 的时刻（间隔 > 500ms 视为刚从暂停 / 选卡回来）
let netSnapStallNotified = false;   // 客机：是否已经提示过「正在等待房主画面」
let netInputResendT = 0;            // 客机：输入心跳倒计时（秒）
let netGuestAliveT = 0;             // 客机：存活心跳倒计时（秒）
let netPeerSeenAt = 0;              // 房主：最近一次听到队友动静（输入 / 存活心跳）的时刻
let netPeerLost = false;            // 房主：是否已经提示过「队友掉线」

function netStatus(msg) {
  netStatusText = msg;
  const el = document.getElementById('coop-status');
  if (el && friendsOpen) el.textContent = msg;
}

// 拉 Realtime 连接信息（同一个接口排行榜也在用，这里只取 realtime 字段）
function netFetchInfo() {
  if (netInfo) return Promise.resolve(netInfo);
  return fetch('/api/leaderboard?limit=1')
    .then(r => (r.ok ? r.json() : {}))
    .then(d => { netInfo = d.realtime || null; return netInfo; })
    .catch(() => null);
}

// 发一条原始消息。**返回这条消息用的 ref**（'' = 没发出去）—— 调用方需要靠它认服务端的回执。
function netSendRaw(event, payload, join) {
  if (!netSocket || netSocket.readyState !== 1) return '';
  const ref = String(netRef++);
  const msg = { topic: netTopic, event, payload, ref };
  if (join) msg.join_ref = ref;
  netSocket.send(JSON.stringify(msg));
  return ref;
}

// 广播一条业务消息（对方通过 netOn 收到）
function netSend(event, payload) {
  return netSendRaw('broadcast', { type: 'broadcast', event, payload: payload || {} });
}

function netClose(reason) {
  if (netHbTimer) { clearInterval(netHbTimer); netHbTimer = null; }
  if (netJoinTimer) { clearTimeout(netJoinTimer); netJoinTimer = null; }
  if (netSnapTimer) { clearInterval(netSnapTimer); netSnapTimer = null; }
  if (netLoadoutTimer) { clearTimeout(netLoadoutTimer); netLoadoutTimer = null; }
  netLoadoutPending = false;        // 通道关了就别再等着开局了（否则那个 1.2 秒的兜底会去开一局）
  if (netSocket) {
    const s = netSocket;
    netSocket = null;
    s.onopen = s.onmessage = s.onerror = s.onclose = null;
    try { s.close(); } catch (e) {}
  }
  const wasJoined = netJoined;
  netJoined = false;
  netRole = null;
  netSnap = null;
  // V1.92：客机贴位 / 心跳 / 掉线提示的瞬时状态一并清干净，别把上一段连接的计时带进下一局
  netSnapSeq = -1;
  netSnapLost = 0;
  netAppliedSnap = null;
  netSnapAppliedAt = 0;
  netGuestTickAt = 0;
  netSnapStallNotified = false;
  netInputResendT = 0;
  netGuestAliveT = 0;
  netPeerSeenAt = 0;
  netPeerLost = false;
  if (reason && wasJoined) netStatus(reason);
  else if (wasJoined) netStatus('联机已结束');
}

// 断线 / 收场：关掉通道，双方都退回房间大厅（房间还在，能再来一局）
function netAbort(reason) {
  const msg = reason || '联机已断开';
  const inMatch = players.length > 1 || (state === 'playing' && netRole);
  netClose(msg);
  // V1.92：断线原因用 toast 明示（此前只写在房间面板的状态行里，开局后玩家根本看不到）
  if (typeof showToast === 'function') showToast(msg);
  if (!inMatch) return;
  netBackToLobby(true);        // 断线时保留结算页：这一局已经结束，没必要把结算数据收走
}

// 退回房间大厅（**不关通道** —— 通道的存活周期是「在房间里」，不是「这一局」：
//   这一局结束后双方都还在房间，房主点「开始双人对战」就能直接再来一局，不必重新进房）。
// 单人的暂停 / 结算态也要能退：把槽位还原成单人，免得残留的双人槽位被后面的单人局带进去。
// keepResult = true 时结算页保持不动（队友断线不该把正在看的结算数据收走）。
function netBackToLobby(keepResult) {
  if (netSnapTimer) { clearInterval(netSnapTimer); netSnapTimer = null; }
  players = [P1];
  activePlayer = null;
  switchTo(P1);
  P1.id = 0;                   // 客机那条会把 P1 的 id 改成 1（自己才是槽位 1），退回单人时归一
  P1.pendingPick = null; P1.pickLeft = 0; P1.pickTotal = 0;
  if (state !== 'menu' && !(keepResult && state === 'gameover')) { renderMenu(); showMenu(); }
  renderCoop();
}

// 我方主动收场（暂停里「返回主菜单 / 新游戏」、结算页的「回到大厅」）：先告诉对方再退
function netLeaveMatch() {
  // 结算页离开不用再通知：这一局的结果（run:end 结果广播）早就发过了
  if (netRole && state !== 'gameover') netSend('run:end', { left: true });
  netBackToLobby();
}

// 建立频道连接。role ∈ 'host' | 'guest'
// **resolve 的时机是 `phx_join` 被服务端确认之后，不是 WebSocket 刚连上** ——
// 早于确认就发广播会被服务端直接丢掉（实测：房主的 run:start 就是这么丢的），
// 这是个很容易踩的坑，改这里务必保留「等 join 确认」这一条。
function netConnect(code, role) {
  const topic = `realtime:room:${code}`;
  if (netJoined && netSocket && netTopic === topic && netRole === role) return Promise.resolve(true);
  netClose();
  if (!code || !coopAvailable()) return Promise.resolve(false);
  return netFetchInfo().then(rt => new Promise(resolve => {
    if (!rt || typeof WebSocket !== 'function') {
      netStatus('联机通道不可用（缺 Realtime 配置）');
      resolve(false);
      return;
    }
    netRole = role;
    netTopic = topic;
    let settled = false;
    const finish = ok => { if (!settled) { settled = true; resolve(ok); } };
    const ws = new WebSocket(`${rt.url}?apikey=${encodeURIComponent(rt.key)}&vsn=1.0.0`);
    netSocket = ws;

    ws.onopen = () => {
      if (netSocket !== ws) return;
      // **记住这次 join 用的 ref**：服务端的回执按它回来。**不能写死 '1'** ——
      // netRef 是全局自增且不随 netClose 清零，写死 '1' 会导致「退出房间后再建一次 / 之前发过任何广播」
      // 时回执永远对不上 → 卡满 NET_JOIN_TIMEOUT → 误报「联机通道未响应」。（V1.37 修）
      netJoinRef = netSendRaw('phx_join', { config: { broadcast: { self: false } } }, true);
      netHbTimer = setInterval(() => {
        if (netSocket === ws) netSocket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: 'hb' }));
      }, NET_HB_MS);
      netJoinTimer = setTimeout(() => {
        if (netSocket === ws && !netJoined) { netAbort('联机通道未响应（可能是网络或 Realtime 配置问题）'); finish(false); }
      }, NET_JOIN_TIMEOUT);
    };

    ws.onmessage = ev => {
      if (netSocket !== ws) return;
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.event === 'phx_reply') {
        if (m.ref === netJoinRef) {          // 只认「本次 join」的回执（见 netJoinRef 的注释）
          netJoined = !!(m.payload && m.payload.status === 'ok');
          if (netJoinTimer) { clearTimeout(netJoinTimer); netJoinTimer = null; }
          if (!netJoined) netAbort('联机频道加入失败');
          finish(netJoined);
        }
        return;
      }
      if (m.event === 'phx_error' || m.event === 'phx_close') { netAbort('联机连接被关闭'); finish(false); return; }
      if (m.event !== 'broadcast') return;
      const p = m.payload || {};
      netOn(p.event, p.payload || {});
    };

    ws.onerror = () => { if (netSocket === ws) { netAbort('联机连接出错'); finish(false); } };
    ws.onclose = () => { if (netSocket === ws) { netAbort('联机连接已断开'); finish(false); } };
  }));
}

// 房主侧：听到队友动静（输入 / 存活心跳）→ 记时刻；之前提示过掉线就补一句已恢复（V1.92）
function netPeerSeen() {
  if (netRole !== 'host') return;
  netPeerSeenAt = performance.now();
  if (netPeerLost) {
    netPeerLost = false;
    if (typeof showToast === 'function') showToast('队友已恢复连接');
    coopStatusSet('队友已恢复连接');
  }
}

// 房主侧：队友太久没动静就提示掉线（只提示不强制结束 —— 房主可以自己收场；恢复后 netPeerSeen 会再提示）
function netHostCheckPeer() {
  if (netRole !== 'host' || !netPeerSeenAt || netPeerLost) return;
  if (performance.now() - netPeerSeenAt <= NET_PEER_LOST_MS) return;
  netPeerLost = true;
  const msg = '队友似乎掉线了（仍在等待重连…）';
  if (typeof showToast === 'function') showToast(msg);
  coopStatusSet(msg);
}

// 收到对方消息
function netOn(event, p) {
  if (event === 'run:start') { netGuestBegin(p); return; }
  if (event === 'run:go') { if (netRole === 'host') netStartSnapshots(); return; }
  if (event === 'in') {
    remoteInput.x = Number(p.x) || 0; remoteInput.y = Number(p.y) || 0;
    netPeerSeen();
    return;
  }
  if (event === 'alive') { netPeerSeen(); return; }   // V1.92：客机存活心跳（暂停 / 选卡时也发）
  if (event === 'snap') {
    // V1.92：带序号的快照 —— 迟到的旧包 / 重复包直接丢弃；序号跳号 = 中间丢了几拍（累计进 netSnapLost）
    if (Number.isFinite(p.seq)) {
      if (p.seq <= netSnapSeq) return;
      if (netSnapSeq >= 0) netSnapLost += Math.max(0, p.seq - netSnapSeq - 1);
      netSnapSeq = p.seq;
    }
    netSnap = p;
    netSnapAt = performance.now();
    if (netSnapStallNotified) {          // 断流后第一帧新快照：提示已恢复
      netSnapStallNotified = false;
      if (typeof showToast === 'function') showToast('已恢复与房主的同步');
      coopStatusSet('已恢复与房主的同步');
    }
    return;
  }
  if (event === 'fx') { netGuestFx(p); return; }   // 打击反馈（纯表现）
  // 局外配置（V1.37）：房主开局前先要一份，好按队友自己的装备 / 宠物造槽位 1（见 netHostBegin）。
  //   两条都**只在对应角色上生效**，避免万一收到自己那条广播时来回应答。
  if (event === 'loadout:req') { if (netRole === 'guest') netSend('loadout', buildLoadout()); return; }
  if (event === 'loadout') {
    if (netRole === 'host') { netPeerLoadout = sanitizeLoadout(p); netHostGo(); }   // 没在等就是过期的，netHostGo 自己会跳过
    return;
  }
  // 各自选卡（V1.37）：房主把给客机抽好的候选发过来 / 客机把选择回给房主
  if (event === 'pick') { netGuestPick(p); return; }
  if (event === 'pick:choose') { resolvePick(players[1], p.id); return; }
  if (event === 'run:end') { netOnEnd(p); return; }
}

// 「这一局结束了」两类消息共用一个事件名：
//   · 房主 → 客机：**结果广播**（带 won / wave / kills / level / time / coins / cause）→ 客机摆出结算页
//   · 任一方 → 对方：**中途收场**（`left: true`）→ 对方退回大厅
// 注意这里**都不关通道** —— 通道跟着「在房间里」走（见 netBackToLobby），所以随时能再来一局。
function netOnEnd(p) {
  const left = !p || !!p.left;
  if (netRole === 'host') {
    // 客机提前收场：房主也回大厅（已在结算页就只提示，不打断他看结算）
    if (left) {
      coopStatusSet(`${netPeer || '队友'} 结束了这一局`);
      if (state !== 'gameover') netBackToLobby(true);
    }
    return;
  }
  if (left) {
    coopStatusSet(`${netPeer || '房主'} 结束了这一局`);
    netBackToLobby(true);
    return;
  }
  // 客机侧：房主下发的这一局结果 —— 客机自己的模拟没跑过，所以数字全用房主那份；
  // 阵亡原因优先用「客机自己那一份」（房主替它记着，扣血按 owner 分账）；
  // 按玩家拆的战绩也来自房主下发（`p.stats`），「我」是哪一条由本端自己认（客机 localPlayer() 恒为 id 1）。
  renderGameOverPanel({
    win: !!p.won, manual: !!p.manual, wave: Number(p.wave) || 0, kills: Number(p.kills) || 0, level: Number(p.level) || 0,
    time: Number(p.time) || 0, coins: Number(p.coins) || 0, causeKey: p.peerCause || p.cause || '', fromNet: true,
    stats: p.stats, meId: localPlayer().id,
  });
  setState('gameover');
  coopStatusSet(`这一局结束了（房主 ${netPeer} 结算）`);
}

// ==================== 房主侧 ====================

// 开局（第一步）：先跟队友要它的**局外配置**（装备 / 武器词条 / 宠物）。
//   为什么必须先要：队友槽位要按**它自己**的配置来造（见 coopSpawnLocalAlly / applyLoadout），
//   而 `reset()` 里那套装备逻辑读的是**房主自己**的 `meta` —— 不等这份数据，客机这一局就只有
//   房主那把裸武器（没有词条、没有宠物）。拿到就立刻开局；队友没回（不在 / 消息丢了）也照常开局，
//   只是退回「用房主自己的配置」= V1.37 之前的行为，**绝不卡住开局**。
function netHostBegin() {
  if (!coopRoom || coopRoom.host !== currentUser) return;
  if (!coopRoom.guest) { coopStatusSet('等好友进房才能开局'); return; }
  netPeer = coopRoom.guest;
  netLoadoutPending = true;
  coopStatusSet(`正在同步 ${netPeer} 的装备…`);
  netSend('loadout:req', {});
  clearTimeout(netLoadoutTimer);
  netLoadoutTimer = setTimeout(() => netHostGo(), NET_LOADOUT_WAIT);
}

// 开局（第二步）：生成世界 -> 按队友的局外配置建槽位 1 -> 广播 run:start
function netHostGo() {
  if (!netLoadoutPending) return;          // 已经开过了（超时那一支跑过、或队友回了两条）
  netLoadoutPending = false;
  clearTimeout(netLoadoutTimer);
  if (!coopRoom || coopRoom.host !== currentUser) return;   // 等配置的这 1.2 秒里退了房 / 解散了房间
  const code = coopRoom.code;
  coopStatusSet('正在建立联机通道…');
  startGame();                                  // 房主先按正常流程开一局（世界在这里生成）
  const seed = runSeed, mode = runMode;
  coopSpawnLocalAlly(netPeerLoadout);            // 槽位 1 = 客机（按它自己的局外配置）
  players[1].name = netPeer;
  players[0].name = currentUser;
  netConnect(code, 'host').then(ok => {
    if (!ok) return;
    setState('playing');
    closeFriends();                             // 开局后收起好友 / 房间面板，别盖住战场
    // **开局消息只带种子，不带整张世界** —— 把 obstacles / vines / decorations 塞进去体积能到上百 KB，
    // Supabase 的 broadcast 会直接丢弃超限消息（实测：收不到、也不报错，非常难查）。
    // 两边各自 reset(seed) 即可得到同一张地图：世界的生成只走 rngWorld，与账号的装备 / 外观无关。
    const sent = netSend('run:start', { seed, mode, host: currentUser, guest: netPeer });
    netStartSnapshots();
    coopStatusSet(sent
      ? `对局开始：${currentUser} vs 关卡（队友 ${netPeer}）`
      : '开局广播发送失败（联机通道可能已断开）');
  });
}

// 房主按固定频率把世界快照广播给客机（顺带把这一拍的打击反馈带上）
function netStartSnapshots() {
  if (netSnapTimer) clearInterval(netSnapTimer);
  netFxQueue.length = 0;      // 新的一局：别把上一局没发完的反馈带过来
  netSfxQueue.length = 0;
  netHitStopPulse = 0;
  netPeerSeenAt = performance.now();   // V1.92：开局重新计队友存活（给足 NET_PEER_LOST_MS 的宽限）
  netPeerLost = false;
  netSnapTimer = setInterval(() => {
    if (!netJoined || !isLive()) return;
    netSend('snap', netSnapshot());
    netSendFx();
    netHostCheckPeer();                // V1.92：队友太久没动静 → 提示一次掉线
  }, NET_SNAP_MS);
}

// 打击反馈：伤害数字 / 浮动文字 / 屏幕抖动 / 打击音效 / 顿帧。**纯表现** —— 丢了不影响判定，所以不重发、不排队。
//   客机不跑模拟，这些数据在它那边永远不会产生，没有这一条它打怪就是「怪默默掉血、静音、也不顿帧」。
function netSendFx() {
  const f = netFxQueue.splice(0, NET_FX_MAX);
  netFxQueue.length = 0;                       // 超出的直接丢
  const snd = netSfxQueue.splice(0, NET_SFX_MAX);
  netSfxQueue.length = 0;
  const stop = netHitStopPulse;
  netHitStopPulse = 0;
  const s = Math.round(shake * 10) / 10;
  if (!f.length && !snd.length && !stop && s < 0.5) return;   // 什么都没发生：不发
  netSend('fx', { shake: s, f, snd, stop: Math.round(stop * 1000) / 1000 });
}

// 客机：把房主下发的打击反馈摆到自己的表现层上（伤害数字 / 浮动文字 / 震屏 / 音效 / 顿帧）。
//   写的是 damageNumbers / shake / hitStop —— 前两个是纯表现数据，hitStop 走 loop() 那条既有的
//   「冻结逻辑、渲染照常」通道（客机那边冻结的就是「贴快照 + 推表现层」，效果与房主一致）。
function netGuestFx(p) {
  const list = Array.isArray(p && p.f) ? p.f : [];
  for (const a of list) {
    if (!a || a.length < 5) continue;
    if (a[4]) damageNumbers.push({ x: a[0], y: a[1], text: a[2], color: a[3], life: 1.4, vy: -40 });
    else damageNumbers.push({ x: a[0], y: a[1], value: a[2], color: a[3], crit: !!a[5], life: a[5] ? 1.0 : 0.8, vy: -55 });
  }
  const s = Number(p && p.shake) || 0;
  if (s > shake) shake = s;
  // 打击音效：照房主报过来的事件重放一遍（客机自己的音效设置与节流照常生效）
  const snd = Array.isArray(p && p.snd) ? p.snd : [];
  for (const k of snd) {
    const fn = SFX_BY_KEY[k];
    if (fn) fn();
  }
  // 顿帧：只收「触发过」的脉冲，不会与本地已有的顿帧互相抵消（取较长者）
  const stop = Number(p && p.stop) || 0;
  if (stop > hitStop) hitStop = stop;
}

// 把渲染需要的字段挑出来（不传判定用的计时器/集合，省带宽；坐标压到 1 位小数）
const r1 = v => Math.round(v * 10) / 10;
function netSnapshot() {
  return {
    seq: ++netSeq,               // V1.92：自增序号（客机据此丢弃迟到 / 重复包并统计丢包）
    t: r1(gameTime), wave, level, xp: r1(xp), xpToNext,
    kills, runCoins, bossKills,
    players: players.map(p => ({
      id: p.id, name: p.name || '',
      x: r1(p.squad.x), y: r1(p.squad.y), aim: r1(p.squad.aimAng),
      hp: r1(p.hp), hpMax: r1(p.hpMax),
      shield: r1(p.squad.shield), shieldMax: p.squad.shieldMax,
      net: r1(p.squad.netT || 0),
      burnT: r1(p.squad.burnT || 0), burnDps: r1(p.squad.burnDps || 0),
      frostT: r1(p.squad.frostT || 0), frostStacks: p.squad.frostStacks || 0,
      freezeT: r1(p.squad.freezeT || 0),
      barrageSigil: p.squad.barrageSigil || 0, barrageSigilT: r1(p.squad.barrageSigilT || 0),
      mimicStacks: p.squad.mimicStacks || 0, mimicSlowT: r1(p.squad.mimicSlowT || 0),
      paralyzeT: r1(p.squad.paralyzeT || 0), thunderMarkT: r1(p.squad.thunderMarkT || 0),
      soldiers: p.soldiers.map(s => [r1(s.x), r1(s.y)]),
      weapon: (p.weapons[0] && p.weapons[0].type) || null,
    })),
    enemies: enemies.map(e => [e.type, r1(e.x), r1(e.y), r1(e.hp), r1(e.maxHp), e.r, r1(e.facing || 0),
      (e.frostT > 0 ? 1 : 0) | (e.burnT > 0 ? 2 : 0) | (e.freezeT > 0 ? 4 : 0) | (e.paralyzeT > 0 ? 8 : 0),
      e.kind || '', (e.elite ? 1 : 0) | (e.mindless ? 2 : 0) | (e.contractMinion ? 4 : 0), e.eliteKind || '', e.heat || 0,
      r1(e.shield || 0), r1(e.shieldMax || 0),
      (e.bossAffixes && e.bossAffixes.length) ? e.bossAffixes.join(',') : '',
      r1(e.frostAccum || 0)]),   // V1.67：首领词条（HUD 展示）；V1.79b：霜冻累积

    bullets: bullets.map(b => [r1(b.x), r1(b.y), b.r, b.color]),
    drops: drops.map(d => [r1(d.x), r1(d.y), d.value, d.r]),
    chests: chests.map(c => [0, r1(c.x), r1(c.y)]),
    tombs: tombs.map(t => [0, r1(t.x), r1(t.y), r1(t.hp / (t.maxHp || 1)), r1(t.life), t.used ? 1 : 0]),
    cages: cages.map(c => [r1(c.t), r1(c.dur), c.kind, c.poly.map(p => [r1(p.x), r1(p.y)])]),
    enemyBullets: enemyBullets.map(b => [r1(b.x), r1(b.y), b.r, b.color,
      (b.net ? 1 : 0) | (b.barrage ? 2 : 0) | (b.shard ? 4 : 0)]),   // V1.67：+ 弹幕者特殊弹标记
    // V1.50：织网者落点技能（补网 / 落石）—— [kind, x, y, r, t, maxT, phase(0=warn/1=active/2=zone)]
    // V1.78：kind 扩展 0=落石 1=网 2=符印 3=岩浆带 4=霜寒带 5=地火喷发 6=火爆裂 7=冰爆裂
    // V1.79：8=雷暴落雷 9=火星雨 10=暴风雪冰晶
    // V1.84：11/12/13=场景事件（火 / 冰 / 毒），14/15=场景专属精英（火 / 冰）
    strikes: enemyStrikes.map(s => {
      const sk = s.kind === 'net' ? 1 : s.kind === 'sigil' ? 2
        : s.kind === 'zone' ? (s.zone === 'lava' ? 3 : 4)
          : s.kind === 'erupt' ? 5 : s.kind === 'burst' ? (s.elem === 'ice' ? 7 : 6)
            : s.kind === 'thunder' ? 8 : s.kind === 'ember' ? 9 : s.kind === 'blizzard' ? 10
              : s.kind === 'scene_event' ? (s.elem === 'ice' ? 12 : s.elem === 'poison' ? 13 : 11)
                : s.kind === 'scene_elite' ? (s.elem === 'ice' ? 15 : 14) : 0;
      const ph = s.phase === 'active' ? 1 : (s.phase === 'zone' ? 2 : 0);
      return [sk, r1(s.x), r1(s.y), s.r, r1(s.t), r1(s.maxT || 1), ph];
    }),
    // V1.51：毁灭树人投掷物 / 种子 / 友方树灵（客机表现层用）
    ruinShots: ruinShots.map(s => [s.kind === 'ruinKick' ? 1 : 0, r1(s.tx), r1(s.ty), r1(s.sx), r1(s.sy), s.r, r1(s.t), r1(s.dur || 1)]),
    seeds: ruinSeeds.map(s => [s.kind === 'shrub' ? 1 : 0, r1(s.x), r1(s.y), r1(s.t), r1(s.maxT || 1)]),
    allies: forestAllies.map(a => [0, r1(a.x), r1(a.y), a.r]),
    // V1.74：场景变换 + 玩家负面状态（客机表现层同步）
    scene: sceneId, sceneFade: r1(sceneFadeT || 0),
    // V1.84：场景事件（客机表现层同步：事件名 / 剩余时间 / 滤镜）
    sceneEvent: sceneEventId, sceneEventT: r1(sceneEventT || 0), sceneEventDur: r1(sceneEventDur || 0),
    // V1.79：短时天气（客机表现层同步：天气名 / 剩余时间 / 风向 / 雾区酸池血池）
    weather: weatherId, weatherT: r1(weatherT), weatherDur: r1(weatherDur), wind: r1(weatherWindAng),
    wzones: weatherZones.map(z => [WEATHER_ZONE_KIND[z.kind] || 0, r1(z.x), r1(z.y), z.r, r1(z.t), r1(z.maxT || 1)]),
  };
}

// ==================== 客机侧 ====================

// 收到房主的开局消息：按同一份世界数据进对局
function netGuestBegin(p) {
  if (netRole && netRole !== 'guest') return;
  netPeer = p.host || '';
  netRole = 'guest';
  reset(p.seed);                                // 同一 seed -> 两边生成同一张地图（世界只走 rngWorld）
  runMode = p.mode || runMode;
  terrainCache = null;
  // 槽位重排：0 = 房主（远端），1 = 我（本机）。reset() 之后 P1 就是「我」，所以改它的 id 落到槽位 1，
  // 前面补一个空壳的房主槽位；小兵身上的 owner 也要跟着改，否则会被算到房主头上。
  const me = P1;
  me.id = 1;
  me.name = currentUser;
  me.soldiers.forEach(s => { s.owner = 1; });
  const host = makePlayer(0);
  host.name = p.host || '房主';
  host.squad = {
    x: WORLD.w / 2, y: WORLD.h / 2,
    shield: 0, shieldMax: 0, shieldRegenTimer: 0, invulnT: 0, invulnCdT: 0, aimAng: -Math.PI / 2,
  };
  players = [host, me];
  activePlayer = me;                            // 全局仍然代表「我」
  captureCtx(me);
  netSnap = null;
  netLastInput = '';
  // V1.92：新一局的贴位 / 心跳 / 提示状态全部归零
  netSnapSeq = -1; netSnapLost = 0; netSnapAt = 0;
  netAppliedSnap = null; netSnapAppliedAt = 0; netGuestTickAt = 0;
  netSnapStallNotified = false; netInputResendT = 0; netGuestAliveT = 0;
  setState('playing');
  initAudio();
  startMusic();
  applyOrientation();
  closeFriends();                               // 开局后收起面板，别盖住战场
  netSend('run:go', {});                        // 告诉房主「我到位了」
  coopStatusSet(`对局开始：房主 ${netPeer}`);
}

// 客机的时间片：**不跑模拟**，只把最新快照贴回全局，然后照常渲染
function netGuestTick(dt) {
  const now = performance.now();
  // V1.92：上一次 Tick 超过 500ms 前 —— 说明刚从暂停 / 选卡 / 结算面板回来，这期间没有快照是正常的：
  //   重新计时，避免一回到对局就误报「画面同步变慢」。
  if (now - netGuestTickAt > 500) {
    netSnapAt = netSnap ? now : 0;
    netSnapStallNotified = false;
    netInputResendT = 0;
  }
  netGuestTickAt = now;
  netApplySnap(dt);
  // 客机不跑 update()，但**表现层的寿命仍然要减**：伤害数字 / 屏幕抖动都是在 update() 尾部推进的，
  // 少了这一步它们会永远留在屏幕上，而且越积越多 —— 表现就是「伤害数字不消失 + 越玩越卡」。（V1.37 修）
  // （粒子 / 冲击波 / 波次横幅这些同上，但它们只由房主的模拟产生、没进快照，客机这边本来就是空的。）
  updateDamageNumbers(dt);
  shake = Math.max(0, shake - dt * 50);
  updateCamera();
  // V1.92：输入心跳 —— 方向没变也定期重发（丢包后房主那边能自己恢复，不会一直沿着旧方向走）
  netInputResendT -= dt;
  if (netInputResendT <= 0) { netInputResendT = NET_INPUT_RESEND_MS / 1000; netSendInput(true); }
  // V1.92：快照断流提示（只提示、不踢人 —— 房主暂停 / 选卡时本来就不发快照，不能据此判定断线）
  if (netRole === 'guest' && netSnapAt > 0 && state === 'playing' && now - netSnapAt > NET_SNAP_STALL_MS && !netSnapStallNotified) {
    netSnapStallNotified = true;
    const msg = '画面同步变慢：正在等待房主的最新画面…';
    if (typeof showToast === 'function') showToast(msg);
    coopStatusSet(msg);
  }
}

// 客机：每帧按最新快照把世界「贴」回全局（渲染层只读，所以贴完直接 render() 即可）
//   两条要点：
//   · **位置平滑逼近，不硬吸附** —— 快照只有约 18Hz，直接吸附看着就是一顿一顿的；
//     `k` 按帧长算（与刷新率无关），高刷屏不会因此追得更快。
//   · **复用同一批对象** —— 每帧重建上百个敌人 / 子弹对象会让 GC 频繁介入，这是客机发卡的主因之一。
function netApplySnap(dt) {
  if (!netSnap) return;
  const s = netSnap;
  const now = performance.now();
  const snapIsNew = s !== netAppliedSnap;
  if (snapIsNew) { netAppliedSnap = s; netSnapAppliedAt = now; }
  // V1.92：离「这份快照首次贴上」过了多久 —— 外推时长就用它（最多 NET_EXTRAP_MS）：丢包 / 两拍之间不让实体僵住
  const snapAge = Math.min(NET_EXTRAP_MS / 1000, Math.max(0, (now - netSnapAppliedAt) / 1000));
  const lerp = (cur, want, k) => cur + (want - cur) * k;
  const k = Math.min(1, dt * 18);              // ≈ 0.30 @60fps
  // V1.74：房主换场 → 客机跟着换场景与地形（客机不跑模拟，只更新表现）
  if (s.scene && SCENE_DEFS[s.scene] && s.scene !== sceneId) {
    sceneFadeFrom = sceneId;
    sceneId = s.scene;
    sceneShiftCount++;
    sceneFadeT = SCENE_CFG.fadeTime;
    terrainCache = null;
    addSceneTerrains((runSeed >>> 0));   // V1.83：与房主同样「保留旧地形 + 补新场景地形」（同种子 + 同换场次数 → 同一份）
  }
  if (Number.isFinite(s.sceneFade)) sceneFadeT = Math.max(0, s.sceneFade);
  // V1.84：场景事件表现同步（客机不跑模拟，只贴事件 id / 剩余时间）
  const v184NetEv = sceneEventDef();
  sceneEventId = v184NetEv && s.sceneEvent === v184NetEv.id ? s.sceneEvent : '';
  if (Number.isFinite(s.sceneEventT)) sceneEventT = Math.max(0, s.sceneEventT);
  if (Number.isFinite(s.sceneEventDur)) sceneEventDur = Math.max(0, s.sceneEventDur);
  // V1.79：天气表现同步（客机不跑模拟，只贴天气 id / 剩余时间 / 风向 / 天气区域）
  weatherId = WEATHER_DEFS[s.weather] ? s.weather : '';
  if (Number.isFinite(s.weatherT)) weatherT = Math.max(0, s.weatherT);
  if (Number.isFinite(s.weatherDur)) weatherDur = Math.max(0, s.weatherDur);
  if (Number.isFinite(s.wind)) weatherWindAng = s.wind;
  applySnapList(weatherZones, s.wzones || [], k, false, (e, a) => {
    e.kind = a[0] === 0 ? 'fog' : a[0] === 1 ? 'acid' : 'blood';
    e.r = a[3]; e.t = a[4]; e.maxT = a[5];
  });
  (s.players || []).forEach(sp => {
    const p = players[sp.id];
    if (!p) return;
    const isLocal = p === activePlayer;
    const sq = isLocal ? squad : p.squad;
    const wasFirst = sq.__net;
    if (wasFirst) { sq.x = lerp(sq.x, sp.x, k); sq.y = lerp(sq.y, sp.y, k); }
    else { sq.x = sp.x; sq.y = sp.y; sq.__net = true; }
    sq.aimAng = sp.aim;
    p.hp = sp.hp; p.hpMax = sp.hpMax;
    if (isLocal) { squadHp = sp.hp; squadMaxHp = sp.hpMax; } else { p.hp = sp.hp; p.hpMax = sp.hpMax; }
    sq.shield = sp.shield; sq.shieldMax = sp.shieldMax;
    sq.netT = sp.net || 0;                     // V1.38：被网缠住的显示
    sq.burnT = sp.burnT || 0; sq.burnDps = sp.burnDps || 0;
    sq.frostT = sp.frostT || 0; sq.frostStacks = sp.frostStacks || 0;
    sq.freezeT = sp.freezeT || 0;              // V1.74：场景负面状态显示
    sq.barrageSigil = sp.barrageSigil || 0; sq.barrageSigilT = sp.barrageSigilT || 0;   // V1.76：弹幕符印层数
    sq.mimicStacks = sp.mimicStacks || 0; sq.mimicSlowT = sp.mimicSlowT || 0;          // V1.78：宝箱怪咬伤层数
    sq.paralyzeT = sp.paralyzeT || 0; sq.thunderMarkT = sp.thunderMarkT || 0;          // V1.79：麻痹 / 引雷
    const arr = isLocal ? soldiers : p.soldiers;
    const want = sp.soldiers || [];
    if (arr.length !== want.length) {
      arr.length = 0;
      want.forEach(() => arr.push({ x: 0, y: 0, owner: sp.id }));
    }
    arr.forEach((sd, i) => {
      const t = want[i];
      if (!t) return;
      if (sd.__net) { sd.x = lerp(sd.x, t[0], k); sd.y = lerp(sd.y, t[1], k); }
      else { sd.x = t[0]; sd.y = t[1]; sd.__net = true; }
      sd.owner = sp.id;
    });
  });
  // 敌人 / 掉落：慢速、被盯着的实体 → 平滑逼近（下标的旧实体离新目标太远就直接吸附，见 applySnapList）
  applySnapList(enemies, s.enemies || [], k, true, (e, a) => {
    e.type = a[0]; e.hp = a[3]; e.maxHp = a[4]; e.r = a[5]; e.facing = a[6];
    e.frostT = (a[7] & 1) ? 1 : 0; e.burnT = (a[7] & 2) ? 1 : 0; e.freezeT = (a[7] & 4) ? 1 : 0;
    e.paralyzeT = (a[7] & 8) ? 0.4 : 0;
    e.kind = a[8] || undefined; e.elite = !!(a[9] & 1); e.mindless = !!(a[9] & 2); e.contractMinion = !!(a[9] & 4); e.eliteKind = a[10] || undefined; e.dead = false;
    e.heat = a[11] || 0;   // V1.45 过热层数（客机也显示）
    e.shield = a[12] || 0; e.shieldMax = a[13] || 0;   // V1.55：客机也显示护盾条
    e.bossAffixes = a[14] ? String(a[14]).split(',') : [];   // V1.67：客机 HUD 也显示首领词条
    e.frostAccum = a[15] || 0;   // V1.79b：霜冻累积条
  }, snapAge, now, snapIsNew);
  applySnapList(drops, s.drops || [], k, true, (e, a) => { e.value = a[2]; e.r = a[3]; }, snapAge, now, snapIsNew);
  applySnapList(chests, s.chests || [], k, false, (e, a) => { e.r = 13; });   // V1.55：宝箱同步
  // V1.56：剑冢与组合囚笼同步
  applySnapList(tombs, s.tombs || [], k, false, (e, a) => { e.r = 13; e.hp = a[3] || 0; e.maxHp = 1; e.life = a[4] || 0; e.used = !!a[5]; e.dead = false; });
  cages = (s.cages || []).map(a => ({ t: a[0], dur: a[1], kind: a[2], poly: (a[3] || []).map(p => ({ x: p[0], y: p[1] })) }));
  // 子弹：数量多、寿命短、下标错位频繁 → 只复用对象、位置仍吸附（平滑反而会「滑向旁边的子弹」）
  applySnapList(bullets, s.bullets || [], k, false, (e, a) => { e.r = a[2]; e.color = a[3]; e.vx = 0; e.vy = 0; });
  applySnapList(enemyBullets, s.enemyBullets || [], k, false, (e, a) => {
    e.r = a[2]; e.color = a[3];
    e.net = !!(a[4] & 1); e.barrage = !!(a[4] & 2); e.shard = !!(a[4] & 4);   // V1.67：特殊弹样式
  });
  applySnapList(enemyStrikes, s.strikes || [], k, false, (e, a) => {
    const c = a[0] | 0;
    e.kind = c === 1 ? 'net' : c === 2 ? 'sigil' : c === 3 || c === 4 ? 'zone' : c === 5 ? 'erupt'
      : c === 6 || c === 7 ? 'burst' : c === 8 ? 'thunder' : c === 9 ? 'ember' : c === 10 ? 'blizzard'
        : (c >= 11 && c <= 13) ? 'scene_event' : (c === 14 || c === 15) ? 'scene_elite' : 'rock';
    if (c === 3 || c === 4) { e.zone = c === 3 ? 'lava' : 'frost'; e.tickEvery = 0.5; e.tick = 0; }
    if (c === 6 || c === 7) e.elem = c === 7 ? 'ice' : 'fire';
    if (c === 8) e.elem = 'lightning';
    if (c === 9) e.elem = 'fire';
    if (c === 10) e.elem = 'ice';
    if (c === 11 || c === 14) e.elem = 'fire';
    if (c === 12 || c === 15) e.elem = 'ice';
    if (c === 13) e.elem = 'poison';
    if (c >= 11 && c <= 15) e.label = '';
    e.r = a[3]; e.t = a[4]; e.maxT = a[5]; e.phase = a[6] === 1 ? 'active' : (a[6] === 2 ? 'zone' : 'warn');
  });
  applySnapList(ruinShots, s.ruinShots || [], k, false, (e, a) => { e.kind = a[0] ? 'ruinKick' : 'ruinTree'; e.tx = a[1]; e.ty = a[2]; e.sx = a[3]; e.sy = a[4]; e.r = a[5]; e.t = a[6]; e.dur = a[7]; });
  applySnapList(ruinSeeds, s.seeds || [], k, false, (e, a) => { e.kind = a[0] ? 'shrub' : 'treant'; e.t = a[3]; e.maxT = a[4]; });
  applySnapList(forestAllies, s.allies || [], k, false, (e, a) => { e.r = a[3]; e.hp = 1; });
  gameTime = s.t; wave = s.wave; kills = s.kills; runCoins = s.runCoins;
  level = s.level; xp = s.xp; xpToNext = s.xpToNext;
}

// 把一个快照数组贴回本地实体数组：**复用对象**（不重新分配），位置按 `smooth` 决定「平滑逼近」还是「直接吸附」。
// 下标匹配的硬伤是「数组中间少了一个，后面整体错位一格」—— 所以旧实体离新目标超过 NET_SNAP_JUMP 时一律吸附，
// 这样错位只会闪一下，不会整排滑过去。
// V1.92 外推 / 追帧（只对 smooth 的慢速实体：敌人 / 掉落）：
//   · 每收到一份新快照、目标点有变化 → 用「位移 ÷ 间隔」估计速度（上限 NET_VEL_MAX；整段跳位视为传送，速度归零）；
//   · 同一份快照跨帧重复应用时，目标沿估计速度外推，最多 NET_EXTRAP_MS —— 丢 1~2 拍快照也不僵住；
//   · 落后越多逼近越快（err > 60 用 2.2×k、> 12 用 1.4×k），但单帧仍按 k 逼近、不会直接硬吸附。
function applySnapList(arr, list, k, smooth, take, snapAge = 0, now = 0, snapIsNew = false) {
  arr.length = list.length;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const e = arr[i] || (arr[i] = {});
    take(e, a);
    const tx = a[1], ty = a[2];
    if (!smooth) { e.x = tx; e.y = ty; e.__snap = true; continue; }
    if (e.__tx === undefined || e.__ty === undefined) {
      e.__vx = 0; e.__vy = 0;
    } else if (e.__tx !== tx || e.__ty !== ty) {
      const dx = tx - e.__tx, dy = ty - e.__ty;
      const dtv = Math.max(0.016, Math.min(0.25, (now - (e.__tAt || now)) / 1000));
      if (Math.hypot(dx, dy) > NET_SNAP_JUMP) {
        e.__vx = 0; e.__vy = 0;                // 整段跳位（错位 / 传送）：不外推
      } else {
        let vx = dx / dtv, vy = dy / dtv;
        const sp = Math.hypot(vx, vy);
        if (sp > NET_VEL_MAX) { vx = vx / sp * NET_VEL_MAX; vy = vy / sp * NET_VEL_MAX; }
        e.__vx = vx; e.__vy = vy;
      }
      e.__tAt = now;
    } else if (snapIsNew) {
      // 新快照里目标没动（可能只是取整停在原地）：旧速度作废，别再往外推
      e.__vx = 0; e.__vy = 0;
    }
    e.__tx = tx; e.__ty = ty;
    const ex = tx + (e.__vx || 0) * snapAge;
    const ey = ty + (e.__vy || 0) * snapAge;
    const err = Math.hypot(ex - e.x, ey - e.y);
    if (e.__snap && err <= NET_SNAP_JUMP) {
      const kk = Math.min(1, err > 60 ? k * 2.2 : (err > 12 ? k * 1.4 : k));
      e.x += (ex - e.x) * kk;
      e.y += (ey - e.y) * kk;
    } else {
      e.x = ex;
      e.y = ey;
    }
    e.__snap = true;
  }
}

// 客机：把本机的移动意图上行（只在值变化时才发，省流量）
// V1.92：force = true 时即使没变也重发（输入心跳 —— 丢包后房主那边能自己恢复）
let netLastInput = '';
function netSendInput(force) {
  const v = { x: Math.round(joyVec().x * 100) / 100, y: Math.round(joyVec().y * 100) / 100 };
  const key = v.x + ',' + v.y;
  if (!force && key === netLastInput) return;
  netLastInput = key;
  netSend('in', v);
}

// 客机存活心跳（V1.92）：暂停 / 选卡 / 结算时也发 —— 房主据此判断队友是否掉线（见 NET_PEER_LOST_MS）
function netGuestPresence(dt) {
  if (netRole !== 'guest' || !netJoined) return;
  netGuestAliveT -= dt;
  if (netGuestAliveT > 0) return;
  netGuestAliveT = NET_ALIVE_MS / 1000;
  netSend('alive', {});
}
