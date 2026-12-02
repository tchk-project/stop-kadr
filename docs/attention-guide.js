'use strict';

const colourHelp = {
  white:'Можно отдохнуть или заняться своим делом. К разговору можно вернуться позже.',
  yellow:'Можно болтать с друзьями и замечать, что происходит вокруг. Например, услышать, что после шутки кто-то просит остановиться.',
  orange:'Одна деталь привлекла внимание. Можно уточнить, что произошло и чего хочет человек.',
  red:'Угроза уже рядом. Можно отойти к людям и позвать на помощь.'
};

function attentionGuide(panel, storageKey = 'stop-kadr.cooper.seen.v1', story, role) {
  const medical = Boolean(story?.article);
  const observation = medical ? 'Можно заметить, как человек себя чувствует и что меняется.' : colourHelp.yellow;
  const validKeys = new Set([...Object.keys(attentionModes), 'choice', 'ending']);
  const known = new Set();
  function mergeSaved() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(saved)) for (const key of saved) if (validKeys.has(key)) known.add(key);
    } catch { /* Private or read-only storage: remember hints for this page. */ }
  }
  mergeSaved();
  function remember(key) {
    mergeSaved();
    known.add(key);
    try { localStorage.setItem(storageKey,JSON.stringify([...known])); } catch { /* In-memory fallback. */ }
  }
  const observer = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      remember(entry.target.dataset.lesson);
      observer.unobserve(entry.target);
    }
  }, {threshold:0.5});
  function onDisplay(el,colour) {
    el.dataset.lesson = colour;
    if (observer) observer.observe(el);
    else remember(colour);
  }
  function levelTitle(colour) {
    return element('strong','level-title',attentionModes[colour].name+' уровень');
  }
  let intro;
  if (!known.has('yellow')) {
    intro = element('details','colour-intro');
    intro.open = true;
    const summary = element('summary','','Как здесь всё устроено · Жёлтый уровень');
    summary.dataset.lesson = 'yellow';
    intro.append(summary, element('p','',observation),
      element('p','','Читай переписку — скоро она встанет на «Стоп-кадр». Цвет на кнопке ответа показывает, куда переключится внимание твоего героя.'));
    if (typeof intro.addEventListener === 'function') {
      intro.addEventListener('toggle', () => { if (!intro.open) remember('yellow'); });
    }
    panel.querySelector('.scene-role').after(intro);
  }
  return {
    dismissIntro() {
      if (!intro) return;
      remember('yellow');
      intro.remove();
      intro = null;
    },
    dismissChoiceTip() {
      remember('choice');
    },
    dismissEndingTip() {
      remember('ending');
    },
    explainReaction(row) {
      row.append(element('strong','reaction-label','Чёрный · я замер'));
      mergeSaved();
      if (known.has('black')) return;
      const tip = element('p','reaction-hint');
      tip.append(levelTitle('black'),'Иногда от испуга трудно говорить или двигаться. Мы не контролируем эту реакцию, и в ней нет трусости или стыда. Друг может побыть рядом и дать тебе время.');
      row.append(tip);
      onDisplay(tip,'black');
    },
    annotateChoiceTip(container) {
      mergeSaved();
      if (known.has('choice')) return;
      const tip = element('p','onboarding-tip','Выбери, как поступит герой. Цвет на кнопке — это уровень его внимания, а не подсказка «правильного ответа».');
      container.prepend(tip);
    },
    annotateEndingTip(container) {
      mergeSaved();
      if (known.has('ending')) return;
      const tip = element('p','onboarding-tip','Можно перемотать историю к важным деталям, попробовать другой ответ или пройти ту же ситуацию глазами второго героя.');
      container.prepend(tip);
    },
    annotate(container, currentMode) {
      const colours = new Set(Array.from(container.querySelectorAll('.coded'), option => option.dataset.code));
      let explanations = colourHelp;
      if (medical) {
        const beforeCall = currentMode !== 'red' && colours.has('red');
        const callHelp = story.emergencyHelp?.[role] || (role === 'self'
          ? 'Сразу позвони в скорую по номеру 103 или 112 или попроси человека рядом позвонить.'
          : 'Останься рядом и сразу вызови скорую по номеру 103 или 112.');
        explanations = {...colourHelp,
          yellow:beforeCall ? 'В этом ответе звонок откладывается. С такими признаками помощь нужна сразу.' : observation,
          red:beforeCall ? callHelp : 'Диспетчер уже на связи. Сейчас важно сообщить, что произошло и когда, и следовать его указаниям.'
        };
      }
      const help = element('details','colour-help');
      help.append(element('summary','','Что означают цвета ответов?'));
      for (const colour of colours) {
        const entry = element('p');
        entry.dataset.code = colour;
        entry.append(levelTitle(colour),explanations[colour]);
        help.append(entry);
      }
      container.append(help);
    }
  };
}
