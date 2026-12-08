export const metadata = {
  title: "Minecraft Vanilla Knowledge — Serveur MCP",
  description:
    "Serveur MCP HTTP stateless exposant les connaissances officielles et versionnées de Minecraft Java Edition (commandes, registres, datapacks, resource packs).",
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
