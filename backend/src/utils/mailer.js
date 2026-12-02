import dotenv from "dotenv";
dotenv.config();

import nodemailer from "nodemailer";

if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
  console.warn("Email service is not configured: EMAIL_USER / EMAIL_PASS missing.");
}

const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

export const sendOTPEmail = async (email, otp) => {
  if (!email || !otp) {
    throw new Error("Recipient email and OTP are required");
  }

  try {
    return await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject: "Password Reset OTP",
      html: `
        <h2>Password Reset OTP</h2>
        <h1>${String(otp)}</h1>
        <p>This OTP expires in 5 minutes.</p>
      `,
    });
  } catch (err) {
    // Never log credentials, OTPs, or full SMTP response details.
    console.error("OTP email delivery failed:", {
      code: err?.code,
      responseCode: err?.responseCode,
      command: err?.command,
    });
    throw err;
  }
};

export const sendMail = async ({ to, subject, html }) => {
  if (!to || !subject || !html) {
    throw new Error("to, subject and html are required");
  }

  try {
    return await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to,
      subject,
      html,
    });
  } catch (err) {
    console.error("Email delivery failed:", {
      code: err?.code,
      responseCode: err?.responseCode,
      command: err?.command,
    });
    throw err;
  }
};

export default transporter;
