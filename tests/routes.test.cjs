const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync,existsSync} = require('node:fs');
const {join} = require('node:path');
const {build,catalog,ctx:context,modes,docs} = require('./game-helper.cjs');
const ids = catalog.filter(entry => !entry.article).map(entry => entry.id);
const medicalIds = catalog.filter(entry => entry.article).map(entry => entry.id);
const stops = context.attentionStops;
function assertVisibleCue(story,cues,path,stop,ref) {
  const [phase,source] = ref.split('/');
  assert.ok(path.slice(0,path.indexOf(stop.id)).includes(phase),ref);
  const quote = cues[ref]?.[0];
  assert.ok(quote,ref);
  const scene = story[phase];
  if (source === '@choice') {
    const answer = story[scene.parent].links.find(([target]) => target === phase);
    assert.equal(answer?.[2]?.quote,quote,ref);
  } else {
    assert.equal(scene.lines.find(line => line.ref === ref)?.parts.quote,quote,ref);
  }
}
for (const id of ids) for (const role of ['witness','self']) {
  test(id+' / '+role+' — both takes, all endings, 3+ decision steps, visible signals and retry points',() => {
    const {story,cues,decisions} = build(id,role);
    const seen = new Set();
    const endings = new Set();
    function walk(key, path) {
      assert.ok(!seen.has(key),'cycle or ambiguous parent: '+key);
      seen.add(key);
      const data = story[key];
      assert.ok(modes[data.mode] && data.lines.length,key);
      for (const {media} of data.lines) {
        if (typeof media === 'object') for (const path of [media.src,media.file,media.poster].filter(Boolean)) {
          assert.ok(existsSync(join(docs,path)),path);
        }
      }
      if (data.outcome) {
        endings.add(path[1]);
        assert.ok(data.note && data.outcome[1]);
        if (path[1] === 'pressure') {
          const decisionSteps = path.slice(1, -1).filter(step => story[step].links.length >= 2);
          assert.ok(decisionSteps.length >= 3, `${id}/${role}/${key} has only ${decisionSteps.length} real decision steps`);
          const review = stops(path,story,decisions);
          assert.ok(review.length);
          for (const stop of review) {
            assert.ok(story[stop.parent].links.length >= 2, stop.id);
            for (const signal of stop.signals) assertVisibleCue(story,cues,path,stop,signal);
          }
        }
      } else {
        assert.ok(data.links.length && (key==='start' || data.question));
        for (const [target,label] of data.links) {
          assert.ok(label);
          assert.equal(story[target].parent,key);
          walk(target,[...path,target]);
        }
      }
    }
    walk('start',['start']);
    assert.deepEqual([...endings].sort(),['calm','pressure']);
    assert.equal(seen.size,Object.keys(story).length);
    if (role === 'witness' && id !== 'money') {
      assert.deepEqual(Array.from(stops(['start','pressure','ignore','stay'],story,decisions),s=>s.id),['ignore','stay']);
    }
  });
}

test('four paired pressure scenes, with an involuntary event only in first person',() => {
  const affected=[];
  for (const id of ids) {
    const own=build(id,'self'), witness=build(id,'witness');
    assert.ok(Object.values(witness.story).every(n=>!n.reaction && n.mode!=='black'));
    const nodes=Object.entries(own.story).filter(([,n])=>n.reaction);
    assert.ok(Object.values(own.story).every(n=>n.mode!=='black'));
    if (!nodes.length) continue;
    affected.push(id);
    assert.equal(nodes.length,1);
    const [key,n]=nodes[0];
    assert.equal(n.parent,'pressure');
    assert.equal(context.attentionAtLine(n,n.reaction.index-1),n.mode);
    assert.equal(context.attentionAtLine(n,n.reaction.index),'black');
    assert.equal(context.attentionAtLine(n,n.reaction.until-1),'black');
    assert.equal(context.attentionAtLine(n,n.lines.length-1),n.mode);
    assert.equal(n.links.length,2);
    for (const [next] of n.links) {
      const path=['start','pressure',key,next];
      assert.ok(stops(path,own.story,own.decisions).every(s=>!s.miss && s.answer!==n.reaction.summary));
    }
  }
  assert.deepEqual(affected.sort(),['money','stairs','team','voice']);
});

for (const id of medicalIds) for (const role of ['witness','self']) {
  test(id+' / '+role+' — urgent call, second decision, media, review and recovery after waiting',() => {
    const {story,cues,decisions}=build(id,role);
    const visited=new Set();
    const seenCues=new Set();
    function visit(key,path) {
      assert.ok(!visited.has(key));
      visited.add(key);
      const node=story[key];
      assert.ok(modes[node.mode] && node.lines.length, key);
      for (const {media} of node.lines) {
        if (typeof media === 'object') for (const file of [media.src,media.file,media.poster].filter(Boolean)) {
          assert.ok(existsSync(join(docs,file)),file);
        }
      }
      for(const [next,label] of node.links || []) {
        assert.equal(story[next].parent,key);
        assert.ok(label);
        visit(next,[...path,next]);
      }
      if (!node.outcome || path.includes('calm')) return;
      const decisionSteps = path.slice(1, -1).filter(step => story[step].links.length >= 2);
      assert.ok(decisionSteps.length >= 3, `${id}/${role}/${key} has only ${decisionSteps.length} real decision steps`);
      assert.ok(path.some(k=>['call','delegate','call-now'].includes(k)) || (id==='seizures' && ((role==='witness' && path.some(k=>['delegate','key','hold'].includes(k))) || (role==='self' && path.some(k=>['stay','leave'].includes(k))))));
      assert.match(node.note,/103 или 112/);
      for(const stop of stops(path,story,decisions)) {
        assert.ok(story[stop.parent].links.length >= 2, stop.id);
        for (const cue of stop.signals) {
          assertVisibleCue(story,cues,path,stop,cue);
          seenCues.add(cue);
        }
      }
    }
    visit('start',['start']);
    assert.equal(visited.size,Object.keys(story).length);
    for (const step of ['call','delegate','call-now'].filter(k => story[k])) {
      assert.ok(story[step].links.length >= 2, id+'/'+role+'/'+step+' should have a real choice');
    }
    if (id === 'seizures') {
      if (role === 'witness') {
        for (const step of ['delegate', 'key', 'hold']) {
          assert.equal(story[step].mode, 'red', step);
          assert.ok(story[step].links.length >= 2, step);
        }
        assert.ok(decisions.key.miss && decisions.hold.miss);
      } else {
        assert.ok(decisions.leave.miss && decisions.leave.repair === 'leave-tell');
        assert.equal(story['leave-tell'].mode, 'red');
      }
    } else {
      assert.ok(decisions.wait.miss && decisions.wait.repair==='call-now');
      assert.equal(story['call-now'].mode,'red');
    }
    assert.ok(seenCues.size >= 2, id+'/'+role+' cues reached in review');
  });
}
