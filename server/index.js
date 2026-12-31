/**
 * СВОЯК НОВОГОДНИЙ — сервер
 */
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');
const QRCode = require('qrcode');
const { createRoom, getRoom } = require('./rooms');
const { createDefaultPack } = require('./defaultPack');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000
});

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '../public')));

app.get('/api/health', (req, res) => res.json({ ok: true, time: Date.now() }));

app.post('/api/rooms', (req, res) => {
  try {
    const room = createRoom(req.body?.title || 'Новогодний Свояк');
    res.json({
      roomCode: room.code,
      hostToken: room.hostToken,
      tvUrl: `/tv.html?code=${room.code}`,
      hostUrl: `/host.html?code=${room.code}&token=${room.hostToken}`,
      guestUrl: `/guest.html?code=${room.code}`
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Не удалось создать комнату' });
  }
});

app.get('/api/rooms/:code', (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });
  res.json(room.publicState());
});

function publicGuestUrl(req, code) {
  let proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
  if (proto !== 'http' && proto !== 'https') proto = 'https';
  let host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  host = host.replace(/\s/g, '').split('/')[0];
  if (!host) host = 'localhost';
  return proto + '://' + host + '/g/' + encodeURIComponent(String(code || '').toUpperCase());
}

const qrOptions = {
  width: 420, margin: 3,
  color: { dark: '#07111f', light: '#ffffff' },
  errorCorrectionLevel: 'M'
};

app.get('/tv/:code', (req, res) => {
  res.redirect(302, '/tv.html?code=' + encodeURIComponent(String(req.params.code || '').toUpperCase()));
});

app.get('/g/:code', (req, res) => {
  res.redirect(302, '/guest.html?code=' + encodeURIComponent(String(req.params.code || '').toUpperCase()));
});

app.get('/api/rooms/:code/qr.png', async (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).type('text').send('Комната не найдена');
  try {
    const url = publicGuestUrl(req, room.code);
    const png = await QRCode.toBuffer(url, {
      width: 420,
      margin: 3,
      errorCorrectionLevel: 'M',
      color: { dark: '#07111f', light: '#ffffff' }
    });
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Content-Type': 'image/png',
      'Access-Control-Allow-Origin': '*'
    });
    res.send(png);
  } catch (e) {
    console.error('QR PNG generation failed', e);
    res.status(500).type('text').send(e.message || 'Не удалось создать QR-код');
  }
});

app.get('/api/rooms/:code/qr', async (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });
  try {
    const url = publicGuestUrl(req, room.code);
    const qr = await QRCode.toDataURL(url, qrOptions);
    res.set('Cache-Control', 'no-store');
    res.json({ qr, url });
  } catch (e) {
    console.error('QR generation failed', e);
    res.status(500).json({ error: e.message || 'Не удалось создать QR-код' });
  }
});

app.get('/api/pack/default', (req, res) => res.json(createDefaultPack()));

io.on('connection', (socket) => {
  let currentRoom = null;
  let role = null;
  let playerId = null;

  const leaveCurrent = () => {
    if (currentRoom && role === 'guest' && playerId) {
      const room = getRoom(currentRoom);
      if (room) {
        room.setPlayerOnline(playerId, false);
        io.to(currentRoom).emit('players:update', room.getPlayersPublic());
      }
    }
    if (currentRoom) socket.leave(currentRoom);
    currentRoom = null;
    role = null;
    playerId = null;
  };

  socket.on('disconnect', () => leaveCurrent());

  socket.on('join', (payload, cb) => {
    try {
      const { code, role: r, token, playerId: pid, name, sessionToken } = payload || {};
      const room = getRoom((code || '').toUpperCase());
      if (!room) return cb?.({ ok: false, error: 'Комната не найдена' });

      if (r === 'host') {
        if (token !== room.hostToken) return cb?.({ ok: false, error: 'Неверный токен ведущего' });
        leaveCurrent();
        currentRoom = room.code;
        role = 'host';
        socket.join(room.code);
        socket.join(`${room.code}:host`);
        cb?.({ ok: true, state: room.fullState() });
        return;
      }

      if (r === 'tv') {
        leaveCurrent();
        currentRoom = room.code;
        role = 'tv';
        socket.join(room.code);
        socket.join(`${room.code}:tv`);
        cb?.({ ok: true, state: room.publicState() });
        return;
      }

      if (r === 'guest') {
        let player = null;
        if (pid && sessionToken) player = room.reconnectPlayer(pid, sessionToken);
        if (!player) {
          if (!name || typeof name !== 'string' || name.trim().length < 1) {
            return cb?.({ ok: false, error: 'Введите имя' });
          }
          const result = room.addPlayer(name.trim().slice(0, 24));
          if (!result.ok) return cb?.({ ok: false, error: result.error });
          player = result.player;
        }
        leaveCurrent();
        currentRoom = room.code;
        role = 'guest';
        playerId = player.id;
        socket.join(room.code);
        room.setPlayerOnline(player.id, true);
        io.to(room.code).emit('players:update', room.getPlayersPublic());
        cb?.({
          ok: true,
          player: { id: player.id, name: player.name, score: player.score, sessionToken: player.sessionToken },
          state: room.publicState()
        });
        return;
      }

      cb?.({ ok: false, error: 'Неизвестная роль' });
    } catch (e) {
      console.error('join error', e);
      cb?.({ ok: false, error: 'Ошибка подключения' });
    }
  });

  const requireHost = (cb) => {
    if (role !== 'host' || !currentRoom) {
      cb?.({ ok: false, error: 'Только ведущий' });
      return null;
    }
    const room = getRoom(currentRoom);
    if (!room) {
      cb?.({ ok: false, error: 'Комната не найдена' });
      return null;
    }
    return room;
  };

  const hostEvents = [
    ['host:start', (p, room) => { room.startGame(); return { ok: true }; }],
    ['host:setRound', (p, room) => { room.setRound(p?.roundIndex ?? 0); return { ok: true }; }],
    ['host:selectQuestion', (p, room) => room.selectQuestion(p?.categoryIndex, p?.questionIndex)],
    ['host:revealQuestion', (p, room) => room.revealQuestion()],
    ['host:openBuzzer', (p, room) => room.openBuzzer()],
    ['host:closeBuzzer', (p, room) => { room.closeBuzzer(); return { ok: true }; }],
    ['host:judge', (p, room) => room.judge(p?.correct === true)],
    ['host:revealAnswer', (p, room) => { room.revealAnswer(); return { ok: true }; }],
    ['host:endQuestion', (p, room) => { room.endQuestion(); return { ok: true }; }],
    ['host:reopenBuzzer', (p, room) => room.reopenBuzzer()],
    ['host:setScore', (p, room) => room.setScore(p?.playerId, p?.score)],
    ['host:renamePlayer', (p, room) => room.renamePlayer(p?.playerId, p?.name)],
    ['host:removePlayer', (p, room) => room.removePlayer(p?.playerId)],
    ['host:setChooser', (p, room) => { room.setChooser(p?.playerId); return { ok: true }; }],
    ['host:loadPack', (p, room) => room.loadPack(p?.pack)],
    ['host:startFinal', (p, room) => room.startFinal()],
    ['host:lockFinalBets', (p, room) => { room.lockFinalBets(); return { ok: true }; }],
    ['host:showFinalQuestion', (p, room) => { room.showFinalQuestion(); return { ok: true }; }],
    ['host:judgeFinal', (p, room) => room.judgeFinal(p?.playerId, p?.correct === true)],
    ['host:finishFinal', (p, room) => room.finishFinal(p?.winnerName)],
    ['host:finishGame', (p, room) => room.finishGame(p?.winnerName)],
    ['host:setAuctionWinner', (p, room) => room.setAuctionWinner(p?.playerId, p?.stake)],
    ['host:passCat', (p, room) => room.passCat(p?.toPlayerId)],
  ];

  for (const [event, handler] of hostEvents) {
    socket.on(event, (payload, cb) => {
      const room = requireHost(cb);
      if (!room) return;
      const result = handler(payload, room);
      if (result && result.ok === false) return cb?.(result);
      broadcast(room);
      cb?.(result || { ok: true });
    });
  }

  socket.on('guest:buzz', (payload, cb) => {
    if (role !== 'guest' || !currentRoom || !playerId) return cb?.({ ok: false, error: 'Не гость' });
    const room = getRoom(currentRoom);
    if (!room) return cb?.({ ok: false, error: 'Комната не найдена' });
    const result = room.buzz(playerId);
    if (!result.ok) return cb?.({ ok: false, error: result.error, status: result.status });
    broadcast(room);
    cb?.({ ok: true, status: 'won' });
  });

  socket.on('guest:finalBet', (payload, cb) => {
    if (role !== 'guest' || !currentRoom || !playerId) return cb?.({ ok: false, error: 'Не гость' });
    const room = getRoom(currentRoom);
    if (!room) return cb?.({ ok: false, error: 'Комната не найдена' });
    const result = room.setFinalBet(playerId, payload?.amount);
    if (!result.ok) return cb?.({ ok: false, error: result.error });
    broadcast(room);
    cb?.(result);
  });

  socket.on('guest:finalAnswer', (payload, cb) => {
    if (role !== 'guest' || !currentRoom || !playerId) return cb?.({ ok: false, error: 'Не гость' });
    const room = getRoom(currentRoom);
    if (!room) return cb?.({ ok: false, error: 'Комната не найдена' });
    const result = room.setFinalAnswer(playerId, payload?.answer);
    if (!result.ok) return cb?.({ ok: false, error: result.error });
    broadcast(room);
    cb?.({ ok: true });
  });

  function broadcast(room) {
    io.to(room.code).emit('state', room.publicState());
    io.to(`${room.code}:host`).emit('state:full', room.fullState());
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n🎄 СВОЯК НОВОГОДНИЙ запущен`);
  console.log(`   http://localhost:${PORT}`);
});
