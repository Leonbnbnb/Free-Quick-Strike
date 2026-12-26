// ==================== 社交：排行榜 · 好友与头像 · 聊天 · 合作房间（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：排行榜（/api/leaderboard + Realtime 订阅 / 轮询降级）/ 好友（/api/friends，8~10s 轮询）/ 私聊（/api/chat）/
//      合作房间大厅（/api/rooms：建房 / 邀请 / 加入 / 就位）/ 以及这些面板的 DOM 渲染与事件绑定。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：房间开局（netHostBegin）与对局内同步在 js/net.js；用户名一律 textContent 渲染，不拼 HTML。

// ==================== 排行榜（最久波次） ====================
// 读取走 /api/leaderboard（服务端用 service 密钥读 scores 表），
// 实时优先用 Supabase Realtime 的原生 WebSocket 订阅，不可用时降级为轮询。
let boardTop = [];
let boardRealtime = null;      // 后端下发的 Realtime 连接信息；null 表示只能轮询
let boardSocket = null;
let boardHeartbeat = null;
let boardFallbackTimer = null;
let boardPollTimer = null;
let boardRefreshTimer = null;
let boardOpen = false;

const BOARD_LIMIT = 50;
const BOARD_POLL_MS = 8000;
const BOARD_JOIN_TIMEOUT = 8000;
const BOARD_HEARTBEAT_MS = 25000;

function boardStatus(msg) {
  const el = document.getElementById('board-status');
  if (el) el.textContent = msg;
}

// 榜首皇冠：静态 SVG 模板（不含任何玩家数据，可以安全地走 innerHTML）
const CROWN_SVG = '<svg viewBox="0 0 24 19" aria-hidden="true">'
  + '<path class="crown-body" d="M3.2 16.6 2.4 5.6 8 10.3 12 2.9 16 10.3 21.6 5.6 20.8 16.6Z"/>'
  + '<path class="crown-band" d="M4.2 13.2h15.6"/>'
  + '</svg>';

function boardCrown() {
  const el = document.createElement('span');
  el.className = 'board-crown';
  el.innerHTML = CROWN_SVG;
  return el;
}

function renderBoard() {
  const box = document.getElementById('board-list');
  if (!box) return;
  box.innerHTML = '';
  if (!boardTop.length) {
    const p = document.createElement('p');
    p.className = 'dim';
    p.textContent = '还没有人上榜，去打一局吧';
    box.appendChild(p);
    return;
  }
  // 玩家名来自其他账号，一律走 textContent，不拼 HTML
  boardTop.forEach(row => {
    const el = document.createElement('div');
    el.className = 'board-row'
      + (row.rank <= 3 ? ` rank-${row.rank}` : '')
      + (row.username === currentUser ? ' me' : '');
    const rank = document.createElement('span');
    rank.className = 'board-rank';
    rank.textContent = row.rank;
    const user = document.createElement('span');
    user.className = 'board-user';
    if (row.rank === 1) user.appendChild(boardCrown());
    const name = document.createElement('span');
    name.className = 'board-name';
    name.textContent = row.username;
    user.appendChild(name);
    const wave = document.createElement('span');
    wave.className = 'board-wave';
    wave.textContent = row.bestWave;
    el.append(rank, user, wave);
    box.appendChild(el);
  });
}

function fetchBoard() {
  return fetch(`/api/leaderboard?limit=${BOARD_LIMIT}`)
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then(d => {
      if (!d || !Array.isArray(d.top)) throw new Error('bad payload');
      boardTop = d.top;
      boardRealtime = d.realtime || null;
      renderBoard();
      boardStatus(boardRealtime ? '实时同步中' : `每 ${BOARD_POLL_MS / 1000} 秒刷新一次`);
      return true;
    })
    .catch(() => { boardStatus('排行榜暂时不可用'); return false; });
}

// 提交本局成绩。身份由令牌决定（服务端不信任请求体里的用户名），
// 只增不减与合理性校验（波次 vs 对局时长）都在服务端完成，这里不需要先比较。
function submitScore(wave, duration) {
  if (!currentUser || !usesHttpStore() || !(wave > 0)) return Promise.resolve();
  const headers = { 'Content-Type': 'application/json' };
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  return fetch('/api/leaderboard', {
    method: 'POST',
    headers,
    body: JSON.stringify({ bestWave: wave, duration: Math.max(0, Math.floor(duration || 0)) }),
  }).catch(() => {});
}

function stopBoardPolling() {
  if (boardPollTimer) { clearInterval(boardPollTimer); boardPollTimer = null; }
}

function startBoardPolling() {
  if (boardPollTimer) return;
  boardPollTimer = setInterval(fetchBoard, BOARD_POLL_MS);
}

function closeBoardRealtime() {
  if (boardFallbackTimer) { clearTimeout(boardFallbackTimer); boardFallbackTimer = null; }
  if (boardHeartbeat) { clearInterval(boardHeartbeat); boardHeartbeat = null; }
  if (boardSocket) {
    const s = boardSocket;
    boardSocket = null;
    s.onopen = s.onmessage = s.onerror = s.onclose = null;
    try { s.close(); } catch (e) {}
  }
  if (boardRefreshTimer) { clearTimeout(boardRefreshTimer); boardRefreshTimer = null; }
}

// 实时通道断开：清掉连接并转轮询兜底，保证榜单不会停在旧数据上
function fallbackToPolling() {
  closeBoardRealtime();
  if (boardOpen) startBoardPolling();
}

// 返回是否已建立订阅（失败会自动转轮询）
function connectBoardRealtime() {
  if (!boardRealtime || typeof WebSocket !== 'function') return false;
  const { url, key, table } = boardRealtime;
  let ws;
  try {
    ws = new WebSocket(`${url}?apikey=${encodeURIComponent(key)}&vsn=1.0.0`);
  } catch (e) {
    return false;
  }
  boardSocket = ws;

  ws.onopen = () => {
    if (boardSocket !== ws) return;
    ws.send(JSON.stringify({
      topic: 'realtime:board',
      event: 'phx_join',
      payload: { config: { postgres_changes: [{ event: '*', schema: 'public', table }] } },
      ref: '1',
      join_ref: '1',
    }));
    boardHeartbeat = setInterval(() => {
      if (boardSocket === ws) ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: 'hb' }));
    }, BOARD_HEARTBEAT_MS);
    // 服务端一直没回 phx_reply 就转轮询
    boardFallbackTimer = setTimeout(() => {
      if (boardSocket === ws && boardStatus) boardStatus('实时通道未响应');
      fallbackToPolling();
    }, BOARD_JOIN_TIMEOUT);
  };

  ws.onmessage = ev => {
    if (boardSocket !== ws) return;
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.event === 'phx_reply') {
      if (msg.payload && msg.payload.status === 'ok') {
        if (boardFallbackTimer) { clearTimeout(boardFallbackTimer); boardFallbackTimer = null; }
        boardStatus('实时同步中');
      } else {
        fallbackToPolling();
      }
      return;
    }
    if (msg.event === 'postgres_changes') {
      // 有人提交了新成绩：短防抖后重新拉榜
      if (boardRefreshTimer) clearTimeout(boardRefreshTimer);
      boardRefreshTimer = setTimeout(fetchBoard, 400);
      return;
    }
    if (msg.event === 'phx_error' || msg.event === 'phx_close') fallbackToPolling();
  };

  ws.onerror = () => { if (boardSocket === ws) fallbackToPolling(); };
  ws.onclose = () => { if (boardSocket === ws) fallbackToPolling(); };
  return true;
}

function openBoard() {
  if (boardOpen) return;
  boardOpen = true;
  boardTop = [];
  renderBoard();
  if (!usesHttpStore()) {
    boardStatus('当前离线游玩，排行榜需要联网');
    return;
  }
  boardStatus('加载中…');
  fetchBoard().then(() => {
    if (!boardOpen) return;
    if (!connectBoardRealtime()) startBoardPolling();
  });
}

function closeBoard() {
  boardOpen = false;
  closeBoardRealtime();
  stopBoardPolling();
}

// ==================== 好友与头像（V1.34） ====================
// 好友关系存在服务端（`/api/friends`，见 api/friends.js），前端只管渲染与发起操作。
// 身份一律由令牌决定，请求体里只带「对方的用户名」。
//
// 头像：存档里只存 { kind:'char' } 或 { kind:'monster', type }，**不存图片**。
// 保存存档时把它作为公开副本同步到服务端（users.avatar），好友列表读的就是这份副本。
// 别人的 kind:'char'（= 用他自己的角色外观）我们还原不了 —— 他们的 meta 是隐私 ——
// 所以统一退回默认外观渲染，靠旁边的用户名区分是谁。
const FRIEND_LISTS = {
  incoming: { boxId: 'friend-incoming', empty: '暂无新的好友申请', acts: [{ act: 'accept', label: '同意' }, { act: 'decline', label: '拒绝', danger: true }] },
  outgoing: { boxId: 'friend-outgoing', empty: '没有等待回应的申请', acts: [{ act: 'decline', label: '撤回' }] },
  friends: { boxId: 'friend-list', empty: '还没有好友，输入用户名加一个吧', acts: [{ act: 'remove', label: '删除', danger: true }] },
};

const friendData = { friends: [], incoming: [], outgoing: [] };
let friendsOpen = false;
let friendsPollTimer = null;
const FRIENDS_POLL_MS = 10000;

function friendsAvailable() { return usesHttpStore(); }

function friendStatus(msg) {
  const el = document.getElementById('friends-status');
  if (el) el.textContent = msg;
}

// 生成一个「已经画好头像」的 canvas。size 是 CSS 边长，内部按设备像素比放大保证清晰。
function avatarCanvasOf(size, av, character) {
  const cv = document.createElement('canvas');
  cv.className = 'avatar-canvas';
  const dpr = canvasDpr();
  cv.width = Math.round(size * dpr);
  cv.height = Math.round(size * dpr);
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawAvatar(c, size / 2, size / 2, size / 2, av, character, { time: 0 });
  return cv;
}

function friendsApi(action, username) {
  const headers = { 'Content-Type': 'application/json' };
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  const init = { headers };
  if (action) {
    init.method = 'POST';
    init.body = JSON.stringify({ action, username });
  }
  return fetch('/api/friends', init).then(r => (r.ok ? r.json() : apiFail(r).then(e => Promise.reject(e))));
}

function applyFriends(d) {
  if (!d) return;
  friendData.friends = Array.isArray(d.friends) ? d.friends : [];
  friendData.incoming = Array.isArray(d.incoming) ? d.incoming : [];
  friendData.outgoing = Array.isArray(d.outgoing) ? d.outgoing : [];
  renderFriends();
}

function loadFriends() {
  if (!friendsAvailable()) {
    friendStatus('好友功能需要联网账号，当前是离线存档');
    renderFriends();
    return Promise.resolve(false);
  }
  return friendsApi()
    .then(d => {
      applyFriends(d);
      friendStatus('');
      loadCoopInvites();   // 房间邀请也算首页红点，跟着好友一起刷
      return true;
    })
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return false; }
      friendStatus(`好友列表加载失败：${(err && err.message) || err}`);
      return false;
    });
}

function friendAction(action, username) {
  if (!friendsAvailable()) { friendStatus('好友功能需要联网账号'); return; }
  friendStatus('处理中…');
  friendsApi(action, username)
    .then(d => { applyFriends(d); friendStatus(''); })
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return; }
      friendStatus((err && err.message) || '操作失败');
    });
}

// 发好友申请。双方互相申请时服务端会直接变成「已是好友」，这里跟着提示。
function addFriendFromInput() {
  const el = document.getElementById('friend-input');
  const name = ((el && el.value) || '').trim();
  if (!name) { friendStatus('请输入对方的用户名'); return; }
  if (name === currentUser) { friendStatus('不能加自己为好友'); return; }
  if (!friendsAvailable()) { friendStatus('好友功能需要联网账号'); return; }
  friendStatus('处理中…');
  friendsApi('request', name)
    .then(d => {
      applyFriends(d);
      if (el) el.value = '';
      const nowFriend = friendData.friends.some(f => f.username === name);
      friendStatus(nowFriend ? `你和 ${name} 已成为好友` : `已向 ${name} 发送好友申请`);
    })
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return; }
      friendStatus((err && err.message) || '发送失败');
    });
}

// 好友名来自别的账号，一律 textContent 赋值，不拼 HTML。
// 外观传 defaultCharacter()：对方若用「角色外观」当头像，我们还原不出他自己的配色（meta 是隐私），
// 只能退回默认外观 —— 传 null 会落到「我自己的 meta.character」，那是错的。
function friendRowEl(row, acts) {
  const el = document.createElement('div');
  el.className = 'friend-row';
  el.appendChild(avatarCanvasOf(38, row.avatar, defaultCharacter()));
  const name = document.createElement('span');
  name.className = 'friend-name';
  name.textContent = row.username;
  el.appendChild(name);
  const box = document.createElement('span');
  box.className = 'friend-acts';
  acts.forEach(a => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = a.danger ? 'ghost danger' : 'ghost';
    b.dataset.friendAct = a.act;
    b.dataset.friendName = row.username;
    b.textContent = a.label;
    box.appendChild(b);
  });
  el.appendChild(box);
  return el;
}

// 首页好友入口上的红点：未处理的好友申请条数 + 收到的房间邀请条数（V1.36）
function renderFriendBadge() {
  const badge = document.getElementById('friend-badge');
  if (!badge) return;
  const n = friendData.incoming.length + coopInvites.length;
  badge.textContent = n;
  badge.classList.toggle('hidden', n === 0);
}

function renderMeAvatar() {
  const cv = document.getElementById('me-avatar');
  if (!cv) return;
  const size = 66;
  const dpr = canvasDpr();
  cv.width = Math.round(size * dpr);
  cv.height = Math.round(size * dpr);
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, size, size);
  drawAvatar(c, size / 2, size / 2, size / 2, meta.avatar, meta.character, { time: 0 });
  const label = document.getElementById('me-avatar-label');
  if (label) label.textContent = `头像 · ${avatarLabel(meta.avatar)}`;
}

function renderFriends() {
  const nameEl = document.getElementById('me-name');
  if (nameEl) nameEl.textContent = playerName();
  renderMeAvatar();
  renderFriendBadge();
  Object.keys(FRIEND_LISTS).forEach(kind => {
    const cfg = FRIEND_LISTS[kind];
    const box = document.getElementById(cfg.boxId);
    if (!box) return;
    box.innerHTML = '';
    const rows = friendData[kind] || [];
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'friend-empty';
      p.textContent = cfg.empty;
      box.appendChild(p);
      return;
    }
    rows.forEach(row => box.appendChild(friendRowEl(row, friendActsOf(kind))));
  });
}

function openFriends() {
  friendsOpen = true;
  const el = document.getElementById('friends');
  if (el) el.classList.remove('hidden');
  renderFriends();
  renderCoop();
  if (friendsAvailable()) { friendStatus('加载中…'); loadFriends(); refreshCoop(); }
  else {
    friendStatus('好友功能需要联网账号，当前是离线存档');
    coopStatusSet('合作房间需要联网账号，当前是离线存档');
  }
  startFriendsPolling();
  startCoopPolling();
}

function closeFriends() {
  friendsOpen = false;
  const el = document.getElementById('friends');
  if (el) el.classList.add('hidden');
  stopFriendsPolling();
  stopCoopPolling();
  closeChat();
  renderFriendBadge();
}

// 面板开着时低频轮询：好友通过申请 / 别人加你，不用手动刷新就能看到
function startFriendsPolling() {
  stopFriendsPolling();
  if (!friendsAvailable()) return;
  friendsPollTimer = setInterval(() => {
    if (!friendsOpen) return;
    friendsApi().then(applyFriends).catch(() => {});
  }, FRIENDS_POLL_MS);
}

function stopFriendsPolling() {
  if (friendsPollTimer) { clearInterval(friendsPollTimer); friendsPollTimer = null; }
}

// ==================== 聊天（V1.35） ====================
// 与好友 1 对 1 私聊，同样走服务端（`/api/chat`）。双击好友行打开。
// 界面里不弹大列表：只显示当前这位好友的往来消息，对方名字在标题上。
let chatPeer = null;
let chatPollTimer = null;
const CHAT_POLL_MS = 3000;

function chatStatusSet(msg) {
  const el = document.getElementById('chat-status');
  if (el) el.textContent = msg || '';
}

function chatApi(peer) {
  const headers = {};
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  const qs = peer ? `?with=${encodeURIComponent(peer)}` : '';
  return fetch(`/api/chat${qs}`, { headers })
    .then(r => (r.ok ? r.json() : apiFail(r).then(e => Promise.reject(e))));
}

function chatSendApi(peer, text) {
  const headers = { 'Content-Type': 'application/json' };
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  return fetch('/api/chat', { method: 'POST', headers, body: JSON.stringify({ to: peer, text }) })
    .then(r => (r.ok ? r.json() : apiFail(r).then(e => Promise.reject(e))));
}

function chatStamp(ms) {
  const d = new Date(ms || Date.now());
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 名字来自别的账号，一律 textContent 赋值，不拼 HTML。
function renderChat(msgs) {
  const box = document.getElementById('chat-log');
  if (!box) return;
  box.innerHTML = '';
  if (!msgs || !msgs.length) {
    const p = document.createElement('p');
    p.className = 'chat-empty';
    p.textContent = '还没有消息，打个招呼吧';
    box.appendChild(p);
    return;
  }
  msgs.forEach(m => {
    const d = document.createElement('div');
    d.className = 'chat-msg ' + (m.from === currentUser ? 'me' : 'them');
    d.textContent = m.text;
    const tm = document.createElement('span');
    tm.className = 'chat-time';
    tm.textContent = chatStamp(m.t);
    d.appendChild(tm);
    box.appendChild(d);
  });
  box.scrollTop = box.scrollHeight;
}

function loadChat() {
  if (!chatPeer || !friendsAvailable()) return Promise.resolve(false);
  return chatApi(chatPeer)
    .then(d => { renderChat(d && d.messages); chatStatusSet(''); return true; })
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return false; }
      chatStatusSet(`聊天加载失败：${(err && err.message) || err}`);
      return false;
    });
}

function openChat(username) {
  if (!username) return;
  if (!friendsAvailable()) { friendStatus('好友功能需要联网账号'); return; }
  chatPeer = username;
  const el = document.getElementById('chat');
  const title = document.getElementById('chat-title');
  if (title) title.textContent = `与 ${username} 聊天`;
  if (el) el.classList.remove('hidden');
  renderChat([]);
  chatStatusSet('加载中…');
  loadChat();
  stopChatPolling();
  chatPollTimer = setInterval(() => { if (chatPeer) loadChat(); }, CHAT_POLL_MS);
}

function closeChat() {
  chatPeer = null;
  stopChatPolling();
  const el = document.getElementById('chat');
  if (el) el.classList.add('hidden');
}

function stopChatPolling() {
  if (chatPollTimer) { clearInterval(chatPollTimer); chatPollTimer = null; }
}

function sendChat() {
  const input = document.getElementById('chat-input');
  const text = ((input && input.value) || '').trim();
  if (!chatPeer) return;
  if (!text) return;
  if (input) input.value = '';
  chatSendApi(chatPeer, text)
    .then(() => loadChat())
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return; }
      chatStatusSet((err && err.message) || '发送失败');
    });
}

// ==================== 合作房间（V1.36） ====================
// 本轮只做「房间系统」：建房 / 邀请好友 / 输入房间码加入 / 双方就绪。
// **局内双人同步尚未实现** —— 双方都点「准备」也只是大厅里的状态位，不会真的开局。
// 房间状态存在服务端（`/api/rooms`，见 api/rooms.js），前端只管渲染与发起操作；
// 实时性用 3 秒轮询（面板开着才轮询），与好友 / 聊天同一套做法。
//
// 两个不变量，改之前先读：
//   · **一个账号同时只在一个房间里** —— 建房 / 进房前服务端会先腾出我在别处的席位；
//   · 房间码是 6 位、字母表已去掉 I / O / 0 / 1，前端只负责「去空白 + 大写」再校验。
const COOP_CODE_LEN = 6;
const COOP_CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COOP_POLL_MS = 3000;

let coopRoom = null;      // 我当前所在房间的快照；null = 不在任何房间
let coopInvites = [];     // 我收到的房间邀请
let coopPollTimer = null;
let coopUrlHandled = false;   // 邀请链接只处理一次，别每次回主页都把好友面板弹出来

function coopAvailable() { return usesHttpStore(); }

// 房间码统一「去空白 + 大写」：从聊天里粘贴过来、或手打带空格也能用
function normCoopCode(v) { return String(v || '').replace(/\s+/g, '').toUpperCase(); }
function coopCodeOk(v) {
  const s = normCoopCode(v);
  if (s.length !== COOP_CODE_LEN) return false;
  for (const ch of s) if (COOP_CODE_ALPHA.indexOf(ch) < 0) return false;
  return true;
}

function coopStatusSet(msg) {
  const el = document.getElementById('coop-status');
  if (el) el.textContent = msg || '';
}

function roomsApi(method, payload) {
  const headers = {};
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  const init = { headers };
  let qs = '';
  if (method === 'POST') {
    init.method = 'POST';
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(payload || {});
  } else if (payload) {
    qs = '?' + new URLSearchParams(payload).toString();
  }
  return fetch(`/api/rooms${qs}`, init).then(r => (r.ok ? r.json() : apiFail(r).then(e => Promise.reject(e))));
}

function coopFail(err, fallback) {
  if (err && err.status === 401) { sessionExpired(); return; }
  coopStatusSet((err && err.message) || fallback);
}

function applyRoom(room) {
  coopRoom = room || null;
  if (!coopRoom) netPeerLoadout = null;   // 离开房间：队友那份局外配置也就不作数了（下次开局会重新要）
  renderCoop();
}

// 邀请链接：带上 ?room=<code>，对方点开就在好友面板里看到房间码
function coopInviteLink(code) {
  return `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;
}

function coopCreate() {
  if (!coopAvailable()) { coopStatusSet('合作房间需要联网账号，当前是离线存档'); return; }
  coopStatusSet('正在生成房间码…');
  roomsApi('POST', { action: 'create' })
    .then(d => {
      applyRoom(d.room);
      coopStatusSet(`房间已创建，把房间码 ${d.room.code} 发给好友，或点「复制邀请」发链接`);
      netConnect(d.room.code, 'host');   // 提前把联机通道接好，开局时才发得出去
    })
    .catch(err => coopFail(err, '生成房间码失败'));
}

function coopJoin(code) {
  const c = normCoopCode(code);
  if (!coopCodeOk(c)) { coopStatusSet('请输入 6 位房间码'); return; }
  if (!coopAvailable()) { coopStatusSet('合作房间需要联网账号，当前是离线存档'); return; }
  coopStatusSet('正在加入房间…');
  roomsApi('POST', { action: 'join', code: c })
    .then(d => {
      applyRoom(d.room);
      coopInvites = coopInvites.filter(i => i.code !== c);
      coopStatusSet('已加入房间，等房主开局');
      // 客机也要自己接通道 —— 房主的 run:start 是靠广播发的，没连上就永远收不到
      netConnect(c, 'guest');
    })
    .catch(err => coopFail(err, '加入失败'));
}

function coopLeave() {
  if (!coopRoom) return;
  const code = coopRoom.code;
  const host = coopRoom.host === currentUser;
  coopStatusSet('正在离开房间…');
  roomsApi('POST', { action: 'leave', code })
    .then(() => { netClose(); applyRoom(null); coopStatusSet(host ? '已解散房间' : '已离开房间'); })
    .catch(err => coopFail(err, '离开失败'));
}

function coopToggleReady() {
  if (!coopRoom) return;
  const mineReady = coopRoom.host === currentUser ? coopRoom.hostReady : coopRoom.guestReady;
  roomsApi('POST', { action: 'ready', code: coopRoom.code, ready: !mineReady })
    .then(d => { applyRoom(d.room); })
    .catch(err => coopFail(err, '操作失败'));
}

// 复制邀请：优先写剪贴板（失败就退化成提示手工转发房间码，没有剪贴板 API 的浏览器同理）
function coopCopyInvite() {
  if (!coopRoom) return;
  const link = coopInviteLink(coopRoom.code);
  const manual = () => coopStatusSet(`复制失败，请手动转发房间码 ${coopRoom.code}`);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(
      () => coopStatusSet('邀请链接已复制，发给好友即可进房'),
      manual,
    );
  } else manual();
}

// 邀请好友进房：只能邀已经是好友的人，且房间还空着（服务端还会再判一次）
function coopInvite(username) {
  if (!coopRoom) { coopStatusSet('先创建或加入一个房间，再邀请好友'); return; }
  if (coopRoom.guest) { coopStatusSet('房间已经满了'); return; }
  const code = coopRoom.code;
  roomsApi('POST', { action: 'invite', code, username })
    .then(() => coopStatusSet(`已邀请 ${username} 进入房间 ${code}`))
    .catch(err => coopFail(err, '邀请失败'));
}

function coopDecline(code) {
  roomsApi('POST', { action: 'decline', code })
    .then(() => {
      coopInvites = coopInvites.filter(i => i.code !== code);
      renderCoop();
      coopStatusSet('已忽略该邀请');
    })
    .catch(err => coopFail(err, '操作失败'));
}

// 一个席位（房主 / 访客）。空席位给一句话占位，别让面板看起来是坏的。
function coopSlotEl(name, avatar, mine, ready, isHost) {
  const el = document.createElement('div');
  el.className = 'coop-slot' + (name ? '' : ' empty');
  if (!name) { el.textContent = '等待好友加入…'; return el; }
  el.appendChild(avatarCanvasOf(34, avatar, defaultCharacter()));
  const info = document.createElement('div');
  info.className = 'coop-slot-info';
  const nm = document.createElement('strong');
  nm.textContent = name + (mine ? '（我）' : '');     // 名字来自别的账号，一律 textContent
  const sub = document.createElement('span');
  sub.className = 'coop-slot-sub';
  sub.textContent = (isHost ? '房主 · ' : '') + (ready ? '已准备' : '未准备');
  info.appendChild(nm);
  info.appendChild(sub);
  el.appendChild(info);
  return el;
}

function coopInviteEl(inv) {
  const el = document.createElement('div');
  el.className = 'coop-invite';
  el.appendChild(avatarCanvasOf(30, inv.avatar, defaultCharacter()));
  const txt = document.createElement('span');
  txt.className = 'coop-invite-text';
  txt.textContent = `${inv.inviter} 邀请你加入房间 ${inv.code}`;
  el.appendChild(txt);
  [{ act: 'accept', label: '加入' }, { act: 'decline', label: '忽略', danger: true }].forEach(a => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = a.danger ? 'ghost danger' : 'ghost';
    b.dataset.coopAct = a.act;
    b.dataset.coopCode = inv.code;
    b.textContent = a.label;
    el.appendChild(b);
  });
  return el;
}

function renderCoop() {
  const inRoom = !!coopRoom;
  const joinBox = document.getElementById('coop-join');
  const roomBox = document.getElementById('coop-room');
  if (joinBox) joinBox.classList.toggle('hidden', inRoom);
  if (roomBox) roomBox.classList.toggle('hidden', !inRoom);

  const codeEl = document.getElementById('coop-code');
  if (codeEl) codeEl.textContent = inRoom ? coopRoom.code : '------';

  const players = document.getElementById('coop-players');
  if (players) {
    players.innerHTML = '';
    if (inRoom) {
      const mineHost = coopRoom.host === currentUser;
      players.appendChild(coopSlotEl(coopRoom.host, coopRoom.hostAvatar, mineHost, coopRoom.hostReady, true));
      players.appendChild(coopSlotEl(coopRoom.guest, coopRoom.guestAvatar, !mineHost, coopRoom.guestReady, false));
    }
  }

  const readyBtn = document.getElementById('coop-ready');
  if (readyBtn) {
    const mineReady = inRoom && (coopRoom.host === currentUser ? coopRoom.hostReady : coopRoom.guestReady);
    readyBtn.textContent = mineReady ? '取消准备' : '准备';
    readyBtn.disabled = !inRoom;
  }

  // 「开始双人对战」（V1.37）：只有房主、且好友已进房时才点得动
  const fightBtn = document.getElementById('coop-fight');
  if (fightBtn) {
    const isHost = inRoom && coopRoom.host === currentUser;
    const canFight = isHost && !!coopRoom.guest;
    fightBtn.disabled = !canFight;
    fightBtn.textContent = !inRoom ? '等好友进房'
      : (isHost ? (coopRoom.guest ? '开始双人对战' : '等好友进房') : '等房主开局');
  }

  const invBox = document.getElementById('coop-invites');
  if (invBox) {
    invBox.innerHTML = '';
    coopInvites.forEach(inv => invBox.appendChild(coopInviteEl(inv)));
    invBox.classList.toggle('hidden', !coopInvites.length);
  }

  renderFriendBadge();   // 房间邀请也算红点
  renderFriends();       // 在房间里且还有空位时，好友行多一个「邀请进房」
}

// 在房间里、且还没坐满时才能邀请（与 api/rooms.js 的判定一致）
function coopCanInvite() { return !!(coopRoom && !coopRoom.guest); }

function friendActsOf(kind) {
  const cfg = FRIEND_LISTS[kind];
  if (kind === 'friends' && coopCanInvite()) return [{ act: 'coopInvite', label: '邀请进房' }].concat(cfg.acts);
  return cfg.acts;
}

function applyCoop(d) {
  coopInvites = (d && Array.isArray(d.invites)) ? d.invites : [];
  renderCoop();
}

// 只拉「我收到的邀请」：进主页时也要红点，不必等面板打开
function loadCoopInvites() {
  if (!coopAvailable()) { coopInvites = []; renderCoop(); return Promise.resolve(false); }
  return roomsApi('GET', { invites: '1' })
    .then(d => { applyCoop(d); return true; })
    .catch(err => {
      if (err && err.status === 401) { sessionExpired(); return false; }
      return false;
    });
}

// 面板开着时的轮询：好友进房 / 房间被解散 / 收到邀请，都不用手动刷新
function refreshCoop() {
  if (!coopAvailable()) return Promise.resolve(false);
  const jobs = [roomsApi('GET', { invites: '1' }).then(applyCoop).catch(() => {})];
  if (coopRoom) {
    const code = coopRoom.code;
    jobs.push(roomsApi('GET', { code }).then(d => {
      if (!d || !d.room) {
        if (coopRoom && coopRoom.code === code) { applyRoom(null); coopStatusSet('房间已解散'); }
      } else applyRoom(d.room);
    }).catch(() => {}));
  }
  return Promise.all(jobs);
}

function startCoopPolling() {
  stopCoopPolling();
  if (!coopAvailable()) return;
  coopPollTimer = setInterval(() => { if (friendsOpen) refreshCoop(); }, COOP_POLL_MS);
}

function stopCoopPolling() {
  if (coopPollTimer) { clearInterval(coopPollTimer); coopPollTimer = null; }
}

// 邀请链接 `?room=ABCD23`：登录进主页时自动打开好友面板、把房间码填进输入框
function coopHandleUrl() {
  let raw = '';
  try { raw = new URLSearchParams(location.search).get('room') || ''; } catch (e) { raw = ''; }
  const code = normCoopCode(raw);
  if (!coopCodeOk(code)) return false;
  const input = document.getElementById('coop-input');
  if (input) input.value = code;
  if (coopAvailable()) openFriends();
  coopStatusSet(`邀请链接：房间码 ${code}，点「加入房间」进入`);
  return true;
}

// ---- 社交相关事件绑定（好友 / 聊天 / 合作房间）----
document.getElementById('btn-friends').onclick = openFriends;
document.getElementById('chat-close').onclick = () => {
  closeChat();
  if (friendsOpen) renderFriends();
};
document.getElementById('chat-send').onclick = sendChat;
document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') sendChat();
});

// 双击好友行 → 打开聊天（行里的按钮不算）
const friendListBox = document.getElementById('friend-list');
if (friendListBox) {
  friendListBox.addEventListener('dblclick', e => {
    if (e.target.closest('button')) return;
    const row = e.target.closest('.friend-row');
    if (!row) return;
    const name = row.querySelector('.friend-name');
    if (name) openChat(name.textContent);
  });
}
document.getElementById('friends-close').onclick = closeFriends;
document.getElementById('friend-add-btn').onclick = addFriendFromInput;
document.getElementById('friend-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') addFriendFromInput();
});

// 好友 / 房间这类「别人发起、我这边要看到」的行：事件委托（行都是动态生成的）
// 邀请进房（好友行）与 加入 / 忽略（收到的房间邀请）都走这里，其余交给 friendAction。
document.getElementById('friends').addEventListener('click', e => {
  const coop = e.target.closest('button[data-coop-act]');
  if (coop) {
    if (coop.dataset.coopAct === 'accept') coopJoin(coop.dataset.coopCode);
    else coopDecline(coop.dataset.coopCode);
    return;
  }
  const btn = e.target.closest('button[data-friend-act]');
  if (!btn) return;
  if (btn.dataset.friendAct === 'coopInvite') { coopInvite(btn.dataset.friendName); return; }
  friendAction(btn.dataset.friendAct, btn.dataset.friendName);
});

// 合作房间：建房 / 加入 / 复制邀请 / 准备 / 离开
document.getElementById('coop-create').onclick = coopCreate;
document.getElementById('coop-copy').onclick = coopCopyInvite;
document.getElementById('coop-join-btn').onclick = () => coopJoin(document.getElementById('coop-input').value);
document.getElementById('coop-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') coopJoin(document.getElementById('coop-input').value);
});
document.getElementById('coop-ready').onclick = coopToggleReady;
document.getElementById('coop-leave').onclick = coopLeave;
document.getElementById('coop-fight').onclick = netHostBegin;   // V1.37：房主开局（双人对战）
