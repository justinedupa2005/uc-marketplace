// Exact copies of the reviewed files in supabase/templates, because an Edge
// Function bundle cannot read them. tests/email-overflow.test.mjs compares both.
export const TEMPLATES: Record<string, { subject: string; html: string }> = {
  signup: {
    subject: "Confirm your UC Marketplace account",
    html: `<!doctype html>
<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Confirm your UC Marketplace account</title></head>
<body style="margin:0;padding:24px;background:#f5f7fb;color:#172033;font-family:Arial,sans-serif;line-height:1.6">
<main style="max-width:560px;margin:auto;padding:24px;background:white;border-radius:12px">
<h1 style="font-size:24px">Confirm your UC Marketplace account</h1>
<p>You received this email because someone registered for UC Marketplace using this address.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email" style="color:#0038a8;font-weight:bold">Confirm my email address</a></p>
<p>This link expires and can only be used once. If it no longer works, request a new confirmation from the registration page.</p>
<p>Confirming your email does not verify your student identity. Student verification is a separate process.</p>
<p>If you did not register, do not use this link. You can ignore this email.</p>
<p>Need help? Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never send us passwords, verification codes, or student-ID photographs by email.</p>
</main></body></html>
`,
  },
  recovery: {
    subject: "Reset your UC Marketplace password",
    html: `<!doctype html>
<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Reset your UC Marketplace password</title></head>
<body style="margin:0;padding:24px;background:#f5f7fb;color:#172033;font-family:Arial,sans-serif;line-height:1.6">
<main style="max-width:560px;margin:auto;padding:24px;background:white;border-radius:12px">
<h1 style="font-size:24px">Reset your UC Marketplace password</h1>
<p>We received a request to reset the password for your UC Marketplace account.</p>
<p><a href="{{ .SiteURL }}/auth/recovery?token_hash={{ .TokenHash }}&amp;type=recovery" style="color:#0038a8;font-weight:bold">Choose a new password</a></p>
<p>This link expires and can only be used once. After opening it, complete your password update within 15 minutes. If it expires, request a new reset link.</p>
<p>If you did not request this, do not use the link. Your password will remain unchanged. Contact support if you notice suspicious account activity.</p>
<p>Need help? Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never send us your password, recovery link, verification codes, or identity documents.</p>
</main></body></html>
`,
  },
  email_change: {
    subject: "Confirm your UC Marketplace email change",
    html: `<!doctype html>
<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Confirm your UC Marketplace email change</title></head>
<body style="margin:0;padding:24px;background:#f5f7fb;color:#172033;font-family:Arial,sans-serif;line-height:1.6">
<main style="max-width:560px;margin:auto;padding:24px;background:white;border-radius:12px">
<h1 style="font-size:24px">Confirm your email address change</h1>
<p>Someone requested an email address change for your UC Marketplace account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email_change" style="color:#0038a8;font-weight:bold">Confirm this email address</a></p>
<p>For security, confirm the request from both your current and new email inboxes. Each confirmation link expires and can only be used once.</p>
<p>If you did not request this change, do not confirm it. Contact support promptly and reset your password if you suspect unauthorized access.</p>
<p>Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never email passwords, confirmation links, or identity documents.</p>
</main></body></html>
`,
  },
  reauthentication: {
    subject: "Verify your UC Marketplace password change",
    html: `<!doctype html>
<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Verify a UC Marketplace password change</title></head>
<body style="font-family:Arial,sans-serif;line-height:1.6;color:#172033;padding:24px">
<h1>Verify your password change</h1>
<p>Enter this one-use code on the UC Marketplace page where you requested a password change:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:0.2em">{{ .Token }}</p>
<p>If you did not request this change, do not share or use the code. Your password has not been changed by this email.</p>
<p>Need help? Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never share this code or your password.</p>
</body></html>
`,
  },
};
