import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "playwright"],
  // Fotos remotas só serão habilitadas por domínio, após verificar permissão de exibição (Etapa 3).
  images: { remotePatterns: [] },
};
export default nextConfig;
