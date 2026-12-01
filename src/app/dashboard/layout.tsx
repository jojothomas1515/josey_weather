import {Header} from "@/components/dashboard/Header";

export default async function DashboardLayout({children}: LayoutProps<"/dashboard">) {
    return <>
        <Header/>
        {children}
    </>
}