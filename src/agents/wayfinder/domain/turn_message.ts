import type { VoyageSnapshot } from './voyage_snapshot.js';

/** 기록이나 말 속의 글자가 데이터 구역을 닫지 못하게 한다. */
const asData = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
const keepInside = (text: string) => text.replace(/<(\/?)(user_message|voyage_notes)/gi, '‹$1$2');

/** 항상 감싸므로 "/"로 시작하는 말도 agy의 명령이 되지 않는다. */
export function composeMessage(text: string, snapshot?: VoyageSnapshot): string {
  const notes = snapshot ? `<voyage_notes>\n${asData(snapshot)}\n</voyage_notes>\n` : '';
  return `${notes}<user_message>\n${keepInside(text)}\n</user_message>`;
}
