export interface EncodingValidation {
  bytes: number;
  utf8: 'valid';
  unicodeNoncharacters: 0;
  ascii: boolean;
}
export function assertChromiumUtf8(bytes: Uint8Array, filename?: string): EncodingValidation;
