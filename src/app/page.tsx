import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";

async function RootRedirect(): Promise<React.ReactNode> {
  const user = await getSessionUser();
  if (user) {
    redirect("/dashboard");
  }
  redirect("/login");
}

export default function RootPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#111111] text-neutral-400">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0dbd7f] border-t-transparent" />
        </div>
      }
    >
      <RootRedirect />
    </Suspense>
  );
}
