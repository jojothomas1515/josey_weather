import {Suspense} from "react";
import {Header} from "@/components/dashboard/Header";
import {getCurrentSession} from "@/lib/get-current-session";
import {getPolymarketBalanceForUser} from "@/lib/polymarket-account";
import {redirect} from "next/navigation";

async function AuthenticatedDashboard({children}: {children: React.ReactNode}) {
    const session = await getCurrentSession();
    if (!session) redirect("/login");
    const balance = await getPolymarketBalanceForUser(session.user.id);

    return <>
        <Header
            name={session.user.name}
            email={session.user.email}
            polymarketBalance={balance.balance}
            balanceStatus={balance.status}
        />
        {children}
    </>
}

export default function DashboardLayout({children}: LayoutProps<"/dashboard">) {
    return <Suspense fallback={<main aria-busy="true" aria-label="Loading dashboard" />}>
        <AuthenticatedDashboard>{children}</AuthenticatedDashboard>
    </Suspense>;
}
