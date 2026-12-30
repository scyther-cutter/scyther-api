const asciiFallback = (filename: string) =>
  filename.replace(/[^\x20-\x7e]|["\\%]/gu, '_');

const extendedValue = (filename: string) =>
  encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export const attachmentDisposition = (filename: string) =>
  `attachment; filename="${asciiFallback(filename)}"; filename*=UTF-8''${extendedValue(filename)}`;
