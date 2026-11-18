/**
 * Next.js chama register() uma vez ao subir o servidor: liga a busca agendada se SCHEDULER_ENABLED=1.
 * O import fica dentro do `if` (padrão da documentação do Next): assim o bundle do runtime Edge não tenta
 * empacotar better-sqlite3 — antes dava "Module not found: Can't resolve 'fs'" no `npm run dev`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
