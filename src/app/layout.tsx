import type {Metadata} from "next";
import {Aladin} from "next/font/google";
import "./globals.css";

const la_belle = Aladin({
    variable: "--font-label",
    weight: ["400"],
    subsets: ["latin"],
});



export const metadata: Metadata = {
    title: "Joey Weather",
    description: "Automated weather profit collector",
};

export default function RootLayout({children}: LayoutProps<"/">) {
    return (
        <html
            lang="en"
            className={`h-full antialiased`}
        >
        <body className={`$ ${la_belle.variable}`}>{children}</body>
        </html>
    );
}
