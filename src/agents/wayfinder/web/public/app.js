import { parseMessage } from './message_format.js';

const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="wayfinder-token"]').content;
const input = $('input');
const send = $('send');
const status = $('status');
const approval = $('approval');
const records = $('records');

let storageKey = '';
/** 화면에 보이는 대화. 서버가 아니라 이 브라우저에만 둔다. */
let chat = { shownTurn: '', items: [], draft: '' };
let busy = false;
let needsRestart = false;
let pending;
/** 답하는 동안 다른 탭이 대화를 바꿨다. 끝나면 다시 읽는다. */
let outdated = false;

const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};

function inline(parts) {
  return parts.map((part) => {
    if (part.type === 'strong') return make('strong', { textContent: part.text });
    if (part.type !== 'link') return part.text;
    const link = make('a', {
      textContent: part.text,
      href: part.href,
      target: '_blank',
      rel: 'noopener noreferrer',
    });
    return make(
      'span',
      {},
      link,
      make('span', { className: 'unchecked', textContent: '확인되지 않은 링크' }),
    );
  });
}

function rich(text) {
  return parseMessage(text).map((block) => {
    if (block.type === 'list') {
      const list = make(block.ordered ? 'ol' : 'ul');
      list.append(
        ...block.items.map((item, i) =>
          make('li', block.ordered ? { value: block.numbers[i] } : {}, ...inline(item)),
        ),
      );
      return list;
    }
    const tag = { heading: 'h3', quote: 'blockquote', paragraph: 'p' }[block.type];
    return make(tag, {}, ...inline(block.content));
  });
}

function draw(item) {
  if (item.kind === 'user')
    return make('div', { className: 'message user', textContent: item.text });
  if (item.kind === 'notice') return make('p', { className: 'notice', textContent: item.text });
  if (item.kind === 'answer') {
    const answer = make('div', { className: 'message answer' }, ...rich(item.text));
    if (item.file) {
      const open = make('button', { type: 'button', textContent: '결과물 보기' });
      open.addEventListener('click', () => openRecords(item.file));
      answer.append(open);
    }
    return answer;
  }
  const box = make(
    'div',
    { className: 'message error' },
    make('p', { textContent: item.error.message }),
  );
  box.setAttribute('role', 'alert');
  if (item.error.detail) {
    const detail = make('pre', { textContent: item.error.detail });
    box.append(make('details', {}, make('summary', { textContent: '자세히' }), detail));
  }
  const retry = make('button', { type: 'button', textContent: '다시 시작' });
  retry.addEventListener('click', () => restart(false));
  box.append(retry);
  return box;
}

const emptyChat = () => ({ shownTurn: '', items: [], draft: '' });
const isItem = (item) =>
  item?.kind === 'error'
    ? typeof item.error?.message === 'string'
    : ['user', 'notice', 'answer'].includes(item?.kind) && typeof item.text === 'string';

/** 모양이 다르거나 읽지 못하면 빈 대화로 시작한다. 기록은 서버에 있다. */
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(saved?.items) && saved.items.every(isItem) ? saved : emptyChat();
  } catch {
    return emptyChat();
  }
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(chat));
  } catch {
    // 공간이 없으면 새로고침 때 되살리지 못할 뿐, 대화는 계속한다.
  }
}
const nearBottom = () =>
  $('scroll').scrollHeight - $('scroll').scrollTop - $('scroll').clientHeight < 120;
const toBottom = () => $('scroll').scrollTo({ top: $('scroll').scrollHeight });

function add(item) {
  chat.items.push(item);
  save();
  $('messages').append(draw(item));
  refresh();
  toBottom();
}

function redraw() {
  $('messages').replaceChildren(...chat.items.map(draw));
  refresh();
  toBottom();
}

function refresh() {
  $('welcome').hidden = chat.items.length > 0;
  send.disabled = busy || needsRestart || !input.value.trim();
  for (const button of approval.querySelectorAll('button')) button.disabled = busy;
}

function setStatus(text) {
  status.hidden = !text;
  status.textContent = text ?? '';
}

function showApproval(request) {
  pending = request;
  approval.hidden = !request;
  $('approval-fact').textContent = request?.fact ?? '';
  if (request) toBottom();
}

async function api(path, body) {
  const options = body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Wayfinder-Token': token },
    body: JSON.stringify(body),
  };
  const response = await fetch(path, options);
  if (response.ok) return response;
  const { message } = await response.json().catch(() => ({}));
  throw new Error(message ?? '요청을 처리하지 못했어요.');
}

/** 끝난 턴을 한 번만 그린다. 그린 뒤에야 보여 준 것으로 적는다. */
function finishTurn(turnId, result) {
  if (chat.shownTurn === turnId) return;
  chat.shownTurn = turnId;
  add(result);
}

async function sendMessage(text) {
  busy = true;
  const sent = { kind: 'user', text };
  add(sent);
  setStatus('생각하고 있어요');
  const live = make('div', { className: 'message answer live' });
  let streamed = '';
  let turnId = '';
  let finished = false;
  try {
    const response = await api('/api/chat', { message: text });
    for await (const event of events(response.body)) {
      const follow = nearBottom();
      if (event.type === 'turn') {
        turnId = event.turnId;
        chat.draft = '';
        save();
      }
      if (event.type === 'status') setStatus(event.text);
      if (event.type === 'notice') add({ kind: 'notice', text: event.text });
      if (event.type === 'delta') {
        streamed += event.text;
        if (!live.isConnected) $('messages').append(live);
        live.replaceChildren(...rich(streamed));
      }
      if (event.type === 'done' || event.type === 'error') {
        finished = true;
        live.remove();
        finishTurn(
          turnId,
          event.type === 'done'
            ? { kind: 'answer', text: event.text, file: event.file }
            : { kind: 'error', error: event.error },
        );
      }
      if (event.type === 'approval') showApproval(event);
      if (follow) toBottom();
    }
  } catch (err) {
    // 연결만 끊겼을 수 있다. 턴이 시작됐으면 아래에서 서버의 답을 되찾는다.
    if (!turnId) {
      finished = true;
      // 받아들여지지 않은 말은 돌려준다. 새로고침해도 남도록 적어 둔다.
      if (!input.value) {
        chat.items = chat.items.filter((item) => item !== sent);
        chat.draft = text;
        save();
        redraw();
        fill(text);
      }
      add({
        kind: 'notice',
        text:
          err instanceof TypeError
            ? '서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.'
            : err.message,
      });
    }
  } finally {
    live.remove();
  }
  if (!finished) add({ kind: 'notice', text: '연결이 끊겨 답을 다시 확인하고 있어요.' });
  await sync();
  input.focus();
}

async function* events(stream) {
  let buffer = '';
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const parts = buffer.split('\n\n');
    buffer = parts.pop();
    for (const part of parts) yield JSON.parse(part.replace(/^data: /, ''));
  }
}

/** 서버의 상태에 맞춘다. 새로고침하는 동안 끝난 답도 여기서 채운다. */
async function sync() {
  let state;
  try {
    state = await (await api('/api/state')).json();
  } catch {
    busy = false;
    setStatus('');
    refresh();
    return;
  }
  const key = `wayfinder-chat-${state.mode}`;
  if (key !== storageKey) {
    storageKey = key;
    chat = load();
    redraw();
    if (chat.draft && !input.value) fill(chat.draft);
  }
  $('mode').hidden = false;
  $('mode').textContent = state.mode.toUpperCase();
  $('version').hidden = !state.agyVersion || state.agyVersion.verified;
  $('version').textContent = `확인하지 않은 버전 ${state.agyVersion?.name ?? ''}`;
  busy = state.busy;
  needsRestart = state.needsRestart;
  if (outdated && !busy) {
    outdated = false;
    chat = load();
    redraw();
  }
  const { lastTurn } = state;
  if (lastTurn?.status === 'done')
    finishTurn(lastTurn.turnId, { kind: 'answer', text: lastTurn.text, file: lastTurn.file });
  if (lastTurn?.status === 'failed')
    finishTurn(lastTurn.turnId, { kind: 'error', error: lastTurn.error });
  showApproval(state.approval);
  const stuck = state.stuck.length > 0;
  setStatus(
    stuck
      ? `끝나지 않는 프로세스가 있어요. 직접 끝내 주세요 (번호 ${state.stuck.join(', ')}).`
      : busy
        ? '답을 기다리고 있어요'
        : '',
  );
  refresh();
  if (busy) setTimeout(sync, 1000);
}

async function restart(fresh) {
  busy = true;
  refresh();
  setStatus('정리하고 있어요');
  try {
    await api('/api/restart', { fresh });
    if (fresh) {
      chat = emptyChat();
      save();
      redraw();
    } else {
      add({ kind: 'notice', text: '다시 시작했어요. 이어서 말해 주세요.' });
    }
  } catch (err) {
    add({ kind: 'notice', text: err.message });
  }
  await sync();
  input.focus();
}

function resize() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  refresh();
}

function fill(text) {
  input.value = text;
  resize();
  input.focus();
}

$('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy || needsRestart) return;
  fill('');
  sendMessage(text);
});
input.addEventListener('input', resize);
input.addEventListener('keydown', (event) => {
  // 한글을 조합하는 중의 Enter는 글자를 확정하는 것이지 보내는 것이 아니다.
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  $('composer').requestSubmit();
});
$('examples').addEventListener('click', (event) => {
  if (event.target instanceof HTMLButtonElement) fill(event.target.textContent);
});
$('new-chat').addEventListener('click', () => {
  if (
    chat.items.length === 0 ||
    confirm('이 화면의 대화를 지우고 새로 시작할까요? 저장한 기록은 남아요.')
  ) {
    restart(true);
  }
});
approval.addEventListener('click', async (event) => {
  const { action } = event.target.dataset ?? {};
  if (!action || !pending) return;
  const { id, fact } = pending;
  busy = true;
  refresh();
  try {
    await api('/api/approval', { id, action });
    if (action === 'edit') fill(`이렇게 고쳐서 적어 줘: ${fact}`);
    else add({ kind: 'notice', text: action === 'save' ? '적어 두었어요.' : '저장하지 않았어요.' });
  } catch (err) {
    add({ kind: 'notice', text: err.message });
  }
  await sync();
});

function recordLabel({ path, title }) {
  if (path.startsWith('directions/')) return `방향 · ${title}`;
  const step = /\/steps\/(\d+)\.md$/.exec(path);
  if (step) return `${step[1]}번 결과물 · ${title.slice(0, 40) || '제목 없음'}`;
  // 회고의 제목은 이미 "회고: "로 시작한다.
  return path.endsWith('/goal.md') ? `목표 · ${title}` : title.replace(/^회고: /, '회고 · ');
}
async function showRecord(path, button) {
  for (const other of $('record-list').children) other.removeAttribute('aria-current');
  button.setAttribute('aria-current', 'true');
  try {
    const { markdown } = await (
      await api(`/api/voyages/file?path=${encodeURIComponent(path)}`)
    ).json();
    $('record-view').replaceChildren(...rich(markdown));
  } catch (err) {
    $('record-view').replaceChildren(make('p', { textContent: err.message }));
  }
  $('record-view').scrollTop = 0;
}
/** 고른 기록이 없으면 맨 위의 것을 보여 준다. */
async function openRecords(path) {
  records.showModal();
  $('record-list').replaceChildren();
  $('record-view').replaceChildren(make('p', { textContent: '불러오고 있어요.' }));
  try {
    const { files } = await (await api('/api/voyages')).json();
    const buttons = files.map((file) => {
      const button = make('button', { type: 'button', textContent: recordLabel(file) });
      button.addEventListener('click', () => showRecord(file.path, button));
      return button;
    });
    $('record-list').replaceChildren(...buttons);
    const index = path ? files.findIndex((file) => file.path === path) : 0;
    if (files[index]) await showRecord(files[index].path, buttons[index]);
    else if (path)
      $('record-view').replaceChildren(make('p', { textContent: '이 결과물을 찾지 못했어요.' }));
    else $('record-view').replaceChildren(make('p', { textContent: '아직 저장한 기록이 없어요.' }));
  } catch (err) {
    $('record-view').replaceChildren(make('p', { textContent: err.message }));
  }
}
$('open-records').addEventListener('click', () => openRecords());
$('close-records').addEventListener('click', () => records.close());

// 다른 탭에서 나눈 대화를 덮어쓰지 않게 함께 맞춘다.
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey) return;
  outdated = true;
  if (!busy) sync();
});

refresh();
await sync();
input.focus();
