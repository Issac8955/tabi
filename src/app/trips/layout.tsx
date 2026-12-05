import { PwaRegistrar } from "@/components/pwa/pwa-registrar";

export default function TripsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      {children}
      <PwaRegistrar />
    </>
  );
}
