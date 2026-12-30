import { describe, expect, test } from 'bun:test';
import { zipNameOf } from './video';

describe('zipNameOf', () => {
  test.each([
    ['aula 1.mp4', 'aula 1.zip'],
    ['AULA.MP4', 'AULA.zip'],
    ['aula.final.mov', 'aula.final.zip'],
    ['aula', 'aula.zip'],
    ['1. Introdução', '1. Introdução.zip'],
    ['Aula 2.1', 'Aula 2.1.zip'],
    ['aula.3gp', 'aula.zip'],
    ['.mp4', '.mp4.zip'],
  ])('names the zip of %p as %p', (originalFilename, zipName) => {
    expect(zipNameOf({ originalFilename })).toBe(zipName);
  });
});
