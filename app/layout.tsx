import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./current.css";
import "./controls.css";
import "./canvas.css";
import "./dialogs.css";

export const metadata: Metadata = {
  title: "Diagram Draw",
  description:
    "Vẽ hình học, dựng đồ thị, soạn công thức, nhập và xuất TikZ ngay trên trình duyệt.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
