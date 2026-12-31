/**
 * Игровая логика комнат
 */
const { v4: uuidv4 } = require('uuid');
const { createDefaultPack } = require('./defaultPack');

const rooms = new Map();

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  if (rooms.has(code)) return generateCode();
  return code;
}

function createRoom(title = 'Новогодний Свояк') {
  const code = generateCode();
  const room = new Room(code, title);
  rooms.set(code, room);
  return room;
}

function getRoom(code) {
  if (!code) return null;
  return rooms.get(String(code).toUpperCase()) || null;
}

function getAllRooms() { return Array.from(rooms.values()); }
function deleteRoom(code) { rooms.delete(String(code).toUpperCase()); }

class Room {
  constructor(code, title) {
    this.code = code;
    this.title = title;
    this.hostToken = uuidv4();
    this.createdAt = Date.now();
    this.players = new Map();
    this.maxPlayers = 8;
    this.pack = createDefaultPack();
    this.roundIndex = 0;
    this.phase = 'lobby';
    this.chooserId = null;
    this.current = null;
    this.buzzerOpen = false;
    this.buzzWinnerId = null;
    this.excludedFromBuzz = new Set();
    this.answerRevealed = false;
    this.finalBets = new Map();
    this.finalAnswers = new Map();
    this.finalLocked = false;
    this.finalJudged = new Map();
    this.winnerName = null;
    this.history = [];
  }

  log(action, data = {}) {
    this.history.push({ t: Date.now(), action, ...data });
    if (this.history.length > 200) this.history.shift();
  }

  addPlayer(name) {
    if (this.players.size >= this.maxPlayers) return { ok: false, error: 'Комната заполнена (макс. 8)' };
    const lower = name.toLowerCase();
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() === lower) return { ok: false, error: 'Такое имя уже занято' };
    }
    const id = uuidv4();
    const player = { id, name, score: 0, sessionToken: uuidv4(), online: true, joinedAt: Date.now() };
    this.players.set(id, player);
    if (!this.chooserId) this.chooserId = id;
    this.log('player_join', { playerId: id, name });
    return { ok: true, player };
  }

  reconnectPlayer(id, sessionToken) {
    const p = this.players.get(id);
    if (p && p.sessionToken === sessionToken) { p.online = true; return p; }
    return null;
  }

  setPlayerOnline(id, online) { const p = this.players.get(id); if (p) p.online = online; }

  removePlayer(id) {
    if (!this.players.has(id)) return { ok: false, error: 'Игрок не найден' };
    this.players.delete(id);
    if (this.chooserId === id) this.chooserId = this.players.keys().next().value || null;
    this.log('player_remove', { playerId: id });
    return { ok: true };
  }

  renamePlayer(id, name) {
    const p = this.players.get(id);
    if (!p) return { ok: false, error: 'Игрок не найден' };
    if (!name || !String(name).trim()) return { ok: false, error: 'Пустое имя' };
    const n = String(name).trim().slice(0, 24);
    for (const other of this.players.values()) {
      if (other.id !== id && other.name.toLowerCase() === n.toLowerCase()) return { ok: false, error: 'Имя занято' };
    }
    p.name = n;
    return { ok: true };
  }

  setScore(id, score) {
    const p = this.players.get(id);
    if (!p) return { ok: false, error: 'Игрок не найден' };
    const s = Number(score);
    if (!Number.isFinite(s)) return { ok: false, error: 'Некорректный счёт' };
    p.score = Math.round(s);
    return { ok: true };
  }

  setChooser(id) { if (id && this.players.has(id)) this.chooserId = id; }

  startGame() {
    for (const round of (this.pack.rounds || [])) for (const cat of (round.categories || [])) for (const q of (cat.questions || [])) q.played = false;
    for (const player of this.players.values()) player.score = 0;
    this.phase = 'playing';
    this.roundIndex = 0;
    this.current = null;
    this.buzzerOpen = false;
    this.buzzWinnerId = null;
    this.excludedFromBuzz.clear();
    this.answerRevealed = false;
    this.winnerName = null;
    if (!this.chooserId && this.players.size) this.chooserId = this.players.keys().next().value;
    this.log('game_start');
  }

  setRound(idx) {
    const rounds = this.pack.rounds || [];
    if (!Number.isInteger(idx) || idx < 0 || idx >= rounds.length) return { ok: false, error: 'Такого раунда нет' };
    this.roundIndex = idx;
    this.current = null;
    this.phase = 'playing';
    this.buzzerOpen = false;
    this.buzzWinnerId = null;
    this.excludedFromBuzz.clear();
    this.answerRevealed = false;
    return { ok: true };
  }

  loadPack(pack) {
    if (!pack || !Array.isArray(pack.rounds) || pack.rounds.length < 1) return { ok: false, error: 'В пакете должен быть хотя бы один раунд' };
    for (const [ri, round] of pack.rounds.entries()) {
      if (!round || !Array.isArray(round.categories) || round.categories.length < 1) return { ok: false, error: 'В раунде ' + (ri + 1) + ' нет категорий' };
      for (const [ci, cat] of round.categories.entries()) {
        if (!cat || typeof cat.name !== 'string' || !cat.name.trim() || !Array.isArray(cat.questions) || cat.questions.length !== 5) return { ok: false, error: 'В каждой категории должно быть имя и ровно 5 вопросов (раунд ' + (ri + 1) + ', категория ' + (ci + 1) + ')' };
        for (const [qi, q] of cat.questions.entries()) {
          if (!q || typeof q.text !== 'string' || !q.text.trim() || typeof q.answer !== 'string' || !q.answer.trim() || !Number.isFinite(Number(q.value)) || Number(q.value) <= 0) return { ok: false, error: 'Проверьте текст, ответ и стоимость вопроса ' + (qi + 1) };
          if (!['normal', 'cat', 'auction', 'double'].includes(q.type || 'normal')) return { ok: false, error: 'Неизвестный тип вопроса: ' + q.type };
        }
      }
    }
    if (!pack.final || typeof pack.final.question !== 'string' || !pack.final.question.trim() || typeof pack.final.answer !== 'string' || !pack.final.answer.trim()) return { ok: false, error: 'В пакете должен быть финальный вопрос с ответом' };
    this.pack = pack;
    this.roundIndex = 0;
    this.current = null;
    this.phase = 'lobby';
    return { ok: true };
  }

  selectQuestion(catIdx, qIdx) {
    if (this.phase !== 'playing' || this.current) return { ok: false, error: 'Сначала завершите текущий вопрос' };
    const round = this.pack.rounds[this.roundIndex];
    if (!round) return { ok: false, error: 'Нет раунда' };
    const cat = round.categories[catIdx];
    if (!cat) return { ok: false, error: 'Нет категории' };
    const q = cat.questions[qIdx];
    if (!q) return { ok: false, error: 'Нет вопроса' };
    if (q.played) return { ok: false, error: 'Вопрос уже сыгран' };
    const type = q.type || 'normal';
    this.current = {
      catIdx, qIdx, categoryName: cat.name, question: q.text, answer: q.answer,
      value: q.value, type, specialMeta: q.specialMeta || null,
      modifierRevealed: true, questionRevealed: false
    };
    this.buzzWinnerId = null;
    this.excludedFromBuzz.clear();
    this.answerRevealed = false;
    this.current.questionRevealed = (type === 'normal' || type === 'double');
    if (type === 'normal' || type === 'double') {
      this.phase = 'buzzer';
      this.buzzerOpen = true;
    } else {
      this.phase = 'special';
      this.buzzerOpen = false;
    }
    this.log('select_question', { catIdx, qIdx, type });
    return { ok: true };
  }

  revealQuestion() {
    if (!this.current) return { ok: false, error: 'Нет вопроса' };
    this.current.questionRevealed = true;
    if (this.phase === 'special') this.phase = 'question';
    return { ok: true };
  }

  openBuzzer() {
    if (!this.current || !['question', 'special'].includes(this.phase)) return { ok: false, error: 'Сейчас нельзя открыть кнопку' };
    this.current.questionRevealed = true;
    if (this.phase === 'special') this.phase = 'question';
    if (this.current.type === 'cat' && !this.current.catPassedTo) return { ok: false, error: 'Сначала передайте «Мешок»' };
    if (this.current.type === 'auction' && !this.current.auctionWinnerId) return { ok: false, error: 'Сначала определите победителя торга' };
    this.phase = 'buzzer';
    this.buzzerOpen = true;
    this.buzzWinnerId = null;
    if (this.current.type === 'cat' && this.current.catPassedTo) {
      this.buzzWinnerId = this.current.catPassedTo;
      this.buzzerOpen = false;
      this.phase = 'answering';
    }
    if (this.current.type === 'auction' && this.current.auctionWinnerId) {
      this.buzzWinnerId = this.current.auctionWinnerId;
      this.buzzerOpen = false;
      this.phase = 'answering';
    }
    return { ok: true };
  }

  closeBuzzer() {
    this.buzzerOpen = false;
    if (this.phase === 'buzzer') this.phase = 'question';
  }

  buzz(playerId) {
    if (!this.buzzerOpen || this.phase !== 'buzzer') return { ok: false, error: 'Кнопка закрыта', status: 'closed' };
    if (this.buzzWinnerId) return { ok: false, error: 'Уже занято', status: 'taken' };
    if (this.excludedFromBuzz.has(playerId)) return { ok: false, error: 'Вы уже отвечали', status: 'excluded' };
    if (!this.players.has(playerId)) return { ok: false, error: 'Игрок не найден', status: 'error' };
    this.buzzWinnerId = playerId;
    this.buzzerOpen = false;
    this.phase = 'answering';
    this.log('buzz_win', { playerId });
    return { ok: true, status: 'won' };
  }

  reopenBuzzer() {
    if (!this.current || !['question', 'revealed', 'buzzer', 'answering'].includes(this.phase)) {
      return { ok: false, error: 'Нет активного вопроса' };
    }
    this.buzzWinnerId = null;
    this.excludedFromBuzz.clear();
    this.current.questionRevealed = true;
    this.buzzerOpen = true;
    this.phase = 'buzzer';
    this.answerRevealed = false;
    return { ok: true };
  }

  judge(correct) {
    if (!this.current || !this.buzzWinnerId || this.phase !== 'answering') return { ok: false, error: 'Сейчас нет ответа для судейства' };
    const player = this.players.get(this.buzzWinnerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };
    let value = this.current.value;
    if (this.current.type === 'auction' && this.current.auctionStake != null) value = this.current.auctionStake;
    if (this.current.type === 'double') value = value * 2;
    if (correct) {
      player.score += value;
      this.chooserId = this.buzzWinnerId;
      const round = this.pack.rounds[this.roundIndex];
      const q = round?.categories?.[this.current.catIdx]?.questions?.[this.current.qIdx];
      if (q) q.played = true;
      this.phase = 'revealed';
      this.buzzerOpen = false;
      this.answerRevealed = true;
      return { ok: true, correct: true, value, newScore: player.score };
    } else {
      player.score -= value;
      this.excludedFromBuzz.add(this.buzzWinnerId);
      this.buzzWinnerId = null;
      this.phase = 'buzzer';
      this.buzzerOpen = true;
      this.answerRevealed = false;
      return { ok: true, correct: false, value, newScore: player.score };
    }
  }

  revealAnswer() { this.answerRevealed = true; this.phase = 'revealed'; this.buzzerOpen = false; }

  endQuestion() {
    if (this.current) {
      const round = this.pack.rounds[this.roundIndex];
      const q = round?.categories?.[this.current.catIdx]?.questions?.[this.current.qIdx];
      if (q) q.played = true;
    }
    this.current = null;
    this.phase = 'playing';
    this.buzzerOpen = false;
    this.buzzWinnerId = null;
    this.excludedFromBuzz.clear();
    this.answerRevealed = false;
  }

  passCat(toPlayerId) {
    if (!this.current || this.current.type !== 'cat') return { ok: false, error: 'Это не «Мешок»' };
    if (!this.players.has(toPlayerId)) return { ok: false, error: 'Игрок не найден' };
    this.current.catPassedTo = toPlayerId;
    this.current.questionRevealed = true;
    this.phase = 'answering';
    this.buzzWinnerId = toPlayerId;
    this.buzzerOpen = false;
    return { ok: true };
  }

  setAuctionWinner(playerId, stake) {
    if (!this.current || this.current.type !== 'auction') return { ok: false, error: 'Это не торг' };
    if (!this.players.has(playerId)) return { ok: false, error: 'Игрок не найден' };
    const s = Number(stake);
    if (!Number.isFinite(s) || s < this.current.value) return { ok: false, error: 'Ставка должна быть ≥ номинала' };
    this.current.auctionWinnerId = playerId;
    this.current.auctionStake = Math.round(s);
    this.current.questionRevealed = true;
    this.phase = 'answering';
    this.buzzWinnerId = playerId;
    this.buzzerOpen = false;
    return { ok: true };
  }

  startFinal() {
    if (!this.pack.final || !this.pack.final.question) return { ok: false, error: 'В пакете нет финала' };
    this.phase = 'final_bets';
    this.finalBets.clear();
    this.finalAnswers.clear();
    this.finalJudged.clear();
    this.finalLocked = false;
    this.current = null;
    return { ok: true };
  }

  setFinalBet(playerId, amount) {
    if (this.phase !== 'final_bets' || this.finalLocked) return { ok: false, error: 'Ставки закрыты' };
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Игрок не найден' };
    let a = Number(amount);
    if (!Number.isFinite(a) || a < 0) return { ok: false, error: 'Некорректная ставка' };
    a = Math.round(a);
    const max = Math.max(0, p.score);
    if (a > max) a = max;
    this.finalBets.set(playerId, a);
    this.log('final_bet', { playerId, amount: a });
    return { ok: true, amount: a };
  }

  lockFinalBets() {
    this.finalLocked = true;
    this.phase = 'final_answers';
    for (const id of this.players.keys()) {
      if (!this.finalBets.has(id)) this.finalBets.set(id, 0);
    }
    this.log('final_bets_locked');
  }

  showFinalQuestion() { this.phase = 'final_answers'; }

  setFinalAnswer(playerId, answer) {
    if (this.phase !== 'final_answers' && this.phase !== 'final_question') return { ok: false, error: 'Сейчас нельзя' };
    if (!this.players.has(playerId)) return { ok: false, error: 'Игрок не найден' };
    if (this.finalJudged.has(playerId)) return { ok: false, error: 'Ответ уже оценён' };
    const text = String(answer || '').trim().slice(0, 200);
    if (!text) return { ok: false, error: 'Введите ответ' };
    this.finalAnswers.set(playerId, text);
    this.log('final_answer', { playerId });
    return { ok: true };
  }

  judgeFinal(playerId, correct) {
    if (this.phase !== 'final_answers' || !this.finalLocked) return { ok: false, error: 'Сначала закройте ставки и покажите финальный вопрос' };
    if (!this.players.has(playerId)) return { ok: false, error: 'Игрок не найден' };
    if (this.finalJudged.has(playerId)) return { ok: false, error: 'Ответ этого игрока уже оценён' };
    if (!this.finalAnswers.has(playerId)) return { ok: false, error: 'Игрок ещё не отправил финальный ответ' };
    const bet = this.finalBets.get(playerId) || 0;
    const p = this.players.get(playerId);
    if (correct) p.score += bet; else p.score -= bet;
    this.finalJudged.set(playerId, correct);
    return { ok: true };
  }

  finishFinal(winnerName) { return this.finishGame(winnerName); }

  finishGame(winnerName) {
    this.phase = 'finished';
    this.buzzerOpen = false;
    this.current = null;
    const name = (winnerName && String(winnerName).trim()) || null;
    if (name) this.winnerName = name.slice(0, 48);
    else {
      const ranked = this.getPlayersPublic().sort((a, b) => b.score - a.score);
      this.winnerName = ranked[0]?.name || '—';
    }
    this.log('game_finished', { winnerName: this.winnerName });
    return { ok: true, winnerName: this.winnerName };
  }

  getPlayersPublic() {
    return Array.from(this.players.values()).map(p => ({
      id: p.id, name: p.name, score: p.score, online: p.online
    }));
  }

  modifierLabel(type) {
    if (type === 'cat') return 'Мешок';
    if (type === 'auction') return 'Торг';
    if (type === 'double') return 'Риск ×2';
    return null;
  }

  publicState() {
    const round = this.pack.rounds?.[this.roundIndex] || null;
    const board = round ? round.categories.map(cat => ({
      name: cat.name,
      questions: cat.questions.map(q => ({ value: q.value, played: !!q.played }))
    })) : [];

    let currentPublic = null;
    if (this.current) {
      const t = this.current.type || 'normal';
      const showMod = this.phase === 'special' && (t === 'cat' || t === 'auction');
      currentPublic = {
        categoryName: this.current.categoryName,
        question: (this.current.questionRevealed && ['special','question','buzzer','answering','revealed'].includes(this.phase))
          ? this.current.question : null,
        value: t === 'auction' && this.current.auctionStake != null ? this.current.auctionStake : this.current.value,
        type: showMod ? t : (t === 'normal' || t === 'double' ? 'normal' : t),
        modifier: showMod ? this.modifierLabel(t) : null,
        questionRevealed: !!this.current.questionRevealed,
        answer: this.answerRevealed ? this.current.answer : null,
        catPassedTo: this.current.catPassedTo || null,
        auctionWinnerId: this.current.auctionWinnerId || null
      };
    }

    const buzzName = this.buzzWinnerId ? (this.players.get(this.buzzWinnerId)?.name || null) : null;

    let finalPublic = null;
    if (this.phase.startsWith('final') || this.phase === 'finished') {
      finalPublic = {
        category: this.pack.final?.category || 'Финал',
        question: ['final_answers', 'finished', 'final_question'].includes(this.phase) ? (this.pack.final?.question || null) : null,
        answer: this.phase === 'finished' ? (this.pack.final?.answer || null) : null,
        betsLocked: this.finalLocked,
        bets: this.finalLocked ? Object.fromEntries(
          Array.from(this.finalBets.entries()).map(([id, amt]) => [this.players.get(id)?.name || id, amt])
        ) : null
      };
    }

    let ranking = null;
    if (this.phase === 'finished') ranking = this.getPlayersPublic().sort((a, b) => b.score - a.score);

    return {
      code: this.code, title: this.pack.title || this.title, phase: this.phase,
      roundIndex: this.roundIndex, roundName: round?.name || ('Раунд ' + (this.roundIndex + 1)),
      board, players: this.getPlayersPublic(), chooserId: this.chooserId,
      current: currentPublic, buzzerOpen: this.buzzerOpen, buzzWinnerId: this.buzzWinnerId,
      buzzWinnerName: buzzName, answerRevealed: this.answerRevealed,
      final: finalPublic, ranking,
      announcedWinner: this.winnerName,
      maxPlayers: this.maxPlayers
    };
  }

  fullState() {
    const pub = this.publicState();
    return {
      ...pub,
      hostToken: this.hostToken,
      pack: this.pack,
      currentFull: this.current,
      excludedFromBuzz: Array.from(this.excludedFromBuzz),
      finalBets: Object.fromEntries(this.finalBets),
      finalAnswers: Object.fromEntries(this.finalAnswers),
      finalJudged: Object.fromEntries(this.finalJudged),
      finalLocked: this.finalLocked
    };
  }
}

module.exports = { createRoom, getRoom, getAllRooms, deleteRoom, Room };
