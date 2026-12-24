import type { Direction, Goal, Retro, Step } from './notes.js';

const STATUS = {
  active: '진행 중',
  done: '끝남',
  partial: '일부만',
  stopped: '멈춤',
  replaced: '다른 방향으로 바뀜',
  dropped: '접음',
} as const;
const GROUPS = { first: '먼저', next: '그다음', finish: '마무리' } as const;

/** 값이 없는 줄은 뺀다. 여러 줄로 쓴 값이 목록을 깨지 않게 한 줄로 만든다. */
const line = (label: string, value?: string) =>
  value ? [`- ${label}: ${value.replace(/\s*\n\s*/g, ' ')}`] : [];
const section = (title: string, lines: string[]) =>
  lines.length > 0 ? ['', `## ${title}`, ...lines] : [];
const bullets = (items: readonly string[]) => items.map((i) => `- ${i.replace(/\s*\n\s*/g, ' ')}`);
const finish = (lines: string[]) => `${lines.join('\n')}\n`;

export function renderDirection(d: Direction): string {
  return finish([
    `# ${d.title}`,
    '',
    ...line('상태', d.replacedBy ? `${STATUS[d.status]} (${d.replacedBy})` : STATUS[d.status]),
    ...line('날짜', d.createdOn),
    ...line('이전 방향', d.replaces),
    ...line('처음 한 말', `"${d.firstWords}"`),
    ...line('바라는 모습', d.wantedState),
    ...line('막힌 것', d.blocker),
    ...line('고른 이유', d.reason),
    ...line('해 본 느낌', d.triedFeeling),
    ...line('기대하는 것', d.expectation),
    ...section('살펴본 다른 길', bullets(d.otherPaths)),
    ...section('나중에 볼 것', bullets(d.later)),
  ]);
}

export function renderGoal(goal: Goal): string {
  const { card } = goal;
  const stepLines = (['first', 'next', 'finish'] as const).flatMap((group) => {
    const steps = goal.steps.filter((s) => s.group === group);
    return steps.length > 0 ? [`**${GROUPS[group]}**`, ...steps.map(renderStepTitle)] : [];
  });
  return finish([
    `# ${goal.title}`,
    '',
    ...line('상태', STATUS[goal.status]),
    ...line('방향', goal.directionId),
    ...section('목표', [
      ...line('큰 목표', card.biggerGoal),
      ...line('왜', card.why ?? '아직 모름'),
      ...line('끝나면 남는 것', card.result),
      ...line('됐다고 볼 기준', card.doneCriteria),
      ...line(
        '이번에 안 할 것',
        card.notNow.map((n) => (n.suggestedByAi ? `${n.text} (제안)` : n.text)).join(' / '),
      ),
      ...line('조건', card.conditions.join(' / ')),
    ]),
    ...section('같이 알고 있을 것', bullets(goal.sharedInfo)),
    ...section('전체 그림', stepLines),
    ...section('하나씩 보기', goal.steps.flatMap(renderStepDetail)),
    ...section('나중에', bullets(goal.later)),
  ]);
}

function renderStepTitle(step: Step): string {
  const wait = step.waitsFor.length > 0 ? `, ${step.waitsFor.join('·')}번 다음` : '';
  return `- [${step.done ? 'x' : ' '}] ${step.id}. ${step.title} (${step.minutes}분${wait})`;
}

function renderStepDetail(step: Step): string[] {
  return [
    `**${step.id}번**`,
    ...line('왜 필요해요', step.why),
    ...line('AI 먼저', step.aiFirst),
    ...line('내가 할 일', step.myPart),
    ...line('끝', step.doneWhen),
  ];
}

export function renderRetro(retro: Retro, goalTitle: string): string {
  const guessed = (v?: { text: string; guess: boolean }) =>
    v && (v.guess ? `${v.text} (짐작)` : v.text);
  const { changeNext } = retro;
  return finish([
    `# 회고: ${goalTitle}`,
    '',
    ...line('날짜', retro.createdOn),
    ...line('결과', STATUS[retro.result]),
    '',
    ...line('남은 것', retro.remained),
    ...line('움직이게 한 것', guessed(retro.movedBy)),
    ...line('멈추게 한 것', guessed(retro.stoppedBy)),
    ...line(
      '다음에 바꿀 하나',
      changeNext.suggestedByAi ? `${changeNext.text} (제안)` : changeNext.text,
    ),
    ...section('그때 한 말', bullets(retro.quotes.map((q) => `"${q}"`))),
  ]);
}
