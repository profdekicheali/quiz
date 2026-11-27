const LETTERS = ["P", "C", "B", "U"];

export function decodeDtc(a: number, b: number): string {
  const letter = LETTERS[(a & 0xc0) >> 6];
  const d1 = (a & 0x30) >> 4;
  const d2 = (a & 0x0f).toString(16);
  const d34 = b.toString(16).padStart(2, "0");
  return (letter + d1 + d2 + d34).toUpperCase();
}

/**
 * Parse one ECU frame of a Mode 03/07/0A reply.
 * CAN: [43, count, A, B, A, B...]. Legacy (ISO9141/KWP/J1850): [43, A, B, A, B, A, B] (3 codes per frame, 0000 padding).
 */
export function parseDtcResponse(frame: number[], isCan: boolean): string[] {
  const i = frame.findIndex((b) => b === 0x43 || b === 0x47 || b === 0x4a);
  if (i < 0) return [];
  let data = frame.slice(i + 1);
  if (isCan) {
    const count = data[0] ?? 0;
    data = data.slice(1, 1 + count * 2);
  }
  const codes: string[] = [];
  for (let j = 0; j + 1 < data.length; j += 2) {
    if (data[j] === 0 && data[j + 1] === 0) continue;
    codes.push(decodeDtc(data[j], data[j + 1]));
  }
  return codes;
}
