"use server";
import auth from "@/lib/auth";
import {LoginSchema, SignupSchema} from "@/validators/auth.validator";
import {ZodError} from "zod";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {APIError, BetterAuthError} from "better-auth";

type AuthActionState = {error: string | null};

export async function loginUser(_state: AuthActionState, payload: FormData): Promise<AuthActionState> {
    try {
        const data = LoginSchema.parse(Object.fromEntries(payload.entries()));
        await auth.api.signInEmail({body: {email: data.email, password: data.password, rememberMe: true}});
    } catch (error) {
        if (error instanceof ZodError) {
            return {error: error.issues[0].message};
        } else if (error instanceof BetterAuthError) {
            return {error: error.message};
        } else if (error instanceof APIError) {
            return {error: error.message};
        }
        return {error: "An error occurred, please try again."};
    }
    return redirect("/dashboard");
}

export async function signupUser(_state: AuthActionState, formData: FormData): Promise<AuthActionState> {
    try {
        const data = SignupSchema.parse(Object.fromEntries(formData.entries()));
        await auth.api.signUpEmail({
            body: {
                name: data.name,
                email: data.email,
                password: data.password,
                rememberMe: true,
            }
        })
    } catch (error) {
        if (error instanceof ZodError) {
            return {error: error.issues[0].message};
        } else if (error instanceof APIError) {
            return {error: error.message};
        } else if (error instanceof BetterAuthError) {
            return {error: error.message};
        }
        return {error: "An error occurred"};
    }
    return redirect("/login");
}

export async function logout(): Promise<AuthActionState> {
    try {
        await auth.api.signOut({headers: await headers()});
    } catch {
        return {error: "Could not log out. Try again."};
    }
    return redirect("/login");
}
