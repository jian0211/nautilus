import { appendUnique, type Direction, type DirectionInput, NoteError } from './notes.js';

export interface DirectionChange {
  direction: Direction;
  /** 새 방향이 대신하게 된 옛 방향. 새 방향을 저장한 다음에 쓴다. */
  replaced?: Direction;
}

export function saveDirectionNote(
  input: DirectionInput,
  directions: readonly Direction[],
  today: string,
): DirectionChange {
  const { directionId, slug, replacesActive, drop, otherPaths, later, ...content } = input;
  if (drop && (replacesActive || !directionId)) {
    throw new NoteError('INVALID_INPUT', '방향을 접을 때는 directionId와 drop만 씁니다.');
  }
  if (directionId) {
    if (replacesActive) {
      throw new NoteError('INVALID_INPUT', '방향을 바꾸려면 directionId 없이 새로 저장합니다.');
    }
    const current = directions.find((d) => d.id === directionId);
    if (!current) throw new NoteError('NOT_FOUND', `방향을 찾을 수 없습니다: ${directionId}`);
    if (current.status !== 'active') {
      throw new NoteError('NOT_ACTIVE', `이미 끝난 방향입니다: ${directionId}`);
    }
    const given = Object.fromEntries(Object.entries(content).filter(([, v]) => v !== undefined));
    return {
      direction: {
        ...current,
        ...given,
        status: drop ? 'dropped' : 'active',
        otherPaths: appendUnique(current.otherPaths, otherPaths),
        later: appendUnique(current.later, later),
      },
    };
  }

  const { title, firstWords, ...rest } = content;
  if (!slug || !title || !firstWords) {
    throw new NoteError('INVALID_INPUT', '새 방향에는 slug, title, firstWords가 필요합니다.');
  }
  const active = directions.find((d) => d.status === 'active');
  if (active && !replacesActive) {
    throw new NoteError('ACTIVE_DIRECTION_EXISTS', '진행 중인 방향이 이미 있습니다.', {
      id: active.id,
      title: active.title,
    });
  }
  const lastNumber = Math.max(0, ...directions.map((d) => Number(d.id.slice(0, 4))));
  const id = `${String(lastNumber + 1).padStart(4, '0')}-${slug}`;
  return {
    direction: {
      schemaVersion: 1,
      id,
      title,
      firstWords,
      ...rest,
      status: 'active',
      replaces: active?.id,
      createdOn: today,
      otherPaths: appendUnique([], otherPaths),
      later: appendUnique([], later),
    },
    replaced: active && markReplaced(active, id),
  };
}

export function markReplaced(direction: Direction, by: string): Direction {
  return { ...direction, status: 'replaced', replacedBy: by };
}
