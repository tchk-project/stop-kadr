'use strict';

async function playAttentionPilot(ui) {
  const {pages, pathFor, messages, makeRow, button, scene, heading, thread, typing, flash,
    freeze, question, outcome, choices, controls, status, motionAllowed} = ui;
  const {story,cues,decisions} = ui.route;
  thread.className = 'chat-transcript';
  const preview = document.body.hasAttribute('data-preview');
  const guide = attentionGuide(
    document.querySelector('.panel'),
    preview ? 'stop-kadr.editor.preview.cooper' : undefined,
    activeStory,
    role,
    {preview, forceTour: params.get('tour') === '1'}
  );
  const speed = 3;
  const topBar = document.querySelector('.panel > .top');
  const bar = document.querySelector('.mode-bar');
  const levelBadge = [bar.querySelector('.signal'), bar.querySelector('.level-name')];
  const dropFrames = [
    {transform:'translateY(-10px) scale(1.55)'},
    {transform:'translateY(1px) scale(.98)', offset:.78},
    {transform:'none'}
  ];
  const direction = element('span', 'tape-direction');
  direction.setAttribute('role', 'status');
  let skipUsedByKeyboard = false;
  const skip = button('dismiss', 'Пропустить анимацию', () => {
    if (busy) {
      skipped = true;
      run?.abort();
    } else if (skipReadsNew) readFirstNew();
    else smoothScrollToPrompt();
  }, 'play');
  skip.classList.add('tape-skip');
  skip.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') skipUsedByKeyboard = true;
  });
  skip.addEventListener('pointerdown', () => { skipUsedByKeyboard = false; });
  const storyExit = catalogLink('Пропустить историю');
  storyExit.classList.add('story-exit');
  storyExit.title = 'Перейти к выбору истории';
  if (topBar) topBar.append(storyExit);
  else bar.append(storyExit);
  const playback = element('nav','tape-controls');
  playback.setAttribute('aria-label','Управление показом');
  playback.tabIndex = -1;
  playback.append(direction, skip);
  thread.after(playback);
  const jump = button('forward','К ответам',() => smoothScrollToPrompt(),'down');
  jump.classList.add('prompt-jump');
  jump.hidden = true;
  bar.after(jump);
  function readFirstNew() {
    if (!firstNew) return;
    firstNew.append(jump);
    focusForReading(firstNew);
    updateJump();
  }
  const readNew = button('rewind','Прочитать новые сообщения',readFirstNew);
  readNew.classList.add('read-new');
  readNew.hidden = true;
  freeze.before(readNew);
  const review = element('section', 'decision-review');
  review.setAttribute('aria-label', 'Разбор решений');
  choices.before(review);
  const frames = [{opacity:0, transform:'translateY(6px)'}, {opacity:1, transform:'translateY(0)'}];
  let run;
  let view;
  let promptTarget;
  let firstNew;
  let skipReadsNew = false;
  let busy = false;
  let skipped = false;
  let reviewSpotlight = null;
  skip.addEventListener('blur', () => { if (!busy) skip.hidden = true; });
  heading.textContent = pages.get('start').title;

  function scrollBehavior(forceInstant = false) {
    return !forceInstant && motionAllowed() ? 'smooth' : 'instant';
  }

  function stickyInset() {
    return getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
  }

  function focusForReading(target, {instant = false} = {}) {
    if (!target) return;
    ui.setFollow(false);
    target.focus({preventScroll:true});
    updateModeInset();
    target.scrollIntoView({block:'start', behavior:scrollBehavior(instant)});
  }

  function jumpSentinel() {
    if (!promptTarget) return null;
    if (promptTarget === question) {
      const options = choices.querySelectorAll('button.coded');
      if (options.length) return options[options.length - 1];
      const anyButtons = choices.querySelectorAll('button');
      if (anyButtons.length) return anyButtons[anyButtons.length - 1];
    }
    if (promptTarget === outcome) {
      return choices.querySelector('.review-primary') || choices.querySelector('button') || outcome;
    }
    if (promptTarget && review.contains(promptTarget)) return review;
    return promptTarget;
  }

  function revealRange(topEl, bottomEl, {instant = false} = {}) {
    if (!topEl) return;
    updateModeInset();
    const inset = stickyInset();
    const topRect = topEl.getBoundingClientRect();
    const bottomRect = (bottomEl || topEl).getBoundingClientRect();
    const topDocY = window.scrollY + topRect.top;
    const bottomDocY = window.scrollY + bottomRect.bottom;
    const avail = window.innerHeight - inset - 24;
    let targetY;
    if (bottomDocY - topDocY <= avail) {
      const minForBottom = bottomDocY - window.innerHeight + 16;
      const maxForTop = topDocY - inset - 12;
      if (window.scrollY < minForBottom) targetY = minForBottom;
      else if (window.scrollY > maxForTop) targetY = maxForTop;
      else return;
    } else if (topRect.top >= inset && topRect.top <= window.innerHeight * 0.55) {
      targetY = bottomDocY - window.innerHeight + 16;
    } else {
      targetY = topDocY - inset - 12;
    }
    targetY = Math.max(0, Math.round(targetY));
    window.scrollTo({top: targetY, behavior: scrollBehavior(instant)});
  }

  function smoothScrollToPrompt() {
    if (!promptTarget) return;
    ui.setFollow(false);
    if (reviewSpotlight) reviewSpotlight.armed = true;
    promptTarget.focus({preventScroll:true});
    const activeCard = guide.getActiveCard?.();
    const topEl = activeCard?.dataset.step === '2' ? activeCard
      : review.contains(promptTarget) ? review : promptTarget;
    const bottomEl = jumpSentinel();
    revealRange(topEl, bottomEl);
  }

  function clearReviewSpotlight() {
    if (!reviewSpotlight) return;
    clearTimeout(reviewSpotlight.armTimer);
    reviewSpotlight.backdrop.remove();
    for (const row of reviewSpotlight.rows) row.classList.remove('review-spotlight');
    reviewSpotlight = null;
  }

  function updateReviewSpotlight() {
    if (!reviewSpotlight) return;
    if (!reviewSpotlight.armed) {
      if (Math.abs(window.scrollY - reviewSpotlight.clueScrollY) <= 18) {
        reviewSpotlight.armed = true;
      } else {
        return;
      }
    }
    const rect = review.getBoundingClientRect();
    const remaining = rect.bottom - (window.innerHeight - 4);
    if (remaining <= 0) {
      clearReviewSpotlight();
      updateJump();
      return;
    }
    const progress = Math.max(0, Math.min(1, 1 - remaining / Math.max(1, reviewSpotlight.span)));
    reviewSpotlight.backdrop.style.opacity = String((1 - progress).toFixed(3));
  }

  function startReviewSpotlight(rows) {
    clearReviewSpotlight();
    if (!rows.length || !motionAllowed()) return;
    updateModeInset();
    const inset = stickyInset();
    const first = rows[0];
    const firstRect = first.getBoundingClientRect();
    let clueScrollY = window.scrollY;
    let needsClueScroll = false;
    if (firstRect.top < inset + 6) {
      clueScrollY = Math.max(0, Math.round(window.scrollY + firstRect.top - inset - 18));
      needsClueScroll = true;
    } else if (firstRect.bottom > window.innerHeight - 80) {
      clueScrollY = Math.max(0, Math.round(window.scrollY + firstRect.bottom - (window.innerHeight - 96)));
      needsClueScroll = true;
    }
    const reviewDocBottom = window.scrollY + review.getBoundingClientRect().bottom;
    const completeScrollY = reviewDocBottom - (window.innerHeight - 4);
    if (completeScrollY <= clueScrollY + 8) return;
    const backdrop = element('div', 'review-backdrop');
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.style.opacity = '1';
    document.body.append(backdrop);
    for (const row of rows) row.classList.add('review-spotlight');
    reviewSpotlight = {
      backdrop,
      rows,
      clueScrollY,
      span: Math.max(1, completeScrollY - clueScrollY),
      armed: !needsClueScroll,
      armTimer: null
    };
    if (needsClueScroll) {
      window.scrollTo({top: clueScrollY, behavior: scrollBehavior()});
      reviewSpotlight.armTimer = setTimeout(() => {
        if (reviewSpotlight) {
          reviewSpotlight.armed = true;
          updateReviewSpotlight();
        }
      }, 750);
    }
  }

  function armReviewSpotlightOnInput() {
    if (reviewSpotlight && !reviewSpotlight.armed) {
      reviewSpotlight.armed = true;
      updateReviewSpotlight();
    }
  }
  window.addEventListener('wheel', armReviewSpotlightOnInput, {passive:true});
  window.addEventListener('touchmove', armReviewSpotlightOnInput, {passive:true});
  document.addEventListener('pointerdown', armReviewSpotlightOnInput, {passive:true});

  function updateJump() {
    const sentinel = jumpSentinel();
    if (!sentinel) {
      jump.hidden = true;
      return;
    }
    const rect = sentinel.getBoundingClientRect();
    const bottomVisible = rect.bottom <= window.innerHeight - 4 && rect.bottom > 0;
    const scrolledPast = rect.bottom <= 0;
    if (sentinel === review) {
      jump.hidden = bottomVisible || scrolledPast;
      return;
    }
    const fullyVisible = rect.top >= 0 && bottomVisible;
    const fillsScreen = rect.height > window.innerHeight - 60 && rect.top <= stickyInset() + 24;
    jump.hidden = fullyVisible || scrolledPast || fillsScreen;
  }
  function onViewportChange() {
    updateReviewSpotlight();
    updateJump();
  }
  window.addEventListener('scroll', onViewportChange, {passive:true});
  window.addEventListener('resize', onViewportChange);
  function updateModeInset() {
    const tooTall = bar.offsetHeight > window.innerHeight * 0.22;
    bar.classList.toggle('unpinned', tooTall);
    const inset = getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0;
    document.documentElement.style.setProperty('--mode-inset',inset+'px');
  }
  const layoutObserver = new ResizeObserver(() => {
    updateModeInset();
    updateJump();
  });
  layoutObserver.observe(bar);
  layoutObserver.observe(scene);

  function readView() {
    const hash = location.hash.slice(1);
    const [source,step,stopId] = hash.split('/');
    if (!preview && source === 'reader' && pages.has(step) && step !== 'start') {
      const path = routePath(story,step);
      const stops = stopId && pages.get(step).outcome ? attentionStops(path,story,decisions) : [];
      const index = stops.findIndex(stop => stop.id === stopId);
      history.replaceState({path,reviewIndex:index >= 0 ? index : undefined,readerMoment:true},'','#'+step);
      return {id:step,path,index:history.state.reviewIndex};
    }
    if (pages.has(hash) && hash !== 'start') return {id:hash, path:routePath(story,hash,history.state?.path), index:history.state?.reviewIndex};
    const id = pickAttentionTake();
    const path = routePath(story,id);
    history.replaceState({path}, '', '#'+id);
    return {id,path};
  }

  function navigate(id, index, mode = 'travel') {
    if (busy) return;
    const method = index != null && view.index != null ? 'replaceState' : 'pushState';
    const path = travelPath(story,view.path,id);
    history[method]({path,reviewIndex:index}, '', '#'+id);
    render({id, index, path}, mode);
  }

  function wait(ms, signal) {
    if (signal.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done, {once:true});
    });
  }

  function scrollTo(el) {
    if (el && ui.shouldFollow()) el.scrollIntoView({block:'nearest', behavior:scrollBehavior()});
  }

  function changeColour(code, animated) {
    if (document.documentElement.dataset.code === code) return;
    const leavingReaction = document.documentElement.dataset.code === 'black';
    setAttentionMode(code);
    if (animated) {
      for (const part of levelBadge) {
        part.getAnimations().forEach(animation => animation.cancel());
        part.animate(dropFrames, {duration:420, easing:'cubic-bezier(.22,.65,.3,1)'});
      }
    }
    if (animated && code !== 'black' && !leavingReaction) {
      flash.getAnimations().forEach(a => a.cancel());
      flash.animate([{opacity:.85}, {opacity:0}], {duration:280, easing:'ease-out'});
    }
  }

  function drawSignal(row, key) {
    if (row.classList.contains('noticed')) return;
    const [, explanation] = cues[key];
    const words = row.querySelector('.cue-words');
    if (words) {
      const mark = element('mark','',words.textContent);
      words.replaceChildren(mark);
      const transcript = words.closest('details');
      if (transcript && !transcript.open) {
        transcript.open = true;
        transcript.dataset.openedByReview = '';
      }
    }
    row.classList.add('noticed');
    row.append(element('p', 'signal-caption', explanation));
  }

  function clearSignals() {
    for (const row of thread.querySelectorAll('.noticed')) {
      const mark = row.querySelector('mark');
      if (mark) mark.replaceWith(mark.textContent);
      const transcript = row.querySelector('[data-opened-by-review]');
      if (transcript) {
        transcript.open = false;
        delete transcript.dataset.openedByReview;
      }
      row.querySelector('.signal-caption')?.remove();
      row.classList.remove('noticed');
    }
  }

  // Store each row's timing for natural, brisk chat playback.
  function timing(item) {
    const who = item.content.querySelector('strong')?.textContent.split(' · ')[0];
    if (!who) return {pause:140};
    const incoming = !['Ты','Ремарка','Система'].includes(who) && !item.content.classList.contains('live-voice') && !item.content.classList.contains('video');
    const line = Number(item.key.slice(item.key.lastIndexOf('-')+1));
    const long = incoming && (line+pathFor({id:item.step}).length)%3 === 0;
    return {pause:long ? 1050 : 300+Math.min(260, Math.round(item.content.textContent.length*2.4))};
  }

  function activityFor(content, channel) {
    const who = content.querySelector('strong')?.textContent.split(' · ')[0];
    const name = who === 'Ты' ? playerName : who;
    if (!name) return {label:'Твой выбор', kind:'dots'};
    if (name === 'Ремарка') return {label:'Сцена продолжается', kind:'dots'};
    if (name === 'Система') return {label:'Обновление чата', kind:'dots'};
    const types = [
      ['live-voice','говорит','voice'], ['voice','записывает голосовое','voice'],
      ['sticker','выбирает стикер','dots'], ['video','отправляет видео','upload'],
      ['document','прикрепляет файл','upload'], ['image','отправляет изображение','upload']
    ];
    const media = types.find(([type]) => content.classList.contains(type));
    if (media) return {label:name+' '+media[1], kind:media[2]};
    if (channel.kind === 'private' || channel.kind === 'group') return {label:name+' печатает сообщение', kind:'dots'};
    return {label:name+' говорит', kind:'voice'};
  }

  const stage = {title:'', kind:'scene'};
  function blockChannel(block) {
    return block ? {title:block.dataset.channel, kind:block.dataset.channelKind} : stage;
  }

  function blockFor(channel) {
    const {title,kind} = channel;
    const last = thread.lastElementChild;
    if (last && last.dataset.channel === title && last.dataset.channelKind === kind) return last;
    const block = element(title ? 'section' : 'div', 'thread');
    block.dataset.channel = title;
    block.dataset.channelKind = kind;
    if (title) {
      block.classList.add(kind === 'private' ? 'private-chat' : 'group-chat');
      block.append(element('h2','chat-heading',title));
    }
    thread.append(block);
    return block;
  }

  function showActivity(activity, channel) {
    const previous = typing.closest('.thread');
    typing.hidden = !activity;
    if (activity) {
      const block = blockFor(channel);
      if (typing.parentElement !== block) block.append(typing);
    } else {
      typing.remove();
    }
    if (previous && !previous.contains(typing) && !previous.querySelector('.item')) previous.remove();
    if (!activity) return;
    typing.dataset.kind = activity.kind;
    typing.querySelector('.typing-name').textContent = activity.label;
    if (typing.getBoundingClientRect().bottom > window.innerHeight - 52) scrollTo(typing);
  }

  async function animateRow(row, backwards, rate, task) {
    if (task.signal.aborted) return;
    const effect = row.animate(frames, {duration:160/rate, easing:'ease-out', direction:backwards?'reverse':'normal'});
    const cancel = () => effect.cancel();
    task.signal.addEventListener('abort', cancel, {once:true});
    await effect.finished.catch(() => {});
    task.signal.removeEventListener('abort', cancel);
  }

  async function moveTo(items, rate, task, signals = [], instant = false) {
    const rows = [...thread.querySelectorAll('.item')];
    let common = 0;
    while (common < items.length && common < rows.length &&
           items[common].key === rows[common].dataset.key) common++;
    if (common < rows.length) direction.textContent = `◀◀ Назад · ${speed}×`;
    while (rows.length > common) {
      const row = rows.pop();
      showActivity();
      if (!instant && !task.signal.aborted) {
        scrollTo(row);
        await animateRow(row, true, speed, task);
        if (run !== task) return;
      }
      const block = row.parentElement;
      if (row.contains(document.activeElement)) {
        playback.focus({preventScroll:true});
        ui.setFollow(true);
      }
      row.remove();
      if (!block.querySelector('.item')) block.remove();
      const last = rows.at(-1);
      const code = last?.dataset.attention || 'yellow';
      changeColour(code, !instant && !task.signal.aborted);
      if (!instant && !task.signal.aborted) {
        scrollTo(last);
        await wait(115, task.signal);
        if (run !== task) return;
      }
    }
    if (common < items.length) direction.textContent = rate === speed ? `▶▶ Вперёд · ${speed}×` : '';
    let channel = blockChannel(thread.lastElementChild);
    const pending = items.slice(common).map(item => {
      channel = item.line?.channel || channel;
      const caption = item.line?.caption || '';
      return {item, context:{channel,caption}, activity:activityFor(item.content, channel)};
    });
    for (const [index, {item, context, activity}] of pending.entries()) {
      const {pause} = timing(item);
      const fastForward = rate > 1;

      if (!instant && !task.signal.aborted) {
        if (!fastForward) {
          showActivity(activity, context.channel);
          await wait(pause, task.signal);
          if (run !== task) return;
        }
      }
      changeColour(item.attention, !instant && !task.signal.aborted);
      const block = blockFor(context.channel);
      const row = makeRow(item, context.caption);
      if (!instant && !firstNew && item.line) {
        firstNew = row;
        row.tabIndex = -1;
      }
      row.dataset.attention = item.attention;
      if (item.reaction) guide.explainReaction(row);
      const next = pending[index+1];
      row.dataset.readingPause = next ? readingPause(row) : 900;
      row.dataset.pause = pause;
      row.dataset.activity = activity.label;
      row.dataset.kind = activity.kind;
      block.append(row);
      showActivity();
      if (!instant && !task.signal.aborted) scrollTo(row);
      if (!instant) await animateRow(row, false, rate, task);
      if (run !== task) return;
      if (!instant && !task.signal.aborted) {
        await wait(fastForward ? 115 : Number(row.dataset.readingPause), task.signal);
        if (run !== task) return;
      }
      if (signals.includes(item.ref)) {
        showActivity();
        drawSignal(row, item.ref);
        if (!instant && !task.signal.aborted) {
          direction.textContent = 'Стоп-кадр · деталь';
          scrollTo(row);
          await wait(650, task.signal);
          if (run !== task) return;
          direction.textContent = `▶▶ Вперёд · ${speed}×`;
        }
      }
    }
  }

  function showReview(stops, index, path) {
    const stop = stops[index];
    const title = element('h2', '', stops.length === 1 ? 'Остановка на твоём выборе' : 'Остановка '+(index+1)+' из '+stops.length);
    title.tabIndex = -1;
    const list = element('ul', 'signal-list');
    for (const key of stop.signals) {
      const [quote, why] = cues[key];
      const li = element('li');
      li.append(element('b', '', '«'+quote+'»'), ' — '+why);
      list.append(li);
      const row = thread.querySelector('[data-ref="'+key+'"]');
      if (row) drawSignal(row,key);
    }
    review.append(title, list, element('p','chosen-answer','Твой ответ · '+stop.answer),
      element('p','',stop.effect));
    if (stop.recovery) review.append(recoveryNote(stop,view.path));
    else if (stop.continuation.length) {
      const later = element('details','review-continuation');
      later.append(element('summary','','Что произошло дальше'));
      for (const {answer,effect} of stop.continuation) {
        later.append(element('p','chosen-answer',answer), element('p','',effect));
      }
      review.append(later);
    }
    review.hidden = false;
    if (stops.length > 1) {
      const nav = element('div','review-steps');
      const previous = button('rewind','Назад',() => navigate(view.id,index-1));
      const next = button('forward','Дальше',() => navigate(view.id,index+1),'play');
      previous.disabled = index === 0;
      next.disabled = index === stops.length-1;
      nav.append(previous,next);
      review.append(nav);
    }
    const replay = button('rewind','Попробовать другой ответ',() => navigate(stop.parent));
    replay.classList.add('review-primary');
    choices.append(replay);
    appendOtherRoleControl(path);
    return title;
  }

  function appendOtherRoleControl(path) {
    const otherRole = role === 'self' ? 'witness' : 'self';
    const other = activeStory.roles[otherRole];
    const replayUrl = focusLink(activeStory.id,otherRole)+'#'+path[1];
    const name = {Папа:'папа Леры', Тренер:'тренер'}[other.name] || other.name;
    controls.append(button('dismiss','А как это выглядело глазами '+other.viewpoint+'?',() => {
      guide.completeTour();
      leave(replayUrl,'Теперь ты — '+name);
    },'play'));
  }

  function recoveryNote(stop, path) {
    const section = element('div','recovery');
    section.append(element('h3','','Что помогло потом'),element('p','',stop.recovery));
    const later = path.slice(path.indexOf(stop.repair)+1);
    for (const id of later) {
      const detail = decisions[id];
      if (detail && !detail.miss) section.append(element('p','',detail.effect));
    }
    return section;
  }

  function transitionLabel(before, after) {
    const names = {white:'белом',yellow:'жёлтом',orange:'оранжевом',red:'красном'};
    return before === after ? 'Остаться на '+names[after] : 'Перейти на '+attentionModes[after].name.toLowerCase();
  }

  function attentionTrail(path) {
    const detail = element('details','attention-trail');
    detail.append(element('summary','','Как менялось моё внимание'));
    const list = element('ol');
    for (const key of path.slice(2)) {
      const node = story[key];
      const parent = story[node.parent];
      const answer = parent.links.find(([id]) => id === key)[1];
      const item = element('li');
      item.append(element('strong','',transitionLabel(attentionAtLine(parent,parent.lines.length-1),node.mode)),element('p','',answer));
      const signals = decisions[key]?.signals;
      const quotes = (signals || []).map(ref => cues[ref]?.[0]).filter(Boolean);
      if (quotes.length) item.append(element('small','','Перед этим в истории: '+quotes.map(q => '«'+q+'»').join(' · ')));
      list.append(item);
      if (node.reaction) {
        const event = element('li','reaction-record');
        event.append(element('strong','','Что со мной произошло'),element('p','','Чёрный · '+node.reaction.summary));
        list.append(event);
      }
    }
    detail.append(list);
    return detail;
  }

  function showGame(data, path, stops, mode) {
    if (data.outcome) {
      markDone(activeStory.id, role);
      ui.showOutcome(data);
      for (const stop of stops) {
        if (stop.recovery) outcome.append(recoveryNote(stop,path));
      }
      let reviewBtn = null;
      if (path.includes('calm')) {
        choices.append(button('rewind','А если бы всё пошло не так спокойно…',() => {
          navigate('pressure');
        }));
      } else if (stops.length) {
        let label = 'Разобрать мой выбор';
        if (stops[0].miss) label = 'Что можно было сделать иначе?';
        else if (data.outcome.kind === 'positive') label = 'Какие детали мне помогли?';
        reviewBtn = button('inspect',label,() => {
          guide.completeTour();
          navigate(view.id,0);
        });
        reviewBtn.classList.add('review-primary');
        choices.append(reviewBtn);
      }
      if (reviewBtn && mode !== 'moment') guide.showEndingStep(reviewBtn);
      choices.append(attentionTrail(path));
      appendOtherRoleControl(path);
      if (!preview) {
        const share = button('forward', 'Скинуть историю другу', async () => {
          const link = new URL(focusLink(activeStory.id, role), location.href).href;
          let copied = false;
          if (navigator.clipboard?.writeText) {
            try { await navigator.clipboard.writeText(link); copied = true; } catch { /* Fallback below. */ }
          }
          if (!copied) {
            const box = element('textarea');
            box.value = link;
            box.setAttribute('readonly', '');
            box.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
            document.body.append(box);
            box.select();
            try { copied = document.execCommand('copy'); } catch { /* Ignore unsupported copy. */ }
            box.remove();
          }
          share.lastChild.textContent = copied ? 'Ссылка скопирована' : 'Скопируй адрес из строки браузера';
          status.textContent = copied ? 'Ссылка на эту историю скопирована.' : 'Скопируй адрес из строки браузера.';
          setTimeout(() => { if (share.isConnected) share.lastChild.textContent = 'Скинуть историю другу'; }, 2600);
        });
        share.classList.add('share-story');
        controls.append(share);
      }
    } else {
      freeze.hidden = false;
      question.textContent = data.question || (document.body.hasAttribute('data-preview') && !data.links.length ? 'Продолжение ещё не написано.' : '');
      for (const {id, label} of data.links) {
        const option = button('forward', element('span','choice-label',label), () => {
          guide.completeChoiceStep();
          navigate(id, undefined, 'conversation');
        });
        const next = pages.get(id);
        option.dataset.code = next.mode;
        option.classList.add('coded');
        const tag = element('span','code-tag');
        const colour = element('span','',attentionModes[next.mode].name);
        colour.setAttribute('aria-hidden','true');
        tag.append(colour,element('span','sr',transitionLabel(attentionAtLine(data,data.lines.length-1),next.mode)));
        option.append(tag);
        choices.append(option);
      }
      if (data.links.length > 1 && mode !== 'moment') guide.showChoiceStep(question, choices);
      guide.annotate(choices, data.mode);
      if (path.length > 2) controls.append(button('rewind','На шаг назад',() => navigate(data.parent)));
    }
    return data.outcome ? outcome : question;
  }

  function begin(opening = false) {
    ui.pauseMedia();
    const old = run;
    run = new AbortController();
    run.signal.addEventListener('abort', () => {
      for (const part of levelBadge) part.getAnimations().forEach(animation => animation.cancel());
      flash.getAnimations().forEach(animation => animation.cancel());
      freeze.getAnimations().forEach(animation => animation.cancel());
    }, {once:true});
    old?.abort();
    busy = true;
    skipped = false;
    const focused = document.activeElement;
    const replacingFocus = focused?.closest('.choices,.playback-controls,.decision-review,.question,.outcome,.read-new,.prompt-jump');
    skipReadsNew = false;
    skip.lastChild.textContent = 'Пропустить анимацию';
    skip.hidden = false;
    if (replacingFocus) playback.focus({preventScroll:true});
    promptTarget = null;
    firstNew = null;
    readNew.hidden = true;
    jump.hidden = true;
    bar.after(jump);
    showActivity();
    outcome.querySelectorAll('.recovery').forEach(section => section.remove());
    guide.clearTour();
    clearReviewSpotlight();
    ui.clearPrompt();
    clearSignals();
    review.replaceChildren();
    review.hidden = true;
    direction.textContent = '';
    scene.setAttribute('aria-busy','true');
    if (!opening) ui.setFollow(Boolean(replacingFocus) || focused === document.body);
    return run;
  }

  function appendSceneLinks(stop) {
    if (preview) {
      controls.append(button('dismiss','Вернуться к тексту',() => parent.document.querySelector('#preview').close()));
      return;
    }
    controls.append(button('dismiss','Следующая история',() => leave(randomStoryUrl(selection),'Следующая история'),'play'));
    const reader = element('a','story-reader','Читать этот момент текстом');
    const url = new URL('./read-story.html',location.href);
    url.searchParams.set('case',activeStory.id);
    if (stop) url.searchParams.set('outcome',view.id);
    url.hash = role+'-'+(stop ? stop.id+'/@review' : view.id);
    reader.href = url.href;
    reader.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      history.replaceState({...history.state,readerMoment:true},'');
    });
    controls.append(reader);
  }

  async function leave(url, label) {
    const task = begin();
    direction.textContent = label;
    if (motionAllowed()) {
      const tail = [...thread.querySelectorAll('.item')].slice(-3).reverse();
      for (const row of tail) {
        await animateRow(row,true,speed,task);
        if (run !== task) return;
        if (task.signal.aborted) break;
        const block = row.parentElement;
        row.remove();
        if (!block.querySelector('.item')) block.remove();
      }
      // Leave the destination readable after the last frame. “Показать сразу” skips this pause.
      await wait(650,task.signal);
    }
    if (run === task) location.assign(url);
  }

  async function render(next, mode) {
    const opening = !view;
    const switchingStops = view?.id === next.id && view.index != null && next.index != null;
    const task = begin(opening);
    view = next;
    const path = pathFor(next);
    const data = pages.get(next.id);
    const stops = attentionStops(path,story,decisions);
    const stop = Number.isInteger(next.index) && data.outcome && stops[next.index];
    if (!stop) view.index = undefined;
    const items = messages(next);
    if (!motionAllowed() || mode === 'restore' || mode === 'moment') task.abort();
    if (stop) {
      const end = items.findIndex(item => item.key === stop.id+'-choice')+1;
      const first = items.findIndex(item => stop.signals.includes(item.ref));
      if (!switchingStops && first >= 0 && thread.querySelectorAll('.item').length > first) {
        await moveTo(items.slice(0,first),speed,task);
        if (run !== task) return;
      }
      await moveTo(items.slice(0,end),speed,task,stop.signals);
    } else {
      if (mode === 'excerpt') {
        const pos = items.findIndex(item => item.ref === params.get('from'));
        if (pos > 0) await moveTo(items.slice(0,pos),speed,task,[],true);
      }
      if (!task.signal.aborted && opening && mode === 'conversation' && !data.outcome) {
        let resolveStep1;
        const step1Done = new Promise(resolve => { resolveStep1 = resolve; });
        const showingStep1 = guide.showPlaybackStep(bar, () => {
          ui.setFollow(true);
          resolveStep1();
        });
        if (showingStep1) {
          skip.hidden = true;
          const onAbort = () => resolveStep1();
          task.signal.addEventListener('abort', onAbort, {once:true});
          await step1Done;
          task.signal.removeEventListener('abort', onAbort);
          if (run !== task) return;
          if (!task.signal.aborted) skip.hidden = false;
        }
      }
      await moveTo(items,mode === 'conversation' || mode === 'excerpt' ? 1 : speed,task);
    }
    if (run !== task) return;
    direction.textContent = '';
    showActivity();
    promptTarget = stop ? showReview(stops,next.index,path) : showGame(data,path,stops,mode);
    appendSceneLinks(stop);
    const canRead = !stop && Boolean(firstNew) && mode !== 'moment' && path.length > 2;
    readNew.hidden = !canRead;
    jump.lastChild.textContent = stop ? 'К разбору' : data.outcome ? 'К итогу' : 'К ответам';
    const announcement = stop ? review.querySelector('h2').textContent : data.outcome ? data.outcome.headline : 'Стоп-кадр. '+data.question;
    status.textContent = (canRead ? 'Появились новые сообщения. ' : '')+announcement;
    const activeCard = guide.getActiveCard?.();
    const keepSkipForKeyboard = document.activeElement === skip && skipUsedByKeyboard;
    const restoreFocus = mode === 'moment' && ui.shouldFollow();
    const reducedReviewFocus = Boolean(stop) && !motionAllowed() && mode !== 'restore' && ui.shouldFollow();
    const shouldFocusPrompt = restoreFocus || reducedReviewFocus;
    skip.hidden = shouldFocusPrompt || !keepSkipForKeyboard;
    if (shouldFocusPrompt) {
      focusForReading(promptTarget, {instant: mode === 'moment' || !motionAllowed()});
    } else if (stop && motionAllowed() && mode !== 'moment') {
      const noticedRows = [...thread.querySelectorAll('.item.noticed')];
      if (noticedRows.length) startReviewSpotlight(noticedRows);
    } else if (activeCard && mode !== 'restore' && (ui.shouldFollow() || document.activeElement === document.body || document.activeElement === playback)) {
      if (activeCard.dataset.step === '2') {
        revealRange(activeCard, jumpSentinel());
      } else if (activeCard.dataset.step === '3') {
        const reviewBtn = choices.querySelector('.review-primary');
        revealRange(reviewBtn || activeCard, activeCard);
      }
    }
    skipReadsNew = !opening && canRead;
    if (!skip.hidden) skip.lastChild.textContent = skipReadsNew ? readNew.textContent : jump.lastChild.textContent;
    updateJump();
    if (!task.signal.aborted && !stop && data.question) ui.flashFreeze();
    scene.removeAttribute('aria-busy');
    busy = false;
  }

  ui.reduced.addEventListener('change', () => { if (!motionAllowed()) run?.abort(); });
  // Reveal the prepared shell with an empty thread before starting any dialogue timers.
  skip.hidden = true;
  review.hidden = true;
  scene.setAttribute('aria-busy','true');
  scene.classList.add('scene-opening');
  const panel = scene.closest('.panel');
  ui.setFollow(document.activeElement === document.body);
  panel.hidden = false;
  document.querySelector('.scene-loader').hidden = true;
  await afterPaint();
  while (document.hidden) {
    await new Promise(resolve => document.addEventListener('visibilitychange',resolve,{once:true}));
    await afterPaint();
  }
  window.addEventListener('popstate', () => {
    if (location.hash === '#end') ui.finishScene();
    else render(readView(), 'travel');
  });
  if (location.hash === '#end') { ui.finishScene(); return; }
  const next = readView();
  const opening = pages.get(next.id).parent === 'start';
  const excerpt = preview && params.has('from');
  const openingMode = excerpt ? 'excerpt' : opening ? 'conversation' : 'restore';
  const restoreMoment = history.state?.readerMoment || Number.isInteger(next.index);
  await render(next, restoreMoment ? 'moment' : openingMode);
  scene.classList.remove('scene-opening');
}
