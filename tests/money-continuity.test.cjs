const {test} = require('node:test');
const assert = require('node:assert/strict');
const {build} = require('./game-helper.cjs');

const witness = build('money','witness');
const self = build('money','self');

function withAudience(story, path) {
  let channel;
  return path.flatMap(id => Array.from(story[id].lines, line => {
    channel = line.channel || channel;
    return {speaker:line.speaker, text:line.parts.text, channel};
  }));
}

test('both friends read the same threat and private request, then Sasha can wait for adults in class', () => {
  for (const {story} of [witness,self]) {
    const [threat,request] = story.pressure.lines;
    assert.equal(threat.channel.kind,'group');
    assert.equal(request.channel.kind,'private');
    assert.match(threat.parts.text,/после уроков/i);
    assert.doesNotMatch(threat.parts.text,/раздевалк|у выхода/i);
    assert.match(request.parts.text,/вчера.*у раздевалки/);
  }
  assert.deepEqual(
    Array.from(witness.story.pressure.lines,row => row.parts.text),
    Array.from(self.story.pressure.lines,row => row.parts.text)
  );
  const choice = self.story.pressure.links.find(([id]) => id === 'meet-at-door');
  assert.match(choice[1],/в классе с учительницей.*Мишу.*с тренером/iu);
  const [request,confirmation,arrive,threat] = self.story['meet-at-door'].lines;
  assert.equal(request.channel.kind,'private');
  assert.match(request.parts.text,/останусь в классе с Мариной Сергеевной/);
  assert.match(confirmation.parts.text,/вместе к вам в класс/);
  assert.equal(arrive.speaker,'Ремарка');
  assert.match(arrive.parts.text,/Марина Сергеевна.*в классе.*приходят Миша и тренер/);
  assert.equal(threat.speaker,'Даня');
  for (const id of ['follow-up-both','follow-up-quiet']) {
    assert.doesNotMatch(self.story[id].note,/назвал место|у раздевалки/,id);
  }
});

test('every pressure branch has 3–4 real decisions and safety plans stay out of group chat', () => {
  for (const [role,{story}] of [['witness',witness],['self',self]]) {
    let pressureEndings = 0;
    function walk(id, path) {
      const node = story[id];
      if (node.outcome) {
        if (path[1] === 'pressure') {
          pressureEndings++;
          const choices = path.length - 2;
          assert.ok(choices >= 3 && choices <= 4, `${role}/${id} has ${choices} choices (${path.join(' -> ')})`);
          const ownGroupLines = withAudience(story, path).filter(
            r => r.channel.kind === 'group' && ['Ты','Саша','Миша'].includes(r.speaker)
          );
          for (const row of ownGroupLines) {
            assert.doesNotMatch(row.text,/крыльц|кабинет|учительск|жду у|вижу вас|у двер/iu, `${role}/${id}: ${row.text}`);
          }
        }
        return;
      }
      if (path[1] === 'pressure') {
        assert.ok(node.links.length >= 2, `${role}/${id} should have >=2 real choices`);
      }
      for (const [next] of node.links) walk(next, [...path, next]);
    }
    walk('start',['start']);
    assert.ok(pressureEndings >= 12, `${role} should have rich multi-step endings, got ${pressureEndings}`);
  }
  assert.ok(!witness.story.pay.outcome, 'paying for Sasha escalates instead of ending in 1 click');
  assert.match(witness.story.pay.lines.find(l => l.speaker === 'Даня').parts.text, /двести/i);
  assert.match(witness.story['pay-transfer'].lines.find(l => l.speaker === 'Даня').parts.text, /триста/i);
});

test('the person at the door can choose either gesture, recover without shame, and read the calm chat in silence', () => {
  const atDoor = self.story['meet-at-door'];
  assert.ok(atDoor.reaction);
  for (const [id,label] of atDoor.links) {
    assert.match(label,/Кивну|Покажу/);
    assert.equal(self.story[id].lines[0].speaker,'Ремарка',id);
    assert.equal(self.story[id].links.length,2,id);
    for (const [endId] of self.story[id].links) {
      assert.ok(self.story[endId].outcome, `${id} -> ${endId}`);
    }
  }
  assert.match(self.story['self-black-open'].note,/замирание.*нет трусости/i);
  assert.match(self.story['self-black-hide'].note,/непроизвол|нервная система/i);
  assert.equal(witness.story['meet-at-door'].reaction,undefined);
  for (const ending of ['calm-end','calm-watch']) {
    assert.ok(self.story[ending].lines.every(row => !['Ты','Саша'].includes(row.speaker)));
  }
  assert.equal(self.story.ask.lines[0].speaker,'Ты');
});
