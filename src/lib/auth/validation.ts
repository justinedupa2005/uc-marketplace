import { z } from "zod";

import { isAcceptedCourse } from "@/lib/auth/options";
import { NEW_PASSWORD_MAX_BYTES, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_SYMBOLS } from "./password-policy.mjs";
import { hasLetterOrNumber } from "../text.mjs";

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH };

export const passwordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must contain at least ${PASSWORD_MIN_LENGTH} characters.`,
  )
  .refine(
    (value) => new TextEncoder().encode(value).length <= NEW_PASSWORD_MAX_BYTES,
    `Your password is too long. Use up to ${NEW_PASSWORD_MAX_BYTES} characters.`,
  )
  .regex(/[a-z]/, "Password must include a lowercase letter.")
  .regex(/[A-Z]/, "Password must include an uppercase letter.")
  .regex(/[0-9]/, "Password must include a number.")
  .refine((value) => [...value].some((character) => PASSWORD_SYMBOLS.includes(character)),
    "Add a symbol to your password, such as ! or ?.");

/** Change this date whenever the terms or privacy policy change in substance. */
export const POLICY_VERSION = "2027-01-02";

export const registrationSchema = z
  .object({
    fullName: z
      .string({ error: "Enter your full name." })
      .trim()
      .min(2, "Enter your full name.")
      .max(100, "Your name is too long.")
      .refine(hasLetterOrNumber, "Enter your full name."),
    studentIdNumber: z
      .string({ error: "Enter your student ID number." })
      .trim()
      .min(4, "Student ID number must contain at least 4 characters.")
      .max(50, "Student ID number is too long.")
      .regex(
        /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/,
        "Use letters and numbers, with single hyphens only between groups.",
      )
      .transform((studentIdNumber) => studentIdNumber.toUpperCase()),
    course: z
      .string({ error: "Select your course." })
      .trim()
      .refine(isAcceptedCourse, "Select a valid course."),
    yearLevel: z.coerce
      .number({ error: "Select your year level." })
      .int("Select a valid year level.")
      .min(1, "Select your year level.")
      .max(5, "Select a valid year level."),
    email: z
      .string({ error: "Enter a valid email address." })
      .trim()
      .email("Enter a valid email address.")
      .max(254, "Email address is too long.")
      .transform((email) => email.toLowerCase()),
    password: passwordSchema,
    confirmPassword: z
      .string({ error: "Confirm your password." })
      .max(PASSWORD_MAX_LENGTH, "Password confirmation is too long."),
    policyVersion: z.literal(POLICY_VERSION, { error: "Refresh the page and review the latest terms before registering." }),
    acceptTerms: z.literal("on", { error: "Agree to the terms and privacy policy to register." }),
    confirmAge: z.literal("on", { error: "Confirm your age or your parent or guardian's permission." }),
  })
  .refine(({ password, confirmPassword }) => password === confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z
      .string({ error: "Confirm your new password." })
      .max(PASSWORD_MAX_LENGTH, "Password confirmation is too long."),
  })
  .refine(({ password, confirmPassword }) => password === confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

/** An email address and the code sent to it, for registration and password reset. */
export const emailCodeSchema = z.object({
  email: z
    .string({ error: "Enter a valid email address." })
    .trim()
    .email("Enter a valid email address.")
    .max(254, "Email address is too long.")
    .transform((email) => email.toLowerCase()),
  code: z
    .string({ error: "Enter the eight-digit code." })
    .trim()
    .regex(/^\d{8}$/, "Enter the eight-digit code."),
});
