import { Suspense } from "react";
import RedirectAuthenticated from "@/components/auth/RedirectAuthenticated";
import RegisterForm from "./RegisterForm";

export default function RegisterPage() {
    return <Suspense fallback={<main />}><RedirectAuthenticated><RegisterForm /></RedirectAuthenticated></Suspense>;
}
