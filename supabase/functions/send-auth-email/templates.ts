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
<p>Someone registered for UC Marketplace using this address. Enter this code on the page where you registered:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:0.2em">{{ .Token }}</p>
<p>The code works once and expires in 15 minutes. If you closed the page, open UC Marketplace and choose Log In, then Enter confirmation code.</p>
<p>Confirming your email does not verify your student identity. Student verification is a separate process.</p>
<p>If you did not register, you can ignore this email.</p>
<p>Need help? Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never share this code, your password, or student-ID photographs by email.</p>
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
<p>We received a request to reset the password for your UC Marketplace account. Enter this code on the page where you asked for the reset:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:0.2em">{{ .Token }}</p>
<p>The code works once and expires in 15 minutes. If you closed the page, open UC Marketplace and choose Log In, Forgot password, then Enter reset code.</p>
<p>If you did not request this, do not share or use the code. Your password will remain unchanged. Contact support if you notice suspicious account activity.</p>
<p>Need help? Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never send us your password, this code, or identity documents.</p>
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
<p>Someone requested an email address change for your UC Marketplace account. Enter this code on the page where you requested it:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:0.2em">{{ .Token }}</p>
<p>For security, your current and new email inboxes each receive their own code. Each code works once and expires in 15 minutes.</p>
<p>If you did not request this change, do not share or use the code. Contact support promptly and reset your password if you suspect unauthorized access.</p>
<p>Contact <a href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>. Never email passwords, codes, or identity documents.</p>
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
