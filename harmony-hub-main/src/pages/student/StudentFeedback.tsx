import { useState } from "react";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const API = import.meta.env.VITE_API_BASE_URL || "https://marcylmsdeploy-2.onrender.com/api";

type Props = { teacherId: string; teacherName?: string };

export default function StudentFeedback({ teacherId, teacherName }: Props) {
  const auth = JSON.parse(localStorage.getItem("ms-auth") || "{}");
  const token = auth?.state?.token || localStorage.getItem("token");
  const [message, setMessage] = useState("");
  const [rating, setRating] = useState(5);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");

  const sendFeedback = async () => {
    if (!token) return setNotice("Please log in again.");
    if (!teacherId) return setNotice("Teacher not available.");
    if (message.trim().length < 3 || message.trim().length > 3000) {
      return setNotice("Please enter feedback between 3 and 3000 characters.");
    }
    try {
      setLoading(true);
      setNotice("");
      await axios.post(`${API}/feedback/create`, { teacherId, message: message.trim(), rating }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setNotice("Feedback sent successfully.");
      setMessage("");
      setRating(5);
    } catch (err: any) {
      setNotice(err?.response?.data?.message || "Failed to send feedback.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border rounded-xl p-4 space-y-3 bg-white">
      <h2 className="font-semibold">Student Feedback {teacherName && `to ${teacherName}`}</h2>
      <div className="flex items-center gap-2">
        <label htmlFor={`rating-${teacherId}`} className="text-sm">Rating</label>
        <select id={`rating-${teacherId}`} value={rating} onChange={(e) => setRating(Number(e.target.value))} className="border rounded-md p-2 text-sm">
          {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} / 5</option>)}
        </select>
      </div>
      <Textarea placeholder="Write your feedback..." value={message} maxLength={3000} onChange={(e) => setMessage(e.target.value)} />
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      <Button onClick={sendFeedback} disabled={loading || message.trim().length < 3}>
        {loading ? "Sending..." : "Send Feedback"}
      </Button>
    </div>
  );
}
