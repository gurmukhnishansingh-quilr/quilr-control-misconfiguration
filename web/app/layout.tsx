import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "QUILR | Misconfiguration",
  description: "Read-only monitoring for execution control misconfigurations"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
