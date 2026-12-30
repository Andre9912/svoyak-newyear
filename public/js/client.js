/**
 * Общие клиентские утилиты
 */
function getQuery() {
  const p = new URLSearchParams(location.search);
  const o = {};
  for (const [k, v] of p) o[k] = v;
  return o;
}
function $(sel, root = document) { return root.querySelector(sel); }
function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const ch of [].concat(children)) {
    if (ch == null) continue;
    node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
  }
  return node;
}
function formatScore(n) {
  const s = Number(n) || 0;
  return (s > 0 ? '+' : '') + s;
}
function phaseLabel(phase) {
  const map = {
    lobby: 'Лобби',
    playing: 'Выбор вопроса',
    special: 'Сюрприз',
    question: 'Вопрос',
    buzzer: 'Кнопка открыта',
    answering: 'Ответ',
    revealed: 'Ответ показан',
    final_bets: 'Финал: ставки',
    final_question: 'Финал: вопрос',
    final_answers: 'Финал: ответы',
    finished: 'Игра окончена'
  };
  return map[phase] || phase;
}
function connectSocket() {
  return io({
    transports: ['polling', 'websocket'],
    upgrade: true,
    reconnection: true,
    reconnectionAttempts: 30,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
    timeout: 30000
  });
}
function saveSession(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch (_) {}
}
function loadSession(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}
function vibrate(ms = 40) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
}
