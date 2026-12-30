import { describe, expect, test } from 'bun:test';
import { attachmentDisposition } from './attachment-disposition';

describe('attachmentDisposition', () => {
  test.each([
    ['aula 1.zip', 'aula 1.zip', 'aula%201.zip'],
    ['Introdução.zip', 'Introdu__o.zip', 'Introdu%C3%A7%C3%A3o.zip'],
    ['🎬.zip', '_.zip', '%F0%9F%8E%AC.zip'],
    ['a "b" \\ c.zip', 'a _b_ _ c.zip', 'a%20%22b%22%20%5C%20c.zip'],
    ["d'água (1)*.zip", "d'_gua (1)*.zip", 'd%27%C3%A1gua%20%281%29%2A.zip'],
    ['100%.zip', '100_.zip', '100%25.zip'],
    ['a\r\nb.zip', 'a__b.zip', 'a%0D%0Ab.zip'],
  ])('offers %p in ASCII and in UTF-8', (filename, ascii, utf8) => {
    expect(attachmentDisposition(filename)).toBe(
      `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`,
    );
  });
});
