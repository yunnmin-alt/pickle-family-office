import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getDatabase, ref as dbRef, get, onValue, set, update, push, remove,
  onDisconnect, serverTimestamp, query, limitToLast
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ---------------------------------------------------------------
   가족 합동 비서실 — 실시간 동기화 메인 스크립트
   저장되는 값에는 이름·상태말·일정 같은 내용만 담깁니다.
--------------------------------------------------------------- */

const firebaseConfig = {
  apiKey: "AIzaSyCMBekIl1Slw-NvnSUOEWlj8eByryO8Qyg",
  authDomain: "pickle-family-office.firebaseapp.com",
  databaseURL: "https://pickle-family-office-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "pickle-family-office",
  storageBucket: "pickle-family-office.firebasestorage.app",
  messagingSenderId: "727374071122",
  appId: "1:727374071122:web:03b63f0327b5906426e68b",
};

const INITIALS = ["ㅇ", "ㅁ", "ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅂ", "ㅅ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const COLORS = [
  { hex: "#8fd3ff", name: "하늘" },
  { hex: "#a7d8ff", name: "물빛" },
  { hex: "#b7c8ff", name: "파랑" },
  { hex: "#c9b6ff", name: "보라" },
  { hex: "#f0b6e0", name: "라일락" },
  { hex: "#ffb3c1", name: "분홍" },
  { hex: "#ffc39b", name: "살구" },
  { hex: "#ffe08a", name: "노랑" },
  { hex: "#c7e59b", name: "연두" },
  { hex: "#93d9c2", name: "민트" },
];
const COLOR_HEX = COLORS.map((c) => c.hex);
const SEATS = {
  desk1:  { x: 8.5,  y: 33 },
  desk2:  { x: 22.5, y: 33 },
  desk3:  { x: 77.5, y: 33 },
  desk4:  { x: 91.5, y: 33 },
  table:  { x: 50, y: 62 },
  lounge: { x: 80, y: 76 },
  coffee: { x: 14, y: 82 },
};
const DESK_KEYS = ["desk1", "desk2", "desk3", "desk4"];

/* 내 자리(책상) 정하기 — 이미 서 있는 자리는 비켜서 빈 책상으로 */
function deskOf(x, y) {
  if (typeof x !== "number" || typeof y !== "number") return null;
  let best = null;
  let bestDist = 11;
  for (const key of DESK_KEYS) {
    const s = SEATS[key];
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bestDist) { bestDist = d; best = key; }
  }
  return best;
}

async function pickSeat() {
  try {
    const snap = await get(dbRef(db, "fam/members"));
    const members = snap.val() || {};
    const taken = new Set();
    Object.values(members).forEach((m) => {
      const key = deskOf(m.x, m.y);
      if (key) taken.add(key);
    });
    const free = DESK_KEYS.find((key) => !taken.has(key));
    return free ? SEATS[free] : SEATS.table;
  } catch {
    return SEATS.table;
  }
}
const STATUS_PRESETS = ["회의 중 🫖", "일하는 중 🖥️", "여행 계획 중 ✈️", "쉬는 중 ☕", "잠깐 자리 비움 🚶"];

const LS_KEY = "famoffice.profile.v1";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "style") n.style.cssText = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

function gem(initial, color, cls = "mini-gem") {
  const g = el("span", { class: cls, text: initial || "ㅇ" });
  g.style.setProperty("--c", color || "#8fd3ff");
  return g;
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("is-on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("is-on"), 2400);
}

const pad2 = (n) => String(n).padStart(2, "0");

function relTime(ts) {
  if (!ts) return "";
  const diff = Date.now() - ts;
  if (diff < 60e3) return "방금";
  if (diff < 3600e3) return Math.floor(diff / 60e3) + "분 전";
  if (diff < 86400e3) return Math.floor(diff / 3600e3) + "시간 전";
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function todayMidnight() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function ddayOf(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return null;
  const target = new Date(y, m - 1, d);
  return Math.round((target - todayMidnight()) / 86400000);
}

function ddayLabel(n) {
  if (n === 0) return "D-DAY";
  return n > 0 ? `D-${n}` : `D+${-n}`;
}

/* ---------------- 상태 ---------------- */
const state = {
  me: null,
  members: {},
  chat: [],
  polls: {},
  events: {},
  todos: {},
  notes: {},
  connected: false,
  room: "office",
  moveTimer: null,
  sender: "seongyoon",
};

let db = null;
let memberRef = null;

/* ---------------- 입장 화면 ---------------- */
const gate = {
  name: "",
  initial: INITIALS[0],
  color: COLORS[0],
};

function buildPicker(container, values, selected, onPick, isColor) {
  container.replaceChildren();
  values.forEach((v) => {
    const hex = isColor ? v.hex : v;
    const label = isColor ? v.name : v;
    const b = el("button", {
      type: "button",
      role: "radio",
      "aria-checked": String(hex === selected),
      "aria-label": isColor ? `색깔 ${label}` : `글자 ${label}`,
      title: label,
    });
    if (isColor) b.style.setProperty("--swatch", hex);
    else b.textContent = hex;
    b.addEventListener("click", () => {
      $$("button", container).forEach((x) => x.setAttribute("aria-checked", "false"));
      b.setAttribute("aria-checked", "true");
      onPick(hex);
    });
    container.append(b);
  });
}

function updateGatePreview() {
  const c = $("#gate-preview-char");
  c.style.setProperty("--c", gate.color);
  $(".char-initial", c).textContent = gate.initial;
}

function initGate() {
  const saved = readProfile();
  gate.name = saved?.name || "";
  gate.initial = saved?.initial || INITIALS[0];
  gate.color = saved?.color || COLOR_HEX[0];

  const nameInput = $("#gate-name");
  nameInput.value = gate.name;
  nameInput.addEventListener("input", () => { gate.name = nameInput.value; });

  buildPicker($("#gate-initials"), INITIALS, gate.initial, (v) => { gate.initial = v; updateGatePreview(); });
  buildPicker($("#gate-colors"), COLORS, gate.color, (v) => { gate.color = v; updateGatePreview(); }, true);
  updateGatePreview();

  $("#gate-enter").addEventListener("click", enterOffice);
  nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") enterOffice(); });
}

function readProfile() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch { return null; }
}

function writeProfile(p) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch { /* storage 꺼짐 */ }
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

async function enterOffice() {
  const name = ($("#gate-name").value || "").trim();
  if (!name) { toast("이름을 적어 주세요"); $("#gate-name").focus(); return; }
  if (name.length > 12) { toast("이름은 12자까지 가능해요"); return; }

  const saved = readProfile();
  const id = saved?.id || newId();
  const profile = { id, name, initial: gate.initial, color: gate.color };
  writeProfile(profile);
  state.me = profile;

  try {
    db = getDatabase(initializeApp(firebaseConfig));
  } catch (err) {
    console.error(err);
    toast("연결을 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    return;
  }

  memberRef = dbRef(db, `fam/members/${id}`);
  const seat = await pickSeat();
  try {
    await set(memberRef, {
      name, initial: gate.initial, color: gate.color,
      status: "", x: seat.x, y: seat.y, ts: serverTimestamp(), lastSeen: Date.now(),
    });
  } catch (err) {
    console.error(err);
    toast("비서실 문이 열리지 않았어요. 연결을 확인해 주세요.");
    return;
  }

  $("#gate").hidden = true;
  $("#shell").hidden = false;
  $("#me-name").textContent = name;
  const mg = $("#me-gem");
  mg.textContent = gate.initial;
  mg.style.setProperty("--c", gate.color);

  state.sender = startSender(name);
  bindShell();
  subscribeAll();
  startHeartbeat();
  showRoom("office");
  setTimeout(() => $("#office-hint").classList.add("is-hidden"), 6000);
}

/* ---------------- 구독 ---------------- */
function subscribeAll() {
  const info = dbRef(db, ".info/connected");
  onValue(info, (snap) => {
    state.connected = snap.val() === true;
    updatePresence();
    if (state.connected && memberRef) {
      onDisconnect(memberRef).update({ lastSeen: 0 }).catch(() => {});
    }
  });

  onValue(dbRef(db, "fam/members"), (snap) => {
    state.members = snap.val() || {};
    renderMembers();
    snapLegacyDesks();
    sweepStaleMembers();
  }, (err) => { console.error(err); toast("가족 목록을 불러오지 못했어요"); });

  onValue(query(dbRef(db, "fam/chat"), limitToLast(150)), (snap) => {
    const val = snap.val() || {};
    state.chat = Object.entries(val)
      .map(([id, m]) => ({ id, ...m }))
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
    renderChat();
  });

  onValue(dbRef(db, "fam/polls"), (snap) => {
    state.polls = snap.val() || {};
    renderPolls();
  });

  onValue(dbRef(db, "fam/events"), (snap) => {
    state.events = snap.val() || {};
    renderEvents();
  });

  onValue(dbRef(db, "fam/todos"), (snap) => {
    state.todos = snap.val() || {};
    renderTodos();
  });

  onValue(dbRef(db, "fam/notes"), (snap) => {
    state.notes = snap.val() || {};
    renderNotes();
  });
}

function startHeartbeat() {
  const beat = () => {
    if (!memberRef || !state.connected) return;
    // 내 항목이 지워졌는데(나가기·정리) 다른 가족만 남아 있으면, 이름 없는 유령으로 다시 만들지 않습니다
    const others = Object.keys(state.members).filter((id) => id !== state.me.id).length;
    if (!state.members[state.me.id] && others > 0) return;
    update(memberRef, { lastSeen: Date.now() }).catch(() => {});
  };
  beat();
  setInterval(beat, 25000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) beat(); });
}

/* ---------------- 셸 이벤트 ---------------- */
function bindShell() {
  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => showRoom(tab.dataset.room));
  });

  $("#btn-share").addEventListener("click", async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) {
        await navigator.share({ title: "가족 합동 비서실", text: "우리 가족 비서실에 들어와요!", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast("초대 링크를 복사했어요");
    } catch {
      toast(url);
    }
  });

  // 오피스 이동
  const stage = $("#office-stage");
  stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".char")) return;
    const rect = stage.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    moveMe(x, y);
  });

  $$("[data-seat]").forEach((b) => {
    b.addEventListener("click", () => {
      const s = SEATS[b.dataset.seat];
      if (s) moveMe(s.x, s.y);
    });
  });

  $("#status-save").addEventListener("click", saveStatus);
  $("#status-input").addEventListener("keydown", (e) => { if (e.key === "Enter") saveStatus(); });

  const presetWrap = $("#status-presets");
  STATUS_PRESETS.forEach((p) => {
    presetWrap.append(el("button", {
      type: "button",
      text: p,
      onclick: () => { $("#status-input").value = p; saveStatus(); },
    }));
  });

  // 회의실 · 채팅
  $("#chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    sendChat();
  });
  initChatCompose();

  $("#btn-new-poll").addEventListener("click", openPollSheet);
  $("#poll-create").addEventListener("click", createPoll);

  // 작업실
  $("#btn-new-event").addEventListener("click", openEventSheet);
  $("#event-create").addEventListener("click", createEvent);
  $("#todo-form").addEventListener("submit", (e) => { e.preventDefault(); addTodo(); });
  $("#note-form").addEventListener("submit", (e) => { e.preventDefault(); addNote(); });

  // 내 프로필
  $("#btn-me").addEventListener("click", openMeSheet);
  $("#me-save").addEventListener("click", saveMe);
  $("#me-leave").addEventListener("click", leaveOffice);

  // 시트 닫기
  $$("[data-close-sheet]").forEach((b) => b.addEventListener("click", closeSheets));
  $("#sheet-backdrop").addEventListener("click", closeSheets);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheets(); });
}

function showRoom(room) {
  state.room = room;
  $$(".room").forEach((r) => { r.hidden = r.id !== `room-${room}`; });
  $$(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.room === room));
  if (room === "meeting") {
    const log = $("#chat-log");
    log.scrollTop = log.scrollHeight;
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------------- 오피스 ---------------- */
function moveMe(x, y) {
  if (!memberRef) return;
  const cx = Math.min(94, Math.max(6, x));
  const cy = Math.min(90, Math.max(26, y));
  update(memberRef, { x: cx, y: cy, lastSeen: Date.now() }).catch(() => toast("이동을 저장하지 못했어요"));
  const me = state.members[state.me.id];
  if (me) {
    me.x = cx; me.y = cy;
    const node = $(`.char[data-id="${state.me.id}"]`);
    if (node) {
      node.style.left = cx + "%";
      node.style.top = cy + "%";
      node.classList.add("is-walking");
      clearTimeout(state.moveTimer);
      state.moveTimer = setTimeout(() => node.classList.remove("is-walking"), 1150);
    }
  }
}

function isOnline(m) {
  return m && m.lastSeen && Date.now() - m.lastSeen < 90000;
}

function renderMembers() {
  const layer = $("#char-layer");
  const meId = state.me?.id;
  const list = Object.entries(state.members);
  const keep = new Set();

  list.forEach(([id, m]) => {
    keep.add(id);
    let node = layer.querySelector(`.char[data-id="${id}"]`);
    if (!node) {
      node = el("div", { class: "char", "data-id": id });
      node.append(
        el("div", { class: "char-bubble" }),
        el("div", { class: "char-body" }, el("span", { class: "char-initial" }), el("span", { class: "char-face" }, el("i"), el("i"))),
        el("div", { class: "char-name" }),
      );
      node.addEventListener("click", (e) => {
        e.stopPropagation();
        const cur = state.members[id] || m;
        if (id === meId) {
          $("#status-input").value = cur.status || "";
          $("#status-input").focus();
          $("#status-input").scrollIntoView({ block: "center", behavior: "smooth" });
        } else {
          toast(`${cur.name || "가족"}${cur.status ? " · " + cur.status : ""}`);
        }
      });
      layer.append(node);
    }
    node.style.left = (m.x ?? 50) + "%";
    node.style.top = (m.y ?? 40) + "%";
    node.style.setProperty("--c", m.color || "#8fd3ff");
    $(".char-initial", node).textContent = m.initial || "ㅇ";
    $(".char-bubble", node).textContent = m.status || "";
    $(".char-name", node).textContent = id === meId ? "나" : (m.name || "");
    node.classList.toggle("is-me", id === meId);
    node.classList.toggle("is-offline", !isOnline(m) && id !== meId);
    node.style.zIndex = String(5 + Math.round((m.y ?? 40)));
  });

  $$(".char", layer).forEach((n) => { if (!keep.has(n.dataset.id)) n.remove(); });

  // 멤버 리스트
  const ul = $("#member-list");
  ul.replaceChildren();
  list
    .sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0))
    .forEach(([id, m]) => {
      ul.append(el("li", {},
        gem(m.initial, m.color),
        el("div", { class: "member-meta" },
          el("strong", { text: m.name || "이름 없음" }),
          el("span", { text: m.status || (id === meId ? "상태말을 남겨 보세요" : "조용히 있는 중") }),
        ),
        el("span", { class: isOnline(m) ? "dot-online" : "dot-offline", title: isOnline(m) ? "접속 중" : "오프라인" }),
      ));
    });

  $("#member-count").textContent = `${list.length}명`;
  updatePresence();
}

let swept = false;
/* 책상이 2개 → 4개로 늘면서, 예전 책상 자리에 서 있던 캐릭터를 새 자리로 옮겨 줍니다 (한 번만) */
let legacySnapped = false;
const LEGACY_DESKS = [
  { x: 13, y: 34, to: "desk1" },
  { x: 87, y: 34, to: "desk4" },
];
function snapLegacyDesks() {
  if (legacySnapped || !state.me) return;
  legacySnapped = true;
  Object.entries(state.members).forEach(([id, m]) => {
    if (typeof m.x !== "number" || typeof m.y !== "number") return;
    const hit = LEGACY_DESKS.find((d) => Math.abs(m.x - d.x) < 1.5 && Math.abs(m.y - d.y) < 1.5);
    if (!hit) return;
    const seat = SEATS[hit.to];
    update(dbRef(db, `fam/members/${id}`), { x: seat.x, y: seat.y }).catch(() => {});
  });
}

function sweepStaleMembers() {
  if (swept || !state.me) return;
  swept = true;
  const now = Date.now();
  Object.entries(state.members).forEach(([id, m]) => {
    if (id === state.me.id) return;
    if (m.lastSeen && now - m.lastSeen > 24 * 3600e3) {
      remove(dbRef(db, `fam/members/${id}`)).catch(() => {});
    }
  });
}

function updatePresence() {
  const online = Object.values(state.members).filter(isOnline).length;
  const p = $("#presence");
  if (!state.connected) { p.textContent = "연결 중…"; return; }
  p.textContent = online > 0 ? `${online}명 접속 중` : "혼자 있는 중";
}

function saveStatus() {
  const v = $("#status-input").value.trim().slice(0, 60);
  update(memberRef, { status: v, lastSeen: Date.now() })
    .then(() => toast(v ? "상태말을 올렸어요" : "상태말을 지웠어요"))
    .catch(() => toast("저장하지 못했어요"));
}

/* ---------------- 회의실 · 채팅 (@멘션) ----------------
   fam/chat/{pushId} = {
     sender, senderName, role: "human"|"pickle", text, mentions[],
     status: { yoonseul|mom-pickle|oppa-pickle: "waiting"|"checking"|"done" },
     replyTo (선택), ts (ms)
   }
--------------------------------------------------------------- */
const PEOPLE = {
  seongyoon:    { name: "성윤", token: "@성윤", kind: "human", initial: "ㅇ", color: "#8fd3ff" },
  mom:          { name: "엄마", token: "@엄마", kind: "human", initial: "ㅁ", color: "#ffb3c1" },
  brother:      { name: "오빠", token: "@오빠", kind: "human", initial: "ㄱ", color: "#c9b6ff" },
  yoonseul:     { name: "윤슬", token: "@윤슬", kind: "pickle", initial: "✦", color: "#8fd3ff" },
  "mom-pickle": { name: "엄마피클", token: "@엄마피클", kind: "pickle", initial: "✦", color: "#ffb3c1" },
  "oppa-pickle":{ name: "오빠피클", token: "@오빠피클", kind: "pickle", initial: "✦", color: "#c9b6ff" },
};
const PICKLE_KEYS = ["yoonseul", "mom-pickle", "oppa-pickle"];
const STATUS_LABEL = { waiting: "대기중", checking: "확인중", done: "완료" };
const STATUS_NEXT = { waiting: "checking", checking: "done", done: "waiting" };
/* 긴 이름부터 매칭해야 @엄마피클이 @엄마로 잘리지 않아요 */
const MENTION_RE = /@(엄마피클|오빠피클|윤슬|성윤|엄마|오빠|전체)/g;
const TOKEN_KEY = {};
Object.entries(PEOPLE).forEach(([k, p]) => { TOKEN_KEY[p.token.slice(1)] = k; });
TOKEN_KEY["전체"] = "all";

const SENDER_KEY = "famoffice.sender.v1";

function parseMentions(text) {
  const out = [];
  const add = (k) => { if (!out.includes(k)) out.push(k); };
  for (const hit of String(text || "").matchAll(MENTION_RE)) {
    const key = TOKEN_KEY[hit[1]];
    if (!key) continue;
    if (key === "all") PICKLE_KEYS.forEach(add);
    else add(key);
  }
  return out;
}

function startSender(name) {
  let saved = null;
  try { saved = localStorage.getItem(SENDER_KEY); } catch { /* 저장소 꺼짐 */ }
  if (saved && PEOPLE[saved]) return saved;
  if (/엄마|어머니|mom/i.test(name || "")) return "mom";
  if (/오빠|아들|brother/i.test(name || "")) return "brother";
  return "seongyoon";
}

function setSender(key) {
  if (!PEOPLE[key]) return;
  state.sender = key;
  try { localStorage.setItem(SENDER_KEY, key); } catch { /* 저장소 꺼짐 */ }
  $$("#sender-row [data-sender]").forEach((b) => {
    b.setAttribute("aria-checked", String(b.dataset.sender === key));
  });
  renderChat();
}

function syncMentionChips() {
  const v = $("#chat-input").value;
  $$("#mention-row [data-mention]").forEach((b) => {
    const token = b.dataset.mention === "all" ? "@전체" : PEOPLE[b.dataset.mention].token;
    b.setAttribute("aria-pressed", String(v.includes(token)));
  });
}

function toggleMention(key) {
  const input = $("#chat-input");
  const token = key === "all" ? "@전체" : PEOPLE[key].token;
  let v = input.value;
  if (v.includes(token)) {
    v = v.replace(token, "").replace(/[ \t]{2,}/g, " ").trim();
  } else {
    v = (v.trim() ? v.trim() + " " : "") + token + " ";
  }
  input.value = v;
  syncMentionChips();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function initChatCompose() {
  $$("#sender-row [data-sender]").forEach((b) => {
    b.addEventListener("click", () => setSender(b.dataset.sender));
  });
  $$("#mention-row [data-mention]").forEach((b) => {
    b.addEventListener("click", () => toggleMention(b.dataset.mention));
  });
  $("#chat-input").addEventListener("input", syncMentionChips);
  setSender(state.sender || "seongyoon");
  syncMentionChips();
}

function sendChat() {
  const input = $("#chat-input");
  const text = input.value.trim().replace(/[ \t]{2,}/g, " ");
  if (!text) return;
  if (!state.me) { toast("먼저 비서실에 들어와 주세요"); return; }
  const who = state.sender || "seongyoon";
  const person = PEOPLE[who];
  const mentions = parseMentions(text);
  const status = {};
  PICKLE_KEYS.forEach((k) => { if (mentions.includes(k)) status[k] = "waiting"; });
  const payload = {
    sender: who,
    senderName: person.name,
    role: "human",
    text: text.slice(0, 300),
    mentions,
    ts: Date.now(),
  };
  if (Object.keys(status).length) payload.status = status;
  input.value = "";
  syncMentionChips();
  push(dbRef(db, "fam/chat"), payload).catch(() => {
    toast("메시지를 보내지 못했어요");
    input.value = text;
    syncMentionChips();
  });
}

function mentionText(text) {
  const box = el("div", { class: "chat-text" });
  const src = String(text || "");
  let last = 0;
  for (const hit of src.matchAll(MENTION_RE)) {
    if (hit.index > last) box.append(document.createTextNode(src.slice(last, hit.index)));
    const isPickle = PEOPLE[TOKEN_KEY[hit[1]]]?.kind === "pickle" || hit[1] === "전체";
    box.append(el("span", { class: `mention${isPickle ? " is-pickle" : ""}`, text: hit[0] }));
    last = hit.index + hit[0].length;
  }
  if (last < src.length) box.append(document.createTextNode(src.slice(last)));
  return box;
}

function cycleStatus(msgId, target, current) {
  const next = STATUS_NEXT[current] || "waiting";
  set(dbRef(db, `fam/chat/${msgId}/status/${target}`), next).catch(() => toast("상태를 바꾸지 못했어요"));
}

function statusBadges(m) {
  const st = m.status || {};
  const targets = Object.keys(st).filter((k) => PEOPLE[k] && PEOPLE[k].kind === "pickle");
  if (!targets.length) return null;
  const row = el("div", { class: "chat-badges" });
  targets.forEach((k) => {
    const s = STATUS_LABEL[st[k]] ? st[k] : "waiting";
    row.append(el("button", {
      type: "button",
      class: `chat-badge is-${s}`,
      title: `${PEOPLE[k].name} · ${STATUS_LABEL[s]} (눌러서 상태 바꾸기)`,
      onclick: () => cycleStatus(m.id, k, s),
    },
      el("span", { class: "badge-dot" }),
      el("span", { class: "badge-name", text: PEOPLE[k].name }),
      el("span", { class: "badge-state", text: STATUS_LABEL[s] }),
    ));
  });
  return row;
}

function renderChat() {
  const log = $("#chat-log");
  if (!log) return;
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  log.replaceChildren();

  if (!state.chat.length) {
    log.append(el("p", { class: "empty", text: "아직 나눈 말이 없어요. @윤슬 을 불러 첫 인사를 건네 볼까요?" }));
    return;
  }

  const byId = new Map(state.chat.map((m) => [m.id, m]));
  state.chat.forEach((m) => {
    const kind = m.role === "pickle" ? "pickle" : "human";
    const person = PEOPLE[m.sender] || {};
    const name = m.senderName || person.name || "가족";
    const mine = kind === "human" && m.sender === state.sender;
    const orig = m.replyTo ? byId.get(m.replyTo) : null;

    const body = el("div", { class: "chat-body" },
      el("p", { class: "chat-who", text: `${name} · ${relTime(m.ts)}` }),
    );
    if (orig) {
      const quote = String(orig.text || "").slice(0, 40);
      body.append(el("p", { class: "chat-quote", text: `↳ ${quote}${String(orig.text || "").length > 40 ? "…" : ""}` }));
    }
    body.append(mentionText(m.text));
    const badges = statusBadges(m);
    if (badges) body.append(badges);

    log.append(el("div", { class: `chat-msg${mine ? " is-me" : ""}${kind === "pickle" ? " is-pickle" : ""}` },
      gem(person.initial || "ㅇ", person.color || "#cfd8e3"),
      body,
    ));
  });

  if (nearBottom) log.scrollTop = log.scrollHeight;
}

/* ---------------- 회의실 · 투표 ---------------- */
function openPollSheet() {
  $("#poll-q").value = "";
  const wrap = $("#poll-opts");
  wrap.replaceChildren();
  addPollOptionRow("");
  addPollOptionRow("");
  const addBtn = el("button", {
    type: "button", class: "btn btn-ghost btn-sm", text: "+ 선택지 추가",
    style: "align-self:flex-start;margin-top:2px",
    onclick: () => {
      if ($$("#poll-opts .row").length >= 4) { toast("선택지는 4개까지 가능해요"); return; }
      const row = addPollOptionRow("");
      wrap.insertBefore(row, addBtn);
      row.querySelector("input").focus();
    },
  });
  wrap.append(addBtn);
  openSheet("#sheet-poll");
  setTimeout(() => $("#poll-q").focus(), 120);
}

function addPollOptionRow(value) {
  const wrap = $("#poll-opts");
  if (value === null || value === undefined) return null;
  const row = el("div", { class: "row" },
    el("input", { class: "text-input", type: "text", maxlength: "30", placeholder: "선택지", value }),
    el("button", { type: "button", text: "✕", onclick: () => {
      if ($$(".row", wrap).length <= 2) { toast("선택지는 2개 이상 필요해요"); return; }
      row.remove();
    } }),
  );
  wrap.append(row);
  return row;
}

function createPoll() {
  const q = $("#poll-q").value.trim();
  const opts = $$("#poll-opts .row input").map((i) => i.value.trim()).filter(Boolean);
  if (!q) { toast("무엇을 정할지 적어 주세요"); $("#poll-q").focus(); return; }
  if (opts.length < 2) { toast("선택지를 2개 이상 적어 주세요"); return; }

  const optObj = {};
  opts.slice(0, 4).forEach((t, idx) => { optObj["o" + idx] = { t: t.slice(0, 30) }; });

  push(dbRef(db, "fam/polls"), {
    q: q.slice(0, 70),
    by: state.me.name,
    u: state.me.id,
    ts: serverTimestamp(),
    opts: optObj,
    votes: {},
  }).then(() => { closeSheets(); toast("안건을 올렸어요"); })
    .catch(() => toast("안건을 올리지 못했어요"));
}

function renderPolls() {
  const wrap = $("#poll-list");
  const list = Object.entries(state.polls)
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  $("#poll-empty").hidden = list.length > 0;
  wrap.replaceChildren();

  const myId = state.me?.id;
  list.forEach((p) => {
    const votes = p.votes || {};
    const opts = Object.entries(p.opts || {});
    const total = Object.keys(votes).length;
    const mine = votes[myId];

    const card = el("div", { class: "poll" },
      el("p", { class: "poll-q", text: p.q || "" }),
      el("p", { class: "poll-by", text: `${p.by || "가족"} · ${relTime(p.ts)} · ${total}명 참여` }),
    );

    const optWrap = el("div", { class: "poll-opts" });
    opts.forEach(([oid, o]) => {
      const count = Object.values(votes).filter((v) => v === oid).length;
      const pct = total ? Math.round((count / total) * 100) : 0;
      const btn = el("button", {
        class: "poll-opt",
        type: "button",
        "aria-pressed": String(mine === oid),
        onclick: () => vote(p.id, oid, mine),
      },
        el("span", { class: "bar", style: `width:${pct}%` }),
        el("span", { class: "opt-label", text: o.t || "" }),
        el("span", { class: "opt-pct", text: total ? `${count}표 ${pct}%` : "—" }),
      );
      optWrap.append(btn);
    });
    card.append(optWrap);

    const voters = Object.keys(votes).map((vid) => {
      const m = state.members[vid];
      return { name: m?.name || "가족", initial: m?.initial || "?", color: m?.color || "#cfd8e3" };
    });
    if (voters.length) {
      card.append(el("div", { class: "poll-voters" },
        el("span", { class: "muted", text: "참여:" }),
        voters.map((v) => el("span", { class: "voter", title: v.name, text: v.initial, style: `background:${v.color}` })),
      ));
    }

    if (p.u ? p.u === state.me.id : p.by === state.me.name) {
      card.append(el("div", { class: "poll-actions" },
        el("button", { class: "poll-del", type: "button", text: "안건 지우기", onclick: () => deletePoll(p.id) }),
      ));
    }
    wrap.append(card);
  });
}

function vote(pollId, optId, current) {
  const path = dbRef(db, `fam/polls/${pollId}/votes/${state.me.id}`);
  if (current === optId) {
    remove(path).then(() => toast("투표를 취소했어요")).catch(() => toast("투표를 저장하지 못했어요"));
  } else {
    set(path, optId).then(() => toast("투표했어요")).catch(() => toast("투표를 저장하지 못했어요"));
  }
}

function deletePoll(id) {
  remove(dbRef(db, `fam/polls/${id}`))
    .then(() => toast("안건을 지웠어요"))
    .catch(() => toast("지우지 못했어요"));
}

/* ---------------- 작업실 ---------------- */
function setEventDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  $("#event-date").value = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function openEventSheet() {
  $("#event-title").value = "";
  $("#event-memo").value = "";
  const d = new Date();
  d.setDate(d.getDate() + 7);
  $("#event-date").value = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  const quick = $("#event-quick");
  quick.replaceChildren();
  [["오늘", 0], ["내일", 1], ["1주 뒤", 7], ["2주 뒤", 14], ["한 달 뒤", 30]].forEach(([label, off]) => {
    quick.append(el("button", {
      type: "button", text: label, onclick: () => setEventDate(off),
    }));
  });

  openSheet("#sheet-event");
  setTimeout(() => $("#event-title").focus(), 120);
}

function createEvent() {
  const title = $("#event-title").value.trim();
  const date = $("#event-date").value;
  const memo = $("#event-memo").value.trim();
  if (!title) { toast("일정 이름을 적어 주세요"); return; }
  if (!date) { toast("날짜를 골라 주세요"); return; }
  push(dbRef(db, "fam/events"), {
    title: title.slice(0, 40), date, memo: memo.slice(0, 60),
    by: state.me.name, u: state.me.id, ts: serverTimestamp(),
  }).then(() => { closeSheets(); toast("일정을 추가했어요"); })
    .catch(() => toast("일정을 추가하지 못했어요"));
}

function renderEvents() {
  const wrap = $("#event-list");
  const list = Object.entries(state.events)
    .map(([id, e]) => ({ id, ...e }))
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  $("#event-empty").hidden = list.length > 0;
  wrap.replaceChildren();

  list.forEach((e) => {
    const dd = ddayOf(e.date);
    const past = dd !== null && dd < 0;
    const [y, m, d] = (e.date || "").split("-");
    const color = past ? "#cbd5df" : dd !== null && dd <= 7 ? "#ff9f76" : "#8fd3ff";
    const badge = el("div", { class: "event-date-badge", style: `--c:${color}` },
      el("div", { class: "dday", text: dd === null ? "—" : ddayLabel(dd) }),
      el("div", { class: "md", text: `${Number(m) || ""}/${Number(d) || ""}` }),
    );
    const node = el("div", { class: `event${past ? " is-past" : ""}`, style: `--c:${color}` },
      badge,
      el("div", { class: "event-body" },
        el("strong", { text: e.title || "" }),
        el("span", { text: [e.memo, e.by].filter(Boolean).join(" · ") || (e.date || "") }),
      ),
    );
    if (e.u ? e.u === state.me.id : e.by === state.me.name) {
      node.append(el("button", {
        class: "event-del", type: "button", text: "✕", "aria-label": "일정 삭제",
        onclick: () => remove(dbRef(db, `fam/events/${e.id}`)).catch(() => toast("지우지 못했어요")),
      }));
    }
    if (past) node.style.opacity = ".65";
    wrap.append(node);
  });
}

function addTodo() {
  const input = $("#todo-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  push(dbRef(db, "fam/todos"), {
    text: text.slice(0, 100), done: false, by: state.me.name, u: state.me.id, ts: serverTimestamp(),
  }).catch(() => toast("할 일을 추가하지 못했어요"));
}

function renderTodos() {
  const ul = $("#todo-list");
  const list = Object.entries(state.todos)
    .map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => (Number(a.done) - Number(b.done)) || ((a.ts || 0) - (b.ts || 0)));

  const doneCount = list.filter((t) => t.done).length;
  $("#todo-count").textContent = `${doneCount} / ${list.length}`;
  ul.replaceChildren();

  if (!list.length) {
    ul.append(el("li", { style: "border:none;background:none;padding:0" },
      el("p", { class: "empty", text: "할 일을 적어 두면 가족 모두가 같이 봐요." })));
    return;
  }

  list.forEach((t) => {
    const li = el("li", { class: t.done ? "is-done" : "" },
      el("button", {
        class: "todo-check", type: "button", "aria-label": "완료 표시",
        onclick: () => update(dbRef(db, `fam/todos/${t.id}`), { done: !t.done }).catch(() => toast("바꾸지 못했어요")),
      }, t.done ? "✓" : ""),
      el("span", { class: "todo-text", text: t.text || "" }),
      t.by ? el("span", { class: "todo-by", text: t.by }) : null,
    );
    if (t.u ? t.u === state.me.id : t.by === state.me.name) {
      li.append(el("button", {
        class: "todo-del", type: "button", text: "✕", "aria-label": "할 일 삭제",
        onclick: () => remove(dbRef(db, `fam/todos/${t.id}`)).catch(() => toast("지우지 못했어요")),
      }));
    }
    ul.append(li);
  });
}

function addNote() {
  const input = $("#note-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  push(dbRef(db, "fam/notes"), {
    text: text.slice(0, 400), by: state.me.name, u: state.me.id, ts: serverTimestamp(),
  }).then(() => toast("메모를 남겼어요")).catch(() => toast("메모를 남기지 못했어요"));
}

function renderNotes() {
  const wrap = $("#note-list");
  const list = Object.entries(state.notes)
    .map(([id, n]) => ({ id, ...n }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  wrap.replaceChildren();
  if (!list.length) {
    wrap.append(el("p", { class: "empty", text: "공유할 작은 정보를 메모로 붙여 두세요." }));
    return;
  }
  list.forEach((n, idx) => {
    const card = el("div", { class: "note", style: `--r:${((idx % 3) - 1) * 0.7}deg` },
      el("p", { text: n.text || "" }),
      el("footer", {},
        el("span", { text: `${n.by || "가족"} · ${relTime(n.ts)}` }),
        (n.u ? n.u === state.me.id : n.by === state.me.name)
          ? el("button", {
              class: "note-del", type: "button", text: "✕", "aria-label": "메모 삭제",
              onclick: () => remove(dbRef(db, `fam/notes/${n.id}`)).catch(() => toast("지우지 못했어요")),
            })
          : null,
      ),
    );
    wrap.append(card);
  });
}

/* ---------------- 시트 ---------------- */
function openSheet(sel) {
  closeSheets(true);
  $("#sheet-backdrop").hidden = false;
  $(sel).hidden = false;
}

function closeSheets(keepBackdrop) {
  $$(".sheet").forEach((s) => { s.hidden = true; });
  if (!keepBackdrop) $("#sheet-backdrop").hidden = true;
}

function openMeSheet() {
  const me = state.members[state.me.id] || state.me;
  $("#me-name-input").value = me.name || "";
  buildPicker($("#me-initials"), INITIALS, me.initial, (v) => { openMeSheet._initial = v; });
  buildPicker($("#me-colors"), COLORS, me.color, (v) => { openMeSheet._color = v; }, true);
  openMeSheet._initial = me.initial;
  openMeSheet._color = me.color;
  openSheet("#sheet-me");
}

function saveMe() {
  const name = $("#me-name-input").value.trim();
  if (!name) { toast("이름을 적어 주세요"); return; }
  const patch = {
    name: name.slice(0, 12),
    initial: openMeSheet._initial || state.me.initial,
    color: openMeSheet._color || state.me.color,
    lastSeen: Date.now(),
  };
  update(memberRef, patch).then(() => {
    state.me = { ...state.me, ...patch };
    writeProfile({ id: state.me.id, name: patch.name, initial: patch.initial, color: patch.color });
    $("#me-name").textContent = patch.name;
    const mg = $("#me-gem");
    mg.textContent = patch.initial;
    mg.style.setProperty("--c", patch.color);
    closeSheets();
    toast("프로필을 바꿨어요");
  }).catch(() => toast("저장하지 못했어요"));
}

function leaveOffice() {
  if (!confirm("오피스에서 나가면 목록과 대화에서 내 캐릭터가 사라져요. 나갈까요?")) return;
  remove(memberRef).then(() => {
    localStorage.removeItem(LS_KEY);
    location.reload();
  }).catch(() => toast("나가지 못했어요"));
}

/* ---------------- 시작 ---------------- */
initGate();
