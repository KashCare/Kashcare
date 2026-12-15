import type { Metadata } from "next";
import { IBM_Plex_Sans, Outfit } from "next/font/google";
import "./globals.css";
import "./home.css";
import "./auth.css";
import "./workspace.css";
import "./design-system.css";
import "./ui.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const ibmPlexSans = IBM_Plex_Sans({
  variable: "--font-ibm-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "KashCare | Practice Management for Mental Healthcare",
    template: "%s | KashCare",
  },
  description:
    "Less paperwork, more room for patient care. Built by Kashsam Data Solutions for Indian mental health professionals, clinics, and campus teams.",
  applicationName: "KashCare",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${ibmPlexSans.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
