import { Suspense } from "react";
import AppShell from "@/components/AppShell";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-neutral-50 dark:bg-[#111111]">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0dbd7f] border-t-transparent" />
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
