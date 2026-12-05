"use client";

import { usePathname } from "next/navigation";

export default function TripDetailTemplate({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const isPrintRoute = pathname ? /\/print\/?$/.test(pathname) : false;

  if (isPrintRoute) {
    return <>{children}</>;
  }

  return <div className="tabi-page-enter">{children}</div>;
}
