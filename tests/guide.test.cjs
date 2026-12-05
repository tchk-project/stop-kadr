const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {build,catalog} = require('./game-helper.cjs');
const source = readFileSync(__dirname+'/../docs/attention-guide.js','utf8');

function lesson(storage, story, perspective, guideOptions) {
  const observed = new Set();
  function node(tag, className = '', textContent = '') {
    const listeners = new Map();
    const classes = new Set(className.split(/\s+/).filter(Boolean));
    return {
      tag, className, textContent, children:[], dataset:{}, open:false,
      classList:{
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        contains: c => classes.has(c)
      },
      setAttribute() {},
      append(...parts) { this.children.push(...parts); },
      prepend(...parts) { this.children.unshift(...parts); },
      after(el) { this.following = el; },
      before(el) { this.preceding = el; },
      remove() { this.removed = true; },
      addEventListener(name, fn) { listeners.set(name, fn); },
      dispatch(name, event) { listeners.get(name)?.(event); },
      querySelector(tagName) { return this.children.find(el => el.tag === tagName); },
      querySelectorAll(selector) { return this.children.filter(el => '.'+el.className === selector); }
    };
  }
  let visible;
  class Observer {
    constructor(notify) {
      visible = el => { if (observed.has(el)) notify([{target:el,isIntersecting:true}]); };
    }
    observe(el) { observed.add(el); }
    unobserve(el) { observed.delete(el); }
  }
  const panel = {querySelector:() => null};
  const context = vm.createContext({localStorage:storage,IntersectionObserver:Observer,element:node,
    attentionModes:{white:{name:'Белый'},yellow:{name:'Жёлтый'},orange:{name:'Оранжевый'},red:{name:'Красный'},black:{name:'Чёрный'}}});
  vm.runInContext(source,context);
  const guide = context.attentionGuide(panel, undefined, story, perspective, guideOptions);
  function options(...colours) {
    const el = node('nav','choices');
    for (const colour of colours) {
      const option = node('button','coded');
      option.dataset.code = colour;
      el.append(option);
    }
    return el;
  }
  return {guide,observed,visible,options,node};
}

test('three-step event-driven tour progresses through playback, choice, and ending once',() => {
  const data = new Map();
  const storage = {getItem:k => data.get(k),setItem:(k,v) => data.set(k,v)};
  const first = lesson(storage);
  const bar = first.node('aside','mode-bar');
  const question = first.node('h2','question');
  const choices = first.options('yellow','orange');
  const reviewBtn = first.node('button','review-primary');

  let dismissedStep1 = 0;
  assert.equal(first.guide.showPlaybackStep(bar, () => { dismissedStep1++; }), true);
  assert.equal(bar.classList.contains('tour-target'), true);
  assert.equal(bar.following.dataset.step, '1');
  assert.equal(bar.following.children[0].children[0].textContent, 'Шаг 1 из 3');
  const step1Body = bar.following.children[1].children.map(part => typeof part === 'string' ? part : part.textContent).join('');
  assert.doesNotMatch(step1Body, /Пропустить|Показать сразу/i);
  assert.equal(bar.following.classList.contains('tour-clickable'), true);
  bar.following.dispatch('click');
  assert.equal(dismissedStep1, 1);
  assert.equal(bar.classList.contains('tour-target'), false);
  assert.equal(bar.following.removed, true);
  assert.equal(first.guide.getActiveCard(), null);
  // Step 1 does not repeat once dismissed.
  assert.equal(first.guide.showPlaybackStep(bar), false);

  first.guide.showChoiceStep(question, choices);
  assert.equal(choices.classList.contains('tour-target'), true);
  assert.equal(question.preceding.dataset.step, '2');
  assert.equal(question.preceding.children[0].children[0].textContent, 'Шаг 2 из 3');
  assert.equal(question.preceding.children[0].children[1].textContent, 'Скрыть подсказки');
  assert.equal(first.guide.getActiveCard(), question.preceding);

  first.guide.completeChoiceStep();
  assert.equal(choices.classList.contains('tour-target'), false);
  assert.equal(question.preceding.removed, true);

  first.guide.showEndingStep(reviewBtn);
  assert.equal(reviewBtn.classList.contains('tour-target'), true);
  assert.equal(reviewBtn.following.dataset.step, '3');
  assert.equal(reviewBtn.following.children[0].children[0].textContent, 'Шаг 3 из 3');

  first.guide.completeTour();
  assert.equal(reviewBtn.classList.contains('tour-target'), false);
  assert.equal(reviewBtn.following.removed, true);

  const repeat = lesson(storage);
  const nextQuestion = repeat.node('h2','question');
  const nextChoices = repeat.options('yellow','orange');
  repeat.guide.showChoiceStep(nextQuestion, nextChoices);
  assert.equal(nextQuestion.preceding, undefined);
});

test('reduced-motion tour numbers two steps cleanly and forceTour replays without repeating step 2',() => {
  const data = new Map();
  const storage = {getItem:k => data.get(k),setItem:(k,v) => data.set(k,v)};
  const reduced = lesson(storage);
  const q1 = reduced.node('h2','question');
  const c1 = reduced.options('yellow','orange');
  reduced.guide.showChoiceStep(q1, c1);
  assert.equal(q1.preceding.children[0].children[0].textContent, 'Шаг 1 из 2');
  reduced.guide.completeChoiceStep();
  const r1 = reduced.node('button','review-primary');
  reduced.guide.showEndingStep(r1);
  assert.equal(r1.following.children[0].children[0].textContent, 'Шаг 2 из 2');
  reduced.guide.completeTour();

  // Explicit ?tour=1 replays even after completion, and does not show step 2 twice.
  const forced = lesson(storage, null, 'witness', {forceTour:true});
  const q2 = forced.node('h2','question');
  const c2 = forced.options('yellow','orange');
  forced.guide.showChoiceStep(q2, c2);
  assert.ok(q2.preceding);
  forced.guide.completeChoiceStep();
  const q3 = forced.node('h2','question');
  forced.guide.showChoiceStep(q3, c2);
  assert.equal(q3.preceding, undefined);

  // Preview mode suppresses the tour entirely.
  const preview = lesson(new Map(), null, 'witness', {preview:true, forceTour:true});
  const qp = preview.node('h2','question');
  preview.guide.showChoiceStep(qp, c2);
  assert.equal(qp.preceding, undefined);
});

test('colour explanations stay available in one disclosure after the action buttons on repeat visits',() => {
  const {guide,options} = lesson({getItem:() => '["tour-done"]'});
  const choices = options('white','orange','orange','yellow');
  guide.annotate(choices);
  assert.deepEqual(choices.children.map(el => el.tag),['button','button','button','button','details']);
  const help = choices.children.at(-1);
  assert.equal(help.querySelector('summary').textContent,'Что означают цвета ответов?');
  assert.deepEqual(help.children.slice(1).map(el => el.children[0].textContent),['Белый уровень','Оранжевый уровень','Жёлтый уровень']);
});

test('blocked storage still permits skipping the tour and reading a spontaneous reaction',() => {
  const {guide,node,visible,observed,options} = lesson({getItem(){ throw Error(); },setItem(){ throw Error(); }});
  const q = node('h2','question');
  const c = options('yellow','orange');
  guide.showChoiceStep(q, c);
  assert.ok(q.preceding);
  guide.skipTour();
  assert.equal(q.preceding.removed, true);
  const reaction = node();
  guide.explainReaction(reaction);
  const tip = [...observed][0];
  assert.equal(tip.dataset.lesson,'black');
  visible(tip);
  const repeat = node();
  guide.explainReaction(repeat);
  assert.deepEqual(repeat.children.map(el => el.textContent),['Чёрный · я замер']);
});

test('medical colour help follows all eight roles before and after the call', () => {
  const characters = {
    speech:{witness:'Сашу', self:'Вере'},
    vision:{witness:'Веру', self:'Тимура'},
    chest:{witness:'папы', self:'Леру'},
    abdomen:{witness:'Мише', self:'Тимура'}
  };
  for (const [id, people] of Object.entries(characters)) {
    const meta = catalog.find(entry => entry.id === id);
    for (const [role, person] of Object.entries(people)) {
      const {story} = build(id, role);
      const {guide,options} = lesson({getItem:() => '["tour-done"]'}, meta, role);
      function explanation(step, colour) {
        const node = story[step];
        const container = options(...node.links.map(([next]) => story[next].mode));
        guide.annotate(container, node.mode);
        const paragraphs = container.children.at(-1).children;
        return paragraphs.find(el => el.dataset.code === colour).children[1];
      }
      for (const step of ['pressure','wait']) {
        const help = explanation(step, 'red');
        assert.ok(help.includes(person), id+'/'+role+'/'+step);
        assert.match(help, /103|112/);
        assert.match(help, /скорую/);
      }
      assert.match(explanation('pressure','yellow'), /помощь нужна сразу/);
      assert.doesNotMatch(explanation('calm','yellow'), /скору|диспетчер|звонок/i);
      for (const step of ['call','call-now']) {
        assert.match(explanation(step,'red'), /Диспетчер уже на связи/);
      }
    }
  }
});
