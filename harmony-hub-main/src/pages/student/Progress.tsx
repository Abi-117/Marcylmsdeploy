import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Lock, BookOpen, CheckCircle2, PlayCircle } from "lucide-react";
import axios from "axios";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/dashboard/Primitives";
import { useAuth } from "@/store/auth";

const API = "https://marcylmsdeploy-2.onrender.com/api";

const PLAN_OPTIONS = [
  { value: "monthly", label: "Monthly", duration: "1 month" },
  { value: "quarterly", label: "Quarterly", duration: "3 months" },
  { value: "halfYearly", label: "Half-Yearly", duration: "6 months" },
  { value: "annual", label: "Annual", duration: "12 months" },
];

declare global {
  interface Window {
    Razorpay: any;
  }
}

function StudentProgress() {
  const user = useAuth((s) => s.user);

  const [courses, setCourses] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [openPayment, setOpenPayment] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<any>(null);
  const [quoteError, setQuoteError] = useState("");

  // These values are selected during signup and saved on the student record.
  const countryCode = String(user?.country || "IN").toUpperCase();
  const currency = countryCode === "OTHER" ? "USD" : "INR";
  const classType = user?.classType === "Group" ? "Group" : "Individual";
  const planType = PLAN_OPTIONS.some((p) => p.value === user?.planType)
    ? user.planType
    : "monthly";

  const money = (amount: any, code = currency) => {
    const n = Number(amount);
    if (!Number.isFinite(n)) return "—";
    return new Intl.NumberFormat(code === "USD" ? "en-US" : "en-IN", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(n);
  };

  const fetchData = useCallback(async () => {
    try {
      const [courseRes, paymentRes] = await Promise.all([
        axios.get(`${API}/courses`),
        user?._id
          ? axios.get(`${API}/payments/student/${user._id}`)
          : Promise.resolve({ data: [] }),
      ]);
      setCourses(Array.isArray(courseRes.data) ? courseRes.data : []);
      setPayments(Array.isArray(paymentRes.data) ? paymentRes.data : []);
    } catch (error) {
      console.error("STUDENT PROGRESS LOAD ERROR:", error);
    }
  }, [user?._id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Load Razorpay Checkout once.
  useEffect(() => {
    if (document.querySelector('script[data-razorpay-checkout="true"]')) return;
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    document.body.appendChild(script);
  }, []);

  // PayPal returns the order ID in the "token" query parameter.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("paypal_cancel") === "1") {
      window.history.replaceState({}, document.title, window.location.pathname);
      alert("PayPal payment was cancelled.");
      return;
    }

    const orderId = params.get("token");
    if (!orderId) return;

    window.history.replaceState({}, document.title, window.location.pathname);

    const capture = async () => {
      try {
        const { data } = await axios.post(
          `${API}/payments/paypal/capture-package-order`,
          { orderId }
        );
        if (data?.success) {
          alert("PayPal package payment successful!");
          await fetchData();
        } else {
          alert(data?.message || "PayPal payment verification failed.");
        }
      } catch (error: any) {
        console.error("PAYPAL PACKAGE CAPTURE ERROR:", error);
        alert(
          error?.response?.data?.message ||
          "PayPal package payment verification failed."
        );
      }
    };

    capture();
  }, [fetchData]);

  const currentCourse = useMemo(
    () => courses.find((course) => String(course._id) === String(user?.course)),
    [courses, user?.course]
  );

  const gradeCourses = useMemo(
    () => courses.filter((course) => course.name === currentCourse?.name),
    [courses, currentCourse?.name]
  );

  const isPaid = (courseId: string) =>
    payments.some(
      (payment) =>
        payment.status === "Paid" &&
        String(payment.course?._id || payment.course) === String(courseId)
    );

  const latestPaid = payments.find((payment) => payment.status === "Paid") || null;

  const handlePay = (course: any) => {
    setSelectedCourse(course);
    setQuote(null);
    setQuoteError("");
    setOpenPayment(true);
  };

  const handleRazorpayPayment = async () => {
    if (!selectedCourse || !user?._id) {
      alert("Student or course details are missing.");
      return;
    }

    if (!window.Razorpay) {
      alert("Payment checkout is still loading. Please try again.");
      return;
    }

    setBusy(true);
    try {
      // Backend calculates the payable amount from the 2027 pricing schedule.
      const { data } = await axios.post(`${API}/payments/create-package-order`, {
        userId: user._id,
        courseId: selectedCourse._id,
        classType,
        planType,
        currency: "INR",
      });

      if (!data?.success || !data?.order?.id) {
        throw new Error(data?.message || "Could not create Razorpay package order.");
      }

      setQuote(data.quote);
      const razorpayKey = data.razorpayKey || import.meta.env.VITE_RAZORPAY_KEY;
      if (!razorpayKey) throw new Error("Razorpay key is missing in the server response/configuration.");

      const checkout = new window.Razorpay({
        key: razorpayKey,
        amount: data.order.amount,
        currency: data.order.currency || "INR",
        name: "Marcys Academy",
        description: `${selectedCourse.grade} - ${planType} package`,
        order_id: data.order.id,
        prefill: { name: user.name, email: user.email },
        theme: { color: "#C8A45D" },
        handler: async (response: any) => {
          try {
            const verify = await axios.post(`${API}/payments/verify-package`, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            if (!verify.data?.success) {
              throw new Error(verify.data?.message || "Payment verification failed.");
            }
            alert("Payment successful! Your course package has been activated.");
            setOpenPayment(false);
            await fetchData();
            window.location.reload();
          } catch (error: any) {
            console.error("RAZORPAY PACKAGE VERIFY ERROR:", error);
            alert(error?.response?.data?.message || error?.message || "Payment verification failed.");
          }
        },
        modal: {
          ondismiss: () => setBusy(false),
        },
      });

      checkout.on("payment.failed", (response: any) => {
        console.error("RAZORPAY PAYMENT FAILED:", response?.error);
        alert(response?.error?.description || "Razorpay payment failed.");
        setBusy(false);
      });

      checkout.open();
    } catch (error: any) {
      console.error("CREATE RAZORPAY PACKAGE ERROR:", error);
      alert(error?.response?.data?.message || error?.message || "Razorpay payment failed.");
    } finally {
      setBusy(false);
    }
  };

  const handlePaypalPayment = async () => {
    if (!selectedCourse || !user?._id) {
      alert("Student or course details are missing.");
      return;
    }

    setBusy(true);
    try {
      // Backend calculates the USD package amount from the same 2027 schedule.
      const { data } = await axios.post(
        `${API}/payments/paypal/create-package-order`,
        {
          userId: user._id,
          courseId: selectedCourse._id,
          classType,
          planType,
        }
      );

      if (!data?.approvalUrl) {
        throw new Error(data?.message || "PayPal approval URL was not received.");
      }
      window.location.href = data.approvalUrl;
    } catch (error: any) {
      console.error("CREATE PAYPAL PACKAGE ERROR:", error);
      alert(error?.response?.data?.message || error?.message || "PayPal payment failed.");
      setBusy(false);
    }
  };

  const selectedPlan = PLAN_OPTIONS.find((plan) => plan.value === planType);

  return (
    <div>
      <PageHeader title="My Progress" subtitle="Track your learning journey" />

      <div className="mb-8 rounded-2xl border bg-card p-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm text-muted-foreground">Current Course</div>
            <div className="mt-1 text-3xl font-bold">{currentCourse?.name || "-"}</div>
          </div>
          <BookOpen className="h-8 w-8 text-gold" />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {gradeCourses.map((course: any) => {
          const paid = isPaid(course._id);
          const active =
            latestPaid &&
            String(latestPaid.course?._id || latestPaid.course) === String(course._id);

          return (
            <motion.div
              key={course._id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Card className={`h-full transition-all ${paid ? "border-green-500 bg-green-50" : active ? "border-gold bg-gold-soft/20" : ""}`}>
                <CardContent className="p-6">
                  <div className="flex items-center justify-between">
                    {paid ? (
                      <CheckCircle2 className="h-7 w-7 text-green-600" />
                    ) : active ? (
                      <PlayCircle className="h-7 w-7 text-gold" />
                    ) : (
                      <Lock className="h-7 w-7 text-muted-foreground" />
                    )}
                    <Badge variant="outline">{course.mainLevel}</Badge>
                  </div>

                  <div className="mt-5">
                    <div className="text-2xl font-bold">{course.grade}</div>
                    <div className="mt-1 text-sm text-muted-foreground">{course.name}</div>
                  </div>

                  <div className="mt-4 text-sm text-muted-foreground">
                    {classType} · {selectedPlan?.label || "Monthly"} package
                  </div>
                  <div className="mt-2 text-sm text-muted-foreground">
                    {paid ? "Payment completed" : "Select Pay Now to pay for your package"}
                  </div>

                  <div className="mt-6">
                    {paid ? (
                      <Button disabled className="w-full bg-green-600 text-white">Paid</Button>
                    ) : (
                      <Button onClick={() => handlePay(course)} className="w-full bg-black text-white">
                        Pay Now
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          );
        })}
      </div>

      {openPayment && selectedCourse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <div className="my-6 w-full max-w-md rounded-2xl bg-white p-6 text-black shadow-xl">
            <div className="text-2xl font-bold">Pay for {selectedCourse.grade}</div>
            <p className="mt-2 text-sm text-gray-600">
              {classType === "Group"
                ? "Complete payment to reserve your seat in the group batch."
                : "Complete payment to book your individual one-to-one class."}
            </p>

            <div className="mt-5 space-y-3 rounded-xl border p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-gray-600">Course</span>
                <span className="font-semibold">{selectedCourse.name} - {selectedCourse.grade}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-600">Class Type</span>
                <Badge>{classType}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-600">Package</span>
                <span className="font-semibold">{selectedPlan?.label || "Monthly"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-600">Duration</span>
                <span>{selectedPlan?.duration || "1 month"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-600">Payment Region</span>
                <span>{currency === "INR" ? "India" : "Outside India"}</span>
              </div>
              {quote && (
                <>
                  <div className="flex items-center justify-between border-t pt-3">
                    <span className="text-gray-600">Regular package amount</span>
                    <span>{money(quote.regularAmount)}</span>
                  </div>
                  {Number(quote.savingsAmount) > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-gray-600">Package savings</span>
                      <span className="font-semibold text-green-700">−{money(quote.savingsAmount)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t pt-3 text-lg font-bold">
                    <span>Payable Amount</span>
                    <span>{money(quote.payableAmount)}</span>
                  </div>
                </>
              )}
              <p className="text-xs text-gray-500">
                The final amount is calculated and validated by the server using the 2027 fee schedule.
              </p>
            </div>

            {quoteError && <p className="mt-3 text-sm text-red-600">{quoteError}</p>}

            {currency === "INR" ? (
              <Button onClick={handleRazorpayPayment} disabled={busy} className="mt-5 w-full bg-gold text-black">
                {busy ? "Please wait..." : "Pay with Razorpay"}
              </Button>
            ) : (
              <Button onClick={handlePaypalPayment} disabled={busy} className="mt-5 w-full bg-blue-600 text-white hover:bg-blue-700">
                {busy ? "Please wait..." : "Pay with PayPal"}
              </Button>
            )}

            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setOpenPayment(false)}
              className="mt-3 w-full"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default StudentProgress;
