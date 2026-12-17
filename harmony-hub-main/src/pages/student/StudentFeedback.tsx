
import { useState } from "react";
import axios from "axios";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const API =
  import.meta.env.VITE_API_BASE_URL ||
  "https://marcylmsdeploy-2.onrender.com/api";

type Props = {
  teacherId: string;
  teacherName?: string;
};

export default function StudentFeedback({
  teacherId,
  teacherName,
}: Props) {
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");

  const getToken = () => {
    const auth = JSON.parse(
      localStorage.getItem("ms-auth") || "{}"
    );

    return (
      auth?.state?.token ||
      auth?.token ||
      auth?.state?.user?.token ||
      localStorage.getItem("token")
    );
  };

  const sendMessage = async () => {
    const token = getToken();

    if (!token) {
      setNotice("Please log in again.");
      return;
    }

    if (!teacherId) {
      setNotice("Teacher not available.");
      return;
    }

    if (message.trim().length < 3 || message.trim().length > 3000) {
      setNotice("Please enter at least 3 characters (maximum 3000).");
      return;
    }

    try {
      setLoading(true);
      setNotice("");

      await axios.post(
        `${API}/feedback/create`,
        {
          teacherId,
          message: message.trim(),
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      setNotice("Your message has been sent successfully!");
      setMessage("");
    } catch (err: any) {
      console.error(
        "SEND MESSAGE ERROR:",
        err.response?.data || err.message
      );

      setNotice(
        err.response?.data?.message ||
        "Unable to send your message. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border rounded-xl p-4 space-y-3 bg-white">
      <h2 className="font-semibold text-lg">
        Share Your Experience
      </h2>

      {teacherName && (
        <p className="text-sm text-muted-foreground">
          Send a message to {teacherName}
        </p>
      )}

      <Textarea
        placeholder="Write your experience, thoughts or suggestions..."
        value={message}
        maxLength={3000}
        onChange={(e) => setMessage(e.target.value)}
      />

      <div className="flex justify-between text-xs text-muted-foreground">
        <span>Share your thoughts with us</span>
        <span>{message.length}/3000</span>
      </div>

      {notice && (
        <p className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      <Button
        onClick={sendMessage}
        disabled={loading || message.trim().length < 3}
        className="w-full"
      >
        {loading ? "Sending..." : "Send Message"}
      </Button>
    </div>
  );
}
