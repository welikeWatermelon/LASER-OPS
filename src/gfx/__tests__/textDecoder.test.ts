import { decodeUtf8 } from '../textDecoder';

// jest(Node)에는 있다
declare const Buffer: { from(s: string, enc: string): Uint8Array };

test('UTF-8 해독: 영문·한글·이모지·BOM', () => {
  const text = '{"asset":{"version":"2.0"},"name":"권총 🔫"}';
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from(text, 'utf8')]);
  expect(decodeUtf8(bytes)).toBe(text);
  expect(decodeUtf8(bytes.buffer)).toBe(text);
  expect(decodeUtf8(new DataView(bytes.buffer, 3))).toBe(text);
});
