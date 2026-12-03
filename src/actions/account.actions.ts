"use server";

import { headers } from "next/headers";
import auth from "@/lib/auth";
import { getCurrentSession } from "@/lib/get-current-session";
import { ChangePasswordSchema, UpdateProfileSchema } from "@/validators/account.validator";

export type AccountActionState = { status: "idle" | "success" | "error"; message: string };

export async function updateProfile(_state: AccountActionState, formData: FormData): Promise<AccountActionState> {
    if (!(await getCurrentSession())?.user) return { status: "error", message: "Sign in again to update your profile." };
    const parsed = UpdateProfileSchema.safeParse({ name: formData.get("name") });
    if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter your name." };

    try {
        await auth.api.updateUser({ body: parsed.data, headers: await headers() });
        return { status: "success", message: "Profile updated." };
    } catch {
        return { status: "error", message: "Could not update your profile. Try again." };
    }
}

export async function changePassword(_state: AccountActionState, formData: FormData): Promise<AccountActionState> {
    if (!(await getCurrentSession())?.user) return { status: "error", message: "Sign in again to change your password." };
    const parsed = ChangePasswordSchema.safeParse({
        currentPassword: formData.get("currentPassword"),
        newPassword: formData.get("newPassword"),
        confirmPassword: formData.get("confirmPassword"),
    });
    if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the password fields." };

    try {
        await auth.api.changePassword({
            body: { currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword },
            headers: await headers(),
        });
        return { status: "success", message: "Password changed." };
    } catch {
        return { status: "error", message: "Could not change your password. Check your current password and try again." };
    }
}
