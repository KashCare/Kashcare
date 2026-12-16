import { describe, expect, it } from "vitest";

import { safeQrCode } from "@/auth/supabase-adapter";

describe("QR code data URI", () => {
  it("encodes a raw SVG so '#' can't cut it short", () => {
    const raw = `data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#000"/></svg>`;
    const safe = safeQrCode(raw);
    expect(safe.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(safe).not.toContain("#");
    expect(decodeURIComponent(safe.split(",")[1])).toBe(`<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#000"/></svg>`);
  });

  it("leaves base64 and already-encoded images working", () => {
    expect(safeQrCode("data:image/svg+xml;base64,PHN2Zz4=")).toBe("data:image/svg+xml;base64,PHN2Zz4=");
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent("<svg fill='#000'/>")}`;
    expect(safeQrCode(encoded)).toBe(encoded);
  });
});
