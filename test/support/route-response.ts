import type { ApiCtx } from "../../src/api/routes/route.ts";

export function fakeRes() {
  const out = { status: 0, body: undefined as unknown };
  return {
    res: {
      setHeader() {},
      getHeader() {},
      writeHead(status: number) {
        out.status = status;
        return this;
      },
      end(data?: string | Uint8Array) {
        out.body = typeof data === "string" ? JSON.parse(data) : data;
      },
    } as unknown as ApiCtx["res"],
    out,
  };
}
