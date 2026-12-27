import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
export const metadata: Metadata = { title: "Twiggy Genie — Good food. Great choices.", description: "Your personal AI food concierge. Discover safe dishes, order through a live cart, and keep your dietary preferences protected. Powered by authenticated MCP tools.", icons: { icon: "/favicon.svg" } };
export default function RootLayout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
