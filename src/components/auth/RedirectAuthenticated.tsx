import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/get-current-session";

export default async function RedirectAuthenticated({ children }: { children: React.ReactNode }) {
    const session = await getCurrentSession();
    if (session) redirect("/dashboard");
    return children;
}
