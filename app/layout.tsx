import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import "./home.css";
import "./auth.css";
import "./workspace.css";
import "./design-system.css";
import "./ui.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "KashCare | Practice Management for Mental Healthcare",
    template: "%s | KashCare",
  },
  description:
    "A considered workspace for mental healthcare practice management. Organise client workflows, appointments and practice activity with KashCare.",
  applicationName: "KashCare",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
