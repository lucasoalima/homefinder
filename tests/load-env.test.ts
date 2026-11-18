import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("scripts de linha de comando leem o .env", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-env-"));
  const file = path.join(dir, ".env");
  afterEach(() => { delete process.env.HF_TEST_KEY; delete process.env.DOTENV_PATH; vi.resetModules(); });

  it("carrega variáveis do arquivo", async () => {
    fs.writeFileSync(file, "HF_TEST_KEY=fc-from-file\n");
    process.env.DOTENV_PATH = file;
    await import("@/lib/load-env");
    expect(process.env.HF_TEST_KEY).toBe("fc-from-file");
  });
  it("variável definida no terminal tem prioridade", async () => {
    fs.writeFileSync(file, "HF_TEST_KEY=fc-from-file\n");
    process.env.DOTENV_PATH = file;
    process.env.HF_TEST_KEY = "from-shell";
    await import("@/lib/load-env");
    expect(process.env.HF_TEST_KEY).toBe("from-shell");
  });
});
