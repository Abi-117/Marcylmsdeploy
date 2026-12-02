import { useEffect, useState } from "react";
import axios from "axios";
import { format } from "date-fns";

import {
  CreditCard,
  CheckCircle2,
  XCircle,
  Download,
  RefreshCw,
} from "lucide-react";

import { useAuth } from "@/store/auth";
import { PageHeader } from "@/components/dashboard/Primitives";

import {
  Card,
  CardContent,
} from "@/components/ui/card";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Payment = {
  _id: string;
  amount: number;
  currency?: "INR" | "USD";
  status: "Paid" | "Failed" | "Pending";
  paymentId: string;
  orderId: string;
  createdAt: string;
  planType?: string;
  durationMonths?: number;
  validUntil?: string;
  classType?: string;

  course?: {
    name: string;
    grade: string;
    mainLevel: string;
  };
};

const API = "https://marcylmsdeploy-2.onrender.com/api";

function formatCurrency(amount: number, currency?: string) {
  const selectedCurrency = currency === "USD" ? "USD" : "INR";

  return new Intl.NumberFormat(
    selectedCurrency === "USD" ? "en-US" : "en-IN",
    {
      style: "currency",
      currency: selectedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }
  ).format(Number(amount || 0));
}

function PaymentHistory() {
  const user = useAuth((s) => s.user);
  const token = useAuth((s) => s.token) || localStorage.getItem("token") || "";
  const authHeaders = { Authorization: `Bearer ${token}` };

  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const startPackagePayment = async () => {
    if (!user?._id || !user.course) {
      alert("Your course registration is missing. Please contact the academy.");
      return;
    }
    const currency = user.subscription?.currency || "INR";
    const planType = user.subscription?.planType || "monthly";
    const classType = user.classType || "Individual";
    setPaying(true);
    try {
      const endpoint = currency === "USD"
        ? `${API}/payments/paypal/create-package-order`
        : `${API}/payments/create-package-order`;
      const response = await axios.post(endpoint, {
        courseId: user.course,
        classType,
        planType,
      }, { headers: authHeaders });
      const result = response.data;

      if (currency === "USD") {
        if (!result.approvalUrl) throw new Error("PayPal approval URL missing");
        window.location.href = result.approvalUrl;
        return;
      }

      const loadRazorpay = () => new Promise<boolean>((resolve) => {
        if ((window as any).Razorpay) return resolve(true);
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
      });
      if (!(await loadRazorpay())) throw new Error("Unable to load Razorpay checkout");

      const checkout = new (window as any).Razorpay({
        key: result.razorpayKey,
        amount: result.order.amount,
        currency: result.order.currency,
        name: "Marcys Academy",
        description: `${result.quote.courseName} - ${result.quote.planType}`,
        order_id: result.order.id,
        handler: async (paymentResponse: any) => {
          try {
            await axios.post(`${API}/payments/verify-package`, paymentResponse, { headers: authHeaders });
            alert("Payment successful. Your package is now active.");
            window.location.reload();
          } catch (error: any) {
            alert(error.response?.data?.message || "Payment verification failed");
          }
        },
        prefill: { name: user.name, email: user.email, contact: user.phone || "" },
        theme: { color: "#C49A45" },
      });
      checkout.open();
    } catch (error: any) {
      alert(error.response?.data?.message || error.message || "Unable to start payment");
    } finally {
      setPaying(false);
    }
  };

  // FETCH PAYMENT HISTORY WITH AUTHENTICATION
  const fetchPayments = async (showSpinner = false) => {
    if (!user?._id || !token) return;
    if (showSpinner) setRefreshing(true);
    setErrorMessage("");
    try {
      const res = await axios.get(`${API}/payments/history/${user._id}`, {
        headers: authHeaders,
      });
      setPayments(Array.isArray(res.data) ? res.data : []);
    } catch (error: any) {
      setErrorMessage(error.response?.data?.message || "Unable to load payment history. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const downloadInvoice = async (payment: Payment) => {
    if (payment.status !== "Paid") {
      alert("Invoice will be available after payment is confirmed.");
      return;
    }
    try {
      const response = await axios.get(`${API}/payments/invoice/${payment._id}`, {
        headers: authHeaders,
        responseType: "blob",
      });
      const blobUrl = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `marcys-invoice-${payment._id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (error: any) {
      alert("Invoice download failed. Please sign in again and retry.");
    }
  };

  useEffect(() => {
    fetchPayments();
    const paypalOrderId = new URLSearchParams(window.location.search).get("token");
    if (paypalOrderId && token) {
      axios.post(`${API}/payments/paypal/capture-package-order`,
        { orderId: paypalOrderId }, { headers: authHeaders })
        .then(async () => {
          window.history.replaceState({}, document.title, window.location.pathname);
          await fetchPayments();
          alert("PayPal payment confirmation received. Your payment status has been refreshed.");
        })
        .catch((error) => {
          alert(error.response?.data?.message || "PayPal payment capture failed. Please refresh payment history.");
        });
    }
  }, [user?._id, token]);

  // LOADING
  if (loading) {
    return (
      <div className="p-6 text-muted-foreground">
        Loading payment history...
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Payment History"
        subtitle="All your transactions"
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Payment status is updated after secure provider confirmation.</p>
        <Button variant="outline" size="sm" onClick={() => fetchPayments(true)} disabled={refreshing}>
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? "Refreshing..." : "Refresh status"}
        </Button>
      </div>
      {errorMessage && <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errorMessage}</div>}

      {(user?.subscription?.status !== "active" ||
        (user?.subscription?.validUntil && new Date(user.subscription.validUntil).getTime() <= Date.now())) && (
        <Card className="mb-6 border-gold/30">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="font-semibold">Complete your selected package payment</div>
              <div className="text-sm text-muted-foreground">
                {user?.subscription?.planType || "monthly"} · {user?.subscription?.currency || "INR"} · {user?.classType || "Individual"}
              </div>
            </div>
            <Button onClick={startPackagePayment} disabled={paying}>
              {paying ? "Preparing payment..." : "Pay Now"}
            </Button>
          </CardContent>
        </Card>
      )}

      {payments.length === 0 ? (
        <div className="rounded-xl border p-6 text-muted-foreground">
          No payments found
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {payments.map((p) => (
            <Card key={p._id}>
              <CardContent className="p-5">

                {/* STATUS */}
                <div className="flex items-center justify-between">
                  <Badge
                    className={
                      p.status === "Paid"
                        ? "bg-green-600 text-white"
                        : p.status === "Pending"
                        ? "bg-yellow-500 text-white"
                        : "bg-red-500 text-white"
                    }
                  >
                    {p.status === "Paid" ? (
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                    ) : (
                      <XCircle className="mr-1 h-3 w-3" />
                    )}

                    {p.status}
                  </Badge>

                  <CreditCard className="h-4 w-4 text-muted-foreground" />
                </div>

                {/* COURSE */}
                <div className="mt-4 text-lg font-bold">
                  {p.course?.grade || "Course"}
                </div>

                <div className="text-sm text-muted-foreground">
                  {p.course?.name}
                </div>

                {p.planType && (
                  <div className="mt-3 text-sm text-muted-foreground">
                    <div>Plan: <strong className="text-foreground">{p.planType}</strong> · {p.durationMonths || 1} month(s)</div>
                    {p.classType && <div>Class: {p.classType}</div>}
                    {p.validUntil && <div>Valid until: {format(new Date(p.validUntil), "dd MMM yyyy")}</div>}
                  </div>
                )}

                {/* AMOUNT */}
                <div className="mt-4 text-2xl font-bold">
                  {formatCurrency(p.amount, p.currency)}
                </div>

                <div className="mt-1 text-xs text-muted-foreground">
                  Currency: {p.currency || "INR"}
                </div>

                {/* PAYMENT ID */}
                <div className="mt-3 break-all text-xs text-muted-foreground">
                  Payment ID: {p.paymentId || "-"}
                </div>

                {/* ORDER ID */}
                <div className="mt-1 break-all text-xs text-muted-foreground">
                  Order ID: {p.orderId || "-"}
                </div>

                {/* DATE */}
                <div className="mt-3 text-xs text-muted-foreground">
                  {p.createdAt
                    ? format(
                        new Date(p.createdAt),
                        "dd MMM yyyy · hh:mm a"
                      )
                    : "-"}
                </div>

                {/* DOWNLOAD INVOICE */}
                <Button
                  className="mt-5 w-full"
                  variant="outline"
                  disabled={p.status !== "Paid"}
                  onClick={() => downloadInvoice(p)}
                >
                  <Download className="mr-2 h-4 w-4" />
                  {p.status === "Paid" ? "Download Invoice" : "Invoice after payment"}
                </Button>

              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default PaymentHistory;
