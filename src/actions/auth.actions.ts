"use server";
import auth from "@/lib/auth";
import {LoginSchema, SignupSchema} from "@/validators/auth.validator";
import {ZodError} from "zod";
import {redirect} from "next/navigation";
import {APIError, BetterAuthError} from "better-auth";

export async function loginUser(state: any, payload: FormData) {
    try {
        const data = LoginSchema.parse(Object.fromEntries(payload.entries()));
        console.log("trying to login user");
        const res = await auth.api.signInEmail({body: {email: data.email, password: data.password, rememberMe: true}});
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
    return redirect("/");
}

export async function signupUser(state: any, formData: FormData) {
    try {
        const data = SignupSchema.parse(Object.fromEntries(formData.entries()));
        const res = await auth.api.signUpEmail({
            body: {
                name: data.name,
                email: data.email,
                password: data.password,
                rememberMe: true,
            }
        })
        console.log("created user");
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

export async function logout() {
    try {
        await auth.api.signOut()
    } catch (error) {
        console.log(error);
    }
    return "answer";
}