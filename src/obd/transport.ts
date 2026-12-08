/**
 * Transports carry raw ASCII between the app and an ELM327-compatible adapter.
 * - BLE adapters (Vgate iCar Pro BLE, OBDLink CX, Veepeak BLE, generic "OBDII" BLE) via Web Bluetooth.
 * - USB / USB-serial adapters via Web Serial.
 * - A built-in simulator for demos and tests.
 */
export interface Transport {
  readonly kind: "ble" | "serial" | "sim";
  readonly name: string;
  write(text: string): Promise<void>;
  onData(cb: (chunk: string) => void): void;
  close(): Promise<void>;
}

// Minimal typings for Web Bluetooth / Web Serial (not in lib.dom for every TS version).
/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyNav = Navigator & { bluetooth?: any; serial?: any };

/** Known service/characteristic pairs used by cheap and premium BLE ELM327 clones. */
const BLE_PROFILES: { service: string; notify: string; write: string }[] = [
  { service: "0000fff0-0000-1000-8000-00805f9b34fb", notify: "0000fff1-0000-1000-8000-00805f9b34fb", write: "0000fff2-0000-1000-8000-00805f9b34fb" },
  { service: "0000ffe0-0000-1000-8000-00805f9b34fb", notify: "0000ffe1-0000-1000-8000-00805f9b34fb", write: "0000ffe1-0000-1000-8000-00805f9b34fb" },
  { service: "000018f0-0000-1000-8000-00805f9b34fb", notify: "00002af0-0000-1000-8000-00805f9b34fb", write: "00002af1-0000-1000-8000-00805f9b34fb" },
  { service: "e7810a71-73ae-499d-8c15-faa9aef0c3f2", notify: "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f", write: "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f" },
];

export function bluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && !!(navigator as AnyNav).bluetooth;
}
export function serialSupported(): boolean {
  return typeof navigator !== "undefined" && !!(navigator as AnyNav).serial;
}

export async function connectBluetooth(): Promise<Transport> {
  const bt = (navigator as AnyNav).bluetooth;
  if (!bt) throw new Error("المتصفح لا يدعم Web Bluetooth. استخدم Chrome على أندرويد أو الحاسوب.");
  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PROFILES.map((p) => p.service),
  });
  const server = await device.gatt.connect();
  let notifyChar: any = null;
  let writeChar: any = null;
  for (const p of BLE_PROFILES) {
    try {
      const svc = await server.getPrimaryService(p.service);
      notifyChar = await svc.getCharacteristic(p.notify);
      writeChar = await svc.getCharacteristic(p.write);
      break;
    } catch {
      /* try next profile */
    }
  }
  if (!notifyChar || !writeChar) {
    server.disconnect();
    throw new Error("لم يتم التعرف على خدمة ELM327 في هذا الجهاز. تأكد أن القارئ من نوع BLE.");
  }
  const listeners: ((s: string) => void)[] = [];
  const decoder = new TextDecoder();
  await notifyChar.startNotifications();
  notifyChar.addEventListener("characteristicvaluechanged", (ev: any) => {
    const s = decoder.decode(ev.target.value);
    listeners.forEach((l) => l(s));
  });
  const encoder = new TextEncoder();
  return {
    kind: "ble",
    name: device.name ?? "BLE OBD",
    async write(text) {
      const bytes = encoder.encode(text);
      // BLE MTU is often 20 bytes on clones.
      for (let i = 0; i < bytes.length; i += 20) {
        const chunk = bytes.slice(i, i + 20);
        if (writeChar.writeValueWithoutResponse && writeChar.properties?.writeWithoutResponse) {
          await writeChar.writeValueWithoutResponse(chunk);
        } else {
          await writeChar.writeValue(chunk);
        }
      }
    },
    onData(cb) {
      listeners.push(cb);
    },
    async close() {
      try {
        server.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

/** Common adapter speeds: STN/OBDLink (115200), classic ELM327 (38400), old clones (9600), fast STN (500000). */
const BAUDS = [115200, 38400, 9600, 500000, 230400];

/**
 * Open a USB/serial adapter, trying each common speed until the adapter answers "ATI".
 * Pass `baudRate` to force one speed.
 */
export async function connectSerial(baudRate?: number): Promise<Transport> {
  const serial = (navigator as AnyNav).serial;
  if (!serial) throw new Error("المتصفح لا يدعم Web Serial. استخدم Chrome أو Edge على الحاسوب.");
  const port = await serial.requestPort();
  for (const baud of baudRate ? [baudRate] : BAUDS) {
    const t = await openPort(port, baud);
    if (baudRate || (await answers(t))) return t;
    await t.close();
  }
  throw new Error("القارئ لا يرد على أي سرعة اتصال. تأكد من تثبيت تعريف القارئ (driver) وأنه موصول بالسيارة والمفتاح على ON.");
}

async function answers(t: Transport): Promise<boolean> {
  let buf = "";
  t.onData((s) => (buf += s));
  await t.write("\rATI\r").catch(() => {});
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (/ELM|STN|OBDLink|>/.test(buf)) return true;
  }
  return false;
}

async function openPort(port: any, baudRate: number): Promise<Transport> {
  await port.open({ baudRate });
  const writer = port.writable.getWriter();
  const reader = port.readable.getReader();
  const listeners: ((s: string) => void)[] = [];
  const decoder = new TextDecoder();
  let open = true;
  (async () => {
    while (open) {
      try {
        const { value, done } = await reader.read();
        if (done) break;
        const s = decoder.decode(value);
        listeners.forEach((l) => l(s));
      } catch {
        break;
      }
    }
  })();
  const encoder = new TextEncoder();
  return {
    kind: "serial",
    name: `USB OBD (${baudRate})`,
    async write(text) {
      await writer.write(encoder.encode(text));
    },
    onData(cb) {
      listeners.push(cb);
    },
    async close() {
      open = false;
      try {
        await reader.cancel();
        reader.releaseLock();
        writer.releaseLock();
        await port.close();
      } catch {
        /* ignore */
      }
    },
  };
}
