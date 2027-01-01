import * as z from 'zod';

export const signInSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters')
});

export type SignInFormValues = z.infer<typeof signInSchema>;

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

export const signUpSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters'),
    email: z
      .string()
      .trim()
      .min(1, 'Email address is required')
      .email('Please enter a valid email address'),
    password: strongPasswordSchema,
    confirmPassword: z.string().min(8, 'Please confirm your password'),
    role: z.enum(['coordinator', 'parent', 'caregiver'], {
      errorMap: () => ({ message: 'Please select a role' })
    }),
    city: z.string().trim().min(2, 'City is required'),
    country: z.string().trim().min(2, 'Country is required'),
    phone: z
      .string()
      .trim()
      .min(1, 'Phone number is required')
      .regex(/^\+?[0-9\s\-()]{7,20}$/, 'Please enter a valid phone number (at least 7 digits)')
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword']
  });

export type SignUpFormValues = z.infer<typeof signUpSchema>;
