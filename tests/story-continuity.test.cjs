const test = require('node:test');
const assert = require('node:assert/strict');
const {build,catalog} = require('./game-helper.cjs');

test('Anya sends Timur the same private question in both perspectives', () => {
  const timur = build('rumour', 'witness').story;
  const anya = build('rumour', 'self').story;
  const incoming = timur.pressure.lines.find(line => line.speaker === 'Аня');
  const outgoing = anya.pressure.lines.find(line => line.speaker === 'Ты');
  assert.equal(incoming.channel.kind, 'private');
  assert.equal(outgoing.channel.kind, 'private');
  assert.equal(outgoing.parts.text, incoming.parts.text);
});

test('the coach is the first person to locate the discussion on Timur’s route', () => {
  const {story} = build('rumour', 'witness');
  const conversation = [
    ...story.start.lines,
    ...story.pressure.lines,
    ...story['pressure-act-1'].lines,
  ];
  const firstMention = conversation.find(line => /под расписанием/i.test(line.parts?.text));
  assert.equal(firstMention?.speaker, 'Тренер');
});

test('leaving the team poll switches to Vera’s private chat before either girl writes', () => {
  const {story} = build('rumour', 'self');
  const poll = story.alternative.lines[0].channel;
  assert.equal(poll.kind, 'group');
  let channel = poll;
  for (const line of story['follow-up'].lines) {
    channel = line.channel || channel;
    assert.equal(channel.kind, 'private');
    assert.match(channel.title, /Верой/);
  }
});

test('the approved rehearsal clip is published in a different group from the rehearsal discussion', () => {
  for (const role of ['self', 'witness']) {
    const {story} = build('dubl', role);
    const band = story.start.lines[0].channel;
    for (const ending of ['calm-end', 'calm-watch']) {
      const clip = story[ending].lines.find(line => line.media?.kind === 'video');
      assert.equal(clip.channel?.kind, 'group');
      assert.notEqual(clip.channel.title, band.title);
    }
  }
});

test('at the dance a private answer, making room, and a visible invitation reach Anya differently', () => {
  const {story} = build('dance','witness');
  const reply = story['pressure-act-0'].lines[0];
  assert.equal(reply.speaker,'Ты');
  assert.equal(reply.channel.kind,'private');
  assert.equal(story['pressure-act-1'].lines[0].channel.kind,'scene');
  assert.equal(story['pressure-act-1'].lines[0].speaker,'Ремарка');
  assert.deepEqual(Array.from(story['dance-w-rejoin-near'].lines, line => line.speaker),['Ты','Аня']);
  assert.ok(story['dance-w-rejoin-space'].lines.every(line => line.speaker === 'Ремарка'));
});

test('Anya can summon Vera with a gesture and ask her to stay after the hand is released', () => {
  const {story} = build('dance','self');
  assert.equal(story['pressure-act-0'].lines[0].speaker,'Ремарка');
  assert.equal(story['pressure-act-1'].lines[0].speaker,'Ты');
  for (const id of ['pressure-act-0','pressure-act-1']) {
    assert.ok(story[id].lines.some(line => line.parts?.quote?.includes('отпускает')));
  }
  assert.deepEqual(Array.from(story['dance-s-act1-vera'].lines, line => line.speaker),['Ты','Вера']);
  assert.equal(story['dance-s-act1-vera'].outcome[0],story['dance-s-act1-music'].outcome[0]);
});

test('the girls discuss the sticker in private, with the partner named by the choice', () => {
  for (const [role, step, partner] of [
    ['witness','sticker-w-dm-plan','Лерой'],
    ['self','sticker-s-repeat-danya','Даней'],
  ]) {
    const {story} = build('sticker',role);
    const [question, answer] = story[step].lines;
    assert.equal(question.speaker,'Ты');
    assert.equal(question.channel.kind,'private');
    assert.ok(question.channel.title.endsWith(partner));
    assert.ok(answer.parts.text);
    assert.notEqual(answer.speaker,'Ты');
  }
});

test('checking a clip shows the published video after consent, in the school chat', () => {
  const witness = build('dubl','witness').story;
  assert.match(witness['dubl-w-firm-last'].lines.at(-1).parts.text,/можно/);
  const wClip = witness['dubl-w-check-school'].lines.find(line => line.media?.kind === 'video');
  assert.equal(wClip.channel.title,'Общешкольный чат');

  const self = build('dubl','self').story;
  const sLines = self['dubl-s-followup-last'].lines;
  const sClip = sLines.find(line => line.media?.kind === 'video');
  assert.equal(sClip.channel.title,'Общешкольный чат');
  assert.match(sLines[0].parts.text,/можно/);
});

test('a request for someone else to make the call is followed by that person speaking', () => {
  for (const [id,role,step,person] of [
    ['speech','witness','delegate','Саша'], ['vision','witness','delegate','Вера'],
    ['vision','self','delegate','Тимур'], ['abdomen','self','call','Тимур'],
    ['chest','self','call','Лера'],
  ]) {
    const {story} = build(id,role);
    const lines = story[step].lines;
    assert.equal(lines[0].speaker,'Ты');
    assert.ok(lines.slice(1).some(line=>line.speaker===person));
  }
});

test('the class chat and an unanswered call can both lead to visible help from inside the classroom', () => {
  const {story,decisions} = build('stairs','witness');
  for (const [first, next, adult] of [
    ['alternative','call-after-chat','Марина Сергеевна'],
    ['stay','tell-teacher','Учитель географии'],
  ]) {
    assert.equal(story[next].parent,first);
    assert.equal(decisions[first].repair,next);
    assert.ok(decisions[first].miss);
    assert.equal(story[first].outcome,undefined);
    assert.match(story[first].question,/класс/);
    const lines = story[next].lines;
    assert.equal(lines[0].speaker,'Ты');
    assert.match(lines[0].parts.text,/лестниц/);
    assert.equal(lines[1].speaker,adult);
    assert.ok(lines.some(line => line.speaker === 'Ремарка' && /Лёша (отходит|отступил)/.test(line.parts.text)));
  }
  assert.match(story.stay.lines.at(-1).parts.text,/ответа дежурной не слышно/);
});

test('after joining the joke Sasha can apologise personally and Misha decides whether to play', () => {
  const {story,decisions} = build('voice','witness');
  assert.equal(story.alternative.lines.at(-1).speaker,'Миша');
  assert.ok(story.alternative.lines.some(l=>l.speaker==='Система' && /покинул/.test(l.parts.text)));
  assert.equal(decisions.alternative.repair,'apologise');
  const [apology, reply] = story.apologise.lines;
  assert.equal(apology.channel.kind,'private');
  assert.match(apology.channel.title,/Мишей/);
  assert.match(apology.parts.text,/Прости.*Зря я/);
  assert.equal(reply.speaker,'Миша');
  assert.match(reply.parts.text,/позже.*не хочу/i);
  assert.equal(story['voice-w-respect'].parent,'apologise');
  assert.equal(story['voice-w-respect'].outcome[0],'open');
  assert.equal(story['leave-message'].parent,'alternative');
});

test('a personal pause is visibly permitted and the card describes what the child actually knows', () => {
  for (const id of ['dubl','locker','sticker','project','geopoint','team','dance','voice','money','stairs','rumour','invite']) {
    const {story,decisions} = build(id,'self');
    const button = story.alternative.links.find(([target])=>target==='pause');
    assert.ok(button, id);
    assert.doesNotMatch(button[1],/закончить этот дубль/i,id);
    assert.doesNotMatch(story.pause.lines.at(-1).parts.text,/дубль заканчивается/i,id);
    assert.ok(!decisions.pause.miss,id);
    assert.ok(story.pause.links.length >= 2, id);
    for (const [child] of story.pause.links) {
      assert.ok(story[child].outcome, `${id}/${child}`);
      assert.match(story[child].note,/можно/i,`${id}/${child}`);
    }
  }
  const stairsPause=build('stairs','self').story['stairs-s-pause-together'];
  assert.match(stairsPause.note,/побыть с Тимуром.*освободила проход/);
});

test('the project distinguishes the class screen, a teacher conversation and a later submission', () => {
  const {story} = build('project','self');
  assert.match(story['project-s-act0-check'].note,/экране класса пока заставка.*присланный файл/i);
  assert.match(story['project-s-act1-watch'].note,/увидела учительница.*класс ещё не слышал/i);
  assert.match(story['project-s-pause-rest'].note,/файл для сдачи.*Классу.*только Мишу и Аню/i);
});

test('the band checks the chat during a rehearsal break and the rehearsal ends on the wait route', () => {
  const band = catalog.find(s=>s.id==='dubl');
  for (const role of ['self','witness']) assert.match(band.roles[role].intro,/перерыв/i);
  assert.match(build('dubl','self').story.alternative.lines[0].parts.text,/репетиция заканчивается/);
});

test('Timur knows the bus stop from Anya and neither friend treats a bus text as a witnessed departure', () => {
  const timur=build('geopoint','witness').story;
  const stop=timur.start.lines.find(l=>l.speaker==='Аня');
  assert.match(stop.parts.text,/на остановке/);
  const first=timur.pressure.links.find(([target])=>target==='pressure-act-0')[1];
  assert.match(first,/про остановку/);
  assert.doesNotMatch(first,/точк|геометк/i);
  for (const role of ['self','witness']) {
    const {story}=build('geopoint',role);
    const busScenes = Object.values(story).filter(node =>
      node.lines.some(l => l.speaker === 'Лёша' && /сел в автобус/.test(l.parts.text)));
    assert.ok(busScenes.length >= 1, role);
    for (const node of busScenes) {
      for (const [, label] of node.links || []) assert.doesNotMatch(label,/Лёша уехал[.!]/);
    }
  }
});

test('the calm screenshot endings only describe the contact each person heard from', () => {
  for (const [role,person] of [['self','Вера'],['witness','Костя']]) {
    const {story}=build('rumour',role);
    for (const id of ['calm-end','calm-watch']) {
      assert.doesNotMatch(story[id].outcome[1],/Скрин дальше не переслали/i);
      const sceneLines = [...story.calm.lines,...story[id].lines];
      assert.ok(sceneLines.some(l=>l.speaker===person && /кидать|скинул|не кину/i.test(l.parts.text)));
      assert.match(story[id].note,role==='self'?/Вера/:/Кост/);
    }
  }
});

test('Lera only witnesses Anya leave the chat and say good night privately', () => {
  const {story}=build('invite','witness');
  const end=story['invite-w-dm-luck'];
  assert.equal(end.lines[0].speaker,'Система');
  assert.match(end.lines[0].parts.text,/вышла из беседы/);
  const personal = end.lines.find(l=>l.speaker==='Ты');
  assert.equal(personal.channel.kind,'private');
  assert.match(personal.channel.title,/Аней/);
  assert.match(end.note,/вышла из беседы/i);
  assert.doesNotMatch(end.note,/вышла из игры/);
});

test('help during the restraint or threat has one level until release or reaching the classroom', () => {
  for (const [id,role,firstIds] of [
    ['dance','self',['pressure-act-0','pressure-act-1']],
    ['stairs','self',['pressure-act-0','pressure-act-1']],
    ['stairs','witness',['pressure-act-0']],
  ]) {
    const {story, decisions, cues} = build(id,role);
    for (const first of firstIds) {
      assert.equal(story[first].mode,'red', `${id}/${role}/${first}`);
      assert.ok(decisions[first].signals.some(ref =>
        /запястье|ударю/.test(cues[ref][0])), `${id}/${role}/${first}`);
      for (const [safe] of story[first].links) {
        assert.ok(['orange','yellow'].includes(story[safe].mode), `${id}/${role}/${safe}`);
      }
    }
  }
  const dance = build('dance','self');
  for (const first of ['pressure-act-0','pressure-act-1']) {
    for (const [safe] of dance.story[first].links) {
      assert.ok(dance.decisions[safe].signals.some(ref =>
        /отпускает/.test(dance.cues[ref][0])), safe);
    }
  }
  assert.ok(dance.story.alternative.lines.some(line => /отпускает твою руку/.test(line.parts.text)));
  assert.equal(dance.story['follow-up'].mode,'orange');
});

test('Misha sees the same independent poll closure after rehearsal and does not re-ask to close it', () => {
  const {story} = build('dubl','self');
  const middle = story.alternative.lines.slice(1,-1);
  assert.deepEqual(Array.from(middle,row=>row.speaker),['Вера','Костя','Система']);
  assert.match(middle[0].parts.text,/Миша.*первый дубль только для нас/);
  assert.match(middle.at(-1).parts.text,/Костя закрыл опрос/);
  assert.match(story.alternative.lines[0].parts.text,/Через полчаса репетиция заканчивается/);
  assert.ok(story['follow-up'].lines.every(line => !/закры(вай|ть|л).*опрос/.test(line.parts.text)));
});

test('Anya can review the missing context and abuse before asking for votes', () => {
  const {story,cues,decisions} = build('rumour','self');
  const poll = decisions.alternative.signals;
  assert.deepEqual(Array.from(poll,ref=>cues[ref][0]),['одну фразу без соседних сообщений','мне уже пишут гадости']);
  assert.ok(story.start.lines.some(row => row.ref === poll[0] && row.media?.kind === 'image'));
  assert.ok(story.pressure.lines.some(row => row.ref === poll[1] && row.speaker === 'Ты'));
  const coachRoutes = Object.entries(decisions)
    .filter(([,choice]) => choice.signals.some(ref => cues[ref][0] === 'Он ведёт чат'))
    .map(([step]) => step);
  assert.deepEqual(coachRoutes.sort(),['pressure-act-0','pressure-act-1']);
});

test('Misha can play from the gym or explain why he missed the warm-up', () => {
  const {story} = build('locker','self');
  assert.match(story.alternative.lines.at(-1).parts.text,/заходишь в зал.*разминка уже закончилась/);
  const pause = story.alternative.links.find(([id])=>id==='pause')[1];
  assert.match(pause,/Присоединюсь к игре.*если захочу/);
  assert.doesNotMatch(pause,/переоденусь/);
  assert.match(story.pause.lines[0].parts.text,/пас.*игру/);
  assert.equal(story['follow-up'].lines[0].speaker,'Ты');
  assert.match(story['follow-up'].lines[0].parts.text,/Даня взял рюкзак/);
});

test('the chest emergency uses natural everyday symptom descriptions in both roles', () => {
  for (const role of ['witness', 'self']) {
    const {story} = build('chest', role);
    const pressureText = story.pressure.lines.map(line => line.parts.text).join(' ');
    assert.match(pressureText, /масла кипящего налили/i, role);
    assert.match(pressureText, /два шага пройти не могу/i, role);
    assert.match(pressureText, /в руку и ключицу стреляет/i, role);
    const callText = story.call.lines.map(line => line.parts.text).join(' ');
    assert.match(callText, /45 лет/i, role);
    const reportText = story['call-report'].lines.map(line => line.parts.text).join(' ');
    assert.match(reportText, /жжёт|зажгло/i, role);
    assert.match(reportText, /ключиц/i, role);
    assert.match(reportText, /сознани/i, role);
  }
});

test('medical waiting arcs introduce helpers before naming them and keep abdomen wording clean', () => {
  const speechSelf = build('speech', 'self').story['call-time'];
  assert.ok(speechSelf.lines.some(line => /Саша/.test(line.parts.text)));
  const visionSelf = build('vision', 'self').story['call-time'];
  assert.ok(visionSelf.lines.some(line => /Вера/.test(line.parts.text)));
  const abdomenWitness = build('abdomen', 'witness').story;
  for (const step of ['call', 'call-now']) {
    for (const [, label] of abdomenWitness[step].links) {
      assert.doesNotMatch(label, /\bНазву\b/);
    }
  }
});

test('seizures story matches medical review: immediate 103 confirmation, head protection, and clean self pill flow', () => {
  const witness = build('seizures', 'witness').story;
  assert.ok(witness.delegate.lines.some(l => l.speaker === 'Марина Сергеевна' && /Да, звоню 103/.test(l.parts.text)));
  for (const step of ['key', 'hold']) {
    const joined = witness[step].lines.map(l => l.parts.text).join(' ');
    assert.match(joined, /куртк/i, step);
    assert.match(joined, /103/, step);
  }
  const self = build('seizures', 'self').story;
  for (const step of ['stay-hide', 'leave-hide']) {
    assert.doesNotMatch(self[step].lines[0].parts.text, /чужие таблетки пить/i, step);
  }
  for (const step of ['stay-tell-pill', 'stay-hide-pill', 'leave-tell-pill', 'leave-hide-pill']) {
    const lastLine = self[step].lines.at(-1).parts.text;
    assert.match(lastLine, /тошнот/, step);
    assert.match(lastLine, /вспышки перед глазами/, step);
  }
});
