import {z} from "zod";


export const SignupSchema = z.object(
    {
        name: z.string().nonempty(),
        email: z.email().nonempty(),
        password: z.string({error: "password is required"})
            .regex(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()?])[a-zA-Z\d!@#$%^&*()?]/, {error: "Password must contain an Uppercase, Lowercase, Symbols and Digit"})
            .min(8, {
                error: "Password can't be lesser than 8 characters"
            }),
        confirmPassword: z.string({error: "password is required"})
            .regex(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()?])[a-zA-Z\d!@#$%^&*()?]/, {error: "Password must contain an Uppercase, Lowercase, Symbols and Digit"})
            .min(8, {
                error: "Password can't be lesser than 8 characters"
            }),
    }
).refine(({password, confirmPassword}) => {
    return password === confirmPassword
}, {error: "Passwords do not match.", path: ["password"]})

export const LoginSchema = z.object({
    email: z.email().nonempty(),
    password: z.string({error: "password is required"})
        .regex(/[a-zA-Z\d!@#$%^&*()?]/, {error: "Password must contain an Uppercase, Lowercase, Symbols and Digit"})
        .min(8, {
            error: "Password can't be lesser than 8 characters"
        })
})