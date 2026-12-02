/**
 * Marcys LMS payment API smoke tests.
 * Safe checks only: this script NEVER creates/captures a real payment.
 * Run: API_BASE_URL=https://your-api.example.com STUDENT_TOKEN=... STUDENT_ID=... ADMIN_TOKEN=... node scripts/payment-smoke-test.mjs
 */
const base = (process.env.API_BASE_URL || "http://localhost:5000/api").replace(/\/$/, "");
const studentToken = process.env.STUDENT_TOKEN || "";
const studentId = process.env.STUDENT_ID || "";
const adminToken = process.env.ADMIN_TOKEN || "";
const otherStudentId = process.env.OTHER_STUDENT_ID || "";
const invoicePaymentId = process.env.INVOICE_PAYMENT_ID || "";

let passed = 0, failed = 0, skipped = 0;
async function check(name, fn) {
  try {
    const result = await fn();
    if (result === "SKIP") { skipped++; console.log(`SKIP  ${name}`); return; }
    if (!result) throw new Error("Unexpected response");
    passed++; console.log(`PASS  ${name}`);
  } catch (e) { failed++; console.error(`FAIL  ${name}: ${e.message}`); }
}
async function request(path, token, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { ...options, headers });
  return res;
}

await check("API health endpoint responds", async () => {
  const r = await fetch(base.replace(/\/api$/, "") + "/");
  return r.ok;
});
await check("Payment list rejects unauthenticated access", async () => (await request("/payments", "")).status === 401);
await check("Student payment history rejects unauthenticated access", async () => {
  if (!studentId) return "SKIP";
  return (await request(`/payments/student/${encodeURIComponent(studentId)}`, "")).status === 401;
});
await check("Student token can access own payment history", async () => {
  if (!studentToken || !studentId) return "SKIP";
  const r = await request(`/payments/student/${encodeURIComponent(studentId)}`, studentToken);
  return r.ok && Array.isArray(await r.json());
});
await check("Student cannot access another student's history", async () => {
  if (!studentToken || !otherStudentId) return "SKIP";
  return (await request(`/payments/student/${encodeURIComponent(otherStudentId)}`, studentToken)).status === 403;
});
await check("Student cannot access admin payment list", async () => {
  if (!studentToken) return "SKIP";
  return (await request("/payments", studentToken)).status === 403;
});
await check("Admin token can access payment list", async () => {
  if (!adminToken) return "SKIP";
  const r = await request("/payments", adminToken);
  return r.ok && Array.isArray(await r.json());
});
await check("Invoice endpoint requires authentication", async () => {
  if (!invoicePaymentId) return "SKIP";
  return (await request(`/payments/invoice/${encodeURIComponent(invoicePaymentId)}`, "")).status === 401;
});
await check("Legacy amount-trusting Razorpay endpoint is disabled", async () => {
  if (!studentToken) return "SKIP";
  const r = await request("/payments/create-order", studentToken, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: 1 }) });
  return r.status === 410;
});

console.log(`\nResults: ${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed) process.exitCode = 1;
