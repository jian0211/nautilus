import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { direction, hasCode } from '../../tools/tests/test_helpers.js';
import { saveDirectionNote } from '../directions.js';

const fresh = { slug: 'play-guitar', title: '좋아하는 곡 연주하기', firstWords: '기타 치고 싶어' };
const today = '2027-01-05';

describe('방향 저장 규칙', () => {
  it('새 방향에 번호를 매기고, 필요한 칸이 없으면 거절한다', () => {
    const old = direction({ status: 'dropped' });
    assert.equal(saveDirectionNote(fresh, [old], today).direction.id, '0002-play-guitar');
    assert.throws(() => saveDirectionNote({ slug: 'x' }, [], today), hasCode('INVALID_INPUT'));
  });

  it('진행 중인 방향은 하나다. 바꾸겠다고 할 때만 옛 방향과 이어서 바꾼다', () => {
    const old = direction();
    assert.throws(() => saveDirectionNote(fresh, [old], today), hasCode('ACTIVE_DIRECTION_EXISTS'));
    const change = saveDirectionNote({ ...fresh, replacesActive: true }, [old], today);
    assert.equal(change.direction.replaces, old.id);
    assert.equal(change.replaced?.status, 'replaced');
    assert.equal(change.replaced?.replacedBy, change.direction.id);
  });

  it('고칠 때 말하지 않은 칸은 두고, 목록은 중복 없이 더한다', () => {
    const old = direction({ reason: '숨이 트일 것 같아서', later: ['책장'] });
    const { direction: saved } = saveDirectionNote(
      { directionId: old.id, triedFeeling: '후련했다', later: ['책장', '주방'] },
      [old],
      today,
    );
    assert.equal(saved.reason, '숨이 트일 것 같아서');
    assert.equal(saved.triedFeeling, '후련했다');
    assert.deepEqual(saved.later, ['책장', '주방']);
  });

  it('접은 방향은 다시 고칠 수 없다', () => {
    const old = direction();
    const { direction: dropped } = saveDirectionNote(
      { directionId: old.id, drop: true },
      [old],
      today,
    );
    assert.equal(dropped.status, 'dropped');
    assert.throws(
      () => saveDirectionNote({ directionId: old.id, reason: 'x' }, [dropped], today),
      hasCode('NOT_ACTIVE'),
    );
  });

  it('뜻이 부딪히는 요청과 없는 방향을 거절한다', () => {
    const all = [direction()];
    const id = '0001-light-home';
    const invalid = [
      { drop: true },
      { directionId: id, drop: true, replacesActive: true },
      { directionId: id, replacesActive: true },
    ];
    for (const input of invalid) {
      assert.throws(() => saveDirectionNote(input, all, today), hasCode('INVALID_INPUT'));
    }
    assert.throws(
      () => saveDirectionNote({ directionId: '0009-x' }, all, today),
      hasCode('NOT_FOUND'),
    );
  });
});
