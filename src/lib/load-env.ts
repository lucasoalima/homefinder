import fs from "node:fs";

/**
 * Carrega o .env nos scripts de linha de comando (tsx). O Next.js já faz isso sozinho em `npm run dev`,
 * mas `npm run validate:daft`, `collect`, `probe`, `geo`, `scheduler` etc. não liam o .env —
 * chaves como FIRECRAWL_API_KEY ficavam "não definidas". Variáveis já definidas no terminal têm prioridade.
 */
const file = process.env.DOTENV_PATH ?? ".env";
if (fs.existsSync(file) && typeof process.loadEnvFile === "function") process.loadEnvFile(file);
