import { Suspense } from "react";
import RedirectAuthenticated from "@/components/auth/RedirectAuthenticated";
import LoginForm from "./LoginForm";

export default function LoginPage() {
    return <Suspense fallback={<main />}><RedirectAuthenticated><LoginForm /></RedirectAuthenticated></Suspense>;
}
