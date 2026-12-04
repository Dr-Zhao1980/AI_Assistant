/**
 * Validate Chromium's base::IsStringUTF8 contract for extension text files.
 * Fatal UTF-8 decoding alone is insufficient: Chromium also rejects all 66
 * Unicode noncharacters. A JavaScript escape such as "\\uFFFF" is safe in
 * the source file and retains the required character at runtime.
 * Sources: base/strings/string_util.h and base/strings/string_util.cc in
 * https://chromium.googlesource.com/chromium/src/+/main/
 */
export function assertChromiumUtf8(bytes, filename = 'source') {
  let text;
  try {
    // Preserve a BOM in the decoded string so reported byte offsets stay exact.
    text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
  } catch {
    throw new Error(`${filename}: malformed UTF-8 byte sequence`);
  }
  let byteOffset = 0;
  let ascii = true;
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if ((codePoint >= 0xfdd0 && codePoint <= 0xfdef) || (codePoint & 0xffff) >= 0xfffe) {
      throw new Error(`${filename}: Chromium rejects Unicode noncharacter U+${codePoint.toString(16).toUpperCase().padStart(4, '0')} at byte ${byteOffset}`);
    }
    if (codePoint > 0x7f) ascii = false;
    byteOffset += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return {bytes: bytes.byteLength, utf8: 'valid', unicodeNoncharacters: 0, ascii};
}
