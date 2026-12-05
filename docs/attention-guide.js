'use strict';

const colourHelp = {
  white:'Можно отдохнуть или заняться своим делом. К разговору можно вернуться позже.',
  yellow:'Можно болтать с друзьями и замечать, что происходит вокруг. Например, услышать, что после шутки кто-то просит остановиться.',
  orange:'Одна деталь привлекла внимание. Можно уточнить, что произошло и чего хочет человек.',
  red:'Угроза уже рядом. Можно отойти к людям и позвать на помощь.'
};

function attentionGuide(panel, storageKey = 'stop-kadr.cooper.seen.v1', story, role, options = {}) {
  const medical = Boolean(story?.article);
  const preview = Boolean(options.preview);
  const observation = medical ? 'Можно заметить, как человек себя чувствует и что меняется.' : colourHelp.yellow;
  const validKeys = new Set([...Object.keys(attentionModes), 'tour-1', 'tour-2', 'tour-done']);
  const known = new Set();
  let forceTour = Boolean(options.forceTour) && !preview;
  let sessionSkipped = false;
  let step1Done = false;
  let step2Done = false;
  let sawStep1 = false;
  let activeCard = null;
  let activeTargets = [];
  let backdrop = null;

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
    try { localStorage.setItem(storageKey, JSON.stringify([...known])); } catch { /* In-memory fallback. */ }
  }

  function tourActive() {
    if (preview || sessionSkipped) return false;
    mergeSaved();
    return forceTour || !known.has('tour-done');
  }

  const observer = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      remember(entry.target.dataset.lesson);
      observer.unobserve(entry.target);
    }
  }, {threshold:0.5});

  function onDisplay(el, colour) {
    el.dataset.lesson = colour;
    if (observer) observer.observe(el);
    else remember(colour);
  }

  function levelTitle(colour) {
    return element('strong', 'level-title', attentionModes[colour].name + ' уровень');
  }

  function showBackdrop() {
    if (backdrop || typeof document === 'undefined' || !document.body) return;
    backdrop = element('div', 'tour-backdrop');
    backdrop.setAttribute?.('aria-hidden', 'true');
    document.body.append(backdrop);
  }

  function clearTour() {
    if (activeCard) {
      activeCard.remove();
      activeCard = null;
    }
    for (const target of activeTargets) target.classList?.remove('tour-target');
    activeTargets = [];
    if (backdrop) {
      backdrop.remove();
      backdrop = null;
    }
  }

  function skipTour() {
    sessionSkipped = true;
    forceTour = false;
    step1Done = true;
    step2Done = true;
    remember('tour-1');
    remember('tour-2');
    remember('tour-done');
    clearTour();
  }

  function makeTourCard(step, badgeText, titleText, bodyText, actionLabel, onAction, placement, options = {}) {
    const card = element('aside', 'tour-card ' + placement + (options.clickable ? ' tour-clickable' : ''));
    card.dataset.step = String(step);
    card.setAttribute?.('aria-label', badgeText + ' · ' + titleText);
    const head = element('div', 'tour-head');
    head.append(element('span', 'tour-badge', badgeText));
    if (options.clickable) {
      if (actionLabel) head.append(element('span', 'tour-tap-hint', actionLabel));
      card.tabIndex = 0;
      card.setAttribute?.('role', 'button');
      if (typeof card.addEventListener === 'function') {
        card.addEventListener('click', onAction);
        card.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault?.();
            onAction();
          }
        });
      }
    } else if (actionLabel) {
      const close = element('button', 'tour-skip', actionLabel);
      close.type = 'button';
      if (typeof close.addEventListener === 'function') close.addEventListener('click', onAction);
      head.append(close);
    }
    const text = element('p', 'tour-text');
    text.append(element('strong', '', titleText + ' '), bodyText);
    card.append(head, text);
    return card;
  }

  return {
    clearTour,
    skipTour,
    getActiveCard() {
      return activeCard;
    },
    showPlaybackStep(bar, onDismiss) {
      clearTour();
      if (!bar || !tourActive()) return false;
      if (step1Done || step2Done || (!forceTour && (known.has('tour-1') || known.has('tour-2')))) return false;
      sawStep1 = true;
      let dismissed = false;
      function dismissStep1() {
        if (dismissed) return;
        dismissed = true;
        step1Done = true;
        remember('tour-1');
        clearTour();
        onDismiss?.();
      }
      const card = makeTourCard(
        1,
        'Шаг 1 из 3',
        'Цвет внимания и настроения.',
        'Сверху показано, насколько герой спокоен или настороже — цвет меняется по ходу переписки. Нажми в любое место этой подсказки, чтобы начать.',
        'Нажми, чтобы начать',
        dismissStep1,
        'tour-below',
        {clickable: true}
      );
      showBackdrop();
      bar.classList?.add('tour-target');
      bar.after(card);
      activeCard = card;
      activeTargets = [bar];
      return true;
    },
    showChoiceStep(question, choices) {
      clearTour();
      if (!question || !choices || !tourActive()) return false;
      if (step2Done || (!forceTour && known.has('tour-2'))) return false;
      const badge = sawStep1 ? 'Шаг 2 из 3' : 'Шаг 1 из 2';
      const card = makeTourCard(
        2,
        badge,
        'Стоп-кадр — твой ход.',
        'Выбери любой ответ ниже. Цвет на кнопке показывает фокус внимания, а не «правильный ответ».',
        'Скрыть подсказки',
        skipTour,
        'tour-above'
      );
      showBackdrop();
      question.classList?.add('tour-target');
      choices.classList?.add('tour-target');
      question.before(card);
      activeCard = card;
      activeTargets = [question, choices];
      return true;
    },
    completeChoiceStep() {
      step2Done = true;
      remember('tour-2');
      clearTour();
    },
    showEndingStep(reviewBtn) {
      clearTour();
      if (!reviewBtn || !tourActive()) return false;
      const badge = sawStep1 ? 'Шаг 3 из 3' : 'Шаг 2 из 2';
      const card = makeTourCard(
        3,
        badge,
        'Главное — разбор.',
        'Нажми на кнопку выше, чтобы увидеть ключевую деталь и перемотать к другому ходу. А ниже можно пройти историю за второго героя.',
        'Понятно',
        skipTour,
        'tour-below'
      );
      showBackdrop();
      reviewBtn.classList?.add('tour-target');
      reviewBtn.after(card);
      activeCard = card;
      activeTargets = [reviewBtn];
      return true;
    },
    completeTour() {
      sessionSkipped = true;
      forceTour = false;
      step1Done = true;
      step2Done = true;
      remember('tour-1');
      remember('tour-2');
      remember('tour-done');
      clearTour();
    },
    explainReaction(row) {
      row.append(element('strong', 'reaction-label', 'Чёрный · я замер'));
      mergeSaved();
      if (known.has('black')) return;
      const tip = element('p', 'reaction-hint');
      tip.append(levelTitle('black'), 'Иногда от испуга трудно говорить или двигаться. Мы не контролируем эту реакцию, и в ней нет трусости или стыда. Друг может побыть рядом и дать тебе время.');
      row.append(tip);
      onDisplay(tip, 'black');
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
      const help = element('details', 'colour-help');
      help.append(element('summary', '', 'Что означают цвета ответов?'));
      for (const colour of colours) {
        const entry = element('p');
        entry.dataset.code = colour;
        entry.append(levelTitle(colour), explanations[colour]);
        help.append(entry);
      }
      container.append(help);
    }
  };
}
