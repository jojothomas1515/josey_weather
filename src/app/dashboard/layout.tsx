import {Suspense} from "react";
import {AccountUpdates} from "@/components/dashboard/AccountUpdates";
import {Header} from "@/components/dashboard/Header";
import {getAccountVersion} from "@/lib/account-version";
import db from "@/lib/drizzle";
import {getCurrentSession} from "@/lib/get-current-session";
import {getPaperCash} from "@/lib/paper-account";
import {getPolymarketBalanceForUser} from "@/lib/polymarket-account";
import {redirect} from "next/navigation";

async function AuthenticatedDashboard({children}: {children: React.ReactNode}) {
    const session = await getCurrentSession();
    if (!session) redirect("/login");
    // Read first, so a change while the rest loads still counts as new.
    const version = await getAccountVersion(db, session.user.id).catch(() => null);
    // The mode is saved in the browser, so the header gets both balances and picks one.
    const [balance, paperBalance] = await Promise.all([
        getPolymarketBalanceForUser(session.user.id),
        getPaperCash(db, session.user.id).catch(() => null),
    ]);

    return <>
        <AccountUpdates version={version} />
        <Header
            name={session.user.name}
            email={session.user.email}
            polymarketBalance={balance.balance}
            balanceStatus={balance.status}
            paperBalance={paperBalance}
        />
        {children}
    </>
}

export default function DashboardLayout({children}: LayoutProps<"/dashboard">) {
    return <Suspense fallback={<main aria-busy="true" aria-label="Loading dashboard" />}>
        <AuthenticatedDashboard>{children}</AuthenticatedDashboard>
    </Suspense>;
}
