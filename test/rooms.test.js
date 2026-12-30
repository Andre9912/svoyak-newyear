const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoom } = require('../server/rooms');
const { createDefaultPack } = require('../server/defaultPack');

test('question starts closed and server grants only one buzzer winner', () => {
  const room = createRoom();
  const a = room.addPlayer('Аня').player;
  const b = room.addPlayer('Борис').player;
  room.startGame();
  assert.equal(room.selectQuestion(0, 0).ok, true);
  assert.equal(room.phase, 'buzzer');
  assert.equal(room.buzzerOpen, true, 'selection must open the buzzer for all connected players');
  assert.equal(room.buzz(a.id).ok, true);
  assert.equal(room.buzz(b.id).ok, false);
  assert.equal(room.buzzWinnerId, a.id);
});

test('wrong answer deducts points and blocks same player from buzzing again', () => {
  const room = createRoom();
  const a = room.addPlayer('Аня').player;
  const b = room.addPlayer('Борис').player;
  room.startGame();
  room.selectQuestion(0, 0);
  room.openBuzzer();
  room.buzz(a.id);
  const judged = room.judge(false);
  assert.equal(judged.ok, true);
  assert.equal(a.score, -100);
  assert.equal(room.buzzerOpen, true);
  assert.equal(room.buzz(a.id).status, 'excluded');
  assert.equal(room.buzz(b.id).ok, true);
});

test('correct answer awards points and marks the tile as played', () => {
  const room = createRoom();
  const player = room.addPlayer('Аня').player;
  room.startGame();
  room.selectQuestion(0, 0);
  room.openBuzzer();
  room.buzz(player.id);
  assert.equal(room.judge(true).ok, true);
  assert.equal(player.score, 100);
  assert.equal(room.phase, 'revealed');
  assert.equal(room.pack.rounds[0].categories[0].questions[0].played, true);
});

test('starting a fresh game resets played tiles', () => {
  const room = createRoom();
  const player = room.addPlayer('Аня').player;
  room.startGame();
  room.selectQuestion(0, 0);
  room.openBuzzer();
  room.buzz(player.id);
  room.judge(true);
  room.endQuestion();
  room.startGame();
  assert.equal(room.pack.rounds[0].categories[0].questions[0].played, false);
  assert.equal(player.score, 0);
});

test('final answer can be judged only once per player', () => {
  const room = createRoom();
  const player = room.addPlayer('Аня').player;
  player.score = 100;
  room.startFinal();
  room.setFinalBet(player.id, 50);
  room.lockFinalBets();
  room.setFinalAnswer(player.id, 'ответ игрока');
  assert.equal(room.judgeFinal(player.id, true).ok, true);
  assert.equal(player.score, 150);
  assert.equal(room.judgeFinal(player.id, false).ok, false);
  assert.equal(player.score, 150);
});

test('default pack has two complete rounds and a final', () => {
  const pack = createDefaultPack();
  assert.equal(pack.rounds.length, 2);
  for (const round of pack.rounds) {
    assert.equal(round.categories.length, 5);
    for (const cat of round.categories) assert.equal(cat.questions.length, 5);
  }
  assert.ok(pack.final.question && pack.final.answer);
});

test('invalid imported packs are rejected without replacing the current pack', () => {
  const room = createRoom();
  const original = room.pack;
  assert.equal(room.loadPack({ rounds: [] }).ok, false);
  assert.equal(room.pack, original);
});
