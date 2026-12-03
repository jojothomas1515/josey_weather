import { z } from "zod";

export const UpdateProfileSchema = z.object({
    name: z.string().trim().min(1, "Enter your name.").max(100, "Name must be 100 characters or fewer."),
});

export const ChangePasswordSchema = z.object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z.string().min(8, "New password must be at least 8 characters."),
    confirmPassword: z.string().min(1, "Confirm your new password."),
}).refine((values) => values.newPassword === values.confirmPassword, {
    message: "New passwords do not match.",
    path: ["confirmPassword"],
});
