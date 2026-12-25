/**
 * 답을 화면 조각으로 나눈다. HTML은 해석하지 않고 글자로 남긴다.
 * @typedef {{ type: 'text' | 'strong', text: string } | { type: 'link', text: string, href: string }} Inline
 * @typedef {{ type: 'heading' | 'paragraph' | 'quote', content: Inline[] }
 *   | { type: 'list', ordered: boolean, numbers: number[], items: Inline[][] }} Block
 */

/** 주소 바로 뒤에 붙는 조사. 경로의 일부인 한글(…/wiki/기타)과 구분한다. */
const PARTICLE = /(?<=[/=_%-])(?:에서|에는|으로|로|은|는|이|가|을|를|의|와|과|도|에)$/;
const INLINE = /\*\*(.+?)\*\*|\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>()"'*]+)/g;

/** @param {string} text @returns {Inline[]} */
export function parseInline(text) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) parts.push({ type: 'text', text: text.slice(last, match.index) });
    const [whole, strong, label, href, bare] = match;
    last = match.index + whole.length;
    if (strong) {
      parts.push({ type: 'strong', text: strong });
    } else if (label) {
      parts.push({ type: 'link', text: label, href });
    } else {
      // 경로의 일부인 한글(…/wiki/기타)은 남긴다.
      // 문장 끝의 부호와 바로 붙은 한글 조사는 주소가 아니다.
      const url = bare
        .replace(/(?<![/=_%가-힣-])[가-힣]+$/, '')
        .replace(PARTICLE, '')
        .replace(/[.,;:!?]+$/, '');
      parts.push({ type: 'link', text: url, href: url });
      last -= bare.length - url.length;
    }
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

/** @param {string} source @returns {Block[]} */
export function parseMessage(source) {
  /** @type {Block[]} */
  const blocks = [];
  let open = null;
  for (const line of source.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    const item = /^\s*(?:[-*]|(\d+)[.)])\s+(.+)$/.exec(line);
    if (!line.trim() || /^\s*([-*_])\1{2,}\s*$/.test(line)) {
      open = null;
    } else if (heading) {
      blocks.push({ type: 'heading', content: parseInline(heading[1]) });
      open = null;
    } else if (item) {
      const ordered = item[1] !== undefined;
      if (open?.type !== 'list' || open.ordered !== ordered) {
        open = { type: 'list', ordered, numbers: [], items: [] };
        blocks.push(open);
      }
      if (ordered) {
        // 태스크 번호는 건너뛸 수 있어 적힌 대로 보여 준다. 1만 되풀이한 목록은 차례로 센다.
        const number = Number(item[1]);
        const last = open.numbers.at(-1);
        open.numbers.push(number === 1 && last !== undefined ? last + 1 : number);
      }
      const done = /^\[([ xX])\]\s+(.*)$/.exec(item[2]);
      const text = done ? `${done[1] === ' ' ? '☐' : '☑'} ${done[2]}` : item[2];
      open.items.push(parseInline(text));
    } else {
      const type = quote ? 'quote' : 'paragraph';
      const content = parseInline(quote ? quote[1] : line);
      if (open?.type === type) {
        open.content.push({ type: 'text', text: '\n' }, ...content);
      } else {
        open = { type, content };
        blocks.push(open);
      }
    }
  }
  return blocks;
}
